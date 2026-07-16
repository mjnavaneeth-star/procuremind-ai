/**
 * Type definitions for the Contract Intelligence (Lex) AI Analysis Report.
 *
 * These interfaces define the exact JSON contract between the AI Report page
 * and the Gemini-backed analysis service (see `src/services/GeminiService.ts`).
 * The API server enforces this shape via a structured JSON output schema passed
 * to Gemini, so no remapping is needed between the raw API response and the UI.
 */

// ---------------------------------------------------------------------------
// Executive Summary
// ---------------------------------------------------------------------------

export interface ExecutiveSummary {
  /** AI-generated narrative summarizing the contract at a glance. */
  summary: string
}

// ---------------------------------------------------------------------------
// Risk Score — overall and per-category breakdown
// ---------------------------------------------------------------------------

/** Five-band risk label derived from the weighted composite score. */
export type RiskLevel = "Very Low" | "Low" | "Medium" | "High" | "Critical"

/** Confidence in the assessment given the completeness of the contract text. */
export type RiskConfidence = "High" | "Medium" | "Low"

/** The six procurement risk categories used in the weighted scoring model. */
export type RiskCategoryName =
  | "Commercial Risk"
  | "Legal Risk"
  | "Operational Risk"
  | "Supplier Risk"
  | "ESG & Compliance Risk"
  | "Financial Risk"

export interface RiskCategoryScore {
  /** One of the six weighted category names. */
  category: RiskCategoryName
  /** Percentage weight this category contributes to the overall score (20/20/20/15/15/10). */
  weight: number
  /** Raw category score 0–100 before weighting. */
  score: number
  /** 1–2 sentence rationale explaining why this category received this score. */
  rationale: string
}

export interface RiskScore {
  /**
   * Overall weighted composite risk score 0–100.
   * = Σ (category.score × category.weight / 100)
   */
  score: number
  /** Risk tier derived from the composite score (0–20 Very Low … 81–100 Critical). */
  level: RiskLevel
  /** Confidence in the assessment based on the completeness of the contract text. */
  confidence: RiskConfidence
  /** Per-category breakdown — always exactly 6 entries. */
  breakdown: RiskCategoryScore[]
}

// ---------------------------------------------------------------------------
// Contract Information
// ---------------------------------------------------------------------------

/** Icon identifiers the UI maps to concrete icon components. */
export type ContractInfoIconKey =
  | "supplier"
  | "contractValue"
  | "startDate"
  | "endDate"
  | "autoRenewal"
  | "paymentTerms"
  | "currency"
  | "category"

export interface ContractInfoItem {
  iconKey: ContractInfoIconKey
  label: string
  value: string
}

export interface ContractInformation {
  items: ContractInfoItem[]
}

// ---------------------------------------------------------------------------
// Commercial Risks
// ---------------------------------------------------------------------------

export type RiskSeverity = "High" | "Medium" | "Low"

export interface CommercialRisk {
  risk: string
  severity: RiskSeverity
  clause: string
  recommendation: string
}

// ---------------------------------------------------------------------------
// AI Recommendations
// ---------------------------------------------------------------------------

export type RecommendationIconKey =
  | "paymentTerms"
  | "slaPenalties"
  | "renewalRisk"
  | "esgObligations"
  | "terminationProtection"

export interface AIRecommendation {
  iconKey: RecommendationIconKey
  title: string
  detail: string
}

// ---------------------------------------------------------------------------
// Clause Analysis
// ---------------------------------------------------------------------------

export type ClauseIconKey =
  | "payment"
  | "termination"
  | "liability"
  | "confidentiality"
  | "forceMajeure"
  | "compliance"

export interface ClauseAnalysisItem {
  key: string
  iconKey: ClauseIconKey
  title: string
  summary: string
}

// ---------------------------------------------------------------------------
// ESG Assessment
// ---------------------------------------------------------------------------

export type ESGCategory = "Environmental" | "Social" | "Governance"

export interface ESGCategoryScore {
  subject: ESGCategory
  score: number
  fullMark: number
}

export interface ESGAssessment {
  categories: ESGCategoryScore[]
  narrative: string
}

// ---------------------------------------------------------------------------
// Aggregate report contract
// ---------------------------------------------------------------------------

export interface ContractAnalysisReport {
  executiveSummary: ExecutiveSummary
  riskScore: RiskScore
  contractInformation: ContractInformation
  commercialRisks: CommercialRisk[]
  aiRecommendations: AIRecommendation[]
  clauseAnalysis: ClauseAnalysisItem[]
  esgAssessment: ESGAssessment
}
