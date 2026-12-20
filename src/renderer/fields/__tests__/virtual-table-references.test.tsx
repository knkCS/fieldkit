import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FormProvider, useForm } from "react-hook-form";
import { describe, expect, it } from "vitest";
import { builtInFieldTypes } from "../../../schema/field-types";
import type { VirtualTableSettings } from "../../../schema/field-types/virtual-table";
import type { Field } from "../../../schema/types";
import {
	createFakeReferenceAdapter,
	type FakeReferenceAdapter,
} from "../../../test/fake-reference-adapter";
import type { FieldKitAdapters } from "../../adapters";
import { FieldKitProvider } from "../../provider";
import { SpecForm } from "../../spec-form/spec-form";

/**
 * The References in a Virtual Table's cells, named a page at a time
 * (name-references-in-a-table AC8, AC9): one `fetch` per page rather than one
 * per cell, in both modes, and "Edit" in the popover only where the table
 * edits.
 */

const ACCESSOR = "line_items";

function rowField(fieldType: string, name: string, accessor: string): Field {
	return {
		field_type: fieldType,
		config: { name, api_accessor: accessor, required: false, instructions: "" },
		// A Reference Field that does not pin, so a picked Content is stored at
		// once, without a second step.
		settings:
			fieldType === "text" ? null : { blueprints: [], pin_mode: "none" },
		children: null,
		system: false,
	};
}

const ROW_SPEC: Field[] = [
	rowField("text", "Description", "description"),
	rowField("single_reference", "Author", "author"),
	rowField("reference", "Sources", "sources"),
];

function lineItems(
	settings: VirtualTableSettings | null = {},
	children: Field[] | null = ROW_SPEC,
): Field<VirtualTableSettings> {
	return {
		field_type: "virtual_table",
		config: {
			name: "Line items",
			api_accessor: ACCESSOR,
			required: false,
			instructions: "",
		},
		settings,
		children,
		system: false,
	};
}

/** Three rows over six distinct ids, one of which — gone-1 — the Adapter has
 * no Content for. article-1 appears twice, and is asked for once. */
const ROWS = [
	{
		_id: "r1",
		description: "Binding",
		author: { _id: "a1", id: "author-1" },
		sources: [
			{ _id: "s1", id: "article-1" },
			{ _id: "s2", id: "article-2" },
		],
	},
	{
		_id: "r2",
		description: "Cover",
		author: { _id: "a2", id: "author-2" },
		sources: [
			{ _id: "s3", id: "article-3", children: [{ _id: "s4", id: "gone-1" }] },
		],
	},
	{
		_id: "r3",
		description: "Spine",
		sources: [{ _id: "s5", id: "article-1" }],
	},
];

const ALL_IDS = [
	"article-1",
	"article-2",
	"article-3",
	"author-1",
	"author-2",
	"gone-1",
];

function renderTable({
	mode,
	field = lineItems(),
	rows = ROWS,
	adapter = createFakeReferenceAdapter(),
	adapters,
}: {
	mode: "read" | "edit";
	field?: Field<VirtualTableSettings>;
	rows?: Record<string, unknown>[];
	adapter?: FakeReferenceAdapter;
	adapters?: FieldKitAdapters;
}) {
	const values = { [ACCESSOR]: rows };
	function EditForm() {
		const methods = useForm({ defaultValues: values });
		return (
			<FormProvider {...methods}>
				<SpecForm schema={[field]} />
			</FormProvider>
		);
	}
	render(
		<ChakraProvider value={defaultSystem}>
			<FieldKitProvider
				plugins={builtInFieldTypes}
				adapters={adapters ?? { reference: adapter }}
			>
				{mode === "read" ? (
					<SpecForm schema={[field]} mode="read" values={values} />
				) : (
					<EditForm />
				)}
			</FieldKitProvider>
		</ChakraProvider>,
	);
	return adapter;
}

