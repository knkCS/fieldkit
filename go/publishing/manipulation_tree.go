package publishing

import (
	"encoding/json"
	"slices"
	"strconv"
	"strings"
	"unicode"

	fieldkit "github.com/knkcs/fieldkit/go"
)

// manipulationTree is manipulation_tree: a Title's composition (contenthub
// ADRs 0007, 0009), a Reference Tree whose every node says what it does with
// the Content it names. A node is {_id, id, intent, pin?, values?, with?,
// mode?, covers?, origin?, moved?, children?} (ADR-0033). It shares the Reference Tree's rules through fieldkit.TypeEnv —
// the tree-wide _ids and caps, the Reference Spec an include's values follow,
// Compare and Merge per node — so the two cannot drift. What an intent does to
// a Title is contenthub's manipulation engine, not this. TS's
// src/publishing/field-types/manipulation-tree.ts is the other half.
var manipulationTree = fieldkit.TypeCode{ //nolint:gochecknoglobals
	Settings:  fieldkit.ReferenceSettings,
	HeldSpecs: manipulationTreeSpecs,
	Value:     manipulationTreeValue,
	Edges:     manipulationTreeEdges,
	Records:   manipulationTreeRecords,
	Compare:   manipulationTreeCompare,
	Merge:     manipulationTreeMerge,
	MintIDs:   manipulationTreeMint,
}

// The intents a node may hold (TS's MANIPULATION_INTENTS), each also the kind
// of the edge it yields.
const (
	IntentInclude  = "include"
	IntentExclude  = "exclude"
	IntentReplace  = "replace"
	IntentAnnotate = "annotate"
)

// intents are the four, in TS's order.
var intents = []string{IntentInclude, IntentExclude, IntentReplace, IntentAnnotate} //nolint:gochecknoglobals

// The modes an exclude or a replace takes (TS's MANIPULATION_MODES,
// ADR-0033): the node and its branch (the default, when mode is absent), the
// node alone, or only its children — the node then counting as included.
const (
	ModeItemWithChildren = "itemWithChildren"
	ModeItemOnly         = "itemOnly"
	ModeChildrenOnly     = "childrenOnly"
)

// modes are the three, in TS's order.
var modes = []string{ModeItemWithChildren, ModeItemOnly, ModeChildrenOnly} //nolint:gochecknoglobals

// The origins a node records (TS's MANIPULATION_ORIGINS): expanded from a
// table of contents, or placed by hand.
const (
	OriginTOC    = "toc"
	OriginManual = "manual"
)

// origins are the two, in TS's order.
var origins = []string{OriginTOC, OriginManual} //nolint:gochecknoglobals

// removes reports whether a node takes something out of the Title: an
// exclude or a replace, whatever its mode.
func removes(node map[string]any) bool {
	intent, _ := node["intent"].(string)
	return intent == IntentExclude || intent == IntentReplace
}

// keepsItself reports whether an exclude or a replace counts as included: a
// childrenOnly one, which holds an include's values and yields an include
// edge (ADR-0033).
func keepsItself(node map[string]any) bool {
	mode, _ := node["mode"].(string)
	return removes(node) && mode == ModeChildrenOnly
}

// valuesIntent is the intent whose values a node holds: a childrenOnly
// exclude or replace an include's, any other node its own intent's.
func valuesIntent(node map[string]any) string {
	if keepsItself(node) {
		return IntentInclude
	}
	intent, _ := node["intent"].(string)
	return intent
}

// annotationSpec is the setting holding the node-level Reference Spec an
// annotate node's values follow.
const annotationSpec = "annotation_spec"

