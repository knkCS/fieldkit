// src/renderer/adapters.ts
import type { BlueprintPurpose } from "../schema/adapter-capabilities";
import type { ValueCapability } from "../schema/plugin";
import type { PinningMode } from "../schema/reference";
import type {
	BlueprintSchemaAdapter,
	BlueprintSummary,
	PartFetcher,
} from "../schema/resolve-spec";
import type { Field } from "../schema/types";

/** Re-exported so the blueprint adapter's whole vocabulary is reachable from
 * the layer that declares it, as well as from `/schema` where it is defined
 * beside `BlueprintSchemaAdapter`. */
export type { BlueprintSummary };

export interface ReferenceItem {
	id: string;
	display_name: string;
	blueprint_id?: string;
	[key: string]: unknown;
}

/**
 * One page of a browse through the Contents a Reference may point at.
 *
 * A query object rather than positional arguments because a browsable picker
 * needs more than a string, and every part of it is optional to *honour* but
 * mandatory to *receive* — an Adapter that ignores `filters` still compiles
 * against the same type as one that implements them (ADR-0009).
 */
export interface ReferenceSearchQuery {
	/** The Blueprints the Field is constrained to. Empty means no constraint —
	 * fieldkit has no notion of a Blueprint kind (ADR-0002), so the Adapter
	 * decides. */
	blueprintIds: string[];
	/** What the person filling in the form typed. */
	query: string;
	/**
	 * The filter form's values, keyed by the Accessors of the Fields
	 * `getSearchFilters()` returned.
	 *
	 * **Opaque to fieldkit.** It collects these values with its own renderer
	 * and hands the record straight back without reading a single key — that
	 * is what keeps a Consumer's vocabulary (a status, an assigned user) out
	 * of fieldkit's catalogue.
	 */
	filters: Record<string, unknown>;
	/**
	 * The Contents this Field already references — what the picker must stop
	 * offering, since adding one again would put the same Content in the tree
	 * twice.
	 *
	 * **Optional, and additive.** An Adapter that honours it excludes them at
	 * the source, so its `total` counts exactly what it returned; one that
	 * ignores it is not wrong, only less precise — fieldkit drops them from the
	 * page it was handed either way, and the total it then shows is
	 * approximate. Not honouring it is a valid implementation, which is what
	 * the optional marker says, on the same terms as the optional methods below
	 * (ADR-0009). The marker also keeps this type *constructible* by a Consumer
	 * — one proxying, logging or re-issuing a query builds a
	 * `ReferenceSearchQuery` of its own, and must not have to learn a new field
	 * to keep compiling.
	 *
	 * Fieldkit itself always sends it, empty array included.
	 *
	 * It is the whole of what the Field holds, not its roots: a Content nested
	 * three levels down is already referenced too. For a Single Reference it is
	 * the one Content stored, so re-picking it is not offered as a change.
	 *
	 * This is a **policy about the picker, not about the value**: a Reference
	 * Tree keys its rows by path precisely so the same Content *can* appear
	 * twice, and nothing here refuses such a value.
	 */
	excludeIds?: string[];
	/**
	 * Sent `true` by the Manipulation Tree (`@knkcs/fieldkit/publishing`,
	 * ADR-0033) when it picks the one Content replacing a run of nodes — an
	 * NA-Vermerk, which a host generates. A host that can tell generated
	 * Contents offers only those; one that cannot ignores it and offers what it
	 * would otherwise. Absent everywhere else.
	 *
	 * **Optional, and additive**, on the terms of `excludeIds`: ignoring it is a
	 * valid implementation (ADR-0009), and fieldkit filters nothing by it.
	 */
	generatedOnly?: boolean;
	/** 1-based. */
	page: number;
	page_size: number;
}

/** What a {@link ReferenceSearchQuery} answers with: the page's Contents, and
 * how many there are in total. The total is what the picker's pagination is
 * built from — the Adapter is the only thing that knows it. */
export interface ReferenceSearchResult {
	items: ReferenceItem[];
	total: number;
}

/**
 * One thing a Reference may be pinned to, already normalised by the Adapter.
 *
 * Deliberately not a Release and not a Version: fieldkit models neither
 * (ADR-0002), so the Adapter flattens whichever it was asked for into an id to
 * store and words to read. The Field's `pin_mode` is what says which kind
 * these are — a target never says so itself, and neither does the stored Pin.
 */
