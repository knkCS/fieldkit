// src/publishing/fields/manipulation-tree-outdated.ts
/**
 * Outdated Pins in a Manipulation Tree (#492): which of its nodes' Pins the
 * host finds outdated, through the reference Adapter's optional
 * `outdatedPins`. One hook for the editor and read mode, so both mark the
 * same nodes.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { ContentPin } from "../../renderer/adapters";
import { batchIds } from "../../renderer/hooks/batch-ids";
import { useAdapterErrorReporter } from "../../renderer/hooks/use-adapter-error-reporter";
import { useStableValue } from "../../renderer/hooks/use-stable-value";
import { useFieldKit } from "../../renderer/provider";
import {
	type ManipulationRowLike,
	outdatedPinKey,
	pinnedContents,
} from "./manipulation-tree-model";

/**
 * The outdated Pins among the rows' nodes: the Pin the host proposes, by
 * {@link outdatedPinKey}, for each pair it named — or `null` when the
 * Adapter has no `outdatedPins`, which is a configuration (ADR-0009): no
 * mark and no action, nothing reported.
 *
 * Each pair is asked once for the life of the Field, however often the tree
 * changes: an edit asks only about the pairs it brought, and a raised Pin is
 * a new pair, asked about in its turn. The pairs are cut into batches by
 * {@link batchIds}, as names are (ADR-0013), so an Adapter is never handed
 * a whole 10,000-node Title in one call. An answer is held by pair, not by
 * the list asked, so one that arrives after the tree moved on still holds
 * for every node that keeps that pair.
 *
 * `outdatedPins` is read through a ref, as `useResolvedMedia` reads its
 * resolver: a Consumer that builds its adapters inline hands down a new
 * object on every render, and keying on it would drop every mark and ask
 * every pair again each time — the marks flickering off under the Author.
 */
export function useOutdatedPins(
	rows: readonly ManipulationRowLike[],
	fieldId: string,
): ReadonlyMap<string, string> | null {
	const { adapters } = useFieldKit();
	const adapter = adapters.reference;
	const offered = typeof adapter?.outdatedPins === "function";
	const report = useAdapterErrorReporter(fieldId, "Reference adapter failed");
	const wanted = useStableValue(offered ? pinnedContents(rows) : []);
	const latest = useRef(adapter);
	latest.current = adapter;
	// The proposed Pin per pair; `null` for a pair the host found current,
	// or one whose call failed.
	const [answered, setAnswered] = useState<ReadonlyMap<string, string | null>>(
		() => new Map(),
	);
	// The pairs already asked, answered or in flight: a ref, because a
	// second render before the answer must not ask again.
	const asked = useRef(new Set<string>());
	// Unmounted, an answer has nowhere to go. Not cancelled when the tree
	// changes: an answer is held by pair, so it still holds after an edit.
	const mounted = useRef(true);
	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
		};
	}, []);

	useEffect(() => {
		const current = latest.current;
		const ask = current?.outdatedPins;
		if (!current || !ask) return;
		const fresh = wanted.filter((target) => {
			const key = outdatedPinKey(target.id, target.pin);
			if (asked.current.has(key)) return false;
			asked.current.add(key);
			return true;
		});
		/** Merges one batch's answer: the Pin proposed for each pair it named,
		 * `null` for every other pair it asked. */
		const write = (
			batch: readonly ContentPin[],
			named: ReadonlyMap<string, string>,
		) => {
			if (!mounted.current) return;
			setAnswered((last) => {
				const next = new Map(last);
				for (const target of batch) {
					const key = outdatedPinKey(target.id, target.pin);
					next.set(key, named.get(key) ?? null);
				}
				return next;
			});
		};
		for (const batch of batchIds(fresh)) {
			ask.call(current, batch).then(
				(answer) => {
					const named = new Map<string, string>();
					for (const item of answer) {
						if (typeof item.proposed !== "string") continue;
						// A pair not asked about is ignored: `write` reads only the
						// batch's own pairs.
						named.set(outdatedPinKey(item.id, item.pin), item.proposed);
					}
					write(batch, named);
				},
				(error: unknown) => {
					// Reported once per failed call; the pairs it asked read as
					// current until the Field mounts again.
					if (mounted.current) report(error);
					write(batch, new Map());
				},
			);
		}
	}, [wanted, report]);

	return useMemo(() => {
		if (!offered) return null;
		const outdated = new Map<string, string>();
		for (const [key, proposed] of answered) {
			if (proposed !== null) outdated.set(key, proposed);
		}
		return outdated;
	}, [offered, answered]);
}