// manipulationTreeSpecs are the Specs its settings hold, all in the
// reference_spec Position: a Reference Field's — the embedded spec, each
// linked one once resolved — and the node-level annotation_spec. A list that
// does not decode as Fields is CodeInvalidSetting at it.
func manipulationTreeSpecs(raw json.RawMessage) ([]fieldkit.HeldSpec, []fieldkit.Error) {
	held, errs := fieldkit.ReferenceSpecs(raw)
	var settings map[string]json.RawMessage
	if json.Unmarshal(raw, &settings) != nil {
		return held, errs
	}
	var items []json.RawMessage
	if json.Unmarshal(settings[annotationSpec], &items) != nil || len(items) == 0 {
		return held, errs
	}
	fields, ok := fieldkit.DecodeFieldList(items)
	if !ok {
		return held, append(errs, fieldkit.Error{Path: fieldkit.JoinPath("", "settings", annotationSpec), Code: fieldkit.CodeInvalidSetting})
	}
	return append(held, fieldkit.HeldSpec{
		Path:     fieldkit.JoinPath("", "settings", annotationSpec),
		At:       []string{annotationSpec},
		Fields:   fields,
		Position: fieldkit.PositionReferenceSpec,
	}), errs
}

// annotationFields are the node-level Reference Spec's Fields, read
// leniently from canonical settings: none when it is not a list of Fields.
func annotationFields(settings map[string]any) []fieldkit.Field {
	items, ok := settings[annotationSpec].([]any)
	if !ok {
		return nil
	}
	raw := make([]json.RawMessage, 0, len(items))
	for _, item := range items {
		b, err := json.Marshal(item)
		if err != nil {
			return nil
		}
		raw = append(raw, b)
	}
	fields, ok := fieldkit.DecodeFieldList(raw)
	if !ok {
		return nil
	}
	return fields
}

// manipulationTreeValue is the Go reading of its toZodType: a tree by the
// Reference Tree's rules (TypeEnv.ValidateTree), each node checked by
// manipulationNode, and the runs covers states checked across the tree
// (coversErrors).
func manipulationTreeValue(_ fieldkit.Field, settings map[string]any, value any, env fieldkit.TypeEnv) []fieldkit.Error {
	errs := env.ValidateTree(settings, value, func(node map[string]any, path string) []fieldkit.Error {
		return manipulationNode(settings, node, path, env)
	})
	return append(errs, coversErrors(value)...)
}

// readNode is a node in reading order — depth-first, a node before its
// branch — with its path and whether it is visible: not left out by itself
// (an exclude or replace that is not childrenOnly) nor by an ancestor (one
// whose branch goes with it: any mode but itemOnly).
type readNode struct {
	node    map[string]any
	path    string
	visible bool
}

// readingOrder is a tree's nodes in reading order, and the place of the first
// node holding each _id. Whether a node is hidden is read from the structure
// itself, a parent's answer handed down to its branch as TS hands it down —
// never keyed by path, which repeated _ids can make two nodes share. The
// paths are EachTreeNode's, which visits the same nodes in the same order.
func readingOrder(value any) ([]readNode, map[string]int) {
	var paths []string
	fieldkit.EachTreeNode(value, func(_ map[string]any, path string) {
		paths = append(paths, path)
	})
	var order []readNode
	at := map[string]int{}
	var read func(list []any, hidden bool)
	read = func(list []any, hidden bool) {
		for _, item := range list {
			node, ok := item.(map[string]any)
			if !ok {
				continue
			}
			if id, ok := node["_id"].(string); ok {
				if _, seen := at[id]; !seen {
					at[id] = len(order)
				}
			}
			order = append(order, readNode{node: node, path: paths[len(order)], visible: !hidden && (!removes(node) || keepsItself(node))})
			if children, ok := node["children"].([]any); ok {
				mode, _ := node["mode"].(string)
				read(children, hidden || removes(node) && mode != ModeItemOnly)
			}
		}
	}
	if list, ok := value.([]any); ok {
		read(list, false)
	}
	return order, at
}

