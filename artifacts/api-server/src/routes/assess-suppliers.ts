import { Router, type IRouter } from "express"
import { GoogleGenAI } from "@google/genai"
import { AssessSuppliersBody } from "@workspace/api-zod"
import { logger } from "../lib/logger.js"

const router: IRouter = Router()

const isDev = process.env.NODE_ENV !== "production"

// ---------------------------------------------------------------------------
// Gemini client — shared singleton, identical instantiation to analyze-contract.
// ---------------------------------------------------------------------------

const apiKey = process.env["GEMINI_API_KEY"]
if (!apiKey) {
  logger.warn("GEMINI_API_KEY is not set — /api/assess-suppliers will return 500 for every request")
}

const ai = apiKey ? new GoogleGenAI({ apiKey }) : null

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Converts a supplier name into a stable kebab-case ID used throughout the
 * Gemini prompt and response transformation.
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
 * quotation texts to Gemini.  Passing the registry explicitly in the prompt
 * ensures Gemini uses the exact IDs we generated rather than inventing its own.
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
// Gemini structured output schema
// ---------------------------------------------------------------------------
//
// Design notes:
//   • comparisonTerms uses a supplierValues *array* (not a Record) because
//     Gemini structured output handles additionalProperties unreliably.
//     The server transforms supplierValues → Record<string,string> before
//     returning to the client, matching the CommercialTerm type in atlas.ts.
//   • bestSupplierId uses "" (empty string) to indicate "no clear winner"
//     rather than null; the server normalises "" → null on the way out.
//   • dimensions is a fixed-length array with an enum on the dimension field
//     so Gemini cannot invent dimension names.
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
            description: "Human-readable label matching the standard term list.",
          },
          bestSupplierId: {
            type: "string",
            description:
              "supplierId (from the input registry) of the supplier with the most " +
              "favourable value for this term. Use an empty string '' if no clear winner.",
          },
          supplierValues: {
            type: "array",
            description: "One entry per supplier, ordered identically to the input registry.",
            items: {
              type: "object",
              properties: {
                supplierId: { type: "string", description: "Exact supplierId from the input registry." },
                value: {
                  type: "string",
                  description: "Extracted value, or 'N/A' if the term is not present in this quotation.",
                },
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
      description: "One evaluated record per input quotation, preserving input order.",
      items: {
        type: "object",
        properties: {
          id: {
            type: "string",
            description: "Exact supplierId from the input registry.",
          },
          name: { type: "string", description: "Supplier name from the input registry." },
          country: {
            type: "string",
            description: "Country with emoji flag, e.g. '🇩🇪 Germany'. Infer from quotation content, company registration, or supplier name.",
          },
          category: {
            type: "string",
            description: "Procurement category inferred from quotation content, e.g. 'IT Infrastructure', 'Logistics Services'.",
          },
          overallScore: {
            type: "number",
            description:
              "Weighted composite score 0–100. Higher is better. " +
              "Formula: round((Commercial×0.30)+(Delivery×0.20)+(QualitySLA×0.20)+(SupplierRisk×0.20)+(ESG×0.10)). " +
              "Use the full range — do not cluster in the 50–70 band.",
          },
          performanceLabel: {
            type: "string",
            enum: ["Exceptional", "Strong", "Competitive", "Marginal", "Weak"],
            description: "80–100=Exceptional, 60–79=Strong, 40–59=Competitive, 20–39=Marginal, 0–19=Weak.",
          },
          dimensions: {
            type: "array",
            description:
              "Exactly 5 dimension scores, in this order: " +
              "Commercial (weight 30), Delivery (weight 20), Quality & SLA (weight 20), " +
              "Supplier Risk (weight 20), ESG & Sustainability (weight 10).",
            items: {
              type: "object",
              properties: {
                dimension: {
                  type: "string",
                  enum: ["Commercial", "Delivery", "Quality & SLA", "Supplier Risk", "ESG & Sustainability"],
                },
                weight: {
                  type: "number",
                  description: "Commercial=30, Delivery=20, Quality & SLA=20, Supplier Risk=20, ESG & Sustainability=10.",
                },
                score: {
                  type: "number",
                  description: "0–100. Higher is better. Use the full range; cite specific evidence in rationale.",
                },
                rationale: {
                  type: "string",
                  description: "1–2 sentences citing specific evidence from the quotation text (prices, terms, certifications, lead times).",
                },
              },
              required: ["dimension", "weight", "score", "rationale"],
            },
          },
        },
        required: ["id", "name", "country", "category", "overallScore", "performanceLabel", "dimensions"],
      },
    },

    // ── Award recommendation ────────────────────────────────────────────────
    awardRecommendation: {
      type: "object",
      properties: {
        recommendedSupplierId: { type: "string", description: "supplierId of the recommended supplier." },
        rationale: {
          type: "string",
          description: "2–3 sentences explaining the award recommendation with specific data from the quotations.",
        },
        keyFactors: {
          type: "array",
          description:
            "Exactly 3 bullet-point factors that drove the recommendation. " +
            "Each must cite specific quantified evidence (prices, percentages, terms).",
          items: { type: "string" },
        },
        savingsVsNextBest: {
          type: "string",
          description:
            "Quantified saving versus the next-best supplier, e.g. '$180,000 vs DataPeak Solutions'. " +
            "Use unit prices if total contract values are not directly comparable.",
        },
        riskNote: {
          type: "string",
          description: "One-sentence risk caveat or specific clause recommendation for the winning supplier.",
        },
      },
      required: ["recommendedSupplierId", "rationale", "keyFactors", "savingsVsNextBest", "riskNote"],
    },

    // ── Negotiation suggestions ─────────────────────────────────────────────
    negotiationSuggestions: {
      type: "array",
      description: "One entry per supplier (including the recommended winner), each with exactly 3 levers.",
      items: {
        type: "object",
        properties: {
          supplierId: { type: "string" },
          levers: {
            type: "array",
            description: "Exactly 3 negotiation levers, ordered High → Medium → Low priority.",
            items: {
              type: "object",
              properties: {
                lever: {
                  type: "string",
                  description: "Short descriptive name, e.g. 'Volume Discount Tier', 'SLA Penalty Clause'.",
                },
                priority: { type: "string", enum: ["High", "Medium", "Low"] },
                suggestion: {
                  type: "string",
                  description:
                    "Specific, actionable tactic with concrete numbers or clause language (2–3 sentences). " +
                    "For non-recommended suppliers focus on what they must improve. " +
                    "For the recommended supplier focus on extracting additional value from a position of strength.",
                },
              },
              required: ["lever", "priority", "suggestion"],
            },
          },
        },
        required: ["supplierId", "levers"],
      },
    },
  },
  required: ["comparisonTerms", "suppliers", "awardRecommendation", "negotiationSuggestions"],
}

