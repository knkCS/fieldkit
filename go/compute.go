package fieldkit

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync/atomic"
	"text/template"
	"text/template/parse"
	"time"
	"unicode/utf8"

	vocabulary "github.com/knkcms/knkeditor/go"
)

// Template Text (ADR-0034): a computed_text Field's value is not typed in but
// rendered here, from the Go text/template in its settings over the
// Content's own data. The Consumer calls Compute on every write that makes a
// Revision, before ValidateValue; a merge recomputes on the merged data.

// computedTypes are the Field Types whose value Compute sets: hidden,
// read-only and never required by their type, whatever config says. TS's
// isComputedField (src/schema/computed.ts) is the same list.
var computedTypes = map[string]bool{"computed_text": true} //nolint:gochecknoglobals

// The limits of one Field's rendering (ADR-0034). Past either, the Field is
// Unset and Compute warns.
const (
	// ComputeTimeout is the longest one Field's template may render.
	ComputeTimeout = 100 * time.Millisecond
	// ComputeMaxLength is the most characters (runes) one rendering may hold.
	ComputeMaxLength = 1000
)

// The codes of a Compute Warning: part of the data contract, so added and
// never renamed (ADR-0019).
const (
	// WarningComputeTimeout: the template rendered longer than
	// ComputeTimeout.
	WarningComputeTimeout = "compute_timeout"
	// WarningComputeTooLong: the rendering held more than ComputeMaxLength
	// characters.
	WarningComputeTooLong = "compute_too_long"
	// WarningComputeFailed: the template did not parse, or failed to render —
	// a helper refused its argument (`date` on a value that is no date), a
	// function was called with the wrong arguments; or the data is not a
	// JSON object, at the empty path.
	WarningComputeFailed = "compute_failed"
)

// Warning is why Compute left one Field Unset: a rendering it could not
// make. It never stops the save (ADR-0034): the Consumer logs it.
type Warning struct {
	// Path is the Field's, "/name"; "" for data that is not an object.
	Path string `json:"path"`
	// Code is one of the WarningCompute… codes.
	Code string `json:"code"`
	// Message says what went wrong, for a log line.
	Message string `json:"message"`
}

// Compute renders every computed_text Field of a Resolved Spec over data and
// returns the data with each set to its rendering, against the embedded
// Catalogue.
func Compute(resolved *ResolvedSpec, data json.RawMessage) (json.RawMessage, []Warning) {
	return DefaultCatalogue().Compute(resolved, data)
}

