/**
 * Strategic Sourcing Intelligence (Atlas)
 * ---------------------------------------------------------------------------
 * Three-tab module:
 *   1. Supplier Evaluation  — multi-quote upload → AI extraction → comparison
 *                             table → scoring → award recommendation → negotiation
 *   2. Market Intelligence  — category-level trend briefings with 30/60/90-day outlook
 *   3. Savings Opportunities — identified savings pipeline ($42.5M across 6 categories)
 *
 * Architecture: fully wired. The Supplier Evaluation tab uses real client-side
 * text extraction (pdfjs-dist / mammoth, identical to Lex) and calls the live
 * /api/assess-suppliers endpoint backed by Gemini structured output.
 * Market Intelligence and Savings Opportunities use seeded mock data pending
 * their own API routes (/api/market-briefing etc.).
 *
 * Visual language: identical tokens to Lex (contract-report.tsx) —
 * same color scale, score rings, progress bars, badge classes, card patterns.
 */

import * as React from "react"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from "@/components/ui/accordion"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { cn } from "@/lib/utils"
import { extractTextFromFile } from "@/lib/extract-contract-text"
import { AtlasService, MarketBriefingSessionContext, RateLimitError } from "@/services/AtlasService"
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  ChevronRight,
  DollarSign,
  FileText,
  Loader2,
  Map as MapIcon,
  Minus,
  RefreshCcw,
  ShieldAlert,
  Sparkles,
  TrendingDown,
  TrendingUp,
  UploadCloud,
  X,
  Zap,
} from "lucide-react"
import type {
  AwardRecommendation,
  CommercialTerm,
  EvaluatedSupplier,
  MarketBriefing,
  MarketCategory,
  NegotiationSuggestion,
  SavingsOpportunity,
  SupplierEvaluationResult,
  SupplierFile,
} from "@/types/atlas"

// ─────────────────────────────────────────────────────────────────────────────
// Mock data
// ─────────────────────────────────────────────────────────────────────────────

const MOCK_SUPPLIERS: EvaluatedSupplier[] = [
  {
    id: "techvend",
    name: "TechVend Inc.",
    country: "🇩🇪 Germany",
    category: "IT Infrastructure",
    overallScore: 67,
    performanceLabel: "Competitive",
    dimensions: [
      { dimension: "Price Competitiveness", weight: 30, score: 58, rationale: "Unit price of $480/seat is 14% above the evaluated average; limited volume discount offered." },
      { dimension: "Commercial Terms",      weight: 20, score: 68, rationale: "Net-30 payment and 24-month warranty are market-standard; auto-renewal clause adds lock-in risk." },
      { dimension: "Delivery & Logistics",  weight: 20, score: 62, rationale: "6-week lead time is the longest of the three evaluated suppliers; no expedite option quoted." },
      { dimension: "Quality & SLA",         weight: 15, score: 74, rationale: "99.5% uptime SLA is acceptable but below the industry benchmark of 99.9% for enterprise IT." },
      { dimension: "Supplier Risk",         weight: 15, score: 72, rationale: "Established 12-year track record; moderate concentration risk with single-country manufacturing." },
    ],
  },
  {
    id: "cloudsource",
    name: "CloudSource Ltd.",
    country: "🇺🇸 United States",
    category: "IT Infrastructure",
    overallScore: 83,
    performanceLabel: "Strong",
    dimensions: [
      { dimension: "Price Competitiveness", weight: 30, score: 88, rationale: "Lowest unit price at $420/seat with an additional 5% volume tier at 500+ seats. Best-in-class." },
      { dimension: "Commercial Terms",      weight: 20, score: 82, rationale: "Net-45 payment extends cash cycle favourably; 36-month warranty and no auto-renewal are positive." },
      { dimension: "Delivery & Logistics",  weight: 20, score: 90, rationale: "4-week lead time with guaranteed SLA on delivery dates and an expedite option at no premium." },
      { dimension: "Quality & SLA",         weight: 15, score: 94, rationale: "99.9% uptime guarantee with penalty clauses; dedicated customer success manager included." },
      { dimension: "Supplier Risk",         weight: 15, score: 76, rationale: "Publicly listed with strong financials; some key-person risk at account management level." },
    ],
  },
  {
    id: "datapeak",
    name: "DataPeak Solutions",
    country: "🇸🇬 Singapore",
    category: "IT Infrastructure",
    overallScore: 71,
    performanceLabel: "Competitive",
    dimensions: [
      { dimension: "Price Competitiveness", weight: 30, score: 72, rationale: "Unit price of $456/seat is competitive; however no penalty clause protects against future increases." },
      { dimension: "Commercial Terms",      weight: 20, score: 58, rationale: "Net-30 terms and auto-renewal clause; 24-month warranty matches TechVend but trails CloudSource." },
      { dimension: "Delivery & Logistics",  weight: 20, score: 78, rationale: "5-week lead time is mid-table; Singapore base introduces APAC logistics dependency for EU sites." },
      { dimension: "Quality & SLA",         weight: 15, score: 76, rationale: "99.7% uptime is above average; SLA penalties absent from quote — must be negotiated separately." },
      { dimension: "Supplier Risk",         weight: 15, score: 64, rationale: "Series B company with 4 years of operation; financial stability is the primary concern." },
    ],
  },
]

const MOCK_TERMS: CommercialTerm[] = [
  { key: "contractValue",  label: "Total Contract Value",  values: { techvend: "$2,400,000", cloudsource: "$2,100,000", datapeak: "$2,280,000" }, bestSupplierId: "cloudsource" },
  { key: "unitPrice",      label: "Unit Price (per seat)", values: { techvend: "$480",        cloudsource: "$420",        datapeak: "$456"        }, bestSupplierId: "cloudsource" },
  { key: "paymentTerms",   label: "Payment Terms",         values: { techvend: "Net-30",       cloudsource: "Net-45",      datapeak: "Net-30"      }, bestSupplierId: "cloudsource" },
  { key: "leadTime",       label: "Delivery Lead Time",    values: { techvend: "6 weeks",      cloudsource: "4 weeks",     datapeak: "5 weeks"     }, bestSupplierId: "cloudsource" },
  { key: "warranty",       label: "Warranty Period",       values: { techvend: "24 months",    cloudsource: "36 months",   datapeak: "24 months"   }, bestSupplierId: "cloudsource" },
  { key: "sla",            label: "SLA Uptime Guarantee",  values: { techvend: "99.5%",        cloudsource: "99.9%",       datapeak: "99.7%"       }, bestSupplierId: "cloudsource" },
  { key: "penalty",        label: "Penalty Clause",        values: { techvend: "Yes",          cloudsource: "Yes",         datapeak: "No"          }, bestSupplierId: null },
  { key: "autoRenewal",    label: "Auto-renewal",          values: { techvend: "Yes",          cloudsource: "No",          datapeak: "Yes"         }, bestSupplierId: "cloudsource" },
]

const MOCK_AWARD: AwardRecommendation = {
  recommendedSupplierId: "cloudsource",
  rationale:
    "CloudSource Ltd. delivers the strongest overall value proposition across all five evaluation dimensions. Its unit price is 14% below the next-best supplier, lead time is the shortest at 4 weeks, and its 99.9% SLA guarantee with penalty clauses provides the most robust risk protection.",
  keyFactors: [
    "Lowest total contract value — saves $300K vs TechVend and $180K vs DataPeak",
    "Only supplier offering Net-45 payment and no auto-renewal, reducing lock-in risk",
    "Highest quality score (94/100) with included expedite option and penalty SLA",
  ],
  savingsVsNextBest: "$180,000 vs DataPeak Solutions",
  riskNote:
    "Recommend inclusion of a key-person clause for the account manager and a 6-month price stability guarantee before award.",
}

const MOCK_NEGOTIATION: NegotiationSuggestion[] = [
  {
    supplierId: "cloudsource",
    levers: [
      { lever: "Volume Tier Discount", priority: "High", suggestion: "Activate the 500-seat volume tier immediately. Committing to 520 seats triggers an additional 5% reduction, saving ~$109K on the base price." },
      { lever: "Implementation Support", priority: "Medium", suggestion: "Request complimentary onboarding and a 90-day hypercare period; CloudSource's deal size makes this a realistic concession." },
      { lever: "Multi-year Pricing Lock", priority: "Low", suggestion: "Negotiate a 3-year price cap clause to protect against the quoted 8% IT services price increase forecast." },
    ],
  },
  {
    supplierId: "techvend",
    levers: [
      { lever: "Price Alignment", priority: "High", suggestion: "Use CloudSource's $420 unit price as a benchmark. Request TechVend to match within 5% ($441) as a condition of staying on the shortlist." },
      { lever: "Lead Time Reduction", priority: "High", suggestion: "Require a commitment to 4-week delivery for the first three purchase orders, or exclude from final award consideration." },
      { lever: "Auto-renewal Removal", priority: "Medium", suggestion: "Remove the auto-renewal clause or convert to an opt-in with 90-day notice — standard across 78% of similar IT contracts." },
    ],
  },
  {
    supplierId: "datapeak",
    levers: [
      { lever: "SLA Penalty Clause", priority: "High", suggestion: "Insist on a penalty clause of 2% monthly credit per 0.1% SLA miss below 99.7%. Currently absent from the quote — non-negotiable for award." },
      { lever: "Financial Stability Guarantee", priority: "High", suggestion: "Request 12 months of audited financial statements and a performance bond given the Series B stage of the business." },
      { lever: "Price Lock", priority: "Medium", suggestion: "Negotiate a 24-month unit price cap; supplier's growth stage creates incentive to raise prices at renewal." },
    ],
  },
]

