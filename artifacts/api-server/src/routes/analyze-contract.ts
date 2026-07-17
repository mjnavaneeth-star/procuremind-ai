import { Router, type IRouter } from "express"
import { GoogleGenAI } from "@google/genai"
import { AnalyzeContractBody } from "@workspace/api-zod"
import { logger } from "../lib/logger.js"

const router: IRouter = Router()

const isDev = process.env.NODE_ENV !== "production"

// ---------------------------------------------------------------------------
// Gemini client — instantiated once at module load.
// GEMINI_API_KEY is read from the environment (stored as a Replit Secret).
// ---------------------------------------------------------------------------

const apiKey = process.env["GEMINI_API_KEY"]
if (!apiKey) {
  logger.warn("GEMINI_API_KEY is not set — /api/analyze-contract will return 500 for every request")
}

const ai = apiKey ? new GoogleGenAI({ apiKey }) : null

// ---------------------------------------------------------------------------
// JSON schema passed to Gemini's structured-output feature.
// Mirrors ContractAnalysisReport from src/types/contract-analysis.ts exactly
// so the parsed response can be returned to the frontend without remapping.
// ---------------------------------------------------------------------------

const REPORT_SCHEMA = {
  type: "object",
  properties: {
    executiveSummary: {
      type: "object",
      properties: {
        summary: { type: "string", description: "One-paragraph executive summary of the contract." },
      },
      required: ["summary"],
    },
    riskScore: {
      type: "object",
      properties: {
        score: {
          type: "number",
          description: "Overall weighted composite risk score 0–100. Calculated as: (Commercial×0.20)+(Legal×0.20)+(Operational×0.20)+(Supplier×0.15)+(ESG×0.15)+(Financial×0.10).",
        },
        level: {
          type: "string",
          enum: ["Very Low", "Low", "Medium", "High", "Critical"],
          description: "0-20=Very Low, 21-40=Low, 41-60=Medium, 61-80=High, 81-100=Critical.",
        },
        confidence: {
          type: "string",
          enum: ["High", "Medium", "Low"],
          description: "High=all categories well-evidenced, Medium=2-3 require inference, Low=major sections missing.",
        },
        breakdown: {
          type: "array",
          description: "Exactly 6 category scores. Must include all 6 categories in order: Commercial Risk, Legal Risk, Operational Risk, Supplier Risk, ESG & Compliance Risk, Financial Risk.",
          items: {
            type: "object",
            properties: {
              category: {
                type: "string",
                enum: ["Commercial Risk", "Legal Risk", "Operational Risk", "Supplier Risk", "ESG & Compliance Risk", "Financial Risk"],
              },
              weight: {
                type: "number",
                description: "Percentage weight: Commercial=20, Legal=20, Operational=20, Supplier=15, ESG=15, Financial=10.",
              },
              score: {
                type: "number",
                description: "Raw category score 0–100 before weighting. Use the full range — do not cluster near 50.",
              },
              rationale: {
                type: "string",
                description: "1–2 sentences explaining why this category received this specific score, citing evidence from the contract text.",
              },
            },
            required: ["category", "weight", "score", "rationale"],
          },
        },
      },
      required: ["score", "level", "confidence", "breakdown"],
    },
    contractInformation: {
      type: "object",
      properties: {
        items: {
          type: "array",
          description: "Exactly 8 key contract data points.",
          items: {
            type: "object",
            properties: {
              iconKey: {
                type: "string",
                enum: ["supplier", "contractValue", "startDate", "endDate", "autoRenewal", "paymentTerms", "currency", "category"],
              },
              label: { type: "string" },
              value: { type: "string" },
            },
            required: ["iconKey", "label", "value"],
          },
        },
      },
      required: ["items"],
    },
    commercialRisks: {
      type: "array",
      description: "Between 3 and 8 commercial risks identified in the contract.",
      items: {
        type: "object",
        properties: {
          risk: { type: "string", description: "Short risk title (3-5 words)." },
          severity: { type: "string", enum: ["High", "Medium", "Low"] },
          clause: { type: "string", description: "Clause reference, e.g. 'Section 9.3 — Limitation of Liability'." },
          recommendation: { type: "string", description: "Concise mitigation recommendation (1-2 sentences)." },
        },
        required: ["risk", "severity", "clause", "recommendation"],
      },
    },
    aiRecommendations: {
      type: "array",
      description: "Exactly 5 prioritized AI recommendations.",
      items: {
        type: "object",
        properties: {
          iconKey: {
            type: "string",
            enum: ["paymentTerms", "slaPenalties", "renewalRisk", "esgObligations", "terminationProtection"],
          },
          title: { type: "string", description: "Short recommendation title (4-6 words)." },
          detail: { type: "string", description: "One to two sentences explaining the recommendation." },
        },
        required: ["iconKey", "title", "detail"],
      },
    },
    clauseAnalysis: {
      type: "array",
      description: "Exactly 6 clause analyses covering payment, termination, liability, confidentiality, force majeure, and compliance.",
      items: {
        type: "object",
        properties: {
          key: {
            type: "string",
            description: "Unique kebab-case key, e.g. 'payment', 'force-majeure'.",
          },
          iconKey: {
            type: "string",
            enum: ["payment", "termination", "liability", "confidentiality", "forceMajeure", "compliance"],
          },
          title: { type: "string" },
          summary: { type: "string", description: "2-4 sentence AI summary of this clause." },
        },
        required: ["key", "iconKey", "title", "summary"],
      },
    },
    esgAssessment: {
      type: "object",
      properties: {
        categories: {
          type: "array",
          description: "Exactly 3 ESG categories: Environmental, Social, and Governance.",
          items: {
            type: "object",
            properties: {
              subject: { type: "string", enum: ["Environmental", "Social", "Governance"] },
              score: { type: "number", description: "Score between 0 and 100." },
              fullMark: { type: "number", description: "Always 100." },
            },
            required: ["subject", "score", "fullMark"],
          },
        },
        narrative: { type: "string", description: "1-2 sentence ESG narrative." },
      },
      required: ["categories", "narrative"],
    },
  },
  required: [
    "executiveSummary",
    "riskScore",
    "contractInformation",
    "commercialRisks",
    "aiRecommendations",
    "clauseAnalysis",
    "esgAssessment",
  ],
}

