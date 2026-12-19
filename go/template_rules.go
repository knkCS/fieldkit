package fieldkit

import (
	"maps"
	"slices"
	"strconv"
	"strings"
	"text/template/parse"
	"unicode/utf8"
)

// A Template Text's template rules (ADR-0034): ValidateSpec refuses a
// template that could not render meaningfully, at the Field's
// settings/template with CodeInvalidTemplate, its reason and the place in the
// template (1-based line and column, the column in characters) as Params.
// Go only: TS has no Go-template parser and checks only that the template is
// a non-empty string — ADR-0034's named departure from ADR-0018.
//
// The reasons, each the Params' "reason":
//
//   - "syntax": the template does not parse (Params "message": the parser's
//     own words). Nothing else is then checked.
//   - "unknown_function": a function other than Compute's helpers and
//     text/template's built-ins ("function").
//   - "unknown_field": a path that names no Field ("field": the path as
//     written) — read at the root, outside a with or range body, or as $.…
//     anywhere in the main template. A path inside a with or range body
//     reads a dot this check does not follow everywhere, so it is not
//     refused for naming nothing.
//   - "through_list": a path continuing past a list Field — a Group's,
//     Virtual Table's or Blocks' rows, a Reference Tree, a list of values —
//     which a template reaches only by range (or join): .authors.name.
//   - "wrong_type": a helper whose argument is a path to a Field of a type
//     it does not read ("helper", "field"): plain on what is no rich_text,
//     text or textarea; label on what has no Options (no select, radio or
//     checkboxes); date on what is no date; join on what is no list of
//     values (a Group's rows are ranged over, not joined).
//   - "reads_computed": a path naming a computed_text, its own or another's
//     ("field"), so no rendering waits on another (Compute reads one as "").
//
// Every fault but a syntax error is reported, each once where it is.

// The reasons of a CodeInvalidTemplate. Part of the data contract, as the
// codes are: added, never renamed (ADR-0019).
const (
	templateSyntax          = "syntax"
	templateUnknownFunction = "unknown_function"
	templateUnknownField    = "unknown_field"
	templateThroughList     = "through_list"
	templateWrongType       = "wrong_type"
	templateReadsComputed   = "reads_computed"
)

// templateFuncs are the functions a template may call: text/template's
// built-ins and Compute's helpers. Compute's own internal functions
// (textFunc, tickFunc) are not among them: an author has no use for them.
var templateFuncs = map[string]bool{ //nolint:gochecknoglobals
	"and": true, "call": true, "html": true, "index": true, "slice": true, "js": true,
	"len": true, "not": true, "or": true, "print": true, "printf": true, "println": true,
	"urlquery": true, "eq": true, "ge": true, "gt": true, "le": true, "lt": true, "ne": true,
	"plain": true, "label": true, "date": true, "join": true,
}

// helperReads are the types each helper reads its argument as. join's is
// any list (isListField), so it is not here.
var helperReads = map[string]map[string]bool{ //nolint:gochecknoglobals
	"plain": {"rich_text": true, "text": true, "textarea": true},
	"label": {"select": true, "radio": true, "checkboxes": true},
	// The Catalogue's one date type: a date-time is a date value with a
	// time (RFC 3339), which Compute's date reads all the same.
	"date": {"date": true},
}

// helperValueArg is the index of the argument each helper reads a value
// from; the arguments before it are literals (date's layout, join's
// separator). Without it, the helper reads the pipeline's value.
var helperValueArg = map[string]int{"plain": 1, "label": 1, "date": 2, "join": 2} //nolint:gochecknoglobals

// templateErrors are the faults of one Template Text's template, read
// against root, the Spec's top-level Fields. Their paths are "" — the
// caller's settings/template.
func (c *Catalogue) templateErrors(source string, root []Field) []Error {
	trees, err := parseTemplate(source)
	if err != nil {
		line, column := templatePosition(source, syntaxErrorOffset(source, err))
		return []Error{{Code: CodeInvalidTemplate, Params: map[string]any{
			"reason": templateSyntax, "line": line, "column": column, "message": syntaxMessage(err),
		}}}
	}
	ck := &templateCheck{c: c, source: source, root: root}
	// trees is a map: its names are sorted, so the faults come in one order.
	for _, name := range slices.Sorted(maps.Keys(trees)) {
		tree := trees[name]
		at := templateScope{}
		if name == templateName {
			// The main template's dot is the data's root; a defined
			// template's is whatever it is called with.
			at = templateScope{record: root, known: true, checked: true, rooted: true}
		}
		ck.list(tree.Root, at)
	}
	return ck.errs
}

