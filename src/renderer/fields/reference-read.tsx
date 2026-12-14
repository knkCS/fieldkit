// src/renderer/fields/reference-read.tsx
import { Box, IconButton, Text, VisuallyHidden } from "@chakra-ui/react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReferenceSettings } from "../../schema/field-types/reference";
import type { ReadProps } from "../../schema/plugin";
import { referenceSpecFor } from "../../schema/reference";
import { declaredReferenceFields } from "../../schema/reference-spec";
import type { ReferenceRow } from "../../schema/reference-tree";
import {
	allReferenceFolds,
	foldsToReveal,
	initialReferenceFolds,
	readReferenceTree,
	referenceDisplayName,
	referenceHasBranch,
	visibleReferenceRows,
} from "../../schema/reference-tree";
import type { Field } from "../../schema/types";
import { shownInRecord } from "../condition-record";
import { useFieldLabelSuffix } from "../field-label-row";
import { useResolvedContentNames } from "../hooks/use-resolved-content-names";
import { EmptyReadValue } from "./empty-value";
import { ReferenceFind, useReferenceFindShortcut } from "./reference-find";
import { ReferenceFoldAll } from "./reference-fold-all";
import {
	ReferenceName,
	referenceHref,
	useReferenceHrefFor,
} from "./reference-name";
import {
	ReferenceWindowSlot,
	ReferenceWindowSpacer,
	ReferenceWindowViewport,
	useReferenceRowWindow,
} from "./reference-row-window";
import { INDENT_WIDTH } from "./reference-tree";

/**
 * A read row's height before it has been measured, in pixels: its name line
 * and the gap below it. A row showing values is taller, which the window
 * learns once the row has been laid out.
 */
const READ_ROW_HEIGHT_ESTIMATE = 36;

/** Read mode drags nothing, so nothing is ever pinned. */
const NO_PINS: readonly string[] = [];

/**
 * A Reference Tree in read mode: the same structure editing shows, resolved
 * and static.
 *
 * It bypasses `ReferenceCell` for the reason ADR-0008 gives. A cell has
 * neither Adapter access nor async, so a count is the honest answer at table
 * density — the alternative is a row of raw ids. Read mode sits inside the
 * renderer, reaches the adapter, and so can show what the tree actually holds:
 * every Content's current name, at the depth it sits at, with the Attribute
 * values that belong to it.
 *
 * It **folds, and it finds** (#153). Every non-empty tree carries Expand all
 * and Collapse all in the Field's label row, whose label counts its
 * References; a tree past the tree model's collapse threshold opens with its
 * parents collapsed and carries a Find control, exactly as the editable tree
 * does — an Author
 * opening a record read-only with ten thousand References was previously given
 * ten thousand rows, which is the problem collapsing already solved on the
 * other side of the same Field. Folds open and close while reading, because
 * reading a folded branch is reading.
 *
 * This stays a separate component from {@link ReferenceTree} — one has grips,
 * drags and springs, this has none of them — but every rule about *what a fold
 * hides and what a Reveal opens* is called from the tree model rather than
 * restated here: `initialReferenceFolds`, `visibleReferenceRows` and
 * `foldsToReveal`. Two renderers that owned copies of those rules would be two
 * renderers free to disagree about the same tree (#88, which this narrows
 * without closing).
 *
 * Two things it deliberately does not do:
 *
 * - **It never touches react-hook-form.** Read mode renders without a
 *   `FormProvider` in the tree, so the value arrives as a prop and the
 *   Attributes are rendered from the record rather than registered as paths —
 *   which is what separates this from the Attributes drawer.
 * - **It never writes.** Folding and the Reveal's mark are this component's own
 *   state, as folding already is in the editable tree; nothing here changes the
 *   value it was handed. It also never stores or trusts a name: names are
 *   resolved on every load, and a Content that no longer resolves keeps its id
 *   on screen (ADR-0008), through the tree model's own `referenceDisplayName`.
 *
 * The indentation is the editing control's, imported rather than restated:
 * "reading conveys the same structure as editing" is only true if the two draw
 * a level at the same width.
 */
