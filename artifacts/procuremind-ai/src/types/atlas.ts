/**
 * Type definitions for Atlas — Strategic Sourcing Intelligence.
 *
 * These types define the data contracts for the three Atlas tabs:
 *   1. Supplier Evaluation  — multi-quote upload, AI extraction, scoring, award
 *   2. Market Intelligence  — category briefings, trend signals, outlook
 *   3. Savings Opportunities — identified savings pipeline
 *
 * All interfaces are designed to be directly returnable from the future
 * /api/assess-suppliers and /api/market-briefing routes, mirroring the
 * ContractAnalysisReport pattern used by Lex.
 */

// ---------------------------------------------------------------------------
// Supplier Evaluation
// ---------------------------------------------------------------------------

/** Per-file upload status within the multi-document upload workflow. */
export type SupplierFileStatus = "extracting" | "ready" | "error"

/** A single uploaded supplier quotation file with its extraction state. */
export interface SupplierFile {
  /** Stable client-generated UUID so React keys are stable across re-renders. */
  id: string
  name: string
  size: number
  type: string
  status: SupplierFileStatus
  errorMessage?: string
  /** Display name derived from filename; used as the supplier label. */
  supplierName: string
  /**
   * Full extracted text of the quotation document.
   * Populated after client-side extraction completes (status === "ready").
   * Passed to AtlasService.assessSuppliers() when the user triggers evaluation.
   */
  quotationText?: string
}

// ---------------------------------------------------------------------------
// Evaluated supplier — returned by /api/assess-suppliers
// ---------------------------------------------------------------------------

/** Five-band performance label — inverse of Lex's risk scale (higher = better). */
export type SupplierPerformanceLabel =
  | "Exceptional"
  | "Strong"
  | "Competitive"
  | "Marginal"
  | "Weak"

/** One scoring dimension in the five-axis supplier evaluation model. */
export interface SupplierScoreDimension {
  /** Human-readable dimension label. */
  dimension: string
  /** Percentage weight this dimension contributes to the overall score. */
  weight: number
  /** Raw dimension score 0–100 (higher = better supplier performance). */
  score: number
  /** 1–2 sentence rationale. */
  rationale: string
}

/** Fully evaluated supplier with composite score and per-dimension breakdown. */
export interface EvaluatedSupplier {
  id: string
  name: string
  country: string
  category: string
  /** Overall weighted composite score 0–100. */
  overallScore: number
  performanceLabel: SupplierPerformanceLabel
  /** Always exactly 5 entries matching the five evaluation axes. */
  dimensions: SupplierScoreDimension[]
}

// ---------------------------------------------------------------------------
// Comparison table
// ---------------------------------------------------------------------------

/** A single extracted commercial term row in the multi-supplier comparison. */
export interface CommercialTerm {
  key: string
  label: string
  /** Map of supplierId → extracted value string. */
  values: Record<string, string>
  /** supplierId with the most favourable value; null if no clear winner. */
  bestSupplierId: string | null
}

// ---------------------------------------------------------------------------
// Award recommendation
// ---------------------------------------------------------------------------

export interface AwardRecommendation {
  recommendedSupplierId: string
  rationale: string
  /** Three bullet-point factors that drove the recommendation. */
  keyFactors: string[]
  /** Human-readable savings vs next-best supplier (e.g. "$300,000 vs TechVend"). */
  savingsVsNextBest: string
  riskNote: string
}

// ---------------------------------------------------------------------------
// Negotiation suggestions
// ---------------------------------------------------------------------------

export type NegotiationPriority = "High" | "Medium" | "Low"

export interface NegotiationLever {
  lever: string
  priority: NegotiationPriority
  suggestion: string
}

export interface NegotiationSuggestion {
  supplierId: string
  levers: NegotiationLever[]
}

// ---------------------------------------------------------------------------
// Full evaluation result (future API response shape)
// ---------------------------------------------------------------------------

export interface SupplierEvaluationResult {
  comparisonTerms: CommercialTerm[]
  suppliers: EvaluatedSupplier[]
  awardRecommendation: AwardRecommendation
  negotiationSuggestions: NegotiationSuggestion[]
}

// ---------------------------------------------------------------------------
// Market Intelligence
// ---------------------------------------------------------------------------

export type MarketCategory =
  | "IT Services"
  | "Logistics"
  | "Raw Materials"
  | "Professional Services"
  | "Manufacturing"

export type TrendDirection = "up" | "down" | "flat"

export interface OutlookPeriod {
  label: "30-Day" | "60-Day" | "90-Day"
  signal: "Lock In" | "Monitor" | "Rebid" | "Advance" | "Hold" | "Hedge"
  detail: string
}

/** Market briefing for a single procurement category — future API response. */
export interface MarketBriefing {
  category: MarketCategory
  trend: TrendDirection
  trendLabel: string
  /** e.g. "+12%" */
  trendPercent: string
  keyDrivers: string[]
  outlooks: OutlookPeriod[]
  procurementRecommendation: string
}

// ---------------------------------------------------------------------------
// Savings Opportunities
// ---------------------------------------------------------------------------

export type SavingsActionType = "Consolidate" | "Renegotiate" | "Rebid" | "Substitute"

export interface SavingsOpportunity {
  id: string
  category: string
  /** Estimated annual saving in $M. */
  estimatedSavingM: number
  /** Atlas confidence in the estimate, 0–100. */
  confidencePct: number
  actionType: SavingsActionType
  description: string
  /** Number of suppliers affected. */
  supplierCount: number
}