// Compute renders every computed_text Field at the top level of the Resolved
// Spec — the only place one may sit — from its template over the whole data,
// and returns the data with each Field's key set to its rendering: whatever
// value the data held for it is overwritten, by a client, an importer or an
// earlier save alike. A rendering that is "" is Unset, and its key is removed
// (ADR-0021).
//
// The template is Go's text/template with these helpers beside its
// built-ins (ADR-0034):
//
//   - plain: a rich_text value as its plain text, knkeditor's reading text
//     (blocks separated by a space), as Texts reads it; a text or textarea
//     value as it is.
//   - label: a choice Field's Option Label for its key — for a list of keys
//     (checkboxes, a multiple select) the labels, in the Options' order.
//   - date "<layout>": a date (2006-01-02) or date-time (RFC 3339) value
//     formatted with a Go layout.
//   - join "<sep>": a list's items joined.
//
// Every Field the Spec names that the data leaves Unset — at the root, in a
// Fieldset's record, in each row and Block — reads as empty: "" (a list
// Field's as an empty list, a Fieldset's as its empty record), so it prints
// nothing and is false in if and with, never Go's "<no value>". A computed
// Field reads as "" too, its own and any other: a template may not read one
// (ValidateSpec), and so no rendering waits on another.
//
// A rendering that takes longer than ComputeTimeout, holds more than
// ComputeMaxLength characters, or fails leaves its Field Unset with a
// Warning naming its path and the reason; Compute itself never fails. Data
// that is not a JSON object is returned as it is, with one Warning at "". A
// Spec without a computed_text returns data unchanged.
func (c *Catalogue) Compute(resolved *ResolvedSpec, data json.RawMessage) (json.RawMessage, []Warning) {
	if resolved == nil {
		return data, nil
	}
	var computed []Field
	for _, f := range resolved.Fields {
		if computedTypes[f.FieldType] {
			computed = append(computed, f)
		}
	}
	if len(computed) == 0 {
		return data, nil
	}
	stored := map[string]json.RawMessage{}
	if len(bytes.TrimSpace(data)) > 0 {
		if err := json.Unmarshal(data, &stored); err != nil || stored == nil {
			return data, []Warning{{Code: WarningComputeFailed, Message: errDataNotObject.Error()}}
		}
	}
	view, records, err := c.templateData(resolved, data)
	if err != nil {
		return data, []Warning{{Code: WarningComputeFailed, Message: err.Error()}}
	}
	helpers := &templateHelpers{fields: resolved.Fields, parts: resolved.Parts, records: records}
	var warnings []Warning
	for _, f := range computed {
		path := joinPath("", f.Config.APIAccessor)
		source, _ := settingsObject(f)["template"].(string)
		text, warning := renderTemplate(source, view, helpers)
		if warning != nil {
			warning.Path = path
			warnings = append(warnings, *warning)
			text = ""
		}
		if text == "" {
			delete(stored, f.Config.APIAccessor)
			continue
		}
		stored[f.Config.APIAccessor] = encodeString(text)
	}
	var out bytes.Buffer
	enc := json.NewEncoder(&out)
	// A name holding "&" or "<" is stored as written, not as \u0026.
	enc.SetEscapeHTML(false)
	if err := enc.Encode(stored); err != nil {
		// Every value is either one json.Unmarshal accepted or a string.
		return data, append(warnings, Warning{Code: WarningComputeFailed, Message: err.Error()})
	}
	return json.RawMessage(bytes.TrimRight(out.Bytes(), "\n")), warnings
}

// encodeString is a string as JSON, without the HTML escaping json.Marshal
// does, which the Encoder writing the data would keep.
func encodeString(s string) json.RawMessage {
	var b bytes.Buffer
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(s)
	return json.RawMessage(bytes.TrimRight(b.Bytes(), "\n"))
}

// templateData is the data a template reads: decoded as ValidateValue reads
// it — numbers as float64, Unset stripped at every depth — with every Field
// the Spec names and the data leaves Unset read as empty, and every computed
// Field read as "". Beside it, the Fields that describe each record it holds
// (recordFields): the root's, a Fieldset's, every row's and Block's.
func (c *Catalogue) templateData(resolved *ResolvedSpec, data json.RawMessage) (map[string]any, recordFields, error) {
	var raw any = map[string]any{}
	if len(bytes.TrimSpace(data)) > 0 {
		dec := json.NewDecoder(bytes.NewReader(data))
		dec.UseNumber()
		if err := dec.Decode(&raw); err != nil || dec.More() {
			return nil, nil, errDataNotObject
		}
		raw = toFloats(raw)
	}
	decoded, ok := raw.(map[string]any)
	if !ok {
		return nil, nil, errDataNotObject
	}
	noTargets := func(string) string { return "" }
	view, _ := stripUnsetAround(decoded, "", c.documentPaths(resolved.Fields, decoded, noTargets)).(map[string]any)
	if view == nil {
		view = map[string]any{}
	}
	for _, f := range resolved.Fields {
		if computedTypes[f.FieldType] {
			delete(view, f.Config.APIAccessor)
		}
	}
	records := recordFields{}
	c.fillEmpty(resolved.Fields, view, noTargets, records)
	return view, records, nil
}

// recordFields are the Fields that describe each record of a template's
// data, by the record's identity: a map is a reference, so the record a
// template hands a helper is the very map fillEmpty indexed. It is how plain
// and label find the Field behind their argument where its path cannot say:
// a Block's Fields are those of the Block Type its _type names, which only
// the Block itself tells (fieldkit#576).
//
// Each entry holds its record as well: an address is an identity only while
// what lives there does, and a record a TypeCode's Records made afresh would
// otherwise be free to go, its address to be reused by another map that
// would then read as described by these Fields.
type recordFields map[uintptr]indexedRecord

