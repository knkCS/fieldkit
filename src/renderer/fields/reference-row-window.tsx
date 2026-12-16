// src/renderer/fields/reference-row-window.tsx
/**
 * The DOM half of windowing a Reference Tree: a scroll box, the rows it
 * mounts, and the heights it learns. Shared by the editable tree and read mode,
 * which draw the same tree and so must window it the same way.
 *
 * The arithmetic — which rows the viewport touches, where a Reveal scrolls to
 * — is the tree model's (`referenceRowWindow` and its neighbours in
 * `src/schema/reference-tree.ts`); this hook only feeds it numbers off the
 * page. No virtualization library: the rows are already one flat list
 * (`visibleReferenceRows`), which is the hard part such a library exists to
 * provide, and the rest is a few dozen lines that would otherwise be a new
 * dependency for every Consumer (#485).
 */
import { Box, type BoxProps } from "@chakra-ui/react";
import {
	type ReactNode,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	type ReferenceWindowItem,
	referenceRowOffsets,
	referenceRowScrollTarget,
	referenceRowWindow,
	referenceTreeIsWindowed,
	referenceWindowItems,
	windowedReferenceIndices,
} from "../../schema/reference-tree";

/**
 * The tallest a windowed tree's scroll box grows, in pixels. A box rather than
 * the page, because a window has to know where its viewport is, and the box is
 * the one viewport the tree owns wherever a Consumer puts the form.
 */
export const REFERENCE_TREE_VIEWPORT_HEIGHT = 560;

/**
 * Rows mounted beyond each edge of the viewport. Enough that a keyboard drag
 * stepping past the edge finds a row to step onto — dnd-kit's keyboard sensor
 * only moves between droppables that exist, and scrolls to bring the one it
 * chose into view — and that a scroll wheel's notch never shows a gap.
 */
export const REFERENCE_TREE_OVERSCAN = 8;

/**
 * How tall the scroll box is. A box that has not been laid out (jsdom, a closed
 * tab) reports 0; it is drawn at most {@link REFERENCE_TREE_VIEWPORT_HEIGHT}
 * tall, so that is the honest stand-in.
 */
function viewportHeightOf(node: HTMLElement | null): number {
	return node?.clientHeight || REFERENCE_TREE_VIEWPORT_HEIGHT;
}

/** One entry of what a windowed list draws, top to bottom. */
export type { ReferenceWindowItem } from "../../schema/reference-tree";

export interface ReferenceRowWindow {
	/** Whether the list is windowed at all — false below the threshold, where
	 * every row is mounted and no scroll box is drawn. */
	windowed: boolean;
	/** What to draw: every row when not windowed; otherwise the mounted rows
	 * with spacers standing in for the runs between them. */
	items: ReferenceWindowItem[];
	/** Whether the mounted rows reach the end of the list, so the trailing gap
	 * after the last row belongs in the DOM rather than in a spacer. */
	includesEnd: boolean;
	/** The scroll box's ref and scroll listener. */
	viewportRef: (node: HTMLElement | null) => void;
	onScroll: () => void;
	/** A row's measured node, by key — what teaches the window real heights. */
	measureRow: (key: string, node: HTMLElement | null) => void;
	/** Scrolls the box so the row at `index` sits in its middle. A no-op when
	 * the list is not windowed: there every row is mounted and can scroll
	 * itself into view. */
	scrollToIndex: (index: number) => void;
	/** {@link scrollToIndex} by row key. A key naming no row on screen — one
	 * still behind a fold that is opening — scrolls nothing. */
	scrollToKey: (key: string) => void;
}

/**
 * Windows `rows` past the threshold.
 *
 * `estimate` is a row's height before it has been measured, and stays its
 * height wherever nothing measures (jsdom). `pinned` names rows that stay
 * mounted wherever the box is scrolled — the row a drag is carrying.
 *
 * Heights are learnt per key through a `ResizeObserver` and kept across
 * renders, so the spacers grow honest as an Author scrolls. A key names a
 * position, so an edit renames rows and a learnt height may describe a
 * neighbour for a while; an estimate that is a row off is what a window
 * tolerates by design, and the overscan absorbs it.
 */
