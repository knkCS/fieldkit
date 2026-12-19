package fieldkit

import (
	"bytes"
	"encoding/json"
	"slices"
)

// The caps every value obeys, whatever its type, so that no stored document
// can be pathological. TS's VALUE_CAPS holds the same numbers.
const (
	// MaxItems is the most items an array, or keys an object, may hold in a
	// value. More is CodeTooManyItems.
	MaxItems = 10_000
	// MaxStringBytes is the most UTF-8 bytes a string in a value may hold:
	// 1 MiB. More is CodeTooManyBytes.
	MaxStringBytes = 1 << 20
	// MaxDepth is the deepest an array or object may sit in a value: the
	// data's root is depth 0, its values depth 1. Deeper is CodeTooDeep. It
	// counts fieldkit's structure only: what a rich-text document nests inside
	// itself is knkeditor's to limit (ADR-0025).
	MaxDepth = 128
)

// markerTypes are the Field Types that hold no value: the layout Markers.
// TS's zod builder skips the same two.
var markerTypes = map[string]bool{"section": true, "card": true} //nolint:gochecknoglobals

// valueRule checks one Field's value, already canonical and not Unset,
// against its type's rules — exactly what the type's toZodType checks in TS.
// settings are the Field's canonical settings ({} when Unset). Paths are
// relative to the value ("" is the value itself).
type valueRule func(f Field, settings map[string]any, value any, errs *valueErrors)

// ValidateValue checks a Content's stored data against a Spec, with the
// answers TS's validateValue gives (ADR-0018): every value-producing Field's
// value is checked by exactly what its type's toZodType checks, no more and
// no fewer. Checks that span Contents — unique, whether a Reference's target
// or a Lookup's id exists — are the caller's.
//
// On top of the types' rules, ADR-0021:
//
//   - Unset — absent, null, "", [] or {} — is one state. A required Field
//     whose value is Unset is CodeRequired; an optional one is valid, and its
//     type is not checked. 0 and false are values.
//   - A key holding an Unset value, at any depth and whether or not the Spec
//     names it, is CodeNotCanonical: Unset is stored as absent. Array items
//     are kept whatever they hold, so [null] is one item, not Unset.
//   - MaxItems, MaxStringBytes and MaxDepth are enforced as
//     CodeTooManyItems, CodeTooManyBytes and CodeTooDeep, over the whole
//     document — keys the Spec does not name, and the number of keys at the
//     root, included. Data beyond a cap reports only the caps it breaks:
//     nothing else is checked.
//
// Both stop at a rich_text document (ADR-0025): a rich_text Field's value that
// is an object holding anything is knkeditor's inside, checked by its rules
// alone — an attribute holding null, or "attributes": {}, is the document's
// own, neither stripped nor CodeNotCanonical — and MaxDepth counts no level
// inside it. A rich_text value of {} or null is still Unset at the Field.
// MaxItems and MaxStringBytes count the whole document, inside included.
//
// The containers dispatch what they hold to its own types (ADR-0007): a
// group's or virtual_table's rows and a resolved fieldset's record are
// checked against their children, a block against its Block Type's Fields,
// a Reference's values against its Reference Spec, at every depth. Every row
// and Reference node carries an _id (ADR-0023) — a row without one is
// CodeMissingID at the row, a repeat within its array (for a Reference Tree,
// anywhere in the tree) CodeDuplicateID at the repeat.
//
// Paths are /-separated from the data's root: a Field is its Accessor, an
// object entry its key, and an array item its _id where it holds a
// well-formed one no earlier item holds, its index otherwise. Numbers are
// read as JS reads them (float64; beyond its range, ±Inf). Settings and
// validation are read in canonical form, so a "min": null is no minimum.
//
// Keys the Spec does not name are otherwise ignored, as the TS form's schema
// ignores them, and so are the Markers. A hidden Field is checked when its
// value is present, but never CodeRequired — no form can fill it — and
// neither is any Field inside it, at any depth (#223 D4) — and so is a Field
// whose config.condition does not hold against its record (ADR-0032), whose
// value is kept and checked, never refused for being there. Data that is not a
// JSON object is one CodeInvalidType at ""; empty data is {}.
//
// A rich_text value is checked by knkeditor (rich_text.go). Without a
// Resolved Spec there is no Text Type to narrow it by, so it is checked
// against knkeditor's vocabulary alone: ValidateResolvedValue checks it
// against the Text Type its Field pins.
//
// A Reference's value carries no Blueprint id (ADR-0008, amended), so a
// Reference Field that links a Reference Spec for some Blueprints needs to be
// told whose Blueprint each target is (WithTargetBlueprints) to check its
// References' values; without it those values are an opaque record.
//
// A type the Catalogue does not list is not checked. This is ValidateValue
// against the embedded Catalogue; (*Catalogue).ValidateValue checks the types
// of a Catalogue that holds a section too.
func ValidateValue(spec Spec, data json.RawMessage, opts ...ValueOption) []Error {
	return DefaultCatalogue().ValidateValue(spec, data, opts...)
}

