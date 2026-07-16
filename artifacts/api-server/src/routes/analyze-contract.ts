import { Router, type IRouter } from "express"
import { GoogleGenAI } from "@google/genai"
import { AnalyzeContractBody } from "@workspace/api-zod"
import { logger } from "../lib/logger.js"

const router: IRouter = Router()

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
        score: { type: "number", description: "Overall risk score between 0 (no risk) and 100 (extreme risk)." },
        level: { type: "string", enum: ["Low", "Medium", "High"] },
      },
      required: ["score", "level"],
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

Your job is to analyze the full text of a procurement contract provided by the user and return a deeply insightful, commercially rigorous structured report. The report covers executive summary, risk scoring, key contract terms, commercial risks, actionable recommendations, clause-level analysis, and an ESG assessment.

Guidelines:
- Analyze only what is present in the supplied contract text. Do not invent parties, values, or clauses that are not stated or clearly implied by the document.
- Be specific and commercial — quote or paraphrase actual clause language, payment terms, liability caps, renewal mechanics, and party names found in the text.
- Risk scores: 0-30 = Low, 31-65 = Medium, 66-100 = High. Set the level field to match the score.
- Always populate all required fields. Never leave arrays empty.
- For contractInformation.items, always include exactly 8 items using every available iconKey once: supplier, contractValue, startDate, endDate, autoRenewal, paymentTerms, currency, category.
- For aiRecommendations, use each iconKey exactly once: paymentTerms, slaPenalties, renewalRisk, esgObligations, terminationProtection.
- For clauseAnalysis, include exactly 6 clauses using each iconKey exactly once: payment, termination, liability, confidentiality, forceMajeure, compliance.
- For esgAssessment.categories, include all three subjects: Environmental, Social, Governance.
`

// ---------------------------------------------------------------------------
// POST /api/analyze-contract
// ---------------------------------------------------------------------------

router.post("/analyze-contract", async (req, res) => {
  if (!ai) {
    res.status(500).json({ error: "GEMINI_API_KEY is not configured on the server." })
    return
  }

  const parsed = AnalyzeContractBody.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid request body.", details: parsed.error.flatten() })
    return
  }

  const { documentText } = parsed.data

  // Log the received text length so it is visible in server logs and proves
  // the route received extracted document content, not a bare filename.
  logger.info(
    { textLength: documentText.length, isLikelyFilename: !documentText.includes(" ") },
    "analyze-contract: received document text"
  )

  // Server-side safety cap: gemini-3-flash-preview accepts up to 1M tokens;
  // 500k characters (~125k tokens) is a conservative hard limit.
  const MAX_SERVER_CHARS = 500_000
  const safeText =
    documentText.length > MAX_SERVER_CHARS
      ? documentText.slice(0, MAX_SERVER_CHARS) +
        "\n\n[Server truncated: document exceeded 500,000 characters]"
      : documentText

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: [
        {
          role: "user",
          parts: [
            {
              text: `Analyze the following contract document and return a comprehensive structured analysis report:\n\n${safeText}`,
            },
          ],
        },
      ],
      config: {
        systemInstruction: SYSTEM_INSTRUCTION.trim(),
        responseMimeType: "application/json",
        responseSchema: REPORT_SCHEMA,
        maxOutputTokens: 8192,
      },
    })

    const rawText = response.text
    if (!rawText) {
      throw new Error("Gemini returned an empty response.")
    }

    const report: unknown = JSON.parse(rawText)
    res.json(report)
  } catch (err) {
    logger.error({ err }, "Gemini contract analysis failed")
    res.status(500).json({ error: "Contract analysis failed. Please try again." })
  }
})

export default router