export function ReferenceReadValue({
	field,
	value,
	renderChild,
}: ReadProps<ReferenceSettings>) {
	// Read rather than cast: form data arrives from a Consumer and is only as
	// well-formed as whatever produced it. Anything that is not a Reference
	// yields no row, at any level.
	const rows = useMemo(() => readReferenceTree(value), [value]);
	const hrefFor = useReferenceHrefFor();

	// Names, and how far they can be relied on — read mode resolves the same way
	// the editable Field does, and its Find is entitled to say exactly as much
	// about an absence (#152).
	const { names, blueprints, nameState } = useResolvedContentNames(
		rows.map((row) => row.reference.id),
		field.config.api_accessor,
	);

	// The Fields someone filling in the form was actually asked for, per
	// Reference — its Reference Spec is the embedded one, or the one linked for
	// its target's Blueprint (ADR-0008, amended) — with the same skip the drawer
	// and the row count make, so a read-mode row cannot show a value no drawer
	// offers.
	const settings = field.settings;
	const askedFor = useMemo(() => {
		const cache = new Map<string, Field[]>();
		return (id: string): Field[] => {
			const blueprint = blueprints[id];
			const key = blueprint ?? "";
			let fields = cache.get(key);
			if (!fields) {
				fields = declaredReferenceFields(
					referenceSpecFor(settings, blueprint) ?? [],
				);
				cache.set(key, fields);
			}
			return fields;
		};
	}, [settings, blueprints]);

	// Seeded once, from the tree as it first arrived, and by the same function
	// the editable tree seeds from — one threshold, and one answer to what a
	// tree that size opens as.
	const [folded, setFolded] = useState<ReadonlySet<string>>(() =>
		initialReferenceFolds(rows),
	);
	// The Reference the last Reveal landed on, marked until the next one. A
	// Reveal is an answer to a question, not a preview: nothing folds it back.
	//
	// Neither this nor the fold set is carried across a change of *value*, the
	// way the editable tree carries both across its own writes. It has to,
	// because a key names a position and its writes rename them; nothing read
	// mode does writes, so the only way the rows can change under it is a
	// Consumer handing it another record — and an answer about the last record
	// is not an answer about this one. Resetting on the rows' identity is what
	// is deliberately *not* done: a Consumer that builds its value inline hands
	// a fresh array down on every render, and folds an Author opened would come
	// undone under them.
	const [revealed, setRevealed] = useState<string | null>(null);
	// The Reference a Reveal has asked for but not yet landed on. A ref rather
	// than state because it is consumed by the landing rather than rendered, and
	// writing it must not itself schedule a render — the render that matters is
	// the one opening the folds, which the landing waits for.
	const pendingRevealRef = useRef<{ key: string; focus: boolean } | null>(null);
	// Every row's node, by key. Scoped to this tree rather than found through a
	// document query: a record may show several Reference Fields, and a key is
	// an index path, so the same key names a row in every one of them.
	const rowNodes = useRef(new Map<string, HTMLElement>());

	const registerRow = useCallback((key: string, node: HTMLElement | null) => {
		if (node) rowNodes.current.set(key, node);
		else rowNodes.current.delete(key);
	}, []);

	const shown = useMemo(
		() => visibleReferenceRows(rows, folded),
		[rows, folded],
	);

	// Past a couple of hundred rows on screen, only the ones in view are
	// mounted — the editable tree's window, and its rule (#485).
	const rowWindow = useReferenceRowWindow({
		rows: shown,
		estimate: READ_ROW_HEIGHT_ESTIMATE,
		pinned: NO_PINS,
	});
	const { scrollToIndex } = rowWindow;

	const toggle = useCallback((key: string) => {
		setFolded((current) => {
			const next = new Set(current);
			if (!next.delete(key)) next.add(key);
			return next;
		});
	}, []);

	/**
	 * Collapse all: every branch folded, the top level on screen — by the tree
	 * model's rule, the one the editable tree folds by too.
	 *
	 * A read-mode tree sprawls on exactly the terms the editable one does —
	 * Reveals accumulate, and a fold opened by hand stays open — so it wants the
	 * same way back. The Reveal's mark is left where it is: it says what was
	 * last asked for, and folding its row away answers nothing.
	 */
	const collapseAll = useCallback(() => {
		setFolded(allReferenceFolds(rows));
	}, [rows]);

	/** Expand all: every branch open, the whole structure at once. */
	const expandAll = useCallback(() => {
		setFolded(new Set());
	}, []);

	// The label counts every Reference at every level — "Teile · 9" — so a
	// reader knows the Field's size before scanning it. Nothing on an empty
	// value, which reads as the em dash.
	useFieldLabelSuffix(rows.length > 0 ? String(rows.length) : null);

	// Find's handle, and the key that opens it while the Field has focus.
	const find = useReferenceFindShortcut();

	/**
	 * The landing: focus a revealed row and put it in the middle of the
	 * viewport — what the editable tree does, for the same reasons.
	 *
	 * Focus rather than scroll alone, because a Reveal has to be findable by
	 * someone who is not looking at the screen. Answers whether it landed: a
	 * row inside a branch that is still committing has no node yet.
	 */
	const landOn = useCallback((key: string, focus: boolean) => {
		const node = rowNodes.current.get(key);
		if (!node) return false;
		if (focus) node.focus();
		// Optional-called: jsdom implements no scrolling, and neither does a
		// Consumer's test renderer.
		node.scrollIntoView?.({ block: "center", behavior: "smooth" });
		return true;
	}, []);

	/**
	 * A Reveal: open the way down to the Reference somebody named, mark it, and
	 * land on it.
	 *
	 * `foldsToReveal` is the whole of what this writes into the fold set — the
	 * ancestors that are shut, and nothing else — so Reveals **accumulate**
	 * here exactly as they do in the editable tree: an earlier Reveal's folds
	 * stay open, a fold opened by hand is never fought, and the revealed
	 * Reference's own branch stays as it was.
	 *
	 * The landing is attempted at once and deferred only when it has to be.
	 * A row already on screen is one nothing has to open for, and asking for it
	 * again changes no state at all — React would bail out before committing,
	 * so an effect is exactly what would *not* run on the ask an Author makes
	 * by scrolling away and wanting back. A row still hidden has no node to
	 * focus yet, so it waits for the commit that opens its ancestors.
	 *
	 * This is where the editable tree needs a token instead: its ask crosses a
	 * prop boundary, and the same key twice is the same prop.
	 */
	const handleReveal = useCallback(
		(key: string, focus = true) => {
			const index = rows.findIndex((row) => row.key === key);
			// A key naming no row: nothing to reveal, and nothing to say about it.
			if (index === -1) return;
			setFolded((current) => {
				const opening = foldsToReveal(rows, index, current);
				// The same set back when it was already open, so a Reveal of a row
				// on screen re-renders nothing.
				if (opening.length === 0) return current;
				const next = new Set(current);
				for (const ancestor of opening) next.delete(ancestor);
				return next;
			});
			setRevealed(key);
			if (landOn(key, focus)) {
				pendingRevealRef.current = null;
				return;
			}
			pendingRevealRef.current = { key, focus };
			// A row on screen but outside a windowed tree's window: asking for it
			// again changes no state above, so nothing would commit and the
			// landing below would never run. Scrolling to it is the commit.
			const shownIndex = shown.findIndex((row) => row.key === key);
			if (shownIndex !== -1) scrollToIndex(shownIndex);
		},
		[rows, shown, landOn, scrollToIndex],
	);

	/**
	 * The deferred half of that landing, for a row whose ancestors had to open
	 * first.
	 *
	 * Run after **every** commit, deliberately, rather than keyed on the rows
	 * on screen: the branches a Reveal opens may take more than one commit to
	 * arrive. The pending ref is what makes running often free — with no Reveal
	 * outstanding this is a read and a return.
	 */
	useEffect(() => {
		const pending = pendingRevealRef.current;
		if (pending == null) return;
		if (landOn(pending.key, pending.focus)) {
			pendingRevealRef.current = null;
			return;
		}
		// On screen but outside a windowed tree's window: scrolling it to the
		// middle is what mounts it, and the next commit lands on it (#485).
		const index = shown.findIndex((row) => row.key === pending.key);
		if (index !== -1) scrollToIndex(index);
	});

	if (rows.length === 0) return <EmptyReadValue />;

	// What the last Reveal landed on, named — null until one has.
	const revealedRow =
		revealed === null ? undefined : rows.find((row) => row.key === revealed);

	return (
		// Spans throughout, and label/value pairs written out rather than an
		// anker `DescriptionList`: read mode renders every value inside a
		// `DescriptionList.Row`, which is a `<p>`, and a `<div>` anywhere under
		// one is invalid HTML. `DescriptionList` is div-based, so nesting one
		// here would put divs inside that `<p>`.
		//
		// The rows keep that rule. Find, an anker `IconSearch` whose input
		// group is a `<div>`, draws in the label row rather than here, so it is
		// outside the value — except where no label row is drawn, and there
		// `FieldLabelActions` keeps it in place rather than losing it.
		<Box
			as="span"
			display="flex"
			flexDirection="column"
			gap="2"
			// anker's horizontal `DescriptionList.Row` right-aligns its value, and
			// that inherits. Left-aligned here or the indentation would be
			// invisible: every name would end at the same right edge whatever
			// depth it sits at, and depth is the thing this rendering exists to
			// show.
			textAlign="start"
			onKeyDown={find.onKeyDown}
			data-testid="reference-read-tree"
		>
			{/* Find, Expand all and Collapse all, in the label row on every
			    non-empty tree (contenthub #642) — the same three, in the same
			    order, as the editable tree. Find's Reveal scrolls without
			    focusing: the reader is still typing. */}
			<ReferenceFoldAll
				onExpand={expandAll}
				onCollapse={collapseAll}
				leading={
					<ReferenceFind
						rows={rows}
						names={names}
						nameState={nameState}
						searchRef={find.searchRef}
						onReveal={(key) => handleReveal(key, false)}
					/>
				}
			/>

			<ReferenceWindowViewport rowWindow={rowWindow} as="span">
				{rowWindow.items.map((item) => {
					if (item.kind === "spacer") {
						return (
							<ReferenceWindowSpacer
								key={item.key}
								height={item.height}
								as="span"
							/>
						);
					}
					const row = shown[item.index];
					return (
						<ReferenceWindowSlot
							key={row.key}
							rowWindow={rowWindow}
							rowKey={row.key}
							index={item.index}
							as="span"
							// The column's gap does not reach inside the scroll box,
							// so a windowed row carries it below itself.
							pb="2"
						>
							<ReferenceReadRow
								row={row}
								name={referenceDisplayName(row, names)}
								href={referenceHref(hrefFor, row.reference.id)}
								registerNode={registerRow}
								folded={folded.has(row.key)}
								revealed={row.key === revealed}
								onToggle={toggle}
								specFields={askedFor(row.reference.id)}
								renderChild={renderChild}
							/>
						</ReferenceWindowSlot>
					);
				})}
			</ReferenceWindowViewport>

			{/* A Reveal moves focus onto a row that is a row rather than a
			    control, so what a screen reader announces on arrival is whatever
			    the row happens to contain — and in read mode that is a name and
			    some values, with nothing to say which of them was
			    asked for. This says it outright, and only once a Reveal has
			    actually landed; the mark on the row is what says it to everyone
			    else. */}
			<VisuallyHidden role="status" data-testid="reference-read-reveal-notice">
				{revealedRow
					? `Revealed ${referenceDisplayName(revealedRow, names)}`
					: ""}
			</VisuallyHidden>
		</Box>
	);
}
ReferenceReadValue.displayName = "ReferenceReadValue";