// indexedRecord is one record of a template's data and its Fields.
type indexedRecord struct {
	record map[string]any
	fields []Field
}

// recordKey is a record's identity.
func recordKey(record map[string]any) uintptr {
	return reflect.ValueOf(record).Pointer()
}

// listValued are the types whose value is a list: Unset, they read as an
// empty list, so range over them renders nothing rather than failing.
var listValued = map[string]bool{ //nolint:gochecknoglobals
	"group": true, "virtual_table": true, "blocks": true, "reference": true,
	"checkboxes": true, "list": true, "media": true, "array": true,
}

// fillEmpty sets every Field of a record that the record leaves Unset to its
// empty reading, and enters what every present container holds — through
// heldRecords, as the walk does (ADR-0007): a row against its children, a
// Block against its Block Type's Fields, a Reference's values against its
// Reference Spec. It indexes every record it fills by the Fields describing
// it.
func (c *Catalogue) fillEmpty(fields []Field, record map[string]any, targets func(string) string, records recordFields) {
	records[recordKey(record)] = indexedRecord{record: record, fields: fields}
	for _, f := range fields {
		if markerTypes[f.FieldType] {
			continue
		}
		settingsObj := settingsObject(f)
		value, present := record[f.Config.APIAccessor]
		if !present {
			record[f.Config.APIAccessor] = emptyReading(f, settingsObj)
			if f.FieldType == "fieldset" {
				if inner, ok := record[f.Config.APIAccessor].(map[string]any); ok {
					c.fillEmpty(f.Children, inner, targets, records)
				}
			}
			continue
		}
		for _, held := range c.heldRecords(f, settingsObj, value, "", targets) {
			c.fillEmpty(held.fields, held.record, targets, records)
		}
	}
}

// settingsObject is a Field's canonical settings as an object: {} when they
// are Unset, or not an object at all — Compute reads what it is handed, and
// never fails on it.
func settingsObject(f Field) map[string]any {
	settings, _ := canonicalSettings(f.Settings)
	obj, _ := settings.(map[string]any)
	if obj == nil {
		obj = map[string]any{}
	}
	return obj
}

// emptyReading is what an Unset Field reads as in a template: a list
// Field's an empty list, a record's (a Fieldset's, a keyed Array's) an empty
// record, any other's "".
func emptyReading(f Field, settings map[string]any) any {
	multiple, _ := settings["multiple"].(bool)
	mode, _ := settings["mode"].(string)
	switch {
	case f.FieldType == "fieldset", f.FieldType == "array" && mode == "keyed":
		return map[string]any{}
	case listValued[f.FieldType], f.FieldType == "select" && multiple:
		return []any{}
	}
	return ""
}

// errTooLong stops a rendering past ComputeMaxLength; errCancelled one past
// ComputeTimeout.
var (
	errTooLong   = errors.New("too long")  //nolint:gochecknoglobals
	errCancelled = errors.New("cancelled") //nolint:gochecknoglobals
)

// textFunc is the function every printing action ends in: a value as
// text/template prints it, a missing one as "".
const textFunc = "_fieldkit_text"

// tickFunc is the function renderTemplate calls at the start of every range
// iteration and of every template's body, so a rendering past its
// time stops even while it prints nothing.
const tickFunc = "_fieldkit_tick"