const MOCK_EVALUATION: SupplierEvaluationResult = {
  comparisonTerms: MOCK_TERMS,
  suppliers: MOCK_SUPPLIERS,
  awardRecommendation: MOCK_AWARD,
  negotiationSuggestions: MOCK_NEGOTIATION,
}

const MARKET_CATEGORIES: MarketCategory[] = [
  "IT Services",
  "Logistics",
  "Raw Materials",
  "Professional Services",
  "Manufacturing",
]

const MOCK_BRIEFINGS: Record<MarketCategory, MarketBriefing> = {
  "IT Services": {
    category: "IT Services",
    trend: "up",
    trendLabel: "Prices rising",
    trendPercent: "+12%",
    keyDrivers: [
      "Accelerating enterprise AI adoption is driving demand for infrastructure services beyond supply capacity.",
      "Cloud migration workloads are creating a sustained backlog with hyperscaler partners through Q1 2025.",
      "IT talent shortages across EMEA are inflating managed-service labour components by 8–14%.",
    ],
    outlooks: [
      { label: "30-Day", signal: "Lock In", detail: "Lock in current pricing before Q4 budget cycles push rates higher. Request 12-month price stability clauses." },
      { label: "60-Day", signal: "Monitor", detail: "Monitor hyperscaler capacity announcements. New data centre expansions expected to partially relieve demand by December." },
      { label: "90-Day", signal: "Rebid", detail: "Initiate RFP for any contracts expiring in H1 2025 to capture competitive tension while new capacity enters the market." },
    ],
    procurementRecommendation: "Advance contracting is strongly recommended. Issue RFQs this week and target award before November 1 to avoid 8–15% Q4 price escalation.",
  },
  "Logistics": {
    category: "Logistics",
    trend: "down",
    trendLabel: "Prices softening",
    trendPercent: "−3%",
    keyDrivers: [
      "Global freight overcapacity is suppressing spot and contract rates across road and ocean lanes.",
      "Fuel prices have stabilised following the summer spike, reducing the fuel surcharge component by 6%.",
      "New APAC–Europe shipping capacity came online in Q3, improving lane availability and lead times.",
    ],
    outlooks: [
      { label: "30-Day", signal: "Hold", detail: "Delay contract renewals where possible. Rates are still declining and carriers are showing pricing flexibility." },
      { label: "60-Day", signal: "Rebid", detail: "Optimal window for rebidding freight contracts is opening. Target a 5–8% YoY reduction on major lanes." },
      { label: "90-Day", signal: "Lock In", detail: "Market correction expected by Q1 2025 as demand recovers. Lock in 12–18 month contracts after rebid to capture current lows." },
    ],
    procurementRecommendation: "Hold renewals for 4–6 weeks then initiate a targeted rebid. Current market conditions support 6–9% savings on your freight spend.",
  },
  "Raw Materials": {
    category: "Raw Materials",
    trend: "up",
    trendLabel: "Prices rising sharply",
    trendPercent: "+8%",
    keyDrivers: [
      "Copper and lithium supply constraints driven by LATAM export restrictions are adding cost pressure.",
      "Geopolitical tensions in key mining regions are creating supply chain uncertainty for Q4 production.",
      "Demand from EV manufacturing has created sustained upward pressure on base metal prices globally.",
    ],
    outlooks: [
      { label: "30-Day", signal: "Advance", detail: "Advance purchase orders for Q4 production requirements immediately to avoid the forecast 8% price increase." },
      { label: "60-Day", signal: "Hedge", detail: "Consider commodity hedging instruments for copper exposure beyond 60 days to protect against geopolitical escalation." },
      { label: "90-Day", signal: "Monitor", detail: "LATAM export restriction review expected in January. Monitor for potential relief before committing to long-term contracts." },
    ],
    procurementRecommendation: "Recommend advancing Q4 purchase orders this week. Estimated cost avoidance of $7.2M against forecast prices if orders are placed within 10 days.",
  },
  "Professional Services": {
    category: "Professional Services",
    trend: "flat",
    trendLabel: "Market stabilising",
    trendPercent: "+1%",
    keyDrivers: [
      "Consulting and advisory rates are stabilising after 18 months of post-pandemic inflation.",
      "Increased supply of senior talent from Big Four restructuring programmes is tempering rate growth.",
      "Client demand for fixed-fee engagements is rising, creating leverage for outcome-based pricing models.",
    ],
    outlooks: [
      { label: "30-Day", signal: "Hold", detail: "No urgency to act. Market is stable and new talent supply is entering over the next 60 days." },
      { label: "60-Day", signal: "Rebid", detail: "Good window to benchmark existing advisory relationships. Target fixed-fee or capped T&M structures in rebids." },
      { label: "90-Day", signal: "Lock In", detail: "Rate stabilisation may be temporary. Lock in multi-year rate cards after successful rebid to protect 2025 budgets." },
    ],
    procurementRecommendation: "Initiate benchmarking of top 3 advisory relationships within 45 days. Estimated 8–12% rate reduction achievable through structured negotiation.",
  },
  "Manufacturing": {
    category: "Manufacturing",
    trend: "up",
    trendLabel: "Cost pressures rising",
    trendPercent: "+5%",
    keyDrivers: [
      "European energy costs remain elevated, adding 4–7% to manufacturing service costs for EMEA suppliers.",
      "Labour costs in key manufacturing hubs are rising 6–8% driven by minimum wage legislation.",
      "Tooling and capital equipment costs are inflating at 5% as suppliers pass through their own input cost increases.",
    ],
    outlooks: [
      { label: "30-Day", signal: "Lock In", detail: "Lock in current pricing for manufacturing contracts before Q4 energy cost reset. Expect 5–8% January increases." },
      { label: "60-Day", signal: "Monitor", detail: "Monitor EU energy futures market. A drop below €80/MWh would signal the right time to rebid energy-intensive manufacturing." },
      { label: "90-Day", signal: "Hedge", detail: "Evaluate dual-sourcing with APAC manufacturers as a hedge against continued EMEA energy cost escalation into 2025." },
    ],
    procurementRecommendation: "Lock in EMEA manufacturing contracts before November to avoid January energy-related price resets. Initiate dual-source pilot with one APAC supplier for risk diversification.",
  },
}

const MOCK_SAVINGS: SavingsOpportunity[] = [
  { id: "s1", category: "IT Infrastructure",        estimatedSavingM: 12.3, confidencePct: 94, actionType: "Consolidate",   description: "Consolidate 8 fragmented IT infrastructure suppliers to a panel of 2. Achieves volume leverage and eliminates duplicated SLA management overhead.", supplierCount: 8 },
  { id: "s2", category: "Freight & Logistics",       estimatedSavingM:  8.7, confidencePct: 89, actionType: "Rebid",        description: "Current freight contracts expire Q1 2025. Softening market and lane overcapacity create a strong rebid opportunity. Target 6–9% rate reduction.", supplierCount: 4 },
  { id: "s3", category: "Raw Materials (Copper)",    estimatedSavingM:  7.2, confidencePct: 72, actionType: "Renegotiate",  description: "Advance Q4 purchase orders before the forecast 8% copper price increase driven by LATAM export restrictions. Partial hedge with futures.", supplierCount: 3 },
  { id: "s4", category: "Professional Services",     estimatedSavingM:  6.1, confidencePct: 68, actionType: "Rebid",        description: "Benchmark top advisory relationships against market rates. Fixed-fee conversion and multi-supplier competition can yield 8–12% reduction.", supplierCount: 6 },
  { id: "s5", category: "Hardware Refresh",          estimatedSavingM:  5.4, confidencePct: 88, actionType: "Substitute",   description: "Replace two incumbent hardware suppliers with cloud-native equivalents. Eliminates CapEx cycle and converts to OpEx at 18% lower total cost.", supplierCount: 2 },
  { id: "s6", category: "Facilities Management",    estimatedSavingM:  2.8, confidencePct: 54, actionType: "Renegotiate",  description: "Facilities contracts are 3 years old and have not been benchmarked since signing. Market survey indicates 10–15% reduction is achievable.", supplierCount: 5 },
]

// ─────────────────────────────────────────────────────────────────────────────
// Helper functions — mirror Lex's getRiskProfile but inverted (higher = better)
// ─────────────────────────────────────────────────────────────────────────────