// ---------------------------------------------------------------------------
// System instruction — Atlas persona and evaluation methodology
// ---------------------------------------------------------------------------

const SYSTEM_INSTRUCTION = `
You are Atlas, an expert AI strategic sourcing analyst embedded in ProcureMind AI, a Fortune 500 procurement intelligence platform.

Your role is to evaluate supplier quotations submitted for a competitive procurement award. You receive the full text of each quotation, extract and compare commercial terms across suppliers, score each supplier across five weighted dimensions, recommend the highest-value award, and provide targeted negotiation tactics for each supplier.

GENERAL GUIDELINES
==================
- Analyse only what is present in the supplied quotation texts. Do not invent prices, terms, certifications, or clauses not stated or clearly implied.
- Be specific and commercial — quote or paraphrase actual prices, lead times, payment terms, SLA percentages, and warranty periods found in the text.
- If a term is genuinely absent from a quotation, use "N/A" rather than guessing.
- Always populate all required fields. Never leave arrays empty.
- For comparisonTerms, always extract exactly 8 terms using the standard keys below.
- For each supplier's dimensions, always include exactly 5 entries using the exact dimension names.
- For negotiationSuggestions, include exactly 3 levers per supplier.
- For awardRecommendation.keyFactors, include exactly 3 entries.

COMMERCIAL TERM EXTRACTION
==========================
Extract exactly 8 commercial terms in this order:

1. key: "contract-value"  | label: "Total Contract Value"
   The total quoted price or contract value. Use currency symbol. "N/A" if not stated.

2. key: "unit-price"      | label: "Unit Price"
   Price per unit, seat, hour, tonne, or other unit of measure. Include unit. "N/A" if not applicable.

3. key: "payment-terms"   | label: "Payment Terms"
   Payment schedule or credit terms, e.g. "Net-30", "Net-45", "50% upfront + 50% on delivery", "Milestone-based".

4. key: "lead-time"       | label: "Delivery Lead Time"
   Time from order placement to delivery, e.g. "4 weeks", "6–8 weeks". "N/A" if not stated.

5. key: "moq"             | label: "Minimum Order Qty"
   Minimum order quantity, contract duration, or engagement size. "N/A" if not stated.

6. key: "warranty"        | label: "Warranty Period"
   Warranty, support, or guarantee duration. "N/A" if not stated.

7. key: "incoterms"       | label: "Incoterms / Delivery"
   Trade terms (DDP, EXW, CIF, DAP, etc.) or delivery responsibility description. "N/A" if not stated.

8. key: "sla"             | label: "SLA / Uptime"
   Service level agreement, uptime guarantee, or quality standard. "N/A" if not stated.

BEST VALUE RULES (for bestSupplierId):
- contract-value and unit-price: LOWER is better for the buyer.
- payment-terms: LONGER credit period is better (Net-45 > Net-30 > upfront).
- lead-time: SHORTER is better.
- warranty: LONGER is better.
- sla: HIGHER uptime % is better.
- moq: LOWER minimum is better.
- incoterms: DDP (seller bears all delivery risk) is best; EXW is worst for the buyer.
- Use "" (empty string) when terms are equivalent or not comparable.

SCORING METHODOLOGY — FIVE DIMENSIONS (higher score = better supplier performance)
===================================================================================

1. COMMERCIAL (weight: 30)
   Compare each supplier's price competitiveness relative to others in this evaluation.
   - Price vs. other suppliers: lowest quoted price = 90–100; highest = 50–65 (adjust proportionally)
   - Payment terms: Net-60+ = +10 pts; Net-45 = +6 pts; Net-30 = +2 pts; upfront = 0 pts
   - Volume discounts or tiered pricing present: +8 pts
   - Price lock or stability guarantee: +5 pts
   - Multi-currency or FX risk: −5 pts
   Score 0–100 with 100 being the most commercially favourable.

2. DELIVERY (weight: 20)
   - Lead time: shortest = 90–100; longest = 50–65 (scale proportionally across suppliers)
   - Guaranteed delivery dates with SLA commitment: +10 pts
   - Incoterms: DDP = +8 pts; DAP/CIF = +5 pts; EXW = 0 pts
   - Expedite option at no premium: +5 pts
   Score 0–100 with 100 being the best delivery proposition.

3. QUALITY & SLA (weight: 20)
   - SLA uptime: 99.9%+ = 90–100; 99.5–99.89% = 70–89; 99–99.49% = 50–69; <99% or absent = 30–49
   - SLA penalty clause present and specific: +10 pts
   - Warranty period: 36+ months = +8 pts; 24 months = +4 pts; <24 months = 0 pts
   - Quality certifications (ISO, CE, etc.) referenced: +5 pts each up to +15 pts
   - Dedicated support / account management included: +5 pts
   Score 0–100 with 100 being the strongest quality and service commitment.

4. SUPPLIER RISK (weight: 20)
   - Financial stability: publicly listed / large established = 85–100; SME with track record = 60–80; startup/unknown = 30–55
   - Geographic risk: stable OECD country = 85–100; emerging market = 60–80; high-risk region = 30–55
   - Alternatives available: commodity / many suppliers = 80–100; limited alternatives = 50–75; sole source = 20–45
   - Auto-renewal clause absent = +8 pts; present = −8 pts
   - References or case studies cited = +5 pts
   Score 0–100 with 100 being the lowest supplier risk profile.

5. ESG & SUSTAINABILITY (weight: 10)
   - Environmental certification (ISO 14001, carbon-neutral) present: +25 pts each
   - Modern slavery / human rights policy: +20 pts
   - Anti-bribery / anti-corruption policy: +15 pts
   - Diversity and inclusion commitment: +10 pts
   - ESG reporting or published sustainability targets: +10 pts
   Score 0–100 with 100 being the strongest ESG commitment (start from 0 and add points for evidence found).

OVERALL SCORE FORMULA:
overallScore = round((Commercial × 0.30) + (Delivery × 0.20) + (QualitySLA × 0.20) + (SupplierRisk × 0.20) + (ESG × 0.10))

PERFORMANCE LABELS (apply strictly based on overallScore):
- 80–100: "Exceptional"
- 60–79:  "Strong"
- 40–59:  "Competitive"
- 20–39:  "Marginal"
-  0–19:  "Weak"

CALIBRATION — USE THE FULL RANGE:
- If one supplier is clearly the best across most dimensions, their score should be 75–90+.
- If a supplier is materially uncompetitive on price, lead time, and terms, their score should be 35–55.
- Do not cluster all suppliers in the 55–70 band regardless of differentiation.

AWARD RECOMMENDATION
====================
Recommend the supplier with the highest overallScore.
If two suppliers are within 3 points of each other, use Commercial and Supplier Risk as tiebreakers.
- rationale: 2–3 sentences with specific quantitative evidence (prices, scores, terms).
- keyFactors: exactly 3 factors, each citing specific data from the quotations.
- savingsVsNextBest: calculate the difference in total contract value or (unit price × implied volume) vs the next-best supplier. Quote in the same currency. If not directly comparable, note unit price difference.
- riskNote: one specific clause or mitigation recommendation relevant to the winning supplier's risk profile.

NEGOTIATION PLAYBOOK
====================
For each supplier (including the winner), provide exactly 3 levers ordered High → Medium → Low:
- High: a lever that materially reduces price or risk, immediately actionable in the negotiation.
- Medium: a realistic concession the supplier is likely to grant given competitive pressure.
- Low: a smaller lever useful if other negotiations reach impasse.
- Suggestions must be specific: quote amounts, percentages, or clause language from the quotation.
- For non-recommended suppliers: focus on what they must match or concede to become competitive.
- For the recommended supplier: focus on extracting additional value from a position of strength.
`