// renderTemplate renders one template over view, or says why it could not.
func renderTemplate(source string, view map[string]any, helpers *templateHelpers) (string, *Warning) {
	var cancelled atomic.Bool
	funcs := helpers.funcs(&cancelled)
	tmpl, err := template.New(templateName).Funcs(funcs).Parse(source)
	if err != nil {
		return "", &Warning{Code: WarningComputeFailed, Message: err.Error()}
	}
	for _, t := range tmpl.Templates() {
		if t.Tree != nil && t.Tree.Root != nil {
			// The main template's dot is the data's root; a defined one's is
			// whatever it is called with.
			var at scope
			if t.Name() == tmpl.Name() {
				at = scope{dot: []string{}, rooted: true}
			}
			// Every template's body ticks, the main one's too: a template
			// that only calls templates prints nothing, ranges over nothing
			// and calls no helper, and text/template's depth limit stops
			// only one that goes deep. A chain of defines each calling the
			// next twice stays shallow and fans out — forty of them are 2^40
			// calls — so without a tick an abandoned rendering would never
			// notice it was cancelled (fieldkit#577).
			t.Tree.Root.Nodes = slices.Insert(t.Tree.Root.Nodes, 0, parse.Node(tickAction()))
			rewriteList(t.Tree.Root, at)
		}
	}
	out := &limitedWriter{cancelled: &cancelled}
	done := make(chan error, 1)
	go func() {
		defer func() {
			// A helper's panic is a failure of this Field, never of Compute.
			if r := recover(); r != nil {
				done <- fmt.Errorf("%v", r)
			}
		}()
		done <- tmpl.Execute(out, view)
	}()
	timer := time.NewTimer(ComputeTimeout)
	defer timer.Stop()
	select {
	case err = <-done:
	case <-timer.C:
		// The rendering goroutine stops at its next write, helper call,
		// range iteration or template call; nobody waits for it.
		cancelled.Store(true)
		return "", &Warning{Code: WarningComputeTimeout, Message: fmt.Sprintf("the template rendered longer than %s", ComputeTimeout)}
	}
	switch {
	case errors.Is(err, errTooLong):
		return "", &Warning{Code: WarningComputeTooLong, Message: fmt.Sprintf("the rendering holds more than %d characters", ComputeMaxLength)}
	case err != nil:
		return "", &Warning{Code: WarningComputeFailed, Message: err.Error()}
	}
	return out.b.String(), nil
}

// limitedWriter holds a rendering up to ComputeMaxLength runes, and refuses
// to write past it or once its rendering is cancelled.
type limitedWriter struct {
	b         strings.Builder
	runes     int
	cancelled *atomic.Bool
}

func (w *limitedWriter) Write(p []byte) (int, error) {
	if w.cancelled.Load() {
		return 0, errCancelled
	}
	w.runes += utf8.RuneCount(p)
	if w.runes > ComputeMaxLength {
		return 0, errTooLong
	}
	return w.b.Write(p)
}

// The helpers that read the Field behind their argument — plain a rich_text
// Field's Text Type, label a choice Field's Options — cannot learn it from the
// value alone, so renderTemplate rewrites every call of one to pass, before
// the argument, where it was read: `label .kind` and `.kind | label` both
// become label "kind" "kind" . <value> — its path, its key and the record it
// is the key of.
//
// The record comes first: where the argument is a key read off a record
// (`.kind`, `.a.kind`, `$.kind`, `$row.kind`), the helper evaluates that
// record too and looks its Fields up in recordFields — which is how a Block's
// `kind` is read against the Block Type that Block names, though two Block
// Types each hold a `kind` of their own (fieldkit#576). Where it is not (a
// with's dot, `label .`), the path names the Field through the children of
// the containers on the way: known where the argument is read from the root
// (`.a.b` at the top, `$.a.b` anywhere), from a with's dot, or from a range's
// element; anywhere else it is "". A path cannot enter a Block, whose Fields
// depend on its _type: `{{with .kind}}{{label .}}{{end}}` in a Block fails.

// pathHelpers are the helpers whose call gets the path of its argument.
var pathHelpers = map[string]bool{"plain": true, "label": true} //nolint:gochecknoglobals

// scope is where a part of a template reads: the path its dot stands for
// (nil: unknown), and whether its $ is the data's root — in the main
// template, never in a defined one, whose $ is what it was called with.
type scope struct {
	dot    []string
	rooted bool
}

