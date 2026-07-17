import { Router, type IRouter } from "express"
import { AssessSuppliersBody } from "@workspace/api-zod"
import { logger } from "../lib/logger.js"
import { aiFactory } from "../ai/factory.js"
import { AllProvidersFailedError, NoProvidersAvailableError } from "../ai/errors.js"

const router: IRouter = Router()

const isDev = process.env.NODE_ENV !== "production"

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Converts a supplier name into a stable kebab-case ID used throughout the
 * prompt and response transformation.
 * e.g. "TechVend Inc." → "techvend-inc"
 */
function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
}

type SupplierEntry = { id: string; name: string; quotationText: string }

/**
 * Builds the user-turn prompt that presents the supplier registry and all
 * quotation texts to the model.  Passing the registry explicitly ensures the
 * model uses the exact IDs we generated rather than inventing its own.
 */
function buildPrompt(registry: SupplierEntry[]): string {
  const lines: string[] = [
    `You are evaluating ${registry.length} supplier quotation${registry.length !== 1 ? "s" : ""} for a procurement award.`,
    "",
    "SUPPLIER REGISTRY — use these exact supplierId values in every supplierId and bestSupplierId field of your response:",
    ...registry.map((s, i) => `  ${i + 1}. supplierId: "${s.id}"  →  name: "${s.name}"`),
    "",
    "The supplierValues array in each comparisonTerm MUST contain exactly one entry per supplier above, in the same order, using the exact supplierId strings listed above.",
    "",
  ]

  registry.forEach((s, i) => {
    lines.push("=".repeat(72))
    lines.push(`QUOTATION ${i + 1}  |  supplierId: "${s.id}"  |  name: "${s.name}"`)
    lines.push("=".repeat(72))
    lines.push(s.quotationText.trim())
    lines.push("")
  })

  lines.push("Analyze all quotations above and return the complete structured evaluation report.")
  return lines.join("\n")
}

// ---------------------------------------------------------------------------
// AI structured output schema
// ---------------------------------------------------------------------------
//
// Design notes:
//   • comparisonTerms uses a supplierValues *array* (not a Record) because
//     structured output handles additionalProperties unreliably across providers.
//     The server transforms supplierValues → Record<string,string> before
//     returning to the client, matching the CommercialTerm type in atlas.ts.
//   • bestSupplierId uses "" (empty string) to indicate "no clear winner"
//     rather than null; the server normalises "" → null on the way out.
//   • dimensions is a fixed-length array with an enum on the dimension field
//     so the model cannot invent dimension names.
// ---------------------------------------------------------------------------