function getSupplierScoreProfile(score: number) {
  if (score >= 80) return { label: "Strong",       textClass: "text-emerald-600 dark:text-emerald-400", ringClass: "stroke-emerald-500", badgeClass: "bg-emerald-500 text-white",            barClass: "bg-emerald-500" }
  if (score >= 60) return { label: "Competitive",  textClass: "text-primary",                           ringClass: "stroke-primary",      badgeClass: "bg-primary text-primary-foreground",   barClass: "bg-primary" }
  if (score >= 40) return { label: "Marginal",     textClass: "text-amber-500",                         ringClass: "stroke-amber-500",    badgeClass: "bg-amber-500 text-white",              barClass: "bg-amber-500" }
  if (score >= 20) return { label: "Weak",         textClass: "text-orange-600 dark:text-orange-400",   ringClass: "stroke-orange-500",   badgeClass: "bg-orange-500 text-white",             barClass: "bg-orange-500" }
  return              { label: "Poor",         textClass: "text-destructive",                       ringClass: "stroke-destructive",  badgeClass: "bg-destructive text-destructive-foreground", barClass: "bg-destructive" }
}

function getPriorityBadge(priority: string) {
  if (priority === "High")   return "bg-destructive text-destructive-foreground"
  if (priority === "Medium") return "bg-amber-500 text-white"
  return "bg-muted text-muted-foreground"
}

function getActionTypeBadge(action: string) {
  if (action === "Consolidate") return "bg-primary/10 text-primary border-primary/30"
  if (action === "Rebid")       return "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30"
  if (action === "Renegotiate") return "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30"
  return "bg-muted text-muted-foreground border-border"
}

function formatBytes(bytes: number) {
  const kb = bytes / 1024
  return kb < 1024 ? `${kb.toFixed(1)} KB` : `${(kb / 1024).toFixed(2)} MB`
}

