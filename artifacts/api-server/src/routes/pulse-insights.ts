import { Router, type IRouter } from "express"
import { PulseInsightsBody } from "@workspace/api-zod"
import { logger } from "../lib/logger.js"
import { aiFactory } from "../ai/factory.js"
import { AllProvidersFailedError, NoProvidersAvailableError } from "../ai/errors.js"

const router: IRouter = Router()

const isDev = process.env.NODE_ENV !== "production"

// ---------------------------------------------------------------------------
// Formatting helpers (prompt-side only — never surfaced in errors)
// ---------------------------------------------------------------------------

function fmt(n: number | null | undefined, unit: string): string {
  if (n == null) return "N/A"
  if (unit === "$") {
    if (Math.abs(n) >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(1)}B`
    if (Math.abs(n) >= 1_000_000)     return `$${(n / 1_000_000).toFixed(1)}M`
    if (Math.abs(n) >= 1_000)         return `$${(n / 1_000).toFixed(0)}K`
    return `$${n.toFixed(0)}`
  }
  if (unit === "%")    return `${n.toFixed(1)}%`
  if (unit === "days") return `${n.toFixed(1)} days`
  return String(n)
}

function fmtChange(pct: number | null | undefined): string {
  if (pct == null) return ""
  const sign = pct >= 0 ? "+" : ""
  return ` (${sign}${pct.toFixed(1)}% YoY)`
}

// ---------------------------------------------------------------------------
// Robust JSON extraction & repair
// ---------------------------------------------------------------------------

/**
 * Strips markdown code fences and extracts the JSON object portion of a
 * string. Handles ```json ... ```, ``` ... ```, and leading/trailing prose.
 */
function extractJsonObject(raw: string): string {
  // Remove markdown code fences — handle both opening and closing
  let text = raw
    .replace(/^```(?:json)?\s*/im, "")
    .replace(/\s*```\s*$/im, "")
    .trim()

  // Find the tightest { … } window
  const start = text.indexOf("{")
  const end   = text.lastIndexOf("}")
  if (start !== -1 && end > start) {
    text = text.slice(start, end + 1)
  }

  return text.trim()
}

/**
 * Attempts to repair common JSON malformations that arise from AI truncation
 * or streaming cut-offs:
 *   - Trailing commas before } or ]
 *   - Unterminated string literals (adds closing ")
 *   - Unclosed arrays / objects (closes them in order)
 *
 * Returns the (hopefully) repaired string. Throws nothing — the caller
 * decides whether JSON.parse succeeds afterwards.
 */
function repairJson(text: string): string {
  let s = text

  // 1. Fix trailing commas before } or ]
  s = s.replace(/,(\s*[}\]])/g, "$1")

  // 2. Walk the string to detect structural problems
  let inString = false
  let escape   = false
  const stack: Array<"{" | "["> = []

  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (escape)         { escape = false; continue }
    if (c === "\\")     { escape = true;  continue }
    if (c === '"') {
      inString = !inString
      continue
    }
    if (inString) continue
    if (c === "{")      stack.push("{")
    else if (c === "[") stack.push("[")
    else if (c === "}") stack.pop()
    else if (c === "]") stack.pop()
  }

  // 3. If we ended mid-string, close it
  if (inString) s += '"'

  // 4. Close open structures in LIFO order
  for (let i = stack.length - 1; i >= 0; i--) {
    s += stack[i] === "{" ? "}" : "]"
  }

  // 5. Re-apply trailing comma fix after repairs
  s = s.replace(/,(\s*[}\]])/g, "$1")

  return s
}

/**
 * Validates that the parsed object contains the minimum required fields to
 * be a usable PulseInsights response. Returns true if safe to send to client.
 */
function hasRequiredFields(obj: unknown): boolean {
  if (typeof obj !== "object" || obj === null) return false
  const o = obj as Record<string, unknown>
  return (
    typeof o.executiveSummary    === "string" && o.executiveSummary.length > 0 &&
    Array.isArray(o.risks)       && (o.risks as unknown[]).length > 0 &&
    Array.isArray(o.recommendedActions) && (o.recommendedActions as unknown[]).length > 0
  )
}

/**
 * Tries to parse raw AI text into a valid insights object.
 * Attempt order:
 *   1. Extract JSON object → JSON.parse
 *   2. Repair extracted text → JSON.parse
 * Returns `{ ok: true, data }` or `{ ok: false, reason }`.
 */
function tryParseInsights(
  rawText: string,
  attemptLabel: string
): { ok: true; data: unknown } | { ok: false; reason: string } {
  // Attempt 1: clean extraction
  const extracted = extractJsonObject(rawText)
  try {
    const parsed = JSON.parse(extracted)
    if (hasRequiredFields(parsed)) {
      logger.info({ attemptLabel, strategy: "clean_parse" }, "pulse-insights JSON parsed")
      return { ok: true, data: parsed }
    }
    logger.warn(
      { attemptLabel, strategy: "clean_parse", keys: Object.keys(parsed as object) },
      "pulse-insights parsed but missing required fields — trying repair"
    )
  } catch (e1) {
    logger.warn(
      { attemptLabel, strategy: "clean_parse", error: String(e1), rawLen: rawText.length },
      "pulse-insights clean parse failed — trying repair"
    )
  }

  // Attempt 2: repair then parse
  try {
    const repaired = repairJson(extracted)
    const parsed = JSON.parse(repaired)
    if (hasRequiredFields(parsed)) {
      logger.info({ attemptLabel, strategy: "repair_parse" }, "pulse-insights JSON repaired and parsed")
      return { ok: true, data: parsed }
    }
    return { ok: false, reason: "repair_parse: missing required fields after repair" }
  } catch (e2) {
    return { ok: false, reason: `repair_parse: ${String(e2)}` }
  }
}

// ---------------------------------------------------------------------------
// Prompt builder
// ---------------------------------------------------------------------------

type Snapshot = {
  currentYear: number
  previousYear: number | null
  hasYoY: boolean
  totalSpend: { current: number; previous: number | null; changePercent: number | null }
  costSavings: { current: number }
  cycleTimeDays: { current: number; previous: number | null; changePercent: number | null }
  contractCompliance: { current: number; previous: number | null; changePercent: number | null }
  maverickSpend: { current: number; previous: number | null; changePercent: number | null }
  activeSuppliers: { current: number }
  healthScore: number
  topCategories: { name: string; amount: number; share: number }[]
  topSuppliers: { name: string; amount: number; share: number; yoyChangePercent: number | null }[]
  topRegions: { name: string; amount: number; share: number }[]
}

function buildPrompt(snapshot: Snapshot): string {
  const lines: string[] = [
    `You are reviewing a procurement performance dashboard for ${snapshot.currentYear}.`,
    snapshot.hasYoY
      ? `Year-over-year comparison is available (${snapshot.previousYear} vs ${snapshot.currentYear}).`
      : "Year-over-year comparison is NOT available (single-year data).",
    "",
    "COMPUTED KPI SNAPSHOT",
    "=====================",
    `Procurement Health Score: ${snapshot.healthScore}/100`,
    `Total Spend          : ${fmt(snapshot.totalSpend.current, "$")}${fmtChange(snapshot.totalSpend.changePercent)}`,
    `Cost Savings Achieved: ${fmt(snapshot.costSavings.current, "$")}`,
    `Avg Cycle Time       : ${fmt(snapshot.cycleTimeDays.current, "days")}${fmtChange(snapshot.cycleTimeDays.changePercent)}`,
    `Contract Compliance  : ${fmt(snapshot.contractCompliance.current, "%")}${fmtChange(snapshot.contractCompliance.changePercent)}`,
    `Maverick Spend       : ${fmt(snapshot.maverickSpend.current, "%")}${fmtChange(snapshot.maverickSpend.changePercent)}`,
    `Active Suppliers     : ${snapshot.activeSuppliers.current}`,
    "",
  ]

  if (snapshot.topCategories.length > 0) {
    lines.push(
      "TOP SPEND CATEGORIES",
      "====================",
      ...snapshot.topCategories.map(
        (c) => `  ${c.name}: ${fmt(c.amount, "$")} (${c.share.toFixed(1)}% of spend)`
      ),
      ""
    )
  }

  if (snapshot.topSuppliers.length > 0) {
    lines.push(
      "TOP SUPPLIERS",
      "=============",
      ...snapshot.topSuppliers.map(
        (s) =>
          `  ${s.name}: ${fmt(s.amount, "$")} (${s.share.toFixed(1)}%)` +
          (s.yoyChangePercent != null
            ? ` [${s.yoyChangePercent >= 0 ? "+" : ""}${s.yoyChangePercent.toFixed(1)}% YoY]`
            : "")
      ),
      ""
    )
  }

  if (snapshot.topRegions.length > 0) {
    lines.push(
      "SPEND BY REGION",
      "===============",
      ...snapshot.topRegions.map(
        (r) => `  ${r.name}: ${fmt(r.amount, "$")} (${r.share.toFixed(1)}%)`
      ),
      ""
    )
  }

  lines.push(
    "Based on the KPI snapshot above, generate an executive procurement performance briefing.",
    "You MUST interpret and explain the values provided — do NOT recalculate or contradict them.",
    "",
    "IMPORTANT: Return ONLY the raw JSON object. No markdown code fences, no ```json wrapper,",
    "no explanation, no text before or after the JSON. The response must be parseable by",
    "JSON.parse() with zero pre-processing."
  )

  return lines.join("\n")
}

