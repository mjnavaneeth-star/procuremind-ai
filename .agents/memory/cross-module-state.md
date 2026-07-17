---
name: Cross-module state sharing
description: How Pulse metrics and AI insights flow from the Pulse page to the Executive Dashboard.
---

## Rule
`PulseContext` (at `src/contexts/pulse-context.tsx`) is the shared state bridge between `SpendIntelligence` (spend.tsx) and `Dashboard` (dashboard.tsx). Pulse writes to it; Dashboard reads from it.

**Why:** The Dashboard needs live Pulse KPIs without a second API call or re-parsing the file. A lightweight React context was chosen over localStorage (no serialization) or URL state (too large) because the data is session-scoped and the pages share the same React tree.

**How to apply:**
- `PulseProvider` wraps the router in `App.tsx` — it must remain above `<Router>` in the tree.
- `SpendIntelligence` calls `setSharedMetrics(parsed)` after a successful parse and `setSharedInsights(result)` after AI insights generation. Clicking "New File" clears both (`null`).
- `Dashboard` reads `{ metrics, insights, setInsights }` from `usePulseContext()`. It shows professional empty states (never mock values) when `metrics === null`.
- If Lex or Atlas ever gain cross-page state, follow the same pattern: a dedicated context provider in `src/contexts/`, wrapped at App level.
