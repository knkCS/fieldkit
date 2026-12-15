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
import { useEffect, useMemo, useState } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { FormConditionRecord } from "../../renderer/condition-record";
import { FieldRenderer } from "../../renderer/field-renderer";
import { useAdapterErrorReporter } from "../../renderer/hooks/use-adapter-error-reporter";
import { useFieldKit } from "../../renderer/provider";
import { valueText } from "../../schema/content-walk";
import type { FieldTypePlugin } from "../../schema/plugin";
import {
	type ReferenceSpecSettings,
	referenceBlueprints,
} from "../../schema/reference";
import { declaredReferenceFields } from "../../schema/reference-spec";
import type { Field } from "../../schema/types";
import { isPlainObject } from "../../schema/unset";
import { getDefaultValues, specToZodSchema } from "../../schema/zod-builder";
import type { ManipulationTreeSettings } from "../field-types/manipulation-tree";
import type { ManipulationTreeLabels } from "./manipulation-tree-labels";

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
	const { intent, values } = node as { intent?: unknown; values?: unknown };
	if (intent !== "annotate" || !isPlainObject(values)) return "";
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
	// Every value cleared is a save too: it hands back nothing set, which
	// takes the annotation off (withAnnotationAt).
	const submit = methods.handleSubmit((values) => onSave(values));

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