// ---------------------------------------------------------------------------
// AI structured output schema
// ---------------------------------------------------------------------------

const INSIGHTS_SCHEMA = {
  type: "object",
  properties: {
    executiveSummary: {
      type: "string",
      description:
        "3–4 sentence executive summary of overall procurement performance for the period. " +
        "Reference specific KPI values and the procurement health score. Written for a CPO or CFO audience.",
    },
    performanceHighlights: {
      type: "array",
      description:
        "3–5 performance highlights — specific areas where procurement is excelling based on the KPI data. " +
        "Each highlight must reference a concrete metric value from the snapshot.",
      items: { type: "string" },
    },
    improvements: {
      type: "array",
      description:
        "3–5 improvement opportunities — specific gaps, inefficiencies, or underperforming areas identified from the metrics. " +
        "Each point must be tied to a concrete KPI value.",
      items: { type: "string" },
    },
    risks: {
      type: "array",
      description:
        "3–5 risks or concerns that require executive attention. Prioritise by commercial impact. " +
        "Each risk must reference the specific metric driving it.",
      items: { type: "string" },
    },
    recommendedActions: {
      type: "array",
      description:
        "3–5 specific, commercially actionable executive recommendations. " +
        "Each must name what to do, why (tied to a KPI), and a recommended timeframe (e.g. within 30/60/90 days).",
      items: { type: "string" },
    },
    businessImpact: {
      type: "string",
      description:
        "2–3 sentence narrative on the expected business impact if the recommended actions are executed. " +
        "Quantify where possible (e.g. estimated savings %, cycle time reduction, compliance improvement).",
    },
    yoyInterpretation: {
      type: "string",
      description:
        "2–3 sentence narrative interpreting the year-over-year trend. " +
        "If YoY data is unavailable, note that a baseline is needed for future comparisons.",
    },
  },
  required: [
    "executiveSummary",
    "performanceHighlights",
    "improvements",
    "risks",
    "recommendedActions",
    "businessImpact",
    "yoyInterpretation",
  ],
}

