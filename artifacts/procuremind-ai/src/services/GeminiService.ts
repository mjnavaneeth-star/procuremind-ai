/**
 * GeminiService
 * ---------------------------------------------------------------------------
 * Service layer for AI-powered contract analysis, intended to be backed by
 * the Google Gemini API.
 *
 * Architecture notes:
 * - `analyzeContract` is the single entry point the UI calls. It currently
 *   returns a static mock response that conforms exactly to the
 *   `ContractAnalysisReport` contract defined in
 *   `src/types/contract-analysis.ts`.
 * - When the Gemini integration is wired in, replace the body of
 *   `analyzeContract` with a real API call (e.g. sending `documentText` to
 *   Gemini with a structured-output/JSON schema prompt) and map its response
 *   onto the same `ContractAnalysisReport` shape. No changes should be needed
 *   in the UI layer, since it only depends on this contract.
 * - Kept as a plain async function (not a React hook) so it can be called
 *   from anywhere — page components, future API routes, etc.
 */

import type { ContractAnalysisReport } from "@/types/contract-analysis"

const MOCK_CONTRACT_ANALYSIS_REPORT: ContractAnalysisReport = {
  executiveSummary: {
    summary:
      "This Master Service Agreement between the buying organization and TechCorp Solutions Inc. covers " +
      "enterprise IT hardware procurement valued at approximately $4.2M annually. The contract runs a " +
      "3-year term with Net 45 payment terms and auto-renews annually. Lex flagged an uncapped liability " +
      "clause and a narrow renewal opt-out window as the most material commercial risks. Overall risk " +
      "exposure is moderate — 5 clauses were identified for renegotiation ahead of the January 2026 renewal.",
  },

  riskScore: {
    score: 58,
    level: "Medium",
  },

  contractInformation: {
    items: [
      { iconKey: "supplier", label: "Supplier Name", value: "TechCorp Solutions Inc." },
      { iconKey: "contractValue", label: "Contract Value", value: "$4,200,000 / year" },
      { iconKey: "startDate", label: "Start Date", value: "Jan 15, 2023" },
      { iconKey: "endDate", label: "End Date", value: "Jan 14, 2026" },
      { iconKey: "autoRenewal", label: "Auto Renewal", value: "Enabled (12-month terms)" },
      { iconKey: "paymentTerms", label: "Payment Terms", value: "Net 45 days" },
      { iconKey: "currency", label: "Currency", value: "USD" },
      { iconKey: "category", label: "Category", value: "IT Hardware & Infrastructure" },
    ],
  },

  commercialRisks: [
    {
      risk: "Uncapped liability",
      severity: "High",
      clause: "Section 9.3 — Limitation of Liability",
      recommendation: "Negotiate a liability cap tied to 12 months of contract value.",
    },
    {
      risk: "No price protection",
      severity: "Medium",
      clause: "Section 4.1 — Pricing & Adjustments",
      recommendation: "Add a CPI-indexed pricing ceiling ahead of the next renewal.",
    },
    {
      risk: "Narrow renewal opt-out window",
      severity: "Medium",
      clause: "Section 12.2 — Term & Renewal",
      recommendation: "Extend the opt-out notice window from 60 to 90 days.",
    },
    {
      risk: "Single-source dependency",
      severity: "Low",
      clause: "Exhibit B — Scope of Supply",
      recommendation: "Qualify a secondary supplier for critical hardware components.",
    },
    {
      risk: "Missing SLA penalty clause",
      severity: "Medium",
      clause: "Section 6.4 — Service Levels",
      recommendation: "Introduce service credits for SLA breaches exceeding 99.5% uptime target.",
    },
  ],

  aiRecommendations: [
    {
      iconKey: "paymentTerms",
      title: "Renegotiate payment terms",
      detail:
        "Shift from Net 45 to Net 30 to improve working capital, or secure a 2% early-payment discount.",
    },
    {
      iconKey: "slaPenalties",
      title: "Clarify SLA penalties",
      detail: "Define explicit service credits tied to uptime and response-time thresholds.",
    },
    {
      iconKey: "renewalRisk",
      title: "Reduce renewal risk",
      detail:
        "Extend the auto-renewal opt-out window to 90 days and set an internal alert 120 days out.",
    },
    {
      iconKey: "esgObligations",
      title: "Strengthen ESG obligations",
      detail: "Request an updated labor practice attestation and annual carbon disclosure commitment.",
    },
    {
      iconKey: "terminationProtection",
      title: "Improve termination protection",
      detail:
        "Add a mutual termination clause for change-of-control events and cap early termination fees.",
    },
  ],

  clauseAnalysis: [
    {
      key: "payment",
      iconKey: "payment",
      title: "Payment Terms",
      summary:
        "Net 45-day payment cycle with monthly invoicing. A 1.5% monthly penalty applies to late payments, " +
        "while a 2% discount is available for payment within 10 days. No CPI-indexed pricing protection " +
        "was identified for the remaining contract term.",
    },
    {
      key: "termination",
      iconKey: "termination",
      title: "Termination",
      summary:
        "Either party may terminate for convenience with 90 days' written notice. Termination for cause " +
        "requires a 30-day cure period. Early termination triggers a fee equal to the remaining 6 months " +
        "of contract value — no exception carved out for change-of-control events.",
    },
    {
      key: "liability",
      iconKey: "liability",
      title: "Liability",
      summary:
        "Liability for direct damages is capped at 12 months of fees paid, but indirect and consequential " +
        "damages remain uncapped under Section 9.3. This is the single highest-priority item for " +
        "renegotiation identified in this contract.",
    },
    {
      key: "confidentiality",
      iconKey: "confidentiality",
      title: "Confidentiality",
      summary:
        "Standard mutual NDA terms apply, surviving 3 years past termination. Data handling provisions " +
        "reference SOC 2 Type II controls but do not specify breach notification timelines — recommend " +
        "adding a 72-hour notification requirement.",
    },
    {
      key: "force-majeure",
      iconKey: "forceMajeure",
      title: "Force Majeure",
      summary:
        "Broad force majeure language covers natural disasters, labor disputes, and supply chain " +
        "disruptions. No carve-out exists for prolonged events exceeding 90 days, which could leave the " +
        "organization without a clear off-ramp during extended disruptions.",
    },
    {
      key: "compliance",
      iconKey: "compliance",
      title: "Compliance",
      summary:
        "Supplier attests to compliance with export control regulations and anti-bribery statutes. Code " +
        "of conduct was last signed in 2023 and is due for renewal. Labor practice attestation is not " +
        "currently on file.",
    },
  ],

  esgAssessment: {
    categories: [
      { subject: "Environmental", score: 74, fullMark: 100 },
      { subject: "Social", score: 61, fullMark: 100 },
      { subject: "Governance", score: 83, fullMark: 100 },
    ],
    narrative:
      "Governance practices lead the ESG profile, while social scoring is dragged down by a missing " +
      "labor practice attestation on file for this supplier.",
  },
}

class GeminiServiceImpl {
  /**
   * Analyzes the extracted text of an uploaded contract and returns a
   * structured report matching `ContractAnalysisReport`.
   *
   * Placeholder implementation: returns static mock data regardless of
   * input. Replace with a real Gemini API call (structured JSON output)
   * when the integration is ready — keep the return shape identical.
   */
  async analyzeContract(documentText: string): Promise<ContractAnalysisReport> {
    // TODO(gemini-integration): send `documentText` to the Gemini API with a
    // structured-output schema matching `ContractAnalysisReport`, then return
    // the parsed/validated response instead of the mock below.
    void documentText

    return MOCK_CONTRACT_ANALYSIS_REPORT
  }
}

export const GeminiService = new GeminiServiceImpl()
