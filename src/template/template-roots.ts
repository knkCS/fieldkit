// src/template/template-roots.ts
//
// What `TemplateFieldEditor` offers on `{{` for a Template Text: the paths of
// the Spec around it that a template may read (ADR-0034, rule 2), as the
// editor's roots.
//
// - A top-level Field is a root used bare: `{{ .title }}`.
// - A single-record container (a Fieldset) is a root with its Fields below it,
//   `{{ .meta.author }}`, nested ones too (`{{ .meta.pub.year }}`). The
//   container itself is not offered: its value is a record, and a template
//   rendering a record renders Go's map syntax, never a name.
// - A list container (Group, Virtual Table, Blocks) is not offered, nor
//   anything inside it: a path may pass through a list only by `range` or
//   `join`, which the chips cannot write. Nor is a reference type, whose
//   values sit below its own keys rather than at the value itself.
// - Nor is a Field whose value is a list (Checkboxes, a List, Media, a
//   multiple Select): Go reads it as a list (`listValued` in go/compute.go),
//   and a chip would print it as `[a b]`; `join` or `range` is how a template
//   reads one, typed by hand.
// - A `computed_text` is never offered, its own or another: a template may not
//   read one, so no order among computations is needed.
// - Structural markers (Sections, Cards) hold no value.
//
// "Single-record" is asked of the plugin, not read off a list of type names
// (ADR-0007): a container whose `records()` finds exactly one record, placed
// at the value itself (`segments: []`), holds its Fields at `.<accessor>.…`
// — exactly the condition for a template path through it. That is what a
// Fieldset answers, and what any Consumer's type shaped like one answers.
//
// The suggestions are advice, as the editor's own docs say of its roots: an
// author may still type any path, and Go's `ValidateSpec` is what refuses one.

import type { TemplateRoot } from "@knkcms/knkeditor-extension-template-field";
import {
	ZodArray,
	ZodDefault,
	ZodEffects,
	ZodNullable,
	ZodOptional,
	type ZodTypeAny,
} from "zod";
import { isComputedField } from "../schema/computed";
import type { FieldTypePlugin } from "../schema/plugin";
import type { Field } from "../schema/types";
import { isField } from "../schema/types";

// knkeditor's `VARIABLE_ROOT_IDENT`, restated rather than imported so this
// subpath needs no peer beyond the editor extension: a key it rejects is
// skipped by the editor with a console warning, so it is never offered here.
const IDENT = /^[A-Za-z_]\w*$/;

interface TemplatePath {
	accessor: string;
	label: string;
}

/** The roots `TemplateFieldEditor` offers for a Template Text in `spec`. */
export function templateRoots(
	spec: readonly unknown[] | null | undefined,
	plugins: readonly FieldTypePlugin[],
): TemplateRoot[] {
	const byId = new Map(plugins.map((plugin) => [plugin.id, plugin]));
	const roots: TemplateRoot[] = [];
	for (const field of fieldsOf(spec)) {
		const key = field.config.api_accessor;
		if (!IDENT.test(key)) continue;
		const label = field.config.name || key;
		const kind = kindOf(field, byId);
		if (kind === "leaf") {
			roots.push({ key, label, allowBareUse: true });
		} else if (kind === "record") {
			const fields = pathsBelow(field, byId);
			if (fields.length > 0) roots.push({ key, label, fields });
		}
	}
	return roots;
}

type Kind = "leaf" | "record" | "skip";

function kindOf(field: Field, byId: Map<string, FieldTypePlugin>): Kind {
	if (isComputedField(field)) return "skip";
	const plugin = byId.get(field.field_type);
	if (!plugin?.records) {
		// A Section or a Card marker is `structural` and holds no value; so is
		// a Fieldset, which is why its records are asked first.
		if (plugin?.category === "structural") return "skip";
		return plugin && holdsList(plugin.toZodType(field)) ? "skip" : "leaf";
	}
	// An empty record probes where the type holds its records; children stand
	// in for a resolved Spec, so a Fieldset not yet resolved offers nothing —
	// the settings editor resolves the draft first (use-resolved-template-spec.ts).
	const records = plugin.records(field, {});
	return records.length === 1 && records[0].segments.length === 0
		? "record"
		: "skip";
}

function pathsBelow(
	container: Field,
	byId: Map<string, FieldTypePlugin>,
): TemplatePath[] {
	const paths: TemplatePath[] = [];
	for (const field of fieldsOf(container.children)) {
		const accessor = field.config.api_accessor;
		if (!IDENT.test(accessor)) continue;
		const label = field.config.name || accessor;
		const kind = kindOf(field, byId);
		if (kind === "leaf") {
			paths.push({ accessor, label });
		} else if (kind === "record") {
			for (const below of pathsBelow(field, byId)) {
				paths.push({
					accessor: `${accessor}.${below.accessor}`,
					label: `${label} · ${below.label}`,
				});
			}
		}
	}
	return paths;
}

/** Whether a value type is a list, asked of the plugin's own Zod type rather
 * than a list of type names (a multiple Select is one, a single one is not). */
function holdsList(type: ZodTypeAny): boolean {
	let inner = type;
	for (;;) {
		if (inner instanceof ZodArray) return true;
		if (
			inner instanceof ZodOptional ||
			inner instanceof ZodNullable ||
			inner instanceof ZodDefault
		) {
			inner = inner._def.innerType;
		} else if (inner instanceof ZodEffects) {
			inner = inner._def.schema;
		} else {
			return false;
		}
	}
}

function fieldsOf(list: readonly unknown[] | null | undefined): Field[] {
	return Array.isArray(list) ? list.filter(isField) : [];
}
