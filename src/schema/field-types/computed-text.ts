import { Braces } from "lucide-react";
import { z } from "zod";
import { ComputedTextSettingsEditor } from "../../editor/field-settings/computed-text-settings";
import { ComputedTextField } from "../../renderer/fields/computed-text-field";
import { COMPUTED_TEXT } from "../computed";
import type { FieldTypePlugin } from "../plugin";
import { stringText } from "../value-text";

/**
 * `computed_text`'s one setting, `template`: a Go `text/template` source,
 * rendered over the Content's own data with the helpers `plain`, `label`,
 * `date` and `join` (ADR-0034).
 */
export interface ComputedTextSettings {
	template?: string;
}

/**
 * `computed_text` — the Template Text (ADR-0034): a string the server renders
 * from the template in its settings over the Content's own data, on every save
 * (Go's `Compute`). Nothing in TS renders it, and nobody types it in.
 *
 * It is hidden and read-only by its type (`isComputedField`): its
 * `fieldComponent` renders nothing and is never reached, since
 * `FieldComponent`, read mode and the table skip the Field before asking the
 * plugin. So it has no cell, no read component, and no story or MDX page of
 * a control: there is nothing to show. It is never required, whatever `config.required` says: a template
 * that cannot render stores Unset, and that must not refuse the save.
 *
 * Its text is its value, so a Content is found by the name it composes. A
 * `template` is required and non-empty — the one rule TS checks; whether it
 * parses and what it may read are Go's `ValidateSpec`'s, since no Go-template
 * parser exists in TS (ADR-0034, departing from ADR-0018).
 *
 * At the root only: `.` in a template is always the Content's own data.
 */
export const computedTextPlugin: FieldTypePlugin<ComputedTextSettings> = {
	id: COMPUTED_TEXT,
	name: "Template text",
	description: "A text composed from other fields by a template",
	icon: Braces,
	category: "text",

	fieldComponent: ComputedTextField,
	// A text area; `@knkcs/fieldkit/template` swaps in knkeditor's chip editor.
	settingsComponent: ComputedTextSettingsEditor,

	toZodType() {
		// Never `.min(1)`: never required (see above).
		return z.string();
	},

	// `template` is the one key not optional: a Template Text without one
	// renders nothing, ever. An empty one is Unset, so it is missing too.
	settingsSchema: z
		.object({
			template: z.string().min(1),
		})
		.strict(),

	catalogue: { since: "0.18.0", hasText: true, pins: [] },
	text: stringText,

	// No default template: one guessed would render a wrong name unnoticed.

	consumers: ["blueprint"],
	positions: ["root"],
};
