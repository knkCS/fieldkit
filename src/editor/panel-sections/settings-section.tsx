// src/editor/panel-sections/settings-section.tsx
import { Text } from "@chakra-ui/react";
import { restoreLockedSettings } from "../../schema/locked-settings";
import type { PanelSectionProps } from "../field-config-panel";
import { ChoiceSettingsLabelsProvider } from "../field-settings/choice-settings";
import {
	GenericSettingsForm,
	hasGenericSettings,
} from "../field-settings/generic-settings-form";
import { ReferenceSettingsLabelsProvider } from "../field-settings/reference-settings-labels";
import { ReleasedFieldProvider } from "../field-settings/released-field";
import { SettingLockProvider } from "../field-settings/setting-lock";
import { typePickerLabelsFrom } from "../type-picker";

/**
 * Type-settings section: delegates to the plugin's own settingsComponent,
 * ported from field-modal.tsx:499-510 (defaultSettings fallback, immediate
 * apply — no local buffering, unlike the modal's original Save-on-close).
 * A type with no settingsComponent gets a form generated from its
 * `settingsSchema` instead (ADR-0018), and only a type with neither — or with
 * a schema declaring no key — shows "no settings".
 *
 * It is also the one place a Field's frozen settings meet the component
 * editing them (ADR-0011), and it honours them on both sides:
 *
 * - **Reading** — `SettingLockProvider` publishes the list, and each control
 *   below asks about the key it writes. Every settings editor assembled from
 *   fieldkit's controls therefore renders the lock without a line of its own.
 * - **Writing** — `restoreLockedSettings` puts each frozen key back on the way
 *   out. That is what a settings component the ADR predicts — one that never
 *   checks the list, which only a Consumer can write — still cannot get past.
 */
export function SettingsSection({
	field,
	plugin,
	onFieldChange,
	labels,
	onDrillIn,
	onDrillIntoChild,
	plugins,
	releasedField,
	spec,
}: PanelSectionProps) {
	const SettingsComponent = plugin?.settingsComponent;
	const settingsSchema = plugin?.settingsSchema;
	const settings = field.settings ?? plugin?.defaultSettings ?? null;
	const locked = field.config.locked_settings;

	if (!SettingsComponent) {
		if (settingsSchema && hasGenericSettings(settingsSchema)) {
			return (
				<SettingLockProvider locked={locked} lockedLabel={labels.settingLocked}>
					<GenericSettingsForm
						schema={settingsSchema}
						settings={settings}
						onChange={(next) =>
							onFieldChange({
								...field,
								settings: restoreLockedSettings(locked, settings, next),
							})
						}
						labels={labels}
					/>
				</SettingLockProvider>
			);
		}
		return (
			<Text fontSize="sm" color="fg.muted">
				{labels.panelNoSettings}
			</Text>
		);
	}

	return (
		<SettingLockProvider locked={locked} lockedLabel={labels.settingLocked}>
			{/* The host's labels for fieldkit's own settings editors that render
			    strings of their own (the choice types' Options, the reference
			    types' and the Manipulation Tree's settings, the Blueprint
			    picker), through contexts so SettingsProps stays the contract it
			    is. */}
			<ChoiceSettingsLabelsProvider labels={labels}>
				<ReferenceSettingsLabelsProvider
					labels={labels}
					typePicker={typePickerLabelsFrom(labels)}
				>
					{/* The Field as the latest Release holds it, for a settings editor
					    that must keep what Content already stores (a released Option's
					    Key, ADR-0028) — a context for the same reason. */}
					<ReleasedFieldProvider field={releasedField}>
						<SettingsComponent
							settings={settings}
							field={field}
							spec={spec}
							onChange={(next) =>
								onFieldChange({
									...field,
									settings: restoreLockedSettings(locked, settings, next),
								})
							}
							// A settings editor holding a Spec of its own configures it through
							// the panel's incumbent drill-in rather than a nested editor of its
							// own — see SettingsProps.onDrillIn.
							onDrillIn={onDrillIn}
							// A settings editor whose type authors its Spec in `children`
							// rather than in a setting (a Virtual Table's embedded Row Spec)
							// writes it here. `restoreLockedSettings` does not apply: children
							// are not settings, and what freezing one means for a Row Spec is
							// the settings editor's own call — it freezes the choice of Row
							// Spec with the `blueprint` key that names the linked one.
							onChildrenChange={(children) =>
								onFieldChange({ ...field, children })
							}
							onDrillIntoChild={onDrillIntoChild}
							plugins={plugins}
						/>
					</ReleasedFieldProvider>
				</ReferenceSettingsLabelsProvider>
			</ChoiceSettingsLabelsProvider>
		</SettingLockProvider>
	);
}
SettingsSection.displayName = "SettingsSection";