// ValidateValue is the package-level ValidateValue against this Catalogue.
func (c *Catalogue) ValidateValue(spec Spec, data json.RawMessage, opts ...ValueOption) []Error {
	o := valueOptionsOf(opts)
	return c.validateValue(spec, data, &richTextContext{admitAnnotations: o.admitAnnotations}, o)
}

// ValidateResolvedValue is ValidateValue against a Resolved Spec (ADR-0020):
// its Fields, and — for each rich_text Field — the Text Type its text_type
// setting pins, from the Resolved Spec's parts. A Text Type the parts do not
// hold, or one knkeditor cannot use, is one CodeInvalidRichText at the Field.
// A nil Resolved Spec has no Fields. opts are ValidateValue's.
func ValidateResolvedValue(resolved *ResolvedSpec, data json.RawMessage, opts ...ValueOption) []Error {
	return DefaultCatalogue().ValidateResolvedValue(resolved, data, opts...)
}

// ValidateResolvedValue is the package-level ValidateResolvedValue against
// this Catalogue.
func (c *Catalogue) ValidateResolvedValue(resolved *ResolvedSpec, data json.RawMessage, opts ...ValueOption) []Error {
	o := valueOptionsOf(opts)
	if resolved == nil {
		return c.validateValue(nil, data, &richTextContext{strict: true, admitAnnotations: o.admitAnnotations}, o)
	}
	return c.validateValue(resolved.Fields, data, &richTextContext{parts: resolved.Parts, strict: true, admitAnnotations: o.admitAnnotations}, o)
}

func (c *Catalogue) validateValue(spec Spec, data json.RawMessage, richText *richTextContext, o valueOptions) []Error {
	var raw any = map[string]any{}
	if len(bytes.TrimSpace(data)) > 0 {
		dec := json.NewDecoder(bytes.NewReader(data))
		dec.UseNumber()
		if err := dec.Decode(&raw); err != nil || dec.More() {
			return []Error{{Path: "", Code: CodeInvalidType}}
		}
		raw = toFloats(raw)
	}
	obj, ok := raw.(map[string]any)
	if !ok {
		return []Error{{Path: "", Code: CodeInvalidType}}
	}

	// The caps come first and cover the whole document, keys the Spec does
	// not name included: nothing else walks a document beyond them.
	errs := &valueErrors{ctx: &valueContext{catalogue: c, data: bytes.TrimSpace(data), decoded: obj, richText: richText, targetBlueprint: o.targetBlueprint}}
	documents := c.documentPaths(spec, obj, o.targetBlueprint)
	if capErrors(obj, "", documents, errs) {
		return errs.list
	}
	reportNonCanonical(obj, "", documents, errs)
	canonical, _ := stripUnsetAround(obj, "", documents).(map[string]any)

	validateFields(spec, canonical, "", errs)
	if len(errs.list) == 0 {
		return nil
	}
	return errs.list
}

