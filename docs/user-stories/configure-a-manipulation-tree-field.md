# Configure a Manipulation Tree Field

As a Blueprint author, I want to configure a Manipulation Tree Field in the spec editor, so that a Title Blueprint can hold one.

## Context

The `manipulation_tree` plugin's settings editor, in the config panel's Type settings tab of `SpecEditor`, is the Reference Field's editor unchanged. That covers the Blueprints, with a linked Reference Spec per Blueprint, the embedded Reference Spec `spec`, `pin_mode`, `max_items` and `max_depth`. It adds `replacement_blueprints` through the Blueprint picker and the node-level Reference Spec `annotation_spec`, edited as `spec` is. Each setting honours a lock (ADR-0011).

## Acceptance Criteria

1. The config panel of a `manipulation_tree` Field offers `blueprints` with a linked Reference Spec per Blueprint, the embedded `spec`, `pin_mode`, `max_items` and `max_depth` as a Reference Field does.
2. It offers `replacement_blueprints` through the Blueprint picker.
3. It offers editing `annotation_spec`'s Fields as `spec` is edited; the saved settings pass `validateSpec`.

## Evidence

Checked at commit `9c57c660c56c551929528980af8ad7ce53b964b6`. Tests were run with Vitest from a scratch copy of that commit (the sandbox cannot fetch the `@knkcms/knkeditor-*` devDependencies of the opt-in `/rich-text` subpath, ADR-0026). All 10 tests of `src/editor/field-settings/__tests__/manipulation-tree-settings.test.tsx` passed there, and the full suite passed in CI's `check` job on the same commit (job 152937365274).

- AC1: In `src/editor/field-settings/__tests__/manipulation-tree-settings.test.tsx`, "offers the Reference settings, the replacement Blueprints and the annotation Spec" finds "Blueprints", "Pin references to", "Maximum references", "Maximum depth" and the Reference Spec editor in the Type settings tab. A scratch probe on the same panel (not committed), with the Field holding `blueprints: [{blueprint: "law"}]`, found the "Reference Spec for law" picker. Choosing "Law attributes" stored `blueprints: [{blueprint: "law", spec_blueprint: "law-attrs"}]`. "keeps the replacement Blueprints and the annotation Spec when a Reference setting changes" passed too.
- AC2: "stores the replacement Blueprints the Author picks, leaving the others alone" and "shows stored replacement Blueprints by name" passed: the "Replacement blueprints" Blueprint picker stores `replacement_blueprints` and shows the names. "honours locked replacement Blueprints and a locked annotation Spec (ADR-0011)" passed too.
- AC3: "adds an annotation Field to annotation_spec, not to spec, and drills into it", "offers only the types a Reference Spec may hold for an annotation", "re-opens and removes an annotation Field declared earlier" and "drills into an annotation Field from its Edit button" all passed. In "saves settings that pass validateSpec with the publishing types", Blueprints, replacement Blueprints, `max_depth`, a `spec` Field and an `annotation_spec` Field are picked in the panel, and `validateSpec` on the saved Field answers `valid: true` with no field errors.

## Shaped by

- knkCS/fieldkit#482: created
