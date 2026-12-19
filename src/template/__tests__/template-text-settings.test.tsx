import {
	act,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import type { Editor as TiptapEditor } from "@tiptap/core";
import { useState } from "react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { EditorWrap } from "../../editor/__tests__/editor-helpers";
import { FieldConfigPanel } from "../../editor/field-config-panel";
import { DEFAULT_EDITOR_LABELS } from "../../editor/spec-editor";
import type { FieldKitAdapters } from "../../renderer/adapters";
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

function renderPanel(
	template: string,
	{
		spec = SPEC,
		adapters,
	}: { spec?: Field[]; adapters?: FieldKitAdapters } = {},
) {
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
					draft={[current, ...spec]}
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
		<EditorWrap plugins={plugins} adapters={adapters}>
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

/** Types `{{` and reads the picker's rows, each as its label and path. */
async function pickerRows(container: HTMLElement): Promise<string[][]> {
	const editor = await editorIn(container);
	await act(async () => {
		editor.chain().focus().insertContent("{{").run();
	});
	// knkeditor's picker rows carry no role: each is a label and the path.
	const rows = await waitFor(
		() => {
			const found = document.querySelectorAll(
				"[data-template-field-picker] [data-picker-row]",
			);
			if (found.length === 0) throw new Error("no picker open");
			return Array.from(found);
			// The gate's suite runs loaded (CLAUDE.md, `test:gate`): a whole
			// knkeditor editor opening its picker can take longer than a second.
		},
		{ timeout: 5000 },
	);
	return rows.map((row) =>
		Array.from(row.children).map((span) => span.textContent ?? ""),
	);
}

// A Fieldset linked by a Blueprint Pin, as a draft holds it before Preview or
// a Consumer resolves it: the Pin, no `children` (ADR-0003, ADR-0020).
const PINNED: Field[] = [
	field("text", "title", "Titel"),
	field("fieldset", "source", "Quelle", {
		settings: { blueprint: "rel_source" },
	}),
];

const SOURCE_RELEASE: Field[] = [
	field("text", "journal", "Zeitschrift"),
	field("computed_text", "short", "Kurz", {
		settings: { template: "{{.journal}}" },
	}),
];

/** Lets the draft's resolution, its Releases already answered, reach state. */
async function settle(): Promise<void> {
	for (let i = 0; i < 5; i += 1) await act(async () => {});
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
		expect(await pickerRows(container)).toEqual([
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

	it("offers the Fields of a Pin-linked Fieldset, resolved through the blueprint adapter", async () => {
		const asked: string[] = [];
		const { container } = renderPanel("", {
			spec: PINNED,
			adapters: {
				blueprint: {
					getSchema: async (releaseId) => {
						asked.push(releaseId);
						return SOURCE_RELEASE;
					},
				},
			},
		});
		await waitFor(() => expect(asked).toEqual(["rel_source"]));
		await settle();
		// The Release's own Template Text is not offered either.
		expect(await pickerRows(container)).toEqual([
			["Titel", ".title"],
			["Quelle · Zeitschrift", ".source.journal"],
		]);
	});

	it("offers nothing below a Pin-linked Fieldset that cannot be resolved, and still edits", async () => {
		const logged = vi.spyOn(console, "error").mockImplementation(() => {});
		const asked: string[] = [];
		try {
			const { container } = renderPanel("", {
				spec: [
					...PINNED,
					field("fieldset", "gone", "Weg", {
						settings: { blueprint: "rel_gone" },
					}),
					field("fieldset", "broken", "Kaputt", {
						settings: { blueprint: "rel_broken" },
					}),
				],
				adapters: {
					blueprint: {
						getSchema: (releaseId) => {
							asked.push(releaseId);
							if (releaseId === "rel_gone") {
								return Promise.reject(new Error("gone"));
							}
							// Not a list of Fields: resolve_invalid_release.
							if (releaseId === "rel_broken") {
								return Promise.resolve([{ nope: true }] as never);
							}
							return Promise.resolve(SOURCE_RELEASE);
						},
					},
				},
			});
			const failures = () =>
				logged.mock.calls.filter(([message]) =>
					String(message).startsWith("Template paths"),
				);
			await waitFor(() => expect(failures()).toHaveLength(2));
			await settle();
			// The Fieldset that resolved still offers its Fields.
			expect(await pickerRows(container)).toEqual([
				["Titel", ".title"],
				["Quelle · Zeitschrift", ".source.journal"],
			]);
			const editor = await editorIn(container);
			await act(async () => {
				editor.chain().focus().insertContent("Heft").run();
			});
			expect(settings()).toEqual({ template: expect.stringContaining("Heft") });
			// Edits re-resolve the draft, but no Release is fetched twice, nor
			// a failure reported twice.
			await act(async () => {});
			expect([...asked].sort()).toEqual([
				"rel_broken",
				"rel_gone",
				"rel_source",
			]);
			expect(failures()).toHaveLength(2);
		} finally {
			logged.mockRestore();
		}
	});
});