// templateName is the name the main template is parsed under, here and in
// Compute's renderTemplate.
const templateName = "template"

// parseTemplate parses a template as Compute does, every function name
// accepted, so an unknown one is a fault with its place rather than a
// syntax error with a line.
func parseTemplate(source string) (map[string]*parse.Tree, error) {
	tree := parse.New(templateName)
	tree.Mode = parse.SkipFuncCheck
	trees := map[string]*parse.Tree{}
	_, err := tree.Parse(source, "", "", trees)
	return trees, err
}

// syntaxErrorOffset is the byte offset in source of the action a syntax
// error is about. text/template reports a line only, so the action is found
// by parsing ever longer prefixes, each ending after a "}}" on or past that
// line: the first that fails for another reason than ending too soon ends in
// the faulty action. A template whose every such prefix parses fails at its
// end — a missing {{end}} — or in an action never closed. At most
// maxSyntaxProbes prefixes are parsed, so a long template cannot make this
// quadratic; past them the error is placed at the start of its line. A "}}"
// inside a string or a comment may end a prefix early and so move the place
// to an earlier action of the line; the template is refused all the same.
func syntaxErrorOffset(source string, err error) int {
	line := syntaxErrorLine(err)
	lineStart := 0
	for n := 1; n < line; n++ {
		next := strings.IndexByte(source[lineStart:], '\n')
		if next < 0 {
			break
		}
		lineStart += next + 1
	}
	probes := 0
	for end := lineStart; ; {
		i := strings.Index(source[end:], "}}")
		if i < 0 {
			break
		}
		end += i + len("}}")
		if probes++; probes > maxSyntaxProbes {
			return lineStart
		}
		if _, perr := parseTemplate(source[:end]); perr != nil && !endsTooSoon(perr) {
			return actionStart(source, end-len("}}"))
		}
	}
	if strings.Contains(err.Error(), "unclosed action") {
		if open := strings.LastIndex(source, "{{"); open >= 0 {
			return open
		}
	}
	return len(source)
}

// maxSyntaxProbes is how many prefixes syntaxErrorOffset parses at most.
const maxSyntaxProbes = 64

// syntaxErrorLine is the line text/template's parse error names, 1 when it
// names none: "template: template:3: unexpected {{end}}".
func syntaxErrorLine(err error) int {
	rest, ok := strings.CutPrefix(err.Error(), "template: "+templateName+":")
	if !ok {
		return 1
	}
	digits, _, _ := strings.Cut(rest, ":")
	if n, convErr := strconv.Atoi(digits); convErr == nil && n > 0 {
		return n
	}
	return 1
}

// endsTooSoon is whether a parse error only says the template ended before
// a structure it opened did.
func endsTooSoon(err error) bool {
	return strings.Contains(err.Error(), "unexpected EOF")
}

// actionStart is the offset of the "{{" opening the action that closes at
// close.
func actionStart(source string, close int) int {
	if open := strings.LastIndex(source[:close], "{{"); open >= 0 {
		return open
	}
	return close
}

// syntaxMessage is a parse error without text/template's "template: name:line:"
// prefix, which names nothing an author wrote.
func syntaxMessage(err error) string {
	msg := err.Error()
	prefix := "template: " + templateName + ":"
	if rest, ok := strings.CutPrefix(msg, prefix); ok {
		if _, after, found := strings.Cut(rest, ": "); found {
			return after
		}
	}
	return msg
}

// templatePosition is a byte offset as a 1-based line and column, the column
// counted in characters, as an author's editor counts them.
func templatePosition(source string, offset int) (line, column int) {
	before := source[:min(offset, len(source))]
	line = 1 + strings.Count(before, "\n")
	lineStart := strings.LastIndex(before, "\n") + 1
	return line, 1 + utf8.RuneCountInString(before[lineStart:])
}

// nodeStart is the byte offset where a node starts in its template. The
// parser places a path of several segments at the segment after its first
// — .info.court at .court, $.court at .court — so such a path is moved back
// to its start.
func nodeStart(node parse.Node) int {
	start := int(node.Position())
	switch n := node.(type) {
	case *parse.FieldNode:
		if len(n.Ident) > 1 {
			start -= len("." + n.Ident[0])
		}
	case *parse.VariableNode:
		if len(n.Ident) > 1 {
			start -= len(n.Ident[0])
		}
	}
	return start
}

