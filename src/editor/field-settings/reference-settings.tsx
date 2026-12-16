// src/editor/field-settings/reference-settings.tsx
import { Stack } from "@chakra-ui/react";
import type { ReferenceSettings } from "../../schema/field-types/reference";
import type { SettingsProps } from "../../schema/plugin";
import { CapInput } from "./cap-input";
import { PinModePicker } from "./pin-mode-picker";
import { ReferenceBlueprintsEditor } from "./reference-blueprints-editor";
import { useReferenceSettingsLabels } from "./reference-settings-labels";
import { ReferenceSpecEditor } from "./reference-spec-editor";

/**
 * Type-settings editor for `reference`, mounted by the config panel's Type
 * settings tab. It lives in the editor layer for the same reason a plugin's
 * field component lives in the renderer and its cell in the table: `/schema`
 * carries no React of its own (CLAUDE.md, Architecture).
 *
 * No Blueprints at all is a legitimate setting: fieldkit has no notion of a
 * Blueprint kind (ADR-0002), so an unconstrained Field simply lets the Adapter
 * decide what may be referenced.
 */
export function ReferenceSettingsEditor({
	settings,
	field,
	onChange,
	onDrillIn,
	plugins,
}: SettingsProps<ReferenceSettings>) {
	const labels = useReferenceSettingsLabels();

	/**
	 * Writes a cap, or takes the key out altogether when it is cleared.
	 *
	 * Deleting rather than writing `undefined` is what keeps "no cap" and "a cap
	 * of zero" apart all the way into stored JSON, where `undefined` does not
	 * survive. It is the same shape the panel's validation tab uses for its own
	 * numeric settings.
	 */
	function commitCap(key: "max_items" | "max_depth", cap: number | undefined) {
		const next = { ...settings };
		if (cap === undefined) delete next[key];
		else next[key] = cap;
		onChange(next);
	}

	return (
		<Stack gap="4">
			<ReferenceBlueprintsEditor
				fieldId={field?.config.api_accessor ?? "reference"}
				value={settings?.blueprints}
				onChange={(blueprints) => onChange({ ...settings, blueprints })}
				testId="reference-blueprints"
			/>
			<CapInput
				settingsKey="max_items"
				label={labels.referenceMaxItems}
				helperText={labels.referenceMaxItemsHelp}
				value={settings?.max_items}
				// Zero is authorable here — "this Field holds no References" is a
				// coherent thing to say, and the Schema enforces it. Zero *levels*
				// is not, which is why the depth box floors at one.
				min={0}
				placeholder={labels.referenceNoLimit}
				onChange={(cap) => commitCap("max_items", cap)}
				testId="reference-max-items-input"
			/>
			<CapInput
				settingsKey="max_depth"
				label={labels.referenceMaxDepth}
				// `max_depth` counts levels, not the index of the deepest one —
				// the default help says so (reference-settings-labels.tsx).
				helperText={labels.referenceMaxDepthHelp}
				value={settings?.max_depth}
				// One, not zero: `max_depth: 0` allows no References at all, which
				// no Author means to say. `referenceDepthCeiling` still reads it
				// honestly if a Spec arrives carrying one — a cap fieldkit refuses
				// to author is not a cap it may quietly ignore.
				min={1}
				placeholder={labels.referenceNoLimit}
				onChange={(cap) => commitCap("max_depth", cap)}
				testId="reference-max-depth-input"
			/>
			<PinModePicker
				settingsKey="pin_mode"
				label={labels.referencePinMode}
				// Absent reads as not pinning, so a Spec authored before pinning
				// existed shows the mode it actually behaves as.
				value={settings?.pin_mode ?? "none"}
				onChange={(pin_mode) => onChange({ ...settings, pin_mode })}
			/>
			<ReferenceSpecEditor
				referenceSpec={settings?.spec ?? []}
				onChange={(spec) => onChange({ ...settings, spec })}
				plugins={plugins}
				onDrillIn={onDrillIn}
			/>
		</Stack>
	);
}
ReferenceSettingsEditor.displayName = "ReferenceSettingsEditor";
