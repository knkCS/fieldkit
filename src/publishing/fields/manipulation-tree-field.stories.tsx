import { Box } from "@chakra-ui/react";
import type { Meta, StoryObj } from "@storybook/react";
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

function Form({
	value,
	mode,
	toc,
}: {
	value: ManipulationNode[];
	mode: "edit" | "read";
	toc: boolean;
}) {
	const methods = useForm({ defaultValues: { composition: value } });
	return (
		<FieldKitProvider
			plugins={plugins}
			adapters={{
				reference: toc ? withToc() : createFakeReferenceAdapter(),
			}}
		>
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
