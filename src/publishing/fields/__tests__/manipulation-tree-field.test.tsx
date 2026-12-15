// src/publishing/fields/__tests__/manipulation-tree-field.test.tsx
/**
 * The Manipulation Tree's editor, first slice (#486): rendered through
 * `SpecForm` with the publishing field types and a fake reference Adapter, as
 * an Author sees it — the rows, their marks and Pins, what the picker offers,
 * and the form value after each action.
 */
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import {
	act,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FormProvider, useForm, useWatch } from "react-hook-form";
import { describe, expect, it } from "vitest";
import type { FieldKitAdapters, TocNode } from "../../../renderer/adapters";
import { FieldKitProvider } from "../../../renderer/provider";
import {
	SpecForm,
	type SpecFormLabels,
} from "../../../renderer/spec-form/spec-form";
import { builtInFieldTypes } from "../../../schema/field-types";
import type { Field } from "../../../schema/types";
import {
	createFakeReferenceAdapter,
	fakeCatalogue,
} from "../../../test/fake-reference-adapter";
import { publishingFieldTypes } from "../..";
import type { ManipulationNode } from "../../field-types/manipulation-tree";

const ACCESSOR = "title";
const plugins = [...builtInFieldTypes, ...publishingFieldTypes];

function treeField(settings: Record<string, unknown> = {}): Field {
	return {
		field_type: "manipulation_tree",
		config: {
			name: "Composition",
			api_accessor: ACCESSOR,
			required: false,
			instructions: "",
		},
		settings: { blueprints: [{ blueprint: "article" }], ...settings },
		children: null,
		system: false,
	} as Field;
}

function StoredValue() {
	const value = useWatch({ name: ACCESSOR });
	return <output data-testid="stored">{JSON.stringify(value ?? null)}</output>;
}

function stored(): ManipulationNode[] {
	return JSON.parse(screen.getByTestId("stored").textContent ?? "null");
}

type ReferenceAdapter = NonNullable<FieldKitAdapters["reference"]>;

interface RenderOptions {
	adapter?: ReferenceAdapter;
	field?: Field;
	mode?: "edit" | "read";
	labels?: SpecFormLabels;
}

function renderTree(
	value: ManipulationNode[],
	{
		adapter = createFakeReferenceAdapter(),
		field = treeField(),
		mode = "edit",
		labels,
	}: RenderOptions = {},
) {
	function Harness() {
		const methods = useForm({ defaultValues: { [ACCESSOR]: value } });
		return (
			<ChakraProvider value={defaultSystem}>
				<FieldKitProvider plugins={plugins} adapters={{ reference: adapter }}>
					<FormProvider {...methods}>
						<SpecForm
							schema={[field]}
							mode={mode}
							values={{ [ACCESSOR]: value }}
							labels={labels}
						/>
						<StoredValue />
					</FormProvider>
				</FieldKitProvider>
			</ChakraProvider>
		);
	}
	return render(<Harness />);
}

function rows(): HTMLElement[] {
	return screen.queryAllByTestId("reference-row");
}

function rowOf(name: string): HTMLElement {
	const row = rows().find((each) =>
		within(each).queryByText(name, {
			selector:
				"[data-testid=reference-row-name], [data-testid=reference-row-name] *",
		}),
	);
	if (!row) throw new Error(`No row for ${name}`);
	return row;
}

function node(
	id: string,
	extra: Partial<ManipulationNode> = {},
): ManipulationNode {
	return { _id: `n-${id}`, id, intent: "include", ...extra };
}

/** A law, two of its paragraphs, and a second law. */
function law(): ManipulationNode[] {
	return [
		node("article-1", {
			pin: "article-1-r2",
			children: [
				node("article-2", { origin: "toc", pin: "article-2-r1" }),
				node("article-3", { origin: "manual" }),
			],
		}),
		node("author-1", { pin: "author-1-r2" }),
	];
}

async function pick(user: ReturnType<typeof userEvent.setup>, name: string) {
	const picker = await screen.findByTestId("reference-picker");
	await user.click(await within(picker).findByText(name));
}

