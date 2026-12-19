// src/schema/zod-builder.ts
import {
	type ParseInput,
	type ParseReturnType,
	type SyncParseReturnType,
	ZodObject,
	type ZodRawShape,
	ZodType,
	type ZodTypeAny,
	type ZodTypeDef,
	z,
} from "zod";
import { isComputedField } from "./computed";
import { conditionHolds, conditionOf } from "./condition";
import { valueDocuments } from "./documents";
import type { FieldTypePlugin, ValueContext } from "./plugin";
import { mintMissingIds } from "./row-ids";
import type { Field } from "./types";
import { isPlainObject, stripUnset } from "./unset";

/** Structural field types that don't produce a value in the form data.
 * One set covers BOTH paths: specToZodSchema (schema) and getDefaultValues
 * (defaults) skip these before any plugin/config lookup. */
const STRUCTURAL_TYPES = new Set(["section", "card"]);

/**
 * Whether a Field contributes a key to the form's data at all.
 *
 * The value-less Markers produce none, and a hidden Field is not asked for.
 * Exported because a caller counting what a Spec *asks* for — the Attribute
 * count on a Reference row — has to agree with what this builder composes, and
 * two copies of the skip list would be two things to drift.
 */
export function fieldProducesValue(field: Field): boolean {
	// A Template Text is hidden by its type (ADR-0034): the server sets it.
	return (
		fieldHoldsValue(field) && !field.config.hidden && !isComputedField(field)
	);
}

/**
 * Whether a Field can hold a value at all: every Field but the value-less
 * Markers. A hidden Field can (#223 D4) — no form asks for it, but stored
 * data may carry it, and validation, edges and texts read it.
 */
export function fieldHoldsValue(field: Field): boolean {
	return !STRUCTURAL_TYPES.has(field.field_type);
}

/**
 * The Field as stored data is validated against (#223 D4): a hidden Field is
 * checked like any other but never required — no form can fill it — and
 * neither is anything inside it, which no form shows either: `inHidden` says
 * the Field sits inside a hidden one, and makes it hidden too. A visible Field
 * outside any hidden one is returned as it is.
 */
export function storedValueField(field: Field, inHidden = false): Field {
	// A Template Text is never required either (ADR-0034): a template that
	// cannot render stores Unset, and the save must go through.
	if (isComputedField(field) && field.config.required) {
		field = { ...field, config: { ...field.config, required: false } };
	}
	if (!inHidden && !field.config.hidden) return field;
	return {
		...field,
		config: { ...field.config, hidden: true, required: false },
	};
}

/**
 * The Zod object stored data's records are validated with — what a
 * container's children compose to in `validateValue` (ADR-0007). As
 * {@link specToZodSchema}'s, with one difference (#223 D4): a hidden Field is
 * checked too, through {@link storedValueField}. `inHidden` says the record
 * sits inside a hidden Field. It does not strip Unset: `validateValue`
 * canonicalised the data before.
 */
export function storedValueSchema(
	fields: Field[],
	plugins: FieldTypePlugin[],
	options: Pick<ZodBuilderOptions, "targetBlueprint"> = {},
	inHidden = false,
): ZodObject<ZodRawShape> {
	const pluginMap: PluginMap = new Map(plugins.map((p) => [p.id, p]));
	return buildObject(
		fields,
		pluginMap,
		options,
		inHidden ? "hidden" : "stored",
	);
}

export interface ZodBuilderOptions {
	overrides?: Record<string, (base: ZodTypeAny) => ZodTypeAny>;
	/**
	 * What the values being validated point at, handed to every plugin's
	 * `toZodType` at every depth — the target Blueprints a Reference Field
	 * that links a Reference Spec chooses by (`ValueContext`). Absent, such a
	 * Field checks its References' values as an opaque record.
	 */
	targetBlueprint?: ValueContext["targetBlueprint"];
}

type PluginMap = Map<string, FieldTypePlugin>;

/**
 * The Zod schema a form over `fields` validates with.
 *
 * What it parses is the value **in canonical form** (ADR-0021): every key
 * holding an Unset value — `null`, `""`, `[]`, `{}`, `undefined` — is
 * stripped from the output at every depth, so the values a form submits
 * through `zodResolver(specToZodSchema(…))` are what Go's `ValidateValue`
 * accepts, and a cleared control is stored as absent. Validation is
 * unaffected: a required Field's `""` still fails with its own message.
 *
 * The stripping stops at a rich-text document (ADR-0025): a `rich_text`
 * value passes through exactly as the editor wrote it, its `attrs: null` and
 * `"attributes": {}` kept. A `rich_text` value of `{}` is still Unset, and
 * stripped.
 *
 * The result is a `ZodObject`, `.shape` and all. The stripping belongs to
 * this object only — a schema derived from it with `.extend()`, `.merge()`,
 * `.pick()` and the like validates the same but no longer strips.
 */
