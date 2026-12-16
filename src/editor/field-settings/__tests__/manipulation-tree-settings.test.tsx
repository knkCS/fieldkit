// src/editor/field-settings/__tests__/manipulation-tree-settings.test.tsx
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import {
	type ManipulationTreeSettings,
	publishingFieldTypes,
} from "../../../publishing";
import { manipulationTreePlugin } from "../../../publishing/field-types/manipulation-tree";
import type { FieldKitAdapters } from "../../../renderer/adapters";
import { FieldKitProvider } from "../../../renderer/provider";
import { builtInFieldTypes } from "../../../schema/field-types";
import type { FieldTypePlugin } from "../../../schema/plugin";
import type { Field, LockedSetting } from "../../../schema/types";
import { validateSpec } from "../../../schema/validate-spec";
import {
	createFakePickerSource,
	fakeBlueprintAdapter,
} from "../../../test/fake-picker-adapters";
import { createFakeReferenceAdapter } from "../../../test/fake-reference-adapter";
import { FieldConfigPanel, type PanelLabels } from "../../field-config-panel";
import { DEFAULT_EDITOR_LABELS } from "../../spec-editor";

/** Every type a Title Blueprint's editor registers: the built-ins and the
 * opt-in publishing package (ADR-0002, amended). */
const PLUGINS: FieldTypePlugin[] = [
	...builtInFieldTypes,
	...publishingFieldTypes,
];

/** A Consumer that can serve the type: Blueprints searched for targets and
 * linked Reference Specs, Contents for the tree's value. */
function adapters(): FieldKitAdapters {
	return {
		blueprint: fakeBlueprintAdapter(
			createFakePickerSource({
				choices: [
					{ id: "law", name: "Law" },
					{ id: "na-vermerk", name: "NA-Vermerk" },
					{ id: "law-attrs", name: "Law attributes" },
				],
			}),
		),
		reference: createFakeReferenceAdapter(),
	};
}

function treeField(
	settings: ManipulationTreeSettings = {
		blueprints: [],
		pin_mode: "none",
		spec: [],
	},
	locked?: LockedSetting[],
): Field<ManipulationTreeSettings> {
	return {
		field_type: "manipulation_tree",
		config: {
			name: "Composition",
			api_accessor: "composition",
			required: false,
			instructions: "",
			...(locked ? { locked_settings: locked } : {}),
		},
		settings,
		children: null,
		system: false,
	};
}

/** The Field as the panel currently holds it. */
function panelField(): Field<ManipulationTreeSettings> {
	return JSON.parse(
		screen.getByTestId("dump").textContent ?? "null",
	) as Field<ManipulationTreeSettings>;
}

function renderPanel(
	initial: Field<ManipulationTreeSettings> = treeField(),
	labels: PanelLabels = DEFAULT_EDITOR_LABELS,
	fieldKitAdapters: FieldKitAdapters = adapters(),
) {
	function Harness() {
		const [field, setField] = useState<Field>(initial as Field);
		return (
			<div>
				<FieldConfigPanel
					field={field}
					plugin={manipulationTreePlugin as FieldTypePlugin}
					plugins={PLUGINS}
					draft={[field]}
					fieldErrors={[]}
					onFieldChange={setField}
					onClose={() => {}}
					committedAccessors={new Set<string>()}
					baselineAccessor={initial.config.api_accessor}
					labels={labels}
				/>
				<pre data-testid="dump">{JSON.stringify(field)}</pre>
			</div>
		);
	}

	return render(
		<ChakraProvider value={defaultSystem}>
			<FieldKitProvider plugins={PLUGINS} adapters={fieldKitAdapters}>
				<Harness />
			</FieldKitProvider>
		</ChakraProvider>,
	);
}

async function openTypeSettings(user: ReturnType<typeof userEvent.setup>) {
	await user.click(screen.getByRole("tab", { name: "Type settings" }));
}

const NOTE_FIELD: Field = {
	field_type: "text",
	config: {
		name: "Redaktioneller Titel",
		api_accessor: "redtitel",
		required: false,
		instructions: "",
	},
	settings: null,
	children: null,
	system: false,
};