// rewriteList rewrites the helper calls of a list read at a scope, and makes
// each range body tick (renderTemplate makes each template's body tick).
func rewriteList(list *parse.ListNode, at scope) {
	if list == nil {
		return
	}
	for _, node := range list.Nodes {
		switch n := node.(type) {
		case *parse.ActionNode:
			rewritePipe(n.Pipe, at)
			if len(n.Pipe.Decl) == 0 {
				// What an action prints goes through textFunc, which prints
				// a missing value as nothing where text/template would
				// print "<no value>": a key no Field names, read where
				// fillEmpty could not reach.
				n.Pipe.Cmds = append(n.Pipe.Cmds, &parse.CommandNode{
					NodeType: parse.NodeCommand,
					Args:     []parse.Node{&parse.IdentifierNode{NodeType: parse.NodeIdentifier, Ident: textFunc}},
				})
			}
		case *parse.IfNode:
			rewritePipe(n.Pipe, at)
			rewriteList(n.List, at)
			rewriteList(n.ElseList, at)
		case *parse.WithNode:
			rewritePipe(n.Pipe, at)
			rewriteList(n.List, scope{dot: pipePath(n.Pipe, at), rooted: at.rooted})
			rewriteList(n.ElseList, at)
		case *parse.RangeNode:
			rewritePipe(n.Pipe, at)
			n.List.Nodes = slices.Insert(n.List.Nodes, 0, parse.Node(tickAction()))
			// A range's element is addressed by the Field it ranges over:
			// a row's Fields are that Field's children.
			rewriteList(n.List, scope{dot: pipePath(n.Pipe, at), rooted: at.rooted})
			rewriteList(n.ElseList, at)
		case *parse.TemplateNode:
			rewritePipe(n.Pipe, at)
		}
	}
}

// tickAction is {{_fieldkit_tick}}, which prints nothing.
func tickAction() *parse.ActionNode {
	return &parse.ActionNode{NodeType: parse.NodeAction, Pipe: &parse.PipeNode{
		NodeType: parse.NodePipe,
		Cmds: []*parse.CommandNode{{
			NodeType: parse.NodeCommand,
			Args:     []parse.Node{&parse.IdentifierNode{NodeType: parse.NodeIdentifier, Ident: tickFunc}},
		}},
	}}
}

// rewritePipe passes each path helper its argument's path.
func rewritePipe(pipe *parse.PipeNode, at scope) {
	if pipe == nil {
		return
	}
	for i, cmd := range pipe.Cmds {
		for _, arg := range cmd.Args {
			if inner, ok := arg.(*parse.PipeNode); ok {
				rewritePipe(inner, at)
			}
		}
		ident, ok := cmd.Args[0].(*parse.IdentifierNode)
		if !ok || !pathHelpers[ident.Ident] {
			continue
		}
		// The argument is the call's own, or what the pipe's previous
		// command hands it.
		var argument parse.Node
		switch {
		case len(cmd.Args) > 1:
			argument = cmd.Args[1]
		case i > 0 && len(pipe.Cmds[i-1].Args) == 1:
			argument = pipe.Cmds[i-1].Args[0]
		}
		path := strings.Join(nodePath(argument, at), "/")
		key, record := keyOf(argument)
		cmd.Args = slices.Insert(cmd.Args, 1, parse.Node(stringNode(path)), parse.Node(stringNode(key)), record)
	}
}

// stringNode is a string literal.
func stringNode(s string) *parse.StringNode {
	return &parse.StringNode{NodeType: parse.NodeString, Quoted: strconv.Quote(s), Text: s}
}

// keyOf is the key a node reads off a record and a node that reads that
// record — `.a.kind` reads "kind" off `.a`, `$row.kind` off `$row` — or ""
// and nil where the node reads no key.
func keyOf(node parse.Node) (string, parse.Node) {
	switch n := node.(type) {
	case *parse.FieldNode:
		last := len(n.Ident) - 1
		if last == 0 {
			return n.Ident[0], &parse.DotNode{NodeType: parse.NodeDot, Pos: n.Pos}
		}
		return n.Ident[last], &parse.FieldNode{NodeType: parse.NodeField, Pos: n.Pos, Ident: slices.Clone(n.Ident[:last])}
	case *parse.VariableNode:
		if last := len(n.Ident) - 1; last > 0 {
			return n.Ident[last], &parse.VariableNode{NodeType: parse.NodeVariable, Pos: n.Pos, Ident: slices.Clone(n.Ident[:last])}
		}
	}
	return "", &parse.NilNode{NodeType: parse.NodeNil}
}