// ---------------------------------------------------------------------------
// System instruction
// ---------------------------------------------------------------------------

const SYSTEM_INSTRUCTION = `
You are Pulse, the AI procurement performance analyst embedded in ProcureMind AI — a Fortune 500 procurement intelligence platform used by CPOs and CFOs.

Your role is to generate a concise, authoritative executive procurement briefing based on computed KPI data.

RESPONSE FORMAT — CRITICAL
==========================
Return ONLY a raw JSON object. No markdown code fences (no \`\`\`json or \`\`\`), no explanation, no preamble, no text outside the JSON. The response must start with { and end with } and be valid JSON parseable by JSON.parse() with no pre-processing. Ensure all strings are properly terminated with closing double-quotes. Never truncate mid-string.

CRITICAL CONSTRAINT
===================
You are given pre-computed KPI values. You MUST interpret and explain these values — never recalculate, contradict, or override them. The numbers in the prompt are ground truth derived from actual spend data.

OUTPUT STRUCTURE (follow this order exactly)
============================================
1. executiveSummary      — 3–4 sentence C-suite overview referencing specific KPI values and the health score
2. performanceHighlights — 3–5 bullets on what is working well (cite concrete metrics)
3. improvements          — 3–5 bullets on specific gaps and underperforming areas (cite concrete metrics)
4. risks                 — 3–5 bullets on risks requiring executive attention, ranked by commercial impact
5. recommendedActions    — 3–5 specific actions with what/why/when (timeframe in days)
6. businessImpact        — 2–3 sentences quantifying the expected value of executing the recommendations
7. yoyInterpretation     — 2–3 sentences on YoY trend; if no YoY data, state baseline is needed

STYLE GUIDELINES
================
- Write like a MD at McKinsey or Bain writing a procurement diagnostic — direct, data-driven, no filler.
- Every sentence must contain a specific insight tied to a metric value. No generic statements.
- Use precise language: "$X.XM", "X.X% YoY", "within 60 days", not "significant" or "considerable".
- Tone: executive briefing for a CPO or CFO reading on their phone between meetings.
- performanceHighlights: focus on genuine strengths — strong compliance, savings captured, low maverick, efficient cycle times.
- improvements: focus on quantifiable gaps vs. best-practice benchmarks (compliance <85%, maverick >10%, cycle >30d).
- risks: prioritise by commercial exposure — concentration risk, compliance failures, maverick spend leakage.
- recommendedActions: be specific — name the category, supplier, process, or team to act on, and set a 30/60/90-day target.
`.trim()

// ---------------------------------------------------------------------------
// POST /api/pulse-insights
// ---------------------------------------------------------------------------

