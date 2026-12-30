---
name: fuzl-extraction-eval
description: Evaluate Fuzl changes to planning extraction, screenshot transcription or source validation.
---

# Fuzl extraction evaluation

Use [AI integration](../../../docs/AI_INTEGRATION.md) for text extraction, [Screenshots](../../../docs/SCREENSHOTS.md) for transcription and [Gemini setup](../../../docs/GEMINI_SETUP.md) when provider configuration matters. Evaluate transcription and planning extraction separately.

Start with synthetic fixtures. Cover the affected evidence, ambiguity or lifecycle edge cases, such as missing versus zero budgets, unknown currency, tentative dates, attribution, corrections or overlapping screenshots. Verify source references, visible uncertainty and explicit acceptance. Check that malformed output or late responses cannot replace current work.

Identify the failing stage, field and rule before changing prompts or validators. Preserve validation and keep unsupported claims visible as failures. Keep private source material out of fixtures and reports.

`npm run eval:live` and `npm run eval:screenshots` are live tools. Use synthetic input and stop at the authorized request cap or a quota, billing or account blocker. Report offline and live outcomes separately, including actual live attempts and available latency, usage or cost.
