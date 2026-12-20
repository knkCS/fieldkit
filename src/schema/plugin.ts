// src/schema/plugin.ts

import type { ComponentType, ReactNode } from "react";
import type { ZodObject, ZodRawShape, ZodTypeAny } from "zod";
import type { BlueprintPurposeCapability } from "./adapter-capabilities";
import type { Field, Schema } from "./types";
import type { ValidationKey } from "./validations";

export type FieldTypeCategory =
	| "text"
	| "number"
	| "date"
	| "selection"
	| "boolean"
	| "structural"
	| "reference"
	| "media";

/**
 * A Consumer whose type picker may offer a Field Type (ADR-0022).
 *
 * Advice for pickers, never a rule: nothing validates it, and the Go module
 * ignores it. A Consumer passes its own to `SpecEditor` as `consumer`, and the
 * picker offers the types whose `consumers` name it.
 */
export type Consumer = "blueprint" | "task" | "form";

/**
 * An Adapter capability a Field Type needs before it can be served (ADR-0027,
 * amended). For its **settings**: `blueprint.search:<purpose>` for a setting
 * that picks a Blueprint for that purpose — the `blueprint` Adapter searches
 * and its `purposes` (absent: all) include it — and `textType.search` for one
 * that picks a Text Type Release. The bare `blueprint.search` asks only that
 * the Adapter searches, for any purpose; a built-in type names the purpose
 * instead. For its **value**: `reference.search`, the Content picker a
 * Reference is filled in with; `media`, the `media` Adapter's `upload`; and
 * `lookup`, at least one Source registered on `adapters.lookup`.
 *
 * A Consumer whose Adapters lack one is not offered the type in its type
 * picker — hidden, never degraded. Advice for pickers only, as `consumers`
 * is: a stored Field of such a type stays valid, renders, and its setting —
 * or its value's control — says the application has no source for it.
 */
export type AdapterCapability =
	| "blueprint.search"
	| BlueprintPurposeCapability
	| "textType.search"
	| ValueCapability;

/**
 * The capabilities a Field's *value* needs — something for the person filling
 * in the form to pick from or upload to (ADR-0027, amended: by value), as
 * distinct from what the Author's settings need. The only ones a Consumer may
 * declare as filled elsewhere (`FieldKitAdapters.valuesFilledElsewhere`).
 */
export type ValueCapability = "reference.search" | "media" | "lookup";

/**
 * Where in a Spec a Field sits, which decides the Field Types it may be
 * (ADR-0022). Enforced: `validateSpec()` reports a Field in a Position its type
 * does not list as `invalid_position`, in TS and in Go.
 *
 * - `root` — the top level of a Spec.
 * - `row` — a Virtual Table's Row Spec (ADR-0017): flat value Fields, each one
 *   a cell and a drawer control — and one exception, the built-in `reference`
 *   (ADR-0017, amended on fieldkit#599), whose tree its cell shows as a name or
 *   a count and the row drawer edits, never inline. A `createReferencePlugin`
 *   type is a column only when it lists `row` itself.
 * - `reference_spec` — the Reference Spec of a Reference Field, filled in per
 *   Reference in a drawer. No Marker (there is no Tab or Card in a drawer), no
 *   container (a Fieldset there would never resolve), and no reference type
 *   (the recursion nothing would catch).
 * - `block_type` — the Fields of a Blocks Field's Block Type.
 *
 * A Group's and a Fieldset's `children` sit in the Position the container
 * does — a Group at the root holds `root` Fields; only a container that says
 * otherwise (`childrenPosition`) changes it. The list grows additively.
 *
 * Replaces the `"attribute"` value of the old `FieldContext`, which mixed this
 * axis with the Consumer's; `attribute` is `reference_spec` now.
 */
export type Position = "root" | "row" | "reference_spec" | "block_type";

/**
 * A Spec a Field holds in its settings rather than in `children` — a Block
 * Type's Fields, a Reference Spec — and the Position its Fields sit in.
 * `segments` are the settings path relative to the Field:
 * `["settings", "allowed_blocks", 0, "fields"]`.
 */
