// The TS runner for the shared conformance fixtures. It replays the same files
// as the Go runner (go/conformance_test.go) and expects the same results. The
// format is in conformance/README.md.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { publishingFieldTypes } from "../../publishing";
import { CATALOGUE_VERSION } from "../catalogue-version";
import { type Edge, edges, type FieldText, texts } from "../content-walk";
import { builtInFieldTypes } from "../field-types";
import type {
	FieldAnnotations,
	FieldTypePlugin,
	ValueContext,
} from "../plugin";
import {
	type ResolvedSpec,
	resolveSpec,
	type SpecPin,
	specPins,
} from "../resolve-spec";
import type { Field } from "../types";
import { validateSpec } from "../validate-spec";
import { validateValue } from "../validate-value";

const CONFORMANCE = path.resolve(__dirname, "../../../conformance");

/** The operations this runner implements. A fixture expecting another fails,
 * so no fixture is ever skipped by one runner alone. */
const OPERATIONS = [
	"validateSpec",
	"validateValue",
	"validateValueAdmittingAnnotations",
	"resolve",
	"pins",
	"validateResolvedSpec",
	"edges",
	"texts",
	"annotationOnly",
	"openSuggestion",
	"removeCommentAnchors",
];

/** The operations only Go implements: versionkit's Compare and Merge (#213),
 * strict or of a working value, which no TS code performs, and `compute`, a
 * Template Text's rendering, which only Go does (ADR-0034). This runner recognises them, so a fixture holding
 * them is not unknown, and runs nothing for them — the one deliberate
 * exception to "no fixture is skipped by one runner alone". */
const GO_ONLY_OPERATIONS = [
	"compare",
	"merge",
	"mergeAdmittingAnnotations",
	"compute",
];

/** The operations one fixture marks Go-only in its `goOnly`: TS implements
 * them, but not for what this fixture holds — rich text knkeditor reads,
 * which TS has no reader for (#216), or a `computed_text`'s template, whose
 * rules only Go checks (ADR-0034). The same exception as
 * GO_ONLY_OPERATIONS, narrowed to one fixture, and listed in it so the gap
 * is visible where the case is. */
function goOnlyIn(fixture: Fixture): string[] {
	return fixture.goOnly ?? [];
}

interface ExpectedError {
	path: string;
	code: string;
}

interface Fixture {
	description: string;
	spec: Field[];
	/** The stored data `validateValue` checks against `spec`. */
	data?: unknown;
	/** Named versions of the data: `base` and `next` for the Annotation
	 * operations (and Go's compare and merge). */
	revisions?: Record<string, Record<string, unknown>>;
	/** What resolving `spec` fetches: kind → Release id → Release. */
	releases?: Record<string, Record<string, unknown>>;
	/** Resolution's caps, overriding `RESOLVE_CAPS`. */
	resolveOptions?: { maxFetches?: number; maxDepth?: number };
	/** The Blueprint of each referenced Content, by its id, for the value
	 * operations (`ValueContext.targetBlueprint`). */
	targets?: Record<string, string>;
	/** Operations of this fixture only Go runs (see goOnlyIn). */
	goOnly?: string[];
	/** The opt-in packages whose Catalogue section the fixture runs against,
	 * beside the core one (see pluginsOf). */
	packages?: string[];
	expect: Record<string, unknown>;
}

/** The value context a fixture's `targets` make. */
function valueContext(fixture: Fixture): ValueContext {
	const targets = fixture.targets;
	return targets ? { targetBlueprint: (id) => targets[id] } : {};
}

/** The Catalogue's types, and only those: Go validates against the Catalogue,
 * so a built-in type not yet in it must be unknown here too. */
const cataloguePlugins = new Map<string, FieldTypePlugin>(
	builtInFieldTypes
		.filter((plugin) => plugin.settingsSchema)
		.map((plugin) => [plugin.id, plugin]),
);

/** The opt-in packages a fixture's `packages` may name, each with the
 * plugins its Catalogue section lists. Go's runner has the same list
 * (go/conformance_packages_test.go). */