describe("ManipulationTreeSettingsEditor in the config panel", () => {
	it("offers the Reference settings, the replacement Blueprints and the annotation Spec", async () => {
		const user = userEvent.setup();
		renderPanel();
		await openTypeSettings(user);

		// What a Reference Field offers (configure-a-manipulation-tree-field:AC1)…
		expect(await screen.findByLabelText(/^Blueprints$/)).toBeInTheDocument();
		expect(screen.getByLabelText(/Pin references to/)).toBeInTheDocument();
		expect(screen.getByLabelText(/Maximum references/)).toBeInTheDocument();
		expect(screen.getByLabelText(/Maximum depth/)).toBeInTheDocument();
		expect(screen.getByTestId("reference-spec-editor")).toBeInTheDocument();
		// …the replacement Blueprints (AC2)…
		expect(screen.getByLabelText(/Replacement blueprints/)).toBeInTheDocument();
		// …and the node-level annotation Spec (AC3).
		expect(screen.getByTestId("annotation-spec-editor")).toHaveTextContent(
			"No fields",
		);
	});

	it("stores the replacement Blueprints the Author picks, leaving the others alone", async () => {
		const user = userEvent.setup();
		renderPanel(
			treeField({
				blueprints: [{ blueprint: "law" }],
				pin_mode: "release",
				spec: [],
			}),
		);
		await openTypeSettings(user);

		await user.click(await screen.findByLabelText(/Replacement blueprints/));
		await user.click(await screen.findByText("NA-Vermerk"));

		expect(panelField().settings).toEqual({
			blueprints: [{ blueprint: "law" }],
			pin_mode: "release",
			spec: [],
			replacement_blueprints: ["na-vermerk"],
		});
	});

	it("keeps the replacement Blueprints and the annotation Spec when a Reference setting changes", async () => {
		const user = userEvent.setup();
		renderPanel(
			treeField({
				max_items: 3,
				replacement_blueprints: ["na-vermerk"],
				annotation_spec: [NOTE_FIELD],
			}),
		);
		await openTypeSettings(user);

		// Clearing a cap deletes its key: what is left must still hold the
		// two settings the Reference editor knows nothing about.
		await user.clear(screen.getByLabelText(/Maximum references/));

		expect(panelField().settings).toEqual({
			replacement_blueprints: ["na-vermerk"],
			annotation_spec: [NOTE_FIELD],
		});
	});

	it("shows stored replacement Blueprints by name", async () => {
		const user = userEvent.setup();
		renderPanel(treeField({ replacement_blueprints: ["na-vermerk"] }));
		await openTypeSettings(user);

		expect(await screen.findByText("NA-Vermerk")).toBeInTheDocument();
	});

	it("adds an annotation Field to annotation_spec, not to spec, and drills into it", async () => {
		const user = userEvent.setup();
		renderPanel();
		await openTypeSettings(user);

		await user.click(
			screen.getByRole("button", { name: "Add node-level field" }),
		);
		await user.click(await screen.findByTestId("type-option-text"));

		expect(panelField().settings?.annotation_spec).toHaveLength(1);
		expect(panelField().settings?.annotation_spec?.[0].field_type).toBe("text");
		expect(panelField().settings?.spec).toEqual([]);
		// Straight into the drill-in, as for a Reference Spec field.
		expect(screen.getByTestId("panel-name-input")).toHaveValue("Text");

		await user.clear(screen.getByTestId("panel-name-input"));
		await user.type(screen.getByTestId("panel-name-input"), "Kolumnentitel");

		expect(panelField().settings?.annotation_spec?.[0].config.name).toBe(
			"Kolumnentitel",
		);
	});

	it("offers only the types a Reference Spec may hold for an annotation", async () => {
		const user = userEvent.setup();
		renderPanel();
		await openTypeSettings(user);

		await user.click(
			screen.getByRole("button", { name: "Add node-level field" }),
		);
		await screen.findByTestId("type-picker");

		expect(screen.getByTestId("type-option-text")).toBeInTheDocument();
		expect(screen.queryByTestId("type-option-group")).toBeNull();
		expect(screen.queryByTestId("type-option-reference")).toBeNull();
		expect(screen.queryByTestId("type-option-manipulation_tree")).toBeNull();
	});

	it("re-opens and removes an annotation Field declared earlier", async () => {
		const user = userEvent.setup();
		renderPanel(treeField({ annotation_spec: [NOTE_FIELD] }));
		await openTypeSettings(user);

		const editor = screen.getByTestId("annotation-spec-editor");
		await user.click(
			within(editor).getByRole("button", {
				name: "Remove Redaktioneller Titel",
			}),
		);
		expect(panelField().settings?.annotation_spec).toEqual([]);
	});

	it("drills into an annotation Field from its Edit button", async () => {
		const user = userEvent.setup();
		renderPanel(treeField({ annotation_spec: [NOTE_FIELD] }));
		await openTypeSettings(user);

		await user.click(screen.getByTestId("annotation-spec-edit-redtitel"));

		expect(screen.getByTestId("panel-name-input")).toHaveValue(
			"Redaktioneller Titel",
		);
	});

	it("honours locked replacement Blueprints and a locked annotation Spec (ADR-0011)", async () => {
		const user = userEvent.setup();
		renderPanel(
			treeField({ annotation_spec: [NOTE_FIELD] }, [
				{ key: "replacement_blueprints", reason: "Titles replace already" },
				{ key: "annotation_spec", reason: "Titles annotate already" },
			]),
		);
		await openTypeSettings(user);

		expect(
			await screen.findByLabelText(/Replacement blueprints/),
		).toBeDisabled();
		expect(
			screen.getByTestId("setting-locked-replacement_blueprints"),
		).toHaveTextContent("Titles replace already");
		expect(
			screen.getByRole("button", { name: "Add node-level field" }),
		).toBeDisabled();
		expect(screen.getByTestId("annotation-spec-edit-redtitel")).toBeDisabled();
		expect(
			screen.getByTestId("setting-locked-annotation_spec"),
		).toHaveTextContent("Titles annotate already");
		// The Reference settings stay editable: each key locks on its own.
		expect(
			screen.getByRole("button", { name: "Add field" }),
		).not.toBeDisabled();
		expect(screen.getByLabelText(/Pin references to/)).not.toBeDisabled();
	});

	it("names a padlock without a reason by the host's settingLocked label", async () => {
		const user = userEvent.setup();
		renderPanel(
			// No reason: only reachable from a hand-authored Spec, but the lock
			// still holds and the padlock is then the whole message.
			treeField(undefined, [
				{ key: "replacement_blueprints" } as LockedSetting,
			]),
			{ ...DEFAULT_EDITOR_LABELS, settingLocked: "Gesperrt" },
		);
		await openTypeSettings(user);

		const lock = await screen.findByTestId(
			"setting-locked-replacement_blueprints",
		);
		expect(within(lock).getByLabelText("Gesperrt")).toBeInTheDocument();
		expect(within(lock).queryByLabelText("Locked")).toBeNull();
	});

	it("saves settings that pass validateSpec with the publishing types", async () => {
		const user = userEvent.setup();
		renderPanel();
		await openTypeSettings(user);

		await user.click(await screen.findByLabelText(/^Blueprints$/));
		await user.click(await screen.findByText("Law"));
		await user.click(screen.getByLabelText(/Replacement blueprints/));
		await user.click(await screen.findByText("NA-Vermerk"));
		await user.type(screen.getByLabelText(/Maximum depth/), "6");
		await user.click(screen.getByRole("button", { name: "Add field" }));
		await user.click(await screen.findByTestId("type-option-number"));
		await user.click(screen.getByTestId("panel-back"));
		await openTypeSettings(user);
		await user.click(
			screen.getByRole("button", { name: "Add node-level field" }),
		);
		await user.click(await screen.findByTestId("type-option-text"));
		await user.click(screen.getByTestId("panel-back"));

		const saved = panelField();
		expect(saved.settings).toMatchObject({
			blueprints: [{ blueprint: "law" }],
			replacement_blueprints: ["na-vermerk"],
			max_depth: 6,
		});
		expect(saved.settings?.spec).toHaveLength(1);
		expect(saved.settings?.annotation_spec).toHaveLength(1);

		const result = validateSpec(
			[saved as Field],
			new Map(PLUGINS.map((p) => [p.id, p])),
		);
		expect(result.fieldErrors).toEqual([]);
		expect(result.valid).toBe(true);
	});
});

