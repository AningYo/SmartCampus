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