const PACKAGES: Record<string, FieldTypePlugin[]> = {
	publishing: publishingFieldTypes,
};

/** The plugins a fixture runs against: the Catalogue's, and each opted-in
 * package's — as a Consumer that opts in passes them. */
function pluginsOf(fixture: Fixture): Map<string, FieldTypePlugin> {
	const plugins = new Map(cataloguePlugins);
	for (const name of fixture.packages ?? []) {
		const section = PACKAGES[name];
		if (!section) throw new Error(`unknown package "${name}"`);
		for (const plugin of section) plugins.set(plugin.id, plugin);
	}
	return plugins;
}

/** Resolves a fixture's Spec against its releases, with its caps. Every kind
 * but `blueprint` is an opaque part. */
function resolveFixture(fixture: Fixture): Promise<ResolvedSpec> {
	const releases = fixture.releases ?? {};
	const fetch = async (kind: string, id: string) => {
		const release = releases[kind]?.[id];
		if (release === undefined) {
			throw new Error(`the fixture has no ${kind} Release "${id}"`);
		}
		return release;
	};
	return resolveSpec(
		fixture.spec,
		{
			blueprint: {
				getSchema: async (id) => (await fetch("blueprint", id)) as Field[],
			},
			parts: Object.fromEntries(
				Object.keys(releases)
					.filter((kind) => kind !== "blueprint")
					.map((kind) => [kind, (id: string) => fetch(kind, id)]),
			),
		},
		{ plugins: pluginsOf(fixture), ...fixture.resolveOptions },
	);
}

function dirs(at: string): string[] {
	return readdirSync(at).filter((name) =>
		statSync(path.join(at, name)).isDirectory(),
	);
}

function fixtureFiles(): string[] {
	const files: string[] = [];
	for (const version of dirs(CONFORMANCE)) {
		for (const area of dirs(path.join(CONFORMANCE, version))) {
			const at = path.join(CONFORMANCE, version, area);
			for (const name of readdirSync(at)) {
				if (name.endsWith(".json")) files.push(path.join(at, name));
			}
		}
	}
	return files.sort();
}

/** The folder of fieldkit as it is now; every other folder is a release. */
const UNRELEASED = "unreleased";

/**
 * Whether a fixture's expectation for one operation binds the current code.
 * Everything in `unreleased/` does. In a released version's folder only the
 * VALID cases do (ADR-0019): what a release accepted stays accepted, but what
 * it rejected may since have become valid — a validation bug is fixed by
 * loosening. An operation this runner does not know binds, so it still fails
 * as unknown rather than being skipped.
 */
function binds(version: string, operation: string, expected: unknown): boolean {
	if (version === UNRELEASED) return true;
	switch (operation) {
		// Both operations answer with a list of errors, and a valid case is an
		// empty one.
		case "validateSpec":
		case "validateValue":
		case "validateValueAdmittingAnnotations":
		case "validateResolvedSpec":
			return Array.isArray(expected) && expected.length === 0;
		// A refusal may loosen, as an invalid case may; an envelope binds.
		case "resolve":
			return !(
				typeof expected === "object" &&
				expected !== null &&
				"error" in expected
			);
		default:
			return true;
	}
}

function sorted(errors: ExpectedError[]): ExpectedError[] {
	return errors
		.map(({ path, code }) => ({ path, code }))
		.sort((a, b) =>
			a.path === b.path
				? a.code.localeCompare(b.code)
				: a.path < b.path
					? -1
					: 1,
		);
}