export function specToZodSchema(
	fields: Field[],
	plugins: FieldTypePlugin[],
	options?: ZodBuilderOptions,
): ZodObject<ZodRawShape> {
	const pluginMap: PluginMap = new Map(plugins.map((p) => [p.id, p]));
	const object = buildObject(fields, pluginMap, options);
	const context: ValueContext = options?.targetBlueprint
		? { targetBlueprint: options.targetBlueprint }
		: {};
	const def: CanonicalDef = {
		...object._def,
		canonical: (value) =>
			stripUnset(value, valueDocuments(fields, value, pluginMap, context)),
	};
	return new CanonicalZodObject(def);
}

/** The definition of a {@link CanonicalZodObject}: a `ZodObject`'s, and how
 * its output is made canonical. Kept in the definition because Zod copies
 * it — `.describe()`, `.optional()` and the like keep the stripping. */
type CanonicalDef = ZodObject<ZodRawShape>["_def"] & {
	canonical: (value: unknown) => unknown;
};

/**
 * A `ZodObject` whose parsed output is canonical. Subclassed rather than
 * `.transform()`ed so the return type stays a `ZodObject`: Consumers and the
 * row drawers read `.shape`, and a `ZodEffects` would break them.
 */
class CanonicalZodObject<T extends ZodRawShape> extends ZodObject<T> {
	override _parse(input: ParseInput): ParseReturnType<this["_output"]> {
		const result = super._parse(input);
		const { canonical } = this._def as unknown as CanonicalDef;
		return result instanceof Promise
			? result.then((r) => canonicalResult(r, canonical))
			: canonicalResult(result, canonical);
	}
}

function canonicalResult<T>(
	result: SyncParseReturnType<T>,
	canonical: (value: unknown) => unknown,
): SyncParseReturnType<T> {
	if (result.status === "aborted") return result;
	return { status: result.status, value: canonical(result.value) as T };
}

/**
 * What a composed object checks: a form's values (`form`, hidden Fields
 * skipped), stored data (`stored`, hidden Fields checked but not required),
 * or either inside a Field that is hidden or whose Condition does not hold
 * (`formHidden`, `hidden`: no Field required, #223 D4, ADR-0032).
 */
type BuildMode = "form" | "formHidden" | "stored" | "hidden";

/** One level of a Spec as a Zod object. Called again, through the
 * `composeChildren` argument below, for every container plugin that holds
 * child Fields — so a Fieldset's children obey the same rules its siblings do,
 * and a Fieldset embedding a Fieldset composes all the way down. Termination
 * is `resolveSpec()`'s job: it rejects a Blueprint cycle before children ever
 * reach here.
 *
 * A Field with a Condition (ADR-0032) is composed twice: as it is declared,
 * and as a hidden Field is — optional, nothing inside it required. Which one
 * checks its value is decided per record, by {@link ConditionalZodType}. */
function buildObject(
	fields: Field[],
	pluginMap: PluginMap,
	options?: ZodBuilderOptions,
	mode: BuildMode = "form",
): ZodObject<ZodRawShape> {
	const shape: ZodRawShape = {};
	const context: ValueContext | undefined = options?.targetBlueprint
		? { targetBlueprint: options.targetBlueprint }
		: undefined;
	const form = mode === "form" || mode === "formHidden";
	const inHidden = mode === "formHidden" || mode === "hidden";

	/** The Field's Zod type, as declared or — `hidden` — as a hidden Field's. */
	const typeOf = (
		declared: Field,
		plugin: FieldTypePlugin,
		hidden: boolean,
	): ZodTypeAny => {
		// A form skips a hidden Field before here, so this marks only what sits
		// inside one, or a Field whose Condition does not hold.
		const field = storedValueField(declared, hidden);
		const childMode: BuildMode = field.config.hidden
			? form
				? "formHidden"
				: "hidden"
			: mode;
		let zodType = plugin.toZodType(
			field as Field<unknown>,
			(children) =>
				// No `overrides`: they are keyed by top-level accessor and belong
				// to the Consumer's own Fields, not to whatever a Blueprint
				// happens to name the same. The value context reaches every depth.
				buildObject(
					children,
					pluginMap,
					{ targetBlueprint: options?.targetBlueprint },
					childMode,
				),
			context,
		);

		if (!field.config.required) {
			// Optional strings are "empty or valid" (#38): a cleared text
			// control produces "" and must not fail min/regex checks — an
			// optional slug you can't empty isn't optional. The "" passes here
			// and is then stripped from the output as Unset (ADR-0021, see
			// specToZodSchema). Required fields are unaffected ("" still fails
			// their checks).
			if (zodType._def.typeName === z.ZodFirstPartyTypeKind.ZodString) {
				zodType = zodType.or(z.literal("")).optional() as ZodTypeAny;
			} else {
				zodType = zodType.optional() as ZodTypeAny;
			}
		}

		// A Consumer's override is a rule for a Field the form shows: never on
		// one whose Condition does not hold, as never on a hidden one, which
		// the form skips whole.
		if (!hidden && options?.overrides?.[field.config.api_accessor]) {
			zodType = options.overrides[field.config.api_accessor](zodType);
		}
		return zodType;
	};

	for (const declared of fields) {
		if (form && !fieldProducesValue(declared)) continue;
		if (!form && !fieldHoldsValue(declared)) continue;

		const plugin = pluginMap.get(declared.field_type);
		if (!plugin) continue;

		const declaredType = typeOf(declared, plugin, inHidden);
		// Inside a hidden Field both compositions are the same: nothing is
		// required either way.
		shape[declared.config.api_accessor] =
			inHidden || !conditionOf(declared)
				? declaredType
				: new ConditionalZodType({
						field: declared,
						fields,
						applies: declaredType,
						hidden: typeOf(declared, plugin, true),
					});
	}

	return z.object(shape);
}