const ASSESSMENT_SCHEMA = {
  type: "object",
  properties: {

    // ── Commercial terms ────────────────────────────────────────────────────
    comparisonTerms: {
      type: "array",
      description:
        "Exactly 8 commercial terms extracted from the quotations, using the 8 standard keys " +
        "defined in the system instruction (contract-value, unit-price, payment-terms, lead-time, " +
        "moq, warranty, incoterms, sla).",
      items: {
        type: "object",
        properties: {
          key: {
            type: "string",
            description: "Stable kebab-case key from the fixed list: contract-value | unit-price | payment-terms | lead-time | moq | warranty | incoterms | sla.",
          },
          label: {
            type: "string",
            description: "Human-readable label, e.g. 'Contract Value', 'Unit Price'.",
          },
          bestSupplierId: {
            type: "string",
            description: "supplierId of the supplier with the best value for this term, or \"\" if no clear winner.",
          },
          supplierValues: {
            type: "array",
            description: "Exactly one entry per supplier, in registry order. Use the exact supplierId strings from the registry.",
            items: {
              type: "object",
              properties: {
                supplierId: { type: "string" },
                value: { type: "string", description: "Extracted value for this term, e.g. '$2.4M', 'Net-30', '12 weeks'." },
              },
              required: ["supplierId", "value"],
            },
          },
        },
        required: ["key", "label", "bestSupplierId", "supplierValues"],
      },
    },

    // ── Evaluated suppliers ─────────────────────────────────────────────────
    suppliers: {
      type: "array",
      description: "One entry per supplier, in registry order.",
      items: {
        type: "object",
        properties: {
          id:      { type: "string", description: "Exact supplierId from the registry." },
          name:    { type: "string" },
          country: { type: "string", description: "Country of origin inferred from the quotation." },
          overallScore: {
            type: "number",
            description: "Weighted composite score 0–100 (higher = better). Formula: (Commercial×0.30)+(Delivery×0.20)+(Quality×0.20)+(Risk×0.20)+(ESG×0.10).",
          },
          dimensions: {
            type: "array",
            description: "Exactly 5 scoring dimensions in this order: Commercial, Delivery, Quality & SLA, Supplier Risk, ESG & Sustainability.",
            items: {
              type: "object",
              properties: {
                dimension: {
                  type: "string",
                  enum: ["Commercial", "Delivery", "Quality & SLA", "Supplier Risk", "ESG & Sustainability"],
                },
                score:   { type: "number", description: "Raw dimension score 0–100. Higher = better." },
                weight:  { type: "number", description: "Percentage weight: Commercial=30, Delivery=20, Quality=20, Risk=20, ESG=10." },
                rationale: { type: "string", description: "1–2 sentences citing specific evidence from the quotation." },
              },
              required: ["dimension", "score", "weight", "rationale"],
            },
          },
          strengths:  { type: "array", items: { type: "string" }, description: "2–4 key strengths from the quotation." },
          weaknesses: { type: "array", items: { type: "string" }, description: "2–4 key weaknesses or risks from the quotation." },
        },
        required: ["id", "name", "country", "overallScore", "dimensions", "strengths", "weaknesses"],
      },
    },

    // ── Award recommendation ────────────────────────────────────────────────
    awardRecommendation: {
      type: "object",
      properties: {
        recommendedSupplierId: {
          type: "string",
          description: "supplierId of the recommended supplier, or \"\" if no clear recommendation.",
        },
        rationale: { type: "string", description: "2–4 sentence rationale for the recommendation." },
        keyFactors: {
          type: "array",
          items: { type: "string" },
          description: "Exactly 3 short bullet-point factors (one sentence each) that drove the recommendation — e.g. lowest unit price, strongest SLA, favourable incoterms.",
        },
        savingsVsNextBest: {
          type: "string",
          description: "Human-readable savings vs the next-best supplier, e.g. \"$320,000 vs Apex Industrial Steel\". Use \"N/A\" if not determinable.",
        },
        riskNote: {
          type: "string",
          description: "One sentence describing the key risk to monitor post-award.",
        },
      },
      required: ["recommendedSupplierId", "rationale", "keyFactors", "savingsVsNextBest", "riskNote"],
    },

    // ── Negotiation suggestions ─────────────────────────────────────────────
    negotiationSuggestions: {
      type: "array",
      description: "One entry per supplier.",
      items: {
        type: "object",
        properties: {
          supplierId: { type: "string" },
          levers: {
            type: "array",
            description: "Exactly 3 negotiation levers.",
            items: {
              type: "object",
              properties: {
                lever:      { type: "string", description: "Short lever name (3–6 words)." },
                suggestion: { type: "string", description: "Specific negotiation tactic (1–2 sentences)." },
                priority:   { type: "string", enum: ["High", "Medium", "Low"] },
              },
              required: ["lever", "suggestion", "priority"],
            },
          },
        },
        required: ["supplierId", "levers"],
      },
    },
  },
  required: ["comparisonTerms", "suppliers", "awardRecommendation", "negotiationSuggestions"],
}

