// src/publishing/fields/manipulation-tree-values.tsx
/**
 * The data a Manipulation Tree's nodes carry beyond their Intent (#490): a
 * document root's Reference Spec values — a law's `verlegerdaten`, per
 * product on the Title (contenthub ADR 0007) — and a node's editorial
 * details, the Field's `annotation_spec` an `annotate` node's values follow
 * (ADR-0033).
 */
import { Stack, Text } from "@chakra-ui/react";
import { zodResolver } from "@hookform/resolvers/zod";
import { DrawerRoot } from "@knkcs/anker/components";
import { useEffect, useMemo, useRef, useState } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { FormConditionRecord } from "../../renderer/condition-record";
import { FieldRenderer } from "../../renderer/field-renderer";
import { useAdapterErrorReporter } from "../../renderer/hooks/use-adapter-error-reporter";
import { useFieldKit } from "../../renderer/provider";
import { conditionHolds } from "../../schema/condition";
import { valueText } from "../../schema/content-walk";
import type { FieldTypePlugin } from "../../schema/plugin";
import {
	type ReferenceSpecSettings,
	referenceBlueprints,
} from "../../schema/reference";
import { declaredReferenceFields } from "../../schema/reference-spec";
import type { Field } from "../../schema/types";
import { canonicalValue } from "../../schema/unset";
import { getDefaultValues, specToZodSchema } from "../../schema/zod-builder";
import type { ManipulationTreeSettings } from "../field-types/manipulation-tree";
import type { ManipulationTreeLabels } from "./manipulation-tree-labels";
import { annotationOf } from "./manipulation-tree-model";

/** The node-level Reference Spec's Fields an Author is asked for — the
 * entries of `annotation_spec` that are Fields and produce a value, by the
 * predicate the Reference Spec's drawer and builder use. */
export function annotationFields(
	settings: ManipulationTreeSettings | null | undefined,
): Field[] {
	const spec = settings?.annotation_spec;
	return Array.isArray(spec) ? declaredReferenceFields(spec) : [];
}

/**
 * An `annotate` node's annotation as one line, beside the Content's name
 * (User Story 22): each annotation Field's value as its plugin reads it as
 * text, in the Spec's order, the empty ones skipped. Empty for any other
 * node.
 */
export function annotationText(
	node: object,
	fields: readonly Field[],
	plugins: readonly FieldTypePlugin[],
): string {
	const values = annotationOf(node);
	if (!values) return "";
	return fields
		.map((field) =>
			valueText(field, values[field.config.api_accessor], plugins),
		)
		.filter((text) => text !== "")
		.join(" · ");
}

/**
 * The names of the Reference Specs a Field links per Blueprint, keyed by
 * their `spec_blueprint` Release id, through the blueprint Adapter's
 * optional `resolve` — so the values action reads "Edit Verlegerdaten"
 * rather than "Edit values". Asked once per set of linked Releases; without
 * `resolve`, or for an id it leaves out, nothing is named (ADR-0009), and a
 * rejected call is reported and names nothing.
 */
export function useLinkedSpecNames(
	settings: ReferenceSpecSettings | null | undefined,
	fieldId: string,
): Record<string, string> {
	const { adapters } = useFieldKit();
	const resolve = adapters.blueprint?.resolve;
	const report = useAdapterErrorReporter(fieldId, "Blueprint adapter failed");
	const ids = referenceBlueprints(settings)
		.map((entry) => entry.spec_blueprint)
		.filter((id): id is string => typeof id === "string" && id.trim() !== "");
	// A string key, so a Consumer's fresh settings literal on every render
	// does not ask again.
	const key = [...new Set(ids)].join("\n");
	const [names, setNames] = useState<Record<string, string>>({});

	useEffect(() => {
		if (!resolve || key === "") {
			setNames({});
			return;
		}
		const controller = new AbortController();
		resolve({ ids: key.split("\n"), signal: controller.signal })
			.then((choices) => {
				if (controller.signal.aborted) return;
				const next: Record<string, string> = {};
				for (const choice of choices) {
					if (choice.name) next[choice.id] = choice.name;
				}
				setNames(next);
			})
			.catch((error: unknown) => {
				if (controller.signal.aborted) return;
				setNames({});
				report(error);
			});
		return () => controller.abort();
	}, [resolve, key, report]);

	return names;
}

/** The name of the Reference Spec a target of `blueprint` follows, where its
 * Field links one and it has been named. The embedded `spec` has no name. */
export function linkedSpecName(
	settings: ReferenceSpecSettings | null | undefined,
	blueprint: string | undefined,
	names: Record<string, string>,
): string | undefined {
	if (!blueprint) return undefined;
	const entry = referenceBlueprints(settings).find(
		(candidate) =>
			candidate.blueprint === blueprint &&
			typeof candidate.spec_blueprint === "string",
	);
	return entry?.spec_blueprint ? names[entry.spec_blueprint] : undefined;
}

/** Whether RHF's `dirtyFields` entry for one top-level key marks anything:
 * `true` for a scalar, an object or array of such flags for a nested value. */
function marksDirty(entry: unknown): boolean {
	if (entry === true) return true;
	if (Array.isArray(entry)) return entry.some(marksDirty);
	if (entry && typeof entry === "object") {
		return Object.values(entry).some(marksDirty);
	}
	return false;
}

