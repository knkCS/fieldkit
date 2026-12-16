# Leave out parts of a Title

As an Author, I want to leave out nodes of a Title in three modes and bring them back, so that I express every Nicht-Abbildung.

## Context

A node of a Manipulation Tree is left out by giving it the Intent `exclude` with a mode: `itemWithChildren` (the node and its branch), `itemOnly` (the node alone, its children moving up) or `childrenOnly` (only its children) (ADR-0033). A left-out node stays in the tree, so that a Re-Expansion does not bring it back as new. The actions are in each row's menu, and a selection box on each node below the top level lets the Author act on several nodes at once.

## Acceptance Criteria

1. A node's menu offers "leave out" (`exclude`, `itemWithChildren`), "leave out this node only" (`itemOnly`) and "leave out its children" (`childrenOnly`); choosing one sets the node's `intent` and `mode` in the form value.
2. A left-out node stays in the tree, greyed out with its mode shown; with `itemOnly` its children are marked as moved up; with `childrenOnly` the node itself stays normal and its children are greyed out.
3. "Bring back" on a left-out node sets it to `include` and removes `mode`.
4. Several selected nodes can be left out in one action.
5. Leaving out a node with annotation values asks for confirmation that they are lost.
6. A switch hides left-out nodes, showing the tree as it will be printed (children of an `itemOnly` node shown in its place).

## Evidence

Checked at commit `9c57c660c56c551929528980af8ad7ce53b964b6`. Tests were run with Vitest from a scratch copy of that commit (the sandbox cannot fetch the `@knkcms/knkeditor-*` devDependencies of the opt-in `/rich-text` subpath, ADR-0026). Every test named below passed there, and the full suite passed in CI's `check` job on the same commit (job 152937365274).

- AC1: In `src/publishing/fields/__tests__/manipulation-tree-field.test.tsx`, the three cases "Leave out sets exclude and itemWithChildren", "Leave out this node only sets exclude and itemOnly" and "Leave out its children sets exclude and childrenOnly" each store `intent: "exclude"` with that mode on the chosen node and leave its branch `include`.
- AC2: "greys a left-out node and its branch, with its mode" (mark "Left out", node and child dimmed, sibling not), "marks an itemOnly node's children as moved up" ("Left out · this node only" on the dimmed node, "Moved up" on its undimmed child) and "keeps a childrenOnly node normal and greys its children" ("Left out · its children", node undimmed, child dimmed) all passed. The `Edit` story shows "Dogs of the world" greyed with "Left out · this node only".
  ![A node left out alone, greyed with its mode](assets/leave-out-parts-of-a-title/ac2-left-out-node.png)
- AC3: "brings a left-out node back as an include without mode": "Bring back" stores `intent: "include"` with no `mode` property, and the row is no longer dimmed.
- AC4: In "leaves out every selected node in one action, and offers no root to select", ticking two nodes offers "Leave out 2 selected", which sets both to `exclude`/`itemWithChildren` and leaves their branches `include`.
- AC5: In "asks before leaving out a node with values; cancelling changes nothing", a dialog about the values opens. Cancel leaves the value as it was, and confirming stores the node as `exclude`/`itemWithChildren` without its `values`.
- AC6: In "shows the tree as printed: left-out nodes hidden, itemOnly children in their place", the "As printed" switch goes from 5 rows to 3. The left-out nodes are gone, the `itemOnly` node's child shows at its depth (1), the value is untouched, and switching back shows 5 rows. "offers the as-printed switch in read mode too" passed as well.

## Shaped by

- knkCS/fieldkit#482: created