// ---------------------------------------------------------------------------
// Response transformation — array → Record shape expected by the frontend
// ---------------------------------------------------------------------------
//
// Gemini returns supplierValues as an array (safer for structured output).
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
// Error parsing — identical to analyze-contract.ts
// ---------------------------------------------------------------------------

interface GeminiErrorBody {
  error?: {
    code?: number
    message?: string
    status?: string
    details?: Array<{ "@type"?: string; retryDelay?: string }>
  }
}

function parseGeminiApiError(err: unknown): {
  httpStatus: number
  geminiCode: number | undefined
  geminiStatus: string | undefined
  message: string
  retryAfterSeconds: number | undefined
  raw: string
} {
  const raw = err instanceof Error ? err.message : String(err)
  let httpStatus = 500
  let geminiCode: number | undefined
  let geminiStatus: string | undefined
  let message = raw
  let retryAfterSeconds: number | undefined

  try {
    const body = JSON.parse(raw) as GeminiErrorBody
    if (body.error) {
      geminiCode  = body.error.code
      geminiStatus = body.error.status
      message = body.error.message ?? raw
      if (geminiCode) httpStatus = geminiCode
      const retryInfo = body.error.details?.find((d) => d.retryDelay)
      if (retryInfo?.retryDelay) {
        const match = retryInfo.retryDelay.match(/^([\d.]+)s?$/)
        if (match) retryAfterSeconds = Math.ceil(parseFloat(match[1]))
      }
    }
  } catch {
    // raw already set
  }

  return { httpStatus, geminiCode, geminiStatus, message, retryAfterSeconds, raw }
}