export interface HeldSpec {
	segments: readonly (string | number)[];
	fields: Field[];
	position: Position;
}

/** Props passed to a field type's renderer component. */
export interface FieldProps<S = unknown> {
	field: Field<S>;
	readOnly?: boolean;
}

/**
 * Props passed to a field type's settings editor component.
 *
 * There is deliberately **no `lockedSettings` prop** (ADR-0011). A settings
 * editor that had to consult a list would be a settings editor that could
 * forget to — so the lock travels to the *controls* instead: each of
 * fieldkit's own (`BlueprintPicker`, `CapInput`, `PinModePicker`, the
 * Attribute list) takes the settings key it writes and asks about that key
 * itself, and an editor assembled from them honours the list without a line of
 * its own. A component that renders raw inputs instead will render an editable
 * control over a frozen setting; what it cannot do is write one — the config
 * panel restores every frozen key before applying an `onChange`.
 */
export interface SettingsProps<S = unknown> {
	settings: S;
	onChange: (settings: S) => void;
	/** The Field being configured. Optional so the contract stays additive —
	 * every settings editor written before it keeps compiling. Present when
	 * the editor's config panel mounts the component; use it for anything that
	 * must name the Field rather than just edit its settings, such as
	 * reporting an adapter failure through the provider's `onError`. */
	field?: Field<S>;
	/**
	 * The Spec around the Field: the whole draft Spec the config panel is
	 * editing, its top-level Fields with everything they hold. For a settings
	 * editor whose setting reads other Fields by path — a Template Text's
	 * template, whose editor offers the Spec's paths on `{{` (ADR-0034).
	 *
	 * Optional and additive, as `field` is: a settings editor mounted outside
	 * the config panel may have no Spec around it, and must still render.
	 */
	spec?: Schema;
	/**
	 * Opens the config panel's drill-in on a Field these settings hold under
	 * `settingsKey`, named by its Accessor — the way a Spec nested in settings
	 * (a Reference Field's Attributes) is configured without a second nested
	 * editor existing anywhere.
	 *
	 * The plugin passes its own key; the panel never learns which setting of
	 * which Field type holds Fields. Optional, because a settings editor may be
	 * mounted somewhere with no drill-in behind it — a Storybook story, a
	 * Consumer's own panel — and must still render.
	 */
	onDrillIn?: (settingsKey: string, accessor: string) => void;
	/**
	 * Replaces the Fields the Field itself holds as `children` — the channel a
	 * settings editor needs when its type's Spec is authored *there* rather
	 * than in a setting: a Virtual Table's embedded Row Spec is `children`,
	 * exactly as a Group's rows are (ADR-0017), and `onChange` above can only
	 * write settings.
	 *
	 * Optional on the same terms as `onDrillIn`: a settings editor mounted
	 * outside the config panel has no way to write the Field itself, and must
	 * still render what the Field already declares.
	 */
	onChildrenChange?: (children: Field[]) => void;
	/**
	 * Opens the config panel's drill-in on one of the Field's own `children`,
	 * named by its Accessor — `onDrillIn`'s twin for a Spec that lives in
	 * `children` instead of in a settings key. A column is configured through
	 * the panel's incumbent drill-in, so no nested editor exists for it either.
	 */
	onDrillIntoChild?: (accessor: string) => void;
	/**
	 * Every registered field type, for a settings editor that lets an Author
	 * declare Fields of its own and therefore has to offer a type picker.
	 *
	 * Optional on the same terms as `onDrillIn`: a settings editor mounted
	 * outside the config panel gets neither, and must still render.
	 */
	plugins?: FieldTypePlugin[];
}

/** Props passed to a field type's table cell component. */
export interface CellProps<S = unknown> {
	field: Field<S>;
	value: unknown;
}

/**
 * Renders one Field's stored value exactly as read mode renders any value —
 * the empty-value convention, the plugin's own read component, its cell, the
 * type-aware fallback, in that order.
 *
 * Handed to a read component so it can render what it *holds* without knowing
 * how any of it should look: a Group's rows are its children's values, a
 * Reference's Attributes are Fields declared in its settings, and both come
 * out of the same machinery a top-level Field's value does.
 */
