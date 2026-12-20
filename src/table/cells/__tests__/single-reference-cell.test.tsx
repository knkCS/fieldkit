import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import {
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { FieldKitAdapters } from "../../../renderer/adapters";
import { FieldKitProvider } from "../../../renderer/provider";
import { builtInFieldTypes } from "../../../schema/field-types";
import type { SingleReferenceSettings } from "../../../schema/field-types/single-reference";
import type { Field } from "../../../schema/types";
import { createFakeReferenceAdapter } from "../../../test/fake-reference-adapter";
import { SpecDataTable } from "../../spec-data-table";
import { SingleReferenceCell } from "../single-reference-cell";

const field: Field<SingleReferenceSettings> = {
	field_type: "single_reference",
	config: {
		name: "Primary article",
		api_accessor: "primary_article",
		required: false,
		instructions: "",
	},
	settings: { blueprints: ["article"] },
	system: false,
};

describe("SingleReferenceCell without a reference Adapter", () => {
	// Without an Adapter there is nothing to name the Content with, and an id
	// is not a name. It counts, exactly as the tree Reference Field's cell
	// does, so the two read the same in one table.
	it("counts the Reference rather than showing its id", () => {
		render(<SingleReferenceCell field={field} value={{ id: "article-1" }} />);
		expect(screen.getByText("1 reference")).toBeInTheDocument();
		expect(screen.queryByText("article-1")).not.toBeInTheDocument();
	});

	it("renders the empty-cell dash for no Reference", () => {
		render(<SingleReferenceCell field={field} value={null} />);
		expect(screen.getByText("—")).toBeInTheDocument();
	});

	it("renders the empty-cell dash for a value that is not a Reference", () => {
		render(<SingleReferenceCell field={field} value={["article-1"]} />);
		expect(screen.getByText("—")).toBeInTheDocument();
	});

	it("counts inside a provider that has no reference Adapter", () => {
		render(
			<FieldKitProvider plugins={[]}>
				<SingleReferenceCell field={field} value={{ id: "article-1" }} />
			</FieldKitProvider>,
		);
		expect(screen.getByText("1 reference")).toBeInTheDocument();
	});
});

describe("SingleReferenceCell with the reference Adapter's fetch", () => {
	function renderInTable(
		rows: Record<string, unknown>[],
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
						schema={[field]}
						data={rows}
						plugins={builtInFieldTypes}
					/>
				</FieldKitProvider>
			</ChakraProvider>,
		);
	}

	it("names the referenced Content in a SpecDataTable", async () => {
		renderInTable(
			[{ primary_article: { id: "article-1" } }],
			createFakeReferenceAdapter(),
		);
		expect(await screen.findByText("Cats of the world")).toBeInTheDocument();
		expect(screen.queryByText("1 reference")).not.toBeInTheDocument();
	});

	it("shows the empty cell for an unset value, and asks for nothing", async () => {
		const adapter = createFakeReferenceAdapter();
		renderInTable([{ primary_article: null }], adapter);
		expect(screen.getByText("—")).toBeInTheDocument();
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(adapter.fetches).toHaveLength(0);
	});

	it("shows the empty cell for a malformed value, and never throws", () => {
		renderInTable(
			[{ primary_article: ["article-1"] }, { primary_article: 42 }],
			createFakeReferenceAdapter(),
		);
		expect(screen.getAllByText("—")).toHaveLength(2);
	});

	it("leaves a click on a plain name to the row", async () => {
		const onRowClick = vi.fn();
		render(
			<ChakraProvider value={defaultSystem}>
				<FieldKitProvider
					plugins={builtInFieldTypes}
					adapters={{ reference: createFakeReferenceAdapter() }}
				>
					<SpecDataTable
						schema={[field]}
						data={[{ primary_article: { id: "article-1" } }]}
						plugins={builtInFieldTypes}
						onRowClick={onRowClick}
					/>
				</FieldKitProvider>
			</ChakraProvider>,
		);
		fireEvent.click(await screen.findByText("Cats of the world"));
		expect(onRowClick).toHaveBeenCalledTimes(1);
	});

	it("links the name to the href hrefFor answers", async () => {
		const adapter = createFakeReferenceAdapter();
		renderInTable([{ primary_article: { id: "article-1" } }], {
			...adapter,
			hrefFor: (id) => `/contents/${id}`,
		});
		const link = await screen.findByRole("link", { name: "Cats of the world" });
		expect(link).toHaveAttribute("href", "/contents/article-1");
	});

	it("names it as plain text without hrefFor", async () => {
		renderInTable(
			[{ primary_article: { id: "article-1" } }],
			createFakeReferenceAdapter(),
		);
		await screen.findByText("Cats of the world");
		expect(screen.queryByRole("link")).not.toBeInTheDocument();
	});

	it("counts while fetch is pending", async () => {
		const adapter = createFakeReferenceAdapter({ holdFetch: true });
		renderInTable([{ primary_article: { id: "article-1" } }], adapter);
		expect(screen.getByText("1 reference")).toBeInTheDocument();
		await waitFor(() => expect(adapter.fetches).toEqual([["article-1"]]));
		expect(screen.getByText("1 reference")).toBeInTheDocument();
		adapter.releaseFetches();
		expect(await screen.findByText("Cats of the world")).toBeInTheDocument();
	});

	it("shows an id fetch leaves out as the id itself", async () => {
		renderInTable(
			[{ primary_article: { id: "gone-1" } }],
			createFakeReferenceAdapter(),
		);
		expect(await screen.findByText("gone-1")).toBeInTheDocument();
	});

	it("reports a failed fetch on onError, for the column's Field, and shows the id", async () => {
		const onError = vi.fn();
		renderInTable(
			[{ primary_article: { id: "article-1" } }],
			createFakeReferenceAdapter({ failFetch: new Error("down") }),
			onError,
		);
		expect(await screen.findByText("article-1")).toBeInTheDocument();
		expect(onError).toHaveBeenCalledTimes(1);
		expect(onError.mock.calls[0][0]).toBeInstanceOf(Error);
		expect(onError.mock.calls[0][1]).toBe("primary_article");
	});

	it("names each row's own Content", async () => {
		renderInTable(
			[
				{ primary_article: { id: "article-1" } },
				{ primary_article: { id: "article-2" } },
			],
			createFakeReferenceAdapter(),
		);
		const rows = await screen.findAllByRole("row");
		await waitFor(() =>
			expect(
				within(rows[1]).getByText("Cats of the world"),
			).toBeInTheDocument(),
		);
		expect(within(rows[2]).getByText("Dogs of the world")).toBeInTheDocument();
	});
});