export function useReferenceRowWindow({
	rows,
	estimate,
	pinned,
}: {
	rows: readonly { key: string }[];
	estimate: number;
	pinned: readonly string[];
}): ReferenceRowWindow {
	const windowed = referenceTreeIsWindowed(rows);
	const viewport = useRef<HTMLElement | null>(null);
	const [scrollTop, setScrollTop] = useState(0);
	const heights = useRef(new Map<string, number>());
	// Bumped when a measurement changes a height, which is what re-derives the
	// offsets. A counter rather than the map in state, so a measurement that
	// changes nothing renders nothing.
	const [measured, setMeasured] = useState(0);

	// biome-ignore lint/correctness/useExhaustiveDependencies: `measured` is a re-run trigger — the heights live in a ref
	const offsets = useMemo(
		() =>
			windowed
				? referenceRowOffsets(
						rows.map((row) => heights.current.get(row.key) ?? estimate),
					)
				: [],
		[windowed, rows, estimate, measured],
	);

	// Which key each observed node measures for, and which node each key is
	// observed through — so a row that unmounts stops being observed.
	const keyOf = useRef(new WeakMap<Element, string>());
	const nodeOf = useRef(new Map<string, Element>());

	// Created in an effect rather than during render, and created again when
	// the effect re-runs: React's StrictMode runs an effect's cleanup and then
	// the effect once more, and an observer made in a memo would come back
	// disconnected from that, measuring nothing for the rest of the tree's life.
	const observer = useRef<ResizeObserver | null>(null);
	useEffect(() => {
		if (typeof ResizeObserver === "undefined") return;
		const created = new ResizeObserver((entries) => {
			let changed = false;
			for (const entry of entries) {
				const key = keyOf.current.get(entry.target);
				const height = entry.target.getBoundingClientRect().height;
				// Nothing laid out (a hidden tab, jsdom) measures 0, which says
				// nothing about the row: keep what was known.
				if (key === undefined || height <= 0) continue;
				if (Math.abs((heights.current.get(key) ?? -1) - height) > 0.5) {
					heights.current.set(key, height);
					changed = true;
				}
			}
			if (changed) setMeasured((count) => count + 1);
		});
		// The rows mounted before the effect ran — every row, on the first
		// commit, since refs attach before effects.
		for (const node of nodeOf.current.values()) created.observe(node);
		observer.current = created;
		return () => {
			created.disconnect();
			observer.current = null;
		};
	}, []);

	const measureRow = useCallback((key: string, node: HTMLElement | null) => {
		const previous = nodeOf.current.get(key);
		if (previous && previous !== node) {
			observer.current?.unobserve(previous);
			nodeOf.current.delete(key);
		}
		if (!node || previous === node) return;
		keyOf.current.set(node, key);
		nodeOf.current.set(key, node);
		observer.current?.observe(node);
	}, []);

	const viewportRef = useCallback((node: HTMLElement | null) => {
		const changed = node !== viewport.current;
		viewport.current = node;
		// A new box starts where it really is — at the top, for one that has
		// just mounted. The box unmounts whenever the rows on screen fall to the
		// threshold (Collapse all, a fold), and without this the window would
		// go on reading the old box's position when Expand all mounts a new
		// one: rows from far down mounted under an empty spacer, in a box
		// showing its top.
		if (changed) setScrollTop(node?.scrollTop ?? 0);
	}, []);

	const onScroll = useCallback(() => {
		setScrollTop(viewport.current?.scrollTop ?? 0);
	}, []);

	const scrollToIndex = useCallback(
		(index: number) => {
			if (!windowed) return;
			const target = referenceRowScrollTarget({
				offsets,
				index,
				viewportHeight: viewportHeightOf(viewport.current),
			});
			if (viewport.current) viewport.current.scrollTop = target;
			// Set as well as scrolled: the scroll event that follows is
			// asynchronous, and a Reveal waiting for its row wants it mounted on
			// the very next commit.
			setScrollTop(target);
		},
		[windowed, offsets],
	);

	const scrollToKey = useCallback(
		(key: string) => {
			const index = rows.findIndex((row) => row.key === key);
			if (index !== -1) scrollToIndex(index);
		},
		[rows, scrollToIndex],
	);

	if (!windowed) {
		return {
			windowed,
			items: rows.map((_, index) => ({ kind: "row", index })),
			includesEnd: true,
			viewportRef,
			onScroll,
			measureRow,
			scrollToIndex,
			scrollToKey,
		};
	}

	const range = referenceRowWindow({
		offsets,
		scrollTop,
		viewportHeight: viewportHeightOf(viewport.current),
		overscan: REFERENCE_TREE_OVERSCAN,
	});
	const pinnedIndices = pinned.map((key) =>
		rows.findIndex((row) => row.key === key),
	);
	const indices = windowedReferenceIndices(range, pinnedIndices);

	const { items, includesEnd } = referenceWindowItems(offsets, indices);

	return {
		windowed,
		items,
		includesEnd,
		viewportRef,
		onScroll,
		measureRow,
		scrollToIndex,
		scrollToKey,
	};
}

