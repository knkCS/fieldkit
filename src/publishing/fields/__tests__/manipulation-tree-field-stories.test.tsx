import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { composeStory } from "@storybook/react";
import {
	cleanup,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import meta, { Reexpand } from "../manipulation-tree-field.stories";

afterEach(cleanup);

/** The story is the place a reviewer sees Re-Expansion by hand; this keeps
 * it showing what it claims to: every section of the diff filled.
 *
 * 60s, not the gate's 30s: the test renders the whole SpecForm, opens a menu
 * and waits for the dialog. It took 23s on a quiet machine and ran past 30s
 * twice under load (knkCS/fieldkit#525), so 30s added to the gate's
 * load-sensitive failures. */
describe("the Reexpand story", { timeout: 60_000 }, () => {
	it("opens the diff with new, removed, moved and re-pinned entries", async () => {
		const Story = composeStory(Reexpand, meta);
		const user = userEvent.setup();
		render(
			<ChakraProvider value={defaultSystem}>
				<Story />
			</ChakraProvider>,
		);
		await screen.findByText("Ada Lovelace");
		await user.click(
			screen.getByRole("button", { name: "Actions for Cats of the world" }),
		);
		await user.click(
			await screen.findByRole("menuitem", {
				name: "Re-read table of contents",
			}),
		);
		const dialog = await screen.findByRole("dialog");
		await within(dialog).findByTestId("manipulation-reexpand-diff");
		const section = (kind: string) =>
			within(dialog).getByTestId(`reexpand-${kind}`).textContent;
		await waitFor(() =>
			expect(section("added")).toContain("Catalogues explained"),
		);
		expect(section("removed")).toContain("Grace Hopper");
		expect(section("moved")).toContain("Ada Lovelace");
		expect(section("repinned")).toContain("article-2-r1 → article-2-r2");
		expect(section("lost")).toContain("Grace Hopper");
	});
});