export type RenderReadValue = (field: Field, value: unknown) => ReactNode;

/**
 * Props passed to a field type's read-mode component.
 *
 * `renderChild` is the read-mode twin of {@link ComposeChildrenSchema}, and it
 * is there for the same reason: a container has to render what it holds, and
 * the shared read machinery must not learn its name to do it.
 */
export interface ReadProps<S = unknown> {
	field: Field<S>;
	value: unknown;
	renderChild: RenderReadValue;
}

/**
 * Composes a list of child Fields into the object schema they would generate
 * as a Spec of their own — the same marker skips, the same hidden skip, the
 * same required/optional shaping. In `validateValue` the composer is stored
 * data's: a hidden Field is checked there, never required (#223 D4).
 *
 * Handed to `toZodType` as an optional second argument so a container type can
 * validate what it holds instead of accepting an opaque record (ADR-0007). The
 * alternative was teaching `specToZodSchema` about `fieldset` by name, which
 * would have made the value-less Marker skip-list a precedent for putting one
 * Field type's knowledge into shared machinery.
 *
 * An object rather than a bare `ZodTypeAny`, because that is the contract worth
 * promising: a caller can `.extend()`, `.partial()` or `.passthrough()` what it
 * gets back. Parsing therefore strips keys the children don't declare, exactly
 * as it does at the top level.
 *
 * `specToZodSchema`'s `overrides` are keyed by top-level accessor and are
 * deliberately not applied to children: a Consumer overriding `street` means
 * their own Field, not the one a Blueprint happens to embed under that name.
 */
export type ComposeChildrenSchema = (
	children: Field[],
) => ZodObject<ZodRawShape>;

/** The defaults-side twin of {@link ComposeChildrenSchema}: the record a list
 * of child Fields would seed as a Spec of its own, explicit `default_value`
 * and per-plugin `defaultValue` alike. */
export type ComposeChildrenDefaults = (
	children: Field[],
) => Record<string, unknown>;

/**
 * What the values being validated or walked point at, beyond what the Spec
 * says — handed to `toZodType` and `records` as an optional last argument,
 * and absent unless a caller knows it.
 *
 * A Reference's value carries no Blueprint id (ADR-0008, amended), so a
 * Reference Field that links a Reference Spec for some Blueprints cannot tell
 * which Spec a Reference's `values` follow without being told its target's
 * Blueprint. Without `targetBlueprint` those values are an opaque record.
 */
export interface ValueContext {
	/** The Blueprint of a target Content, by its id; `undefined` when not
	 * known. Go's `WithTargetBlueprints`. */
	targetBlueprint?: (contentId: string) => string | undefined;
	/**
	 * Validates a working value (contenthub ADR 0010, contenthub#358): rich
	 * text may hold Annotations — the comment anchors and suggestions
	 * knkeditor's comment and suggestion extensions write — as a contenthub
	 * Branch's saves may. Go's `AdmitAnnotations`, which hands it to
	 * knkeditor's validator; without it Go refuses Annotations, as a Release,
	 * Delivery and an import validate. TS checks a rich_text value's shape
	 * only (the schema layer has no knkeditor reader, ADR-0026), so here it
	 * changes nothing yet: it is accepted so a Consumer states the mode once,
	 * for both.
	 */
	admitAnnotations?: boolean;
}

/**
 * One rule across a Field's settings that its settings schema cannot state —
 * two entries of one list naming the same thing. `segments` are relative to
 * the Field: `["settings", "blueprints", 1, "blueprint"]`.
 */
export interface SettingsRuleError {
	segments: readonly (string | number)[];
	code: string;
	message: string;
}

/**
 * What a container type's `mintIds` needs from the shared machinery: whether
 * every `_id` is to be new, and a way into the record its child Fields
 * describe — the id-minting twin of {@link ComposeChildrenSchema} (ADR-0007,
 * ADR-0023).
 */
