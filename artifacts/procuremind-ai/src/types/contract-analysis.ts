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
// Risk Score
// ---------------------------------------------------------------------------

export type RiskLevel = "Low" | "Medium" | "High"

export interface RiskScore {
  /** Overall risk score from 0-100. */
  score: number
  /** Risk tier derived from the score (Low / Medium / High). */
  level: RiskLevel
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
