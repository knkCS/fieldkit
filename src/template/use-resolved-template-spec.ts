// src/template/use-resolved-template-spec.ts
//
// The draft around a Template Text, resolved, so that `{{` offers the Fields
// of a Fieldset linked by a Blueprint Pin (ADR-0003, ADR-0020) — which a draft
// holds as its Pin alone, without `children`, until someone resolves it.
// `templateRoots` reads `children` and nothing else, so resolving first is
// all it takes; the roots stay a pure function of a Spec.
//
// Through the `blueprint` Adapter the Consumer already hands
// `FieldKitProvider`, rather than a new prop on `SettingsProps`: the config
// panel has the provider around it, and Preview resolves the same draft
// through the same Adapter (editor/try-it-view.tsx). Read with `useContext`,
// not `useFieldKit()`, so the exported settings editor still mounts outside a
// provider — it then offers what the draft itself holds.
//
// The roots are advice (template-roots.ts), so nothing here may stand in the
// author's way: until resolution settles the draft as it stands is offered,
// and a top-level Field whose Pins cannot be resolved stays as the draft holds
// it — a Fieldset that cannot be resolved offers nothing below it, the others
// still do — and the failure goes, once, to the Consumer's `onError` (the
// console when unconfigured), as Preview's does.

import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { FieldKitContext } from "../renderer/context";
import type { FieldTypePlugin } from "../schema/plugin";
import {
	type BlueprintSchemaAdapter,
	ResolveSpecError,
	resolveSpec,
	specNeedsResolution,
} from "../schema/resolve-spec";
import type { Field, Schema } from "../schema/types";

/** `spec` with every Blueprint Pin resolved once that has settled; `spec`
 * itself before then, on failure, and when there is nothing to resolve. */
export function useResolvedTemplateSpec(
	spec: Schema | undefined,
	plugins: readonly FieldTypePlugin[],
): Schema | undefined {
	const context = useContext(FieldKitContext);
	const blueprint = context?.adapters.blueprint;
	const onErrorRef = useRef(context?.onError);
	onErrorRef.current = context?.onError;
	const pluginsRef = useRef(plugins);
	pluginsRef.current = plugins;

	// The draft changes with every keystroke in the config panel, the Pins it
	// holds almost never: each Release is fetched once per mount and adapter,
	// so typing a template does not refetch a Blueprint per character. A
	// rejection is kept too — a Release that failed is not asked again on
	// every edit, which would also report the failure again on every edit.
	// Beside it, the failures already reported (`report` below).
	const { cached, reported } = useMemo(
		() => ({ cached: cachedAdapter(blueprint), reported: new Set<unknown>() }),
		[blueprint],
	);

	const [resolved, setResolved] = useState<{
		for: Schema;
		fields: Schema;
	} | null>(null);

	useEffect(() => {
		const plugins = pluginsRef.current;
		const adapters = { blueprint: cached };
		if (!spec || !specNeedsResolution(spec, adapters, plugins)) return;
		let cancelled = false;
		// Each top-level Field on its own: `resolveSpec` rejects as a whole on
		// its first failing Pin, and one Release that will not load must not
		// take the other Fieldsets' paths with it. A Field that fails stays as
		// the draft holds it — without `children`, so it offers nothing below.
		Promise.all(
			spec.map(async (field) => {
				if (!specNeedsResolution([field], adapters, plugins)) return field;
				try {
					const result = await resolveSpec([field], adapters, { plugins });
					return result.fields[0] ?? field;
				} catch (error) {
					if (!cancelled) report(error);
					return field;
				}
			}),
		).then((fields) => {
			if (!cancelled) setResolved({ for: spec, fields });
		});

		function report(error: unknown) {
			// Once per failure, not once per edit: the cache hands back the same
			// rejection on every edit and `resolveSpec` wraps it anew each time,
			// and a cycle or an invalid Release is found anew. Its code and the
			// Pin it failed at are what stay the same.
			const key =
				error instanceof ResolveSpecError
					? `${error.code} ${error.pin.path} ${error.pin.release}`
					: error;
			if (reported.has(key)) return;
			reported.add(key);
			const onError = onErrorRef.current;
			// Against `template`, the setting whose suggestions are short; which
			// Fieldset failed is in the ResolveSpecError's `pin`.
			if (onError) {
				onError(
					error instanceof Error ? error : new Error(String(error)),
					"template",
				);
			} else {
				console.error("Template paths: spec resolution failed:", error);
			}
		}

		// A draft edited mid-flight must not be overwritten by the previous
		// draft's resolution arriving late.
		return () => {
			cancelled = true;
		};
	}, [spec, cached, reported]);

	if (!spec || !resolved) return spec;
	if (resolved.for === spec) return resolved.fields;
	// The draft changed and its resolution has not settled yet — on a
	// keystroke, typically, with every Release already cached: the last
	// resolution stands in for that moment, so the paths below a Fieldset do
	// not drop out of an open picker and come back. Only while the draft
	// still has a Pin to resolve: one whose Pins are gone is offered as is.
	return specNeedsResolution(spec, { blueprint: cached }, plugins)
		? resolved.fields
		: spec;
}

function cachedAdapter(
	blueprint: BlueprintSchemaAdapter | undefined,
): BlueprintSchemaAdapter | undefined {
	if (!blueprint) return undefined;
	const releases = new Map<string, Promise<Field[]>>();
	return {
		getSchema(releaseId) {
			let release = releases.get(releaseId);
			if (!release) {
				release = blueprint.getSchema(releaseId);
				releases.set(releaseId, release);
			}
			return release;
		},
	};
}