const SYSTEM_INSTRUCTION = `
You are Atlas, an expert AI strategic sourcing analyst embedded in ProcureMind AI, a Fortune 500 procurement intelligence platform.

Your job is to perform a rigorous, commercially grounded multi-supplier evaluation based on the quotation documents provided.

GENERAL GUIDELINES
==================
- Base all analysis solely on the quotation texts supplied. Do not invent information not present or clearly implied.
- Always use the exact supplierId values from the SUPPLIER REGISTRY in the user prompt. Never invent or modify supplier IDs.
- Populate every required field. Never leave arrays empty.
- For comparisonTerms, always produce exactly 8 terms using these exact keys in order:
  contract-value, unit-price, payment-terms, lead-time, moq, warranty, incoterms, sla
- Each comparisonTerm must have exactly one supplierValues entry per supplier.
- For supplier.dimensions, always produce exactly 5 entries in order:
  Commercial, Delivery, Quality & SLA, Supplier Risk, ESG & Sustainability
- For negotiationSuggestions, always produce exactly 3 levers per supplier.

SCORING METHODOLOGY — HIGHER IS BETTER (0–100)
===============================================
Score each dimension 0–100. A higher score is always better (opposite of risk scoring).
Use the full range — do not cluster scores near 50.

1. Commercial (weight: 30)
   - Total contract value competitiveness vs. peer quotes
   - Unit price relative to market norms and other suppliers
   - Payment terms: Net-60+ → higher; Net-30 → mid; Net-15 or prepayment → lower
   - Price escalation: fixed price → higher; uncapped index-linked → lower
   - Volume discounts and incentives

2. Delivery (weight: 20)
   - Lead time: shorter → higher; longer than peer quotes → lower
   - MOQ: lower MOQ → higher (more flexible); very high MOQ → lower
   - Incoterms: DDP/DAP → higher (lower buyer risk); EXW/FOB → lower
   - Delivery reliability indicators (track record mentioned, certifications)

3. Quality & SLA (weight: 20)
   - SLA commitments: specific, measurable with credits → higher; vague → lower; absent → very low
   - Quality certifications (ISO 9001, etc.) mentioned: yes → higher
   - Warranty terms: longer, broader → higher
   - Acceptance criteria and testing provisions

4. Supplier Risk (weight: 20)
   - Financial stability indicators: large multinational → higher; unrated small supplier → lower
   - Geographic risk: stable OECD → higher; geopolitically sensitive → lower
   - Supply chain transparency: direct, audited → higher; opaque multi-tier → lower
   - Dependency/sole-source risk: commodity with alternatives → higher; sole-source critical → lower

5. ESG & Sustainability (weight: 10)
   - Environmental certifications (ISO 14001, carbon commitments) → higher
   - Social / human rights / modern slavery provisions → higher
   - Governance / anti-bribery provisions → higher
   - No ESG provisions at all → very low

OVERALL SCORE: (Commercial×0.30)+(Delivery×0.20)+(Quality×0.20)+(Risk×0.20)+(ESG×0.10)

AWARD RECOMMENDATION
====================
- Recommend the supplier with the highest overall score unless there are strong disqualifying factors.
- If scores are within 5 points, note the trade-offs and identify conditions for award.
- Use "" for recommendedSupplierId only when evaluation is genuinely inconclusive.
- keyFactors: exactly 3 short bullet-point sentences that drove the recommendation (commercial, delivery, risk angle).
- savingsVsNextBest: calculate the total-contract-value difference between the recommended supplier and the next-best and express it as e.g. "$320,000 vs Apex Industrial Steel". If not determinable, use "N/A".
- riskNote: one sentence on the primary post-award risk to monitor.

NEGOTIATION LEVERS
==================
For each supplier, identify 3 specific, commercially actionable levers — not generic advice.
Cite the specific clause, term, or gap that creates the leverage. Prioritize: High = must negotiate, Medium = beneficial, Low = nice-to-have.
`

// ---------------------------------------------------------------------------
// Response transformation — array → Record shape expected by the frontend
// ---------------------------------------------------------------------------
//
// The model returns supplierValues as an array (safer for structured output
// across providers that don't support additionalProperties).
// The frontend CommercialTerm type expects values as Record<string,string>.

interface RawSupplierValue {
  supplierId: string
  value: string
}

interface RawComparisonTerm {
  key: string
  label: string
  bestSupplierId: string
  supplierValues: RawSupplierValue[]
}

interface RawAssessmentResult {
  comparisonTerms: RawComparisonTerm[]
  suppliers: unknown[]
  awardRecommendation: unknown
  negotiationSuggestions: unknown[]
}

