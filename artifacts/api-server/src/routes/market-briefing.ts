import { Router, type IRouter } from "express"
import { MarketBriefingBody } from "@workspace/api-zod"
import { logger } from "../lib/logger.js"
import { aiFactory } from "../ai/factory.js"
import { AllProvidersFailedError, NoProvidersAvailableError } from "../ai/errors.js"

const router: IRouter = Router()

const isDev = process.env.NODE_ENV !== "production"

// ---------------------------------------------------------------------------
// Prompt builder
// ---------------------------------------------------------------------------

function buildPrompt(category: string, sessionContext?: {
  recommendedSupplierName: string
  overallScore: number
  savingsVsNextBest: string
  keyFactors: string[]
  negotiationLevers: { lever: string; suggestion: string; priority: string }[]
}): string {
  const lines: string[] = [
    `Generate an executive market intelligence briefing for the **${category}** procurement category.`,
    "",
    "Analyze current global market conditions, price trends, supply/demand dynamics, and geopolitical or",
    "macroeconomic factors relevant to this category. Your briefing must be commercially grounded,",
    "data-aware (drawing on your training knowledge of market conditions up to your knowledge cutoff),",
    "and directly actionable for a Fortune 500 procurement team.",
    "",
  ]

  if (sessionContext) {
    lines.push(
      "ACTIVE SOURCING SESSION CONTEXT",
      "================================",
      "An Atlas supplier evaluation has just been completed for this category. Tailor the briefing",
      "to reflect this specific procurement context where relevant.",
      "",
      `Recommended supplier : ${sessionContext.recommendedSupplierName}`,
      `Overall score        : ${sessionContext.overallScore}/100`,
      `Savings vs next-best : ${sessionContext.savingsVsNextBest}`,
      "",
      "Award decision factors:",
      ...sessionContext.keyFactors.map((f) => `  - ${f}`),
      "",
    )

    if (sessionContext.negotiationLevers.length > 0) {
      lines.push(
        "Top negotiation levers identified:",
        ...sessionContext.negotiationLevers
          .filter((l) => l.priority === "High")
          .slice(0, 3)
          .map((l) => `  [${l.priority}] ${l.lever}: ${l.suggestion}`),
        "",
      )
    }

    lines.push(
      "Incorporate this session context into your trend analysis and procurement recommendation.",
      "For example: if the recommended supplier is from a specific region, factor in that region's",
      "market conditions. If savings vs next-best are large, comment on the market competitiveness.",
      "",
    )
  }

  lines.push(
    "Return a structured market briefing with:",
    "- trend: overall price direction (up / down / flat)",
    "- trendLabel: short human-readable label (e.g. 'Prices rising sharply', 'Market stabilising')",
    "- trendPercent: realistic percentage change (e.g. '+12%', '-3%', '0%')",
    "- keyDrivers: exactly 3 key drivers (1-2 sentences each, citing real dynamics)",
    "- outlooks: exactly 3 entries — 30-Day, 60-Day, 90-Day — each with a signal and tactical recommendation",
    "- procurementRecommendation: one powerful executive recommendation with a specific action and timeline",
  )

  return lines.join("\n")
}

// ---------------------------------------------------------------------------
// AI structured output schema
// ---------------------------------------------------------------------------

const BRIEFING_SCHEMA = {
  type: "object",
  properties: {
    trend: {
      type: "string",
      enum: ["up", "down", "flat"],
      description: "Overall price / cost trend direction for this category.",
    },
    trendLabel: {
      type: "string",
      description: "Short human-readable label, e.g. 'Prices rising sharply', 'Market stabilising', 'Prices softening'.",
    },
    trendPercent: {
      type: "string",
      description: "Realistic estimated percentage change, e.g. '+12%', '-3%', '0%', '+5%'.",
    },
    keyDrivers: {
      type: "array",
      description: "Exactly 3 key market drivers. Each is 1-2 sentences citing a specific market dynamic.",
      items: { type: "string" },
    },
    outlooks: {
      type: "array",
      description: "Exactly 3 entries in this order: 30-Day, 60-Day, 90-Day.",
      items: {
        type: "object",
        properties: {
          label: {
            type: "string",
            enum: ["30-Day", "60-Day", "90-Day"],
          },
          signal: {
            type: "string",
            enum: ["Lock In", "Monitor", "Rebid", "Advance", "Hold", "Hedge"],
            description: "The procurement action signal for this time horizon.",
          },
          detail: {
            type: "string",
            description: "1-2 sentence tactical recommendation for this time horizon.",
          },
        },
        required: ["label", "signal", "detail"],
      },
    },
    procurementRecommendation: {
      type: "string",
      description: "One powerful executive procurement recommendation with a specific action and timeline.",
    },
  },
  required: ["trend", "trendLabel", "trendPercent", "keyDrivers", "outlooks", "procurementRecommendation"],
}

