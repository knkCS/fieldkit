// src/renderer/fields/__tests__/reference-tree-virtual.test.tsx
/**
 * The Reference Tree windowed (#485): past `REFERENCE_TREE_WINDOW_THRESHOLD`
 * rows on screen, only the rows in view and an overscan are mounted, so a tree
 * of ten thousand References opens and scrolls quickly.
 *
 * Which rows a scroll position mounts is asserted in the tree model's own
 * suite (`src/schema/__tests__/reference-row-window.test.ts`), as numbers. What
 * is left for here is what a component can get wrong: that the DOM really is
 * small, that scrolling the box mounts what came into view, that a Reveal of a
 * row outside the window scrolls to it and marks it, and that a drag — by
 * keyboard and by pointer — still lands where it was projected when the tree
 * is scrolled, and when it scrolls under the drag.
 *
 * jsdom lays nothing out, so geometry is faked as the other drag suites fake
 * it, with one difference: a row's rect is placed by its index among *all*
 * the rows on screen (the window slot's `data-index`) less the box's scroll
 * position — the geometry a browser would report for a windowed list.
 */
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { zodResolver } from "@hookform/resolvers/zod";
import {
	act,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import { FormProvider, useForm, useWatch } from "react-hook-form";
import { afterEach, describe, expect, it, vi } from "vitest";
import { builtInFieldTypes } from "../../../schema/field-types";
import type { ReferenceSettings } from "../../../schema/field-types/reference";
import type { Reference } from "../../../schema/reference";
import { readReferenceTree } from "../../../schema/reference-tree";
import type { Field } from "../../../schema/types";
import { specToZodSchema } from "../../../schema/zod-builder";
import {
	createFakeReferenceAdapter,
	fakeCatalogue,
	fakeReferenceTree,
} from "../../../test/fake-reference-adapter";
import { FieldComponent } from "../../field-component";
import { FieldKitProvider } from "../../provider";
import { ReferenceReadValue } from "../reference-read";
import { ReferenceTree } from "../reference-tree";
import { SPRING_DWELL_MS } from "../use-spring-loaded-branch";

/** jsdom ships no `PointerEvent` — see `reference-tree-folds.test.tsx`. */
class TestPointerEvent extends MouseEvent {
	isPrimary: boolean;
	pointerId: number;
	pointerType: string;
	constructor(type: string, init: PointerEventInit = {}) {
		super(type, init);
		this.isPrimary = init.isPrimary ?? true;
		this.pointerId = init.pointerId ?? 1;
		this.pointerType = init.pointerType ?? "mouse";
	}
}
(globalThis as unknown as { PointerEvent: unknown }).PointerEvent =
	TestPointerEvent;

const ACCESSOR = "related";
const SIZE = 10_000;

/**
 * Generous on purpose: the suite runs under `test:gate` beside other lanes.
 * Mounting all ten thousand rows takes jsdom tens of seconds, so even this
 * bound only holds for a tree that windows.
 */
const FIRST_RENDER_BUDGET_MS = 15_000;

/** The most rows a window may mount: a screenful and the overscan either side,
 * with room to spare — far below the thousands an unwindowed tree mounts. */
const MAX_MOUNTED_ROWS = 60;

/** One row per this many pixels in the faked layout. */
const ROW_PX = 52;
const VIEWPORT_PX = 560;

const field: Field<ReferenceSettings> = {
	field_type: "reference",
	config: {
		name: "Related articles",
		api_accessor: ACCESSOR,
		required: false,
		instructions: "",
	},
	settings: { blueprints: ["article"] },
	children: null,
	system: false,
};

const catalogue = fakeCatalogue(SIZE);
const byId = new Map(catalogue.map((content) => [content.id, content]));

/**
 * The fake Adapter, with a `fetch` that looks names up by id: its own scans
 * the catalogue once per id, which over ten thousand References is a hundred
 * million comparisons of test fixture rather than of the code under test.
 */
function adapter() {
	return {
		...createFakeReferenceAdapter({ contents: catalogue }),
		fetch: async (ids: string[]) =>
			ids.flatMap((id) => {
				const content = byId.get(id);
				return content ? [{ ...content }] : [];
			}),
	};
}

/**
 * The smallest tree worth testing a window's behaviour on: past the threshold
 * several times over, so a scroll leaves the top far behind, yet small enough
 * that resolving its names leaves a drag test real headroom under the gate's
 * 30s. Only the DOM-size tests need all ten thousand.
 */
const WINDOWED = 1_000;

/**
 * The tree the spring test drags across: a hundred rows past
 * `REFERENCE_TREE_WINDOW_THRESHOLD`, so it windows, yet a third of WINDOWED's
 * mount — that test does more after the mount than its siblings, under the
 * same timeout.
 */
const SPRING_TREE = 300;

/** Ten thousand References at the top level — every one of them on screen. */
function flatTree(size = SIZE): Reference[] {
	return catalogue.slice(0, size).map((content) => ({ id: content.id }));
}

function StoredValue() {
	const value = useWatch({ name: ACCESSOR });
	return <output data-testid="stored">{JSON.stringify(value ?? null)}</output>;
}

function storedIds(): string[] {
	const value = JSON.parse(
		screen.getByTestId("stored").textContent ?? "[]",
	) as Reference[];
	return value.map((reference) => reference.id);
}

function renderTree(value: Reference[]) {
	function Harness() {
		const methods = useForm({
			resolver: zodResolver(specToZodSchema([field], builtInFieldTypes)),
			defaultValues: { [ACCESSOR]: value },
		});
		return (
			<ChakraProvider value={defaultSystem}>
				<FieldKitProvider
					plugins={builtInFieldTypes}
					adapters={{ reference: adapter() }}
				>
					<FormProvider {...methods}>
						<form noValidate>
							<FieldComponent field={field} />
							<StoredValue />
						</form>
					</FormProvider>
				</FieldKitProvider>
			</ChakraProvider>
		);
	}
	return render(<Harness />);
}

function rowNames(testId = "reference-row"): string[] {
	return screen
		.queryAllByTestId(testId)
		.map((row) => row.textContent?.trim() ?? "");
}

function rowNamed(name: string): HTMLElement | null {
	return (
		screen
			.queryAllByTestId("reference-row")
			.find((row) => row.textContent?.trim() === name) ?? null
	);
}

function viewport(): HTMLElement {
	return screen.getByTestId("reference-tree-viewport");
}

/**
 * Scrolls the box the way a wheel, a scrollbar or dnd-kit's auto-scroll does:
 * the position changes, then a scroll event says so.
 */
async function scrollTo(top: number) {
	const box = viewport();
	box.scrollTop = top;
	await act(async () => {
		fireEvent.scroll(box);
	});
}

/** The faked layout described at the top of this file. */
function mockWindowRects() {
	return vi
		.spyOn(Element.prototype, "getBoundingClientRect")
		.mockImplementation(function (this: Element) {
			const rect = (top: number, height: number) =>
				({
					top,
					bottom: top + height,
					left: 0,
					right: 400,
					width: 400,
					height,
					x: 0,
					y: top,
					toJSON() {
						return this;
					},
				}) as DOMRect;
			if (this.getAttribute("data-testid") === "reference-tree-viewport") {
				return rect(0, VIEWPORT_PX);
			}
			const slot = this.closest('[data-testid="reference-window-slot"]');
			if (this.getAttribute("data-testid") === "reference-row" && slot) {
				const box = this.closest(
					'[data-testid="reference-tree-viewport"]',
				) as HTMLElement | null;
				const index = Number(slot.getAttribute("data-index"));
				return rect(index * ROW_PX - (box?.scrollTop ?? 0), ROW_PX - 10);
			}
			return rect(0, 50);
		});
}

async function liftWithKeyboard(name: string) {
	const grip = screen.getByRole("button", { name: `Reorder ${name}` });
	grip.focus();
	fireEvent.keyDown(grip, { code: "Space" });
	// The KeyboardSensor attaches its document listener in a setTimeout.
	await act(async () => {
		await new Promise((resolve) => setTimeout(resolve, 0));
	});
}

async function pressDuringDrag(code: string) {
	await act(async () => {
		fireEvent.keyDown(document.activeElement ?? document.body, { code });
	});
}

async function pointerLift(name: string, y: number) {
	const grip = screen.getByRole("button", { name: `Reorder ${name}` });
	await act(async () => {
		fireEvent.pointerDown(grip, {
			isPrimary: true,
			button: 0,
			clientX: 0,
			clientY: y,
		});
	});
}

async function pointerMoveTo(y: number) {
	await act(async () => {
		fireEvent.pointerMove(document, { clientX: 0, clientY: y });
	});
}

async function pointerDrop(y: number) {
	await act(async () => {
		fireEvent.pointerUp(document, { clientX: 0, clientY: y });
	});
	// The PointerSensor's click blocker outlives the drag by 50ms — see
	// `settleDrag` in `reference-tree-folds.test.tsx`.
	await act(async () => {
		await new Promise((resolve) => setTimeout(resolve, 60));
	});
}

afterEach(() => {
	vi.restoreAllMocks();
});

/**
 * Per test, and twice what the gate allows the rest of the suite
 * (`test:gate`'s 30s). Every test here mounts a whole Field and resolves its
 * names in batches, re-rendering it once per batch, before it does anything a
 * window decides; on a machine running several lanes' suites at once that
 * alone has taken 10–25s, which left the gate's 30s no headroom (#485,
 * review round 2). A test's own timeout wins over the command line's.
 */
const TEST_TIMEOUT_MS = 60_000;

/**
 * How long a Reveal may take to land: Find's debounce and a re-render of a
 * ten-thousand-row Field, which a loaded machine takes longer over than
 * waitFor's default second.
 */
const REVEAL_WAIT = { timeout: 10_000 };

describe("a windowed Reference Tree", { timeout: TEST_TIMEOUT_MS }, () => {
	it("mounts only the rows in view, plus an overscan, with 10,000 References all unfolded", async () => {
		const started = performance.now();
		renderTree(fakeReferenceTree(SIZE));
		await screen.findByText("Content 1");
		const firstRender = performance.now() - started;

		// Past the collapse threshold the tree opens folded; Expand all puts
		// every one of the ten thousand on screen.
		await act(async () => {
			fireEvent.click(screen.getByRole("button", { name: "Expand all" }));
		});

		const mounted = rowNames();
		expect(mounted.length).toBeGreaterThan(5);
		expect(mounted.length).toBeLessThanOrEqual(MAX_MOUNTED_ROWS);
		// The top of the tree, in order, children under their parents.
		expect(mounted.slice(0, 4)).toEqual([
			"Content 1",
			"Content 2",
			"Content 3",
			"Content 4",
		]);
		expect(firstRender).toBeLessThan(FIRST_RENDER_BUDGET_MS);
	});

	it("names its scroll box after the Field, so two trees on a form are told apart", async () => {
		renderTree(flatTree());
		await screen.findByText("Content 1");
		expect(
			screen.getByRole("region", { name: "Related articles" }),
		).toHaveAttribute("data-testid", "reference-tree-viewport");
	});

	it("leaves a tree below the threshold unwindowed, with every row mounted", async () => {
		renderTree(flatTree().slice(0, 30));
		await screen.findByText("Content 30");
		expect(rowNames()).toHaveLength(30);
		expect(screen.queryByTestId("reference-tree-viewport")).toBeNull();
	});

	it("mounts the rows a scroll brings into view, and only those", async () => {
		renderTree(flatTree(WINDOWED));
		await screen.findByText("Content 1");

		// Row 500 starts 500 estimated rows down; scroll well past the
		// overscan of anything at the top.
		await scrollTo(ROW_PX * 500);

		await screen.findByText("Content 501");
		expect(screen.queryByText("Content 1")).toBeNull();
		expect(rowNames().length).toBeLessThanOrEqual(MAX_MOUNTED_ROWS);
	});

	it("opens at the top again when Expand all windows a tree that Collapse all had unwindowed", async () => {
		// Twenty-one roots of ten children each: 231 rows open, 21 folded —
		// either side of the threshold, and few enough unwindowed rows that
		// Collapse all stays cheap.
		const tree: Reference[] = Array.from({ length: 21 }, (_, root) => ({
			id: catalogue[root * 11].id,
			children: Array.from({ length: 10 }, (_, child) => ({
				id: catalogue[root * 11 + child + 1].id,
			})),
		}));
		renderTree(tree);
		await screen.findByText("Content 1");
		await act(async () => {
			fireEvent.click(screen.getByRole("button", { name: "Expand all" }));
		});
		await scrollTo(ROW_PX * 150);
		expect(screen.queryByText("Content 1")).toBeNull();

		await act(async () => {
			fireEvent.click(screen.getByRole("button", { name: "Collapse all" }));
		});
		expect(screen.queryByTestId("reference-tree-viewport")).toBeNull();
		await act(async () => {
			fireEvent.click(screen.getByRole("button", { name: "Expand all" }));
		});

		// The new box is at its top, and so is what it mounts.
		expect(viewport().scrollTop).toBe(0);
		expect(rowNames().slice(0, 3)).toEqual([
			"Content 1",
			"Content 2",
			"Content 3",
		]);
	});

	it("reveals a Reference far below: scrolls it into view and marks it", async () => {
		renderTree(flatTree(WINDOWED));
		await screen.findByText("Content 1");
		expect(rowNamed("Content 987")).toBeNull();

		fireEvent.click(screen.getByRole("button", { name: "Find a Reference" }));
		const input = await screen.findByRole("searchbox", {
			name: "Find a Reference",
		});
		fireEvent.change(input, { target: { value: "Content 987" } });

		await waitFor(() => {
			expect(rowNamed("Content 987")).toHaveAttribute("data-revealed", "true");
		}, REVEAL_WAIT);
		// Scrolled to it: the box moved, and the top of the tree left the DOM.
		expect(viewport().scrollTop).toBeGreaterThan(0);
		expect(screen.queryByText("Content 1")).toBeNull();
		expect(rowNames().length).toBeLessThanOrEqual(MAX_MOUNTED_ROWS);
		// Find types on: the Reveal does not take focus from its input.
		expect(input).toHaveFocus();
	});

	describe("dragging across a scrolled tree", () => {
		it("drops a keyboard drag at the projected place", async () => {
			mockWindowRects();
			renderTree(flatTree(WINDOWED));
			await screen.findByText("Content 1");
			await scrollTo(ROW_PX * 500);
			await screen.findByText("Content 503");

			await liftWithKeyboard("Content 501");
			await pressDuringDrag("ArrowDown");
			await pressDuringDrag("ArrowDown");
			await pressDuringDrag("Space");

			const ids = storedIds();
			expect(ids.slice(499, 503)).toEqual([
				"article-500",
				"article-502",
				"article-503",
				"article-501",
			]);
			expect(ids).toHaveLength(WINDOWED);
		});

		it("drops a keyboard drag onto rows a scroll mounted while it was in flight", async () => {
			mockWindowRects();
			renderTree(flatTree(WINDOWED));
			await screen.findByText("Content 1");
			await scrollTo(ROW_PX * 500);
			await screen.findByText("Content 501");

			await liftWithKeyboard("Content 501");
			// The box scrolls under the drag, as dnd-kit's auto-scroll does: the
			// lifted row stays mounted, and the rows now in view mount.
			await scrollTo(ROW_PX * 700);
			expect(rowNamed("Content 501")).not.toBeNull();
			expect(rowNamed("Content 701")).not.toBeNull();
			await pressDuringDrag("ArrowDown");
			await pressDuringDrag("Space");

			const ids = storedIds();
			// It left its old place, and landed among the rows that were not in
			// the DOM when it was lifted.
			expect(ids[500]).toBe("article-502");
			const landed = ids.indexOf("article-501");
			expect(landed).toBeGreaterThan(690);
			expect(ids).toHaveLength(WINDOWED);
		});

		it("drops a pointer drag onto rows a scroll mounted while it was in flight", async () => {
			mockWindowRects();
			renderTree(flatTree(WINDOWED));
			await screen.findByText("Content 1");
			await scrollTo(ROW_PX * 500);
			await screen.findByText("Content 501");

			await pointerLift("Content 501", 25);
			await pointerMoveTo(25 + 30);
			// The box scrolls under the pointer, as dnd-kit's auto-scroll does
			// near its edge.
			await scrollTo(ROW_PX * 700);
			expect(rowNamed("Content 501")).not.toBeNull();
			expect(rowNamed("Content 703")).not.toBeNull();
			await pointerMoveTo(25 + ROW_PX * 2);
			await pointerDrop(25 + ROW_PX * 2);

			const ids = storedIds();
			expect(ids[500]).toBe("article-502");
			expect(ids.indexOf("article-501")).toBeGreaterThan(690);
			expect(ids).toHaveLength(WINDOWED);
		});

		it("springs open a folded Reference a scroll mounted mid-drag, and drops inside it", async () => {
			// Past the window threshold, and so past the collapse threshold too:
			// the tree opens folded, Content 251 standing in for its one child,
			// far below the rows the box mounts when the drag lifts.
			const tree = flatTree(SPRING_TREE);
			tree[250] = { id: "article-251", children: [{ id: "article-1001" }] };
			mockWindowRects();
			renderTree(tree);
			await screen.findByText("Content 1");
			expect(rowNamed("Content 251")).toBeNull();

			// The dwell runs on a clock the test moves, as in
			// `reference-tree-folds.test.tsx`: on a loaded machine the real one
			// could spring the branch before the pointer has come to rest.
			vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
			try {
				// Content 1 is row 0, drawn at the top of the box.
				await pointerLift("Content 1", 25);
				await pointerMoveTo(25 + 30);
				// The box scrolls under the drag, as dnd-kit's auto-scroll does:
				// it mounts Content 251, folded, at the top of the box.
				await scrollTo(ROW_PX * 250);
				expect(rowNamed("Content 251")).not.toBeNull();
				expect(rowNamed("Content 1001")).toBeNull();
				// The pointer comes to rest on it. Short of the dwell, nothing
				// springs; once it elapses, the branch opens.
				await pointerMoveTo(25);
				await act(async () => {
					vi.advanceTimersByTime(SPRING_DWELL_MS - 1);
				});
				expect(
					screen.getByRole("button", { name: "Expand Content 251" }),
				).toHaveAttribute("aria-expanded", "false");
				await act(async () => {
					vi.advanceTimersByTime(1);
				});
				expect(
					screen.getByRole("button", { name: "Collapse Content 251" }),
				).toHaveAttribute("aria-expanded", "true");
				expect(rowNamed("Content 1001")).not.toBeNull();

				// Down a row and one indent in (24px): the drop lands inside
				// the branch that sprang. Where among its children is dnd-kit's
				// scroll-adjusted collision to decide, not this test's.
				await act(async () => {
					fireEvent.pointerMove(document, {
						clientX: 24,
						clientY: 25 + ROW_PX,
					});
				});
				await act(async () => {
					fireEvent.pointerUp(document, { clientX: 24, clientY: 25 + ROW_PX });
				});
			} finally {
				// Put down a drag a failed assertion left in flight, and wait out
				// the PointerSensor's click blocker, which outlives the drag by
				// 50ms — see `settleDrag` in `reference-tree-folds.test.tsx`. Left
				// behind, it and the fake clock would break the next test.
				await act(async () => {
					fireEvent.pointerUp(document, { clientX: 0, clientY: 0 });
					vi.advanceTimersByTime(100);
				});
				vi.useRealTimers();
			}

			const value = JSON.parse(
				screen.getByTestId("stored").textContent ?? "[]",
			) as Reference[];
			expect(value.map((reference) => reference.id)).not.toContain("article-1");
			const sprung = value.find((reference) => reference.id === "article-251");
			expect(sprung?.children?.map((child) => child.id).sort()).toEqual([
				"article-1",
				"article-1001",
			]);
			expect(value).toHaveLength(SPRING_TREE - 1);
		});

		it("drops a pointer drag at the projected place", async () => {
			mockWindowRects();
			renderTree(flatTree(WINDOWED));
			await screen.findByText("Content 1");
			await scrollTo(ROW_PX * 500);
			await screen.findByText("Content 503");

			// Content 501 is row 500, drawn at the top of the scrolled box.
			await pointerLift("Content 501", 25);
			await pointerMoveTo(25 + 30);
			await pointerMoveTo(25 + ROW_PX * 2);
			await pointerDrop(25 + ROW_PX * 2);

			const ids = storedIds();
			expect(ids.slice(499, 503)).toEqual([
				"article-500",
				"article-502",
				"article-503",
				"article-501",
			]);
		});
	});
});

describe("a windowed Reference Tree in read mode", {
	timeout: TEST_TIMEOUT_MS,
}, () => {
	function renderRead(value: Reference[]) {
		return render(
			<ChakraProvider value={defaultSystem}>
				<FieldKitProvider
					plugins={builtInFieldTypes}
					adapters={{ reference: adapter() }}
				>
					<ReferenceReadValue
						field={field}
						value={value}
						renderChild={() => null}
					/>
				</FieldKitProvider>
			</ChakraProvider>,
		);
	}

	it("mounts only the rows in view with 10,000 References", async () => {
		renderRead(flatTree());
		await screen.findByText("Content 1");
		const mounted = rowNames("reference-read-row");
		expect(mounted.length).toBeGreaterThan(5);
		expect(mounted.length).toBeLessThanOrEqual(MAX_MOUNTED_ROWS);
		expect(
			screen.getByRole("region", { name: "Related articles" }),
		).toHaveAttribute("data-testid", "reference-tree-viewport");
	});

	it("reveals a Reference far below: scrolls it into view and marks it", async () => {
		renderRead(flatTree(WINDOWED));
		await screen.findByText("Content 1");

		fireEvent.click(screen.getByRole("button", { name: "Find a Reference" }));
		const input = await screen.findByRole("searchbox", {
			name: "Find a Reference",
		});
		fireEvent.change(input, { target: { value: "Content 987" } });

		await waitFor(() => {
			const row = screen
				.queryAllByTestId("reference-read-row")
				.find((candidate) => within(candidate).queryByText("Content 987"));
			expect(row).toHaveAttribute("data-revealed", "true");
		}, REVEAL_WAIT);
		expect(screen.queryByText("Content 1")).toBeNull();
	});
});

/**
 * What a control built on the tree draws in its rows — the Manipulation Tree's
 * marks and menus — through the same component, windowed or not.
 */
describe("a Reference Tree drawing rows of a caller's own", () => {
	function renderOwnRows(
		value: Reference[],
		props: Partial<Parameters<typeof ReferenceTree>[0]> = {},
	) {
		return render(
			<ChakraProvider value={defaultSystem}>
				<ReferenceTree
					rows={readReferenceTree(value)}
					value={value}
					names={{ "article-1": "Content 1", "article-2": "Content 2" }}
					onChange={vi.fn()}
					{...props}
				/>
			</ChakraProvider>,
		);
	}

	it("draws a row's own name and actions when the caller draws nothing", () => {
		renderOwnRows([{ id: "article-1" }]);
		expect(screen.getByTestId("reference-row-name")).toHaveTextContent(
			"Content 1",
		);
		expect(
			screen.getByRole("button", { name: "Remove Content 1" }),
		).toBeInTheDocument();
	});

	it("draws the caller's content and actions, handing it the row's own", () => {
		const onMark = vi.fn();
		renderOwnRows([{ id: "article-1", children: [{ id: "article-2" }] }], {
			renderRowContent: (row, context) => (
				<span data-testid="own-content">
					{context.defaultContent} · {row.key}
				</span>
			),
			renderRowActions: (row, context) => (
				<>
					<button type="button" onClick={() => onMark(row.reference.id)}>
						Mark {context.name}
					</button>
					{context.defaultActions}
				</>
			),
		});

		const contents = screen.getAllByTestId("own-content");
		expect(contents.map((node) => node.textContent)).toEqual([
			"Content 1 · 0",
			"Content 2 · 0.0",
		]);
		// The tree's own controls stay: the grip and the fold are not the
		// caller's to draw.
		expect(
			screen.getByRole("button", { name: "Reorder Content 2" }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: "Collapse Content 1" }),
		).toBeInTheDocument();
		// The default actions arrive for a caller that keeps them.
		expect(
			screen.getByRole("button", { name: "Remove Content 2" }),
		).toBeInTheDocument();

		fireEvent.click(screen.getByRole("button", { name: "Mark Content 2" }));
		expect(onMark).toHaveBeenCalledWith("article-2");
	});

	it("draws them in a windowed tree too", () => {
		renderOwnRows(flatTree(WINDOWED), {
			names: {},
			renderRowContent: (row) => (
				<span data-testid="own-content">{row.reference.id}</span>
			),
		});
		const contents = screen.getAllByTestId("own-content");
		expect(contents.length).toBeLessThanOrEqual(MAX_MOUNTED_ROWS);
		expect(contents[0]).toHaveTextContent("article-1");
	});
});