/** The ids every `fetch` asked for, in one sorted list. */
function askedIds(adapter: FakeReferenceAdapter): string[] {
	return adapter.fetches.flat().sort();
}

/** A count's own button: the waited-for state once the names are in. */
async function countButton(name: string, index = 0) {
	const buttons = await screen.findAllByRole("button", { name });
	return buttons[index];
}

function table() {
	return screen.getByRole("table");
}

describe.each([
	"read",
	"edit",
] as const)("Virtual Table References — %s mode", (mode) => {
	it("resolves the page's ids in one fetch, not one per cell", async () => {
		const adapter = renderTable({ mode });

		await within(table()).findByText("Ada Lovelace");
		expect(adapter.fetches).toHaveLength(1);
		expect(askedIds(adapter)).toEqual(ALL_IDS);
	});

	it("shows what each cell's own resolve would", async () => {
		renderTable({ mode });

		const grid = table();
		expect(await within(grid).findByText("Ada Lovelace")).toBeVisible();
		expect(within(grid).getByText("Grace Hopper")).toBeVisible();
		// A Reference Field holding one shows its name; several their count.
		expect(within(grid).getByText("Cats of the world")).toBeVisible();
		expect(
			within(grid).getAllByRole("button", { name: "2 references" }),
		).toHaveLength(2);
	});

	it("shows each count while the page's names are pending", async () => {
		const adapter = createFakeReferenceAdapter({ holdFetch: true });
		renderTable({ mode, adapter });

		const grid = table();
		await waitFor(() => expect(adapter.fetches).toHaveLength(1));
		expect(within(grid).getAllByText("1 reference")).toHaveLength(3);
		expect(within(grid).getAllByText("2 references")).toHaveLength(2);
		expect(within(grid).queryByText("Ada Lovelace")).not.toBeInTheDocument();

		adapter.releaseFetches();
		expect(await within(grid).findByText("Ada Lovelace")).toBeVisible();
		expect(adapter.fetches).toHaveLength(1);
	});

	it("shows an id the Adapter leaves out as the id", async () => {
		const user = userEvent.setup();
		renderTable({ mode });

		await user.click(await countButton("2 references", 1));
		const dialog = await screen.findByRole("dialog");
		expect(within(dialog).getByText("Catalogues explained")).toBeVisible();
		expect(within(dialog).getByText("gone-1")).toBeVisible();
	});

	it("resolves another page's ids when it is shown", async () => {
		const user = userEvent.setup();
		const adapter = renderTable({
			mode,
			field: lineItems({ max_records_per_page: 2 }),
		});

		await within(table()).findByText("Ada Lovelace");
		expect(adapter.fetches).toHaveLength(1);
		expect(askedIds(adapter)).toEqual(ALL_IDS);

		await user.click(screen.getByRole("button", { name: "Next page" }));
		expect(await within(table()).findByText("Cats of the world")).toBeVisible();
		expect(adapter.fetches).toHaveLength(2);
		expect(adapter.fetches[1]).toEqual(["article-1"]);
	});

	it("counts, and fetches nothing, without a Reference Adapter", () => {
		renderTable({ mode, adapters: {} });

		const grid = table();
		expect(within(grid).getAllByText("1 reference")).toHaveLength(3);
		expect(within(grid).getAllByText("2 references")).toHaveLength(2);
	});
});