interface ConditionalDef extends ZodTypeDef {
	field: Field;
	/** The Field's record's Fields: its siblings. */
	fields: readonly Field[];
	/** The Field as declared, checking its value while its Condition holds. */
	applies: ZodTypeAny;
	/** The Field as a hidden one: optional, nothing inside it required. */
	hidden: ZodTypeAny;
}

/**
 * A Field with a Condition (ADR-0032), in its record's shape. Its value is
 * checked as the Field is declared while the Condition holds against the
 * record — a `required` one reports `required` at its own path, as any
 * required Field does, so a form's error display and tab badges need nothing
 * new — and as a hidden Field's while it does not: still type-checked, never
 * required, nothing inside it required (#223 D4).
 *
 * The record is the parse context's parent: Zod parses each key of an object
 * with the object's own context as `parent`, whose `data` is the record. That
 * is how one key reads its siblings and the object stays a `ZodObject` — a
 * refinement over the record would make it a `ZodEffects`, which the
 * containers' `.extend()` and `.passthrough()`, and the Consumers reading
 * `.shape`, cannot take. So it must be the outermost type of its key, which
 * `buildObject` makes it.
 *
 * Parsed on its own — a Consumer's `specToZodSchema(...).shape.x.safeParse()`
 * — it has no record, yet `parent` is still there: Zod hands the root parse
 * context, whose `data` is the parsed value itself (pinned by
 * zod-builder-parse-context.test.ts). A Fieldset's plain-object value would
 * then be read as its own record, and could make its Condition hold. So a
 * parent whose `data` is the very value parsed is no record: ADR-0032 reads a
 * Condition only against one, and without it the Field is checked as a hidden
 * one — optional, nothing inside it required, still type-checked. Inside a
 * record the parent's `data` is the record and the input's is one of its
 * keys' values, never the record itself, so a parse of a whole record is
 * unchanged.
 */
class ConditionalZodType extends ZodType<unknown, ConditionalDef> {
	override _parse(input: ParseInput): ParseReturnType<unknown> {
		const { field, fields, applies, hidden } = this._def;
		// Parsed on its own, the parent is Zod's root context: no record.
		const parentData: unknown = input.parent?.data;
		const record = parentData === input.data ? undefined : parentData;
		const holds =
			isPlainObject(record) && conditionHolds(field, record, fields);
		return (holds ? applies : hidden)._parse(input);
	}
}

/**
 * The values a form over `fields` starts from: each Field's
 * `config.default_value`, else its plugin's `defaultValue`.
 *
 * With `plugins`, every row in them carries an `_id` (ADR-0023) — a
 * `default_value` holding rows is minted into, freshly on every call, so two
 * forms never share a row's id.
 */
export function getDefaultValues(
	fields: Field[],
	plugins?: FieldTypePlugin[],
): Record<string, unknown> {
	if (!plugins) return buildDefaults(fields);
	const pluginMap = new Map(plugins.map((p) => [p.id, p]));
	return mintMissingIds(fields, buildDefaults(fields, pluginMap), pluginMap);
}

/** The defaults twin of `buildObject`, recursing on the same terms. */
function buildDefaults(
	fields: Field[],
	pluginMap?: PluginMap,
): Record<string, unknown> {
	const defaults: Record<string, unknown> = {};

	for (const field of fields) {
		if (!fieldProducesValue(field)) continue;
		if (field.config.default_value !== undefined) {
			defaults[field.config.api_accessor] = field.config.default_value;
			continue;
		}
		const defaultValue = pluginMap?.get(field.field_type)?.defaultValue;
		if (defaultValue) {
			defaults[field.config.api_accessor] = defaultValue(
				field as Field<unknown>,
				(children) => buildDefaults(children, pluginMap),
			);
		}
	}

	return defaults;
}