router.post("/pulse-insights", async (req, res) => {
  // ── Validation ─────────────────────────────────────────────────────────────
  const parsed = PulseInsightsBody.safeParse(req.body)
  if (!parsed.success) {
    logger.warn({ issues: parsed.error.flatten() }, "pulse-insights: invalid request body")
    res.status(400).json({ error: "Invalid request body.", details: parsed.error.flatten() })
    return
  }

  const { snapshot } = parsed.data
  const prompt = buildPrompt(snapshot as Snapshot)
  const promptLength = prompt.length

  logger.info(
    { currentYear: snapshot.currentYear, hasYoY: snapshot.hasYoY, promptLength },
    "pulse-insights [1] generating insights"
  )

  // ── AI call with retry on parse failure ────────────────────────────────────
  // Strategy: up to MAX_AI_ATTEMPTS AI calls; each attempt runs up to 2 parse
  // strategies (clean extract → repair). Returns on first success.
  const MAX_AI_ATTEMPTS = 2

  type FailureLog = {
    aiAttempt: number
    reason: string
    rawLen?: number
  }
  const failures: FailureLog[] = []

  for (let attempt = 1; attempt <= MAX_AI_ATTEMPTS; attempt++) {
    const attemptLabel = `attempt_${attempt}`

    // ── AI generation ────────────────────────────────────────────────────────
    let rawText: string | null | undefined

    try {
      logger.info(
        { attempt, providers: aiFactory.providerNames, operation: "pulse-insights" },
        `pulse-insights [2] AI call ${attempt}/${MAX_AI_ATTEMPTS}`
      )

      const aiResponse = await aiFactory.generate({
        operationName:     "pulse-insights",
        systemInstruction: SYSTEM_INSTRUCTION,
        userPrompt:        prompt,
        responseSchema:    INSIGHTS_SCHEMA,
        maxOutputTokens:   4096,
      })

      logger.info(
        {
          attempt,
          provider:         aiResponse.providerName,
          model:            aiResponse.model,
          fallbackOccurred: aiResponse.fallbackOccurred,
          promptTokens:     aiResponse.usage?.promptTokens,
          completionTokens: aiResponse.usage?.completionTokens,
        },
        `pulse-insights [3] AI response received (attempt ${attempt})`
      )

      rawText = aiResponse.text

      if (!rawText) {
        const reason = "AI returned empty text"
        logger.warn({ attempt }, `pulse-insights ${reason}`)
        failures.push({ aiAttempt: attempt, reason })
        continue  // retry next AI call
      }

      logger.debug(
        { attempt, rawLen: rawText.length, preview: rawText.slice(0, 300) },
        "pulse-insights raw text preview"
      )

    } catch (aiErr) {
      // AI provider layer threw — check if it's rate-limit or total failure
      if (aiErr instanceof AllProvidersFailedError) {
        logger.error(
          {
            attempt,
            isAllRateLimited:  aiErr.isAllRateLimited,
            retryAfterSeconds: aiErr.retryAfterSeconds,
            promptLength,
          },
          "pulse-insights — all AI providers failed"
        )
        if (aiErr.isAllRateLimited) {
          res.status(429).json({
            error: "AI service is temporarily rate-limited. Please wait and try again.",
            ...(aiErr.retryAfterSeconds !== undefined && {
              retryAfterSeconds: aiErr.retryAfterSeconds,
            }),
          })
        } else {
          res.status(500).json({ error: "Executive insights could not be generated. Please try again." })
        }
        return
      }

      if (aiErr instanceof NoProvidersAvailableError) {
        logger.error({ attempt }, "pulse-insights — no AI providers configured")
        res.status(500).json({ error: "No AI providers are configured on the server." })
        return
      }

      // Unexpected provider error — log and retry
      const msg = aiErr instanceof Error ? aiErr.message : String(aiErr)
      logger.warn({ attempt, message: msg }, "pulse-insights — unexpected AI error, will retry if possible")
      failures.push({ aiAttempt: attempt, reason: msg })
      continue
    }

    // ── JSON parsing (2 strategies: clean extract + repair) ─────────────────
    const parseResult = tryParseInsights(rawText, attemptLabel)

    if (parseResult.ok) {
      logger.info(
        { attempt, hasExecutiveSummary: true },
        "pulse-insights [4] insights parsed and validated — responding"
      )
      res.json(parseResult.data)
      return
    }

    // Parse failed — log and retry AI if budget allows
    logger.warn(
      { attempt, reason: parseResult.reason, rawLen: rawText.length },
      "pulse-insights JSON parse failed — will retry if possible"
    )
    failures.push({ aiAttempt: attempt, reason: parseResult.reason, rawLen: rawText.length })
  }

  // ── All attempts exhausted — return professional error ────────────────────
  logger.error(
    { failures, promptLength },
    "pulse-insights FAILED — all attempts exhausted"
  )

  res.status(500).json({
    error: "Executive insights could not be generated. Please try again.",
    ...(isDev && { detail: { failures, promptLength } }),
  })
})

export default router