describe("Virtual Table References — the popover's Edit", () => {
	it("offers no Edit in read mode", async () => {
		const user = userEvent.setup();
		renderTable({ mode: "read" });

		await user.click(await countButton("2 references"));
		const dialog = await screen.findByRole("dialog");
		expect(within(dialog).getByText("Cats of the world")).toBeVisible();
		expect(within(dialog).getByText("Dogs of the world")).toBeVisible();
		expect(
			within(dialog).queryByRole("button", { name: "Edit" }),
		).not.toBeInTheDocument();
	});

	it("opens that row's drawer from Edit in edit mode", async () => {
		const user = userEvent.setup();
		renderTable({ mode: "edit" });

		await user.click(await countButton("2 references", 1));
		const dialog = await screen.findByRole("dialog");
		await user.click(within(dialog).getByRole("button", { name: "Edit" }));

		const drawer = await screen.findByTestId("virtual-table-row-drawer");
		expect(screen.getByText("Edit row")).toBeVisible();
		// The second row's, editable: its References can be removed.
		expect(within(drawer).getByDisplayValue("Cover")).toBeVisible();
		expect(
			await within(drawer).findByRole("button", {
				name: "Remove Catalogues explained",
			}),
		).toBeVisible();
	});

	it("names the one Reference left after a removal, and counts again after an addition", async () => {
		const user = userEvent.setup();
		renderTable({ mode: "edit" });

		await user.click(await countButton("2 references"));
		await user.click(
			within(await screen.findByRole("dialog")).getByRole("button", {
				name: "Edit",
			}),
		);
		let drawer = await screen.findByTestId("virtual-table-row-drawer");
		await user.click(
			await within(drawer).findByRole("button", {
				name: "Remove Dogs of the world",
			}),
		);
		await user.click(screen.getByRole("button", { name: "Save" }));

		await waitFor(() =>
			expect(
				screen.queryByTestId("virtual-table-row-drawer"),
			).not.toBeInTheDocument(),
		);
		const firstRow = within(table()).getAllByRole("row")[1];
		expect(
			await within(firstRow).findByText("Cats of the world"),
		).toBeVisible();
		expect(
			within(table()).getAllByRole("button", { name: "2 references" }),
		).toHaveLength(1);

		// And back: a second Reference added in the drawer is a count again.
		await user.click(screen.getByRole("button", { name: "Edit row 1" }));
		drawer = await screen.findByTestId("virtual-table-row-drawer");
		const [addSource] = within(drawer).getAllByRole("button", {
			name: "Add reference",
		});
		await user.click(addSource);
		const picker = await screen.findByTestId("reference-picker");
		await user.click(await within(picker).findByText("Dogs of the world"));
		await waitFor(() =>
			expect(screen.queryByTestId("reference-picker")).not.toBeInTheDocument(),
		);
		await user.click(screen.getByRole("button", { name: "Save" }));

		await waitFor(() =>
			expect(
				within(table()).getAllByRole("button", { name: "2 references" }),
			).toHaveLength(2),
		);
	});

	it("keeps the names it has while a saved row's new ids resolve", async () => {
		const user = userEvent.setup();
		const adapter = createFakeReferenceAdapter({ holdFetch: true });
		renderTable({ mode: "edit", adapter });

		await waitFor(() => expect(adapter.fetches).toHaveLength(1));
		adapter.releaseFetches();
		await within(table()).findByText("Ada Lovelace");

		await user.click(await countButton("2 references"));
		await user.click(
			within(await screen.findByRole("dialog")).getByRole("button", {
				name: "Edit",
			}),
		);
		const drawer = await screen.findByTestId("virtual-table-row-drawer");
		// The drawer's Reference Fields name their own References.
		const remove = await waitFor(() => {
			adapter.releaseFetches();
			return within(drawer).getByRole("button", {
				name: "Remove Dogs of the world",
			});
		});
		await user.click(remove);
		const before = adapter.fetches.length;
		await user.click(screen.getByRole("button", { name: "Save" }));

		// The page asks again, without article-2 — and while it does, the
		// names already on screen stay, the saved row's one among them.
		await waitFor(() => expect(adapter.fetches).toHaveLength(before + 1));
		expect(adapter.fetches.at(-1)).not.toContain("article-2");
		const grid = table();
		expect(within(grid).getByText("Ada Lovelace")).toBeVisible();
		expect(within(grid).getByText("Grace Hopper")).toBeVisible();
		expect(within(grid).getAllByText("Cats of the world")).toHaveLength(2);
		adapter.releaseFetches();
	});
});
