import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { FieldKitAdapters } from "../../../renderer/adapters";
import { FieldKitProvider } from "../../../renderer/provider";
import { builtInFieldTypes } from "../../../schema/field-types";
import type { Field } from "../../../schema/types";
import { createFakeReferenceAdapter } from "../../../test/fake-reference-adapter";
import { SpecDataTable } from "../../spec-data-table";
import { ReferenceCell } from "../reference-cell";

const makeField = (overrides?: {
	config?: Partial<Field["config"]>;
}): Field => ({
	field_type: "reference",
	config: {
		name: "Test",
		api_accessor: "test",
		required: false,
		instructions: "",
		...overrides?.config,
	},
	settings: null,
	system: false,
});

/**
 * Without a reference Adapter there is nothing to name a Content with, and an
 * id is not a name: a count is what reads correctly at table density.
 */
describe("ReferenceCell without a reference Adapter", () => {
	it("counts the References", () => {
		render(
			<ReferenceCell
				field={makeField()}
				value={[{ id: "article-1" }, { id: "article-2" }]}
			/>,
		);
		expect(screen.getByText("2 references")).toBeDefined();
	});

	it("says one reference in the singular", () => {
		render(<ReferenceCell field={makeField()} value={[{ id: "article-1" }]} />);
		expect(screen.getByText("1 reference")).toBeDefined();
	});

	it("counts the parts a later ticket fills in as one Reference each", () => {
		render(
			<ReferenceCell
				field={makeField()}
				value={[
					{ id: "article-1", pin: "v3", attributes: { page: "12" } },
					{ id: "article-2" },
				]}
			/>,
		);
		expect(screen.getByText("2 references")).toBeDefined();
	});

	it("counts a nested Reference too — a child is as real as a root", () => {
		render(
			<ReferenceCell
				field={makeField()}
				value={[
					{
						id: "article-1",
						children: [{ id: "article-2", children: [{ id: "article-3" }] }],
					},
					{ id: "article-4" },
				]}
			/>,
		);
		expect(screen.getByText("4 references")).toBeDefined();
	});

	it("renders an empty cell for an empty list", () => {
		render(<ReferenceCell field={makeField()} value={[]} />);
		expect(screen.getByText("—")).toBeDefined();
	});

	it("renders an empty cell for null", () => {
		render(<ReferenceCell field={makeField()} value={null} />);
		expect(screen.getByText("—")).toBeDefined();
	});

	it("renders an empty cell for a value that is not a list of References", () => {
		// Form data is only as well-formed as whatever produced it, so a cell
		// must not render "[object Object]" — or throw — on a stale shape.
		render(<ReferenceCell field={makeField()} value="single-ref" />);
		expect(screen.getByText("—")).toBeDefined();
	});

	it("ignores entries that are not References", () => {
		render(
			<ReferenceCell
				field={makeField()}
				value={[{ id: "article-1" }, "loose-id", null]}
			/>,
		);
		expect(screen.getByText("1 reference")).toBeDefined();
	});

	it("counts inside a provider that has no reference Adapter", () => {
		render(
			<FieldKitProvider plugins={[]}>
				<ReferenceCell field={makeField()} value={[{ id: "article-1" }]} />
			</FieldKitProvider>,
		);
		expect(screen.getByText("1 reference")).toBeDefined();
	});
});

describe("ReferenceCell with the reference Adapter's fetch", () => {
	function renderInTable(
		value: unknown,
		reference: FieldKitAdapters["reference"],
		onError?: (error: Error, fieldId: string) => void,
	) {
		return render(
			<ChakraProvider value={defaultSystem}>
				<FieldKitProvider
					plugins={builtInFieldTypes}
					adapters={{ reference }}
					onError={onError}
				>
					<SpecDataTable
						schema={[makeField()]}
						data={[{ test: value }]}
						plugins={builtInFieldTypes}
					/>
				</FieldKitProvider>
			</ChakraProvider>,
		);
	}

	it("names one Reference in a SpecDataTable", async () => {
		renderInTable([{ id: "article-1" }], createFakeReferenceAdapter());
		expect(await screen.findByText("Cats of the world")).toBeInTheDocument();
		expect(screen.queryByText("1 reference")).not.toBeInTheDocument();
	});

	it("links that name to hrefFor's href", async () => {
		renderInTable([{ id: "article-1" }], {
			...createFakeReferenceAdapter(),
			hrefFor: (id) => `/contents/${id}`,
		});
		const link = await screen.findByRole("link", { name: "Cats of the world" });
		expect(link).toHaveAttribute("href", "/contents/article-1");
	});

	it("names it as plain text where hrefFor answers none", async () => {
		renderInTable([{ id: "article-1" }], {
			...createFakeReferenceAdapter(),
			hrefFor: () => null,
		});
		await screen.findByText("Cats of the world");
		expect(screen.queryByRole("link")).not.toBeInTheDocument();
	});

	it("shows a root with one child as a count of two, as a button", async () => {
		renderInTable(
			[{ id: "article-1", children: [{ id: "article-2" }] }],
			createFakeReferenceAdapter(),
		);
		expect(
			await screen.findByRole("button", { name: "2 references" }),
		).toBeInTheDocument();
		expect(screen.queryByText("Cats of the world")).not.toBeInTheDocument();
	});

	it("shows the empty cell for no References, and asks for nothing", async () => {
		const adapter = createFakeReferenceAdapter();
		renderInTable([], adapter);
		expect(screen.getByText("—")).toBeInTheDocument();
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(adapter.fetches).toHaveLength(0);
	});

	it("shows the empty cell for a malformed value", () => {
		renderInTable({ id: "article-1" }, createFakeReferenceAdapter());
		expect(screen.getByText("—")).toBeInTheDocument();
	});

	it("counts while fetch is pending", async () => {
		const adapter = createFakeReferenceAdapter({ holdFetch: true });
		renderInTable([{ id: "article-1" }], adapter);
		expect(screen.getByText("1 reference")).toBeInTheDocument();
		await waitFor(() => expect(adapter.fetches).toEqual([["article-1"]]));
		expect(screen.getByText("1 reference")).toBeInTheDocument();
		adapter.releaseFetches();
		expect(await screen.findByText("Cats of the world")).toBeInTheDocument();
	});

	it("shows an id fetch leaves out as the id itself", async () => {
		renderInTable([{ id: "gone-1" }], createFakeReferenceAdapter());
		expect(await screen.findByText("gone-1")).toBeInTheDocument();
	});

	it("reports a failed fetch on onError for the column's Field, and shows the id", async () => {
		const onError = vi.fn();
		renderInTable(
			[{ id: "article-1" }],
			createFakeReferenceAdapter({ failFetch: new Error("down") }),
			onError,
		);
		expect(await screen.findByText("article-1")).toBeInTheDocument();
		expect(onError).toHaveBeenCalledTimes(1);
		expect(onError.mock.calls[0][1]).toBe("test");
	});

	it("asks for each distinct id once", async () => {
		const adapter = createFakeReferenceAdapter();
		renderInTable(
			[{ id: "article-1" }, { id: "article-1" }, { id: "article-2" }],
			adapter,
		);
		await screen.findByRole("button", { name: "3 references" });
		await waitFor(() => expect(adapter.fetches).toHaveLength(1));
		expect(adapter.fetches[0]).toEqual(["article-1", "article-2"]);
	});
});