// validateFields checks a record — the data's root, a row, a Fieldset's
// record — against the Fields that describe it, each by its own type's rule.
// It is the composer a container hands what it holds to (ADR-0007). path is
// the record's own.
func validateFields(fields []Field, record map[string]any, path string, errs *valueErrors) {
	for _, f := range fields {
		if markerTypes[f.FieldType] {
			continue
		}
		// A hidden Field is checked, but never required — no form can fill it
		// — and neither is any Field inside it, at any depth (#223 D4). A
		// Field whose Condition does not hold in its record is one (ADR-0032):
		// a value left behind on it is still checked, and no error.
		hidden := errs.ctx.inHidden() || isHidden(f) || !conditionHolds(f, record, fields)
		// A Template Text is never required either (ADR-0034): a template
		// that cannot render stores Unset, and the save must go through.
		if hidden || computedTypes[f.FieldType] {
			f.Config.Required = false
		}
		container, isContainer := containerRuleFor(f.FieldType)
		rule, ok := errs.catalogue().valueRule(f.FieldType)
		if !ok && !isContainer {
			continue
		}
		at := joinPath(path, f.Config.APIAccessor)
		value, present := record[f.Config.APIAccessor]
		if !present {
			if f.Config.Required {
				errs.add(at, CodeRequired, nil)
			}
			continue
		}
		settings, _ := canonicalSettings(f.Settings)
		settingsObj, _ := settings.(map[string]any)
		if settingsObj == nil {
			settingsObj = map[string]any{}
		}
		leave := errs.ctx.enterHidden(hidden)
		if isContainer {
			container(f, settingsObj, value, at, errs)
		} else {
			sub := &valueErrors{ctx: errs.ctx, base: at}
			rule(f, settingsObj, value, sub)
			for _, e := range sub.list {
				errs.add(at+e.Path, e.Code, e.Params)
			}
		}
		leave()
	}
}

// isHidden reports whether a Field is hidden: a UI flag (#223 D4) — the Field
// still holds data, which is validated, and yields its edges.
func isHidden(f Field) bool {
	return f.Config.Hidden != nil && *f.Config.Hidden
}

// inHidden reports whether the Fields being validated sit inside a hidden
// Field, where none is required.
func (c *valueContext) inHidden() bool {
	return c != nil && c.hidden
}

// enterHidden marks what a Field holds as inside a hidden Field while its
// rule runs, when hidden; the func it returns restores the mark as it was.
func (c *valueContext) enterHidden(hidden bool) func() {
	if c == nil || !hidden || c.hidden {
		return func() {}
	}
	c.hidden = true
	return func() { c.hidden = false }
}

// ValueOption configures ValidateValue, Edges and Texts, and SchemaFields'
// Merge (AdmitAnnotations).
type ValueOption func(*valueOptions)

type valueOptions struct {
	targetBlueprint  func(contentID string) string
	admitAnnotations bool
}

// AdmitAnnotations validates and merges a working value (contenthub ADR 0010,
// contenthub#358): rich text may hold Annotations — the comment anchors and
// suggestions knkeditor's comment and suggestion extensions write, which it
// calls review state (its AdmitReviewState, knkeditor ADR 0006) — each in the
// shape its extension stores. contenthub validates a Branch's saves this way, and merges a
// Branch's values this way (SchemaFields). Without it a rich_text value
// holding Annotations is invalid_rich_text, as a Release, Delivery and an
// import validate it: nothing released holds Annotations. Every other type
// is checked as without it. TS's ValueContext.admitAnnotations.
func AdmitAnnotations() ValueOption {
	return func(o *valueOptions) { o.admitAnnotations = true }
}

// WithTargetBlueprints says whose Blueprint each referenced Content is — ""
// when not known — so a Reference Field that links a Reference Spec checks
// and walks each Reference's values against the Reference Spec its target's
// Blueprint has (ADR-0008, amended). TS's ValueContext.targetBlueprint.
func WithTargetBlueprints(blueprintOf func(contentID string) string) ValueOption {
	return func(o *valueOptions) { o.targetBlueprint = blueprintOf }
}

func valueOptionsOf(opts []ValueOption) valueOptions {
	var o valueOptions
	for _, opt := range opts {
		opt(&o)
	}
	return o
}

