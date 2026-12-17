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
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FieldKitAdapters, TocNode } from "../../../renderer/adapters";
import { FieldKitProvider } from "../../../renderer/provider";
import {
	SpecForm,
	type SpecFormLabels,
} from "../../../renderer/spec-form/spec-form";
import { builtInFieldTypes } from "../../../schema/field-types";
import { REFERENCE_TREE_WINDOW_THRESHOLD } from "../../../schema/reference-tree";
import type { Field } from "../../../schema/types";
import { validateValue } from "../../../schema/validate-value";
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
	/** Adapters beside the reference one. */
	adapters?: Omit<FieldKitAdapters, "reference">;
}

function renderTree(
	value: ManipulationNode[],
	{
		adapter = createFakeReferenceAdapter(),
		field = treeField(),
		mode = "edit",
		labels,
		adapters,
	}: RenderOptions = {},
) {
	function Harness() {
		const methods = useForm({ defaultValues: { [ACCESSOR]: value } });
		return (
			<ChakraProvider value={defaultSystem}>
				<FieldKitProvider
					plugins={plugins}
					adapters={{ ...adapters, reference: adapter }}
				>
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

/**
 * Opens a row's action menu and answers that menu's content: its own items
 * only. A menu closed before keeps its items in the DOM, so a screen-wide
 * menuitem query can find — and click — the closed menu's twin instead of
 * this one's (a race CI met in the annotating tests).
 */
async function openRowMenu(
	user: ReturnType<typeof userEvent.setup>,
	name: string,
): Promise<HTMLElement> {
	return openMenu(user, () => rowMenuTrigger(name));
}

/** The button that opens a row's action menu, as the row shows it now. */
function rowMenuTrigger(name: string): HTMLElement {
	return within(rowOf(name)).getByRole("button", {
		name: `Actions for ${name}`,
	});
}

/**
 * Opens the menu a trigger controls and answers that menu's content, for the
 * same reason as openRowMenu: a screen-wide menuitem query can reach a closed
 * menu's twin.
 */
async function openMenu(
	user: ReturnType<typeof userEvent.setup>,
	getTrigger: () => HTMLElement,
): Promise<HTMLElement> {
	// The trigger is looked up afresh each time, never held: a row can be
	// mounted anew between two looks (a filtered tree did, in CI), and the
	// detached trigger then claims to be open for a menu that is gone.
	const first = getTrigger();
	const label = first.getAttribute("aria-label") ?? first.textContent;
	// A click while the menu before is still closing can be swallowed:
	// open only from closed, and answer only once open.
	await waitFor(() =>
		expect(getTrigger().getAttribute("aria-expanded")).not.toBe("true"),
	);
	await user.click(getTrigger());
	// Wait for the menu to open without clicking again: a second click from
	// inside a polling waitFor could land after the first click opened the
	// menu but before aria-expanded said so, and close it again; the polls
	// then alternate open and closed until the timeout (#553). Once this
	// wait has failed, the click is taken as swallowed and asked again
	// exactly once — unless the trigger says open by now (its content only
	// slow to mount), where a click would close it. The two waits split the
	// 5s the single wait had before, so a failure costs no more than it did.
	const awaitOpen = (timeout: number) =>
		waitFor(() => contentOfOpenMenu(getTrigger(), label), { timeout });
	try {
		return await awaitOpen(1_500);
	} catch {
		if (getTrigger().getAttribute("aria-expanded") !== "true") {
			await user.click(getTrigger());
		}
		return awaitOpen(3_500);
	}
}

/** The content of the menu a trigger controls; throws while it is not open. */
function contentOfOpenMenu(
	trigger: HTMLElement,
	label: string | null,
): HTMLElement {
	if (trigger.getAttribute("aria-expanded") !== "true") {
		throw new Error(`Menu for ${label} not open`);
	}
	const id = trigger.getAttribute("aria-controls");
	const found = id ? document.getElementById(id) : null;
	if (!found) throw new Error(`No menu for ${label}`);
	return found;
}

/** A row's menu items, read and the menu closed again. */
async function menuOf(user: ReturnType<typeof userEvent.setup>, name: string) {
	const content = await openRowMenu(user, name);
	const items = await within(content).findAllByRole("menuitem");
	const labels = items.map((item) => item.textContent);
	// Closed by its trigger, not by Escape: Escape reaches the menu only
	// while focus is inside it, which jsdom does not always give it, and
	// a menu left open swallows the next row's click.
	await user.click(rowMenuTrigger(name));
	await waitFor(() =>
		expect(rowMenuTrigger(name).getAttribute("aria-expanded")).not.toBe("true"),
	);
	return labels;
}

/** Chooses one of a row's actions, from that row's own menu. */
async function chooseRowAction(
	user: ReturnType<typeof userEvent.setup>,
	name: string,
	action: string,
) {
	const menu = await openRowMenu(user, name);
	await user.click(await within(menu).findByRole("menuitem", { name: action }));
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

describe("ManipulationTreeField", { timeout: 20_000 }, () => {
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

	it("an insert between two toc nodes adopts neither", async () => {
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
		// A toc node is left out, never deleted.
		const tocMenu = await menuOf(user, "Dogs of the world");
		expect(tocMenu).toContain("Leave out");
		expect(tocMenu).not.toContain("Delete");
		await chooseRowAction(user, "Catalogues explained", "Delete");
		await waitFor(() => expect(stored()[0].children).toHaveLength(1));
		expect(stored()[0].children?.[0].id).toBe("article-2");

		await chooseRowAction(user, "Ada Lovelace", "Delete");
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
		await chooseRowAction(user, "Cats of the world", "Delete");
		const dialog = await screen.findByRole("dialog");
		expect(
			within(dialog).getByText(/left out, replaced or annotated/),
		).toBeTruthy();
		await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		expect(stored()).toHaveLength(2);

		await chooseRowAction(user, "Cats of the world", "Delete");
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
		const pinTrigger = { name: "Release of Cats of the world: Spring release" };
		await within(rowOf("Cats of the world")).findByRole("button", pinTrigger);
		expect(adapter.pinTargetQueries).toContainEqual({
			contentId: "article-1",
			mode: "release",
		});
		const pins = await openMenu(user, () =>
			within(rowOf("Cats of the world")).getByRole("button", pinTrigger),
		);
		await user.click(
			await within(pins).findByRole("menuitem", { name: /Launch/ }),
		);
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

/**
 * jsdom lays nothing out, so dnd-kit's keyboard sensor finds no direction to
 * move in: fake a column, one row per 60px, as the Reference Tree's own drag
 * tests do. Pointer drags need a layout engine; they resolve through the same
 * `dropDepthBounds` and move report the keyboard does.
 */
function mockRowRects() {
	return vi
		.spyOn(Element.prototype, "getBoundingClientRect")
		.mockImplementation(function (this: Element) {
			const all = Array.from(
				document.querySelectorAll('[data-testid="reference-row"]'),
			);
			const index = all.indexOf(this);
			const top = index === -1 ? 0 : index * 60;
			return {
				top,
				bottom: top + 50,
				left: 0,
				right: 200,
				width: 200,
				height: 50,
				x: 0,
				y: top,
				toJSON() {
					return this;
				},
			} as DOMRect;
		});
}

/** Drags a row from the keyboard: lift, press `codes`, release. */
async function keyboardDrag(name: string, ...codes: string[]) {
	const grip = screen.getByRole("button", { name: `Reorder ${name}` });
	grip.focus();
	fireEvent.keyDown(grip, { code: "Space" });
	// The KeyboardSensor attaches its listener in a setTimeout after
	// activation — yield a macrotask before the first key.
	await act(async () => {
		await new Promise((resolve) => setTimeout(resolve, 0));
	});
	for (const code of [...codes, "Space"]) {
		await act(async () => {
			fireEvent.keyDown(document.activeElement ?? document.body, { code });
		});
	}
}

/** Two laws, each with a paragraph of its table of contents. */
function twoLaws(): ManipulationNode[] {
	return [
		node("article-1", {
			pin: "article-1-r2",
			children: [node("article-2", { origin: "toc", pin: "article-2-r1" })],
		}),
		node("author-1", {
			pin: "author-1-r2",
			children: [node("article-3", { origin: "toc", pin: "article-3-r1" })],
		}),
	];
}

// A pick, a toc answer and a dialog through a whole SpecForm: as the other
// blocks of this file, more than the default 5s on a loaded machine.
describe("ManipulationTreeField caps on an expansion", {
	timeout: 20_000,
}, () => {
	/** A toc answering a law with two paragraphs, the second holding one
	 * more: four nodes, three levels. */
	const deepToc: ReferenceAdapter = {
		...createFakeReferenceAdapter(),
		toc: async (contentId: string): Promise<TocNode> => ({
			id: contentId,
			pin: `${contentId}-r1`,
			children: [
				{ id: "author-2", pin: "author-2-r1" },
				{
					id: "article-3",
					pin: "article-3-r1",
					children: [{ id: "author-1", pin: "author-1-r1" }],
				},
			],
		}),
	};

	/** The warning, found by its title: the picker drawer is a dialog too,
	 * and may still be closing when the warning opens. */
	async function capWarning(): Promise<HTMLElement> {
		const title = await screen.findByText(/past the Field's caps/);
		const dialog = title.closest("[role=dialog]");
		if (!(dialog instanceof HTMLElement)) throw new Error("No warning dialog");
		return dialog;
	}

	function noCapWarning() {
		expect(screen.queryByText(/past the Field's caps/)).toBeNull();
	}

	async function addCats(user: ReturnType<typeof userEvent.setup>) {
		await user.click(
			await screen.findByRole("button", { name: "Add content" }),
		);
		await pick(user, "Cats of the world");
	}

	async function insertDogsOneLevelIn(
		user: ReturnType<typeof userEvent.setup>,
	) {
		await screen.findByText("Cats of the world");
		// Between the law's two paragraphs, one level in.
		const strip = screen.queryAllByTestId("reference-insert-strip")[2];
		fireEvent.mouseMove(strip, { clientX: 24 });
		fireEvent.click(strip);
		await pick(user, "Dogs of the world");
	}

	it("warns before an add whose table of contents passes max_items, and changes nothing on cancel", async () => {
		const user = userEvent.setup();
		renderTree([node("author-1", { pin: "author-1-r2" })], {
			adapter: deepToc,
			field: treeField({ max_items: 4 }),
		});
		await addCats(user);
		const dialog = await capWarning();
		expect(dialog.textContent).toMatch(
			/brings 4 nodes: the tree would hold 5, more than the 4 it allows/,
		);
		await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
		await waitFor(noCapWarning);
		expect(stored().map((each) => each.id)).toEqual(["author-1"]);
	});

	it("adds the expanded Content past max_items once the Author confirms", async () => {
		const user = userEvent.setup();
		renderTree([node("author-1", { pin: "author-1-r2" })], {
			adapter: deepToc,
			field: treeField({ max_items: 4 }),
		});
		await addCats(user);
		const dialog = await capWarning();
		await user.click(
			within(dialog).getByRole("button", { name: "Add anyway" }),
		);
		await waitFor(() => expect(stored()).toHaveLength(2));
		const [, added] = stored();
		expect(added).toMatchObject({ id: "article-1", pin: "article-1-r1" });
		expect(added.children).toHaveLength(2);
	});

	it("warns before an insert whose branch at that depth passes max_depth", async () => {
		const user = userEvent.setup();
		renderTree(law(), {
			adapter: deepToc,
			field: treeField({ max_depth: 3 }),
		});
		await insertDogsOneLevelIn(user);
		const dialog = await capWarning();
		expect(dialog.textContent).toMatch(
			/reaches 4 levels deep, more than the 3 it allows/,
		);
		await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
		await waitFor(noCapWarning);
		expect(stored()).toEqual(law());

		await insertDogsOneLevelIn(user);
		await user.click(
			within(await capWarning()).getByRole("button", { name: "Add anyway" }),
		);
		await waitFor(() => expect(stored()[0].children).toHaveLength(3));
		const [, inserted] = stored()[0].children ?? [];
		expect(inserted).toMatchObject({ id: "article-2", origin: "manual" });
		expect(inserted.children?.[1].children).toHaveLength(1);
	});

	it("adds without asking when no cap is set", async () => {
		const user = userEvent.setup();
		renderTree([], { adapter: deepToc });
		await addCats(user);
		await waitFor(() => expect(stored()).toHaveLength(1));
		expect(stored()[0].children).toHaveLength(2);
		noCapWarning();
	});

	it("inserts without asking when no cap is set", async () => {
		const user = userEvent.setup();
		renderTree(law(), { adapter: deepToc });
		await insertDogsOneLevelIn(user);
		await waitFor(() => expect(stored()[0].children).toHaveLength(3));
		noCapWarning();
	});

	it("adds without asking where the expansion fits both caps", async () => {
		const user = userEvent.setup();
		renderTree([node("author-1", { pin: "author-1-r2" })], {
			adapter: deepToc,
			field: treeField({ max_items: 5, max_depth: 3 }),
		});
		await addCats(user);
		await waitFor(() => expect(stored()).toHaveLength(2));
		noCapWarning();
	});
});

// A keyboard drag is a dozen act() flushes of a whole SpecForm; on a loaded
// machine one test of several drags passes the default 5s while doing nothing
// wrong, so this block allows more, as the gate's `test:gate` does.
describe("ManipulationTreeField moves", { timeout: 20_000 }, () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("reorders top-level nodes by keyboard", async () => {
		mockRowRects();
		renderTree(twoLaws());
		await screen.findByText("Ada Lovelace");
		// The lift folds Ada's branch: up twice is above the first law.
		await keyboardDrag("Ada Lovelace", "ArrowUp", "ArrowUp");
		await waitFor(() => expect(stored()[0].id).toBe("author-1"));
		const value = stored();
		expect(value.map((each) => each.id)).toEqual(["author-1", "article-1"]);
		expect(value[0].children?.[0].id).toBe("article-3");
		for (const root of value) expect(root.moved).toBeUndefined();
	});

	it("never drops a top-level node between a law and its paragraph", async () => {
		mockRowRects();
		renderTree(twoLaws());
		await screen.findByText("Ada Lovelace");
		const before = stored();
		// Up once is between the first law and its paragraph.
		await keyboardDrag("Ada Lovelace", "ArrowUp");
		expect(stored()).toEqual(before);
	});

	it("never nests a top-level node under another", async () => {
		mockRowRects();
		renderTree(twoLaws());
		await screen.findByText("Ada Lovelace");
		const before = stored();
		// Right asks to nest Ada under the first law, in place.
		await keyboardDrag("Ada Lovelace", "ArrowRight");
		expect(stored()).toEqual(before);
	});

	it("never lets a top-level leaf take a law's nodes", async () => {
		mockRowRects();
		renderTree(law());
		await screen.findByText("Ada Lovelace");
		const before = stored();
		// Up once is between the law's two paragraphs: Ada, a leaf, would
		// land at the top level adopting the second one.
		await keyboardDrag("Ada Lovelace", "ArrowUp");
		expect(stored()).toEqual(before);
	});

	it("marks a toc node moved within its law, and shows the mark", async () => {
		mockRowRects();
		renderTree(law());
		await screen.findByText("Dogs of the world");
		expect(within(rowOf("Dogs of the world")).queryByText("Moved")).toBeNull();
		await keyboardDrag("Dogs of the world", "ArrowDown");
		await waitFor(() =>
			expect(stored()[0].children?.map((each) => each.id)).toEqual([
				"article-3",
				"article-2",
			]),
		);
		const [manual, moved] = stored()[0].children ?? [];
		expect(moved).toMatchObject({ _id: "n-article-2", moved: true });
		// Its neighbour changed places without being picked up.
		expect(manual.moved).toBeUndefined();
		await within(rowOf("Dogs of the world")).findByText("Moved");
	});

	it("moves a toc node under another law, marking it moved", async () => {
		mockRowRects();
		renderTree(twoLaws());
		await screen.findByText("Dogs of the world");
		// Down twice is below Ada's paragraph, still one level in.
		await keyboardDrag("Dogs of the world", "ArrowDown", "ArrowDown");
		await waitFor(() => expect(stored()[0].children).toBeUndefined());
		const ada = stored()[1];
		expect(ada.children?.map((each) => each.id)).toEqual([
			"article-3",
			"article-2",
		]);
		expect(ada.children?.[1]).toMatchObject({ moved: true });
		expect(ada.children?.[0].moved).toBeUndefined();
	});

	it("does not mark a node that ends where it started", async () => {
		mockRowRects();
		renderTree(law());
		await screen.findByText("Dogs of the world");
		const before = stored();
		await keyboardDrag("Dogs of the world", "ArrowDown", "ArrowUp");
		await keyboardDrag("Dogs of the world");
		expect(stored()).toEqual(before);
		expect(within(rowOf("Dogs of the world")).queryByText("Moved")).toBeNull();
	});

	it("moves a manual node without marking it", async () => {
		mockRowRects();
		renderTree(law());
		await screen.findByText("Catalogues explained");
		await keyboardDrag("Catalogues explained", "ArrowUp");
		await waitFor(() => expect(stored()[0].children?.[0].id).toBe("article-3"));
		for (const child of stored()[0].children ?? []) {
			expect(child.moved).toBeUndefined();
		}
	});

	it("sends a moved node back to its original place, removing the mark", async () => {
		const user = userEvent.setup();
		const value = law();
		value[0].children = [
			node("article-2", { origin: "toc", pin: "article-2-r1", moved: true }),
		];
		renderTree(value);
		await screen.findByText("Dogs of the world");
		await within(rowOf("Dogs of the world")).findByText("Moved");
		await chooseRowAction(user, "Dogs of the world", "Back to original place");
		await waitFor(() =>
			expect(stored()[0].children?.[0]).not.toHaveProperty("moved"),
		);
		expect(stored()[0].children?.[0]).toMatchObject({
			_id: "n-article-2",
			origin: "toc",
		});
		expect(within(rowOf("Dogs of the world")).queryByText("Moved")).toBeNull();
		const menu = await openRowMenu(user, "Dogs of the world");
		await within(menu).findByRole("menuitem", { name: "Leave out" });
		expect(
			within(menu).queryByRole("menuitem", { name: "Back to original place" }),
		).toBeNull();
	});
});

describe("ManipulationTreeField's Reference Tree strings", {
	timeout: 20_000,
}, () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	const german: SpecFormLabels = {
		fieldTypes: {
			manipulation_tree: {
				reorder: "{name} verschieben",
				adopting: "Übernimmt {count} Knoten",
				adoptingOne: "Übernimmt {count} Knoten (einen)",
			},
		},
	};

	/** A law whose first paragraph holds one more, then a paragraph added
	 * by hand: lifting the last and going up once lands it between the
	 * first paragraph and its child, which it would then take. */
	function adoptingLaw(): ManipulationNode[] {
		return [
			node("article-1", {
				pin: "article-1-r2",
				children: [
					node("article-2", {
						origin: "toc",
						pin: "article-2-r1",
						children: [node("author-1", { origin: "toc" })],
					}),
					node("article-3", { origin: "manual" }),
				],
			}),
		];
	}

	it("names the drag handle and announces an adoption with SpecForm's labels", async () => {
		mockRowRects();
		renderTree(adoptingLaw(), { labels: german });
		await screen.findByText("Catalogues explained");
		expect(screen.queryAllByRole("button", { name: /^Reorder / })).toEqual([]);
		const grip = screen.getByRole("button", {
			name: "Catalogues explained verschieben",
		});
		grip.focus();
		fireEvent.keyDown(grip, { code: "Space" });
		await act(async () => {
			await new Promise((resolve) => setTimeout(resolve, 0));
		});
		await act(async () => {
			fireEvent.keyDown(document.activeElement ?? document.body, {
				code: "ArrowUp",
			});
		});
		const notice = screen.getByText("Übernimmt 1 Knoten (einen)");
		expect(notice.getAttribute("role")).toBe("status");
		await act(async () => {
			fireEvent.keyDown(document.activeElement ?? document.body, {
				code: "Escape",
			});
		});
	});

	it("keeps the English strings with no labels given", async () => {
		mockRowRects();
		renderTree(adoptingLaw());
		await screen.findByText("Catalogues explained");
		const grip = screen.getByRole("button", {
			name: "Reorder Catalogues explained",
		});
		grip.focus();
		fireEvent.keyDown(grip, { code: "Space" });
		await act(async () => {
			await new Promise((resolve) => setTimeout(resolve, 0));
		});
		await act(async () => {
			fireEvent.keyDown(document.activeElement ?? document.body, {
				code: "ArrowUp",
			});
		});
		expect(screen.getByTestId("reference-adoption-notice").textContent).toBe(
			"Adopting 1 Reference",
		);
		await act(async () => {
			fireEvent.keyDown(document.activeElement ?? document.body, {
				code: "Escape",
			});
		});
	});
});

describe("ManipulationTree's fold, Find, Reveal and insert strings", {
	timeout: 20_000,
}, () => {
	const german: SpecFormLabels = {
		fieldTypes: {
			manipulation_tree: {
				expand: "{name} aufklappen",
				collapse: "{name} zuklappen",
				expandAll: "Alle aufklappen",
				collapseAll: "Alle zuklappen",
				revealed: "{name} gefunden",
				insertAsRoot: "Als oberster Inhalt einfügen",
				insertAsChild: "Als Kind von {name} einfügen",
				insertAsSibling: "Neben {name} einfügen",
				find: "Inhalt suchen",
				findPlaceholder: "Inhalt suchen…",
			},
		},
	};

	/** Every accessible name and text on screen, to find English left. */
	function englishLeft(): string[] {
		const said = [
			...Array.from(document.querySelectorAll("[aria-label]")).map(
				(each) => each.getAttribute("aria-label") ?? "",
			),
			...Array.from(document.querySelectorAll("[placeholder]")).map(
				(each) => each.getAttribute("placeholder") ?? "",
			),
			document.body.textContent ?? "",
		];
		return said.filter((each) =>
			/Expand|Collapse|Revealed|Insert as|Find a Reference/.test(each),
		);
	}

	it("says them in German in the editor", async () => {
		const user = userEvent.setup();
		renderTree(law(), { labels: german });
		await screen.findByText("Cats of the world");
		expect(
			screen.getByRole("button", { name: "Cats of the world zuklappen" }),
		).toBeTruthy();
		expect(
			screen.getByRole("button", { name: "Alle aufklappen" }),
		).toBeTruthy();
		await user.click(screen.getByRole("button", { name: "Alle zuklappen" }));
		expect(
			screen.getByRole("button", { name: "Cats of the world aufklappen" }),
		).toBeTruthy();
		await user.click(screen.getByRole("button", { name: "Alle aufklappen" }));
		const strips = screen.queryAllByTestId("reference-insert-strip");
		fireEvent.focus(strips[0]);
		await waitFor(() =>
			expect(strips[0].getAttribute("aria-label")).toBe(
				"Neben Cats of the world einfügen",
			),
		);
		fireEvent.blur(strips[0]);
		fireEvent.mouseMove(strips[1], { clientX: 24 });
		await waitFor(() =>
			expect(strips[1].getAttribute("aria-label")).toBe(
				"Als Kind von Cats of the world einfügen",
			),
		);
		fireEvent.mouseLeave(strips[1]);
		fireEvent.click(screen.getByRole("button", { name: "Inhalt suchen" }));
		const input = await screen.findByRole("searchbox", {
			name: "Inhalt suchen",
		});
		expect(input.getAttribute("placeholder")).toBe("Inhalt suchen…");
		fireEvent.change(input, { target: { value: "Dogs" } });
		await waitFor(() =>
			expect(screen.getByTestId("reference-reveal-notice").textContent).toBe(
				"Dogs of the world gefunden",
			),
		);
		expect(englishLeft()).toEqual([]);
	});

	it("says the add drawer's sentence in German on an empty tree", async () => {
		const user = userEvent.setup();
		renderTree([], { labels: german });
		await user.click(
			await screen.findByRole("button", { name: "Add content" }),
		);
		await screen.findByTestId("reference-picker");
		expect(screen.getByText("Als oberster Inhalt einfügen")).toBeTruthy();
		expect(englishLeft()).toEqual([]);
	});

	it("says the add drawer's sentence in German after the last law", async () => {
		const user = userEvent.setup();
		renderTree(law(), { labels: german });
		await screen.findByText("Cats of the world");
		await user.click(screen.getByRole("button", { name: "Add content" }));
		await screen.findByTestId("reference-picker");
		expect(screen.getByText("Neben Ada Lovelace einfügen")).toBeTruthy();
		expect(englishLeft()).toEqual([]);
	});

	it("says them in German in read mode", async () => {
		renderTree(law(), { labels: german, mode: "read" });
		await screen.findByText("Cats of the world");
		expect(
			screen.getByRole("button", { name: "Cats of the world zuklappen" }),
		).toBeTruthy();
		expect(screen.getByRole("button", { name: "Alle zuklappen" })).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Inhalt suchen" }));
		const input = await screen.findByRole("searchbox", {
			name: "Inhalt suchen",
		});
		fireEvent.change(input, { target: { value: "Dogs" } });
		await waitFor(() =>
			expect(screen.getByTestId("reference-reveal-notice").textContent).toBe(
				"Dogs of the world gefunden",
			),
		);
		expect(englishLeft()).toEqual([]);
	});

	it("keeps today's English with no labels given", async () => {
		renderTree(law());
		await screen.findByText("Cats of the world");
		expect(
			screen.getByRole("button", { name: "Collapse Cats of the world" }),
		).toBeTruthy();
		expect(screen.getByRole("button", { name: "Expand all" })).toBeTruthy();
		const strips = screen.queryAllByTestId("reference-insert-strip");
		fireEvent.focus(strips[0]);
		await waitFor(() =>
			expect(strips[0].getAttribute("aria-label")).toBe(
				"Insert as a sibling of Cats of the world",
			),
		);
		expect(
			screen.getByRole("button", { name: "Find a Reference" }),
		).toBeTruthy();
	});
});

describe("ManipulationTree's insertion strip at max_items", {
	timeout: 20_000,
}, () => {
	// law() holds four nodes, so a cap of four puts the tree at it.
	const atCap = { field: treeField({ max_items: 4 }) };

	it("says the cap notice in the Consumer's words", async () => {
		renderTree(law(), {
			...atCap,
			labels: {
				fieldTypes: {
					manipulation_tree: {
						insertAtCap: "Höchstzahl an Inhalten erreicht",
					},
				},
			},
		});
		await screen.findByText("Cats of the world");
		const strips = screen.queryAllByTestId("reference-insert-strip");
		expect(strips.length).toBeGreaterThan(0);
		for (const strip of strips) {
			expect(strip.getAttribute("aria-label")).toBe(
				"Höchstzahl an Inhalten erreicht",
			);
			expect((strip as HTMLButtonElement).disabled).toBe(true);
		}
		expect(
			document.querySelector(
				'[aria-label="Maximum number of References reached"]',
			),
		).toBeNull();
	});

	it("keeps today's English with no labels given", async () => {
		renderTree(law(), atCap);
		await screen.findByText("Cats of the world");
		const strips = screen.queryAllByTestId("reference-insert-strip");
		expect(strips.length).toBeGreaterThan(0);
		for (const strip of strips) {
			expect(strip.getAttribute("aria-label")).toBe(
				"Maximum number of References reached",
			);
		}
	});
});

describe("ManipulationTree's Find counter strings", { timeout: 20_000 }, () => {
	const german: SpecFormLabels = {
		fieldTypes: {
			manipulation_tree: {
				find: "Inhalt suchen",
				findPrevious: "Vorheriger Treffer",
				findNext: "Nächster Treffer",
				findNoMatches: "Keine Treffer",
				findResolving: "Namen werden aufgelöst…",
				findCount: "{position} von {total}",
				findResolvingNames: "Namen werden aufgelöst",
				findNamesUnresolved: "einige Namen fehlen",
			},
		},
	};

	async function search(query: string) {
		if (!screen.queryByRole("searchbox")) {
			fireEvent.click(screen.getByRole("button", { name: "Inhalt suchen" }));
		}
		const input = await screen.findByRole("searchbox", {
			name: "Inhalt suchen",
		});
		fireEvent.change(input, { target: { value: query } });
	}

	async function expectCount(text: string) {
		await waitFor(() =>
			expect(screen.getByTestId("reference-find-count").textContent).toBe(text),
		);
	}

	for (const mode of ["edit", "read"] as const) {
		describe(`in ${mode} mode`, () => {
			it("counts, steps and finds nothing in the Consumer's words", async () => {
				renderTree(law(), { labels: german, mode });
				await screen.findByText("Cats of the world");
				await search("Dogs");
				await expectCount("1 von 1");
				expect(
					screen.getByRole("button", { name: "Vorheriger Treffer" }),
				).toBeTruthy();
				expect(
					screen.getByRole("button", { name: "Nächster Treffer" }),
				).toBeTruthy();
				await search("Pyrenees");
				await expectCount("Keine Treffer");
				expect(screen.queryByRole("button", { name: /match/ })).toBeNull();
			});

			it("says names are still arriving in the Consumer's words", async () => {
				renderTree(law(), {
					labels: german,
					mode,
					adapter: createFakeReferenceAdapter({ holdFetch: true }),
				});
				await waitFor(() => expect(rows().length).toBeGreaterThan(0));
				await search("article-2");
				await expectCount("1 von 1 · Namen werden aufgelöst");
				await search("Pyrenees");
				await expectCount("Namen werden aufgelöst…");
			});

			it("says some names never came in the Consumer's words", async () => {
				renderTree(law(), {
					labels: german,
					mode,
					adapter: createFakeReferenceAdapter({
						failFetch: new Error("gateway down"),
					}),
				});
				await waitFor(() => expect(rows().length).toBeGreaterThan(0));
				await search("article-2");
				await expectCount("1 von 1 · einige Namen fehlen");
				await search("Pyrenees");
				await expectCount("Keine Treffer · einige Namen fehlen");
			});
		});
	}

	it("keeps today's English with no labels given", async () => {
		renderTree(law());
		await screen.findByText("Cats of the world");
		fireEvent.click(screen.getByRole("button", { name: "Find a Reference" }));
		const input = await screen.findByRole("searchbox", {
			name: "Find a Reference",
		});
		fireEvent.change(input, { target: { value: "Dogs" } });
		await expectCount("1 of 1");
		expect(screen.getByRole("button", { name: "Previous match" })).toBeTruthy();
		expect(screen.getByRole("button", { name: "Next match" })).toBeTruthy();
		fireEvent.change(input, { target: { value: "Pyrenees" } });
		await expectCount("No matches");
	});
});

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

describe("ManipulationTreeField's windowed scroll box", () => {
	function windowedTree(): ManipulationNode[] {
		return fakeCatalogue(REFERENCE_TREE_WINDOW_THRESHOLD + 1).map(
			(content, index) =>
				node(content.id, { _id: `n${String(index)}`, pin: `${content.id}-r1` }),
		);
	}
	const unnamed = (): Field => {
		const field = treeField();
		return { ...field, config: { ...field.config, name: "" } };
	};

	it("is named after the Field", async () => {
		renderTree(windowedTree());
		expect(
			await screen.findByRole("region", { name: "Composition" }),
		).toBeTruthy();
	});

	it("falls back to SpecForm's labels when the Field has no name", async () => {
		renderTree(windowedTree(), {
			field: unnamed(),
			labels: { fieldTypes: { manipulation_tree: { tree: "Inhalte" } } },
		});
		expect(await screen.findByRole("region", { name: "Inhalte" })).toBeTruthy();
	});

	it("falls back to the label in read mode too", async () => {
		renderTree(windowedTree(), {
			field: unnamed(),
			mode: "read",
			labels: { fieldTypes: { manipulation_tree: { tree: "Inhalte" } } },
		});
		expect(await screen.findByRole("region", { name: "Inhalte" })).toBeTruthy();
	});
});

describe("ManipulationTreeField leaving out", { timeout: 20_000 }, () => {
	/** A law with a section holding a paragraph, an annotated paragraph, and
	 * a second law. */
	function sections(
		dogs: Partial<ManipulationNode> = {},
		grace: Partial<ManipulationNode> = {},
	): ManipulationNode[] {
		return [
			node("article-1", {
				pin: "article-1-r2",
				children: [
					node("article-2", {
						origin: "toc",
						pin: "article-2-r1",
						children: [node("article-3", { origin: "toc", pin: "r" })],
						...dogs,
					}),
					node("author-2", { origin: "toc", pin: "r", ...grace }),
				],
			}),
			node("author-1", { pin: "author-1-r2" }),
		];
	}

	async function choose(
		user: ReturnType<typeof userEvent.setup>,
		name: string,
		action: string,
	) {
		const menu = await openRowMenu(user, name);
		await user.click(
			await within(menu).findByRole("menuitem", { name: action }),
		);
	}

	/** Ticks a selection box by fireEvent, not user-event: user-event's
	 * focus on Zag's hidden input constructs a PointerEvent, which jsdom has
	 * none of — an unhandled error that fails the run. */
	function select(name: string) {
		const box = screen.getByRole("checkbox", { name });
		fireEvent.click(box);
	}

	function dimmed(name: string): boolean {
		return (
			within(rowOf(name))
				.getByTestId("manipulation-row-content")
				.getAttribute("data-dimmed") === "true"
		);
	}

	it.each([
		["Leave out", "itemWithChildren"],
		["Leave out this node only", "itemOnly"],
		["Leave out its children", "childrenOnly"],
	])("%s sets exclude and %s", async (action, mode) => {
		const user = userEvent.setup();
		renderTree(sections());
		await screen.findByText("Dogs of the world");
		await choose(user, "Dogs of the world", action);
		await waitFor(() =>
			expect(stored()[0].children?.[0]).toMatchObject({
				_id: "n-article-2",
				intent: "exclude",
				mode,
			}),
		);
		// The branch stays as it was: leaving out is a mark, not a removal.
		expect(stored()[0].children?.[0].children?.[0]).toMatchObject({
			intent: "include",
		});
	});

	it("offers only leaving out with its branch on a leaf, and nothing on a law", async () => {
		const user = userEvent.setup();
		renderTree(sections());
		await screen.findByText("Grace Hopper");
		const leaf = await menuOf(user, "Grace Hopper");
		expect(leaf).toContain("Leave out");
		expect(leaf).not.toContain("Leave out this node only");
		const root = await menuOf(user, "Cats of the world");
		expect(root).toContain("Delete");
		expect(root.filter((label) => label?.startsWith("Leave out"))).toEqual([]);
	});

	it("greys a left-out node and its branch, with its mode", async () => {
		renderTree(sections({ intent: "exclude", mode: "itemWithChildren" }));
		await screen.findByText("Catalogues explained");
		expect(
			within(rowOf("Dogs of the world")).getByText("Left out"),
		).toBeTruthy();
		expect(dimmed("Dogs of the world")).toBe(true);
		expect(dimmed("Catalogues explained")).toBe(true);
		expect(dimmed("Grace Hopper")).toBe(false);
	});

	it("marks an itemOnly node's children as moved up", async () => {
		renderTree(sections({ intent: "exclude", mode: "itemOnly" }));
		await screen.findByText("Catalogues explained");
		expect(
			within(rowOf("Dogs of the world")).getByText("Left out · this node only"),
		).toBeTruthy();
		expect(dimmed("Dogs of the world")).toBe(true);
		expect(dimmed("Catalogues explained")).toBe(false);
		expect(
			within(rowOf("Catalogues explained")).getByText("Moved up"),
		).toBeTruthy();
	});

	it("keeps a childrenOnly node normal and greys its children", async () => {
		renderTree(sections({ intent: "exclude", mode: "childrenOnly" }));
		await screen.findByText("Catalogues explained");
		expect(
			within(rowOf("Dogs of the world")).getByText("Left out · its children"),
		).toBeTruthy();
		expect(dimmed("Dogs of the world")).toBe(false);
		expect(dimmed("Catalogues explained")).toBe(true);
	});

	it("brings a left-out node back as an include without mode", async () => {
		const user = userEvent.setup();
		renderTree(sections({ intent: "exclude", mode: "itemOnly" }));
		await screen.findByText("Dogs of the world");
		await choose(user, "Dogs of the world", "Bring back");
		await waitFor(() =>
			expect(stored()[0].children?.[0].intent).toBe("include"),
		);
		expect(stored()[0].children?.[0]).not.toHaveProperty("mode");
		expect(dimmed("Dogs of the world")).toBe(false);
	});

	it("offers no bring-back on an uncovered left-out node inside a replacement's run (#518)", async () => {
		const user = userEvent.setup();
		// Grace Hopper replaces itself and Catalogues explained; Dogs of the
		// world lies between them, left out but not covered: bringing it back
		// would show a node inside the run, which its `covers` refuses.
		renderTree([
			node("article-1", {
				pin: "article-1-r2",
				children: [
					node("author-2", {
						origin: "toc",
						pin: "r",
						intent: "replace",
						with: { id: "author-1", pin: "r" },
						covers: ["n-article-3"],
					}),
					node("article-2", {
						origin: "manual",
						pin: "r",
						intent: "exclude",
						mode: "itemWithChildren",
					}),
					node("article-3", {
						origin: "toc",
						pin: "r",
						intent: "exclude",
						mode: "itemWithChildren",
					}),
				],
			}),
		]);
		await screen.findByText("Catalogues explained");
		const menu = await menuOf(user, "Dogs of the world");
		expect(menu).toContain("Delete");
		expect(menu).not.toContain("Bring back");
		expect(menu.filter((label) => label?.startsWith("Leave out"))).toEqual([]);
	});

	it("leaves out every selected node in one action, and offers no root to select", async () => {
		const user = userEvent.setup();
		renderTree(sections());
		await screen.findByText("Grace Hopper");
		expect(
			screen.queryByRole("checkbox", { name: "Select Cats of the world" }),
		).toBeNull();
		select("Select Dogs of the world");
		await screen.findByRole("button", { name: "Leave out 1 selected" });
		select("Select Grace Hopper");
		await user.click(
			await screen.findByRole("button", { name: "Leave out 2 selected" }),
		);
		await waitFor(() =>
			expect(stored()[0].children?.map((each) => each.intent)).toEqual([
				"exclude",
				"exclude",
			]),
		);
		for (const child of stored()[0].children ?? []) {
			expect(child.mode).toBe("itemWithChildren");
		}
		expect(stored()[0].children?.[0].children?.[0].intent).toBe("include");
		// The selection is spent.
		expect(screen.queryByRole("button", { name: /selected/ })).toBeNull();
	});

	it("refuses leaving out a selection that together breaks another run (#543)", async () => {
		const user = userEvent.setup();
		// Grace Hopper's run fails: Dogs of the world and Catalogues explained
		// show inside it. Ada Lovelace's run holds and covers article-9.
		// Leaving out either alone keeps Grace Hopper's run failing, so each
		// is offered; both together would make it hold and take article-9
		// from Ada Lovelace's run.
		const value = [
			node("article-1", {
				pin: "article-1-r2",
				children: [
					node("author-2", {
						origin: "toc",
						intent: "replace",
						with: { id: "x", pin: "r" },
						covers: ["n-article-9"],
					}),
					node("article-2", { origin: "toc" }),
					node("article-3", { origin: "toc" }),
					node("author-1", {
						origin: "toc",
						intent: "replace",
						with: { id: "x", pin: "r" },
						covers: ["n-article-9"],
					}),
					node("article-9", {
						origin: "toc",
						intent: "exclude",
						mode: "itemWithChildren",
					}),
				],
			}),
		];
		renderTree(value);
		await screen.findByText("Catalogues explained");
		const before = stored();
		select("Select Dogs of the world");
		const alone = await screen.findByRole("button", {
			name: "Leave out 1 selected",
		});
		expect((alone as HTMLButtonElement).disabled).toBe(false);
		select("Select Catalogues explained");
		const both = await screen.findByRole("button", {
			name: "Leave out 2 selected",
		});
		expect((both as HTMLButtonElement).disabled).toBe(true);
		await user.click(both);
		expect(stored()).toEqual(before);
	});

	it("asks before leaving out a node with values; cancelling changes nothing", async () => {
		const user = userEvent.setup();
		renderTree(
			sections({}, { intent: "annotate", values: { redtitel: "Vorwort" } }),
		);
		await screen.findByText("Grace Hopper");
		const before = stored();
		await choose(user, "Grace Hopper", "Leave out");
		const dialog = await screen.findByRole("dialog");
		expect(within(dialog).getByText(/values/)).toBeTruthy();
		await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		expect(stored()).toEqual(before);

		await choose(user, "Grace Hopper", "Leave out");
		const again = await screen.findByRole("dialog");
		await user.click(within(again).getByRole("button", { name: "Leave out" }));
		await waitFor(() =>
			expect(stored()[0].children?.[1]).toEqual({
				_id: "n-author-2",
				id: "author-2",
				origin: "toc",
				pin: "r",
				intent: "exclude",
				mode: "itemWithChildren",
			}),
		);
	});

	it("shows the tree as printed: left-out nodes hidden, itemOnly children in their place", async () => {
		const user = userEvent.setup();
		renderTree(
			sections(
				{ intent: "exclude", mode: "itemOnly" },
				{ intent: "exclude", mode: "itemWithChildren" },
			),
		);
		await screen.findByText("Catalogues explained");
		expect(rows()).toHaveLength(5);
		await user.click(screen.getByRole("checkbox", { name: "As printed" }));
		await waitFor(() => expect(rows()).toHaveLength(3));
		expect(screen.queryByText("Dogs of the world")).toBeNull();
		expect(screen.queryByText("Grace Hopper")).toBeNull();
		expect(rowOf("Catalogues explained").getAttribute("data-depth")).toBe("1");
		// A view only: the value is untouched.
		expect(stored()[0].children).toHaveLength(2);
		await user.click(screen.getByRole("checkbox", { name: "As printed" }));
		await waitFor(() => expect(rows()).toHaveLength(5));
	});

	it("offers no Add while as printed is on, and Add again once it is off", async () => {
		const user = userEvent.setup();
		renderTree(sections({ intent: "exclude", mode: "itemOnly" }));
		await screen.findByText("Catalogues explained");
		expect(screen.getByRole("button", { name: "Add content" })).toBeTruthy();
		// By `select`, not user-event: once focus leaves the switch for Add,
		// Zag's blur handler constructs a PointerEvent, which jsdom has none of.
		select("As printed");
		await waitFor(() =>
			expect(screen.queryByRole("button", { name: "Add content" })).toBeNull(),
		);
		expect(screen.queryByTestId("reference-picker")).toBeNull();
		select("As printed");
		await user.click(
			await screen.findByRole("button", { name: "Add content" }),
		);
		expect(await screen.findByTestId("reference-picker")).toBeTruthy();
	});

	it("offers the as-printed switch in read mode too", async () => {
		const user = userEvent.setup();
		renderTree(sections({ intent: "exclude", mode: "itemOnly" }), {
			mode: "read",
		});
		await screen.findByText("Catalogues explained");
		expect(
			within(rowOf("Catalogues explained")).getByText("Moved up"),
		).toBeTruthy();
		await user.click(screen.getByRole("checkbox", { name: "As printed" }));
		await waitFor(() => expect(rows()).toHaveLength(4));
		expect(screen.queryByText("Dogs of the world")).toBeNull();
	});
});

describe("ManipulationTreeField replacing", { timeout: 30_000 }, () => {
	/** A law: a section (Dogs) holding a paragraph (Catalogues), then a
	 * paragraph (Grace). */
	function law(edit: Record<string, Partial<ManipulationNode>> = {}) {
		return [
			node("article-1", {
				pin: "article-1-r2",
				children: [
					node("article-2", {
						origin: "toc",
						pin: "article-2-r1",
						children: [
							node("article-3", { origin: "toc", pin: "r", ...edit.c }),
						],
						...edit.b,
					}),
					node("author-2", { origin: "toc", pin: "r", ...edit.d }),
				],
			}),
		];
	}

	const field = treeField({ replacement_blueprints: ["author"] });

	async function choose(
		user: ReturnType<typeof userEvent.setup>,
		name: string,
		action: string,
	) {
		const menu = await openRowMenu(user, name);
		await user.click(
			await within(menu).findByRole("menuitem", { name: action }),
		);
	}

	async function chooseContent(
		user: ReturnType<typeof userEvent.setup>,
		name: string,
	) {
		const drawer = await screen.findByTestId("manipulation-replace-drawer");
		await user.click(
			within(drawer).getByRole("button", {
				name: /Choose content|Change content/,
			}),
		);
		const picker = await screen.findByTestId("reference-picker");
		await user.click(await within(picker).findByText(name));
		const step = await screen.findByTestId("reference-picker-pin-step");
		await user.click(
			await within(step).findByRole("button", { name: /Spring release/ }),
		);
		return await screen.findByTestId("manipulation-replace-drawer");
	}

	/** The drawer's Save, in its footer: outside the body the test id marks. */
	function saveButton(drawer: HTMLElement) {
		const dialog = drawer.closest<HTMLElement>("[role=dialog]") ?? drawer;
		return within(dialog).getByRole("button", { name: "Save" });
	}

	it("offers only the replacement Blueprints, Save disabled until a Content is chosen", async () => {
		const user = userEvent.setup();
		const adapter = createFakeReferenceAdapter();
		renderTree(law(), { adapter, field });
		await screen.findByText("Grace Hopper");
		await choose(user, "Grace Hopper", "Replace");
		const drawer = await screen.findByTestId("manipulation-replace-drawer");
		expect(saveButton(drawer)).toBeDisabled();
		// A leaf offers no mode.
		expect(
			within(drawer).queryByRole("button", { name: "This node only" }),
		).toBeNull();
		const again = await chooseContent(user, "Ada Lovelace");
		const query = adapter.searches[adapter.searches.length - 1];
		expect(query.blueprintIds).toEqual(["author"]);
		expect(query.generatedOnly).toBeUndefined();
		expect(within(again).getByText("Ada Lovelace")).toBeTruthy();
		expect(saveButton(again)).not.toBeDisabled();
		await user.click(saveButton(again));
		await waitFor(() =>
			expect(stored()[0].children?.[1]).toEqual({
				_id: "n-author-2",
				id: "author-2",
				origin: "toc",
				pin: "r",
				intent: "replace",
				mode: "itemWithChildren",
				with: { id: "author-1", pin: "author-1-r2" },
			}),
		);
		expect(within(rowOf("Grace Hopper")).getByText("Replaced")).toBeTruthy();
	});

	it("offers the three modes on a node with children, and saves the one chosen", async () => {
		const user = userEvent.setup();
		renderTree(law(), { field });
		await screen.findByText("Dogs of the world");
		await choose(user, "Dogs of the world", "Replace");
		const drawer = await chooseContent(user, "Grace Hopper");
		for (const mode of [
			"This node and its children",
			"This node only",
			"Its children only",
		]) {
			expect(within(drawer).getByRole("button", { name: mode })).toBeTruthy();
		}
		await user.click(
			within(drawer).getByRole("button", { name: "Its children only" }),
		);
		await user.click(saveButton(drawer));
		await waitFor(() =>
			expect(stored()[0].children?.[0]).toMatchObject({
				intent: "replace",
				mode: "childrenOnly",
				with: { id: "author-2", pin: "author-2-r2" },
			}),
		);
	});

	it("replaces a contiguous selection as one replace with covers", async () => {
		const user = userEvent.setup();
		const adapter = createFakeReferenceAdapter();
		renderTree(law(), { adapter, field });
		await screen.findByText("Grace Hopper");
		fireEvent.click(
			screen.getByRole("checkbox", { name: "Select Catalogues explained" }),
		);
		fireEvent.click(
			screen.getByRole("checkbox", { name: "Select Grace Hopper" }),
		);
		await user.click(
			await screen.findByRole("button", { name: "Replace 2 selected" }),
		);
		const drawer = await chooseContent(user, "Ada Lovelace");
		expect(adapter.searches[adapter.searches.length - 1].generatedOnly).toBe(
			true,
		);
		expect(
			within(drawer).queryByRole("button", { name: "This node only" }),
		).toBeNull();
		await user.click(saveButton(drawer));
		await waitFor(() =>
			expect(stored()[0].children?.[0].children?.[0]).toMatchObject({
				_id: "n-article-3",
				intent: "replace",
				mode: "itemWithChildren",
				with: { id: "author-1", pin: "author-1-r2" },
				covers: ["n-author-2"],
			}),
		);
		expect(stored()[0].children?.[1]).toMatchObject({
			intent: "exclude",
			mode: "itemWithChildren",
		});
		expect(validateValue([field], { [ACCESSOR]: stored() }, plugins)).toEqual(
			[],
		);
	});

	it("offers no run replace for a selection that is not contiguous", async () => {
		renderTree(law(), { field });
		await screen.findByText("Grace Hopper");
		fireEvent.click(
			screen.getByRole("checkbox", { name: "Select Dogs of the world" }),
		);
		fireEvent.click(
			screen.getByRole("checkbox", { name: "Select Catalogues explained" }),
		);
		await screen.findByRole("button", { name: "Leave out 2 selected" });
		expect(screen.queryByRole("button", { name: /Replace 2/ })).toBeNull();
	});

	it("edits a replacement: swaps its Content and extends and shrinks what it covers", async () => {
		const user = userEvent.setup();
		renderTree(
			law({
				c: {
					intent: "replace",
					mode: "itemWithChildren",
					with: { id: "author-1" },
				},
			}),
			{ field },
		);
		await screen.findByText("Grace Hopper");
		await choose(user, "Catalogues explained", "Edit replacement");
		let drawer = await screen.findByTestId("manipulation-replace-drawer");
		await within(drawer).findByText("Ada Lovelace");
		// Below Catalogues, past Dogs' end, comes Grace.
		await user.click(
			within(drawer).getByRole("button", { name: "Extend below" }),
		);
		expect(
			within(drawer).getByRole("button", { name: "Extend above" }),
		).toBeDisabled();
		drawer = await chooseContent(user, "Grace Hopper");
		await user.click(saveButton(drawer));
		await waitFor(() =>
			expect(stored()[0].children?.[0].children?.[0]).toMatchObject({
				intent: "replace",
				with: { id: "author-2", pin: "author-2-r2" },
				covers: ["n-author-2"],
			}),
		);
		expect(stored()[0].children?.[1].intent).toBe("exclude");

		// Edited again from the covered node: shrink it back.
		await choose(user, "Grace Hopper", "Edit replacement");
		drawer = await screen.findByTestId("manipulation-replace-drawer");
		await user.click(
			within(drawer).getByRole("button", { name: "Shrink from below" }),
		);
		await user.click(saveButton(drawer));
		await waitFor(() =>
			expect(stored()[0].children?.[1].intent).toBe("include"),
		);
		expect(stored()[0].children?.[0].children?.[0]).not.toHaveProperty(
			"covers",
		);
	});

	it("extends a replacement by the whole branch above, not only its last node", async () => {
		const user = userEvent.setup();
		renderTree(
			law({
				d: {
					intent: "replace",
					mode: "itemWithChildren",
					with: { id: "author-1" },
				},
			}),
			{ field },
		);
		await screen.findByText("Grace Hopper");
		await choose(user, "Grace Hopper", "Edit replacement");
		const drawer = await screen.findByTestId("manipulation-replace-drawer");
		await within(drawer).findByText("Ada Lovelace");
		await user.click(
			within(drawer).getByRole("button", {
				name: "Extend by the branch above",
			}),
		);
		const run = within(drawer).getByTestId("manipulation-replace-run");
		expect(within(run).getByText("Dogs of the world")).toBeTruthy();
		expect(within(run).queryByText("Catalogues explained")).toBeNull();
		// Dogs has no branch above it to take, only its parent.
		expect(
			within(drawer).queryByRole("button", {
				name: "Extend by the branch above",
			}),
		).toBeNull();
		await user.click(saveButton(drawer));
		await waitFor(() =>
			expect(stored()[0].children?.[0]).toMatchObject({
				_id: "n-article-2",
				intent: "replace",
				mode: "itemWithChildren",
				with: { id: "author-1" },
				covers: ["n-author-2"],
			}),
		);
		expect(stored()[0].children?.[1]).toMatchObject({ intent: "exclude" });
		expect(validateValue([field], { [ACCESSOR]: stored() }, plugins)).toEqual(
			[],
		);
	});

	it("extends a replacement past a node left out already", async () => {
		const user = userEvent.setup();
		renderTree(
			law({
				c: { intent: "exclude", mode: "itemWithChildren" },
				d: {
					intent: "replace",
					mode: "itemWithChildren",
					with: { id: "author-1" },
				},
			}),
			{ field },
		);
		await screen.findByText("Grace Hopper");
		await choose(user, "Grace Hopper", "Edit replacement");
		const drawer = await screen.findByTestId("manipulation-replace-drawer");
		await within(drawer).findByText("Ada Lovelace");
		// Above Grace, past the left-out Catalogues, comes Dogs.
		await user.click(
			within(drawer).getByRole("button", { name: "Extend above" }),
		);
		await user.click(saveButton(drawer));
		await waitFor(() =>
			expect(stored()[0].children?.[0]).toMatchObject({
				_id: "n-article-2",
				intent: "replace",
				covers: ["n-author-2"],
			}),
		);
		// The left-out node stays as it was, not taken into the run.
		expect(stored()[0].children?.[0].children?.[0]).toMatchObject({
			intent: "exclude",
		});
		expect(stored()[0].children?.[0].children?.[0]).not.toHaveProperty(
			"covers",
		);
		expect(validateValue([field], { [ACCESSOR]: stored() }, plugins)).toEqual(
			[],
		);
	});

	it("undoes a replacement after a confirmation", async () => {
		const user = userEvent.setup();
		renderTree(
			law({
				c: {
					intent: "replace",
					mode: "itemWithChildren",
					with: { id: "author-1" },
					covers: ["n-author-2"],
				},
				d: { intent: "exclude", mode: "itemWithChildren" },
			}),
			{ field },
		);
		await screen.findByText("Grace Hopper");
		const before = stored();
		await choose(user, "Catalogues explained", "Undo replacement");
		const dialog = await screen.findByRole("dialog");
		await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		expect(stored()).toEqual(before);

		await choose(user, "Grace Hopper", "Undo replacement");
		const again = await screen.findByRole("dialog");
		await user.click(
			within(again).getByRole("button", { name: "Undo replacement" }),
		);
		await waitFor(() =>
			expect(stored()[0].children?.[0].children?.[0]).toEqual({
				_id: "n-article-3",
				id: "article-3",
				origin: "toc",
				pin: "r",
				intent: "include",
			}),
		);
		expect(stored()[0].children?.[1].intent).toBe("include");
		expect(stored()[0].children?.[1]).not.toHaveProperty("mode");
	});

	it("shows the Adapter's preview of the replacement, and no preview step without it", async () => {
		const user = userEvent.setup();
		const asked: unknown[] = [];
		const adapter: ReferenceAdapter = {
			...createFakeReferenceAdapter(),
			previewReplacement: async (request) => {
				asked.push(request);
				return `NA: ${request.covers.map((each) => each.id).join(", ")}`;
			},
		};
		const { unmount } = renderTree(law(), { adapter, field });
		await screen.findByText("Grace Hopper");
		await choose(user, "Grace Hopper", "Replace");
		const drawer = await chooseContent(user, "Ada Lovelace");
		await within(drawer).findByText("NA: author-2");
		expect(asked[asked.length - 1]).toEqual({
			with: { id: "author-1", pin: "author-1-r2" },
			covers: [{ id: "author-2", pin: "r" }],
		});
		unmount();

		renderTree(law(), { field });
		await screen.findByText("Grace Hopper");
		await choose(user, "Grace Hopper", "Replace");
		const plain = await chooseContent(user, "Ada Lovelace");
		expect(within(plain).queryByText("Preview")).toBeNull();
	});

	it("shows the replacing Content's name beside the mark in read mode", async () => {
		const value = law();
		value[1] = node("author-1", {
			pin: "author-1-r2",
			intent: "replace",
			with: { id: "author-2" },
		});
		renderTree(value, { mode: "read" });
		await screen.findByText("Ada Lovelace");
		const row = rowOf("Ada Lovelace");
		expect(within(row).getByText("Replaced")).toBeTruthy();
		const replacement = await within(row).findByTestId(
			"manipulation-replacement",
		);
		// Resolved through the reference Adapter, as the row's own name is —
		// the id only until it arrives.
		await waitFor(() =>
			expect(replacement.textContent).toBe("by Grace Hopper"),
		);
	});
});

describe("ManipulationTreeField annotating", { timeout: 30_000 }, () => {
	function textField(name: string, accessor: string): Field {
		return {
			field_type: "text",
			config: {
				name,
				api_accessor: accessor,
				required: false,
				instructions: "",
			},
			settings: {},
			children: null,
			system: false,
		} as Field;
	}

	const annotationSpec = [
		textField("Redaktioneller Titel", "redtitel"),
		textField("Kolumnentitel", "kolumne"),
	];

	async function choose(
		user: ReturnType<typeof userEvent.setup>,
		name: string,
		action: string,
	) {
		const menu = await openRowMenu(user, name);
		await user.click(
			await within(menu).findByRole("menuitem", { name: action }),
		);
	}

	it("edits a top-level node's Reference Spec values into its values", async () => {
		const user = userEvent.setup();
		const field = treeField({ spec: [textField("Verlag", "verlag")] });
		renderTree(law(), { field });
		await screen.findByText("Cats of the world");
		await choose(user, "Cats of the world", "Edit values");
		const drawer = await screen.findByTestId("reference-values-drawer");
		await user.type(within(drawer).getByLabelText(/Verlag/), "Beck");
		await waitFor(() => expect(stored()[0].values).toEqual({ verlag: "Beck" }));
		expect(validateValue([field], { [ACCESSOR]: stored() }, plugins)).toEqual(
			[],
		);
	});

	it("closes the values drawer with the button SpecForm's labels name", async () => {
		const user = userEvent.setup();
		const field = treeField({ spec: [textField("Verlag", "verlag")] });
		renderTree(law(), {
			field,
			labels: {
				fieldTypes: { manipulation_tree: { valuesDone: "Fertig" } },
			},
		});
		await screen.findByText("Cats of the world");
		await choose(user, "Cats of the world", "Edit values");
		await screen.findByTestId("reference-values-drawer");
		expect(screen.queryByRole("button", { name: "Done" })).toBeNull();
		await user.click(screen.getByRole("button", { name: "Fertig" }));
		await waitFor(() =>
			expect(screen.queryByTestId("reference-values-drawer")).toBeNull(),
		);
	});

	it("labels the values action after the linked Reference Spec", async () => {
		const user = userEvent.setup();
		const field = treeField({
			blueprints: [
				{
					blueprint: "article",
					spec_blueprint: "verlegerdaten-r1",
					spec: [textField("Verlag", "verlag")],
				},
			],
		});
		renderTree(law(), {
			field,
			adapters: {
				blueprint: {
					getSchema: async () => [],
					getData: async () => ({ items: [], total: 0 }),
					resolve: async ({ ids }) =>
						ids.map((id) => ({ id, name: "Verlegerdaten" })),
				},
			},
		});
		await screen.findByText("Cats of the world");
		// One try opens and closes a whole menu, which alone can outlast
		// waitFor's default second on a loaded machine (the gate failed here
		// twice in a row), so the retries get room of their own.
		await waitFor(
			async () =>
				expect(await menuOf(user, "Cats of the world")).toContain(
					"Edit Verlegerdaten",
				),
			{ timeout: 15_000 },
		);
		await choose(user, "Cats of the world", "Edit Verlegerdaten");
		const drawer = await screen.findByTestId("reference-values-drawer");
		await user.type(within(drawer).getByLabelText(/Verlag/), "Beck");
		await waitFor(() => expect(stored()[0].values).toEqual({ verlag: "Beck" }));
	});

	it("annotates a node with editorial details, and clearing them includes it again", async () => {
		const user = userEvent.setup();
		renderTree(law(), {
			field: treeField({ annotation_spec: annotationSpec }),
		});
		await screen.findByText("Dogs of the world");
		await choose(user, "Dogs of the world", "Editorial details");
		let drawer = await screen.findByTestId("manipulation-annotation-drawer");
		await user.type(
			within(drawer).getByLabelText(/Redaktioneller Titel/),
			"Vorwort",
		);
		// Nothing is written before Save: the drawer edits a draft.
		expect(stored()[0].children?.[0].intent).toBe("include");
		await user.click(screen.getByRole("button", { name: "Save" }));
		await waitFor(() =>
			expect(stored()[0].children?.[0]).toMatchObject({
				intent: "annotate",
				values: { redtitel: "Vorwort" },
			}),
		);
		await waitFor(() =>
			expect(
				within(rowOf("Dogs of the world")).getByText("Annotated"),
			).toBeTruthy(),
		);
		expect(
			within(rowOf("Dogs of the world")).getByTestId("manipulation-annotation")
				.textContent,
		).toBe("Vorwort");

		await choose(user, "Dogs of the world", "Editorial details");
		drawer = await screen.findByTestId("manipulation-annotation-drawer");
		const input = within(drawer).getByLabelText(/Redaktioneller Titel/);
		expect((input as HTMLInputElement).value).toBe("Vorwort");
		await user.clear(input);
		await user.click(screen.getByRole("button", { name: "Save" }));
		await waitFor(() =>
			expect(stored()[0].children?.[0]).toEqual({
				_id: "n-article-2",
				id: "article-2",
				origin: "toc",
				pin: "article-2-r1",
				intent: "include",
			}),
		);
	});

	it("offers editorial details below the top level only, and none without annotation_spec", async () => {
		const user = userEvent.setup();
		const { unmount } = renderTree(law(), {
			field: treeField({ annotation_spec: annotationSpec }),
		});
		await screen.findByText("Dogs of the world");
		expect(await menuOf(user, "Dogs of the world")).toContain(
			"Editorial details",
		);
		expect(await menuOf(user, "Cats of the world")).not.toContain(
			"Editorial details",
		);
		unmount();

		renderTree(law());
		await screen.findByText("Dogs of the world");
		expect(await menuOf(user, "Dogs of the world")).not.toContain(
			"Editorial details",
		);
		// No Reference Spec declared, so no values to edit either.
		expect(await menuOf(user, "Cats of the world")).not.toContain(
			"Edit values",
		);
	});

	it("annotates nothing on a default it was never given, and clears past a required Field", async () => {
		const user = userEvent.setup();
		const flag = {
			field_type: "boolean",
			config: {
				name: "Ohne Seitenzahl",
				api_accessor: "flag",
				required: false,
				instructions: "",
			},
			settings: {},
			children: null,
			system: false,
		} as Field;
		const required = {
			...textField("Redaktioneller Titel", "redtitel"),
			config: {
				...textField("Redaktioneller Titel", "redtitel").config,
				required: true,
			},
		} as Field;
		const value = law();
		value[0].children = [
			node("article-2", {
				pin: "r",
				intent: "annotate",
				values: { redtitel: "Vorwort" },
			}),
			node("article-3", { pin: "r" }),
		];
		renderTree(value, {
			field: treeField({ annotation_spec: [required, flag] }),
		});
		await screen.findByText("Catalogues explained");
		// Saving an untouched drawer: the boolean's `false` is its default, not
		// an annotation (and the required title is not asked for, as nothing is
		// given).
		await choose(user, "Catalogues explained", "Editorial details");
		await screen.findByTestId("manipulation-annotation-drawer");
		await user.click(screen.getByRole("button", { name: "Save" }));
		await waitFor(() =>
			expect(screen.queryByTestId("manipulation-annotation-drawer")).toBeNull(),
		);
		expect(stored()[0].children?.[1]).toEqual(node("article-3", { pin: "r" }));

		await choose(user, "Dogs of the world", "Editorial details");
		const drawer = await screen.findByTestId("manipulation-annotation-drawer");
		await user.clear(within(drawer).getByLabelText(/Redaktioneller Titel/));
		await user.click(screen.getByRole("button", { name: "Save" }));
		await waitFor(() =>
			expect(stored()[0].children?.[0].intent).toBe("include"),
		);
		expect(stored()[0].children?.[0]).not.toHaveProperty("values");
	});

	it("stores a value the Author set equal to its default, and nothing from an untouched drawer", async () => {
		const user = userEvent.setup();
		// A boolean whose default is `true`, not the plugin's `false`.
		const flag = {
			field_type: "boolean",
			config: {
				name: "Ohne Seitenzahl",
				api_accessor: "flag",
				required: false,
				instructions: "",
				default_value: true,
			},
			settings: {},
			children: null,
			system: false,
		} as Field;
		const spec = [textField("Redaktioneller Titel", "redtitel"), flag];
		renderTree(law(), { field: treeField({ annotation_spec: spec }) });
		await screen.findByText("Dogs of the world");

		// Untouched: the default `true` was never given, so no annotation.
		await choose(user, "Dogs of the world", "Editorial details");
		await screen.findByTestId("manipulation-annotation-drawer");
		await user.click(screen.getByRole("button", { name: "Save" }));
		await waitFor(() =>
			expect(screen.queryByTestId("manipulation-annotation-drawer")).toBeNull(),
		);
		expect(stored()[0].children?.[0].intent).toBe("include");
		expect(stored()[0].children?.[0]).not.toHaveProperty("values");

		// Unticked and ticked again: back at its default, and given all the same.
		// By fireEvent, as `select()` does: user-event's focus on Zag's hidden
		// input later blurs into a PointerEvent jsdom cannot construct.
		await choose(user, "Dogs of the world", "Editorial details");
		const drawer = await screen.findByTestId("manipulation-annotation-drawer");
		const box = within(drawer).getByLabelText(/Ohne Seitenzahl/);
		fireEvent.click(box);
		await waitFor(() => expect((box as HTMLInputElement).checked).toBe(false));
		fireEvent.click(box);
		await waitFor(() => expect((box as HTMLInputElement).checked).toBe(true));
		await user.click(screen.getByRole("button", { name: "Save" }));
		await waitFor(() =>
			expect(stored()[0].children?.[0]).toMatchObject({
				intent: "annotate",
				values: { flag: true },
			}),
		);
		expect(
			validateValue(spec, stored()[0].children?.[0].values, plugins),
		).toEqual([]);

		// Unticked: a boolean's `false` is cleared, not an annotation of its
		// own, so the node is `include` again.
		await choose(user, "Dogs of the world", "Editorial details");
		const again = await screen.findByTestId("manipulation-annotation-drawer");
		fireEvent.click(within(again).getByLabelText(/Ohne Seitenzahl/));
		await user.click(screen.getByRole("button", { name: "Save" }));
		await waitFor(() =>
			expect(stored()[0].children?.[0].intent).toBe("include"),
		);
		expect(stored()[0].children?.[0]).not.toHaveProperty("values");
	});

	it("stores a required Field's default beside the value the Author gave", async () => {
		const user = userEvent.setup();
		const base = textField("Redaktioneller Titel", "redtitel");
		const required = {
			...base,
			config: { ...base.config, required: true, default_value: "Vorwort" },
		} as Field;
		const spec = [required, textField("Kolumnentitel", "kolumne")];
		renderTree(law(), { field: treeField({ annotation_spec: spec }) });
		await screen.findByText("Dogs of the world");

		await choose(user, "Dogs of the world", "Editorial details");
		const drawer = await screen.findByTestId("manipulation-annotation-drawer");
		await user.type(
			within(drawer).getByLabelText(/Kolumnentitel/),
			"Einleitung",
		);
		await user.click(screen.getByRole("button", { name: "Save" }));
		await waitFor(() =>
			expect(stored()[0].children?.[0]).toMatchObject({
				intent: "annotate",
				values: { redtitel: "Vorwort", kolumne: "Einleitung" },
			}),
		);
		expect(
			validateValue(spec, stored()[0].children?.[0].values, plugins),
		).toEqual([]);
	});

	it("shows the annotation beside the name in read mode", async () => {
		const value = law();
		value[0].children = [
			node("article-2", {
				intent: "annotate",
				pin: "r",
				values: { redtitel: "Vorwort", kolumne: "Einleitung" },
			}),
		];
		renderTree(value, {
			mode: "read",
			field: treeField({ annotation_spec: annotationSpec }),
		});
		await screen.findByText("Dogs of the world");
		const row = rowOf("Dogs of the world");
		expect(within(row).getByText("Annotated")).toBeTruthy();
		expect(within(row).getByTestId("manipulation-annotation").textContent).toBe(
			"Vorwort · Einleitung",
		);
	});
});

describe("ManipulationTreeField re-expanding", { timeout: 30_000 }, () => {
	/** A law whose left-out paragraph the new table of contents drops, and
	 * a section holding a paragraph; a second law beside it. */
	function composition(): ManipulationNode[] {
		return [
			node("article-1", {
				pin: "article-1-r1",
				children: [
					node("article-2", {
						origin: "toc",
						pin: "article-2-r1",
						intent: "exclude",
						mode: "itemWithChildren",
					}),
					node("author-2", {
						origin: "toc",
						pin: "author-2-r1",
						children: [
							node("article-3", { origin: "toc", pin: "article-3-r1" }),
						],
					}),
				],
			}),
			node("author-1", { pin: "author-1-r1" }),
		];
	}

	/** The new tables of contents: article-2 gone, Grace Hopper re-pinned,
	 * article-3 moved up beside her, Ada Lovelace new. */
	function tocAdapter(asked: string[]): ReferenceAdapter {
		return {
			...createFakeReferenceAdapter(),
			toc: async (contentId: string): Promise<TocNode> => {
				asked.push(contentId);
				if (contentId !== "article-1") {
					return { id: contentId, pin: `${contentId}-r1` };
				}
				return {
					id: "article-1",
					pin: "article-1-r1",
					children: [
						{ id: "author-2", pin: "author-2-r9" },
						{ id: "article-3", pin: "article-3-r1" },
						{ id: "author-1", pin: "author-1-r1" },
					],
				};
			},
		};
	}

	async function reexpandLaw(user: ReturnType<typeof userEvent.setup>) {
		await screen.findByText("Grace Hopper");
		await chooseRowAction(
			user,
			"Cats of the world",
			"Re-read table of contents",
		);
		const dialog = await screen.findByRole("dialog");
		await within(dialog).findByTestId("manipulation-reexpand-diff");
		return dialog;
	}

	it("shows the diff before anything changes; cancelling leaves the value", async () => {
		const user = userEvent.setup();
		const asked: string[] = [];
		renderTree(composition(), { adapter: tocAdapter(asked) });
		const dialog = await reexpandLaw(user);
		expect(asked).toEqual(["article-1"]);
		const section = (kind: string) =>
			within(dialog).getByTestId(`reexpand-${kind}`).textContent;
		await waitFor(() => expect(section("added")).toContain("Ada Lovelace"));
		expect(section("removed")).toContain("Dogs of the world");
		expect(section("moved")).toContain("Catalogues explained");
		expect(section("repinned")).toContain(
			"Grace Hopper: author-2-r1 → author-2-r9",
		);
		expect(section("lost")).toContain("Dogs of the world: Left out");
		expect(stored()).toEqual(composition());

		await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		expect(stored()).toEqual(composition());
		// Closed, not torn down while open: no scroll lock is left on the page,
		// and the dialog opens again.
		expect(document.body.style.pointerEvents).not.toBe("none");
		await reexpandLaw(user);
	});

	it("counts each section of the diff through SpecForm's labels", async () => {
		const user = userEvent.setup();
		renderTree(composition(), {
			adapter: tocAdapter([]),
			labels: {
				fieldTypes: {
					manipulation_tree: {
						reexpandAdded: "Neu",
						reexpandSection: "{heading} – {count}",
					},
				},
			},
		});
		const dialog = await reexpandLaw(user);
		await waitFor(() =>
			expect(within(dialog).getByText("Neu – 1")).toBeTruthy(),
		);
		expect(within(dialog).queryByText(/\(\d+\)/)).toBeNull();
	});

	it("applies the re-expanded tree on confirming, and the result is valid", async () => {
		const user = userEvent.setup();
		renderTree(composition(), { adapter: tocAdapter([]) });
		const dialog = await reexpandLaw(user);
		await user.click(within(dialog).getByRole("button", { name: "Apply" }));
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		const value = stored();
		expect(
			value[0].children?.map((each) => [each.id, each.pin, each.intent]),
		).toEqual([
			["author-2", "author-2-r9", "include"],
			["article-3", "article-3-r1", "include"],
			["author-1", "author-1-r1", "include"],
		]);
		expect(value[0].children?.[0]._id).toBe("n-author-2");
		expect(value[0].children?.[1]._id).toBe("n-article-3");
		expect(value[0].children?.[2]).toMatchObject({ origin: "toc" });
		expect(value[1]).toEqual(composition()[1]);
		expect(
			validateValue([treeField()], { [ACCESSOR]: value }, plugins),
		).toEqual([]);
	});

	it("re-reads every law from the toolbar", async () => {
		const user = userEvent.setup();
		const asked: string[] = [];
		renderTree(composition(), { adapter: tocAdapter(asked) });
		await screen.findByText("Grace Hopper");
		await user.click(
			screen.getByRole("button", { name: "Re-read all tables of contents" }),
		);
		const dialog = await screen.findByRole("dialog");
		await within(dialog).findByTestId("manipulation-reexpand-diff");
		expect([...asked].sort()).toEqual(["article-1", "author-1"]);
		await user.click(within(dialog).getByRole("button", { name: "Apply" }));
		await waitFor(() => expect(stored()[0].children).toHaveLength(3));
		// Ada Lovelace's own table of contents lists nothing below her.
		expect(stored()[1]).toEqual(composition()[1]);
	});

	it("offers no re-reading without toc", async () => {
		const user = userEvent.setup();
		renderTree(composition());
		await screen.findByText("Grace Hopper");
		expect(
			screen.queryByRole("button", { name: "Re-read all tables of contents" }),
		).toBeNull();
		const menu = await openRowMenu(user, "Cats of the world");
		await within(menu).findByRole("menuitem", { name: "Delete" });
		expect(
			within(menu).queryByRole("menuitem", {
				name: "Re-read table of contents",
			}),
		).toBeNull();
	});

	it("offers re-reading on a law only, not on a node below it", async () => {
		const user = userEvent.setup();
		renderTree(composition(), { adapter: tocAdapter([]) });
		await screen.findByText("Grace Hopper");
		const menu = await openRowMenu(user, "Grace Hopper");
		await within(menu).findByRole("menuitem", { name: "Leave out" });
		expect(
			within(menu).queryByRole("menuitem", {
				name: "Re-read table of contents",
			}),
		).toBeNull();
	});
});

describe("ManipulationTreeField outdated Pins", { timeout: 30_000 }, () => {
	/** A fake `outdatedPins`: Dogs of the world and Ada Lovelace have a
	 * newer Release, every other Pin it is handed is current. */
	function outdatedAdapter(asked: unknown[][]): ReferenceAdapter {
		const newer: Record<string, string> = {
			"article-2-r1": "article-2-r2",
			"author-1-r2": "author-1-r3",
		};
		return {
			...createFakeReferenceAdapter(),
			outdatedPins: async (targets) => {
				asked.push(targets);
				return targets.flatMap((target) =>
					newer[target.pin] ? [{ ...target, proposed: newer[target.pin] }] : [],
				);
			},
		};
	}

	function marked(): string[] {
		return rows()
			.filter((row) => row.querySelector('[data-mark="outdated"]'))
			.map(
				(row) =>
					within(row).getByTestId("reference-row-name").textContent ?? "",
			);
	}

	it("marks the nodes the Adapter names, and shows their count", async () => {
		const asked: unknown[][] = [];
		renderTree(law(), { adapter: outdatedAdapter(asked) });
		await screen.findByText("Dogs of the world");
		await waitFor(() =>
			expect(marked()).toEqual(["Dogs of the world", "Ada Lovelace"]),
		);
		expect(within(rowOf("Dogs of the world")).getByText("Newer release"));
		expect(screen.getByText("2 with a newer release")).toBeTruthy();
		// Every Pin the tree holds, once; a Gap has none to be outdated.
		expect(asked.flat()).toEqual(
			expect.arrayContaining([
				{ id: "article-1", pin: "article-1-r2" },
				{ id: "article-2", pin: "article-2-r1" },
				{ id: "author-1", pin: "author-1-r2" },
			]),
		);
		expect(asked.flat()).toHaveLength(3);
	});

	it("raises every named Pin in the form value, and the marks go", async () => {
		const user = userEvent.setup();
		renderTree(law(), { adapter: outdatedAdapter([]) });
		const raise = await screen.findByRole("button", { name: "Raise all" });
		await user.click(raise);
		await waitFor(() => expect(stored()[1].pin).toBe("author-1-r3"));
		const value = stored();
		expect(value[0].pin).toBe("article-1-r2");
		expect(value[0].children?.[0]).toEqual({
			...law()[0].children?.[0],
			pin: "article-2-r2",
		});
		expect(value[0].children?.[1]).toEqual(law()[0].children?.[1]);
		await waitFor(() => expect(marked()).toEqual([]));
		expect(screen.queryByRole("button", { name: "Raise all" })).toBeNull();
		expect(
			validateValue([treeField()], { [ACCESSOR]: value }, plugins),
		).toEqual([]);
	});

	it("shows neither marks nor the action without outdatedPins", async () => {
		renderTree(law());
		await screen.findByText("Dogs of the world");
		expect(document.querySelector('[data-mark="outdated"]')).toBeNull();
		expect(screen.queryByRole("button", { name: "Raise all" })).toBeNull();
		expect(screen.queryByText(/with a newer release/)).toBeNull();
	});

	it("marks them and counts them in read mode, with no action", async () => {
		renderTree(law(), { adapter: outdatedAdapter([]), mode: "read" });
		await screen.findByText("Dogs of the world");
		await waitFor(() =>
			expect(marked()).toEqual(["Dogs of the world", "Ada Lovelace"]),
		);
		expect(screen.getByText("2 with a newer release")).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Raise all" })).toBeNull();
	});

	it("asks in batches, never a whole large Title in one call", async () => {
		const asked: unknown[][] = [];
		const value = Array.from({ length: 250 }, (_, index) =>
			node(`content-${index}`, { _id: `n-${index}`, pin: `r-${index}` }),
		);
		renderTree(value, { adapter: outdatedAdapter(asked) });
		await waitFor(() => expect(asked.flat()).toHaveLength(250));
		expect(asked.map((batch) => batch.length)).toEqual([100, 100, 50]);
	});
});

describe("ManipulationTreeField counters and filter", {
	timeout: 30_000,
}, () => {
	/** One law holding a node of each kind, the outdated one a second law:
	 * Dogs of the world left out with its paragraph, Grace Hopper replaced
	 * with a covered node after it, Catalogues explained annotated, a Gap. */
	function manipulated(): ManipulationNode[] {
		return [
			node("article-1", {
				pin: "article-1-r2",
				children: [
					node("article-2", {
						origin: "toc",
						pin: "article-2-r1",
						intent: "exclude",
						mode: "itemWithChildren",
						children: [node("article-4", { origin: "toc", pin: "r" })],
					}),
					node("author-2", {
						origin: "toc",
						pin: "r",
						intent: "replace",
						mode: "itemWithChildren",
						with: { id: "author-3", pin: "r" },
						covers: ["n-article-5"],
					}),
					node("article-5", {
						origin: "toc",
						pin: "r",
						intent: "exclude",
						mode: "itemWithChildren",
					}),
					node("article-3", {
						origin: "toc",
						pin: "r",
						intent: "annotate",
						values: { headline: "Editorial" },
					}),
					node("article-6", { origin: "toc" }),
				],
			}),
			node("author-1", { pin: "author-1-r2" }),
		];
	}

	const catalogue = [
		...fakeCatalogue(6).map((content, index) => ({
			...content,
			display_name: [
				"Cats of the world",
				"Dogs of the world",
				"Catalogues explained",
				"Puppies",
				"Kittens",
				"Hamsters",
			][index],
		})),
		{
			id: "author-1",
			display_name: "Ada Lovelace",
			blueprint_id: "author",
			status: "published",
		},
		{
			id: "author-2",
			display_name: "Grace Hopper",
			blueprint_id: "author",
			status: "published",
		},
		{
			id: "author-3",
			display_name: "NA-Vermerk",
			blueprint_id: "author",
			status: "published",
		},
	];

	function adapter(): ReferenceAdapter {
		return {
			...createFakeReferenceAdapter({ contents: catalogue }),
			outdatedPins: async (targets) =>
				targets.flatMap((target) =>
					target.pin === "author-1-r2"
						? [{ ...target, proposed: "author-1-r3" }]
						: [],
				),
		};
	}

	function counterButton(name: RegExp): HTMLElement {
		return within(
			screen.getByRole("group", { name: "Filter the tree" }),
		).getByRole("button", { name });
	}

	function shownNames(): string[] {
		return rows().map(
			(row) => within(row).getByTestId("reference-row-name").textContent ?? "",
		);
	}

	it.each([
		"edit",
		"read",
	] as const)("counts each kind of manipulated node (%s)", async (mode) => {
		renderTree(manipulated(), { adapter: adapter(), mode });
		await screen.findByText("Hamsters");
		expect(counterButton(/left out/).textContent).toBe("2 left out");
		expect(counterButton(/replaced/).textContent).toBe("1 replaced");
		expect(counterButton(/annotated/).textContent).toBe("1 annotated");
		expect(counterButton(/Gap/).textContent).toBe("1 with a Gap");
		await waitFor(() =>
			expect(counterButton(/newer release/).textContent).toBe(
				"1 with a newer release",
			),
		);
	});

	it("offers no outdated counter without outdatedPins", async () => {
		renderTree(manipulated(), {
			adapter: createFakeReferenceAdapter({ contents: catalogue }),
		});
		await screen.findByText("Hamsters");
		expect(counterButton(/left out/)).toBeTruthy();
		expect(screen.queryByText(/with a newer release/)).toBeNull();
	});

	it.each([
		"edit",
		"read",
	] as const)("filters to the counted nodes and their ancestors, and back (%s)", async (mode) => {
		const user = userEvent.setup();
		renderTree(manipulated(), { adapter: adapter(), mode });
		await screen.findByText("Hamsters");
		const all = shownNames();
		expect(all).toHaveLength(8);

		const leftOut = counterButton(/left out/);
		await user.click(leftOut);
		await waitFor(() =>
			expect(shownNames()).toEqual([
				"Cats of the world",
				"Dogs of the world",
				"Kittens",
			]),
		);
		expect(leftOut.getAttribute("aria-pressed")).toBe("true");

		// Another counter swaps the filter.
		await user.click(counterButton(/Gap/));
		await waitFor(() =>
			expect(shownNames()).toEqual(["Cats of the world", "Hamsters"]),
		);
		await waitFor(() =>
			expect(counterButton(/newer release/).textContent).toBe(
				"1 with a newer release",
			),
		);
		await user.click(counterButton(/newer release/));
		await waitFor(() => expect(shownNames()).toEqual(["Ada Lovelace"]));

		// The same counter again: the whole tree.
		await user.click(counterButton(/newer release/));
		await waitFor(() => expect(shownNames()).toEqual(all));
		expect(counterButton(/newer release/).getAttribute("aria-pressed")).toBe(
			"false",
		);
	});

	it("acts on a filtered node and keeps the tree from being moved", async () => {
		const user = userEvent.setup();
		renderTree(manipulated(), { adapter: adapter() });
		await screen.findByText("Hamsters");
		await user.click(counterButton(/left out/));
		await waitFor(() => expect(shownNames()).toHaveLength(3));
		// A filtered tree is no place to drag or insert: rows are missing.
		expect(screen.queryAllByRole("button", { name: /^Reorder/ })).toEqual([]);
		// The modes a node offers follow its whole branch, which the filter
		// hides: Dogs of the world still has its paragraph.
		expect(await menuOf(user, "Dogs of the world")).toEqual(
			expect.arrayContaining([
				"Leave out this node only",
				"Leave out its children",
			]),
		);
		await chooseRowAction(user, "Dogs of the world", "Bring back");
		await waitFor(() =>
			expect(stored()[0].children?.[0]).toMatchObject({ intent: "include" }),
		);
		expect(stored()[0].children?.[0].mode).toBeUndefined();
		await waitFor(() =>
			expect(shownNames()).toEqual(["Cats of the world", "Kittens"]),
		);
		expect(counterButton(/left out/).textContent).toBe("1 left out");
	});

	it("finds a node by name in a folded tree and reveals it", async () => {
		// Past the collapse threshold, so the tree opens folded.
		const many = fakeCatalogue(30);
		const value = [
			node("article-1", {
				pin: "r",
				children: many
					.slice(1)
					.map((content) => node(content.id, { origin: "toc", pin: "r" })),
			}),
		];
		renderTree(value, {
			adapter: createFakeReferenceAdapter({ contents: many }),
		});
		await screen.findByText("Content 1");
		expect(screen.queryByText("Content 27")).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "Find a Reference" }));
		const input = await screen.findByRole("searchbox", {
			name: "Find a Reference",
		});
		fireEvent.change(input, { target: { value: "Content 27" } });
		await waitFor(() =>
			expect(rowOf("Content 27").getAttribute("data-revealed")).toBe("true"),
		);
	});

	it("finds a node by name inside a filtered tree, among what it shows", async () => {
		const user = userEvent.setup();
		renderTree(manipulated(), { adapter: adapter() });
		await screen.findByText("Hamsters");
		await user.click(counterButton(/left out/));
		await waitFor(() => expect(shownNames()).toHaveLength(3));
		fireEvent.click(screen.getByRole("button", { name: "Find a Reference" }));
		const input = await screen.findByRole("searchbox", {
			name: "Find a Reference",
		});
		fireEvent.change(input, { target: { value: "Kittens" } });
		await waitFor(() =>
			expect(rowOf("Kittens").getAttribute("data-revealed")).toBe("true"),
		);
		// Hamsters is not in the filter: Find does not claim it.
		fireEvent.change(input, { target: { value: "Hamsters" } });
		await screen.findByText("No matches");
	});
});

describe("ManipulationTreeRead's Reference Spec values", {
	timeout: 30_000,
}, () => {
	function specField(
		name: string,
		accessor: string,
		fieldType = "text",
		extra: Partial<Field["config"]> = {},
	): Field {
		return {
			field_type: fieldType,
			config: {
				name,
				api_accessor: accessor,
				required: false,
				instructions: "",
				...extra,
			},
			settings: {},
			children: null,
			system: false,
		} as Field;
	}

	/** A Title's Field whose laws (`article`) follow a linked Reference Spec —
	 * Verlegerdaten and a reference filter — and every other target the
	 * embedded `spec`. */
	function titleField(): Field {
		return treeField({
			blueprints: [
				{
					blueprint: "article",
					spec_blueprint: "verlegerdaten-r1",
					spec: [
						specField("Verlag", "verlag"),
						specField("Ausgeschlossen", "filter", "reference_filter"),
					],
				},
				{ blueprint: "author" },
			],
			spec: [specField("Notiz", "notiz")],
		});
	}

	function values(row: HTMLElement): string[] {
		return within(row)
			.queryAllByTestId("manipulation-read-value")
			.map((each) => each.textContent ?? "");
	}

	it("shows a top-level node's values, by the Reference Spec its Blueprint chooses", async () => {
		const value = law();
		value[0].values = { verlag: "Beck", filter: ["article-2", "article-3"] };
		value[1].values = { notiz: "Vorab" };
		renderTree(value, { mode: "read", field: titleField() });
		await waitFor(() =>
			expect(values(rowOf("Cats of the world"))).toEqual([
				expect.stringMatching(/Verlag.*Beck/),
				expect.stringMatching(/Ausgeschlossen.*article-2.*article-3/),
			]),
		);
		await waitFor(() =>
			expect(values(rowOf("Ada Lovelace"))).toEqual([
				expect.stringMatching(/Notiz.*Vorab/),
			]),
		);
		expect(screen.queryByRole("button", { name: /^Actions for/ })).toBeNull();
		expect(screen.queryByRole("button", { name: /^Edit/ })).toBeNull();
		expect(screen.queryByRole("textbox", { name: /Verlag/ })).toBeNull();
	});

	it("leaves out a Field whose Condition does not hold in the node's values", async () => {
		const field = treeField({
			spec: [
				specField("Verlag", "verlag"),
				specField("Auflage", "auflage", "text", {
					condition: { field: "verlag", operator: "eq", value: "Beck" },
				}),
			],
		});
		const value = law();
		value[0].values = { verlag: "Nomos", auflage: "3" };
		value[1].values = { verlag: "Beck", auflage: "5" };
		renderTree(value, { mode: "read", field });
		await waitFor(() =>
			expect(values(rowOf("Ada Lovelace"))).toEqual([
				expect.stringMatching(/Verlag.*Beck/),
				expect.stringMatching(/Auflage.*5/),
			]),
		);
		expect(values(rowOf("Cats of the world"))).toEqual([
			expect.stringMatching(/Verlag.*Nomos/),
		]);
	});

	it("renders a node without values as before", async () => {
		renderTree(law(), { mode: "read", field: titleField() });
		await screen.findByText("Cats of the world");
		expect(screen.queryAllByTestId("manipulation-read-value")).toEqual([]);
		expect(rows()).toHaveLength(4);
	});

	it("renders a node whose values are all Unset as one without values", async () => {
		const value = law();
		value[0].values = { verlag: "", filter: [] };
		renderTree(value, { mode: "read", field: titleField() });
		await screen.findByText("Cats of the world");
		expect(screen.queryAllByTestId("manipulation-read-value")).toEqual([]);
	});

	it("shows an annotated node's annotation, not as Reference Spec values", async () => {
		const value = law();
		value[0].children = [
			node("article-2", {
				intent: "annotate",
				pin: "r",
				values: { verlag: "Nicht hier" },
			}),
		];
		renderTree(value, {
			mode: "read",
			field: treeField({
				spec: [specField("Verlag", "verlag")],
				annotation_spec: [specField("Verlag", "verlag")],
			}),
		});
		await screen.findByText("Dogs of the world");
		expect(values(rowOf("Dogs of the world"))).toEqual([]);
		expect(
			within(rowOf("Dogs of the world")).getByTestId("manipulation-annotation")
				.textContent,
		).toBe("Nicht hier");
	});
});