export interface PinTarget {
	/** What a Reference's `pin` stores. The only part that is ever written. */
	id: string;
	/** What the person filling in the form reads — a Release's title, a
	 * Version's number, whatever the Consumer calls it. */
	label: string;
	/** A second line where one helps tell two targets apart: a publication
	 * date, an author, a tag. Optional because not every Consumer has one. */
	description?: string;
}

/**
 * One Content of a table of contents, as the reference Adapter's `toc`
 * answers it: the Content, the Pin the host chose for it, and the Contents
 * below it in the order the table of contents lists them.
 *
 * Shaped like a Manipulation Tree's node without its Intent (ADR-0033):
 * fieldkit turns each one into an `include` node of `origin: toc`, Pin as
 * returned. `pin` absent is a **Gap** — nothing to pin to on the date the host
 * expanded at — not an error.
 */
export interface TocNode {
	/** The Content's id. */
	id: string;
	/** The Release the host pinned it to; absent for a Gap. */
	pin?: string;
	children?: TocNode[];
}

/** A Content and the Pin it is named at, as a replacement names one. */
export interface PinnedContent {
	id: string;
	pin?: string;
}

/** What the reference Adapter's `previewReplacement` is asked to render: the
 * Content replacing, and the Contents it stands for in reading order. */
export interface ReplacementPreviewRequest {
	with: PinnedContent;
	covers: PinnedContent[];
}

/** A Content at the Pin a node holds — what the reference Adapter's
 * `outdatedPins` is asked about. Never a Gap: a node without a Pin has
 * nothing to be outdated. */
export interface ContentPin {
	/** The Content's id. */
	id: string;
	/** The Pin the tree holds for it. */
	pin: string;
}

/** One {@link ContentPin} the host finds outdated, and the newer Pin it
 * proposes in its place. */
export interface OutdatedPin extends ContentPin {
	/** The Pin raising it writes — the host's choice, read by fieldkit as an
	 * id like any other Pin. */
	proposed: string;
}

export interface MediaItem {
	id: string;
	filename: string;
	url: string;
	mime_type: string;
	size: number;
	[key: string]: unknown;
}

/**
 * A stored media id, named (ADR-0029). `deleted` marks an asset the Consumer
 * no longer holds — the field still lists it, marked, so a value pointing at
 * it stays readable and removable rather than turning into a bare id.
 */
export type ResolvedMediaItem = MediaItem & { deleted?: boolean };

/** What the media picker asks `browse` for (ADR-0029). */
export interface MediaFilter {
	/** The Field's `accept`, when it declares one. Absent means any type. */
	mime_types?: string[];
	/** What the person filling in the form typed. */
	query?: string;
}

/**
 * What an upload is for (ADR-0029): the Field whose control uploaded the
 * file, so the Consumer — not the Spec — decides where the upload is stored
 * (an asset type, a folder). Whatever else the Consumer needs to decide it
 * (the record being edited, its type) it closes over in its own adapter.
 */
export interface MediaUploadContext {
	field: Field;
}

/**
 * One thing a Lookup may point at, already normalised by the Source.
 *
 * Deliberately not a {@link ReferenceItem}: a Lookup does not point at a
 * Content. It points into a collection that lives somewhere else entirely — a
 * layout stylesheet, a printer profile — with no Blueprint, no Versions and no
 * Releases, so there is nothing here to pin to and nothing to resolve a
 * `display_name` from. Three parts, and the same three a {@link PinTarget} has,
 * for the same reason: an id to store, words to read, and a second line where
 * one helps tell two apart.
 */
export interface LookupItem {
	id: string;
	/** What the person filling in the form reads. */
	label: string;
	/** A second line where one helps tell two items apart. Optional because not
	 * every Source has one. */
	description?: string;
}

/**
 * One page of a search through a Source.
 *
 * A query object taking `page` and `page_size`, on exactly the terms
 * {@link ReferenceSearchQuery} does — one adapter surface, one way of asking
 * for a page. The atom underneath pages by opaque cursor; translating between
 * the two is fieldkit's job, not a Consumer's (see
 * `docs/adr/0015-lookup-is-generic-and-keyed-by-source.md`).
 */
export interface LookupSearchQuery {
	/** What the person filling in the form typed. Empty on the first open. */
	query: string;
	/** 1-based. */
	page: number;
	page_size: number;
}

