import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import {
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { FieldKitAdapters } from "../../../renderer/adapters";
import { FieldTypeLabelsProvider } from "../../../renderer/field-type-labels";
import { FieldKitProvider } from "../../../renderer/provider";
import { builtInFieldTypes } from "../../../schema/field-types";
import type { Field } from "../../../schema/types";
import { createFakeReferenceAdapter } from "../../../test/fake-reference-adapter";
import { SpecDataTable } from "../../spec-data-table";
import { ReferenceCell } from "../reference-cell";
import { ReferenceCellRowContext } from "../reference-cell-popover";

const sources: Field = {
	field_type: "reference",
	config: {
		name: "Sources",
		api_accessor: "sources",
		required: false,
		instructions: "",
	},
	settings: null,
	system: false,
};

/** Stored order: article-2 first, with article-1 under it and author-1 under
 * that, then gone-1 — an id the Adapter has no Content for — as a second
 * root. */
const TREE = [
	{
		id: "article-2",
		children: [{ id: "article-1", children: [{ id: "author-1" }] }],
	},
	{ id: "gone-1" },
];

function renderTable({
	reference = {
		...createFakeReferenceAdapter(),
		hrefFor: (id: string) => `/contents/${id}`,
	},
	editable = false,
	onRowClick,
	labels,
}: {
	reference?: FieldKitAdapters["reference"];
	editable?: boolean;
	onRowClick?: () => void;
	labels?: Record<string, Record<string, string>>;
} = {}) {
	const table = (
		<SpecDataTable
			schema={[sources]}
			data={[{ sources: TREE }]}
			plugins={builtInFieldTypes}
			editable={editable}
			onRowClick={onRowClick}
		/>
	);
	return render(
		<ChakraProvider value={defaultSystem}>
			<FieldKitProvider plugins={builtInFieldTypes} adapters={{ reference }}>
				{labels ? (
					<FieldTypeLabelsProvider labels={labels}>
						{table}
					</FieldTypeLabelsProvider>
				) : (
					table
				)}
			</FieldKitProvider>
		</ChakraProvider>,
	);
}

/** The count's own button — a clickable row is a button named by its text
 * too, the count included. */
async function countButton(name: string) {
	// Waited for: the count is a plain count until the names have arrived.
	return waitFor(() => {
		const own = screen
			.getAllByRole("button", { name })
			.filter((button) => button.tagName === "BUTTON");
		expect(own).toHaveLength(1);
		return own[0];
	});
}

/** The popover is in the DOM before zag has made it a dismissable layer
 * and moved focus into it; Escape or a click outside sent before that is
 * not the popover's to handle and is lost. Whether that window is still
 * open when the test acts depends on what ran before in the file (after a
 * test that chose "Edit" it is), so a test that closes the popover waits
 * for focus inside it first (fieldkit#604). */
async function openedPopover() {
	const dialog = await screen.findByRole("dialog");
	await waitFor(() =>
		expect(dialog).toContainElement(document.activeElement as HTMLElement),
	);
	return dialog;
}

async function openPopover(name = "4 references") {
	fireEvent.click(await countButton(name));
	return screen.findByRole("dialog");
}

describe("ReferenceCellPopover", () => {
	it("lists every name in stored order", async () => {
		renderTable();
		const dialog = await openPopover();
		await within(dialog).findByText("Dogs of the world");
		const items = within(dialog)
			.getAllByRole("listitem")
			.map((item) => item.firstElementChild?.textContent);
		expect(items).toEqual([
			"Dogs of the world",
			"Cats of the world",
			"Ada Lovelace",
			"gone-1",
		]);
	});

	it("nests each child under its parent", async () => {
		renderTable();
		const dialog = await openPopover();
		await within(dialog).findByText("Dogs of the world");
		const [root] = within(dialog).getAllByRole("listitem");
		const child = within(root).getAllByRole("listitem");
		expect(child.map((item) => item.firstElementChild?.textContent)).toEqual([
			"Cats of the world",
			"Ada Lovelace",
		]);
		// The grandchild sits under the child, not beside it.
		expect(within(child[0]).getByText("Ada Lovelace")).toBeInTheDocument();
		// The second root is nobody's child.
		expect(within(root).queryByText("gone-1")).not.toBeInTheDocument();
	});

	it("links each name to hrefFor's href", async () => {
		renderTable();
		const dialog = await openPopover();
		const link = await within(dialog).findByRole("link", {
			name: "Cats of the world",
		});
		expect(link).toHaveAttribute("href", "/contents/article-1");
		expect(
			within(dialog).getByRole("link", { name: "gone-1" }),
		).toHaveAttribute("href", "/contents/gone-1");
	});

	it("leaves each name plain text without hrefFor", async () => {
		renderTable({ reference: createFakeReferenceAdapter() });
		const dialog = await openPopover();
		await within(dialog).findByText("Cats of the world");
		expect(within(dialog).queryByRole("link")).not.toBeInTheDocument();
	});

	it("offers no Edit outside a Virtual Table", async () => {
		renderTable({ editable: true });
		const dialog = await openPopover();
		await within(dialog).findByText("Dogs of the world");
		expect(
			within(dialog).queryByRole("button", { name: "Edit" }),
		).not.toBeInTheDocument();
	});

	it("is named by its label", async () => {
		renderTable({
			labels: {
				reference: { popover: "Referenzen", countPlural: "Referenzen" },
			},
		});
		expect(await openPopover("4 Referenzen")).toHaveAccessibleName(
			"Referenzen",
		);
	});

	it("does not activate the row it sits in", async () => {
		const onRowClick = vi.fn();
		renderTable({ onRowClick });
		const dialog = await openPopover();
		fireEvent.click(await within(dialog).findByText("Dogs of the world"));
		expect(onRowClick).not.toHaveBeenCalled();
	});

	/** A cell inside a row context, driven by hand: the Virtual Table's edit
	 * mode provides the context, but these tests are about "Edit" alone. */
	function renderWithRowContext(editRow: () => void) {
		render(
			<ChakraProvider value={defaultSystem}>
				<FieldKitProvider
					plugins={builtInFieldTypes}
					adapters={{ reference: createFakeReferenceAdapter() }}
				>
					<ReferenceCellRowContext.Provider value={{ editRow }}>
						<ReferenceCell field={sources} value={TREE} />
					</ReferenceCellRowContext.Provider>
				</FieldKitProvider>
			</ChakraProvider>,
		);
	}

	it("offers Edit where the table says how to open the row", async () => {
		const user = userEvent.setup();
		const editRow = vi.fn();
		renderWithRowContext(editRow);
		const dialog = await openPopover();
		await user.click(within(dialog).getByRole("button", { name: "Edit" }));
		await waitFor(() => expect(editRow).toHaveBeenCalledTimes(1));
	});

	// The row's drawer is a dismissable layer too; opened while the popover's
	// layer is still on the stack, zag 1.43 dismisses it when the popover's
	// is removed (fieldkit#596). So "Edit" opens the row only once the
	// popover is gone. The lockfile's zag 1.35 does not dismiss it, so this
	// pins the order rather than reproducing the dismissal: keep it.
	it("opens the row only once the popover has closed", async () => {
		const user = userEvent.setup();
		// Its content is still in the DOM when its exit completes (it unmounts
		// right after), so the state it is in is what tells.
		const popoverOpenAtEdit: boolean[] = [];
		renderWithRowContext(() => {
			popoverOpenAtEdit.push(
				screen.queryByRole("dialog")?.getAttribute("data-state") === "open",
			);
		});
		const dialog = await openPopover();
		await user.click(within(dialog).getByRole("button", { name: "Edit" }));
		await waitFor(() => expect(popoverOpenAtEdit).toEqual([false]));
	});

	it.each([
		["Escape", (user: UserEvent) => user.keyboard("{Escape}")],
		[
			"a click outside",
			async (user: UserEvent) => {
				// zag listens for a pointerdown outside only from a timer it starts
				// on opening, so the opening click itself is not "outside"; a click
				// before that timer has fired is not seen (fieldkit#604).
				await new Promise((resolve) => setTimeout(resolve, 50));
				await user.click(document.body);
			},
		],
	])("returns focus to the count when %s closes it, without opening the row", async (_, close) => {
		const user = userEvent.setup();
		const editRow = vi.fn();
		renderWithRowContext(editRow);
		const trigger = await countButton("4 references");
		await user.click(trigger);
		await openedPopover();
		await close(user);
		await waitFor(() =>
			expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
		);
		await waitFor(() => expect(trigger).toHaveFocus());
		expect(editRow).not.toHaveBeenCalled();
	});

	it("does not open the row on a later close after Edit was chosen once", async () => {
		const user = userEvent.setup();
		const editRow = vi.fn();
		renderWithRowContext(editRow);
		const trigger = await countButton("4 references");
		await user.click(trigger);
		await user.click(
			within(await screen.findByRole("dialog")).getByRole("button", {
				name: "Edit",
			}),
		);
		await waitFor(() => expect(editRow).toHaveBeenCalledTimes(1));
		await user.click(trigger);
		await openedPopover();
		await user.keyboard("{Escape}");
		await waitFor(() =>
			expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
		);
		expect(editRow).toHaveBeenCalledTimes(1);
	});

	it("lists the ids after a failed fetch", async () => {
		renderTable({
			reference: createFakeReferenceAdapter({ failFetch: new Error("down") }),
		});
		const dialog = await openPopover();
		expect(within(dialog).getByText("article-2")).toBeInTheDocument();
		expect(within(dialog).getByText("author-1")).toBeInTheDocument();
	});

	it("counts, without a button, while the names are on their way", async () => {
		const adapter = createFakeReferenceAdapter({ holdFetch: true });
		renderTable({ reference: adapter });
		expect(screen.getByText("4 references").tagName).not.toBe("BUTTON");
		adapter.releaseFetches();
		expect(await countButton("4 references")).toBeInTheDocument();
	});
});
