import { Box } from "@chakra-ui/react";
import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import { FormProvider, useForm } from "react-hook-form";
import type { FieldKitAdapters, TocNode } from "../../renderer/adapters";
import { FieldKitProvider } from "../../renderer/provider";
import { SpecForm } from "../../renderer/spec-form/spec-form";
import { builtInFieldTypes } from "../../schema/field-types";
import type { Field } from "../../schema/types";
import { createFakeReferenceAdapter } from "../../test/fake-reference-adapter";
import { publishingFieldTypes } from "..";
import type { ManipulationNode } from "../field-types/manipulation-tree";

const plugins = [...builtInFieldTypes, ...publishingFieldTypes];

const title: Field = {
	field_type: "manipulation_tree",
	config: {
		name: "Composition",
		api_accessor: "composition",
		required: false,
		instructions: "The laws this Title holds, and what it does with them",
	},
	settings: {
		blueprints: [{ blueprint: "article" }],
		pin_mode: "release",
		replacement_blueprints: ["author"],
	},
	children: null,
	system: false,
};

const composition: ManipulationNode[] = [
	{
		_id: "n1",
		id: "article-1",
		intent: "include",
		pin: "article-1-r2",
		children: [
			{
				_id: "n2",
				id: "article-2",
				intent: "exclude",
				mode: "itemOnly",
				origin: "toc",
				pin: "article-2-r1",
			},
			{ _id: "n3", id: "article-3", intent: "include", origin: "toc" },
			{
				_id: "n4",
				id: "author-1",
				intent: "annotate",
				origin: "manual",
				pin: "author-1-r1",
			},
		],
	},
	{
		_id: "n5",
		id: "author-2",
		intent: "replace",
		with: { id: "author-1" },
		pin: "author-2-r2",
	},
];

/** A host that expands a Content into two paragraphs, the second a Gap,
 * renders a replacement's preview as an NA-Vermerk would read, and finds
 * every first Release outdated by a third. */
function withToc(): NonNullable<FieldKitAdapters["reference"]> {
	return {
		...createFakeReferenceAdapter(),
		toc: async (contentId: string): Promise<TocNode> => ({
			id: contentId,
			pin: `${contentId}-r2`,
			children: [{ id: "author-1", pin: "author-1-r1" }, { id: "author-2" }],
		}),
		previewReplacement: async ({ covers }) =>
			`${covers.map((each) => each.id).join(", ")}: (weggefallen)`,
		outdatedPins: async (targets) =>
			targets
				.filter((target) => target.pin.endsWith("-r1"))
				.map((target) => ({
					...target,
					proposed: target.pin.replace(/-r1$/, "-r3"),
				})),
	};
}

/** A law's table of contents as the host read it when the law was added,
 * and as it reads it after a new Release: "Grace Hopper" (left out) gone,
 * "Catalogues explained" new, "Ada Lovelace" moved up out of "Dogs of the
 * world", which is re-pinned, as is the law itself. */
const firstToc: TocNode = {
	id: "article-1",
	pin: "article-1-r1",
	children: [
		{
			id: "article-2",
			pin: "article-2-r1",
			children: [{ id: "author-1", pin: "author-1-r1" }],
		},
		{ id: "author-2", pin: "author-2-r1" },
	],
};

const changedToc: TocNode = {
	id: "article-1",
	pin: "article-1-r2",
	children: [
		{ id: "article-3", pin: "article-3-r1" },
		{ id: "article-2", pin: "article-2-r2" },
		{ id: "author-1", pin: "author-1-r1" },
	],
};

/** The Title as `firstToc` expanded it, with "Grace Hopper" left out since,
 * so the diff has a manipulation losing its target too. */
const expandedOnce: ManipulationNode[] = [
	{
		_id: "law",
		id: "article-1",
		intent: "include",
		pin: "article-1-r1",
		children: [
			{
				_id: "dogs",
				id: "article-2",
				intent: "include",
				origin: "toc",
				pin: "article-2-r1",
				children: [
					{
						_id: "ada",
						id: "author-1",
						intent: "include",
						origin: "toc",
						pin: "author-1-r1",
					},
				],
			},
			{
				_id: "grace",
				id: "author-2",
				intent: "exclude",
				mode: "itemWithChildren",
				origin: "toc",
				pin: "author-2-r1",
			},
		],
	},
];

/**
 * A host whose `toc` answers `firstToc` on a Content's first call and
 * `changedToc` on every call after, as if a new Release came out in between.
 * `readBefore` names the Contents whose first call already happened — when
 * the stored value was expanded — so the story's first "Re-read table of
 * contents" is the second call and shows a difference.
 */
function withChangingToc(
	readBefore: readonly string[],
): NonNullable<FieldKitAdapters["reference"]> {
	const calls = new Map(readBefore.map((id) => [id, 1]));
	return {
		...createFakeReferenceAdapter(),
		toc: async (contentId: string): Promise<TocNode> => {
			const call = (calls.get(contentId) ?? 0) + 1;
			calls.set(contentId, call);
			if (contentId !== "article-1") return { id: contentId };
			return call === 1 ? firstToc : changedToc;
		},
	};
}

function Form({
	value,
	mode,
	toc,
}: {
	value: ManipulationNode[];
	mode: "edit" | "read";
	/** `changing`: the table of contents changes after its first read. */
	toc: boolean | "changing";
}) {
	// Made once per mount, so the changing `toc` keeps its count while the
	// story is open.
	const [reference] = useState(() =>
		toc === "changing"
			? withChangingToc(value.map((root) => root.id))
			: toc
				? withToc()
				: createFakeReferenceAdapter(),
	);
	const methods = useForm({ defaultValues: { composition: value } });
	return (
		<FieldKitProvider plugins={plugins} adapters={{ reference }}>
			<FormProvider {...methods}>
				<Box maxW="2xl">
					<SpecForm
						schema={[title]}
						mode={mode}
						values={{ composition: value }}
					/>
				</Box>
			</FormProvider>
		</FieldKitProvider>
	);
}

const meta = {
	title: "Publishing/Manipulation Tree",
	component: Form,
	parameters: { layout: "padded" },
} satisfies Meta<typeof Form>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A Title holding one law with its marks, and a replaced Content. */
export const Edit: Story = {
	args: { value: composition, mode: "edit", toc: true },
};

/** Adding a Content expands its table of contents through `toc`. */
export const EmptyWithToc: Story = {
	args: { value: [], mode: "edit", toc: true },
};

/** Without `toc`, an added Content arrives as one node. */
export const EmptyWithoutToc: Story = {
	args: { value: [], mode: "edit", toc: false },
};

/** The same tree in read mode: every mark, no action. */
export const Read: Story = {
	args: { value: composition, mode: "read", toc: true },
};

/**
 * Re-Expansion: open "Cats of the world"'s actions and choose "Re-read table
 * of contents" (or the toolbar's "Re-read all tables of contents"). The law's
 * table of contents has changed since it was expanded, so the dialog lists a
 * new, a removed, a moved and two re-pinned nodes, and the left-out node losing
 * its target; Cancel leaves the tree, Apply takes the new one.
 */
export const Reexpand: Story = {
	args: { value: expandedOnce, mode: "edit", toc: "changing" },
};