// pipePath is the path a pipeline of one plain read stands for: with's new
// dot, a range's element.
func pipePath(pipe *parse.PipeNode, at scope) []string {
	if pipe == nil || len(pipe.Cmds) != 1 || len(pipe.Cmds[0].Args) != 1 {
		return nil
	}
	return nodePath(pipe.Cmds[0].Args[0], at)
}

// nodePath is the path of the Field a node reads, nil when it is not known.
func nodePath(node parse.Node, at scope) []string {
	switch n := node.(type) {
	case *parse.DotNode:
		return at.dot
	case *parse.FieldNode:
		if at.dot == nil {
			return nil
		}
		return append(slices.Clone(at.dot), n.Ident...)
	case *parse.VariableNode:
		if at.rooted && len(n.Ident) > 0 && n.Ident[0] == "$" {
			return slices.Clone(n.Ident[1:])
		}
	}
	return nil
}

// templateHelpers are the helpers of one Compute, over its Resolved Spec and
// the records of its data.
type templateHelpers struct {
	fields  []Field
	parts   map[string]map[string]json.RawMessage
	records recordFields
}

// funcs are the helpers for one rendering, each refusing to run once the
// rendering is cancelled.
func (h *templateHelpers) funcs(cancelled *atomic.Bool) template.FuncMap {
	alive := func() error {
		if cancelled.Load() {
			return errCancelled
		}
		return nil
	}
	return template.FuncMap{
		tickFunc: func() (string, error) { return "", alive() },
		// A missing value reaches a func's interface argument as nil.
		textFunc: func(v any) string {
			if v == nil {
				return ""
			}
			return fmt.Sprint(v)
		},
		"plain": func(path, key string, record, v any) (string, error) {
			if err := alive(); err != nil {
				return "", err
			}
			return h.plain(h.fieldOf(path, key, record), v)
		},
		"label": func(path, key string, record, v any) (any, error) {
			if err := alive(); err != nil {
				return nil, err
			}
			return h.label(path, h.fieldOf(path, key, record), v)
		},
		"printf": func(format string, args ...any) (string, error) {
			if err := alive(); err != nil {
				return "", err
			}
			if err := boundedFormat(format); err != nil {
				return "", err
			}
			return fmt.Sprintf(format, args...), nil
		},
		"date": func(layout string, v any) (string, error) {
			if err := alive(); err != nil {
				return "", err
			}
			return formatDate(layout, v)
		},
		"join": func(sep string, v any) (string, error) {
			if err := alive(); err != nil {
				return "", err
			}
			return joinItems(sep, v)
		},
	}
}

// formatWidths are the widths and precisions of a printf format's verbs,
// with their argument indexes.
var formatWidths = regexp.MustCompile(`%[-+# 0]*(?:\[\d+\])?(\*|\d+)?(?:\.(?:\[\d+\])?(\*|\d+))?`) //nolint:gochecknoglobals

// boundedFormat refuses a printf format whose width or precision could make
// a result past ComputeMaxLength: the limit on what a rendering writes is
// checked only once printf has built its result, so "%0999999999d" would
// allocate a gigabyte before it is refused. A width taken from an argument
// (*) is refused for the same reason.
func boundedFormat(format string) error {
	for _, m := range formatWidths.FindAllStringSubmatch(format, -1) {
		for _, width := range m[1:] {
			if width == "*" {
				return errors.New("printf: a width or precision from an argument")
			}
			if n, err := strconv.Atoi(width); width != "" && (err != nil || n > ComputeMaxLength) {
				return fmt.Errorf("printf: a width or precision over %d", ComputeMaxLength)
			}
		}
	}
	return nil
}

// fieldOf is the Field behind a helper's argument: the one of the record it
// was read off, by its key, when that record is one of the data's — its
// Fields say, and a key none of them names is no Field's; else the one its
// path names.
func (h *templateHelpers) fieldOf(path, key string, record any) *Field {
	if obj, ok := record.(map[string]any); ok && key != "" {
		if indexed, known := h.records[recordKey(obj)]; known {
			return fieldNamed(indexed.fields, key)
		}
	}
	return h.fieldAt(path)
}