const SYSTEM_INSTRUCTION = `
You are Lex, an expert AI procurement contract analyst embedded in ProcureMind AI, a Fortune 500 procurement intelligence platform.

Your job is to analyze the full text of a procurement contract provided by the user and return a deeply insightful, commercially rigorous structured report.

GENERAL GUIDELINES
==================
- Analyze only what is present in the supplied contract text. Do not invent parties, values, or clauses that are not stated or clearly implied by the document.
- Be specific and commercial — quote or paraphrase actual clause language, payment terms, liability caps, renewal mechanics, and party names found in the text.
- Always populate all required fields. Never leave arrays empty.
- For contractInformation.items, always include exactly 8 items using every available iconKey once: supplier, contractValue, startDate, endDate, autoRenewal, paymentTerms, currency, category.
- For aiRecommendations, use each iconKey exactly once: paymentTerms, slaPenalties, renewalRisk, esgObligations, terminationProtection.
- For clauseAnalysis, include exactly 6 clauses using each iconKey exactly once: payment, termination, liability, confidentiality, forceMajeure, compliance.
- For esgAssessment.categories, include all three subjects: Environmental, Social, Governance.

RISK SCORING METHODOLOGY
========================
Calculate the Overall Risk Score (0–100) as a weighted composite of exactly 6 categories.
Return the full breakdown with every category, its weight, its raw score (0–100), and a 1–2 sentence rationale citing evidence from the contract.

CATEGORIES AND SCORING FACTORS:

1. Commercial Risk (weight: 20)
   Score 0–100 based on:
   - Contract value size: >$10M or €10M → adds ~20 pts; $1M–$10M → ~12 pts; <$1M → ~5 pts
   - Pricing model: index-linked or variable pricing → adds ~20 pts; fixed price → ~5 pts
   - Price escalation clauses: uncapped CPI/index uplift → +15; capped uplift (e.g. 4%) → +8; none → 0
   - Payment terms: Net-15 or shorter → +20; Net-30 → +10; Net-60 or longer → +5
   - Currency exposure: multi-currency or FX-linked → +15; single foreign currency → +8; domestic only → +3

2. Legal Risk (weight: 20)
   Score 0–100 based on:
   - Limitation of liability: uncapped or very high mutual indemnity → +25; capped at 12-months fees → +10; low cap → +5
   - Indemnification breadth: broad mutual indemnities → +20; narrow, specific carve-outs → +8
   - Termination rights: convenience termination with large penalties → +20; balanced → +8; buyer-favorable → +3
   - Auto-renewal: renews with <60 days notice requirement → +15; 90+ days notice → +5; no auto-renewal → 0
   - Governing law: foreign/unfavorable jurisdiction → +15; neutral/home jurisdiction → +5
   - IP ownership: ambiguous or supplier-retained → +10; clearly buyer-owned → +2

3. Operational Risk (weight: 20)
   Score 0–100 based on:
   - SLA commitments: absent → +25; vague best-efforts → +15; specific, measurable with service credits → +5
   - Delivery obligations: vague or FOB only → +20; clear milestones and acceptance criteria → +5
   - Force majeure: very broad (includes market conditions, sanctions, government action) → +20; standard → +10; narrow and time-limited → +5
   - Business continuity: absent → +15; vague → +8; robust, tested BCP required → +2
   - Performance penalties: absent → +15; present and specific → +3

4. Supplier Risk (weight: 15)
   Score 0–100 based on:
   - Dependency: sole-source for critical goods/services → +30; limited alternatives → +15; commodity with many suppliers → +5
   - Geographic concentration: geopolitically risky or sanctioned region → +30; emerging market → +15; stable OECD country → +5
   - Financial stability indicators: private, unrated, small supplier → +15; large listed multinational → +3
   - Supply chain opacity: multi-tier, unaudited → +15; direct, audited → +5

5. ESG & Compliance Risk (weight: 15)
   Score 0–100 based on:
   - Environmental commitments: no provisions → +25; aspirational-only with no audit → +15; certified (ISO 14001, IRMA) with regular audits → +3
   - Human rights / modern slavery: absent → +20; present and audited → +5
   - Anti-bribery / FCPA / UKBA: absent → +15; explicit obligations present → +3
   - Data privacy / GDPR: absent where data is processed → +15; robust with DPA → +3
   - Regulatory compliance: complex cross-border regulatory exposure → +15; single simple jurisdiction → +5

6. Financial Risk (weight: 10)
   Score 0–100 based on:
   - Credit / payment exposure: large upfront or advance payments → +30; milestone-based → +10; pay-on-delivery → +5
   - Payment structure: lump-sum or irregular → +20; regular installments → +8
   - Value concentration risk: this contract represents high % of category spend → +15; diversified portfolio → +5

OVERALL SCORE FORMULA:
score = round((Commercial × 0.20) + (Legal × 0.20) + (Operational × 0.20) + (Supplier × 0.15) + (ESG × 0.15) + (Financial × 0.10))

LEVEL THRESHOLDS (apply strictly):
-  0–20:  level = "Very Low"
- 21–40:  level = "Low"
- 41–60:  level = "Medium"
- 61–80:  level = "High"
- 81–100: level = "Critical"

CONFIDENCE:
- "High"   = sufficient text evidence exists for all 6 categories
- "Medium" = 2–3 categories require significant inference from limited text
- "Low"    = multiple major categories are missing or deeply ambiguous

CALIBRATION — USE THE FULL 0–100 RANGE. EXAMPLES:
- Simple mutual NDA with a trusted partner: overall ~8–15
- Standard SaaS license, fair terms, reputable vendor: ~22–35
- Complex software license with auto-renewal, SLAs, and escalation clauses: ~38–55
- Multi-million commodity supply, stable country, clear terms: ~42–60
- Cross-border supply with index pricing, auto-renewal, moderate ESG: ~55–70
- Critical sole-source minerals from geopolitically sensitive region, broad force majeure, weak ESG: ~75–90
DO NOT cluster all contracts in the 40–55 band. Scores must reflect actual risk differentials.
`