interface ReferenceReadRowProps {
	row: ReferenceRow;
	/** What the row shows for the Content it points at — the resolved name, or
	 * the id where none resolved. */
	name: string;
	/** Its Content's address, where the Adapter answered one (ADR-0031). */
	href: string | null;
	/** Hands this row's node to the tree, so a Reveal can land on it without
	 * querying a document that may hold several trees. */
	registerNode: (key: string, node: HTMLElement | null) => void;
	/** Whether this Reference's own branch is shut. */
	folded: boolean;
	/** Whether the last Reveal landed here — marked until the next one. */
	revealed: boolean;
	onToggle: (key: string) => void;
	/** The Fields of this Reference's Reference Spec, already filtered to the
	 * ones an Author was asked for. */
	specFields: Field[];
	renderChild: ReadProps<ReferenceSettings>["renderChild"];
}

/** One row of the read-mode tree: its name at its depth, its fold control, and
 * whatever the Reference says about the pointing. */
function ReferenceReadRow({
	row,
	name,
	href,
	registerNode,
	folded,
	revealed,
	onToggle,
	specFields,
	renderChild,
}: ReferenceReadRowProps) {
	// One stable callback rather than a fresh closure per render: React detaches
	// and reattaches a ref whose identity changed, which is churn on exactly the
	// large trees folding exists for.
	const setRowRef = useCallback(
		(node: HTMLElement | null) => {
			registerNode(row.key, node);
		},
		[registerNode, row.key],
	);

	return (
		<Box
			ref={setRowRef}
			as="span"
			display="block"
			// A row is not a control, and this does not make it one: it is -1, so
			// it never joins the tab order and nothing changes for someone tabbing
			// through the page. It exists so a Reveal can put focus *on the
			// Reference*, which is what lets a screen reader arrive at the row.
			tabIndex={-1}
			ml={`${String(row.depth * INDENT_WIDTH)}px`}
			borderLeftWidth="2px"
			borderColor="border"
			pl="3"
			// An outline rather than a border: a marked row must not move, or the
			// mark would restructure the very list it is describing. Dashed, as
			// the editable tree draws a Reveal.
			{...(revealed
				? {
						outline: "2px dashed",
						outlineColor: "accent",
						outlineOffset: "1px",
					}
				: {})}
			data-testid="reference-read-row"
			// The row's depth, for a test to read and for a Consumer to style
			// against without measuring pixels — the same attribute the editing
			// control puts on its rows.
			data-depth={row.depth}
			// Whether the last Reveal landed here, on the same terms the editable
			// tree offers it — and said to a screen reader as well as drawn,
			// because a mark that only exists as an outline is a mark half the
			// Authors here never get.
			data-revealed={revealed ? "true" : undefined}
			aria-current={revealed ? "true" : undefined}
		>
			<Box as="span" display="flex" alignItems="center" gap="1">
				{referenceHasBranch(row) ? (
					<IconButton
						aria-label={folded ? `Expand ${name}` : `Collapse ${name}`}
						aria-expanded={!folded}
						size="xs"
						variant="ghost"
						onClick={() => onToggle(row.key)}
					>
						{folded ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
					</IconButton>
				) : (
					// Keeps the names of siblings on one line whether or not they
					// carry a branch — the editing control's rule, for the same
					// reason.
					<Box as="span" display="block" width="6" flexShrink={0} />
				)}
				<ReferenceName
					name={name}
					href={href}
					as="span"
					display="block"
					data-testid="reference-read-name"
				/>
			</Box>
			{/* A Reference's values are its Fields' record (ADR-0032): a Field
			    hidden, or whose Condition does not hold against them, is not
			    shown, as the values drawer does not render it. */}
			{shownInRecord(specFields, row.reference.values).map((specField) => (
				<Box
					key={specField.config.api_accessor}
					as="span"
					display="flex"
					gap="2"
					alignItems="baseline"
					data-testid="reference-read-value"
				>
					<Text as="span" fontSize="sm" color="fg.muted" flexShrink={0}>
						{specField.config.name}
					</Text>
					{/* A Reference Spec's Field is an ordinary Field, so its value
					    reads the way any Field's value reads — a number through the
					    number plugin's cell, a boolean as Yes or No. Nothing here
					    has a case for either. */}
					<Box as="span" display="block" minWidth="0">
						{renderChild(
							specField,
							row.reference.values?.[specField.config.api_accessor],
						)}
					</Box>
				</Box>
			))}
		</Box>
	);
}
ReferenceReadRow.displayName = "ReferenceReadRow";
