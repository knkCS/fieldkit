import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { Field } from "../../types";
import { validateSpec } from "../../validate-spec";
import { validateValue } from "../../validate-value";
import { specToZodSchema } from "../../zod-builder";
import type { BlockDefinition, BlocksSettings } from "../blocks";
import { blocksPlugin } from "../blocks";
import { builtInFieldTypes } from "../index";

function createField(
	overrides: Partial<Field<BlocksSettings>> = {},
): Field<BlocksSettings> {
	return {
		field_type: "blocks",
		config: {
			name: "Content",
			api_accessor: "content",
			required: false,
			instructions: "",
		},
		settings: { allowed_blocks: [] },
		children: null,
		system: false,
		...overrides,
	};
}

describe("blocksPlugin", () => {
	it("should have correct metadata", () => {
		expect(blocksPlugin.id).toBe("blocks");
		expect(blocksPlugin.category).toBe("structural");
	});

	it("should generate array of objects with _type field", () => {
		const field: Field<BlocksSettings> = {
			field_type: "blocks",
			config: {
				name: "Content",
				api_accessor: "content",
				required: false,
				instructions: "",
			},
			settings: {
				allowed_blocks: [
					{ type: "hero", name: "Hero", fields: [] },
					{ type: "text", name: "Text Block", fields: [] },
				],
			},
			children: null,
			system: false,
		};
		const zodType = blocksPlugin.toZodType(field);
		expect(zodType.safeParse([]).success).toBe(true);
		expect(
			zodType.safeParse([{ _id: "r1", _type: "hero", title: "Hello" }]).success,
		).toBe(true);
		expect(zodType.safeParse([{ _id: "r2", _type: "text" }]).success).toBe(
			true,
		);
		expect(zodType.safeParse("not an array").success).toBe(false);
	});

	it("should accept objects with _type and additional properties", () => {
		const field: Field<BlocksSettings> = {
			field_type: "blocks",
			config: {
				name: "Content",
				api_accessor: "content",
				required: false,
				instructions: "",
			},
			settings: { allowed_blocks: [] },
			children: null,
			system: false,
		};
		const zodType = blocksPlugin.toZodType(field);
		expect(
			zodType.safeParse([
				{ _id: "r3", _type: "hero", heading: "test", image: "/img.png" },
			]).success,
		).toBe(true);
	});

	it("should validate _type against allowed_blocks when defined", () => {
		const field = createField({
			settings: {
				allowed_blocks: [
					{ type: "text", name: "Text", fields: [] },
					{ type: "image", name: "Image", fields: [] },
				],
			},
		});
		const zodType = blocksPlugin.toZodType(field);
		const schema = z.object({ blocks: zodType });

		// Valid block types
		expect(
			schema.safeParse({
				blocks: [
					{ _id: "r4", _type: "text" },
					{ _id: "r5", _type: "image" },
				],
			}).success,
		).toBe(true);

		// Invalid block type
		expect(
			schema.safeParse({ blocks: [{ _id: "r6", _type: "video" }] }).success,
		).toBe(false);
	});

	describe("per-block-type validation", () => {
		/** One field as a block type declares it, in `allowed_blocks[].fields`. */
		const blockField = (accessor: string, required: boolean): Field => ({
			field_type: "text",
			config: {
				name: accessor,
				api_accessor: accessor,
				required,
				instructions: "",
			},
			settings: null,
			children: null,
			system: false,
		});

		const schema = (allowed_blocks: BlockDefinition[]) =>
			specToZodSchema(
				[createField({ settings: { allowed_blocks } })],
				builtInFieldTypes,
			);

		it("blocks submit on a required field in one block, and says which block", () => {
			const parsed = schema([
				{
					type: "heading",
					name: "Heading",
					fields: [blockField("title", true)],
				},
				{ type: "text", name: "Text", fields: [] },
			]).safeParse({
				content: [
					{ _id: "r7", _type: "heading", title: "Chapter one" },
					{ _id: "r8", _type: "heading", title: "" },
				],
			});

			expect(parsed.success).toBe(false);
			// The path NestedItemFields registers the block's field under.
			expect(parsed.error?.issues[0].path).toEqual(["content", 1, "title"]);
		});

		it("validates the sole block type's fields too", () => {
			// The literal branch, taken because discriminatedUnion needs 2+ —
			// it composes on the same terms as the union's branches.
			const sole = schema([
				{
					type: "heading",
					name: "Heading",
					fields: [blockField("title", true)],
				},
			]);

			expect(
				sole.safeParse({
					content: [{ _id: "r9", _type: "heading", title: "" }],
				}).success,
			).toBe(false);
			expect(
				sole.safeParse({
					content: [{ _id: "r10", _type: "heading", title: "Chapter one" }],
				}).success,
			).toBe(true);
		});

		it("only asks of a block what its own type declares", () => {
			// The required `title` belongs to `heading`; a `text` block is not
			// missing it.
			const parsed = schema([
				{
					type: "heading",
					name: "Heading",
					fields: [blockField("title", true)],
				},
				{ type: "text", name: "Text", fields: [blockField("body", false)] },
			]).safeParse({ content: [{ _id: "r11", _type: "text" }] });

			expect(parsed.success).toBe(true);
		});

		it("lets an optional field in a block stay empty", () => {
			expect(
				schema([
					{ type: "text", name: "Text", fields: [blockField("body", false)] },
					{ type: "rule", name: "Rule", fields: [] },
				]).safeParse({ content: [{ _id: "r12", _type: "text", body: "" }] })
					.success,
			).toBe(true);
		});

		it("keeps keys the block type doesn't declare", () => {
			// A stored block carries more than the type edits — a backend id, most
			// obviously. Validation arriving is no reason to prune them (ADR-0007).
			const parsed = schema([
				{
					type: "heading",
					name: "Heading",
					fields: [blockField("title", false)],
				},
				{ type: "text", name: "Text", fields: [] },
			]).safeParse({
				content: [
					{ _id: "r13", _type: "heading", title: "Chapter one", id: 7 },
				],
			});

			expect(parsed.data).toEqual({
				content: [
					{ _id: "r13", _type: "heading", title: "Chapter one", id: 7 },
				],
			});
		});

		it("stays opaque where no types are allowed at all", () => {
			// The branch that returns before any composing. Covered here through
			// the Schema path, not just through a bare toZodType call.
			expect(
				schema([]).safeParse({
					content: [{ _id: "r15", _type: "anything", body: 1 }],
				}).success,
			).toBe(true);
		});

		it("stays an opaque block where the type declares no fields", () => {
			expect(
				schema([
					{ type: "rule", name: "Rule", fields: [] },
					{ type: "text", name: "Text", fields: [] },
				]).safeParse({ content: [{ _id: "r16", _type: "rule", anything: 1 }] })
					.success,
			).toBe(true);
		});

		it("keeps _type the discriminator against a field declaring that accessor", () => {
			// `BlocksField.addBlock` writes `_type` last for the same reason: it
			// decides which fields render, so a declared field must not be able to
			// overwrite it — in the value or in the shape.
			const declared = schema([
				{
					type: "heading",
					name: "Heading",
					fields: [blockField("_type", false)],
				},
				{ type: "text", name: "Text", fields: [] },
			]);

			expect(
				declared.safeParse({ content: [{ _id: "r17", _type: "heading" }] })
					.success,
			).toBe(true);
			expect(
				declared.safeParse({ content: [{ _id: "r18", _type: "other" }] })
					.success,
			).toBe(false);
		});

		it("stays opaque when called without a composer", () => {
			// `toZodType` is public API and a Consumer may call it with a Field
			// alone (plugin.ts). Without the composer there is nothing to compose
			// with, so the block keeps the passthrough record it always had.
			const zodType = blocksPlugin.toZodType(
				createField({
					settings: {
						allowed_blocks: [
							{
								type: "heading",
								name: "Heading",
								fields: [blockField("title", true)],
							},
							{ type: "text", name: "Text", fields: [] },
						],
					},
				}),
			);

			expect(
				zodType.safeParse([{ _id: "r19", _type: "heading" }]).success,
			).toBe(true);
		});
	});

	it("should handle single allowed_block without discriminatedUnion", () => {
		const field = createField({
			settings: {
				allowed_blocks: [{ type: "text", name: "Text", fields: [] }],
			},
		});
		const zodType = blocksPlugin.toZodType(field);
		const schema = z.object({ blocks: zodType });

		expect(
			schema.safeParse({ blocks: [{ _id: "r20", _type: "text" }] }).success,
		).toBe(true);
		expect(
			schema.safeParse({ blocks: [{ _id: "r21", _type: "video" }] }).success,
		).toBe(false);
	});
});