describe("conformance fixtures", () => {
	const files = fixtureFiles();

	it("finds fixtures", () => {
		expect(files.length).toBeGreaterThan(0);
	});

	for (const file of files) {
		const name = path.relative(CONFORMANCE, file);
		const version = name.split(path.sep)[0];
		it(name, async (ctx) => {
			const fixture = JSON.parse(readFileSync(file, "utf8")) as Fixture;
			expect(fixture.description, "description").toBeTruthy();
			const operations = Object.keys(fixture.expect ?? {});
			expect(operations.length, "expects nothing").toBeGreaterThan(0);
			for (const operation of operations) {
				expect(
					[...OPERATIONS, ...GO_ONLY_OPERATIONS],
					`unknown operation ${operation}`,
				).toContain(operation);
			}
			for (const operation of goOnlyIn(fixture)) {
				expect(operations, `goOnly ${operation} is not expected`).toContain(
					operation,
				);
			}
			const bound = operations.filter(
				(operation) =>
					!GO_ONLY_OPERATIONS.includes(operation) &&
					!goOnlyIn(fixture).includes(operation) &&
					binds(version, operation, fixture.expect[operation]),
			);
			// A released invalid case, kept as history, or a fixture of Go-only
			// operations: nothing binds here.
			if (bound.length === 0) ctx.skip();
			const plugins = pluginsOf(fixture);

			if (bound.includes("validateSpec")) {
				const want = fixture.expect.validateSpec as ExpectedError[];
				const got = validateSpec(fixture.spec, plugins).fieldErrors;
				expect(sorted(got)).toEqual(sorted(want));
			}

			if (bound.includes("validateValue")) {
				const want = fixture.expect.validateValue as ExpectedError[];
				const got = validateValue(
					fixture.spec,
					fixture.data,
					plugins,
					valueContext(fixture),
				);
				expect(sorted(got)).toEqual(sorted(want));
			}

			// The working mode (Go's AdmitAnnotations): TS checks a rich_text
			// value's shape alone in either mode.
			if (bound.includes("validateValueAdmittingAnnotations")) {
				const want = fixture.expect
					.validateValueAdmittingAnnotations as ExpectedError[];
				const got = validateValue(fixture.spec, fixture.data, plugins, {
					...valueContext(fixture),
					admitAnnotations: true,
				});
				expect(sorted(got)).toEqual(sorted(want));
			}

			if (bound.includes("pins")) {
				const want = fixture.expect.pins as SpecPin[];
				const byPath = (a: SpecPin, b: SpecPin) =>
					a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
				const got = specPins(fixture.spec, plugins);
				expect([...got].sort(byPath)).toEqual([...want].sort(byPath));
			}

			if (bound.includes("resolve")) {
				const want = fixture.expect.resolve as Record<string, unknown>;
				if ("error" in want) {
					await expect(resolveFixture(fixture)).rejects.toMatchObject({
						code: want.error,
					});
				} else {
					// The fixture leaves the Catalogue version out: it is always the
					// running Catalogue's.
					const { catalogue, ...got } = await resolveFixture(fixture);
					expect(catalogue).toBe(CATALOGUE_VERSION);
					expect(got).toEqual(want);
				}
			}

			if (bound.includes("validateResolvedSpec")) {
				const want = fixture.expect.validateResolvedSpec as ExpectedError[];
				const resolved = await resolveFixture(fixture);
				const got = validateSpec(resolved.fields, plugins, {
					resolved: true,
				}).fieldErrors;
				expect(sorted(got)).toEqual(sorted(want));
			}

			// Both walk the Resolved Spec, in any order.
			if (bound.includes("edges")) {
				const want = fixture.expect.edges as Edge[];
				const resolved = await resolveFixture(fixture);
				const got = edges(
					resolved,
					fixture.data,
					plugins,
					valueContext(fixture),
				);
				expect(inAnyOrder(got)).toEqual(inAnyOrder(want));
			}

			// Both ask each Field's type, as contenthub does (plugin.annotations).
			if (bound.includes("annotationOnly")) {
				const want = fixture.expect.annotationOnly as Record<string, boolean>;
				const base = revisionOf(fixture, "base");
				const next = revisionOf(fixture, "next");
				for (const [accessor, expected] of Object.entries(want)) {
					const annotations = annotationsOf(fixture, plugins, accessor);
					expect(
						annotations.annotationOnly(base[accessor], next[accessor]),
						`annotationOnly ${accessor}`,
					).toBe(expected);
				}
			}

			if (bound.includes("openSuggestion")) {
				const want = fixture.expect.openSuggestion as Record<
					string,
					Record<string, boolean>
				>;
				for (const [name, fields] of Object.entries(want)) {
					const values = revisionOf(fixture, name);
					for (const [accessor, expected] of Object.entries(fields)) {
						const annotations = annotationsOf(fixture, plugins, accessor);
						expect(
							annotations.openSuggestion(values[accessor]),
							`openSuggestion ${name}/${accessor}`,
						).toBe(expected);
					}
				}
			}

			// Whatever it expects, each result is Annotation-only against its
			// input and holds a suggestion exactly when the input did.
			if (bound.includes("removeCommentAnchors")) {
				const want = fixture.expect.removeCommentAnchors as Record<
					string,
					Record<string, unknown>
				>;
				for (const [name, fields] of Object.entries(want)) {
					const values = revisionOf(fixture, name);
					for (const [accessor, expected] of Object.entries(fields)) {
						const annotations = annotationsOf(fixture, plugins, accessor);
						const value = values[accessor];
						const before = JSON.stringify(value);
						const got = annotations.removeCommentAnchors(value);
						const at = `removeCommentAnchors ${name}/${accessor}`;
						expect(got, at).toEqual(expected);
						expect(JSON.stringify(value), `${at} modified its input`).toBe(
							before,
						);
						expect(annotations.annotationOnly(value, got), at).toBe(true);
						expect(annotations.openSuggestion(got), at).toBe(
							annotations.openSuggestion(value),
						);
					}
				}
			}

			if (bound.includes("texts")) {
				const want = fixture.expect.texts as FieldText[];
				const resolved = await resolveFixture(fixture);
				const got = texts(
					resolved,
					fixture.data,
					plugins,
					valueContext(fixture),
				);
				expect(inAnyOrder(got)).toEqual(inAnyOrder(want));
			}
		});
	}
});

