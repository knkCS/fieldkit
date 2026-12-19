// src/template/template-text-settings.tsx
import { Box, Text } from "@chakra-ui/react";
import {
	TemplateFieldEditor,
	type TemplateFieldLabels,
} from "@knkcms/knkeditor-extension-template-field";
import { useMemo } from "react";
import {
	SettingLockReason,
	useSettingLock,
} from "../editor/field-settings/setting-lock";
import { builtInFieldTypes } from "../schema/field-types";
import type { ComputedTextSettings } from "../schema/field-types/computed-text";
import type { SettingsProps } from "../schema/plugin";
import { templateRoots } from "./template-roots";
import { useResolvedTemplateSpec } from "./use-resolved-template-spec";

export interface TemplateTextSettingsEditorProps
	extends SettingsProps<ComputedTextSettings> {
	/** The caption above the editor. English unless the Consumer wraps this
	 * component and passes its own: settings editors get no labels from the
	 * config panel. */
	label?: string;
	/** knkeditor's own strings (the insert button, the picker's search and
	 * empty state); its English defaults where absent. */
	labels?: Partial<TemplateFieldLabels>;
}

/**
 * The `/template` settings editor of a Template Text (`computed_text`,
 * ADR-0034): knkeditor's `TemplateFieldEditor` over `template`, offering on
 * `{{` the paths of the Spec around the Field a template may read
 * (`templateRoots`) — below a Fieldset a Blueprint Pin links too, once the
 * `blueprint` Adapter of the surrounding `FieldKitProvider` has resolved it.
 *
 * What it writes is what knkeditor serialises, and nothing else: a template
 * beyond the chip subset (`with`, `if`, a pipe, a line break) is shown as
 * plain text and serialised back verbatim, and an untouched template is never
 * written at all — the editor reports changes only. So what an author wrote
 * by hand is kept as written; whether it parses is Go's `ValidateSpec`'s to
 * say (ADR-0034).
 *
 * The editor reads `value` once, at mount, so it is keyed by the Field's
 * Accessor: selecting another Template Text mounts a fresh one. A frozen
 * `template` (ADR-0011) shows the stored template read-only as text, since
 * the editor has no read-only mode of its own.
 */
export function TemplateTextSettingsEditor({
	settings,
	onChange,
	field,
	spec,
	plugins,
	label = "Template",
	labels,
}: TemplateTextSettingsEditorProps) {
	const lock = useSettingLock("template");
	// Without the config panel's registry, the built-in types still tell a
	// Fieldset from a list; a Consumer's own type then reads as a plain value.
	const registry = plugins ?? builtInFieldTypes;
	// A Fieldset a Blueprint Pin links has no `children` in the draft; its
	// Fields are offered once the draft is resolved (use-resolved-template-spec.ts).
	const resolved = useResolvedTemplateSpec(spec, registry);
	const roots = useMemo(
		() => templateRoots(resolved, registry),
		[resolved, registry],
	);
	const template = settings?.template ?? "";

	function handleChange(next: string) {
		const { template: _previous, ...rest } = settings ?? {};
		// Unset is absent, never "" (ADR-0021).
		onChange(next === "" ? rest : { ...rest, template: next });
	}

	return (
		<Box>
			<Text
				as="span"
				display="block"
				fontSize="xs"
				fontWeight="medium"
				color="fg.muted"
				mb="1"
			>
				{label}
			</Text>
			{lock.locked ? (
				<Text
					fontFamily="mono"
					fontSize="sm"
					whiteSpace="pre-wrap"
					data-testid="template-text-locked"
				>
					{template}
				</Text>
			) : (
				<Box role="group" aria-label={label}>
					<TemplateFieldEditor
						key={field?.config.api_accessor}
						value={template}
						roots={roots}
						labels={labels}
						onChange={handleChange}
					/>
				</Box>
			)}
			<SettingLockReason lock={lock} />
		</Box>
	);
}
TemplateTextSettingsEditor.displayName = "TemplateTextSettingsEditor";