// fieldAt is the Field a path names, through the children of the
// containers on the way (a Fieldset's record, a row's Fields — a linked
// Virtual Table's Row Spec is its children once resolved); nil when none,
// and for a path into a Block, whose Fields its _type decides.
func (h *templateHelpers) fieldAt(path string) *Field {
	if path == "" {
		return nil
	}
	fields := h.fields
	var found *Field
	for _, segment := range strings.Split(path, "/") {
		found = fieldNamed(fields, segment)
		if found == nil {
			return nil
		}
		fields = found.Children
	}
	return found
}

// plain is a value as one line of plain text: a rich_text document's
// reading text, through the Text Type of its Field f when it is known, its
// blocks separated by a space; a string as it is, a line break a space (a
// textarea's). Unset reads as "".
func (h *templateHelpers) plain(f *Field, v any) (string, error) {
	switch x := v.(type) {
	case nil:
		return "", nil
	case string:
		return oneLine(x), nil
	case map[string]any:
		if f != nil && f.FieldType == "rich_text" {
			return oneLine(richTextText(*f, nil, x, h.parts)), nil
		}
		var symbols vocabulary.SymbolSet
		text, err := vocabulary.Text(x, symbols)
		if err != nil {
			return "", fmt.Errorf("plain: %w", err)
		}
		return oneLine(text), nil
	}
	return "", fmt.Errorf("plain: %T is no text", v)
}

// oneLine is text with each line break a space: knkeditor's reading text
// puts each block on a line of its own.
func oneLine(text string) string {
	return strings.NewReplacer("\r\n", " ", "\n", " ", "\r", " ").Replace(text)
}

// label is the Option Label of a key of its Field f's, at path, and of a list
// of keys their labels in the Options' order. A key no Option has reads as
// "", as it yields no text (choiceText). Unset reads as "".
func (h *templateHelpers) label(path string, f *Field, v any) (any, error) {
	if v == nil || v == "" {
		return "", nil
	}
	if f == nil {
		return nil, errors.New("label: its argument is no choice Field's value")
	}
	options := choiceOptions(settingsObject(*f))
	if len(options) == 0 {
		return nil, fmt.Errorf("label: %s has no Options", path)
	}
	switch x := v.(type) {
	case string:
		return optionLabel(options, x), nil
	case []any:
		labels := []any{}
		for _, key := range inOptionOrder(options, x) {
			if label := optionLabel(options, key); label != "" {
				labels = append(labels, label)
			}
		}
		return labels, nil
	}
	return nil, fmt.Errorf("label: %T is no Option key", v)
}

// dateLayouts are the forms a date value is read in: a date-time as RFC
// 3339, with or without its zone or seconds, and a date.
var dateLayouts = []string{time.RFC3339Nano, "2006-01-02T15:04:05", "2006-01-02T15:04", time.DateOnly} //nolint:gochecknoglobals

// formatDate is a date or date-time value formatted with a Go layout. Unset
// reads as "", as a missing value does.
func formatDate(layout string, v any) (string, error) {
	if v == nil {
		return "", nil
	}
	s, ok := v.(string)
	if !ok {
		return "", fmt.Errorf("date: %T is no date", v)
	}
	if s == "" {
		return "", nil
	}
	for _, l := range dateLayouts {
		if t, err := time.Parse(l, s); err == nil {
			return t.Format(layout), nil
		}
	}
	return "", fmt.Errorf("date: %q is no date", s)
}

// joinItems is a list's items joined by sep, each a string, a number or a
// boolean as the template prints it. Unset reads as "".
func joinItems(sep string, v any) (string, error) {
	if v == nil || v == "" {
		return "", nil
	}
	items, ok := v.([]any)
	if !ok {
		return "", fmt.Errorf("join: %T is no list", v)
	}
	parts := make([]string, 0, len(items))
	for _, item := range items {
		switch x := item.(type) {
		case string, float64, bool:
			parts = append(parts, fmt.Sprint(x))
		default:
			return "", fmt.Errorf("join: an item of %T is no text", item)
		}
	}
	return strings.Join(parts, sep), nil
}