export interface MintIdsContext {
	/** `true` for paste and duplicate — every `_id` new, nested ones too.
	 * `false` for loading — only a missing, malformed or repeated `_id` is
	 * replaced. */
	fresh: boolean;
	/** Mints ids into a record `children` describe; the record itself when
	 * none was needed. */
	mintChildren: (children: Field[], record: unknown) => unknown;
}

/**
 * What a Content Graph edge points at: exactly one of `content`, `asset` and
 * `blueprint_release`; `pin` and `anchor` narrow a `content`. Every id is
 * opaque, and never checked to exist. Go's `Target`.
 */
export interface EdgeTarget {
	/** A Content's id. */
	content?: string;
	/** The Release of `content` the edge is pinned to; absent when it
	 * follows the Release In Force. */
	pin?: string;
	/** A node inside `content`'s rich text — an Anchor. */
	anchor?: string;
	/** A mediahub Asset's id. */
	asset?: string;
	/** A Blueprint Release's id. */
	blueprint_release?: string;
}

/** One edge a type's value yields, below the value by `segments`. */
export interface ValueEdge {
	/** The edge's kind: `media`, or a kind a later type adds (`reference`,
	 * `link`, …). */
	kind: string;
	target: EdgeTarget;
	segments?: readonly string[];
}

/** One record a container's value holds, and the Fields describing it. */
export interface HeldRecord {
	fields: Field[];
	record: Record<string, unknown>;
	/** Where the record sits below the value: `[rowId]`, or `[]`. */
	segments: readonly string[];
}

/** What a type tells about the Annotations its values hold (see
 * `FieldTypePlugin.annotations`). Both take present values, as stored. */
export interface FieldAnnotations {
	/** Whether `next` differs from `base` only in Annotations. */
	annotationOnly: (base: unknown, next: unknown) => boolean;
	/** Whether `value` holds an open suggestion. */
	openSuggestion: (value: unknown) => boolean;
	/** `value` with every comment anchor taken out and its suggestions left
	 * where they are — what contenthub publishes. `annotationOnly(value,
	 * removed)` holds. */
	removeCommentAnchors: (value: unknown) => unknown;
}

/**
 * A field type plugin defines everything about a field type:
 * metadata, UI components, Zod validation, and constraints.
 */
export interface FieldTypePlugin<S = unknown> {
	id: string;
	name: string;
	description: string;
	icon: ComponentType<{ size?: number | string }>;
	category: FieldTypeCategory;

	settingsComponent?: ComponentType<SettingsProps<S>>;
	fieldComponent: ComponentType<FieldProps<S>>;
	cellComponent?: ComponentType<CellProps<S>>;
	/**
	 * How SpecForm's read mode renders a value of this type, when a table cell
	 * is the wrong answer for it.
	 *
	 * Read mode renders through `cellComponent` by default — one rendering for
	 * a table and a read-only form is the ordinary case. A type declares this
	 * instead when the two genuinely differ: read mode sits inside the
	 * renderer, so it reaches the adapters and can be as tall as it likes,
	 * while a cell has neither adapter access nor async and one row of height.
	 * A Group's cell counts items and its read component shows them; a
	 * Reference's cell counts References and its read component resolves their
	 * names and nests them (ADR-0008).
	 *
	 * It lives on the plugin rather than as a branch in read mode's own code
	 * for ADR-0007's reason — shared machinery does not learn Field type names
	 * — and because for reference types it *cannot* be a branch: a Consumer
	 * mints its own reference-shaped type under its own id (ADR-0010), and no
	 * list of names in shared code would ever contain it.
	 */
	readComponent?: ComponentType<ReadProps<S>>;

	/** When true, read mode hands an Unset value to this type's
	 * `readComponent` instead of drawing the em dash — as `undefined`,
	 * whichever of absent, `null`, `""` or `[]` it arrived as, since Unset is
	 * one state (ADR-0021). Use it only for a type whose reading has its own
	 * word for "nothing", such as the Virtual Table's empty-state line
	 * (read-a-virtual-table). It has no effect without a `readComponent`. */
	readsUnset?: boolean;

