// src/editor/field-settings/computed-text-settings.tsx
import { Box, Text, Textarea } from "@chakra-ui/react";
import type { ChangeEvent } from "react";
import type { ComputedTextSettings } from "../../schema/field-types/computed-text";
import type { SettingsProps } from "../../schema/plugin";
import { SettingLockReason, useSettingLock } from "./setting-lock";

/**
 * The core settings editor of a Template Text (`computed_text`, ADR-0034): its
 * `template` in a plain text area, kept verbatim.
 *
 * A text area rather than the generated form's one-line input, because a
 * template is source: `{{with .b}}…{{end}}` and line breaks are ordinary in
 * it, and an input would silently drop the breaks. The chip editor that
 * offers the Spec's paths on `{{` is knkeditor's, in the opt-in
 * `@knkcs/fieldkit/template` subpath (ADR-0034, as ADR-0026 does for rich
 * text), so a Consumer that does not import it needs no knkeditor peer.
 *
 * An emptied text area writes `template` as absent, never `""`: Unset is one
 * state (ADR-0021), and `validateSpec` names the missing template.
 */
export function ComputedTextSettingsEditor({
	settings,
	onChange,
}: SettingsProps<ComputedTextSettings>) {
	const lock = useSettingLock("template");

	function handleChange(event: ChangeEvent<HTMLTextAreaElement>) {
		const { template: _previous, ...rest } = settings ?? {};
		const template = event.target.value;
		onChange(template === "" ? rest : { ...rest, template });
	}

	return (
		<Box>
			<Box as="label" display="block">
				<Text as="span" fontSize="xs" fontWeight="medium" color="fg.muted">
					Template
				</Text>
				<Textarea
					size="sm"
					mt="1"
					rows={3}
					fontFamily="mono"
					spellCheck={false}
					value={settings?.template ?? ""}
					onChange={handleChange}
					disabled={lock.locked}
					data-testid="computed-text-template"
				/>
			</Box>
			<SettingLockReason lock={lock} />
		</Box>
	);
}
ComputedTextSettingsEditor.displayName = "ComputedTextSettingsEditor";