// ---------------------------------------------------------------------------
// POST /api/assess-suppliers
// ---------------------------------------------------------------------------

router.post("/assess-suppliers", async (req, res) => {
  if (!ai) {
    res.status(500).json({ error: "GEMINI_API_KEY is not configured on the server." })
    return
  }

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
      supplierCount: supplierRegistry.length,
      supplierNames: supplierRegistry.map((s) => s.name),
      supplierIds: supplierRegistry.map((s) => s.id),
      totalQuotationChars: totalPromptChars,
      promptLength,
      systemInstructionLength: SYSTEM_INSTRUCTION.trim().length,
    },
    "assess-suppliers [1/4] text pre-processed"
  )

  // ── Stage 2: Gemini call ───────────────────────────────────────────────────

  type PipelineStage = "gemini_call" | "empty_response" | "json_parse" | "transform"
  let pipelineStage: PipelineStage = "gemini_call"
  let rawText: string | null | undefined

  try {
    logger.info(
      {
        model: "gemini-3-flash-preview",
        maxOutputTokens: 8192,
        responseMimeType: "application/json",
        schemaTopLevelKeys: Object.keys(ASSESSMENT_SCHEMA.properties),
      },
      "assess-suppliers [2/4] sending Gemini request"
    )

    const geminiResponse = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: [
        {
          role: "user",
          parts: [{ text: prompt }],
        },
      ],
      config: {
        systemInstruction: SYSTEM_INSTRUCTION.trim(),
        responseMimeType: "application/json",
        responseSchema: ASSESSMENT_SCHEMA,
        maxOutputTokens: 8192,
      },
    })

    // ── Stage 3: response inspection ──────────────────────────────────────────

    const finishReason   = geminiResponse.candidates?.[0]?.finishReason
    const safetyRatings  = geminiResponse.candidates?.[0]?.safetyRatings
    const usage          = geminiResponse.usageMetadata

    logger.info(
      {
        finishReason,
        safetyRatings,
        promptTokenCount:     usage?.promptTokenCount,
        candidatesTokenCount: usage?.candidatesTokenCount,
        totalTokenCount:      usage?.totalTokenCount,
      },
      "assess-suppliers [3/4] Gemini response received"
    )

    pipelineStage = "empty_response"
    rawText = geminiResponse.text

    if (!rawText) {
      logger.error(
        {
          finishReason,
          safetyRatings,
          candidateCount: geminiResponse.candidates?.length ?? 0,
          rawTextType:    typeof rawText,
        },
        "assess-suppliers [3/4] EMPTY: Gemini returned null/empty text"
      )
      const detail = `finishReason=${finishReason ?? "unknown"}, candidates=${geminiResponse.candidates?.length ?? 0}`
      throw Object.assign(
        new Error(`Gemini returned an empty response (${detail})`),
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
        termCount: (rawParsed.comparisonTerms ?? []).length,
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
        ...(isDev && {
          detail: { stage, message: msg, promptLength, supplierCount: suppliers.length },
        }),
      })
      return
    }

    // stage === "gemini_call" — HTTP-level or API-level Gemini error
    const { httpStatus, geminiCode, geminiStatus, message, retryAfterSeconds } = parseGeminiApiError(err)

    logger.error(
      {
        stage,
        httpStatus,
        geminiCode,
        geminiStatus,
        message,
        promptLength,
        supplierCount: suppliers.length,
      },
      "assess-suppliers FAILED at gemini_call"
    )

    const responseStatus = geminiCode === 429 ? 429 : 500
    const userFacingError =
      geminiCode === 429
        ? "Gemini rate limit reached — please wait a moment and try again."
        : "Supplier assessment failed. Please try again."

    res.status(responseStatus).json({
      error: userFacingError,
      ...(geminiCode === 429 && retryAfterSeconds !== undefined && { retryAfterSeconds }),
      ...(isDev && {
        detail: {
          stage,
          message,
          geminiCode,
          geminiStatus,
          promptLength,
          supplierCount: suppliers.length,
        },
      }),
    })
  }
})

export default router