// valueErrors collects errors, each {path, code} once, as TS does, and
// carries what the value rules are told beside the Spec (ValueOption).
type valueErrors struct {
	list []Error
	seen map[string]bool
	// ctx is what the whole run shares, for the rules that need more than
	// their value: rich_text's (rich_text.go).
	ctx *valueContext
	// base is the absolute path of the value a valueRule checks, whose own
	// paths are relative to it: what a section type's TypeEnv hands the
	// composer, so a child it validates is checked at its real place.
	base string
}

// catalogue is the Catalogue the run checks against, nil when none was
// given — which knows the built-in types alone.
func (v *valueErrors) catalogue() *Catalogue {
	if v.ctx == nil {
		return nil
	}
	return v.ctx.catalogue
}

func (v *valueErrors) add(path, code string, params map[string]any) {
	key := code + "\x00" + path
	if v.seen[key] {
		return
	}
	if v.seen == nil {
		v.seen = map[string]bool{}
	}
	v.seen[key] = true
	v.list = append(v.list, Error{Path: path, Code: code, Params: params})
}

// reportNonCanonical reports every key holding an Unset value, at every
// depth. A reported key is not looked into: its whole value is Unset. Array
// items are kept whatever they hold, and looked into. A document is not
// looked into either: inside it, knkeditor's rules apply (ADR-0025).
func reportNonCanonical(value any, path string, documents map[string]bool, errs *valueErrors) {
	if documents[path] {
		return
	}
	switch x := value.(type) {
	case []any:
		segments := itemSegments(x)
		for i, item := range x {
			reportNonCanonical(item, joinPath(path, segments[i]), documents, errs)
		}
	case map[string]any:
		for _, key := range sortedKeys(x) {
			at := joinPath(path, key)
			if isUnset(stripUnsetAround(x[key], at, documents)) {
				errs.add(at, CodeNotCanonical, nil)
			} else {
				reportNonCanonical(x[key], at, documents, errs)
			}
		}
	}
}

// sortedKeys are an object's keys in order, so errors come in one order.
func sortedKeys(obj map[string]any) []string {
	keys := make([]string, 0, len(obj))
	for key := range obj {
		keys = append(keys, key)
	}
	slices.Sort(keys)
	return keys
}

// capErrors reports the caps a value breaks, and whether it broke any. A
// container beyond MaxDepth or MaxItems is not looked into. Inside a document
// no depth is counted (ADR-0025); its items and strings are. The path is
// kept as segments and joined only for an error: a document's inside may nest
// as deep as its JSON does, and a path per node would cost its depth each.
func capErrors(value any, path string, documents map[string]bool, errs *valueErrors) bool {
	broke := false
	var segments []string
	at := func() string { return joinPath(path, segments...) }
	tooDeep := func(depth int) bool {
		if depth <= MaxDepth {
			return false
		}
		errs.add(at(), CodeTooDeep, map[string]any{"maximum": MaxDepth})
		broke = true
		return true
	}
	tooMany := func(size int) bool {
		if size <= MaxItems {
			return false
		}
		errs.add(at(), CodeTooManyItems, map[string]any{"maximum": MaxItems})
		broke = true
		return true
	}
	// depth is -1 inside a document, where none is counted.
	var walk func(node any, depth int)
	enter := func(segment string, node any, depth int) {
		segments = append(segments, segment)
		walk(node, depth)
		segments = segments[:len(segments)-1]
	}
	walk = func(node any, depth int) {
		switch x := node.(type) {
		case string:
			if len(x) > MaxStringBytes {
				errs.add(at(), CodeTooManyBytes, map[string]any{"maximum": MaxStringBytes})
				broke = true
			}
		case []any:
			if tooDeep(depth) || tooMany(len(x)) {
				return
			}
			ids := itemSegments(x)
			for i, item := range x {
				enter(ids[i], item, below(depth))
			}
		case map[string]any:
			if tooDeep(depth) || tooMany(len(x)) {
				return
			}
			inner := below(depth)
			if depth >= 0 && documents[at()] {
				inner = -1
			}
			for _, key := range sortedKeys(x) {
				enter(key, x[key], inner)
			}
		}
	}
	walk(value, 0)
	return broke
}

// below is the depth of a container's items: one deeper, or still uncounted
// inside a document.
func below(depth int) int {
	if depth < 0 {
		return depth
	}
	return depth + 1
}