// templateScope is what a part of a template reads its dot as.
type templateScope struct {
	// record is the Fields of the record dot is (the root, a Fieldset's, a
	// Group's row), when known is true and field is nil.
	record []Field
	// field is the Field whose value dot is (with .court).
	field *Field
	// known is whether dot is known at all.
	known bool
	// checked is whether a path from dot naming no Field is refused: at
	// the root, outside with and range bodies.
	checked bool
	// rooted is whether $ is the data's root: in the main template.
	rooted bool
}

// templateCheck collects the faults of one template.
type templateCheck struct {
	c      *Catalogue
	source string
	root   []Field
	errs   []Error
}

func (ck *templateCheck) fault(node parse.Node, reason string, params map[string]any) {
	line, column := templatePosition(ck.source, nodeStart(node))
	if params == nil {
		params = map[string]any{}
	}
	params["reason"], params["line"], params["column"] = reason, line, column
	ck.errs = append(ck.errs, Error{Code: CodeInvalidTemplate, Params: params})
}

func (ck *templateCheck) list(list *parse.ListNode, at templateScope) {
	if list == nil {
		return
	}
	for _, node := range list.Nodes {
		switch n := node.(type) {
		case *parse.ActionNode:
			ck.pipe(n.Pipe, at)
		case *parse.IfNode:
			ck.pipe(n.Pipe, at)
			ck.list(n.List, at)
			ck.list(n.ElseList, at)
		case *parse.WithNode:
			ck.pipe(n.Pipe, at)
			ck.list(n.List, ck.inner(n.Pipe, at, false))
			ck.list(n.ElseList, at)
		case *parse.RangeNode:
			ck.pipe(n.Pipe, at)
			ck.list(n.List, ck.inner(n.Pipe, at, true))
			ck.list(n.ElseList, at)
		case *parse.TemplateNode:
			ck.pipe(n.Pipe, at)
		}
	}
}

// inner is the scope of a with's or range's body: its dot is what the
// pipeline reads — for a range, one row of it — and a path from it naming
// nothing is no longer refused.
func (ck *templateCheck) inner(pipe *parse.PipeNode, at templateScope, ranging bool) templateScope {
	body := templateScope{rooted: at.rooted}
	if pipe == nil || len(pipe.Cmds) != 1 || len(pipe.Cmds[0].Args) != 1 {
		return body
	}
	target := ck.resolve(pipe.Cmds[0].Args[0], at)
	switch {
	case target.unknown || target.fault != "":
	case target.field == nil:
		// The root itself: with $, with . at the root.
		if !ranging {
			body.record, body.known = target.record, true
		}
	case ranging:
		// A row of a Group or Virtual Table holds its children; any other
		// list's item is not followed.
		if t := target.field.FieldType; t == "group" || t == "virtual_table" {
			body.record, body.known = target.field.Children, true
		}
	case target.field.FieldType == "fieldset" && len(target.field.Children) > 0:
		body.record, body.known = target.field.Children, true
	default:
		body.field, body.known = target.field, true
	}
	return body
}

// pipe checks a pipeline's functions, paths and helper arguments.
func (ck *templateCheck) pipe(pipe *parse.PipeNode, at templateScope) {
	if pipe == nil {
		return
	}
	for i, cmd := range pipe.Cmds {
		for _, arg := range cmd.Args {
			ck.arg(arg, at)
		}
		ident, ok := cmd.Args[0].(*parse.IdentifierNode)
		if !ok {
			continue
		}
		valueArg, helper := helperValueArg[ident.Ident]
		if !helper {
			continue
		}
		var value parse.Node
		switch {
		case len(cmd.Args) > valueArg:
			value = cmd.Args[valueArg]
		case len(cmd.Args) == valueArg && i > 0 && len(pipe.Cmds[i-1].Args) == 1:
			value = pipe.Cmds[i-1].Args[0]
		}
		if value == nil {
			continue
		}
		target := ck.resolve(value, at)
		if target.field == nil || target.fault != "" {
			continue
		}
		if !helperTakes(ident.Ident, *target.field) {
			ck.fault(ident, templateWrongType, map[string]any{"helper": ident.Ident, "field": value.String()})
		}
	}
}

// helperTakes is whether a helper reads a value of f's type.
func helperTakes(helper string, f Field) bool {
	if helper == "join" {
		// join prints a list of values; a list of records fails to render.
		return isListField(f) && !rowLists[f.FieldType]
	}
	return helperReads[helper][f.FieldType]
}

