---
status: accepted
---

# A Condition is evaluated as `hidden` is, among siblings, and Blocks take an item cap

Decided in a Planning Session of knkCS/agent-control-plane on 2026-12-09, for the Map "Model Blueprints from XML, DTD and XSD in a Modeling Flow of the Spec Studio" (knkCS/agent-control-plane#1384, its decision knkCS/agent-control-plane#1386).

`config.condition` (`{field, operator, value}`) has been part of the Field envelope since the first Spec design, in TS and Go alike, but nothing evaluates it: the renderer shows a conditional Field always, `validateValue` and Go's `ValidateValue` require it whatever the controlling Field holds, and `validateSpec` accepts a Condition naming a Field that does not exist. The spec editor lists the missing authoring UI as a known limitation because of it.

A generated Blueprint now needs it. The Modeling Flow of the agent control plane turns a DTD's one-off choice (the genres of a journal article, say) into one Blueprint with a `select` as the switch and a Condition on the Fields only some alternatives have. While a Condition is not evaluated, such a Field cannot be `required`: it would fail every other alternative. The same derivation turns a choice whose alternatives have nested shapes into Blocks holding at most one Block, and Blocks is the one repeating type without `min_items` and `max_items`.

The data contract freezes with the first Blueprint Release (ADR-0024). What a Condition means is part of it, so it is settled now.

## The decision

### A false Condition makes the Field hidden

- **A Field whose Condition does not hold is treated exactly as a `hidden` Field is (#223 D4):** the form does not render it, read mode does not show it, and it is never `required`, nor is any Field inside it, at any depth. A value it holds is still checked against its type.
- **A value left behind is no error.** When the Author switches the controlling `select` from one alternative to another, the Fields of the first keep their values in the form and in stored data. They are not stripped on save. Switching back shows them again. Rejecting such a value would make every stored Content that changed its switch invalid, and a rule once relaxed may never tighten again (ADR-0019): the loosest rule is the one we can still change.
- **A Field whose Condition holds is an ordinary Field**: `required` applies as written.
- **Search texts and edges follow `hidden` too.** `texts` yields nothing for a Field whose Condition does not hold, nor for anything inside it, unless its own `search` is set, as for a hidden Field (#223 D4). `edges` yields its edges like any other Field's, as a hidden Field's are, so the Content Graph stays complete whatever the switch says.

### Whose value a Condition reads

- **`condition.field` names a sibling**: a Field of the same record, by its Accessor. A record is the data's root, a row of a Group or Virtual Table, a Fieldset's record, a Block, or a Reference's values. Markers (Sections, Tabs, Cards) are no boundary: two Fields on different Tabs of one record are siblings.
- **The controlling Field holds a value**: neither a Marker nor a container (`group`, `virtual_table`, `blocks`, `fieldset`, `reference`, `rich_text`). A Condition does not name itself.
- **Conditions chain.** A Field whose controlling Field is hidden, by `hidden` or by its own Condition, is hidden too. A cycle of Conditions is an error of the Spec.

### What the operators mean

The controlling value is read in canonical form (ADR-0021).

| Operator | Holds when |
|---|---|
| `eq` | the controlling value equals `value` (JSON equality, numbers as numbers) |
| `neq` | it does not; an Unset controlling value is unequal to everything |
| `in` | the controlling value is one of the items of `value`, a list; for a controlling value that is itself a list (`checkboxes`, `list`), at least one of its items is |
| `not_in` | `in` does not hold |
| `exists` | the controlling value is not Unset; `value` is Unset |

An Unset controlling value makes `eq`, `in` and `exists` false and `neq` and `not_in` true.

`eq` and `neq` compare against one scalar (a string, a number or a boolean), and `in` and `not_in` against a list of scalars. An object, or a list holding one, is no valid `value`.

### `validateSpec` checks a Condition

TS's `validateSpec` and Go's settings validation report a Condition that names no sibling (`unknown_field`), names a Marker or a container (`not_a_value`) or itself (`self`), has an operator outside the five (`unknown_operator`), carries a `value` that does not fit its operator (`invalid_value`: `in` and `not_in` need a list of scalars that is not empty, `eq` and `neq` a scalar, `exists` none), or closes a cycle (`cycle`). Each is one new error code, `invalid_condition`, at the Field's `config/condition`, its `reason` param naming which. A new code is an addition (ADR-0019).

### Blocks take `min_items` and `max_items`

`blocks` gains the two optional settings `group` and `virtual_table` have, with the same meaning and the same error codes (`too_small`, `too_many_items`), checked in TS and Go and honoured by the form: at `max_items` no Block can be added, at `min_items` none can be removed. Both are optional keys: an addition.

## Considered Options

- **A false Condition's value is an error, or is stripped on save.** Rejected: switching an alternative would invalidate or silently drop what an Author wrote, and once frozen the stricter rule could never be loosened into the kinder one without a release that changes stored data.
- **`condition.field` as a path to any Field of the Spec.** Rejected for now: a path across rows has no single value to read (which row?), and the case that needs it, a switch at the root governing Fields inside rows, has not come up. A path can be added later as a new key without changing what an Accessor means.
- **A Condition evaluated only in the renderer.** Rejected: stored data and the form must give the same answer (ADR-0018), or Go refuses on save what the form let through.
- **Leaving Blocks uncapped, and the derivation using a Fieldset per alternative instead.** Rejected: a Fieldset per alternative needs a Condition on each and still lets several be filled, where a Block of one Type says "exactly one of these shapes".

## Consequences

- `specToZodSchema` can no longer be a fixed shape for a Spec with Conditions: a conditional Field is optional in the shape and required, when its Condition holds, by a refinement over its record.
- The conformance fixtures of `validate-spec`, `validate-value` and `texts` gain cases for every operator, chaining, a cycle, a left-behind value and the Blocks caps, so that TS and Go answer alike.
- The spec editor's authoring UI for Conditions stays a known limitation; this ADR is the semantics it will author.
- A generator, the agent control plane's Modeling Flow among them, may mark a conditional Field `required` once it targets the release that carries this.
