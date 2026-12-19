import type { FieldTypePlugin } from "../plugin";
import { arrayPlugin } from "./array";
import { blocksPlugin } from "./blocks";
import { booleanPlugin } from "./boolean";
import { cardPlugin } from "./card";
import { checkboxesPlugin } from "./checkboxes";
import { codePlugin } from "./code";
import { colorPlugin } from "./color";
import { computedTextPlugin } from "./computed-text";
import { datePlugin } from "./date";
import { emailPlugin } from "./email";
import { fieldsetPlugin } from "./fieldset";
import { groupPlugin } from "./group";
import { listPlugin } from "./list";
import { lookupPlugin } from "./lookup";
import { markdownPlugin } from "./markdown";
import { mediaPlugin } from "./media";
import { numberPlugin } from "./number";
import { radioPlugin } from "./radio";
import { createReferencePlugin, referencePlugin } from "./reference";
import { richTextPlugin } from "./rich-text";
import { sectionPlugin } from "./section";
import { selectPlugin } from "./select";
import { singleReferencePlugin } from "./single-reference";
import { slugPlugin } from "./slug";
import { textPlugin } from "./text";
import { textareaPlugin } from "./textarea";
import { timePlugin } from "./time";
import { urlPlugin } from "./url";
import { virtualTablePlugin } from "./virtual-table";

// biome-ignore lint/suspicious/noExplicitAny: heterogeneous plugin array requires widening the generic
export const simpleFieldTypes: FieldTypePlugin<any>[] = [
	textPlugin,
	textareaPlugin,
	numberPlugin,
	booleanPlugin,
	colorPlugin,
	emailPlugin,
	urlPlugin,
	timePlugin,
	datePlugin,
	slugPlugin,
];

// biome-ignore lint/suspicious/noExplicitAny: heterogeneous plugin array requires widening the generic
export const selectionFieldTypes: FieldTypePlugin<any>[] = [
	selectPlugin,
	radioPlugin,
	checkboxesPlugin,
	// Picking one thing from a set, like the three above it — the difference
	// being that a Source holds the set, not the Field (ADR-0015).
	lookupPlugin,
];

// biome-ignore lint/suspicious/noExplicitAny: heterogeneous plugin array requires widening the generic
export const structuralFieldTypes: FieldTypePlugin<any>[] = [
	sectionPlugin,
	cardPlugin,
	groupPlugin,
	fieldsetPlugin,
	blocksPlugin,
	arrayPlugin,
	listPlugin,
];

// biome-ignore lint/suspicious/noExplicitAny: heterogeneous plugin array requires widening the generic
export const complexTextFieldTypes: FieldTypePlugin<any>[] = [
	markdownPlugin,
	codePlugin,
	richTextPlugin,
	// Text the server composes from the other fields (ADR-0034).
	computedTextPlugin,
];

// biome-ignore lint/suspicious/noExplicitAny: heterogeneous plugin array requires widening the generic
export const referenceFieldTypes: FieldTypePlugin<any>[] = [
	referencePlugin,
	singleReferencePlugin,
	mediaPlugin,
	virtualTablePlugin,
];

/** All built-in field type plugins. */
// biome-ignore lint/suspicious/noExplicitAny: heterogeneous plugin array requires widening the generic
export const builtInFieldTypes: FieldTypePlugin<any>[] = [
	...simpleFieldTypes,
	...selectionFieldTypes,
	...structuralFieldTypes,
	...complexTextFieldTypes,
	...referenceFieldTypes,
];

export {
	textPlugin,
	textareaPlugin,
	numberPlugin,
	booleanPlugin,
	colorPlugin,
	emailPlugin,
	urlPlugin,
	timePlugin,
	datePlugin,
	slugPlugin,
	selectPlugin,
	radioPlugin,
	checkboxesPlugin,
	lookupPlugin,
	sectionPlugin,
	cardPlugin,
	groupPlugin,
	fieldsetPlugin,
	blocksPlugin,
	arrayPlugin,
	listPlugin,
	markdownPlugin,
	codePlugin,
	richTextPlugin,
	computedTextPlugin,
	referencePlugin,
	singleReferencePlugin,
	mediaPlugin,
	virtualTablePlugin,
	// The factory a Consumer mints its own reference-shaped type with, and
	// which `referencePlugin` above is itself minted by (ADR-0010).
	createReferencePlugin,
};

export type { ArraySettings } from "./array";
export type { BlockDefinition, BlocksSettings } from "./blocks";
export type { CheckboxesSettings } from "./checkboxes";
export type { CodeSettings } from "./code";
export type { ColorSettings } from "./color";
export type { ComputedTextSettings } from "./computed-text";
export type { DateSettings } from "./date";
export type { EmailSettings } from "./email";
export type { FieldsetSettings } from "./fieldset";
export type { GroupSettings } from "./group";
export type { ListSettings } from "./list";
export type { LookupSettings } from "./lookup";
export type { MarkdownSettings } from "./markdown";
export type { MediaSettings } from "./media";
export type { NumberSettings } from "./number";
export type { RadioSettings } from "./radio";
export type { ReferencePluginOptions, ReferenceSettings } from "./reference";
// How the two Reference caps are read — the one place that says an unset cap
// is no cap, and the one place `max_depth`'s count of levels becomes the depth
// index the tree model works in.
export { referenceDepthCeiling, referenceItemCap } from "./reference";
export type { RichTextSettings } from "./rich-text";
export type { SelectSettings } from "./select";
export type { SingleReferenceSettings } from "./single-reference";
export type { SlugSettings } from "./slug";
// Settings types
export type { TextSettings } from "./text";
export type { TextareaSettings } from "./textarea";
export type { UrlSettings } from "./url";
export type { VirtualTableSettings } from "./virtual-table";
