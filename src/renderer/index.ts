// @knkcs/fieldkit/renderer — Field renderer

export {
	DEFAULT_REFERENCE_CELL_LABELS,
	type ReferenceCellLabels,
} from "../table/cells/reference-cell-labels";
// Adapters
export type {
	BlueprintPurpose,
	BlueprintSearchQuery,
	BlueprintSummary,
	ContentPin,
	DataPage,
	DataQuery,
	FieldKitAdapters,
	LookupItem,
	LookupSearchQuery,
	LookupSearchResult,
	LookupSource,
	MediaFilter,
	MediaItem,
	MediaUploadContext,
	OutdatedPin,
	PickerPage,
	PickerResolveQuery,
	PickerSearchQuery,
	PinnedContent,
	PinTarget,
	ReferenceItem,
	ReferenceSearchQuery,
	ReferenceSearchResult,
	ReplacementPreviewRequest,
	ResolvedChoice,
	ResolvedMediaItem,
	TextTypeSummary,
	TocNode,
} from "./adapters";
export type { FieldComponentProps } from "./field-component";
export { FieldComponent } from "./field-component";
export { FieldErrorBoundary } from "./field-error-boundary";
export type { FieldRendererProps } from "./field-renderer";
// Components
export { FieldRenderer } from "./field-renderer";
// A field type's own strings, from SpecForm's `labels.fieldTypes`: a Consumer's
// plugin reads its own with `useFieldTypeLabels(typeId, defaults)`.
export {
	type FieldTypeLabels,
	FieldTypeLabelsProvider,
	useFieldTypeLabels,
} from "./field-type-labels";
// Read mode's "nothing to show" em dash, for a Consumer writing a plugin's
// `readComponent` (see `ReadProps` in `/schema`): read mode renders this for
// an empty value before any plugin is consulted, and a read component
// rendering its own dash for a malformed one should render the same thing.
export { EmptyReadValue } from "./fields/empty-value";
// What `ReferenceTreeStrings.insert` takes: the insertion strip's sentence (#554).
export type { InsertStrings } from "./fields/reference-destination";
// The Reference Tree control — the rows *inside* the Reference Field, not the
// Field itself — exported so a Consumer can assemble a reference-shaped type
// around it rather than rebuild one (ADR-0010). Feed it `readReferenceTree`'s
// rows from `/schema`; resolving `names` is the Consumer's own job, since only
// its Adapter can. `depthCeiling` is a depth index, roots being 0 —
// `referenceDepthCeiling` in `/schema` converts a `max_depth` setting into one.
// `onInsert` is what puts the insertion strips on the tree: it is asked to find
// a Content for the gap somebody clicked, and hands back the write that puts
// one there (ADR-0012). Without it there are no strips, since only a Consumer's
// own Adapter can produce a Reference. The request also carries `destination` —
// the sentence the strip announced, including any rows it will adopt — to be
// shown by whatever opens next, rather than phrased a second time.
// `renderRowContent` and `renderRowActions` draw a row of the Consumer's own,
// handed the row's default content and actions in a `ReferenceRowContext`
// (#485).
export {
	type ReferenceInsertRequest,
	type ReferenceRowContext,
	ReferenceTree,
	type ReferenceTreeProps,
	type ReferenceTreeStrings,
} from "./fields/reference-tree";
// The built-in types' own keys under `labels.fieldTypes`, with their English
// (fieldkit#306): `virtual_table`, and `reference` / `single_reference` for
// their table cells — a Consumer types its translations against these.
export {
	DEFAULT_VIRTUAL_TABLE_LABELS,
	type VirtualTableLabels,
} from "./fields/virtual-table-labels";
export type { FieldKitProviderProps } from "./provider";
// Provider
export { FieldKitProvider, useFieldKit } from "./provider";
// SpecForm
export {
	SpecForm,
	type SpecFormLabels,
	type SpecFormProps,
} from "./spec-form/spec-form";