describe("ManipulationTreeField", () => {
	it("shows the value as a tree, not as JSON", async () => {
		renderTree(law());
		await waitFor(() => expect(rows()).toHaveLength(4));
		expect(screen.queryByRole("textbox")).toBeNull();
		await screen.findByText("Cats of the world");
		expect(rows().map((row) => row.getAttribute("data-depth"))).toEqual([
			"0",
			"1",
			"1",
			"0",
		]);
	});

	it("offers no drag until moves carry their rules", async () => {
		renderTree(law());
		await screen.findByText("Cats of the world");
		expect(screen.queryAllByRole("button", { name: /^Reorder / })).toHaveLength(
			0,
		);
	});

	it("offers only the Field's Blueprints and none of the top-level Contents", async () => {
		const user = userEvent.setup();
		const adapter = createFakeReferenceAdapter();
		renderTree(law(), { adapter });
		await user.click(
			await screen.findByRole("button", { name: "Add content" }),
		);
		const picker = await screen.findByTestId("reference-picker");
		// article-2 sits below a law, so it is offered; article-1 is a law.
		await within(picker).findByText("Dogs of the world");
		expect(within(picker).queryByText("Cats of the world")).toBeNull();
		expect(within(picker).queryByText("Ada Lovelace")).toBeNull();
		const query = adapter.searches[adapter.searches.length - 1];
		expect(query.blueprintIds).toEqual(["article"]);
		expect(query.excludeIds).toEqual(["article-1", "author-1"]);
	});

	it("adds a Content with its table of contents when the Adapter offers toc", async () => {
		const user = userEvent.setup();
		const asked: string[] = [];
		const adapter: ReferenceAdapter = {
			...createFakeReferenceAdapter(),
			toc: async (contentId: string): Promise<TocNode> => {
				asked.push(contentId);
				return {
					id: contentId,
					pin: `${contentId}-r2`,
					children: [
						{
							id: "article-2",
							pin: "article-2-r1",
							children: [{ id: "article-3" }],
						},
					],
				};
			},
		};
		renderTree([], { adapter });
		await user.click(
			await screen.findByRole("button", { name: "Add content" }),
		);
		await pick(user, "Cats of the world");
		await waitFor(() => expect(stored()).toHaveLength(1));
		expect(asked).toEqual(["article-1"]);
		const [root] = stored();
		expect(root).toMatchObject({
			id: "article-1",
			intent: "include",
			pin: "article-1-r2",
		});
		expect(root.origin).toBeUndefined();
		expect(root.children).toHaveLength(1);
		const [paragraph] = root.children ?? [];
		expect(paragraph).toMatchObject({
			id: "article-2",
			intent: "include",
			origin: "toc",
			pin: "article-2-r1",
		});
		const [leaf] = paragraph.children ?? [];
		expect(leaf).toMatchObject({
			id: "article-3",
			intent: "include",
			origin: "toc",
		});
		expect(leaf.pin).toBeUndefined();
		const ids = [root._id, paragraph._id, leaf._id];
		expect(new Set(ids).size).toBe(3);
		for (const id of ids) expect(id).toEqual(expect.any(String));
	});

	it("adds a single node when the Adapter offers no toc", async () => {
		const user = userEvent.setup();
		renderTree([]);
		await user.click(
			await screen.findByRole("button", { name: "Add content" }),
		);
		await pick(user, "Cats of the world");
		await waitFor(() => expect(stored()).toHaveLength(1));
		const [root] = stored();
		expect(root).toEqual({
			_id: expect.any(String),
			id: "article-1",
			intent: "include",
		});
	});

	it("marks a node without a Pin as a Gap", async () => {
		renderTree(law());
		await screen.findByText("Cats of the world");
		await waitFor(() =>
			expect(
				within(rowOf("Catalogues explained")).getByText("Gap"),
			).toBeTruthy(),
		);
		expect(within(rowOf("Cats of the world")).queryByText("Gap")).toBeNull();
		expect(within(rowOf("Dogs of the world")).queryByText("Gap")).toBeNull();
	});

	it("inserts between two rows at exactly that place and depth", async () => {
		const user = userEvent.setup();
		renderTree(law());
		await screen.findByText("Cats of the world");
		// The gap between the law's two paragraphs, one level in.
		const strip = screen.queryAllByTestId("reference-insert-strip")[2];
		fireEvent.mouseMove(strip, { clientX: 24 });
		fireEvent.click(strip);
		await pick(user, "Dogs of the world");
		await waitFor(() => expect(stored()[0].children).toHaveLength(3));
		const children = stored()[0].children ?? [];
		expect(children.map((child) => child.id)).toEqual([
			"article-2",
			"article-2",
			"article-3",
		]);
		expect(children[1]).toMatchObject({ intent: "include", origin: "manual" });
		expect(children[1]._id).not.toBe(children[0]._id);
	});

	it("never re-parents a toc node: an insert between two adopts neither", async () => {
		const user = userEvent.setup();
		renderTree(law());
		await screen.findByText("Cats of the world");
		// Between the law's two paragraphs, pointing at the top level: an
		// adopting strip would hang the second paragraph under the new node.
		const strip = screen.queryAllByTestId("reference-insert-strip")[2];
		fireEvent.mouseMove(strip, { clientX: 0 });
		expect(strip.getAttribute("data-depth")).toBe("1");
		expect(strip.getAttribute("aria-label")).not.toMatch(/adopting/);
		fireEvent.click(strip);
		await pick(user, "Dogs of the world");
		await waitFor(() => expect(stored()[0].children).toHaveLength(3));
		const value = stored();
		expect(value.map((node) => node.id)).toEqual(["article-1", "author-1"]);
		const children = value[0].children ?? [];
		expect(children.map((child) => child.id)).toEqual([
			"article-2",
			"article-2",
			"article-3",
		]);
		for (const child of children) {
			expect(child.children).toBeUndefined();
			expect(child.moved).toBeUndefined();
		}
		expect(children[2]).toMatchObject({ _id: "n-article-3", origin: "manual" });
	});

	it("inserts a Content with its table of contents at the place and depth chosen", async () => {
		const user = userEvent.setup();
		const adapter: ReferenceAdapter = {
			...createFakeReferenceAdapter(),
			toc: async (contentId: string): Promise<TocNode> => ({
				id: contentId,
				pin: `${contentId}-r1`,
				children: [{ id: "author-2", pin: "author-2-r1" }],
			}),
		};
		renderTree(law(), { adapter });
		await screen.findByText("Cats of the world");
		// Between the law's two paragraphs, one level in.
		const strip = screen.queryAllByTestId("reference-insert-strip")[2];
		fireEvent.mouseMove(strip, { clientX: 24 });
		fireEvent.click(strip);
		await pick(user, "Dogs of the world");
		await waitFor(() => expect(stored()[0].children).toHaveLength(3));
		const [first, added, last] = stored()[0].children ?? [];
		expect(first.id).toBe("article-2");
		expect(added).toMatchObject({
			id: "article-2",
			intent: "include",
			origin: "manual",
			pin: "article-2-r1",
			children: [
				{
					id: "author-2",
					intent: "include",
					origin: "toc",
					pin: "author-2-r1",
				},
			],
		});
		// The paragraph after the gap stays where it was, not adopted.
		expect(last.id).toBe("article-3");
		expect(last.children).toBeUndefined();
		expect(stored()[1].id).toBe("author-1");
	});

	it("offers delete on a top-level and a manual node, and none on a toc node", async () => {
		const user = userEvent.setup();
		renderTree(law());
		await screen.findByText("Cats of the world");
		expect(
			within(rowOf("Dogs of the world")).queryByRole("button", {
				name: /Actions for/,
			}),
		).toBeNull();
		await user.click(
			within(rowOf("Catalogues explained")).getByRole("button", {
				name: "Actions for Catalogues explained",
			}),
		);
		await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
		await waitFor(() => expect(stored()[0].children).toHaveLength(1));
		expect(stored()[0].children?.[0].id).toBe("article-2");

		await user.click(
			within(rowOf("Ada Lovelace")).getByRole("button", {
				name: "Actions for Ada Lovelace",
			}),
		);
		await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
		await waitFor(() => expect(stored()).toHaveLength(1));
		expect(stored()[0].id).toBe("article-1");
	});

	it("confirms a delete when manipulations hang below", async () => {
		const user = userEvent.setup();
		const value = law();
		value[0].children = [
			node("article-2", { origin: "toc", intent: "exclude" }),
			node("article-3", { origin: "manual" }),
		];
		renderTree(value);
		await screen.findByText("Cats of the world");
		await user.click(
			within(rowOf("Cats of the world")).getByRole("button", {
				name: "Actions for Cats of the world",
			}),
		);
		await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
		const dialog = await screen.findByRole("dialog");
		expect(
			within(dialog).getByText(/left out, replaced or annotated/),
		).toBeTruthy();
		await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		expect(stored()).toHaveLength(2);

		await user.click(
			within(rowOf("Cats of the world")).getByRole("button", {
				name: "Actions for Cats of the world",
			}),
		);
		await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
		const again = await screen.findByRole("dialog");
		await user.click(within(again).getByRole("button", { name: "Delete" }));
		await waitFor(() => expect(stored()).toHaveLength(1));
		expect(stored()[0].id).toBe("author-1");
	});

	it("shows each node's Pin label and changes it through listPinTargets", async () => {
		const user = userEvent.setup();
		const adapter = createFakeReferenceAdapter();
		renderTree(law(), { adapter });
		await screen.findByText("Cats of the world");
		const trigger = await within(rowOf("Cats of the world")).findByRole(
			"button",
			{ name: "Release of Cats of the world: Spring release" },
		);
		expect(adapter.pinTargetQueries).toContainEqual({
			contentId: "article-1",
			mode: "release",
		});
		await user.click(trigger);
		await user.click(await screen.findByRole("menuitem", { name: /Launch/ }));
		await waitFor(() => expect(stored()[0].pin).toBe("article-1-r1"));
	});

	it("shows the marks in read mode, and no action", async () => {
		const value = law();
		value[0].children = [
			node("article-2", {
				origin: "toc",
				pin: "article-2-r1",
				intent: "exclude",
				mode: "itemOnly",
				moved: true,
			}),
			node("article-3", { origin: "manual", intent: "annotate" }),
		];
		value[1] = node("author-1", {
			pin: "author-1-r2",
			intent: "replace",
			with: { id: "author-2" },
		});
		renderTree(value, { mode: "read" });
		await screen.findByText("Cats of the world");
		const paragraph = rowOf("Dogs of the world");
		expect(
			within(paragraph).getByText("Left out · this node only"),
		).toBeTruthy();
		expect(within(paragraph).getByText("Moved")).toBeTruthy();
		expect(
			within(rowOf("Catalogues explained")).getByText("Annotated"),
		).toBeTruthy();
		expect(within(rowOf("Catalogues explained")).getByText("Gap")).toBeTruthy();
		expect(within(rowOf("Ada Lovelace")).getByText("Replaced")).toBeTruthy();
		await within(rowOf("Cats of the world")).findByText("Spring release");
		expect(
			screen.queryAllByRole("button", {
				name: /Actions for|Release of|Reorder/,
			}),
		).toHaveLength(0);
		expect(screen.queryByRole("button", { name: "Add content" })).toBeNull();
	});

	it("takes its strings from SpecForm's labels", async () => {
		renderTree([node("article-1")], {
			labels: {
				fieldTypes: {
					manipulation_tree: { gap: "Lücke", addContent: "Inhalt hinzufügen" },
				},
			},
		});
		await screen.findByText("Cats of the world");
		expect(screen.getByText("Lücke")).toBeTruthy();
		expect(
			screen.getByRole("button", { name: "Inhalt hinzufügen" }),
		).toBeTruthy();
	});
});