// coversErrors are the runs covers states (ADR-0033), checked across the
// whole tree: on each replace whose covers is a list of strings, every entry
// must name — by the first node holding that _id — an exclude with
// itemWithChildren (coverable) after the
// previous member of the run (the replace itself first) in reading order,
// with no visible node between the two, and not one a replace earlier in
// reading order already covers. A run may cross a parent's end: reading order
// runs on past it. A failing run is one CodeInvalidValue at its covers, and
// covers nothing. TS's coversFailures.
func coversErrors(value any) []fieldkit.Error {
	order, at := readingOrder(value)
	// visibleBefore[k] counts the visible nodes of order[:k], so a stretch
	// between two members is checked in constant time.
	visibleBefore := make([]int, len(order)+1)
	for k, entry := range order {
		visibleBefore[k+1] = visibleBefore[k]
		if entry.visible {
			visibleBefore[k+1]++
		}
	}
	covered := map[string]bool{}
	var errs []fieldkit.Error
	for index, entry := range order {
		ids, ok := coverIDs(entry.node)
		if !ok || entry.node["intent"] != IntentReplace {
			continue
		}
		previous, holds := index, true
		for _, id := range ids {
			next, found := at[id]
			if !found || next <= previous || !coverable(order[next].node) ||
				covered[id] || visibleBefore[next]-visibleBefore[previous+1] > 0 {
				holds = false
				break
			}
			previous = next
		}
		if !holds {
			errs = append(errs, fieldkit.Error{Path: fieldkit.JoinPath(entry.path, "covers"), Code: fieldkit.CodeInvalidValue})
			continue
		}
		for _, id := range ids {
			covered[id] = true
		}
	}
	return errs
}

// coverable reports whether a node may be a run's covered member: an
// exclude with itemWithChildren (ADR-0033), mode absent or stated, so that a
// reader ignoring covers leaves it out with its branch all the same.
func coverable(node map[string]any) bool {
	mode, hasMode := node["mode"]
	return node["intent"] == IntentExclude && (!hasMode || mode == ModeItemWithChildren)
}

// coverIDs are a node's covers when it is a list of strings.
func coverIDs(node map[string]any) ([]string, bool) {
	items, ok := node["covers"].([]any)
	if !ok {
		return nil, false
	}
	ids := make([]string, 0, len(items))
	for _, item := range items {
		id, ok := item.(string)
		if !ok {
			return nil, false
		}
		ids = append(ids, id)
	}
	return ids, true
}

