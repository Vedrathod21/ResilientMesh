# Optional AI Emergency Assistant (Phase 6 concept)

## Intent
On-device, offline-capable helper that drafts SOS text, summarises incoming mesh alerts, and suggests next actions (move to high ground, share location, conserve battery).

## Constraints
- Must work **without internet**
- Prefer tiny on-device models (e.g. quantized LLM / rule templates) or pure rule-based assistant for MVP
- Never block message send path on model inference
- Clearly label generated text as AI-assisted

## MVP approach (recommended before any model weights)
1. Template library: “SOS: [name] at [lat,lon], need [medical/evac/supply], [N] people”
2. Checklist prompts after SOS: location shared? radio bridged? battery saver on?
3. Later: optional on-device LLM for paraphrasing only

## Status
Design note only — not implemented in the Android UI of this package.