/** Generous on purpose, as the Reference Tree's own windowing suite is: the
 * suite runs under `test:gate` beside other lanes, and mounting ten thousand
 * rows takes jsdom far longer than this. */
const FIRST_RENDER_BUDGET_MS = 15_000;
const MAX_MOUNTED_ROWS = 60;
const SIZE = 10_000;

describe("ManipulationTreeField with 10,000 nodes", () => {
	it("mounts only the visible rows and renders within the budget", async () => {
		const catalogue = fakeCatalogue(SIZE);
		const byId = new Map(catalogue.map((content) => [content.id, content]));
		const adapter: ReferenceAdapter = {
			...createFakeReferenceAdapter({ contents: catalogue }),
			fetch: async (ids: string[]) =>
				ids.flatMap((id) => {
					const content = byId.get(id);
					return content ? [{ ...content }] : [];
				}),
		};
		const value = catalogue.map((content, index) =>
			node(content.id, { _id: `n${String(index)}`, pin: `${content.id}-r1` }),
		);
		const started = performance.now();
		await act(async () => {
			renderTree(value, { adapter });
		});
		await waitFor(() => expect(rows().length).toBeGreaterThan(0));
		const elapsed = performance.now() - started;
		expect(rows().length).toBeLessThanOrEqual(MAX_MOUNTED_ROWS);
		expect(elapsed).toBeLessThan(FIRST_RENDER_BUDGET_MS);
	}, 60_000);
});
