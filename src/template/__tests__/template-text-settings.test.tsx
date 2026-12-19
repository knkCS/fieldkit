import {
	act,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import type { Editor as TiptapEditor } from "@tiptap/core";
import { useState } from "react";
import { beforeAll, describe, expect, it } from "vitest";
import { EditorWrap } from "../../editor/__tests__/editor-helpers";
import { FieldConfigPanel } from "../../editor/field-config-panel";
import { DEFAULT_EDITOR_LABELS } from "../../editor/spec-editor";
import { builtInFieldTypes } from "../../schema/field-types";
import type { FieldTypePlugin } from "../../schema/plugin";
import type { Field } from "../../schema/types";
import { knkTemplateTextPlugin } from "..";

// The `/template` subpath in the editor's config panel (ADR-0034), in jsdom.
// Each test mounts a whole knkeditor editor, so they are few.

// The picker scrolls its active row into view; jsdom lays nothing out.
beforeAll(() => {
	Element.prototype.scrollIntoView ??= () => {};
});

const plugins: FieldTypePlugin[] = builtInFieldTypes.map((plugin) =>
	plugin.id === "computed_text" ? knkTemplateTextPlugin : plugin,
);

function field(
	field_type: string,
	api_accessor: string,
	name: string,
	extra: Partial<Field> = {},
): Field {
	return {
		field_type,
		config: { name, api_accessor, required: false, instructions: "" },
		settings: {},
		system: false,
		...extra,
	};
}

const SPEC: Field[] = [
	field("text", "title", "Titel"),
	field("date", "issued", "Datum"),
	field("computed_text", "other", "Andere", {
		settings: { template: "{{.title}}" },
	}),
	field("fieldset", "meta", "Meta", {
		children: [field("text", "author", "Autor")],
	}),
	field("group", "rows", "Zeilen", {
		children: [field("text", "cell", "Zelle")],
	}),
];

function renderPanel(template: string) {
	const name = field("computed_text", "name", "Name", {
		settings: { template },
	});
	function Harness() {
		const [current, setCurrent] = useState<Field>(name);
		return (
			<>
				<FieldConfigPanel
					field={current}
					plugin={knkTemplateTextPlugin}
					plugins={plugins}
					draft={[current, ...SPEC]}
					fieldErrors={[]}
					onFieldChange={setCurrent}
					onClose={() => {}}
					committedAccessors={new Set()}
					baselineAccessor="name"
					labels={DEFAULT_EDITOR_LABELS}
				/>
				<pre data-testid="dump">{JSON.stringify(current.settings)}</pre>
			</>
		);
	}
	const result = render(
		<EditorWrap plugins={plugins}>
			<Harness />
		</EditorWrap>,
	);
	fireEvent.click(
		screen.getByRole("tab", { name: DEFAULT_EDITOR_LABELS.panelTabType }),
	);
	return result;
}

async function editorIn(container: HTMLElement): Promise<TiptapEditor> {
	return waitFor(() => {
		const dom = container.querySelector(".ProseMirror") as
			| (HTMLElement & { editor?: TiptapEditor })
			| null;
		if (!dom?.editor) throw new Error("no editor rendered");
		return dom.editor;
	});
}

function settings(): unknown {
	return JSON.parse(screen.getByTestId("dump").textContent ?? "null");
}

describe("knkTemplateTextPlugin in the config panel", () => {
	it("shows knkeditor's template field editor, a placeholder as a chip", async () => {
		const { container } = renderPanel("Heft {{ .title }}");
		const editor = await editorIn(container);
		expect(screen.queryByTestId("computed-text-template")).toBeNull();
		expect(editor.getText()).toContain("Heft");
		// The chip names the Field the path reads, as the Spec labels it.
		const chips = container.querySelectorAll("[data-template-field-chip]");
		expect(Array.from(chips).map((chip) => chip.textContent)).toEqual([
			"Titel",
		]);
	});

	it("lists exactly the Spec's admissible paths on {{", async () => {
		const { container } = renderPanel("");
		const editor = await editorIn(container);
		await act(async () => {
			editor.chain().focus().insertContent("{{").run();
		});
		// knkeditor's picker rows carry no role: each is a label and the path.
		const rows = await waitFor(() => {
			const found = document.querySelectorAll(
				"[data-template-field-picker] [data-picker-row]",
			);
			if (found.length === 0) throw new Error("no picker open");
			return Array.from(found);
		});
		expect(
			rows.map((row) =>
				Array.from(row.children).map((span) => span.textContent),
			),
		).toEqual([
			["Titel", ".title"],
			["Datum", ".issued"],
			["Meta · Autor", ".meta.author"],
		]);
	});

	it("keeps a template beyond the chip subset as plain text, unchanged", async () => {
		const template = '{{with .title}}{{.}}{{end}} – {{.issued | printf "%v"}}';
		const { container } = renderPanel(template);
		const editor = await editorIn(container);
		expect(editor.getText()).toBe(template);
		expect(settings()).toEqual({ template });

		// An edit writes the text back verbatim around it.
		await act(async () => {
			editor.commands.insertContentAt(editor.state.doc.content.size - 1, "!");
		});
		expect(settings()).toEqual({ template: `${template}!` });
	});
});
