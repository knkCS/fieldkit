// src/editor/field-settings/manipulation-tree-settings.tsx
import { Stack } from "@chakra-ui/react";
import type { ManipulationTreeSettings } from "../../publishing/field-types/manipulation-tree";
import type { ReferenceSettings } from "../../schema/field-types/reference";
import type { SettingsProps } from "../../schema/plugin";
import { BlueprintPicker, useBlueprintSource } from "./blueprint-picker";
import { ReferenceSettingsEditor } from "./reference-settings";
import { useReferenceSettingsLabels } from "./reference-settings-labels";
import { ReferenceSpecEditor } from "./reference-spec-editor";

/** The settings key of the node-level Reference Spec — the Fields an
 * `annotate` node's `values` follow. */
const ANNOTATION_SPEC_SETTINGS_KEY = "annotation_spec";

/** The settings key of the Blueprints a `replace` node's `with` may name. */
const REPLACEMENT_BLUEPRINTS_SETTINGS_KEY = "replacement_blueprints";

/**
 * Type-settings editor for the publishing package's `manipulation_tree`
 * (configure-a-manipulation-tree-field). A Manipulation Tree's settings are a
 * Reference Field's plus two (`ManipulationTreeSettings`), so this editor is
 * the Reference Field's own, unchanged, with the two beside it — never a copy:
 * a Reference setting that grows or changes its wording grows here too.
 *
 * - `replacement_blueprints` — through the same Blueprint picker as
 *   `blueprints`, asking with the `reference_target` purpose: a replacement is
 *   a Content picked as a Reference's target is (ADR-0027).
 * - `annotation_spec` — through the same list as the embedded `spec`: Fields
 *   in the `reference_spec` Position, each configured in the panel's drill-in
 *   under its own settings key, so the panel's lock and its write path treat
 *   it as any settings-held Spec (ADR-0011).
 *
 * Each control locks on its own settings key, so freezing one leaves the
 * others editable.
 */
export function ManipulationTreeSettingsEditor({
	settings,
	field,
	onChange,
	onDrillIn,
	plugins,
	onDrillIntoChild,
}: SettingsProps<ManipulationTreeSettings>) {
	const replacementSource = useBlueprintSource("reference_target");
	const fieldId = field?.config.api_accessor ?? "manipulation_tree";
	const labels = useReferenceSettingsLabels();

	return (
		<Stack gap="4">
			<ReferenceSettingsEditor
				settings={settings}
				field={field}
				// The Reference editor writes every change as a spread of the
				// settings it was handed, so the two keys it knows nothing about
				// come back untouched. A merge here instead would undo a cap it
				// cleared by deleting the key.
				onChange={(next: ReferenceSettings) =>
					onChange(next as ManipulationTreeSettings)
				}
				onDrillIn={onDrillIn}
				onDrillIntoChild={onDrillIntoChild}
				plugins={plugins}
			/>
			<BlueprintPicker
				fieldId={fieldId}
				settingsKey={REPLACEMENT_BLUEPRINTS_SETTINGS_KEY}
				label={labels.manipulationTreeReplacementBlueprints}
				helperText={labels.manipulationTreeReplacementBlueprintsHelp}
				multiple
				value={settings?.replacement_blueprints ?? []}
				onChange={(ids) =>
					onChange({ ...settings, replacement_blueprints: ids })
				}
				placeholder={labels.manipulationTreeReplacementBlueprintsPlaceholder}
				testId="manipulation-tree-replacement-blueprints"
				source={replacementSource}
			/>
			<ReferenceSpecEditor
				settingsKey={ANNOTATION_SPEC_SETTINGS_KEY}
				// The default names it as CONTEXT.md does; see
				// reference-settings-labels.tsx.
				label={labels.manipulationTreeAnnotationSpec}
				emptyMessage={labels.manipulationTreeAnnotationSpecEmpty}
				addLabel={labels.manipulationTreeAnnotationSpecAdd}
				testId="annotation-spec"
				referenceSpec={settings?.annotation_spec ?? []}
				onChange={(annotation_spec) =>
					onChange({ ...settings, annotation_spec })
				}
				plugins={plugins}
				onDrillIn={onDrillIn}
			/>
		</Stack>
	);
}
ManipulationTreeSettingsEditor.displayName = "ManipulationTreeSettingsEditor";