/**
 * The windowed tree's scroll box, or nothing at all below the threshold — a
 * small tree renders exactly the DOM it rendered before windowing existed.
 *
 * `as="span"` for read mode, whose value sits inside a `<p>`.
 */
export function ReferenceWindowViewport({
	rowWindow,
	as,
	label,
	fallbackLabel = "References",
	children,
}: {
	rowWindow: ReferenceRowWindow;
	as?: "div" | "span";
	/**
	 * The scroll box's accessible name — the Field's label where the caller has
	 * one, so a screen reader tells two trees on one form apart, and a
	 * Consumer's own wording reaches it. `fallbackLabel` where none is given.
	 */
	label?: string;
	/**
	 * The scroll box's name when `label` is empty — a Field may have no name.
	 * "References" when absent; a control built on the tree passes its own
	 * labels' word, so a Consumer's translation reaches it too.
	 */
	fallbackLabel?: string;
	children: ReactNode;
}) {
	if (!rowWindow.windowed) return <>{children}</>;
	return (
		<Box
			as={as}
			ref={rowWindow.viewportRef}
			onScroll={rowWindow.onScroll}
			display="block"
			maxHeight={`${String(REFERENCE_TREE_VIEWPORT_HEIGHT)}px`}
			overflowY="auto"
			// The scroll box is not a control, but it has to be reachable by
			// keyboard to scroll it: a focusable region with a name, as a scroll
			// container that holds no focusable child at its current position
			// would otherwise be one a keyboard cannot move.
			tabIndex={0}
			role="region"
			aria-label={label || fallbackLabel}
			// Room for a lifted row's shadow and a marked row's outline, which
			// the box would otherwise clip at its edges.
			px="1"
			data-testid="reference-tree-viewport"
		>
			{children}
		</Box>
	);
}
ReferenceWindowViewport.displayName = "ReferenceWindowViewport";

/**
 * One row's place in a windowed list — the row and the gap above it, measured
 * as one, because that is the unit the offsets count. Below the threshold it
 * adds nothing to the DOM.
 */
export function ReferenceWindowSlot({
	rowWindow,
	rowKey,
	index,
	as,
	children,
	...rest
}: {
	rowWindow: ReferenceRowWindow;
	rowKey: string;
	/** Where the row sits among the rows on screen. */
	index: number;
	as?: "div" | "span";
	children: ReactNode;
} & BoxProps) {
	const { measureRow, windowed } = rowWindow;
	// One stable callback per row, so React does not detach and reattach it —
	// and the observer unobserve and re-observe it — on every render.
	const ref = useCallback(
		(node: HTMLElement | null) => measureRow(rowKey, node),
		[measureRow, rowKey],
	);
	if (!windowed) return <>{children}</>;
	return (
		<Box
			as={as}
			ref={ref}
			display="block"
			data-testid="reference-window-slot"
			data-index={index}
			{...rest}
		>
			{children}
		</Box>
	);
}
ReferenceWindowSlot.displayName = "ReferenceWindowSlot";

/** What stands in for a run of rows that are not mounted, at their height. */
export function ReferenceWindowSpacer({
	height,
	as,
}: {
	height: number;
	as?: "div" | "span";
}) {
	return (
		<Box
			as={as}
			display="block"
			height={`${String(height)}px`}
			aria-hidden="true"
			data-testid="reference-window-spacer"
		/>
	);
}
ReferenceWindowSpacer.displayName = "ReferenceWindowSpacer";
