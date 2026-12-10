// src/renderer/spec-form/tab-shell.tsx
import { Box, Tabs } from "@chakra-ui/react";
import {
	type ReactNode,
	type RefObject,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import type { SpecPartition } from "../../schema/partition";
import { useConditionApplies } from "../condition-record";
import { buildSearchIndex } from "./search-index";
import { useContainerOrientation } from "./use-container-orientation";

/**
 * Shared stateful shell for SpecFormTabs (edit) and SpecFormReadTabs
 * (read). Contains NO react-hook-form hooks — read mode must render
 * without a FormProvider, and putting the shared state here (instead of
 * duplicating it per mode) is what lets both modes share it without
 * breaking that rule. The two copies drifted once before this existed.
 */
export function useTabShell(
	partition: SpecPartition,
	defaultTabLabel: string,
	/** The tab to open on mount; the first tab when omitted. Read once. */
	initialTab?: () => string,
) {
	const [activeTab, setActiveTab] = useState(initialTab ?? "tab-0");
	const { orientation, containerRef } = useContainerOrientation(
		partition.orientation,
	);
	const rootRef = useRef<HTMLDivElement>(null);
	// The record's Conditions (ADR-0032), from context rather than a form
	// hook: read mode answers them from the Content's values, the form from
	// its watched ones. A switch flipped rebuilds the index.
	const applies = useConditionApplies() ?? undefined;
	const searchIndex = useMemo(
		() => buildSearchIndex(partition.tabs, defaultTabLabel, { applies }),
		[partition, defaultTabLabel, applies],
	);

	// Reset to the first tab when the partition identity changes — but not
	// on mount, where `initialTab` decided (#334).
	const mountedPartition = useRef(partition);
	useEffect(() => {
		if (mountedPartition.current === partition) return;
		mountedPartition.current = partition;
		setActiveTab("tab-0");
	}, [partition]);

	return {
		activeTab,
		setActiveTab,
		orientation,
		containerRef,
		rootRef,
		searchIndex,
	};
}

export interface TabShellProps {
	orientation: "horizontal" | "vertical";
	containerRef: (node: HTMLElement | null) => void;
	/** For a caller that queries the shell's DOM synchronously (SpecForm's
	 * jump scoping); the editor's canvas has no need of it. */
	rootRef?: RefObject<HTMLDivElement | null>;
	activeTab: string;
	onTabChange: (value: string) => void;
	/** The FieldSearch node (or false when the schema yields no index). */
	searchNode: ReactNode;
	tabTriggers: ReactNode;
	/** The Tabs.Content panels. */
	children: ReactNode;
}

/**
 * Beside a vertical Tab list, a panel takes the width that is left. Chakra's
 * tabs recipe gives a vertical panel `width: 100%` plus its start padding,
 * so the panel was the whole column wide, padding on top, and ran under a
 * rail beside the form (fieldkit#435). `flex: 1` sizes it from what the list
 * leaves; `min-width: 0` lets it shrink below a wide field (a toolbar), which
 * then wraps or shrinks inside the panel rather than widening it. Set here,
 * on every panel the Root holds, so the callers' panels cannot drift.
 */
const verticalPanels = {
	"& > [data-scope='tabs'][data-part='content']": {
		flex: "1",
		minWidth: "0",
		width: "auto",
	},
} as const;

/**
 * The one presentational tab shell (ADR-0030): SpecForm's form, its read
 * mode and the Blueprint editor's canvas all lay their Tabs out through it.
 * Callers bring their own triggers (the canvas: drop zones, the Section
 * menu, renaming) and panels; the placement rule lives here alone.
 */
export function TabShell({
	orientation,
	containerRef,
	rootRef,
	activeTab,
	onTabChange,
	searchNode,
	tabTriggers,
	children,
}: TabShellProps) {
	// Merge the orientation hook's callback ref with the RefObject the
	// mode components query synchronously (jump scoping). Memoized so its
	// identity is stable across renders — otherwise React would detach and
	// reattach containerRef (and its ResizeObserver) on every render.
	const setRoot = useCallback(
		(node: HTMLDivElement | null) => {
			if (rootRef) rootRef.current = node;
			containerRef(node);
		},
		[containerRef, rootRef],
	);

	return (
		<Box ref={setRoot} data-testid="tab-shell">
			{/* Vertical Tabs.Root is a row-flex container (nav column beside
			    content), so the search must live OUTSIDE it to span the full
			    width above nav+content instead of becoming a row item. */}
			{orientation === "vertical" && searchNode && (
				<Box mb="3">{searchNode}</Box>
			)}
			<Tabs.Root
				value={activeTab}
				onValueChange={(e) => onTabChange(e.value)}
				orientation={orientation}
				// NEVER pass lazyMount/unmountOnExit: RHF needs all panels in the DOM.
				css={orientation === "vertical" ? verticalPanels : undefined}
			>
				{orientation === "horizontal" ? (
					<Box
						display="flex"
						alignItems="center"
						justifyContent="space-between"
						gap="4"
					>
						<Tabs.List flex="1">{tabTriggers}</Tabs.List>
						{searchNode}
					</Box>
				) : (
					<Tabs.List>{tabTriggers}</Tabs.List>
				)}
				{children}
			</Tabs.Root>
		</Box>
	);
}
TabShell.displayName = "TabShell";