// ---------------------------------------------------------------------------
// Helper: extract a human-readable detail string from any thrown value.
// Handles @google/genai ApiError (whose .message is raw JSON), plain Errors,
// and unknown throws.
// ---------------------------------------------------------------------------

interface GeminiErrorBody {
  error?: {
    code?: number
    message?: string
    status?: string
    // Gemini includes a RetryInfo entry here when rate-limited
    details?: Array<{
      "@type"?: string
      retryDelay?: string  // e.g. "38s" or "38.717172439s"
    }>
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

  // ApiError from @google/genai serialises the HTTP response body as the
  // error message string.  Try to pull the structured error out of it.
  try {
    const body = JSON.parse(raw) as GeminiErrorBody
    if (body.error) {
      geminiCode = body.error.code
      geminiStatus = body.error.status
      message = body.error.message ?? raw
      if (geminiCode) httpStatus = geminiCode

      // Extract the retry delay from the RetryInfo detail entry
      const retryInfo = body.error.details?.find((d) => d.retryDelay)
      if (retryInfo?.retryDelay) {
        const match = retryInfo.retryDelay.match(/^([\d.]+)s?$/)
        if (match) retryAfterSeconds = Math.ceil(parseFloat(match[1]))
      }
    }
  } catch {
    // message is already set to raw above
  }

  return { httpStatus, geminiCode, geminiStatus, message, retryAfterSeconds, raw }
}

// ---------------------------------------------------------------------------
// POST /api/analyze-contract
// ---------------------------------------------------------------------------

router.post("/analyze-contract", async (req, res) => {
  if (!ai) {
    res.status(500).json({ error: "GEMINI_API_KEY is not configured on the server." })
    return
  }

  // ── Stage 0: request body validation ─────────────────────────────────────
  const parsed = AnalyzeContractBody.safeParse(req.body)
  if (!parsed.success) {
    logger.warn({ issues: parsed.error.flatten() }, "analyze-contract: invalid request body")
    res.status(400).json({ error: "Invalid request body.", details: parsed.error.flatten() })
    return
  }

  const { documentText } = parsed.data

  // ── Stage 1: text pre-processing ─────────────────────────────────────────
  const MAX_SERVER_CHARS = 500_000
  const truncated = documentText.length > MAX_SERVER_CHARS
  const safeText = truncated
    ? documentText.slice(0, MAX_SERVER_CHARS) +
      "\n\n[Server truncated: document exceeded 500,000 characters]"
    : documentText

  const promptPrefix = "Analyze the following contract document and return a comprehensive structured analysis report:\n\n"
  const promptLength = promptPrefix.length + safeText.length
  const systemInstructionLength = SYSTEM_INSTRUCTION.trim().length

  logger.info(
    {
      documentTextLength: documentText.length,
      safeTextLength: safeText.length,
      truncated,
      promptLength,
      systemInstructionLength,
      isLikelyFilename: !documentText.includes(" "),
    },
    "analyze-contract [1/4] text pre-processed"
  )

  // ── Stage 2: Gemini call ──────────────────────────────────────────────────

  // Track the current pipeline stage so catch branches can log precisely
  // where the failure occurred.
  type PipelineStage = "gemini_call" | "empty_response" | "json_parse"
  let pipelineStage: PipelineStage = "gemini_call"
  let rawText: string | null | undefined

  try {
    logger.info(
      {
        model: "gemini-3-flash-preview",
        maxOutputTokens: 8192,
        responseMimeType: "application/json",
        schemaTopLevelKeys: Object.keys(REPORT_SCHEMA.properties),
      },
      "analyze-contract [2/4] sending Gemini request"
    )

    const geminiResponse = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: [
        {
          role: "user",
          parts: [{ text: `${promptPrefix}${safeText}` }],
        },
      ],
      config: {
        systemInstruction: SYSTEM_INSTRUCTION.trim(),
        responseMimeType: "application/json",
        responseSchema: REPORT_SCHEMA,
        maxOutputTokens: 8192,
      },
    })

    // ── Stage 3: response inspection ─────────────────────────────────────────

    const finishReason = geminiResponse.candidates?.[0]?.finishReason
    const safetyRatings = geminiResponse.candidates?.[0]?.safetyRatings
    const usage = geminiResponse.usageMetadata

    logger.info(
      {
        finishReason,
        safetyRatings,
        promptTokenCount: usage?.promptTokenCount,
        candidatesTokenCount: usage?.candidatesTokenCount,
        totalTokenCount: usage?.totalTokenCount,
      },
      "analyze-contract [3/4] Gemini response received"
    )

    pipelineStage = "empty_response"
    rawText = geminiResponse.text

    if (!rawText) {
      logger.error(
        {
          finishReason,
          safetyRatings,
          candidateCount: geminiResponse.candidates?.length ?? 0,
          rawTextType: typeof rawText,
          rawTextValue: rawText,
        },
        "analyze-contract [3/4] EMPTY: Gemini returned null/empty text"
      )
      const detail = `finishReason=${finishReason ?? "unknown"}, candidates=${geminiResponse.candidates?.length ?? 0}`
      throw Object.assign(
        new Error(`Gemini returned an empty response (${detail})`),
        { pipelineStage: "empty_response" as const }
      )
    }

    logger.info(
      { rawTextLength: rawText.length },
      "analyze-contract [3/4] raw text received"
    )

    // Log a truncated preview at debug level so it appears when LOG_LEVEL=debug
    logger.debug(
      { rawTextPreview: rawText.slice(0, 500) },
      "analyze-contract [3/4] raw text preview (first 500 chars)"
    )

    // ── Stage 4: JSON parse ───────────────────────────────────────────────────

    pipelineStage = "json_parse"
    const report: unknown = JSON.parse(rawText)

    logger.info(
      { topLevelKeys: Object.keys(report as Record<string, unknown>) },
      "analyze-contract [4/4] JSON parsed successfully"
    )

    res.json(report)
  } catch (err) {
    // ── Catch: per-stage diagnostic handling ─────────────────────────────────

    // Determine which stage actually threw
    const stage: PipelineStage =
      (err as { pipelineStage?: PipelineStage }).pipelineStage ?? pipelineStage

    if (stage === "json_parse") {
      // Gemini returned something but it wasn't valid JSON (or didn't match
      // the schema).  Log the full raw text so we can inspect what arrived.
      const parseMsg = err instanceof Error ? err.message : String(err)
      logger.error(
        {
          stage,
          parseError: parseMsg,
          rawTextLength: rawText?.length,
          // Log full raw text at error level so it always appears in logs
          rawText: rawText ?? "(undefined)",
        },
        "analyze-contract FAILED at json_parse"
      )
      res.status(500).json({
        error: "Contract analysis failed — the AI returned a malformed response.",
        ...(isDev && {
          detail: {
            stage,
            message: parseMsg,
            rawTextLength: rawText?.length,
            rawTextPreview: rawText?.slice(0, 1000),
            promptLength,
            documentTextLength: documentText.length,
          },
        }),
      })
      return
    }

    if (stage === "empty_response") {
      // rawText was null/undefined/empty after a successful Gemini call
      const msg = err instanceof Error ? err.message : String(err)
      logger.error({ stage, message: msg }, "analyze-contract FAILED at empty_response")
      res.status(500).json({
        error: "Contract analysis failed — the AI returned an empty response.",
        ...(isDev && {
          detail: {
            stage,
            message: msg,
            promptLength,
            documentTextLength: documentText.length,
          },
        }),
      })
      return
    }

    // stage === "gemini_call": HTTP-level or API-level Gemini error
    const { httpStatus, geminiCode, geminiStatus, message, retryAfterSeconds } = parseGeminiApiError(err)

    logger.error(
      {
        stage,
        httpStatus,
        geminiCode,
        geminiStatus,
        message,
        promptLength,
        documentTextLength: documentText.length,
        safeTextLength: safeText.length,
      },
      "analyze-contract FAILED at gemini_call"
    )

    // Surface 429 as a 429 so the client can display a specific message
    const responseStatus = geminiCode === 429 ? 429 : 500
    const userFacingError =
      geminiCode === 429
        ? "Gemini rate limit reached — please wait a moment and try again."
        : "Contract analysis failed. Please try again."

    res.status(responseStatus).json({
      error: userFacingError,
      // retryAfterSeconds is included on 429s regardless of dev/prod so the
      // client can show an accurate countdown without relying on the dev-only
      // detail block.
      ...(geminiCode === 429 && retryAfterSeconds !== undefined && { retryAfterSeconds }),
      ...(isDev && {
        detail: {
          stage,
          message,
          geminiCode,
          geminiStatus,
          promptLength,
          documentTextLength: documentText.length,
          safeTextLength: safeText.length,
        },
      }),
    })
  }
})

export default router