/** What a {@link LookupSearchQuery} answers with: the page's items, and how
 * many there are in total. The total is the only thing that can say whether
 * there is another page — the Source is the only thing that knows it. */
export interface LookupSearchResult {
	items: LookupItem[];
	total: number;
}

/**
 * One external collection a `lookup` Field may point into, registered by the
 * Consumer under an id its Fields name.
 *
 * Fieldkit knows nothing about what is in a Source — not its name, not its
 * shape, not where it lives. It knows only how to ask (ADR-0002).
 */
export interface LookupSource {
	search: (query: LookupSearchQuery) => Promise<LookupSearchResult>;
	/**
	 * Turns stored ids back into readable items.
	 *
	 * **Optional on purpose** (ADR-0009). Without it a stored id reads as the
	 * id — visibly degraded rather than blank, and rather than an error. That is
	 * what a Consumer who has not implemented resolution should get.
	 *
	 * Ids with nothing behind them are simply absent from the answer, the way
	 * `reference.fetch` omits a Content that no longer exists; each of them then
	 * reads as its id too.
	 */
	resolveByIds?: (ids: string[]) => Promise<LookupItem[]>;
}

export interface DataQuery {
	page?: number;
	page_size?: number;
	sort_by?: string;
	sort_order?: "asc" | "desc";
}

export interface DataPage<T = Record<string, unknown>> {
	items: T[];
	total: number;
	page: number;
	page_size: number;
}

/**
 * One Text Type Release as an Author picks it: the Release id a `rich_text`
 * Field's `text_type` Pin stores (ADR-0020), and the name they recognise it
 * by. Thin on purpose, as {@link BlueprintSummary} is: searching must not cost
 * what fetching does. Extra keys pass through.
 */
export interface TextTypeSummary {
	/** The Text Type Release id a Pin stores. */
	id: string;
	name: string;
	[key: string]: unknown;
}

/** Which setting a Blueprint picker is choosing for — defined beside the
 * capabilities it decides (ADR-0027, amended), re-exported here for the
 * Adapter that is told it. */
export type { BlueprintPurpose };

/**
 * One request for a page of choices, the shape anker's `LookupSelect` asks in
 * (anker ADR-0002) and fieldkit hands through unchanged.
 */
export interface PickerSearchQuery {
	/** What the Author typed, after debouncing. Empty on the first open. */
	query: string;
	/** The `nextCursor` of the page before; absent for the first page. Opaque
	 * to fieldkit — whatever the Adapter handed out, handed back. */
	cursor?: string;
	/**
	 * Aborted once this request stops being the one the picker waits for — a
	 * newer query, the next page, the menu closing. Honouring it is a courtesy:
	 * a late answer is discarded either way.
	 */
	signal: AbortSignal;
}

/** A Blueprint picker's request: a {@link PickerSearchQuery} plus the setting
 * asking. */
export interface BlueprintSearchQuery extends PickerSearchQuery {
	purpose: BlueprintPurpose;
}

/** One page of choices. Omit `nextCursor` (or pass `null`) to say there are no
 * more. */
export interface PickerPage<T> {
	items: T[];
	nextCursor?: string | null;
}

/** Ids a setting already stores, to be named. */
export interface PickerResolveQuery {
	ids: string[];
	/** Aborted when the stored ids change again before the answer arrives. */
	signal: AbortSignal;
}

/**
 * A stored choice, named. `archived` marks one the Consumer no longer offers
 * — the picker still shows it, marked, so an existing setting stays readable
 * and removable.
 */
export type ResolvedChoice<T> = T & { archived?: boolean };