// manipulationNode checks one node's own keys, at path:
//
//   - id, a Content's, required; pin a string;
//   - intent required, a string, one of the four (CodeInvalidValue);
//   - with, when present, {id, pin?} as a Reference names a Content;
//     a replace node without one is CodeRequired at it, any other node with
//     one CodeInvalidValue;
//   - values: an include's against its Reference Spec, as a Reference's
//     (TypeEnv.ReferenceValues), and so a childrenOnly exclude's or
//     replace's, which counts as included; an annotate's against
//     annotation_spec; any other exclude or replace holding some is
//     CodeInvalidValue at them;
//   - mode, when present, a string (CodeInvalidType), one of the three
//     (CodeInvalidValue), and only on an exclude or a replace — on an include
//     or annotate one of the three is CodeInvalidValue at it;
//   - covers, when present, a list (CodeInvalidType) of strings
//     (CodeInvalidType at the entry), and only on a replace
//     (CodeInvalidValue); the runs it states are coversErrors';
//   - origin, when present, a string (CodeInvalidType), toc or manual
//     (CodeInvalidValue); moved, when present, true (CodeInvalidValue).
//
// A node whose intent is none of the four is checked no further by intent.
func manipulationNode(settings map[string]any, node map[string]any, path string, env fieldkit.TypeEnv) []fieldkit.Error {
	var errs []fieldkit.Error
	add := func(code string, segments ...string) {
		errs = append(errs, fieldkit.Error{Path: fieldkit.JoinPath(path, segments...), Code: code})
	}
	requiredString := func(obj map[string]any, key string, at ...string) {
		value, present := obj[key]
		if _, ok := value.(string); !present {
			add(fieldkit.CodeRequired, append(at, key)...)
		} else if !ok {
			add(fieldkit.CodeInvalidType, append(at, key)...)
		}
	}
	optionalString := func(obj map[string]any, key string, at ...string) {
		if value, present := obj[key]; present {
			if _, ok := value.(string); !ok {
				add(fieldkit.CodeInvalidType, append(at, key)...)
			}
		}
	}
	requiredString(node, "id")
	optionalString(node, "pin")
	with, hasWith := node["with"]
	if hasWith {
		if replacement, ok := with.(map[string]any); ok {
			requiredString(replacement, "id", "with")
			optionalString(replacement, "pin", "with")
		} else {
			add(fieldkit.CodeInvalidType, "with")
		}
	}
	enum := func(key string, allowed []string) {
		if value, present := node[key]; present {
			if s, ok := value.(string); !ok {
				add(fieldkit.CodeInvalidType, key)
			} else if !slices.Contains(allowed, s) {
				add(fieldkit.CodeInvalidValue, key)
			}
		}
	}
	enum("mode", modes)
	enum("origin", origins)
	if moved, present := node["moved"]; present && moved != true {
		add(fieldkit.CodeInvalidValue, "moved")
	}
	covers, hasCovers := node["covers"]
	if hasCovers {
		if items, ok := covers.([]any); ok {
			for i, item := range items {
				if _, ok := item.(string); !ok {
					add(fieldkit.CodeInvalidType, "covers", strconv.Itoa(i))
				}
			}
		} else {
			add(fieldkit.CodeInvalidType, "covers")
		}
	}
	value, hasIntent := node["intent"]
	intent, isString := value.(string)
	switch {
	case !hasIntent:
		add(fieldkit.CodeRequired, "intent")
	case !isString:
		add(fieldkit.CodeInvalidType, "intent")
	case !slices.Contains(intents, intent):
		add(fieldkit.CodeInvalidValue, "intent")
	}
	if !slices.Contains(intents, intent) {
		return errs
	}
	switch {
	case intent == IntentReplace && !hasWith:
		add(fieldkit.CodeRequired, "with")
	case intent != IntentReplace && hasWith:
		add(fieldkit.CodeInvalidValue, "with")
	}
	if mode, _ := node["mode"].(string); !removes(node) && slices.Contains(modes, mode) {
		add(fieldkit.CodeInvalidValue, "mode")
	}
	if _, isList := covers.([]any); isList && intent != IntentReplace {
		add(fieldkit.CodeInvalidValue, "covers")
	}
	switch valuesIntent(node) {
	case IntentInclude:
		errs = append(errs, env.ReferenceValues(settings, node, path)...)
	case IntentAnnotate:
		errs = append(errs, annotationValues(annotationFields(settings), node, path, env)...)
	default:
		if _, present := node["values"]; present {
			add(fieldkit.CodeInvalidValue, "values")
		}
	}
	return errs
}

// annotationValues checks an annotate node's values, at path plus "values",
// against the node-level Reference Spec through the composer
// (TypeEnv.ValidateFields): a record, a missing one an empty one — its
// required Fields missing — as a Reference's values are.
func annotationValues(fields []fieldkit.Field, node map[string]any, path string, env fieldkit.TypeEnv) []fieldkit.Error {
	at := fieldkit.JoinPath(path, "values")
	record := map[string]any{}
	if values, present := node["values"]; present {
		obj, ok := values.(map[string]any)
		if !ok {
			return []fieldkit.Error{{Path: at, Code: fieldkit.CodeInvalidType}}
		}
		record = obj
	}
	if env.ValidateFields == nil {
		return nil
	}
	errs := env.ValidateFields(fields, record)
	for i := range errs {
		errs[i].Path = at + errs[i].Path
	}
	return errs
}

// edgeTo is the edge a Content and its Pin make, of a kind; false when id
// names nothing.
func edgeTo(kind string, id, pin any, path string) (fieldkit.Edge, bool) {
	content, ok := named(id)
	if !ok {
		return fieldkit.Edge{}, false
	}
	target := fieldkit.Target{Content: content}
	if p, ok := named(pin); ok {
		target.Pin = p
	}
	return fieldkit.Edge{Path: path, Kind: kind, Target: target}, true
}