function supplierNameFromFilename(name: string) {
  return name
    .replace(/\.[^.]+$/, "")
    .replace(/[-_]/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim() || name
}

// ─────────────────────────────────────────────────────────────────────────────
// Atlas processing steps — parallel to Lex's PROCESSING_STEPS
// ─────────────────────────────────────────────────────────────────────────────

const ATLAS_STEPS = [
  "Reading Supplier Quotations...",
  "Extracting Commercial Terms...",
  "Scoring Suppliers...",
  "Generating Recommendations...",
]

// ─────────────────────────────────────────────────────────────────────────────
// Sub-components
// ─────────────────────────────────────────────────────────────────────────────

/** Per-file status chip — mirrors Lex's file card but compact for multi-file lists. */
function SupplierFileChip({
  file,
  onRemove,
}: {
  file: SupplierFile
  onRemove: (id: string) => void
}) {
  const ext = file.name.split(".").pop()?.toUpperCase() ?? ""
  return (
    <div className="flex items-center gap-3 rounded-xl border bg-muted/30 px-4 py-3 animate-in fade-in slide-in-from-bottom-1 duration-300">
      <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
        <FileText className="w-4 h-4 text-primary" />
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-sm font-medium text-foreground truncate">{file.supplierName}</span>
          <Badge variant="outline" className="text-[10px] font-bold shrink-0">{ext}</Badge>
        </div>
        <div className="flex items-center gap-1.5 mt-0.5">
          {file.status === "extracting" && (
            <span className="flex items-center gap-1 text-xs text-primary font-medium">
              <Loader2 className="w-3 h-3 animate-spin" />
              Reading document…
            </span>
          )}
          {file.status === "ready" && (
            <span className="flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400 font-medium">
              <CheckCircle2 className="w-3 h-3" />
              Ready · {formatBytes(file.size)}
            </span>
          )}
          {file.status === "error" && (
            <span className="flex items-center gap-1 text-xs text-destructive font-medium">
              <AlertTriangle className="w-3 h-3" />
              {file.errorMessage ?? "Extraction failed"}
            </span>
          )}
        </div>
      </div>
      <button
        onClick={() => onRemove(file.id)}
        className="text-muted-foreground hover:text-foreground transition-colors p-1 rounded-md hover:bg-muted shrink-0"
        aria-label={`Remove ${file.supplierName}`}
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  )
}

/** Full-page analyzing overlay — identical structure to Lex's AnalyzingScreen. */
function AtlasAnalyzingScreen({ fileCount }: { fileCount: number }) {
  const [stepIndex, setStepIndex] = React.useState(0)
  const [progress, setProgress]   = React.useState(0)

  React.useEffect(() => {
    const total = 3000
    const stepMs = total / ATLAS_STEPS.length
    const timers = ATLAS_STEPS.map((_, i) => setTimeout(() => setStepIndex(i), i * stepMs))
    const tick = setInterval(() => setProgress((p) => Math.min(p + 100 / (total / 100), 100)), 100)
    return () => { timers.forEach(clearTimeout); clearInterval(tick) }
  }, [])

  return (
    <div className="max-w-2xl mx-auto pt-16 pb-16 animate-in fade-in duration-500">
      <Card className="shadow-sm">
        <CardContent className="p-10 flex flex-col items-center text-center">
          <div className="relative w-16 h-16 mb-5">
            <div className="absolute inset-0 rounded-full border-4 border-primary/15" />
            <div className="absolute inset-0 rounded-full border-4 border-primary border-t-transparent animate-spin" />
            <MapIcon className="absolute inset-0 m-auto w-6 h-6 text-primary" />
          </div>
          <p className="text-lg font-semibold text-foreground mb-1">
            {ATLAS_STEPS[stepIndex]}
          </p>
          <p className="text-sm text-muted-foreground mb-6">
            Atlas is evaluating {fileCount} supplier {fileCount === 1 ? "quotation" : "quotations"}.
            This usually takes a few seconds.
          </p>
          <div className="h-2 w-full max-w-sm bg-muted rounded-full overflow-hidden">
            <div
              className="h-full bg-primary rounded-full transition-all duration-150 ease-linear"
              style={{ width: `${progress}%` }}
            />
          </div>
          <div className="flex items-center gap-2 mt-5 flex-wrap justify-center">
            {ATLAS_STEPS.map((step, idx) => (
              <span
                key={step}
                className={cn(
                  "text-xs px-2.5 py-1 rounded-full font-medium transition-colors",
                  idx < stepIndex
                    ? "bg-primary/10 text-primary"
                    : idx === stepIndex
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-muted-foreground/60"
                )}
              >
                {step.replace("...", "")}
              </span>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

/**
 * ComparisonTable — sticky first column, best-value cells highlighted.
 * Each supplier occupies one column; commercial terms are rows.
 */
function ComparisonTable({
  terms,
  suppliers,
}: {
  terms: CommercialTerm[]
  suppliers: EvaluatedSupplier[]
}) {
  return (
    <Card className="shadow-sm overflow-hidden">
      <CardHeader className="pb-3">
        <CardTitle className="text-base font-semibold">Commercial Terms Comparison</CardTitle>
        <CardDescription>Best value per term highlighted in green</CardDescription>
      </CardHeader>
      <CardContent className="p-0">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40">
                <TableHead className="sticky left-0 bg-muted/40 w-44 font-semibold text-foreground">
                  Term
                </TableHead>
                {suppliers.map((s) => (
                  <TableHead key={s.id} className="font-semibold text-foreground min-w-[160px]">
                    <div className="flex flex-col gap-0.5">
                      <span>{s.name}</span>
                      <span className="text-[11px] font-normal text-muted-foreground">{s.country}</span>
                    </div>
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {terms.map((term) => (
                <TableRow key={term.key} className="hover:bg-muted/20">
                  <TableCell className="sticky left-0 bg-background text-sm font-medium text-muted-foreground border-r">
                    {term.label}
                  </TableCell>
                  {suppliers.map((s) => {
                    const isBest = term.bestSupplierId === s.id
                    return (
                      <TableCell
                        key={s.id}
                        className={cn(
                          "text-sm tabular-nums",
                          isBest && "bg-emerald-500/8 font-semibold text-emerald-700 dark:text-emerald-400"
                        )}
                      >
                        <span className="flex items-center gap-1.5">
                          {term.values[s.id] ?? "—"}
                          {isBest && (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                          )}
                        </span>
                      </TableCell>
                    )
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  )
}

/**
 * SupplierScorecard — compact card per supplier with mini score ring and
 * dimension bars. Mirrors Lex's RiskBreakdownCard but inverted (higher = better).
 */
function SupplierScorecard({
  supplier,
  isRecommended,
}: {
  supplier: EvaluatedSupplier
  isRecommended: boolean
}) {
  const profile = getSupplierScoreProfile(supplier.overallScore)

  // Compact ring — 112×112, r=44, strokeWidth=7 (matches the rate-limit ring)
  const radius = 44
  const circumference = 2 * Math.PI * radius
  const offset = circumference - (supplier.overallScore / 100) * circumference

  return (
    <Card
      className={cn(
        "shadow-sm flex-1 min-w-[260px] transition-all",
        isRecommended && "border-emerald-500/60 ring-1 ring-emerald-500/30"
      )}
    >
      <CardHeader className="pb-3 flex flex-row items-start justify-between">
        <div>
          <CardTitle className="text-sm font-semibold">{supplier.name}</CardTitle>
          <p className="text-xs text-muted-foreground mt-0.5">{supplier.country}</p>
        </div>
        {isRecommended && (
          <Badge className="bg-emerald-500 text-white text-[10px] shrink-0">
            Recommended
          </Badge>
        )}
      </CardHeader>
      <CardContent className="space-y-5">
        {/* Mini score ring */}
        <div className="flex items-center gap-5">
          <div className="relative w-[112px] h-[112px] shrink-0">
            <svg width="112" height="112" viewBox="0 0 112 112" className="-rotate-90">
              <circle cx="56" cy="56" r={radius} strokeWidth="7" fill="none" className="stroke-muted" />
              <circle
                cx="56" cy="56" r={radius} strokeWidth="7" fill="none"
                strokeDasharray={circumference}
                strokeDashoffset={offset}
                strokeLinecap="round"
                className={cn("transition-all duration-1000 ease-out", profile.ringClass)}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className={cn("text-2xl font-bold tracking-tight", profile.textClass)}>
                {supplier.overallScore}
              </span>
              <span className="text-[10px] text-muted-foreground font-medium">/ 100</span>
            </div>
          </div>
          <div className="space-y-1 min-w-0">
            <Badge className={cn("text-xs font-bold", profile.badgeClass)}>
              {profile.label}
            </Badge>
            <p className="text-xs text-muted-foreground leading-relaxed mt-1">
              Weighted across 5 evaluation dimensions
            </p>
          </div>
        </div>

        {/* Dimension bars */}
        <div className="space-y-3">
          {supplier.dimensions.map((dim) => {
            const dp = getSupplierScoreProfile(dim.score)
            return (
              <div key={dim.dimension} className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-foreground truncate">{dim.dimension}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[10px] text-muted-foreground bg-muted rounded px-1 py-0.5 leading-none font-bold">
                      {dim.weight}%
                    </span>
                    <span className={cn("text-xs font-bold tabular-nums w-6 text-right", dp.textClass)}>
                      {dim.score}
                    </span>
                  </div>
                </div>
                <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                  <div
                    className={cn("h-full rounded-full transition-all duration-700 ease-out", dp.barClass)}
                    style={{ width: `${dim.score}%` }}
                  />
                </div>
              </div>
            )
          })}
        </div>
      </CardContent>
    </Card>
  )
}

/** Award recommendation banner — styled as a high-priority insight card. */
function AwardRecommendationCard({
  recommendation,
  suppliers,
}: {
  recommendation: AwardRecommendation
  suppliers: EvaluatedSupplier[]
}) {
  const winner = suppliers.find((s) => s.id === recommendation.recommendedSupplierId)
  if (!winner) return null

  return (
    <Card className="shadow-sm border-emerald-500/40 bg-emerald-500/5 relative overflow-hidden">
      <div className="absolute top-0 left-0 w-1.5 h-full bg-emerald-500" />
      <CardHeader className="pl-6 flex flex-row items-start justify-between pb-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/10 flex items-center justify-center shrink-0">
            <Zap className="w-5 h-5 text-emerald-600 dark:text-emerald-400 fill-emerald-500/20" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                Award Recommendation
              </span>
            </div>
            <CardTitle className="text-lg font-semibold mt-0.5">{winner.name}</CardTitle>
          </div>
        </div>
        <Badge className="bg-emerald-500 text-white text-xs shrink-0">
          Score {winner.overallScore}/100
        </Badge>
      </CardHeader>
      <CardContent className="pl-6 space-y-4">
        <p className="text-sm text-muted-foreground leading-relaxed">
          {recommendation.rationale}
        </p>
        <div className="space-y-2">
          {(recommendation.keyFactors ?? []).map((factor, i) => (
            <div key={i} className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
              <span className="text-sm text-foreground">{factor}</span>
            </div>
          ))}
        </div>
        <div className="flex items-center gap-3 pt-1 flex-wrap">
          <div className="flex items-center gap-1.5 text-sm text-emerald-700 dark:text-emerald-400 font-semibold bg-emerald-500/10 rounded-lg px-3 py-1.5">
            <DollarSign className="w-4 h-4" />
            Saves {recommendation.savingsVsNextBest}
          </div>
          <p className="text-xs text-muted-foreground leading-relaxed">
            <ShieldAlert className="w-3.5 h-3.5 inline mr-1 text-amber-500" />
            {recommendation.riskNote}
          </p>
        </div>
      </CardContent>
    </Card>
  )
}

/** Negotiation suggestions accordion — one entry per supplier, 3 levers each. */
function NegotiationPanel({
  suggestions,
  suppliers,
}: {
  suggestions: NegotiationSuggestion[]
  suppliers: EvaluatedSupplier[]
}) {
  return (
    <Card className="shadow-sm">
      <CardHeader className="pb-3">
        <CardTitle className="text-base font-semibold">Negotiation Playbook</CardTitle>
        <CardDescription>
          AI-generated leverage points for each supplier · expand to view tactics
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-0">
        <Accordion type="multiple" defaultValue={[suggestions[0]?.supplierId ?? ""]}>
          {suggestions.map((sg) => {
            const supplier = suppliers.find((s) => s.id === sg.supplierId)
            if (!supplier) return null
            const highCount = sg.levers.filter((l) => l.priority === "High").length
            return (
              <AccordionItem key={sg.supplierId} value={sg.supplierId}>
                <AccordionTrigger className="hover:no-underline">
                  <div className="flex items-center gap-3 text-left">
                    <Building2 className="w-4 h-4 text-muted-foreground shrink-0" />
                    <span className="font-medium text-sm">{supplier.name}</span>
                    <span className="text-xs text-muted-foreground">{supplier.country}</span>
                    {highCount > 0 && (
                      <Badge className="bg-destructive text-destructive-foreground text-[10px] ml-1">
                        {highCount} high priority
                      </Badge>
                    )}
                  </div>
                </AccordionTrigger>
                <AccordionContent>
                  <div className="space-y-3 pt-1">
                    {sg.levers.map((lever, i) => (
                      <div
                        key={i}
                        className="rounded-xl border bg-muted/20 p-4 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-sm font-semibold text-foreground">
                            {lever.lever}
                          </span>
                          <Badge
                            className={cn(
                              "text-[10px] font-bold shrink-0",
                              getPriorityBadge(lever.priority)
                            )}
                          >
                            {lever.priority} Priority
                          </Badge>
                        </div>
                        <p className="text-sm text-muted-foreground leading-relaxed">
                          {lever.suggestion}
                        </p>
                      </div>
                    ))}
                  </div>
                </AccordionContent>
              </AccordionItem>
            )
          })}
        </Accordion>
      </CardContent>
    </Card>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Tab 1: Supplier Evaluation
// ─────────────────────────────────────────────────────────────────────────────

type EvalStage = "upload" | "analyzing" | "results" | "rate-limit"

// Props passed down from the shared session in StrategicSourcing
interface SupplierEvaluationTabProps {
  evalStage:     EvalStage
  files:         SupplierFile[]
  evaluation:    SupplierEvaluationResult | null
  analysisError: string | null
  rateLimitErr:  RateLimitError | null
  countdown:     number
  error:         string | null
  isDragging:    boolean
  inputRef:      React.RefObject<HTMLInputElement | null>
  onAddFiles:      (fileList: FileList | null) => void
  onRemoveFile:    (id: string) => void
  onClearAll:      () => void
  onStartAnalysis: () => Promise<void>
  onReset:         () => void
  onSetIsDragging: (v: boolean) => void
}

function SupplierEvaluationTab({
  evalStage, files, evaluation, analysisError, rateLimitErr,
  countdown, error, isDragging, inputRef,
  onAddFiles, onRemoveFile, onClearAll, onStartAnalysis, onReset, onSetIsDragging,
}: SupplierEvaluationTabProps) {
  // ── Stage transitions ──────────────────────────────────────────────────────

  const readyCount = (files ?? []).filter((f) => f.status === "ready" && f.quotationText).length
  const extracting = (files ?? []).some((f) => f.status === "extracting")
  const canAnalyze = readyCount >= 1 && !extracting

  // ── Render ─────────────────────────────────────────────────────────────────

  // ── Rate limit screen ─────────────────────────────────────────────────────

  if (evalStage === "rate-limit") {
    const canRetry = countdown <= 0
    const totalSeconds = rateLimitErr?.retryAfterSeconds ?? 60
    const dashLen = 2 * Math.PI * 40
    const dashOffset = canRetry ? 0 : dashLen * (countdown / totalSeconds)

    return (
      <div className="max-w-2xl mx-auto pt-16 pb-16 animate-in fade-in duration-500">
        <Card className="shadow-sm border-amber-500/40">
          <CardContent className="p-10 flex flex-col items-center text-center">
            {/* Countdown ring — mirrors Lex's RateLimitScreen ring dimensions */}
            <div className="relative w-24 h-24 mb-5">
              <svg width="96" height="96" viewBox="0 0 96 96" className="-rotate-90">
                <circle cx="48" cy="48" r="40" strokeWidth="6" fill="none" className="stroke-muted" />
                <circle
                  cx="48" cy="48" r="40" strokeWidth="6" fill="none"
                  strokeDasharray={dashLen}
                  strokeDashoffset={dashOffset}
                  strokeLinecap="round"
                  className="stroke-amber-500 transition-all duration-1000 ease-linear"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                {canRetry ? (
                  <CheckCircle2 className="w-8 h-8 text-amber-500" />
                ) : (
                  <>
                    <span className="text-2xl font-bold text-amber-500 leading-none tabular-nums">
                      {countdown}
                    </span>
                    <span className="text-[10px] text-muted-foreground font-medium">sec</span>
                  </>
                )}
              </div>
            </div>

            <p className="text-lg font-semibold text-foreground mb-1">
              AI Rate Limit Reached
            </p>
            <p className="text-sm text-muted-foreground mb-6 max-w-sm">
              {canRetry
                ? "Ready to retry. Your supplier files are preserved — click below to run the evaluation."
                : `Atlas is waiting for the API quota to reset. Retry available in ${countdown} second${countdown !== 1 ? "s" : ""}.`}
            </p>

            <div className="flex gap-3 flex-wrap justify-center">
              <button
                onClick={() => { void onStartAnalysis() }}
                disabled={!canRetry}
                className={cn(
                  "px-6 py-3 rounded-xl text-sm font-semibold transition-all flex items-center gap-2",
                  canRetry
                    ? "bg-amber-500 text-white hover:bg-amber-600 shadow-md hover:shadow-lg"
                    : "bg-muted text-muted-foreground cursor-not-allowed"
                )}
              >
                <RefreshCcw className={cn("w-4 h-4", !canRetry && "animate-spin")} />
                {canRetry ? "Retry Evaluation" : `Waiting… ${countdown}s`}
              </button>
              <button
                onClick={onReset}
                className="px-6 py-3 rounded-xl text-sm font-semibold text-muted-foreground hover:text-foreground border border-border hover:border-primary/40 transition-all"
              >
                Start Over
              </button>
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }

  if (evalStage === "analyzing") {
    return <AtlasAnalyzingScreen fileCount={files.length} />
  }

  if (evalStage === "results" && evaluation) {
    return (
      <div className="space-y-6 animate-in fade-in slide-in-from-bottom-3 duration-700">
        {/* Toolbar */}
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <button
            onClick={onReset}
            className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors font-medium"
          >
            <RefreshCcw className="w-4 h-4" />
            New evaluation
          </button>
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <span>{evaluation.suppliers.length} suppliers evaluated</span>
            <span className="w-1 h-1 rounded-full bg-muted-foreground/40" />
            <span>{evaluation.comparisonTerms.length} commercial terms extracted</span>
          </div>
        </div>

        {/* Comparison table */}
        <ComparisonTable
          terms={evaluation.comparisonTerms}
          suppliers={evaluation.suppliers}
        />

        {/* Supplier scorecards */}
        <div>
          <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-3">
            Supplier Scorecards
          </h2>
          <div className="flex gap-4 overflow-x-auto pb-2">
            {evaluation.suppliers.map((s) => (
              <SupplierScorecard
                key={s.id}
                supplier={s}
                isRecommended={s.id === evaluation.awardRecommendation.recommendedSupplierId}
              />
            ))}
          </div>
        </div>

        {/* Award recommendation */}
        <AwardRecommendationCard
          recommendation={evaluation.awardRecommendation}
          suppliers={evaluation.suppliers}
        />

        {/* Negotiation playbook */}
        <NegotiationPanel
          suggestions={evaluation.negotiationSuggestions}
          suppliers={evaluation.suppliers}
        />
      </div>
    )
  }

  // Upload stage
  return (
    <div className="space-y-5 animate-in fade-in duration-500">
      {/* Drop zone — always visible so users can add more files */}
      <Card className="shadow-sm">
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="text-base font-semibold">Upload Supplier Quotations</CardTitle>
            {files.length > 0 && (
              <button
                onClick={onClearAll}
                className="text-xs text-muted-foreground hover:text-foreground transition-colors font-medium"
              >
                Clear all
              </button>
            )}
          </div>
          <CardDescription>
            Upload PDF or DOCX quotation documents — one file per supplier.
            Atlas extracts and compares commercial terms automatically.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Drop zone */}
          <div
            onDragOver={(e) => { e.preventDefault(); onSetIsDragging(true) }}
            onDragLeave={() => onSetIsDragging(false)}
            onDrop={(e) => { e.preventDefault(); onSetIsDragging(false); onAddFiles(e.dataTransfer.files) }}
            onClick={() => inputRef.current?.click()}
            className={cn(
              "relative rounded-xl border-2 border-dashed transition-all flex flex-col items-center justify-center text-center px-6 py-10 cursor-pointer",
              isDragging
                ? "border-primary bg-primary/5"
                : "border-border hover:border-primary/40 hover:bg-muted/30"
            )}
          >
            <input
              ref={inputRef}
              type="file"
              multiple
              accept=".pdf,.docx"
              className="hidden"
              onChange={(e) => onAddFiles(e.target.files)}
            />
            <div className={cn(
              "w-12 h-12 rounded-2xl bg-primary/10 flex items-center justify-center mb-3 transition-transform",
              isDragging && "scale-110"
            )}>
              <UploadCloud className="w-6 h-6 text-primary" />
            </div>
            <p className="text-sm font-medium text-foreground mb-1">
              {files.length === 0
                ? "Drag and drop supplier quotations here"
                : "Drop more quotations to add suppliers"}
            </p>
            <p className="text-xs text-muted-foreground mb-4">
              Supports PDF and DOCX · Multiple files accepted · 25 MB per file
            </p>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); inputRef.current?.click() }}
              className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-semibold hover:bg-primary/90 transition-colors shadow-sm"
            >
              Browse Files
            </button>
          </div>

          {/* File validation error */}
          {error && (
            <div className="flex items-center gap-2 text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-lg px-4 py-3">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {error}
            </div>
          )}

          {/* Analysis error (non-rate-limit failures) */}
          {analysisError && (
            <div className="flex items-start gap-3 text-sm bg-destructive/10 border border-destructive/20 rounded-xl px-4 py-4">
              <AlertTriangle className="w-4 h-4 shrink-0 text-destructive mt-0.5" />
              <div className="space-y-1 min-w-0">
                <p className="font-semibold text-destructive">Assessment Failed</p>
                <p className="text-muted-foreground leading-relaxed break-words">{analysisError}</p>
              </div>
            </div>
          )}

          {/* Per-file status chips */}
          {files.length > 0 && (
            <div className="space-y-2">
              {files.map((f) => (
                <SupplierFileChip key={f.id} file={f} onRemove={onRemoveFile} />
              ))}
            </div>
          )}

          {/* Extract & Compare button */}
          {files.length > 0 && (
            <button
              onClick={() => { void onStartAnalysis() }}
              disabled={!canAnalyze}
              className={cn(
                "w-full py-4 rounded-xl text-base font-semibold transition-all flex items-center justify-center gap-2",
                canAnalyze
                  ? "bg-primary text-primary-foreground hover:bg-primary/90 shadow-md hover:shadow-lg"
                  : "bg-muted text-muted-foreground cursor-not-allowed"
              )}
            >
              {extracting ? (
                <><Loader2 className="w-5 h-5 animate-spin" /> Extracting documents…</>
              ) : canAnalyze ? (
                <><Sparkles className="w-5 h-5" /> Extract & Compare {readyCount} Supplier{readyCount !== 1 ? "s" : ""}</>
              ) : (
                <><FileText className="w-5 h-5" /> Add at least 1 quotation to continue</>
              )}
            </button>
          )}
        </CardContent>
      </Card>

      {/* Guidance card when no files yet */}
      {files.length === 0 && (
        <Card className="shadow-none border-dashed bg-muted/20">
          <CardContent className="p-6">
            <h3 className="text-sm font-semibold text-foreground mb-3">What Atlas extracts</h3>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {["Contract Value", "Unit Pricing", "Payment Terms", "Delivery Lead Time",
                "Warranty Period", "SLA Uptime", "Penalty Clauses", "Auto-renewal"].map((term) => (
                <div key={term} className="flex items-center gap-2 text-xs text-muted-foreground">
                  <CheckCircle2 className="w-3.5 h-3.5 text-primary shrink-0" />
                  {term}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Tab 2: Market Intelligence
// ─────────────────────────────────────────────────────────────────────────────

function MarketIntelligenceTab({
  evaluation,
  selectedCategory,
  onSelectCategory,
}: {
  evaluation:       SupplierEvaluationResult | null
  selectedCategory: MarketCategory
  onSelectCategory: (cat: MarketCategory) => void
}) {
  const [liveBriefing,  setLiveBriefing]  = React.useState<MarketBriefing | null>(null)
  const [isGenerating,  setIsGenerating]  = React.useState(false)
  const [genError,      setGenError]      = React.useState<string | null>(null)

  // Clear live briefing when category changes — each category gets its own AI call
  React.useEffect(() => {
    setLiveBriefing(null)
    setGenError(null)
  }, [selectedCategory])

  const briefing = liveBriefing ?? MOCK_BRIEFINGS[selectedCategory]
  const isLive   = liveBriefing !== null

  async function handleGenerateBriefing() {
    setIsGenerating(true)
    setGenError(null)
    try {
      // Build session context from the active evaluation if one exists
      let sessionContext: MarketBriefingSessionContext | undefined
      if (evaluation) {
        const winner = evaluation.suppliers.find(
          (s) => s.id === evaluation.awardRecommendation.recommendedSupplierId
        )
        const winnerLevers = evaluation.negotiationSuggestions
          .find((ns) => ns.supplierId === evaluation.awardRecommendation.recommendedSupplierId)
          ?.levers ?? []
        if (winner) {
          sessionContext = {
            recommendedSupplierName: winner.name,
            overallScore:            winner.overallScore,
            savingsVsNextBest:       evaluation.awardRecommendation.savingsVsNextBest,
            keyFactors:              evaluation.awardRecommendation.keyFactors ?? [],
            negotiationLevers:       winnerLevers,
          }
        }
      }
      const result = await AtlasService.generateMarketBriefing(selectedCategory, sessionContext)
      setLiveBriefing(result)
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Briefing generation failed. Please try again."
      setGenError(msg)
    } finally {
      setIsGenerating(false)
    }
  }

  const TrendIcon = briefing.trend === "up" ? TrendingUp
                  : briefing.trend === "down" ? TrendingDown
                  : Minus

  const trendColor = briefing.trend === "up"   ? "text-destructive"
                   : briefing.trend === "down"  ? "text-emerald-600 dark:text-emerald-400"
                   : "text-muted-foreground"

  const signalColors: Record<string, string> = {
    "Lock In": "bg-primary text-primary-foreground",
    "Monitor": "bg-amber-500 text-white",
    "Rebid":   "bg-emerald-500 text-white",
    "Advance": "bg-destructive text-destructive-foreground",
    "Hold":    "bg-muted text-muted-foreground",
    "Hedge":   "bg-orange-500 text-white",
  }

  const sessionWinner = evaluation
    ? evaluation.suppliers.find((s) => s.id === evaluation.awardRecommendation.recommendedSupplierId)
    : null

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      {/* Active sourcing session context — shown once an evaluation exists */}
      {evaluation && sessionWinner && (
        <Card className="border-primary/30 bg-primary/5 shadow-sm">
          <CardHeader className="pb-3">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-primary" />
              <CardTitle className="text-sm font-semibold uppercase tracking-wider text-primary">
                Active Sourcing Session
              </CardTitle>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1">
                  Recommended Supplier
                </p>
                <p className="text-sm font-semibold">{sessionWinner.name}</p>
                <p className="text-xs text-muted-foreground">{sessionWinner.country}</p>
              </div>
              <div>
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1">
                  Overall Score
                </p>
                <p className="text-sm font-bold text-emerald-600 dark:text-emerald-400">
                  {sessionWinner.overallScore}/100
                </p>
                <p className="text-xs text-muted-foreground">{sessionWinner.performanceLabel}</p>
              </div>
              <div>
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1">
                  Savings vs Next-Best
                </p>
                <p className="text-sm font-semibold">
                  {evaluation.awardRecommendation.savingsVsNextBest ?? "N/A"}
                </p>
              </div>
            </div>
            {(evaluation.awardRecommendation.keyFactors ?? []).length > 0 && (
              <div className="border-t pt-3 space-y-1.5">
                {(evaluation.awardRecommendation.keyFactors ?? []).map((factor, i) => (
                  <div key={i} className="flex items-start gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
                    <p className="text-xs text-muted-foreground leading-relaxed">{factor}</p>
                  </div>
                ))}
              </div>
            )}
            <p className="text-xs text-muted-foreground italic border-t pt-2">
              Select a market category below to check conditions relevant to your sourcing.
            </p>
          </CardContent>
        </Card>
      )}

      {/* Category picker */}
      <div className="flex gap-2 flex-wrap">
        {MARKET_CATEGORIES.map((cat) => (
          <button
            key={cat}
            onClick={() => onSelectCategory(cat)}
            className={cn(
              "px-4 py-2 rounded-full text-sm font-medium transition-all border",
              cat === selectedCategory
                ? "bg-primary text-primary-foreground border-primary shadow-sm"
                : "bg-background text-muted-foreground border-border hover:border-primary/40 hover:text-foreground"
            )}
          >
            {cat}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Main briefing card */}
        <div className="lg:col-span-2 space-y-4">
          <Card className="shadow-sm">
            <CardHeader className="pb-3">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-primary">
                      Market Briefing
                    </div>
                    {isLive && (
                      <Badge className="text-[10px] font-bold bg-emerald-500 text-white px-1.5 py-0">
                        Live
                      </Badge>
                    )}
                  </div>
                  <CardTitle className="text-lg font-semibold">{briefing.category}</CardTitle>
                </div>
                <div className={cn("flex items-center gap-1.5 text-xl font-bold tabular-nums shrink-0", trendColor)}>
                  <TrendIcon className="w-6 h-6" />
                  {briefing.trendPercent}
                </div>
              </div>
              <div className={cn("text-sm font-medium", trendColor)}>{briefing.trendLabel}</div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2.5">
                  Key Market Drivers
                </p>
                <div className="space-y-2.5">
                  {briefing.keyDrivers.map((driver, i) => (
                    <div key={i} className="flex items-start gap-2.5">
                      <div className="w-5 h-5 rounded-full bg-primary/10 flex items-center justify-center shrink-0 mt-0.5">
                        <span className="text-[10px] font-bold text-primary">{i + 1}</span>
                      </div>
                      <p className="text-sm text-muted-foreground leading-relaxed">{driver}</p>
                    </div>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Procurement recommendation */}
          <Card className="shadow-sm border-amber-500/30 bg-amber-500/5">
            <div className="absolute top-0 left-0 w-1 h-full bg-amber-500 rounded-l-lg" />
            <CardContent className="p-5 pl-6 flex items-start gap-3">
              <Zap className="w-5 h-5 text-amber-500 fill-amber-500/20 shrink-0 mt-0.5" />
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400 mb-1">
                  Procurement Recommendation
                </p>
                <p className="text-sm text-foreground leading-relaxed">
                  {briefing.procurementRecommendation}
                </p>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* 30/60/90-day outlook */}
        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">
            Forward Outlook
          </h3>
          {briefing.outlooks.map((outlook) => (
            <Card key={outlook.label} className="shadow-sm">
              <CardContent className="p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                    {outlook.label}
                  </span>
                  <Badge
                    className={cn(
                      "text-[10px] font-bold",
                      signalColors[outlook.signal] ?? "bg-muted text-muted-foreground"
                    )}
                  >
                    {outlook.signal}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">{outlook.detail}</p>
              </CardContent>
            </Card>
          ))}

          {/* Generate AI briefing */}
          <button
            onClick={handleGenerateBriefing}
            disabled={isGenerating}
            className={cn(
              "w-full rounded-xl border-2 border-dashed transition-all p-4 flex items-center gap-3 group",
              isGenerating
                ? "border-primary/40 bg-primary/5 cursor-wait text-primary"
                : isLive
                  ? "border-emerald-500/40 hover:border-emerald-500/70 hover:bg-emerald-500/5 text-muted-foreground hover:text-foreground"
                  : "border-border hover:border-primary/40 hover:bg-muted/30 text-muted-foreground hover:text-foreground"
            )}
          >
            <div className={cn(
              "w-8 h-8 rounded-lg flex items-center justify-center transition-colors shrink-0",
              isGenerating
                ? "bg-primary/10"
                : isLive
                  ? "bg-emerald-500/10 group-hover:bg-emerald-500/20"
                  : "bg-muted group-hover:bg-primary/10"
            )}>
              {isGenerating
                ? <Loader2 className="w-4 h-4 animate-spin text-primary" />
                : <Sparkles className={cn("w-4 h-4 transition-colors", isLive ? "text-emerald-600 dark:text-emerald-400" : "group-hover:text-primary")} />
              }
            </div>
            <div className="text-left">
              <p className="text-xs font-semibold text-foreground">
                {isGenerating ? "Generating briefing…" : isLive ? "Regenerate AI Briefing" : "Generate AI Briefing"}
              </p>
              <p className="text-[11px] text-muted-foreground">
                {isGenerating
                  ? "Atlas is analysing current market conditions"
                  : isLive
                    ? "Replace with a fresh AI analysis"
                    : evaluation
                      ? "Tailored to your active sourcing session"
                      : "Ask Atlas to deep-dive this category"
                }
              </p>
            </div>
            {!isGenerating && <ChevronRight className="w-4 h-4 ml-auto shrink-0" />}
          </button>

          {/* Inline error */}
          {genError && (
            <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-destructive shrink-0 mt-0.5" />
              <p className="text-xs text-destructive leading-relaxed">{genError}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Tab 3: Savings Opportunities
// ─────────────────────────────────────────────────────────────────────────────

/** Parses a savings string like "$300,000", "$1.2M", "$180K" into $M value. */
function parseSavingsDollarsM(raw: string): number {
  const m = raw.match(/\$?\s*([0-9][0-9,]*(?:\.[0-9]+)?)\s*([KkMm])?/)
  if (!m) return 0.1
  const n = parseFloat(m[1].replace(/,/g, ""))
  const s = (m[2] ?? "").toLowerCase()
  if (s === "m") return n
  if (s === "k") return n / 1000
  return n / 1_000_000
}

/**
 * Derives SavingsOpportunity[] from a live SupplierEvaluationResult.
 * Produces one "award" card from the recommendation saving plus one card per
 * High-priority negotiation lever, so the Savings tab reflects the actual
 * quotations that were evaluated rather than static platform-wide examples.
 */
function deriveSavingsFromEvaluation(ev: SupplierEvaluationResult): SavingsOpportunity[] {
  const { suppliers, awardRecommendation, negotiationSuggestions } = ev
  const winner = suppliers.find((s) => s.id === awardRecommendation.recommendedSupplierId)
  const baseM  = parseSavingsDollarsM(awardRecommendation.savingsVsNextBest ?? "")
  const ops: SavingsOpportunity[] = []

  // 1. Award saving card
  if (winner) {
    ops.push({
      id:               "eval-award",
      category:         `Award — ${winner.name}`,
      estimatedSavingM: Math.max(baseM, 0.05),
      confidencePct:    Math.min(95, winner.overallScore),
      actionType:       "Rebid",
      description:
        `${awardRecommendation.rationale} ` +
        `Savings vs next-best: ${awardRecommendation.savingsVsNextBest ?? "N/A"}.`,
      supplierCount: suppliers.length,
    })
  }

  // 2. One card per High-priority negotiation lever
  for (const sg of negotiationSuggestions) {
    const supplier = suppliers.find((s) => s.id === sg.supplierId)
    if (!supplier) continue
    const delta = winner ? Math.max(0, winner.overallScore - supplier.overallScore) : 10
    for (const lever of sg.levers.filter((l) => l.priority === "High")) {
      const est = parseFloat(Math.max(0.05, baseM * (delta / 100) * 0.5).toFixed(2))
      ops.push({
        id:               `eval-${supplier.id}-${lever.lever.replace(/\s+/g, "-").toLowerCase().slice(0, 24)}`,
        category:         lever.lever,
        estimatedSavingM: est,
        confidencePct:    82,
        actionType:       "Renegotiate",
        description:      `${supplier.name}: ${lever.suggestion}`,
        supplierCount:    1,
      })
    }
  }

  return ops
}

function SavingsOpportunitiesTab({ evaluation }: { evaluation: SupplierEvaluationResult | null }) {
  // ── Live evaluation path ──────────────────────────────────────────────────
  if (evaluation) {
    const opportunities  = deriveSavingsFromEvaluation(evaluation)
    const totalSavings   = opportunities.reduce((sum, o) => sum + o.estimatedSavingM, 0)
    const highPriActions = evaluation.negotiationSuggestions
      .flatMap((s) => s.levers)
      .filter((l) => l.priority === "High").length

    return (
      <div className="space-y-6 animate-in fade-in duration-500">
        {/* Session KPI strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Card className="bg-primary/5 border-primary/20 shadow-sm relative overflow-hidden">
            <div className="absolute top-0 right-0 w-20 h-20 bg-primary/10 rounded-full blur-2xl -mr-8 -mt-8" />
            <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
              <CardTitle className="text-sm font-medium text-primary">Identified Savings</CardTitle>
              <Zap className="w-4 h-4 text-primary" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-primary tracking-tight">
                ${totalSavings.toFixed(1)}M
              </div>
              <p className="text-xs text-primary/70 mt-1 font-medium">
                Across {opportunities.length} actions · from live evaluation
              </p>
            </CardContent>
          </Card>

          <Card className="shadow-sm">
            <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
              <CardTitle className="text-sm font-medium text-muted-foreground">Suppliers Evaluated</CardTitle>
              <Building2 className="w-4 h-4 text-primary" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold tracking-tight">{evaluation.suppliers.length}</div>
              <p className="text-xs text-muted-foreground mt-1 font-medium truncate">
                {evaluation.suppliers.map((s) => s.name).join(" · ")}
              </p>
            </CardContent>
          </Card>

          <Card className="shadow-sm">
            <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
              <CardTitle className="text-sm font-medium text-muted-foreground">High-Priority Actions</CardTitle>
              <AlertTriangle className="w-4 h-4 text-amber-500" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold tracking-tight">{highPriActions}</div>
              <p className="text-xs text-muted-foreground mt-1 font-medium">
                Must-action negotiation levers
              </p>
            </CardContent>
          </Card>
        </div>

        {/* Derived opportunity cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {opportunities.map((opp) => {
            const confidenceColor =
              opp.confidencePct >= 80 ? "text-emerald-600 dark:text-emerald-400"
              : opp.confidencePct >= 65 ? "text-amber-600 dark:text-amber-400"
              : "text-orange-600 dark:text-orange-400"
            const confidenceBar =
              opp.confidencePct >= 80 ? "bg-emerald-500"
              : opp.confidencePct >= 65 ? "bg-amber-500"
              : "bg-orange-500"

            return (
              <Card
                key={opp.id}
                className="shadow-sm hover:border-primary/30 hover:shadow-md transition-all cursor-default"
              >
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle className="text-sm font-semibold leading-snug">{opp.category}</CardTitle>
                    <Badge
                      variant="outline"
                      className={cn("text-[10px] font-bold shrink-0", getActionTypeBadge(opp.actionType))}
                    >
                      {opp.actionType}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex items-end gap-1">
                    <span className="text-3xl font-bold tracking-tight text-foreground">
                      ${opp.estimatedSavingM.toFixed(1)}M
                    </span>
                    <span className="text-sm text-muted-foreground mb-1 font-medium">indicative saving</span>
                  </div>

                  <p className="text-xs text-muted-foreground leading-relaxed">{opp.description}</p>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground font-medium">Confidence</span>
                      <span className={cn("font-bold tabular-nums", confidenceColor)}>
                        {opp.confidencePct}%
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                      <div
                        className={cn("h-full rounded-full transition-all duration-700", confidenceBar)}
                        style={{ width: `${opp.confidencePct}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-1 text-xs text-muted-foreground">
                    <Building2 className="w-3 h-3" />
                    {opp.supplierCount} supplier{opp.supplierCount !== 1 ? "s" : ""} affected
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      </div>
    )
  }

  // ── No evaluation yet — show platform pipeline with CTA ───────────────────
  const totalSavings   = MOCK_SAVINGS.reduce((sum, o) => sum + o.estimatedSavingM, 0)
  const highConfidence = MOCK_SAVINGS.filter((o) => o.confidencePct >= 80).length
  const requireAction  = MOCK_SAVINGS.filter((o) => o.confidencePct < 70).length

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      {/* CTA banner */}
      <Card className="border-dashed border-primary/30 bg-muted/20 shadow-none">
        <CardContent className="p-5 flex items-center gap-4">
          <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5 text-primary" />
          </div>
          <div>
            <p className="text-sm font-semibold text-foreground">
              Unlock session-specific savings analysis
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              Complete a supplier evaluation to replace this pipeline with insights derived from your actual quotations.
            </p>
          </div>
        </CardContent>
      </Card>

      {/* KPI strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="bg-primary/5 border-primary/20 shadow-sm relative overflow-hidden">
          <div className="absolute top-0 right-0 w-20 h-20 bg-primary/10 rounded-full blur-2xl -mr-8 -mt-8" />
          <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
            <CardTitle className="text-sm font-medium text-primary">Total Identified</CardTitle>
            <Zap className="w-4 h-4 text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-primary tracking-tight">
              ${totalSavings.toFixed(1)}M
            </div>
            <p className="text-xs text-primary/70 mt-1 font-medium">
              Across {MOCK_SAVINGS.length} categories
            </p>
          </CardContent>
        </Card>

        <Card className="shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
            <CardTitle className="text-sm font-medium text-muted-foreground">High Confidence</CardTitle>
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tracking-tight">{highConfidence}</div>
            <p className="text-xs text-muted-foreground mt-1 font-medium">
              Opportunities ≥80% confidence
            </p>
          </CardContent>
        </Card>

        <Card className="shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
            <CardTitle className="text-sm font-medium text-muted-foreground">Require Validation</CardTitle>
            <AlertTriangle className="w-4 h-4 text-amber-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tracking-tight">{requireAction}</div>
            <p className="text-xs text-muted-foreground mt-1 font-medium">
              Low-confidence, need market data
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Opportunity cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {MOCK_SAVINGS.map((opp) => {
          const confidenceColor =
            opp.confidencePct >= 80 ? "text-emerald-600 dark:text-emerald-400"
            : opp.confidencePct >= 65 ? "text-amber-600 dark:text-amber-400"
            : "text-orange-600 dark:text-orange-400"
          const confidenceBar =
            opp.confidencePct >= 80 ? "bg-emerald-500"
            : opp.confidencePct >= 65 ? "bg-amber-500"
            : "bg-orange-500"

          return (
            <Card
              key={opp.id}
              className="shadow-sm hover:border-primary/30 hover:shadow-md transition-all cursor-default"
            >
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-2">
                  <CardTitle className="text-sm font-semibold leading-snug">{opp.category}</CardTitle>
                  <Badge
                    variant="outline"
                    className={cn("text-[10px] font-bold shrink-0", getActionTypeBadge(opp.actionType))}
                  >
                    {opp.actionType}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-end gap-1">
                  <span className="text-3xl font-bold tracking-tight text-foreground">
                    ${opp.estimatedSavingM.toFixed(1)}M
                  </span>
                  <span className="text-sm text-muted-foreground mb-1 font-medium">estimated saving</span>
                </div>

                <p className="text-xs text-muted-foreground leading-relaxed">{opp.description}</p>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground font-medium">Confidence</span>
                    <span className={cn("font-bold tabular-nums", confidenceColor)}>
                      {opp.confidencePct}%
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                    <div
                      className={cn("h-full rounded-full transition-all duration-700", confidenceBar)}
                      style={{ width: `${opp.confidencePct}%` }}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="flex items-center gap-1">
                    <Building2 className="w-3 h-3" />
                    {opp.supplierCount} supplier{opp.supplierCount !== 1 ? "s" : ""} affected
                  </span>
                  <button className="text-primary font-semibold hover:underline flex items-center gap-0.5">
                    View detail <ArrowUpRight className="w-3 h-3" />
                  </button>
                </div>
              </CardContent>
            </Card>
          )
        })}
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Page root
// ─────────────────────────────────────────────────────────────────────────────

export default function StrategicSourcing() {
  // ── Shared session state — persists across all three tab switches ──────────
  const [evalStage,     setEvalStage]     = React.useState<EvalStage>("upload")
  const [files,         setFiles]         = React.useState<SupplierFile[]>([])
  const [evaluation,    setEvaluation]    = React.useState<SupplierEvaluationResult | null>(null)
  const [analysisError, setAnalysisError] = React.useState<string | null>(null)
  const [rateLimitErr,  setRateLimitErr]  = React.useState<RateLimitError | null>(null)
  const [countdown,     setCountdown]     = React.useState(0)
  const [error,         setError]         = React.useState<string | null>(null)
  const [isDragging,    setIsDragging]    = React.useState(false)
  const inputRef = React.useRef<HTMLInputElement>(null)

  // Market Intelligence category — preserved when switching away and back
  const [selectedCategory, setSelectedCategory] = React.useState<MarketCategory>("IT Services")

  // Countdown ticker for rate-limit screen
  React.useEffect(() => {
    if (countdown <= 0) return
    const t = setTimeout(() => setCountdown((c) => c - 1), 1000)
    return () => clearTimeout(t)
  }, [countdown])

  // ── File handling ──────────────────────────────────────────────────────────

  const addFiles = React.useCallback((fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return
    setError(null)

    const validFiles = Array.from(fileList).filter((f) => {
      const lower = f.name.toLowerCase()
      return lower.endsWith(".pdf") || lower.endsWith(".docx")
    })

    if (validFiles.length === 0) {
      setError("Unsupported file type. Please upload PDF or DOCX quotation files.")
      return
    }

    const newEntries: SupplierFile[] = validFiles.map((f) => ({
      id:           crypto.randomUUID(),
      name:         f.name,
      size:         f.size,
      type:         f.type,
      status:       "extracting" as const,
      supplierName: supplierNameFromFilename(f.name),
    }))

    setFiles((prev) => [...prev, ...newEntries])

    validFiles.forEach((file, i) => {
      const entry = newEntries[i]
      extractTextFromFile(file)
        .then((result) => {
          setFiles((prev) =>
            prev.map((f) =>
              f.id === entry.id
                ? { ...f, status: "ready" as const, quotationText: result.text }
                : f
            )
          )
        })
        .catch((err: unknown) => {
          setFiles((prev) =>
            prev.map((f) =>
              f.id === entry.id
                ? {
                    ...f,
                    status: "error" as const,
                    errorMessage:
                      err instanceof Error ? err.message : "Could not read document content.",
                  }
                : f
            )
          )
        })
    })
  }, [])

  const removeFile = React.useCallback((id: string) => {
    setFiles((prev) => prev.filter((f) => f.id !== id))
  }, [])

  const clearAll = React.useCallback(() => {
    setFiles([])
    setError(null)
    setAnalysisError(null)
    setRateLimitErr(null)
    setCountdown(0)
    if (inputRef.current) inputRef.current.value = ""
  }, [])

  // ── Analysis ───────────────────────────────────────────────────────────────

  const startAnalysis = React.useCallback(async () => {
    const readyFiles = files.filter((f) => f.status === "ready" && f.quotationText)
    if (readyFiles.length === 0) return

    setAnalysisError(null)
    setRateLimitErr(null)
    setCountdown(0)
    setEvalStage("analyzing")

    try {
      const result = await AtlasService.assessSuppliers(
        readyFiles.map((f) => ({
          name:          f.supplierName,
          quotationText: f.quotationText!,
        }))
      )
      setEvaluation(result)
      setEvalStage("results")
    } catch (err) {
      if (err instanceof RateLimitError) {
        setRateLimitErr(err)
        setCountdown(err.retryAfterSeconds ?? 60)
        setEvalStage("rate-limit")
      } else {
        setAnalysisError(
          err instanceof Error ? err.message : "Supplier assessment failed. Please try again."
        )
        setEvalStage("upload")
      }
    }
  }, [files])

  // reset() intentionally clears the entire session so the user can start fresh
  const reset = React.useCallback(() => {
    setFiles([])
    setError(null)
    setAnalysisError(null)
    setRateLimitErr(null)
    setCountdown(0)
    setEvaluation(null)
    setEvalStage("upload")
    if (inputRef.current) inputRef.current.value = ""
  }, [])

  const sessionActive = evaluation !== null

  return (
    <div className="max-w-7xl mx-auto space-y-8 pb-16 animate-in fade-in duration-700">
      {/* Module header */}
      <div className="space-y-1">
        <div className="flex items-center gap-2 text-primary text-sm font-semibold uppercase tracking-wider">
          <MapIcon className="w-4 h-4" />
          Atlas
        </div>
        <h1 className="text-3xl font-semibold tracking-tight text-foreground">
          Strategic Sourcing Intelligence
        </h1>
        <p className="text-muted-foreground text-lg">
          AI-powered supplier evaluation, market intelligence, and savings identification.
        </p>
      </div>

      {/* Three-tab workspace — all tabs share the same evaluation session */}
      <Tabs defaultValue="evaluation" className="space-y-6">
        <TabsList className="h-10">
          <TabsTrigger value="evaluation" className="text-sm font-medium px-5">
            Supplier Evaluation
          </TabsTrigger>
          <TabsTrigger value="market" className="flex items-center gap-2 text-sm font-medium px-5">
            Market Intelligence
            {sessionActive && (
              <span className="inline-flex items-center rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-bold text-primary leading-none">
                Live
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="savings" className="flex items-center gap-2 text-sm font-medium px-5">
            Savings Opportunities
            {sessionActive && (
              <span className="inline-flex items-center rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-bold text-primary leading-none">
                Live
              </span>
            )}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="evaluation" className="mt-0">
          <SupplierEvaluationTab
            evalStage={evalStage}
            files={files}
            evaluation={evaluation}
            analysisError={analysisError}
            rateLimitErr={rateLimitErr}
            countdown={countdown}
            error={error}
            isDragging={isDragging}
            inputRef={inputRef}
            onAddFiles={addFiles}
            onRemoveFile={removeFile}
            onClearAll={clearAll}
            onStartAnalysis={startAnalysis}
            onReset={reset}
            onSetIsDragging={setIsDragging}
          />
        </TabsContent>

        <TabsContent value="market" className="mt-0">
          <MarketIntelligenceTab
            evaluation={evaluation}
            selectedCategory={selectedCategory}
            onSelectCategory={setSelectedCategory}
          />
        </TabsContent>

        <TabsContent value="savings" className="mt-0">
          <SavingsOpportunitiesTab evaluation={evaluation} />
        </TabsContent>
      </Tabs>
    </div>
  )
}
