import { describe, expect, it } from "vitest";
import { builtInFieldTypes } from "../../schema/field-types";
import type { Field } from "../../schema/types";
import { templateRoots } from "../template-roots";

function field(
	field_type: string,
	api_accessor: string,
	name: string,
	children?: Field[],
): Field {
	return {
		field_type,
		config: { name, api_accessor, required: false, instructions: "" },
		settings: field_type === "computed_text" ? { template: "{{.title}}" } : {},
		children,
		system: false,
	};
}

describe("templateRoots", () => {
	it("offers top-level Fields bare and paths through single-record containers", () => {
		const spec: Field[] = [
			field("section", "general", "General"),
			field("text", "title", "Titel"),
			field("date", "issued", "Datum"),
			field("computed_text", "name", "Name"),
			field("checkboxes", "tags", "Schlagworte"),
			field("list", "aliases", "Aliasse"),
			{ ...field("select", "kinds", "Arten"), settings: { multiple: true } },
			field("select", "court", "Gericht"),
			field("fieldset", "meta", "Meta", [
				field("text", "author", "Autor"),
				field("computed_text", "inner", "Inner"),
				field("fieldset", "pub", "Verlag", [field("number", "year", "Jahr")]),
				field("group", "notes", "Notizen", [field("text", "note", "Notiz")]),
			]),
			field("group", "rows", "Zeilen", [field("text", "cell", "Zelle")]),
			field("blocks", "body", "Inhalt"),
			field("virtual_table", "table", "Tabelle", [field("text", "c", "C")]),
		];

		expect(templateRoots(spec, builtInFieldTypes)).toEqual([
			{ key: "title", label: "Titel", allowBareUse: true },
			{ key: "issued", label: "Datum", allowBareUse: true },
			{ key: "court", label: "Gericht", allowBareUse: true },
			{
				key: "meta",
				label: "Meta",
				fields: [
					{ accessor: "author", label: "Autor" },
					{ accessor: "pub.year", label: "Verlag · Jahr" },
				],
			},
		]);
	});

	it("leaves out a container with nothing to offer and an Accessor no template can name", () => {
		const spec: Field[] = [
			field("fieldset", "empty", "Leer"),
			field("text", "not-an-ident", "Kaputt"),
		];
		expect(templateRoots(spec, builtInFieldTypes)).toEqual([]);
	});
});
