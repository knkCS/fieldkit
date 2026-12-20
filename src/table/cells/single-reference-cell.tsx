import { CountCell } from "@knkcs/anker/components";
import { useMemo } from "react";
import type { CellProps } from "../../schema/plugin";
import { asReference } from "../../schema/reference";
import {
	NamedReferencesCell,
	useCanNameReferences,
	useReferenceCountProps,
} from "./reference-cell";

/**
 * The referenced Content at table density.
 *
 * Inside a `FieldKitProvider` whose reference Adapter has `fetch`, a set value
 * shows its Content's name, linked where `hrefFor` answers an address
 * (ADR-0031) — the count while the name is on its way, the id where the
 * Adapter has none (ADR-0008, amended). Without the Adapter, or outside a
 * provider, it says `1 reference`: an id is not a name, and this cell and the
 * tree Field's are the same words over the same convention, so a column of
 * one and a column of the other read alike. An unset value is the empty cell.
 *
 * SpecForm's read mode bypasses this cell and resolves the name itself — see
 * `SingleReferenceReadValue`.
 */
export function SingleReferenceCell({ field, value }: CellProps) {
	const reference = asReference(value);
	const id = reference?.id;
	const entries = useMemo(() => (id ? [{ key: "0", id, depth: 0 }] : []), [id]);
	const countProps = useReferenceCountProps("single_reference", entries.length);
	const canName = useCanNameReferences();
	if (!canName || entries.length === 0) return <CountCell {...countProps} />;
	return (
		<NamedReferencesCell
			field={field}
			typeId="single_reference"
			entries={entries}
		/>
	);
}
SingleReferenceCell.displayName = "SingleReferenceCell";
