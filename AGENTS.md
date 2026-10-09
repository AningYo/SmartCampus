# SmartCampus — Project Instructions

## Design contract
Before UI work, read docs/design/DESIGN_SYSTEM.md, VISUAL_GUIDELINES.md, MOTION_GUIDELINES.md and COMPONENT_GUIDELINES.md in full. PAGE_INVENTORY.md describes migration status.
The approved Homepage B at d0dce80 is the direct visual baseline. User-approved refinement: B only (including default/legacy A URLs), no exploration toolbar, compact 校园助手 + AI identity, pixel-sprout brand mark. Preserve the remaining layout, routes, business controls, Mock models, storage keys and workflows; do not import another visual system.
Use dist/design-tokens.css and dist/components.js. New page styles must be scoped. Never globally recolor unmigrated repair/admin/progress/Staff pages. Do not turn business pages into pixel/game UIs.
Current authorized stage: design extraction + learning migration only. Later pages need explicit task scope. No new backend, dependencies, real AI, automatic approval or dispatch.

## Verification
Run node --check for edited JS modules and node --test tests/*.test.mjs.
Compare homepage computed styles and desktop/mobile screenshots after shared component changes. Verify task filters, details, completion/reversal and course expansion; preserve user's unrelated Mock records.
Use apply_patch for source edits. Keep changes recoverable in Git; never hard-reset user work. Keep owner-private Sites identity and audience unchanged.

## Project management initialization (2026-10-09)
The current user-authorized phase is project audit, planning, collaboration infrastructure and GitHub repository/branch setup. This supersedes the earlier stage label above for project management only; all design and business boundaries remain in force. No substantive feature development until the project owner approves specific next-stage tasks.
Read docs/Project-Index.md, docs/Product-Baseline.md, docs/Architecture-Baseline.md and docs/Collaboration.md before taking a task. Reuse docs/design/ as the design authority. Do not replace this file or duplicate approved design rules.
The project owner decides requirements, priorities and major changes. The primary project lead owns integration, task state, architecture and decision records. product_manager owns product/course mapping; ui_ux_designer owns design proposals; developer owns task-scoped code and necessary tests; qa_reviewer independently reviews and returns evidence without editing the reviewed code.
Only edit task-allowed paths. Cite actual files, commits and observed results. Distinguish implemented mock behavior from production capability, failed checks from checks not run, and missing evidence from missing implementation. Do not invent course requirements or count AI Agents as human team members.
Use one branch and one Worktree per independent development task. Preserve unrelated changes and browser Mock data. Shared files and integration have a single designated owner. No hard reset, force push, automatic merge, production release or recursive delegation.
Before implementation, require a task card with approved requirement IDs, input versions, base SHA, scope, allowed paths, dependencies and observable acceptance criteria. Handoff must include changed files, precise commit, checks, limitations and rollback. Independent QA then project-lead integration and owner acceptance are separate steps.
main is the accepted integration baseline; develop is the next-stage integration branch. Task branches are feature/<task-id>-<slug>, fix/<task-id>-<slug> or docs/<task-id>-<slug>. Do not directly push future feature work to main. GitHub protection availability must be recorded accurately; process rules do not imply server enforcement.