/**
 * The values an Author gave, Unset stripped (ADR-0021). What was given is
 * judged by the draft form, never by equality with a Field's default (#520).
 * A boolean seeds `false` and a number may seed `0`, neither Unset, and a
 * comparison with the defaults kept an untouched drawer from annotating the
 * node — but it also dropped a value an Author set equal to its default on
 * purpose, and a required Field's default `handleSubmit` had just accepted,
 * so the stored annotation then failed `validateValue`.
 *
 * So a key is given when `chosen` says so: the form marks it dirty, the
 * Author changed it at all (set back to its default it is no longer dirty,
 * yet it was chosen), or the node's annotation held it already.
 *
 * Given values that are all **blank** — each its type's own non-Unset seed,
 * a boolean's `false` or a number's `0` — are no annotation: unticking the
 * one box an annotation held clears it, as clearing a text does
 * (annotate-a-node-of-a-title AC2). Only the type's seed is blank, never a
 * Spec's `default_value`: a `true` given on purpose annotates.
 *
 * Once something is given, every required Field whose Condition holds
 * (ADR-0032) keeps its value too, default or not, so the annotation passes
 * `validateValue` on its own. Nothing given stays nothing, so an untouched
 * drawer leaves an `include` as it is.
 */
function givenValues(
	values: Record<string, unknown>,
	{
		spec,
		plugins,
		chosen,
	}: {
		spec: readonly Field[];
		plugins: readonly FieldTypePlugin[];
		chosen: (key: string) => boolean;
	},
): Record<string, unknown> {
	const fieldOf = new Map(
		spec.map((field) => [field.config.api_accessor, field]),
	);
	const blank = (key: string, value: unknown): boolean => {
		const field = fieldOf.get(key);
		const seed = field
			? plugins
					.find((plugin) => plugin.id === field.field_type)
					?.defaultValue?.(field as Field<unknown>)
			: undefined;
		// Only a primitive seed is compared: every object or array seed is Unset
		// already, and a structural comparison would hang on key order.
		return seed !== null && typeof seed !== "object" && value === seed;
	};
	const given: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(values)) {
		if (!chosen(key)) continue;
		const canonical = canonicalValue(value);
		if (canonical !== undefined) given[key] = canonical;
	}
	if (Object.entries(given).every(([key, value]) => blank(key, value))) {
		return {};
	}
	for (const field of spec) {
		const key = field.config.api_accessor;
		if (!field.config.required || key in given) continue;
		if (!conditionHolds(field, values, spec)) continue;
		const canonical = canonicalValue(values[key]);
		if (canonical !== undefined) given[key] = canonical;
	}
	return given;
}

/**
 * A node's editorial details, in a drawer (ADR-0033). It edits a **draft**
 * in a form of its own, seeded from the node's annotation and validated by
 * the annotation Spec's own Schema, as a Virtual Table row's drawer does: an
 * `include` turns `annotate` only when saved with a value, which a write to
 * the Consumer's form on every keystroke could not wait for — the node's
 * `values` would follow the wrong Spec in between. Mounted only while open.
 */
export function ManipulationAnnotationDrawer({
	spec,
	initialValues,
	title,
	labels,
	onSave,
	onClose,
}: {
	/** The annotation Fields, {@link annotationFields}. */
	spec: Field[];
	/** The node's annotation, when it is an `annotate` already. */
	initialValues?: Record<string, unknown>;
	title: string;
	labels: Required<ManipulationTreeLabels>;
	onSave: (values: Record<string, unknown>) => void;
	onClose: () => void;
}) {
	const { getAllPlugins } = useFieldKit();
	const plugins = getAllPlugins();
	const resolver = useMemo(
		() => zodResolver(specToZodSchema(spec, plugins)),
		[spec, plugins],
	);
	const defaults = useMemo(
		() => ({ ...getDefaultValues(spec, plugins), ...initialValues }),
		[spec, plugins, initialValues],
	);
	const methods = useForm({ resolver, defaultValues: defaults });
	// Read during render: RHF's formState is a subscription proxy, and keeps
	// `dirtyFields` current only for a component that read it.
	void methods.formState.dirtyFields;
	// Every top-level key the Author changed, back to its default or not.
	// Only an input's own change event counts: a Field writing another by
	// `setValue` (a slug following its source) is no choice of the Author's.
	const changed = useRef(new Set<string>());
	useEffect(() => {
		const subscription = methods.watch((_, { name, type }) => {
			if (name && type === "change") {
				changed.current.add(name.split(".")[0]);
			}
		});
		return () => subscription.unsubscribe();
	}, [methods]);
	const givenOf = (values: Record<string, unknown>) => {
		const dirty = methods.formState.dirtyFields as Record<string, unknown>;
		return givenValues(values, {
			spec,
			plugins,
			chosen: (key) =>
				marksDirty(dirty[key]) ||
				changed.current.has(key) ||
				(initialValues !== undefined && key in initialValues),
		});
	};
	const submit = () => {
		const given = givenOf(methods.getValues());
		// Nothing given is "no annotation", saved as it stands: the annotation
		// Spec's own rules — a required Field — are for an annotation, and
		// must not stand between an Author and clearing one.
		if (Object.keys(given).length === 0) {
			onSave({});
			return;
		}
		void methods.handleSubmit((values) => onSave(givenOf(values)))();
	};

	return (
		<DrawerRoot
			open
			onClose={onClose}
			title={title}
			onSave={submit}
			saveLabel={labels.save}
			closeLabel={labels.cancel}
		>
			<Stack gap="4" data-testid="manipulation-annotation-drawer">
				<Text fontSize="sm" color="fg.muted">
					{labels.editorialDetailsHint}
				</Text>
				<FormProvider {...methods}>
					{/* The annotation is its own record (ADR-0032), in a form of
					    its own: the Title around the tree is not it. */}
					<FormConditionRecord fields={spec}>
						<FieldRenderer schema={spec} />
					</FormConditionRecord>
				</FormProvider>
			</Stack>
		</DrawerRoot>
	);
}
ManipulationAnnotationDrawer.displayName = "ManipulationAnnotationDrawer";