/** German labels for every key the reference-shaped settings editors read, as
 * blueprinthub would supply them through SpecEditor's `labels`. */
const GERMAN: PanelLabels = {
	...DEFAULT_EDITOR_LABELS,
	panelTabType: "Typeinstellungen",
	referenceBlueprints: "Blaupausen",
	referenceBlueprintsHelp: "Die Blaupausen, auf die das Feld zeigen darf.",
	referenceBlueprintsPlaceholder: "Jede Blaupause",
	referenceLinkedSpec: "Referenz-Spec für {blueprint}",
	referenceLinkedSpecHelp:
		"Ein Release, dessen Felder die Referenz-Spec ersetzen.",
	referenceLinkedSpecPlaceholder: "Die Referenz-Spec unten",
	referenceMaxItems: "Höchstzahl Referenzen",
	referenceMaxItemsHelp: "Zählt jede Referenz.",
	referenceMaxDepth: "Höchste Tiefe",
	referenceMaxDepthHelp: "Wie viele Ebenen der Baum haben darf.",
	referenceNoLimit: "Keine Grenze",
	referencePinMode: "Referenzen festlegen auf",
	referencePinModeNone: "Das geltende Release",
	referencePinModeRelease: "Ein gewähltes Release",
	referencePinModeWarning: "Gespeicherte Pins verlieren ihre Bedeutung.",
	referenceSpec: "Referenz-Spec",
	referenceSpecEmpty: "Keine Felder an der Referenz.",
	referenceSpecAdd: "Feld hinzufügen",
	referenceSpecEdit: "Bearbeiten",
	referenceSpecRemove: "{name} entfernen",
	manipulationTreeReplacementBlueprints: "Ersatz-Blaupausen",
	manipulationTreeReplacementBlueprintsHelp:
		"Wessen Inhalte einen Knoten ersetzen.",
	manipulationTreeReplacementBlueprintsPlaceholder: "Jede Ersatz-Blaupause",
	manipulationTreeAnnotationSpec: "Knoten-Spec",
	manipulationTreeAnnotationSpecEmpty: "Keine Felder am Knoten.",
	manipulationTreeAnnotationSpecAdd: "Knotenfeld hinzufügen",
	blueprintPickerEmpty: "Keine Blaupause passt",
	blueprintPickerFailed: "Suche fehlgeschlagen",
	blueprintPickerUnavailable: "Keine Quelle für Blaupausen.",
	blueprintPickerRetry: "Erneut",
	blueprintPickerArchived: "{name} (archiviert)",
	typeSearchPlaceholder: "Feldtypen suchen…",
	typeSearchLabel: "Feldtypen suchen",
	typeCategories: { ...DEFAULT_EDITOR_LABELS.typeCategories, text: "Texte" },
};