	/** `composeChildren` is what a container type needs and its own Field
	 * cannot give it (#53). It is optional on both sides: every plugin written
	 * against the one-argument signature keeps compiling and behaves
	 * identically, and a plugin that wants it must still cope without it —
	 * `toZodType` is public API and a Consumer may call it with a Field alone. */
	toZodType: (
		field: Field<S>,
		composeChildren?: ComposeChildrenSchema,
		/** What the values point at (`ValueContext`) — optional and additive
		 * on the same terms as `composeChildren`. */
		context?: ValueContext,
	) => ZodTypeAny;

	defaultSettings?: S;
	/** Sane form-value default for fields of this type when the spec has no
	 * explicit `config.default_value` (value-level — `defaultSettings` seeds
	 * settings, not values). Always a function: settings-dependent shapes
	 * are natural, and array/object defaults stay fresh per call instead of
	 * being shared across forms. Omit when no safe default exists — the
	 * field then stays undefined.
	 *
	 * `composeChildren` mirrors `toZodType`'s, on the same terms: optional,
	 * additive, and absent when a caller passes only a Field. */
	defaultValue?: (
		field: Field<S>,
		composeChildren?: ComposeChildrenDefaults,
	) => unknown;
	/**
	 * Mints `_id`s into a value of this type (ADR-0023), for a type whose
	 * value holds rows — or holds Fields that might. A type whose stored shape
	 * changed normalises a legacy value here too, since this is what every
	 * loaded value goes through (the Reference types turn `attributes` into
	 * `values`). Returns the value itself
	 * when nothing was minted, so a caller can tell by `===`. Absent: the
	 * type's values hold no ids. Called by `mintMissingIds()` and
	 * `copyRows()`, never by a field component directly.
	 */
	mintIds?: (
		field: Field<S>,
		value: unknown,
		context: MintIdsContext,
	) => unknown;
	/**
	 * The plain text a value of this type yields for Delivery Search — Go's
	 * `ValueText` — `""` for none (contenthub ADR 0019). Declared by exactly
	 * the types whose `catalogue.hasText` is true; `texts()` weighs it by the
	 * Field's own `config.search`. The value is canonical and not Unset, but
	 * not necessarily of the type's shape: yield `""` rather than throw.
	 * Absent: the type has no text of its own — a container's text is its
	 * children's, reached through `records`.
	 */
	text?: (field: Field<S>, value: unknown) => string;
	/**
	 * The Content Graph edges a value of this type yields (contenthub ADR
	 * 0009), for `edges()`: each a kind and a target, at `segments` below the
	 * value (absent: the value itself). On the same terms as `text` — a value
	 * not of the type's shape yields none. Absent: the type points at nothing,
	 * as a `lookup`'s bare id does not.
	 */
	edges?: (field: Field<S>, value: unknown) => ValueEdge[];
	/**
	 * The records a value of this type holds, each with the Fields describing
	 * it — a container's rows, Blocks or embedded record — so `texts()` and
	 * `edges()` walk into them without learning the type's name (ADR-0007).
	 * `segments` place each record below the value: a row at its `_id`
	 * (ADR-0023), a Fieldset's record at the value itself (`[]`). A value not
	 * of the type's shape holds none.
	 */
	records?: (
		field: Field<S>,
		value: unknown,
		context?: ValueContext,
	) => HeldRecord[];
	/**
	 * `true` when a value of this type is a document another module owns and
	 * validates — `rich_text`'s, knkeditor's (ADR-0025). Unset stops at it:
	 * inside, nothing is stripped and nothing is `not_canonical`, and the
	 * `too_deep` cap counts no level. The value as a whole is still Unset when
	 * `null` or `{}`, and the size caps still count everything inside. Go's
	 * `documentTypes` lists the same types.
	 */
	opaqueDocument?: boolean;
	/**
	 * The Annotations a value of this type holds — comment anchors and
	 * suggestions — told for contenthub's Annotation rules (contenthub ADR
	 * 0014, amended), so a Consumer asks the type and never reads its values.
	 * `rich_text`'s; Go's `Annotator`. Absent: the type holds none, so any
	 * change to its value is not Annotation-only.
	 */
	annotations?: FieldAnnotations;
	maxPerSpec?: number;
	/**
	 * The Consumers whose type picker offers this type (ADR-0022). Advice for
	 * pickers only. Absent: every Consumer's.
	 */
	consumers?: Consumer[];
	/**
	 * The Adapter capabilities this type's settings and value need (ADR-0027,
	 * amended). The type
	 * picker offers the type only where the Consumer's Adapters provide every
	 * one (`servedByAdapters()`). Advice for pickers only — nothing validates
	 * it, and the Catalogue does not carry it. Absent: needs none.
	 */
	requiresAdapters?: readonly AdapterCapability[];
	/**
	 * Where in a Spec a Field of this type may sit (ADR-0022), enforced by
	 * `validateSpec()`. Absent: `DEFAULT_POSITIONS` — the root and a Block
	 * Type, never a Row Spec or a Reference Spec, which a type has to be
	 * declared fit for.
	 */
	positions?: Position[];
	/**
	 * The Position of the Fields in this type's `children`, when it is not
	 * the Field's own — a Virtual Table's children are its Row Spec, `row`.
	 * Absent: a container is transparent, and its children sit where it does.
	 */
	childrenPosition?: Position;
	/**
	 * The Specs this type holds in its settings, so `validateSpec()` walks
	 * them as it walks `children` — each in its own Position. Only the plugin
	 * knows its settings' shape (ADR-0007): the shared walk asks this and
	 * learns nothing else. Read leniently: settings of the wrong shape hold no
	 * Spec, and the settings schema reports them.
	 */
	heldSpecs?: (field: Field<S>) => HeldSpec[];
	/**
	 * The rules across this type's settings that its `settingsSchema` cannot
	 * state — two `blueprints` entries naming one Blueprint — for
	 * `validateSpec()`, which reports each at the Field's path plus
	 * `segments`. Read leniently, as `heldSpecs` is. Go runs the same rules as
	 * the type's hook (`go/rules.go`).
	 */
	settingsRules?: (field: Field<S>) => SettingsRuleError[];