export interface FieldKitAdapters {
	/**
	 * The value capabilities another application provides for the Specs this
	 * Consumer authors (ADR-0027, amended, #433): blueprinthub's Blueprint
	 * editor has no Content or assets, but contenthub fills its Specs, so it
	 * declares `["reference.search", "media"]` and its type pickers offer
	 * Reference, Single Reference and Media again. Only value capabilities:
	 * a setting's picker searches here or is not offered. Pickers only — a
	 * field without its own Adapter still renders that it has no source, as
	 * in the editor's Try it.
	 */
	valuesFilledElsewhere?: readonly ValueCapability[];
	reference?: {
		search: (query: ReferenceSearchQuery) => Promise<ReferenceSearchResult>;
		fetch: (ids: string[]) => Promise<ReferenceItem[]>;
		/**
		 * What one Content offers to be pinned to, in the kind the Field's
		 * `pin_mode` asked for.
		 *
		 * **Optional, on the same terms as the two Spec methods below.** Without
		 * it a pinning Field degrades to offering the newest Version and nothing
		 * else — the same answer a Consumer gets from returning an empty list,
		 * and the same one this Field already shows while the targets are in
		 * flight or after a failed call. A Consumer that has not implemented
		 * pinning should get that rather than an error (ADR-0009).
		 *
		 * Absence is a configuration, not a failure, so it is **not** reported
		 * through `onError` — unlike a call that rejects, which is.
		 *
		 * Only the Adapter can know a Content's Releases or Versions, and it is
		 * the Adapter that normalises whichever kind was asked for into an id, a
		 * label and a description — so fieldkit models neither a Release nor a
		 * Version.
		 *
		 * Never called with `"none"` — a Field that does not pin never asks.
		 */
		listPinTargets?: (
			contentId: string,
			mode: PinningMode,
		) => Promise<PinTarget[]>;
		/**
		 * The Fields describing a query over this Consumer's Contents — what
		 * the picker's filter form renders.
		 *
		 * **Optional on purpose.** Without it the picker degrades to a search
		 * box, which is what a Consumer that has not implemented filtering
		 * should get rather than an error (ADR-0009).
		 *
		 * Whatever these Fields collect travels back through `search` as
		 * {@link ReferenceSearchQuery.filters}, untouched.
		 */
		getSearchFilters?: () => Field[];
		/**
		 * The Fields describing one Content row — what the picker's result
		 * table renders as columns, each field type bringing its own cell.
		 *
		 * Optional on the same terms as `getSearchFilters`: without it the
		 * results show a name column and nothing else.
		 *
		 * A separate Spec rather than a flag on the filter one, because the
		 * two model different things: a query is not a Content.
		 */
		getResultColumns?: () => Field[];
		/**
		 * The address of a referenced Content, or nothing (ADR-0031).
		 *
		 * **Optional.** Where it answers, a Reference's name renders as a real
		 * link to that address — in read mode, in the form's Reference Tree and
		 * in Single Reference — so it opens in a new tab, can be copied and is
		 * announced as a link. Where it is absent, or answers `undefined`/`null`
		 * or an empty string for an id, the name renders as text, as before.
		 *
		 * An address, not a callback: a Consumer that must intercept navigation
		 * does it in its router, as for any other link. fieldkit passes the
		 * Reference's id and nothing else; which page that id opens is the
		 * Consumer's to decide.
		 *
		 * **Synchronous**: it is asked once per rendered Reference, so it reads
		 * what the Consumer already holds. A Consumer that would need a request
		 * to answer leaves it out.
		 */
		hrefFor?: (id: string) => string | null | undefined;
		/**
		 * One Content and its whole table of contents, as a tree of
		 * {@link TocNode}s whose root is the Content itself — each node pinned
		 * by the host's own rule (contenthub: the Release In Force on the
		 * Change Set's date), a node without a Pin being a Gap.
		 *
		 * Asked by the Manipulation Tree (`@knkcs/fieldkit/publishing`, ADR-0033)
		 * when an Author adds a Content: the node arrives with its table of
		 * contents below it, every node `intent: include` and `origin: toc`.
		 * It asks again to re-read a document root's table of contents
		 * (Re-Expansion), once per top-level node, showing the Author what
		 * changes before it applies. Nothing else asks it.
		 *
		 * **Optional** (ADR-0009). Without it an added Content arrives as one
		 * node, pinned as the picker chose — a Consumer with no tables of
		 * contents gets that rather than an error, and the absence is not
		 * reported through `onError`. A call that rejects is reported, and the
		 * Content is added as one node all the same; a rejected re-read is
		 * reported and changes nothing.
		 */
		toc?: (contentId: string) => Promise<TocNode>;
		/**
		 * What a replacement prints, rendered by the host — shown in the
		 * Manipulation Tree's replace drawer (`@knkcs/fieldkit/publishing`,
		 * ADR-0033) as its preview step, so an Author sees the NA-Vermerk before
		 * saving it.
		 *
		 * Asked with the Content chosen to replace (`with`, its Pin where one
		 * was chosen) and the Contents it stands for (`covers`) in reading
		 * order — the replaced node first, then every node of its run — each
		 * with its Pin. Contents, not the tree's `_id`s: a host renders from
		 * what it holds. Asked again whenever the choice or the run changes;
		 * an answer that is no longer the latest is dropped.
		 *
		 * Answers plain text, shown as it is (line breaks kept), never as HTML.
		 *
		 * **Optional** (ADR-0009). Without it the drawer has no preview step —
		 * a configuration, not reported through `onError`. A call that rejects
		 * is reported, and the drawer saves all the same.
		 */
		previewReplacement?: (
			request: ReplacementPreviewRequest,
		) => Promise<string>;
		/**
		 * Which of the Pins it is handed are outdated, each with the newer Pin
		 * the host proposes — what "outdated" means is the host's (contenthub:
		 * `ListOutdatedPins`, contenthub ADR 0009), and fieldkit filters
		 * nothing by validity.
		 *
		 * Asked by the Manipulation Tree (`@knkcs/fieldkit/publishing`,
		 * ADR-0033) with every distinct Content and Pin its nodes hold — a Gap
		 * has no Pin and is never asked about — in batches of fieldkit's size
		 * (the one names are fetched in, provisional), and again for the pairs
		 * that are new once the tree changes;
		 * a pair it answered is not asked twice. Each node holding a pair named
		 * in the answer shows a "newer release" mark, and the editor's toolbar
		 * counts them and offers "raise all", which writes each proposed Pin
		 * into the form value as an unsaved change. A pair left out of the
		 * answer is current; one the answer names but was not asked about is
		 * ignored.
		 *
		 * **Optional** (ADR-0009). Without it no node is marked and no toolbar
		 * action appears — a configuration, not reported through `onError`. A
		 * call that rejects is reported, and the nodes it asked about read as
		 * current.
		 */
		outdatedPins?: (targets: ContentPin[]) => Promise<OutdatedPin[]>;
	};
	media?: {
		/**
		 * Stores a new file and answers the asset it became. The second
		 * argument names the Field it is for (ADR-0029); an adapter written
		 * before it simply ignores it.
		 */
		upload: (file: File, context: MediaUploadContext) => Promise<MediaItem>;
		/**
		 * Searches the existing assets — what the media picker offers
		 * (ADR-0029). Called with what was typed and the Field's `accept`, and
		 * only once somebody opens the picker — never on mount.
		 *
		 * **Optional, and it is the capability** (ADR-0027): without it the
		 * field offers upload only. Return what matches; fieldkit drops only
		 * the assets the Field already holds.
		 */
		browse?: (filter: MediaFilter) => Promise<MediaItem[]>;
		/**
		 * Names the ids a Field stores — by file name, type and size —
		 * **deleted assets included** (marked `deleted`). An id with nothing
		 * behind it is left out of the answer and shows as itself.
		 *
		 * Optional (ADR-0009, ADR-0029): without it a stored id shows as
		 * itself, and the table cell counts the files.
		 */
		resolve?: (ids: string[]) => Promise<ResolvedMediaItem[]>;
	};
	/**
	 * The Sources a `lookup` Field may point into, keyed by the id its
	 * `source` setting names.
	 *
	 * **A record, where every other key on this object is an object of
	 * functions.** That is the whole design (ADR-0015): a Consumer adds a
	 * Source by adding a key, with nothing here to change and no other Source
	 * to disturb; fieldkit can tell "no Source registered under that id" from
	 * "the Source found nothing" and degrade with a message that names the id;
	 * and each Source is testable on its own.
	 *
	 * Absent, empty, or missing the id a Field names all degrade the same way
	 * — the Field says so and renders nothing to pick from, on the same terms
	 * as a missing `reference` adapter (ADR-0009).
	 */
	lookup?: Record<string, LookupSource>;
	/** `getSchema` is the schema layer's `BlueprintSchemaAdapter`, so the same
	 * adapters object serves `resolveSpec()` and the provider alike. It takes
	 * a **Blueprint Release id** — what a Fieldset's or a linked Virtual
	 * Table's `blueprint` setting pins (ADR-0020). `getData` is keyed as the
	 * Consumer sees fit; fieldkit never calls it. */
	blueprint?: BlueprintSchemaAdapter & {
		getData: (blueprintId: string, query: DataQuery) => Promise<DataPage>;
		/**
		 * One page of the Blueprints (or Blueprint Releases) an Author may pick
		 * for the setting `purpose` names — what every Blueprint picker in the
		 * config panel searches and pages through (ADR-0027). Each item's `id`
		 * is what the setting stores: a Blueprint id for a `reference_target`,
		 * a Release id for a Pin (ADR-0020).
		 *
		 * **Optional, and it is the capability.** Without it a Blueprint
		 * setting offers no input at all — it says the application has no
		 * source for it; there is no typed-id fallback (ADR-0027). A rejected
		 * call is reported through `onError` and shown with a retry.
		 *
		 * Return exactly what fits the purpose and is not archived; fieldkit
		 * filters nothing (ADR-0002).
		 */
		search?: (
			query: BlueprintSearchQuery,
		) => Promise<PickerPage<BlueprintSummary>>;
		/**
		 * The purposes this Adapter's `search` serves (ADR-0027, amended).
		 * **Absent: every purpose** — what every Consumer that predates it gets.
		 *
		 * A purpose left out is a setting the application cannot serve, so it
		 * is hidden as a type it cannot serve is: without `fieldset` no
		 * Fieldset type and no linked Reference Spec picker; without `row_spec`
		 * a Virtual Table offers an embedded Row Spec only; without
		 * `reference_target` no `reference` or `single_reference` type. A
		 * Consumer whose publish refuses linked parts — taskhub, whose task
		 * types name target Blueprints only — declares
		 * `purposes: ["reference_target"]`. A stored setting of a hidden
		 * purpose stays readable, never editable. `search` is never asked with
		 * a purpose left out.
		 */
		purposes?: readonly BlueprintPurpose[];
		/**
		 * Names the ids a setting already stores, **archived ones included**
		 * (marked `archived`), so an existing Spec stays readable. An id with
		 * nothing behind it is left out of the answer and shows as itself.
		 *
		 * Optional (ADR-0009): without it a stored id shows as itself.
		 */
		resolve?: (
			query: PickerResolveQuery,
		) => Promise<ResolvedChoice<BlueprintSummary>[]>;
	};
	/**
	 * Text Type Releases (#216, #278): what a `rich_text` Field's
	 * `text_type` Pin names (ADR-0020).
	 */
	textType?: {
		/**
		 * The resolved Text Type a Text Type Release id names — knkeditor's
		 * `ResolvedTextType` (`@knkcms/knkeditor-vocabulary`), which fieldkit
		 * hands to knkeditor unread, hence `unknown` here.
		 *
		 * The same {@link PartFetcher} `resolveSpec()` takes as
		 * `parts.text_type`, so one function serves both. The knkeditor-backed
		 * field (`@knkcs/fieldkit/rich-text`) reads its Text Type from the
		 * provider's `parts` first, and calls this only for a Pin they do not
		 * hold.
		 */
		get: PartFetcher;
		/**
		 * One page of the Text Type Releases an Author may pin, for the
		 * rich_text config panel's Text Type picker — the Blueprint picker's
		 * `search` without a `purpose`, since a Text Type is picked for one
		 * setting only. Each item's `id` is the Release id the Pin stores.
		 *
		 * Optional on the same terms: without it the Text Type setting offers
		 * no input, only that the application has no source for it.
		 */
		search?: (query: PickerSearchQuery) => Promise<PickerPage<TextTypeSummary>>;
		/** Names stored Text Type Release ids, archived ones included — as the
		 * Blueprint Adapter's `resolve`. */
		resolve?: (
			query: PickerResolveQuery,
		) => Promise<ResolvedChoice<TextTypeSummary>[]>;
	};
	/**
	 * The workspace's Editor Settings (#278): knkeditor's `EditorSettings`
	 * (`@knkcms/knkeditor-vocabulary`) — the sentence counter's
	 * abbreviations, how invisible characters draw — handed to knkeditor
	 * unread, hence `unknown` here. The knkeditor-backed field fetches them
	 * once per adapter object, however many rich_text Fields a form holds.
	 *
	 * **Optional** (ADR-0009): without it knkeditor runs with its default
	 * Editor Settings.
	 */
	editorSettings?: {
		get: () => Promise<unknown>;
	};
}
