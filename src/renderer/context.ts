// src/renderer/context.ts
import { createContext } from "react";
import type { FieldTypePlugin } from "../schema/plugin";
import type { ResolvedSpec } from "../schema/resolve-spec";
import type { FieldKitAdapters } from "./adapters";

export interface FieldKitContextValue {
	getPlugin: (id: string) => FieldTypePlugin | undefined;
	getAllPlugins: () => FieldTypePlugin[];
	adapters: FieldKitAdapters;
	/** The Resolved Spec's opaque parts (`FieldKitProviderProps.parts`), `{}`
	 * when none were given. */
	parts: ResolvedSpec["parts"];
	/**
	 * `FieldKitProviderProps.onError`, passed through. Called with each
	 * failure fieldkit reports rather than shows. The parameter keeps its
	 * historical name, but the second argument names the source
	 * that reports, not only a Field:
	 *
	 * - a Field's id — its Accessor, `config.api_accessor` — for a Field's
	 *   error: its render error (the Field's error boundary) or the failure
	 *   of an Adapter call it makes;
	 * - `"preview"` for the editor's Preview, when resolving the draft fails;
	 * - `"template"` for the template field editor of
	 *   `@knkcs/fieldkit/template`, when resolving the draft's Blueprint Pins
	 *   fails.
	 */
	onError?: (error: Error, fieldId: string) => void;
}

export const FieldKitContext = createContext<FieldKitContextValue | null>(null);