// arg checks one argument of a command: a function it names, a path it
// reads, and any pipeline inside it.
func (ck *templateCheck) arg(node parse.Node, at templateScope) {
	switch n := node.(type) {
	case *parse.IdentifierNode:
		if !templateFuncs[n.Ident] {
			ck.fault(n, templateUnknownFunction, map[string]any{"function": n.Ident})
		}
	case *parse.PipeNode:
		ck.pipe(n, at)
	case *parse.ChainNode:
		ck.arg(n.Node, at)
	case *parse.FieldNode, *parse.VariableNode:
		target := ck.resolve(n, at)
		if target.fault != "" && (target.checked || target.fault != templateUnknownField) {
			ck.fault(n, target.fault, map[string]any{"field": n.String()})
		}
	}
}

// templateTarget is what a path reads.
type templateTarget struct {
	// field is the Field the path names; nil for a record (the root), or
	// when unknown or faulty.
	field  *Field
	record []Field
	// unknown is whether the path cannot be followed: a variable, a dot
	// this check does not follow, a linked Fieldset's inside.
	unknown bool
	// fault is why the path is refused, "" for none.
	fault string
	// checked is whether naming no Field is refused where it is read.
	checked bool
}

// resolve follows a node reading a path to what it names.
func (ck *templateCheck) resolve(node parse.Node, at templateScope) templateTarget {
	switch n := node.(type) {
	case *parse.DotNode:
		if !at.known {
			return templateTarget{unknown: true}
		}
		return templateTarget{field: at.field, record: at.record}
	case *parse.FieldNode:
		if !at.known || at.field != nil {
			// A path past a with's value is not followed.
			return templateTarget{unknown: true}
		}
		t := ck.resolvePath(at.record, n.Ident)
		t.checked = at.checked
		return t
	case *parse.VariableNode:
		if !at.rooted || n.Ident[0] != "$" {
			return templateTarget{unknown: true}
		}
		if len(n.Ident) == 1 {
			return templateTarget{record: ck.root}
		}
		t := ck.resolvePath(ck.root, n.Ident[1:])
		t.checked = true
		return t
	}
	return templateTarget{unknown: true}
}

// resolvePath follows a path's segments through the Fields of a record.
func (ck *templateCheck) resolvePath(record []Field, segments []string) templateTarget {
	fields := record
	for i, segment := range segments {
		f := fieldNamed(fields, segment)
		switch {
		case f == nil:
			return templateTarget{fault: templateUnknownField}
		case computedTypes[f.FieldType]:
			return templateTarget{fault: templateReadsComputed}
		case i == len(segments)-1:
			return templateTarget{field: f}
		case f.FieldType == "array" && arrayMode(*f) == "keyed":
			// A keyed Array's keys are its settings', not Fields.
			return templateTarget{unknown: true}
		case isListField(*f):
			return templateTarget{fault: templateThroughList}
		case f.FieldType == "fieldset" && len(f.Children) == 0 && ck.c.linkedBlueprint(f.FieldType, settingsObject(*f)) != "":
			// A linked Fieldset holds Fields once resolved
			// (ValidateResolvedSpec); until then its inside is unknown.
			return templateTarget{unknown: true}
		case f.FieldType != "fieldset" && !scalarValued[f.FieldType]:
			// A value that is an object of its own — a Single Reference's
			// {id, pin, values}, a rich_text document — has keys that are
			// no Fields: .ref.id renders, so it is not refused.
			return templateTarget{unknown: true}
		}
		fields = f.Children
	}
	return templateTarget{record: record}
}

// scalarValued are the types whose value is a string, a number or a
// boolean: a path continuing past one names nothing.
var scalarValued = map[string]bool{ //nolint:gochecknoglobals
	"text": true, "textarea": true, "slug": true, "email": true, "url": true,
	"number": true, "boolean": true, "date": true, "time": true, "color": true,
	"code": true, "markdown": true, "select": true, "radio": true, "lookup": true,
}

// rowLists are the list types whose items are records — rows, Blocks,
// References — which join cannot print: only range reaches them.
var rowLists = map[string]bool{"group": true, "virtual_table": true, "blocks": true, "reference": true} //nolint:gochecknoglobals

// isListField is whether a Field's value is a list, as Compute reads it.
func isListField(f Field) bool {
	settings := settingsObject(f)
	if mode, _ := settings["mode"].(string); f.FieldType == "array" && mode == "keyed" {
		return false
	}
	multiple, _ := settings["multiple"].(bool)
	return listValued[f.FieldType] || f.FieldType == "select" && multiple
}

func arrayMode(f Field) string {
	mode, _ := settingsObject(f)["mode"].(string)
	return mode
}
