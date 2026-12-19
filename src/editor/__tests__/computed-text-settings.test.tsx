import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import {
	type ComputedTextSettings,
	computedTextPlugin,
} from "../../schema/field-types/computed-text";
import type { Field, LockedSetting } from "../../schema/types";
import { ComputedTextSettingsEditor } from "../field-settings/computed-text-settings";
import { SettingLockProvider } from "../field-settings/setting-lock";

const NAME: Field<ComputedTextSettings> = {
	field_type: "computed_text",
	config: {
		name: "Name",
		api_accessor: "name",
		required: false,
		instructions: "",
	},
	settings: { template: "{{.title}}" },
	system: false,
};

function renderEditor(
	initial: ComputedTextSettings,
	locked: LockedSetting[] | undefined = undefined,
) {
	function Harness() {
		const [settings, setSettings] = useState(initial);
		return (
			<>
				<ComputedTextSettingsEditor
					settings={settings}
					field={NAME}
					onChange={setSettings}
				/>
				<pre data-testid="dump">{JSON.stringify(settings)}</pre>
			</>
		);
	}
	render(
		<ChakraProvider value={defaultSystem}>
			<SettingLockProvider locked={locked}>
				<Harness />
			</SettingLockProvider>
		</ChakraProvider>,
	);
}

function dump(): ComputedTextSettings {
	return JSON.parse(screen.getByTestId("dump").textContent ?? "{}");
}

describe("ComputedTextSettingsEditor (without /template)", () => {
	it("is the core computed_text plugin's settings component", () => {
		expect(computedTextPlugin.settingsComponent).toBe(
			ComputedTextSettingsEditor,
		);
	});

	it("edits the template in a text area, verbatim", () => {
		renderEditor({ template: "{{.title}}" });
		const area = screen.getByLabelText("Template");
		expect(area.tagName).toBe("TEXTAREA");
		expect(area).toHaveValue("{{.title}}");

		const multiline = "{{.a}}\n{{with .b}}: {{.}}{{end}}";
		fireEvent.change(area, { target: { value: multiline } });
		expect(dump()).toEqual({ template: multiline });
	});

	it("clears the template to absent, not an empty string (ADR-0021)", () => {
		renderEditor({ template: "{{.title}}" });
		fireEvent.change(screen.getByLabelText("Template"), {
			target: { value: "" },
		});
		expect(dump()).toEqual({});
	});

	it("is disabled while the template is a locked setting (ADR-0011)", () => {
		renderEditor({ template: "{{.title}}" }, [
			{ key: "template", reason: "Set by the platform" },
		]);
		expect(screen.getByLabelText("Template")).toBeDisabled();
		expect(screen.getByText("Set by the platform")).toBeInTheDocument();
	});
});