function revisionOf(fixture: Fixture, name: string): Record<string, unknown> {
	const revision = fixture.revisions?.[name];
	if (!revision) throw new Error(`the fixture has no revision "${name}"`);
	return revision;
}

/** What the type of the fixture's top-level Field `accessor` tells about its
 * Annotations; a type that tells nothing fails the fixture, as in Go. */
function annotationsOf(
	fixture: Fixture,
	plugins: ReadonlyMap<string, FieldTypePlugin>,
	accessor: string,
): FieldAnnotations {
	const field = fixture.spec.find((f) => f.config.api_accessor === accessor);
	const annotations = field && plugins.get(field.field_type)?.annotations;
	if (!annotations) {
		throw new Error(`${accessor}: not a Field whose type tells Annotations`);
	}
	return annotations;
}

/** A list in one order whatever order it came in, for the walkers' answers. */
function inAnyOrder<T>(items: T[]): T[] {
	const key = (item: T) => JSON.stringify(item);
	return [...items].sort((a, b) =>
		key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0,
	);
}

describe("which fixtures bind (ADR-0019)", () => {
	it("binds every case of fieldkit as it is now", () => {
		expect(binds("unreleased", "validateSpec", [])).toBe(true);
		expect(
			binds("unreleased", "validateSpec", [{ path: "/a", code: "x" }]),
		).toBe(true);
	});

	it("binds only a released version's valid cases", () => {
		expect(binds("0.18.0", "validateSpec", [])).toBe(true);
		expect(binds("0.18.0", "validateSpec", [{ path: "/a", code: "x" }])).toBe(
			false,
		);
		expect(binds("0.18.0", "validateValue", [])).toBe(true);
		expect(
			binds("0.18.0", "validateValue", [{ path: "/a", code: "required" }]),
		).toBe(false);
	});

	it("binds an operation it does not know, so it fails as unknown", () => {
		expect(binds("0.18.0", "somethingNew", [{ anything: 1 }])).toBe(true);
	});
});