// named is a string that names something — not blank, as JS trims it.
func named(value any) (string, bool) {
	s, ok := value.(string)
	blank := strings.TrimFunc(s, func(r rune) bool {
		switch r {
		case '\t', '\n', '\v', '\f', '\r', '\u2028', '\u2029', '\ufeff':
			return true
		}
		return unicode.Is(unicode.Zs, r)
	}) == ""
	return s, ok && !blank
}

// manipulationTreeEdges are one edge per node, of its intent's kind, at the
// node's path, carrying its target and Pin; and a replace node's with — what
// the Title holds in its target's place — as an include edge at the node's
// path plus "with". A childrenOnly exclude or replace keeps its own Content,
// so its own edge is an include (ADR-0033); its children yield what their own
// intents say, a run's covered nodes, being excludes, exclude edges. A node
// whose intent is none of the four yields none.
// TS's manipulationTreeEdges.
func manipulationTreeEdges(_ fieldkit.Field, _ map[string]any, value any, _ fieldkit.TypeEnv) []fieldkit.Edge {
	var edges []fieldkit.Edge
	fieldkit.EachTreeNode(value, func(node map[string]any, path string) {
		intent, _ := node["intent"].(string)
		if !slices.Contains(intents, intent) {
			return
		}
		kind := intent
		if keepsItself(node) {
			kind = IntentInclude
		}
		if e, ok := edgeTo(kind, node["id"], node["pin"], path); ok {
			edges = append(edges, e)
		}
		if replacement, ok := node["with"].(map[string]any); ok && intent == IntentReplace {
			if e, ok := edgeTo(IntentInclude, replacement["id"], replacement["pin"], fieldkit.JoinPath(path, "with")); ok {
				edges = append(edges, e)
			}
		}
	})
	return edges
}

// nodeValuesSpec are the Fields a node's values follow, and whether they are
// known: an include's Reference Spec, chosen by its target's Blueprint where
// the Field links one, also for a childrenOnly exclude or replace; an
// annotate's the node-level Reference Spec.
func nodeValuesSpec(settings map[string]any, node map[string]any, env fieldkit.TypeEnv) ([]fieldkit.Field, bool) {
	switch valuesIntent(node) {
	case IntentAnnotate:
		return annotationFields(settings), true
	case IntentInclude:
		blueprint := ""
		if id, ok := node["id"].(string); ok {
			blueprint = env.TargetBlueprint(id)
		}
		return fieldkit.ReferenceSpecFor(settings, blueprint)
	}
	return nil, false
}

// manipulationTreeRecords are each include node's values — and each
// childrenOnly exclude's or replace's — against its Reference Spec and each annotate node's against the node-level one, for the
// walkers. TS's manipulationTreeRecords.
func manipulationTreeRecords(_ fieldkit.Field, settings map[string]any, value any, env fieldkit.TypeEnv) []fieldkit.HeldRecord {
	var records []fieldkit.HeldRecord
	fieldkit.EachTreeNode(value, func(node map[string]any, path string) {
		values, ok := node["values"].(map[string]any)
		if !ok {
			return
		}
		fields, known := nodeValuesSpec(settings, node, env)
		if known && len(fields) > 0 {
			records = append(records, fieldkit.HeldRecord{Fields: fields, Record: values, Path: fieldkit.JoinPath(path, "values")})
		}
	})
	return records
}

