// src/editor/__tests__/blocks-settings.test.tsx
//
// cap-the-blocks-of-a-field:AC4 — a Blocks Field's Type settings offer
// `min_items` and `max_items`, as a Group's do (ADR-0032). Neither type has a
// settingsComponent: both are edited by the form generated from their
// settingsSchema, so the caps reach the panel the same way for both.
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { builtInFieldTypes } from "../../schema/field-types";
import type { Field, Schema } from "../../schema/types";
import { DEFAULT_EDITOR_LABELS, SpecEditor } from "../spec-editor";
import { EditorWrap } from "./editor-helpers";

function container(field_type: "blocks" | "group"): Field {
	return {
		field_type,
		config: {
			name: "Parts",
			api_accessor: "parts",
			required: false,
			instructions: "",
		},
		settings: field_type === "blocks" ? { allowed_blocks: [] } : {},
		children: field_type === "group" ? [] : null,
		system: false,
	};
}

describe("a Blocks Field's Type settings", () => {
	for (const type of ["blocks", "group"] as const) {
		it(`offer min_items and max_items for ${type}, and save them`, async () => {
			const user = userEvent.setup();
			const onCommit = vi.fn();
			render(
				<EditorWrap plugins={builtInFieldTypes}>
					<SpecEditor
						schema={[container(type)]}
						onCommit={onCommit}
						plugins={builtInFieldTypes}
					/>
				</EditorWrap>,
			);

			await user.click(screen.getByTestId("shell-parts"));
			await user.click(screen.getByRole("tab", { name: "Type settings" }));

			await user.type(screen.getByLabelText("Min items"), "1");
			await user.type(screen.getByLabelText("Max items"), "1");

			await act(async () => {
				fireEvent.click(
					screen.getByRole("button", { name: DEFAULT_EDITOR_LABELS.save }),
				);
			});
			expect(onCommit).toHaveBeenCalledTimes(1);
			const committed = onCommit.mock.calls[0][0] as Schema;
			expect(committed[0].settings).toMatchObject({
				min_items: 1,
				max_items: 1,
			});
		});
	}
});
