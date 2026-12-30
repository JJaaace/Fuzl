---
name: fuzl-ui-review
description: Inspect rendered Fuzl layouts, motion, accessibility or user-facing flows.
---

# Fuzl UI review

Use [Browser setup](../../../docs/BROWSER_SETUP.md) for local verification and [Design](../../../docs/DESIGN.md) for relevant previews and interaction examples. Exercise changed screens and states in the running app. Match viewport, keyboard and reduced-motion coverage to the change. Use `/?design=logos` and **Replay Light the fuse** for logo and intro motion. `node scripts/preview-logos.mjs` and `node scripts/preview-dot-field.mjs` check static geometry.

Preserve drafts and unapplied edits, explicit Analyze/Read actions, provider disclosures, review labels, source links, acceptance and stale/replacement controls, and saved-session behavior.

Tie findings to observed screens or interactions and fix confirmed issues in scope. If rendering is unavailable, still verify what you can offline and give exact replay steps for missing visual or motion checks. Report rendered, static and hosted evidence separately.
