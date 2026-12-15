// src/publishing/fields/manipulation-tree-read.tsx
import { Box } from "@chakra-ui/react";
import { useMemo, useState } from "react";
import {
	ReferenceFind,
	useReferenceFindShortcut,
} from "../../renderer/fields/reference-find";
import {
	type ReferenceReveal,
	ReferenceTree,
} from "../../renderer/fields/reference-tree";
import { useResolvedContentNames } from "../../renderer/hooks/use-resolved-content-names";
import { useFieldKit } from "../../renderer/provider";
import type { ReadProps } from "../../schema/plugin";
import { readReferenceTree } from "../../schema/reference-tree";
import type { ManipulationTreeSettings } from "../field-types/manipulation-tree";
import { useManipulationTreeLabels } from "./manipulation-tree-labels";
import { leftOut, manipulationMarks } from "./manipulation-tree-model";
import {
	ManipulationPin,
	ManipulationRowContent,
} from "./manipulation-tree-row";

/** Nothing read mode does writes; the tree is handed this for its writes. */
const IGNORE_WRITES = () => {};

/**
 * A Manipulation Tree in read mode (ADR-0033): the same tree the editor
 * draws — the same rows, folds, Find and window, the same marks (Intent and
 * mode, `moved`, Gap) and the same Pin labels — with no editing action: no
 * grip, no strip, no menu, no Pin choice.
 */
export function ManipulationTreeRead({
	field,
	value,
}: ReadProps<ManipulationTreeSettings>) {
	const { adapters } = useFieldKit();
	const accessor = field.config.api_accessor;
	const labels = useManipulationTreeLabels();
	const rows = useMemo(() => readReferenceTree(value), [value]);
	const { names, nameState } = useResolvedContentNames(
		rows.map((row) => row.reference.id),
		accessor,
	);
	const find = useReferenceFindShortcut();
	const [reveal, setReveal] = useState<ReferenceReveal | null>(null);

	return (
		<Box onKeyDown={find.onKeyDown}>
			<ReferenceTree
				rows={rows}
				value={value}
				names={names}
				hrefFor={adapters.reference?.hrefFor}
				readOnly
				onChange={IGNORE_WRITES}
				reveal={reveal}
				label={field.config.name}
				labelActions={
					<ReferenceFind
						rows={rows}
						names={names}
						nameState={nameState}
						searchRef={find.searchRef}
						onReveal={(key) =>
							setReveal((last) => ({
								key,
								token: (last?.token ?? 0) + 1,
								focus: false,
							}))
						}
					/>
				}
				renderRowContent={(row, context) => (
					<ManipulationRowContent
						name={context.defaultContent}
						marks={manipulationMarks(row.reference, labels)}
						dimmed={leftOut(row.reference)}
					/>
				)}
				renderRowActions={(row, context) => (
					<ManipulationPin
						contentId={row.reference.id}
						pin={row.reference.pin}
						name={context.name}
						fieldId={accessor}
						readOnly
						labels={labels}
						onChange={IGNORE_WRITES}
					/>
				)}
			/>
		</Box>
	);
}
ManipulationTreeRead.displayName = "ManipulationTreeRead";
