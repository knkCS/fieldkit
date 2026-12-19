// @knkcs/fieldkit/template — knkeditor's template field editor for the
// Template Text (`computed_text`, ADR-0034).
//
// Opt-in, as `/rich-text` is (ADR-0026): nothing else in fieldkit imports it,
// so only a Consumer who imports this subpath needs its peer,
// `@knkcms/knkeditor-extension-template-field` (and what that declares:
// knkeditor's core and autocomplete, TipTap). Without it, the core package
// edits a Template Text's `template` in a plain text area.
//
// A Consumer opts in by passing `knkTemplateTextPlugin` in place of the
// built-in `computed_text` plugin among the plugins, or by spreading it
// itself: `{ ...computedTextPlugin, settingsComponent: Mine }`.

import { computedTextPlugin } from "../schema/field-types/computed-text";
import type { FieldTypePlugin } from "../schema/plugin";
import { TemplateTextSettingsEditor } from "./template-text-settings";

export { templateRoots } from "./template-roots";
export {
	TemplateTextSettingsEditor,
	type TemplateTextSettingsEditorProps,
} from "./template-text-settings";

/** The built-in `computed_text` plugin with knkeditor's template field editor
 * as its settings component. Everything else is the built-in plugin's, so the
 * Catalogue, the Zod type and the hidden form control are unchanged. */
export const knkTemplateTextPlugin: FieldTypePlugin = {
	...(computedTextPlugin as FieldTypePlugin),
	settingsComponent:
		TemplateTextSettingsEditor as FieldTypePlugin["settingsComponent"],
};