	/**
	 * The settings this type accepts, as a **strict** Zod object: a key it
	 * does not declare is an error, never dropped (ADR-0018).
	 *
	 * Declaring one does two things. `validateSpec()` checks a Field's
	 * `settings` against it — reporting `unknown_setting` and
	 * `invalid_setting` at the exact path — and the type enters the
	 * **Catalogue**, the JSON both the npm package and the Go module embed,
	 * so Go's `ValidateSpec` checks the same settings the same way.
	 *
	 * A setting whose value is Unset (absent, `null`, `""`, `[]` or `{}`) is
	 * treated as absent before the schema sees it (ADR-0021), so every key
	 * is declared optional.
	 *
	 * Optional while the built-in types move over one ticket at a time; a
	 * type without one accepts any settings, as every type did before, and is
	 * not in the Catalogue.
	 */
	settingsSchema?: ZodTypeAny;
	/**
	 * The Catalogue facts about this type that are not its settings. Required
	 * by the Catalogue generator of every plugin that declares a
	 * `settingsSchema`, and read by nothing else.
	 */
	catalogue?: CatalogueFacts;
}

/**
 * What the Catalogue records about a Field Type besides its settings.
 */
export interface CatalogueFacts {
	/** The fieldkit version whose Catalogue first listed this type. Never
	 * changes once released (ADR-0019). */
	since: string;
	/** Whether a value of this type yields text — the types a `search`
	 * setting is valid on. */
	hasText: boolean;
	/** The settings keys that hold a Pin, each with the kind of Release it
	 * pins (ADR-0020). Empty for a type that pins nothing. */
	pins: readonly CataloguePin[];
	/**
	 * The validations a Field of this type may declare — the ones its value
	 * rules honour (`src/schema/validations.ts`). Absent means none:
	 * `validateSpec()` reports any other as `inapplicable_validation`, and the
	 * editor's Validation tab offers only these. Only grows once released
	 * (ADR-0019): taking one away would refuse a Spec that once was valid.
	 */
	validations?: readonly ValidationKey[];
}

/** One setting that holds a Pin, and what it pins. */
export interface CataloguePin {
	key: string;
	kind: string;
}