describe("blocks caps: min_items and max_items (ADR-0032)", () => {
	const plugins = new Map(builtInFieldTypes.map((p) => [p.id, p]));

	it("accepts both as settings, and refuses a negative one", () => {
		const capped = createField({
			settings: { allowed_blocks: [], min_items: 1, max_items: 1 },
		});
		expect(validateSpec([capped], plugins).fieldErrors).toEqual([]);
		const negative = createField({
			settings: { allowed_blocks: [], min_items: -1 },
		});
		expect(
			validateSpec([negative], plugins).fieldErrors.map((e) => [
				e.code,
				e.path,
			]),
		).toEqual([["invalid_setting", "/content/settings/min_items"]]);
	});

	it("reports fewer Blocks than min_items as too_small and more than max_items as too_many_items", () => {
		const capped = createField({
			settings: {
				allowed_blocks: [{ type: "quote", name: "Quote", fields: [] }],
				min_items: 2,
				max_items: 3,
			},
		});
		const blocks = (n: number) =>
			Array.from({ length: n }, (_, i) => ({ _id: `b${i}`, _type: "quote" }));
		const validate = (n: number) =>
			validateValue([capped], { content: blocks(n) }, builtInFieldTypes);
		expect(validate(1)).toEqual([{ path: "/content", code: "too_small" }]);
		expect(validate(2)).toEqual([]);
		expect(validate(3)).toEqual([]);
		expect(validate(4)).toEqual([
			{ path: "/content", code: "too_many_items" },
		]);
	});

	it("caps Blocks of any shape, with no Block Types declared", () => {
		const schema = blocksPlugin.toZodType(
			createField({ settings: { allowed_blocks: [], max_items: 1 } }),
		);
		const issues = schema.safeParse([
			{ _id: "a", _type: "x" },
			{ _id: "b", _type: "y" },
		]);
		expect(issues.success).toBe(false);
		expect(issues.error?.issues[0]).toMatchObject({
			code: "too_big",
			maximum: 1,
		});
	});
});