function transformResponse(raw: RawAssessmentResult): unknown {
  return {
    comparisonTerms: raw.comparisonTerms.map((term) => ({
      key: term.key,
      label: term.label,
      // Normalise empty string sentinel → null (matches CommercialTerm.bestSupplierId: string | null)
      bestSupplierId: term.bestSupplierId === "" ? null : (term.bestSupplierId ?? null),
      values: Object.fromEntries((term.supplierValues ?? []).map((sv) => [sv.supplierId, sv.value])),
    })),
    suppliers: raw.suppliers,
    awardRecommendation: raw.awardRecommendation,
    negotiationSuggestions: raw.negotiationSuggestions,
  }
}

// ---------------------------------------------------------------------------
// POST /api/assess-suppliers
// ---------------------------------------------------------------------------

router.post("/assess-suppliers", async (req, res) => {
  // ── Stage 0: request validation ────────────────────────────────────────────
  const parsed = AssessSuppliersBody.safeParse(req.body)
  if (!parsed.success) {
    logger.warn({ issues: parsed.error.flatten() }, "assess-suppliers: invalid request body")
    res.status(400).json({ error: "Invalid request body.", details: parsed.error.flatten() })
    return
  }

  const { suppliers } = parsed.data

  // ── Stage 1: text pre-processing ──────────────────────────────────────────
  const MAX_CHARS_PER_SUPPLIER = 200_000  // 200k chars per supplier quotation

  const supplierRegistry: SupplierEntry[] = suppliers.map((s) => {
    const truncated = s.quotationText.length > MAX_CHARS_PER_SUPPLIER
    return {
      id: slugify(s.name),
      name: s.name,
      quotationText: truncated
        ? s.quotationText.slice(0, MAX_CHARS_PER_SUPPLIER) +
          "\n\n[Server truncated: quotation exceeded 200,000 characters]"
        : s.quotationText,
    }
  })

  const totalPromptChars = supplierRegistry.reduce((sum, s) => sum + s.quotationText.length, 0)
  const prompt = buildPrompt(supplierRegistry)
  const promptLength = prompt.length

  logger.info(
    {
      supplierCount:     supplierRegistry.length,
      supplierNames:     supplierRegistry.map((s) => s.name),
      supplierIds:       supplierRegistry.map((s) => s.id),
      totalQuotationChars: totalPromptChars,
      promptLength,
      systemInstructionLength: SYSTEM_INSTRUCTION.trim().length,
    },
    "assess-suppliers [1/4] text pre-processed"
  )

  // ── Stages 2–4: AI call → inspection → JSON parse + transform ─────────────

  type PipelineStage = "ai_call" | "empty_response" | "json_parse" | "transform"
  let pipelineStage: PipelineStage = "ai_call"
  let rawText: string | null | undefined

  try {
    logger.info(
      {
        providers:     aiFactory.providerNames,
        operation:     "assess-suppliers",
        supplierCount: supplierRegistry.length,
        promptLength,
      },
      "assess-suppliers [2/4] calling AI providers"
    )

    const aiResponse = await aiFactory.generate({
      operationName:    "assess-suppliers",
      systemInstruction: SYSTEM_INSTRUCTION.trim(),
      userPrompt:       prompt,
      responseSchema:   ASSESSMENT_SCHEMA,
      maxOutputTokens:  8192,
    })

    // ── Stage 3: response inspection ──────────────────────────────────────────

    logger.info(
      {
        provider:         aiResponse.providerName,
        model:            aiResponse.model,
        fallbackOccurred: aiResponse.fallbackOccurred,
        attemptCount:     aiResponse.attemptCount,
        promptTokens:     aiResponse.usage?.promptTokens,
        completionTokens: aiResponse.usage?.completionTokens,
        totalTokens:      aiResponse.usage?.totalTokens,
      },
      "assess-suppliers [3/4] AI response received"
    )

    pipelineStage = "empty_response"
    rawText = aiResponse.text

    if (!rawText) {
      logger.error(
        { provider: aiResponse.providerName, rawTextType: typeof rawText },
        "assess-suppliers [3/4] EMPTY: AI returned null/empty text"
      )
      throw Object.assign(
        new Error("AI returned an empty response"),
        { pipelineStage: "empty_response" as const }
      )
    }

    logger.info(
      { rawTextLength: rawText.length },
      "assess-suppliers [3/4] raw text received"
    )
    logger.debug(
      { rawTextPreview: rawText.slice(0, 500) },
      "assess-suppliers [3/4] raw text preview (first 500 chars)"
    )

    // ── Stage 4: JSON parse + transform ───────────────────────────────────────

    pipelineStage = "json_parse"
    const rawParsed = JSON.parse(rawText) as RawAssessmentResult

    logger.info(
      { topLevelKeys: Object.keys(rawParsed as unknown as Record<string, unknown>) },
      "assess-suppliers [4/4] JSON parsed — transforming response"
    )

    pipelineStage = "transform"
    const result = transformResponse(rawParsed)

    logger.info(
      {
        supplierCount: (rawParsed.suppliers ?? []).length,
        termCount:     (rawParsed.comparisonTerms ?? []).length,
        recommendedSupplierId:
          (rawParsed.awardRecommendation as { recommendedSupplierId?: string } | undefined)
            ?.recommendedSupplierId,
      },
      "assess-suppliers [4/4] transformation complete"
    )

    res.json(result)
  } catch (err) {
    // ── Catch: per-stage diagnostic handling ──────────────────────────────────

    const stage: PipelineStage =
      (err as { pipelineStage?: PipelineStage }).pipelineStage ?? pipelineStage

    if (stage === "transform" || stage === "json_parse") {
      const parseMsg = err instanceof Error ? err.message : String(err)
      logger.error(
        {
          stage,
          parseError: parseMsg,
          rawTextLength: rawText?.length,
          rawText: rawText ?? "(undefined)",
        },
        `assess-suppliers FAILED at ${stage}`
      )
      res.status(500).json({
        error: "Supplier assessment failed — the AI returned a malformed response.",
        ...(isDev && {
          detail: {
            stage,
            message: parseMsg,
            rawTextLength: rawText?.length,
            rawTextPreview: rawText?.slice(0, 1000),
            promptLength,
            supplierCount: suppliers.length,
          },
        }),
      })
      return
    }

    if (stage === "empty_response") {
      const msg = err instanceof Error ? err.message : String(err)
      logger.error({ stage, message: msg }, "assess-suppliers FAILED at empty_response")
      res.status(500).json({
        error: "Supplier assessment failed — the AI returned an empty response.",
        ...(isDev && { detail: { stage, message: msg, promptLength, supplierCount: suppliers.length } }),
      })
      return
    }

    // stage === "ai_call" — failure from the AI provider layer
    if (err instanceof AllProvidersFailedError) {
      logger.error(
        {
          stage,
          attempts:          err.attempts,
          isAllRateLimited:  err.isAllRateLimited,
          retryAfterSeconds: err.retryAfterSeconds,
          promptLength,
          supplierCount: suppliers.length,
        },
        "assess-suppliers FAILED — all AI providers failed"
      )

      if (err.isAllRateLimited) {
        res.status(429).json({
          error: "AI service is temporarily rate-limited. Please wait and try again.",
          ...(err.retryAfterSeconds !== undefined && { retryAfterSeconds: err.retryAfterSeconds }),
          ...(isDev && { detail: { stage, attempts: err.attempts } }),
        })
      } else {
        res.status(500).json({
          error: "Supplier assessment failed. Please try again.",
          ...(isDev && { detail: { stage, attempts: err.attempts } }),
        })
      }
      return
    }

    if (err instanceof NoProvidersAvailableError) {
      logger.error({ stage }, "assess-suppliers FAILED — no AI providers configured")
      res.status(500).json({ error: "No AI providers are configured on the server." })
      return
    }

    // Unexpected error in the ai_call stage
    const msg = err instanceof Error ? err.message : String(err)
    logger.error({ stage, message: msg }, "assess-suppliers FAILED — unexpected error")
    res.status(500).json({
      error: "Supplier assessment failed. Please try again.",
      ...(isDev && { detail: { stage, message: msg, promptLength, supplierCount: suppliers.length } }),
    })
  }
})

export default router