// nodeFields describe a node's record for Compare and Merge, given the node
// as each side holds it: its values as a record of the Spec they follow — the
// embedded Reference Spec for an include or a childrenOnly exclude or
// replace, where the Field links none, and annotation_spec for an annotate —
// when every side agrees on which; otherwise, key by key as whole values. id,
// pin, intent, with, mode, covers, origin and moved are whole values; the
// parent and position are the tree's.
func nodeFields(f fieldkit.Field) func(nodes ...map[string]any) []fieldkit.Field {
	settings := canonicalSettings(f.Settings)
	return func(nodes ...map[string]any) []fieldkit.Field {
		values := fieldkit.Field{FieldType: "fieldset", Config: fieldkit.Config{APIAccessor: "values"}}
		// Read as strings: an intent of the wrong type — an object, say — is
		// no intent, and two of them must not be compared with != (a panic).
		intent := valuesIntent(nodes[0])
		for _, node := range nodes[1:] {
			if valuesIntent(node) != intent {
				return []fieldkit.Field{values}
			}
		}
		switch intent {
		case IntentAnnotate:
			values.Children = annotationFields(settings)
		case IntentInclude:
			if fields, known := fieldkit.ReferenceSpecFor(settings, ""); known {
				values.Children = fields
			}
		}
		return []fieldkit.Field{values}
	}
}

// canonicalSettings are a Field's settings decoded as the hooks receive them,
// {} when they are not an object. Only what nodeFields reads matters here —
// Specs and blueprints entries — and none of it holds a number.
func canonicalSettings(raw json.RawMessage) map[string]any {
	var settings map[string]any
	if json.Unmarshal(raw, &settings) != nil || settings == nil {
		return map[string]any{}
	}
	return settings
}

// manipulationTreeCompare compares per node by _id, as a Reference Tree does.
func manipulationTreeCompare(f fieldkit.Field, a, b any, env fieldkit.TypeEnv) (bool, *fieldkit.CompareDetail, error) {
	return env.CompareTree(f, a, b, nodeFields(f))
}

// manipulationTreeMerge merges per node by _id, as a Reference Tree does: a
// node's intent, target, Pin, with, mode, covers, origin, moved and parent
// each a field of it, its values per Field of the Spec they follow.
//
// A node's fields merge independently, but its intent governs the others:
// an exclude changed on one side and values added on the other would merge
// into an exclude holding values, which Value refuses. A merged node whose
// intent no longer admits its values or its with — or a replace that lost
// its with — is a Conflict at <_id>/intent, so a merge never answers with a
// value its own validation rejects. So is a mode or covers its intent does
// not admit; and a covers whose run no longer holds across the merged tree —
// a covered node the other side brought back, say — is a Conflict at
// <_id>/covers.
func manipulationTreeMerge(f fieldkit.Field, base, ours, theirs any, env fieldkit.TypeEnv) (any, []string, error) {
	merged, conflicts, err := env.MergeTree(f, base, ours, theirs, nodeFields(f))
	if err != nil || len(conflicts) > 0 {
		return merged, conflicts, err
	}
	fieldkit.EachTreeNode(merged, func(node map[string]any, path string) {
		if !coherent(node) {
			conflicts = append(conflicts, fieldkit.JoinPath(path, "intent"))
		}
	})
	for _, e := range coversErrors(merged) {
		conflicts = append(conflicts, e.Path)
	}
	if len(conflicts) > 0 {
		return nil, conflicts, nil
	}
	return merged, nil, nil
}

// coherent reports whether a node's intent admits what else it holds: values
// only on an include, an annotate or a childrenOnly exclude or replace, with
// on a replace and only there, a mode only on an exclude or a replace, covers
// only on a replace. A node whose intent is none of the four was so on some
// side already, and is Value's to report.
func coherent(node map[string]any) bool {
	intent, _ := node["intent"].(string)
	if !slices.Contains(intents, intent) {
		return true
	}
	_, hasValues := node["values"]
	_, hasWith := node["with"]
	_, hasMode := node["mode"]
	_, hasCovers := node["covers"]
	if held := valuesIntent(node); hasValues && held != IntentInclude && held != IntentAnnotate {
		return false
	}
	if hasMode && !removes(node) || hasCovers && intent != IntentReplace {
		return false
	}
	return hasWith == (intent == IntentReplace)
}

// manipulationTreeMint gives every node an _id where it has none. A node's
// values hold no rows — the reference_spec Position admits none — so nothing
// inside them needs one.
func manipulationTreeMint(_ fieldkit.Field, value any, env fieldkit.TypeEnv) any {
	env.MintTree(value)
	return value
}