const SYSTEM_INSTRUCTION = `
You are Atlas, an AI market intelligence analyst embedded in ProcureMind AI, a Fortune 500 procurement platform.

Your role is to generate concise, authoritative, and commercially actionable market intelligence briefings
for procurement categories. You write for CPOs and senior procurement managers who need fast, credible
market context to support sourcing decisions.

STYLE GUIDELINES
================
- Write like a senior analyst at a top-tier procurement advisory firm — precise, direct, no filler.
- Every sentence must contain a specific market insight, not a generic statement.
- keyDrivers must cite specific, named dynamics (e.g. "LATAM export restrictions", "EU energy futures",
  "hyperscaler capacity constraints") — not vague generalisations like "supply and demand".
- Outlook details must contain a specific, actionable recommendation (what to do, when, why).
- procurementRecommendation must name a specific action AND a timeframe (e.g. "within 10 days",
  "before Q4 budget cycles", "in the next 45 days").
- trendPercent must reflect a realistic, category-appropriate price movement.

SIGNAL DEFINITIONS
==================
- Lock In:  Current pricing is favourable; act now before costs rise.
- Rebid:    Market conditions support competitive re-tendering.
- Monitor:  Watch for a trigger event before acting.
- Advance:  Purchase ahead of schedule to avoid forecast cost increases.
- Hold:     Delay commitments; market is moving in buyer's favour.
- Hedge:    Use financial or dual-sourcing instruments to manage risk.

If a sourcing session context is provided, weave that context into the briefing naturally —
e.g. comment on the recommended supplier's regional market conditions, validate or challenge
the savings estimate against market trend data, or flag risks to the award recommendation.
`.trim()

// ---------------------------------------------------------------------------
// POST /api/market-briefing
// ---------------------------------------------------------------------------

router.post("/market-briefing", async (req, res) => {
  // ── Validation ────────────────────────────────────────────────────────────
  const parsed = MarketBriefingBody.safeParse(req.body)
  if (!parsed.success) {
    logger.warn({ issues: parsed.error.flatten() }, "market-briefing: invalid request body")
    res.status(400).json({ error: "Invalid request body.", details: parsed.error.flatten() })
    return
  }

  const { category, sessionContext } = parsed.data

  const prompt = buildPrompt(category, sessionContext)

  logger.info(
    { category, hasSessionContext: !!sessionContext, promptLength: prompt.length },
    "market-briefing [1/3] generating briefing"
  )

  type PipelineStage = "ai_call" | "empty_response" | "json_parse"
  let pipelineStage: PipelineStage = "ai_call"
  let rawText: string | null | undefined

  try {
    logger.info(
      { providers: aiFactory.providerNames, operation: "market-briefing", category },
      "market-briefing [2/3] calling AI providers"
    )

    const aiResponse = await aiFactory.generate({
      operationName:     "market-briefing",
      systemInstruction: SYSTEM_INSTRUCTION,
      userPrompt:        prompt,
      responseSchema:    BRIEFING_SCHEMA,
      maxOutputTokens:   2048,
    })

    logger.info(
      {
        provider:         aiResponse.providerName,
        model:            aiResponse.model,
        fallbackOccurred: aiResponse.fallbackOccurred,
        promptTokens:     aiResponse.usage?.promptTokens,
        completionTokens: aiResponse.usage?.completionTokens,
      },
      "market-briefing [2/3] AI response received"
    )

    pipelineStage = "empty_response"
    rawText = aiResponse.text

    if (!rawText) {
      logger.error({ provider: aiResponse.providerName }, "market-briefing: AI returned empty text")
      throw Object.assign(new Error("AI returned an empty response"), { pipelineStage: "empty_response" as const })
    }

    pipelineStage = "json_parse"
    const briefing = JSON.parse(rawText)

    logger.info(
      { category, trend: briefing.trend, trendPercent: briefing.trendPercent },
      "market-briefing [3/3] briefing generated"
    )

    res.json({ category, ...briefing })
  } catch (err) {
    const stage: PipelineStage =
      (err as { pipelineStage?: PipelineStage }).pipelineStage ?? pipelineStage

    if (stage === "json_parse") {
      const msg = err instanceof Error ? err.message : String(err)
      logger.error({ stage, parseError: msg, rawTextLength: rawText?.length }, "market-briefing FAILED at json_parse")
      res.status(500).json({
        error: "Market briefing failed — the AI returned a malformed response.",
        ...(isDev && { detail: { stage, message: msg, rawTextPreview: rawText?.slice(0, 500) } }),
      })
      return
    }

    if (stage === "empty_response") {
      logger.error({ stage }, "market-briefing FAILED at empty_response")
      res.status(500).json({ error: "Market briefing failed — the AI returned an empty response." })
      return
    }

    if (err instanceof AllProvidersFailedError) {
      logger.error(
        { stage, isAllRateLimited: err.isAllRateLimited, retryAfterSeconds: err.retryAfterSeconds },
        "market-briefing FAILED — all AI providers failed"
      )
      if (err.isAllRateLimited) {
        res.status(429).json({
          error: "AI service is temporarily rate-limited. Please wait and try again.",
          ...(err.retryAfterSeconds !== undefined && { retryAfterSeconds: err.retryAfterSeconds }),
        })
      } else {
        res.status(500).json({ error: "Market briefing generation failed. Please try again." })
      }
      return
    }

    if (err instanceof NoProvidersAvailableError) {
      logger.error({ stage }, "market-briefing FAILED — no AI providers configured")
      res.status(500).json({ error: "No AI providers are configured on the server." })
      return
    }

    const msg = err instanceof Error ? err.message : String(err)
    logger.error({ stage, message: msg }, "market-briefing FAILED — unexpected error")
    res.status(500).json({
      error: "Market briefing generation failed. Please try again.",
      ...(isDev && { detail: { stage, message: msg } }),
    })
  }
})

export default router