describe("ManipulationTreeSettingsEditor with the host's labels", () => {
	it("renders every string from SpecEditor's labels", async () => {
		const user = userEvent.setup();
		renderPanel(
			treeField({
				blueprints: [{ blueprint: "law" }],
				pin_mode: "none",
				spec: [NOTE_FIELD],
			}),
			GERMAN,
		);
		await user.click(screen.getByRole("tab", { name: "Typeinstellungen" }));

		// The Reference settings…
		expect(await screen.findByLabelText(/^Blaupausen$/)).toBeInTheDocument();
		expect(
			screen.getByText("Die Blaupausen, auf die das Feld zeigen darf."),
		).toBeInTheDocument();
		expect(screen.getByLabelText("Referenz-Spec für law")).toBeInTheDocument();
		expect(
			screen.getByText(
				"Ein Release, dessen Felder die Referenz-Spec ersetzen.",
			),
		).toBeInTheDocument();
		expect(screen.getByText("Die Referenz-Spec unten")).toBeInTheDocument();
		expect(screen.getByLabelText(/Höchstzahl Referenzen/)).toHaveAttribute(
			"placeholder",
			"Keine Grenze",
		);
		expect(screen.getByText("Zählt jede Referenz.")).toBeInTheDocument();
		expect(screen.getByLabelText(/Höchste Tiefe/)).toBeInTheDocument();
		expect(
			screen.getByText("Wie viele Ebenen der Baum haben darf."),
		).toBeInTheDocument();
		expect(
			screen.getByLabelText("Referenzen festlegen auf"),
		).toBeInTheDocument();
		expect(screen.getByText("Das geltende Release")).toBeInTheDocument();
		expect(
			screen.getByText("Gespeicherte Pins verlieren ihre Bedeutung."),
		).toBeInTheDocument();
		const spec = screen.getByTestId("reference-spec-editor");
		expect(spec).toHaveTextContent("Referenz-Spec");
		expect(
			within(spec).getByRole("button", { name: "Feld hinzufügen" }),
		).toBeInTheDocument();
		expect(
			within(spec).getByRole("button", { name: "Bearbeiten" }),
		).toBeInTheDocument();
		expect(
			within(spec).getByRole("button", {
				name: "Redaktioneller Titel entfernen",
			}),
		).toBeInTheDocument();

		// …and the Manipulation Tree's own two.
		expect(screen.getByLabelText(/Ersatz-Blaupausen/)).toBeInTheDocument();
		expect(
			screen.getByText("Wessen Inhalte einen Knoten ersetzen."),
		).toBeInTheDocument();
		expect(screen.getByText("Jede Ersatz-Blaupause")).toBeInTheDocument();
		const annotation = screen.getByTestId("annotation-spec-editor");
		expect(annotation).toHaveTextContent("Knoten-Spec");
		expect(annotation).toHaveTextContent("Keine Felder am Knoten.");
		expect(
			within(annotation).getByRole("button", { name: "Knotenfeld hinzufügen" }),
		).toBeInTheDocument();

		// The pin mode's other choice, in its open menu.
		await user.click(screen.getByLabelText("Referenzen festlegen auf"));
		expect(
			await screen.findByText("Ein gewähltes Release"),
		).toBeInTheDocument();
	});

	it("labels the Blueprint picker's empty, failed and archived states", async () => {
		const user = userEvent.setup();
		const failing: { current: Error | null } = { current: null };
		const source = createFakePickerSource({
			choices: [{ id: "old", name: "Old law", archived: true }],
			failing,
		});
		renderPanel(treeField({ replacement_blueprints: ["old"] }), GERMAN, {
			blueprint: fakeBlueprintAdapter(source),
		});
		await user.click(screen.getByRole("tab", { name: "Typeinstellungen" }));

		expect(await screen.findByText("Old law (archiviert)")).toBeInTheDocument();

		await user.type(screen.getByLabelText(/^Blaupausen$/), "nothing");
		expect(
			await screen.findByText("Keine Blaupause passt"),
		).toBeInTheDocument();

		failing.current = new Error("down");
		await user.type(screen.getByLabelText(/^Blaupausen$/), "x");
		const failed = await screen.findByTestId("reference-blueprints-failed");
		expect(failed).toHaveTextContent("Suche fehlgeschlagen");
		expect(
			within(failed).getByRole("button", { name: "Erneut" }),
		).toBeInTheDocument();
	});

	it("labels a Blueprint setting the application has no source for", async () => {
		const user = userEvent.setup();
		renderPanel(treeField(), GERMAN, {});
		await user.click(screen.getByRole("tab", { name: "Typeinstellungen" }));

		expect(
			await screen.findByTestId(
				"manipulation-tree-replacement-blueprints-unavailable",
			),
		).toHaveTextContent("Keine Quelle für Blaupausen.");
	});
});
