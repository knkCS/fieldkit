// @knkcs/fieldkit/publishing — the opt-in publishing package (ADR-0002,
// amended): Field Types only knkCMS's publishing services use, which nothing
// registers by default. A Consumer opts in by adding them to the plugins it
// passes — `[...builtInFieldTypes, ...publishingFieldTypes]` — to
// FieldKitProvider, the editor, validateSpec, validateValue and the rest.
//
// Their Catalogue section is its own file, `go/publishing/catalogue.json`,
// shipped as `@knkcs/fieldkit/publishing/catalogue.json` and embedded by the
// Go package `github.com/knkcs/fieldkit/go/publishing`.
//
// Their editing UI is optional until it is ported (the Manipulation Tree's
// is: ManipulationTreeField, #486): a Consumer attaches its own by spreading a
// plugin — `{ ...outlineTreePlugin, fieldComponent: Mine }` — and passing that
// instead.

import type { FieldTypePlugin } from "../schema/plugin";
import { manipulationTreePlugin } from "./field-types/manipulation-tree";
import { outlineTreePlugin } from "./field-types/outline-tree";
import { referenceFilterPlugin } from "./field-types/reference-filter";
import { templateTextPlugin } from "./field-types/template-text";
import { tiOverlayPlugin } from "./field-types/ti-overlay";

export type {
	ManipulationIntent,
	ManipulationMode,
	ManipulationNode,
	ManipulationOrigin,
	ManipulationReplacement,
	ManipulationTreeSettings,
} from "./field-types/manipulation-tree";
export {
	MANIPULATION_INTENTS,
	MANIPULATION_MODES,
	MANIPULATION_ORIGINS,
} from "./field-types/manipulation-tree";
export type {
	OutlineNode,
	OutlineNodeOrigin,
	OutlineTreeSettings,
} from "./field-types/outline-tree";
export { OUTLINE_NODE_ORIGINS } from "./field-types/outline-tree";
export type { ReferenceFilterSettings } from "./field-types/reference-filter";
export {
	EXCLUDE_EDGE_KIND,
	referenceFilterEdges,
} from "./field-types/reference-filter";
export type { TemplateTextSettings } from "./field-types/template-text";
export type {
	InlineAnchor,
	TiOverlayEntry,
	TiOverlaySettings,
	TiOverlayValue,
} from "./field-types/ti-overlay";
export {
	ANCHOR_EDGE_KIND,
	INLINE_ANCHOR_WINDOW,
	inlineAnchorSchema,
	TI_SET_KIND,
	TI_SET_PIN,
	TiOverlayCell,
	TiOverlayField,
	tiOverlayEdges,
	tiOverlayEntrySchema,
	tiOverlayPlugin,
} from "./field-types/ti-overlay";
export { ManipulationTreeField } from "./fields/manipulation-tree-field";
export {
	DEFAULT_MANIPULATION_TREE_LABELS,
	type ManipulationTreeLabels,
} from "./fields/manipulation-tree-labels";
export { ManipulationTreeRead } from "./fields/manipulation-tree-read";
export { OutlineTreeCell, OutlineTreeField } from "./fields/outline-tree-view";
export { UnportedField } from "./fields/unported-field";
export {
	manipulationTreePlugin,
	outlineTreePlugin,
	referenceFilterPlugin,
	templateTextPlugin,
};

/** Every publishing type: the publishing Catalogue section's plugins. */
// biome-ignore lint/suspicious/noExplicitAny: heterogeneous plugin array requires widening the generic
export const publishingFieldTypes: FieldTypePlugin<any>[] = [
	manipulationTreePlugin,
	referenceFilterPlugin,
	outlineTreePlugin,
	templateTextPlugin,
	tiOverlayPlugin,
];
