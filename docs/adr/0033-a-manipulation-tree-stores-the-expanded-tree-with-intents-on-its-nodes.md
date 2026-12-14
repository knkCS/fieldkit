---
status: accepted
---

# A Manipulation Tree stores the expanded tree, with Intents, modes and origin on its nodes

Decided in a Planning Session of knkCS/fieldkit on 2026-12-14, while shaping the Spec that ports knkCMS core's manipulation tree editor to fieldkit, so that contenthub can replace core for Titles.

`manipulation_tree` has been in the publishing package since 0.18.0 (#219) as a data contract only: a Reference Tree whose nodes carry an Intent (`include`, `exclude`, `replace`, `annotate`), shown read-only by `UnportedField`. Core's field, which it replaces, stores four layers in one value — `includes`, `manipulations` (exclude in three modes, replace with `targets`/`with`/`covered`, unresolved ones by `sourceId`), the materialized `nodes` and an undo log of `events` — and only its server-side import derives the nodes from the intents; its editor changes the nodes and records no intent, so a re-import silently overwrites the editor's work. knkboor/general's glossary calls the intents the record and the node tree a read model.

## The decision

- **The value is the expanded tree.** Every node names one Content, pinned, and carries its Intent; there is no separate list of intents and no event log. Pins per node, `SetPins` (contenthub ADR 0025), the Content Graph's edges (contenthub ADR 0009) and Compare/Merge per node (ADR-0023) all read this one tree, and the editor changes the record itself.
- **`exclude` and `replace` take a `mode`**: `itemWithChildren` (the default; the node and its branch), `itemOnly` (the node alone: an `exclude`'s children move up into its place in the output, a `replace` keeps them) or `childrenOnly` (the node stays and counts as included, with its Reference Spec `values` and an `include` edge; its children are left out, or replaced by `with` as one). A `childrenOnly` node also covers children a later re-expansion brings. The names are core's and knkboor/general's, so migrating maps one to one.
- **A run of nodes is replaced as one.** The run's first node is the `replace`, its `covers` listing the `_id`s of the other nodes in reading order; each of those is an `exclude` with `itemWithChildren`. A run may cross a parent's end, as core's import builds it (`levelsUp`). Each covered node follows the first in reading order, no visible node lies between them, and none is covered twice.
- **A node records where it came from: `origin`** — `toc` for a node expanded from a Content's table of contents, `manual` for one an Author placed by hand. A `toc` node is excluded, never deleted: deleting it would bring it back as new on the next re-expansion. Document roots and `manual` nodes are deleted.
- **A `toc` node moved by hand carries `moved: true`.** Re-expansion keeps a moved node where the Author put it, and puts every other `toc` node where the new table of contents has it.
- **Re-expansion is the editor's**, per document root, through the reference Adapter's optional `toc` method and a pure function in `/schema`: nodes are matched within the document by Content id and occurrence, keep `_id`, Intent, mode, `values`, `covers` and `moved`, and take the new Pin; new nodes arrive as `include`; vanished nodes go, and the change is shown to the Author as a diff before it applies. It is an ordinary edit of the form, so it lands in the Branch of a Change Set, as contenthub ADR 0009 requires.
- **A gap is a node without a Pin**: nothing was In Force on the date the host expanded at. The contract already allows it.

## Considered options

- **Store the intents and derive the tree (knkboor/general's model, core's engine input).** Rejected: the tree would be a read model the editor cannot edit directly, Pins and edges would need it materialized anyway, and core shows what keeping both costs — two truths, kept in step only by the import. It contradicts knkboor/general's glossary entry "Intent", which calls the materialized tree a read model; this ADR is the reason the two differ.
- **Standing excludes on targets absent from the tree, and unresolved intents.** Not stored: they have no node to live on. An import that meets one reports it, and what to keep of it is the import's (knkCMS core parity, `manipulation_tree`). An Author excludes a new paragraph after re-expansion; a `childrenOnly` node covers new children of its own.
- **`childrenOnly` as an editor action marking each child.** Rejected: it is one decision of the Author, undone at once, one gap for one NA-Vermerk, and it would not cover a child a later release adds.
- **Keep core's undo log.** Rejected: it grows without bound in the stored value. The form's discard, the Change Set's history and confirmation before destructive actions stand in for it.
- **TOC nodes fixed in place.** Rejected by the Operator: Authors move paragraphs of a law within a Title; `moved` is what lets a re-expansion respect it.

## Consequences

`mode`, `covers`, `origin` and `moved` are new, optional node keys in TS, Go, the publishing Catalogue and the conformance fixtures; the contract only grows (ADR-0019), and a node without them reads as before (`exclude` and `replace` as `itemWithChildren`, `origin` unknown and treated as `toc` under a document root). Edges: a `childrenOnly` node yields `include`; its children yield what their own Intent says. Applying the Intents for export, print or an NA-Vermerk stays contenthub's and the template service's.
