/**
 * Pulse — Procurement Performance Intelligence
 * ---------------------------------------------------------------------------
 * Executive spend analytics dashboard driven by uploaded CSV/Excel data.
 *
 * States:
 *   idle     — upload zone (drag-and-drop)
 *   parsing  — spinner overlay while xlsx parses the file
 *   ready    — full dashboard: KPI cards, YoY charts, breakdowns, AI panel
 *   error    — inline error message with retry
 *
 * All KPI values come from parsed file data — no mock numbers anywhere.
 * AI is used only for the executive briefing panel (Generate Executive Briefing button).
 * Recommendations are computed deterministically via useMemo — no AI call.
 */

import * as React from "react"
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  Cell,
  PieChart,
  Pie,
} from "recharts"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { cn } from "@/lib/utils"
import { parseSpendData } from "@/lib/parse-spend-data"
import { exportPulseToPDF, exportPulseToExcel } from "@/lib/export-pulse"
import { PulseService, RateLimitError } from "@/services/PulseService"
import { usePulseContext } from "@/contexts/pulse-context"
import type {
  PulseInsights,
  PulseInsightsState,
  PulseMetrics,
  PulseRecommendation,
  PulseUploadState,
} from "@/types/pulse"
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BarChart2,
  CheckCircle2,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Loader2,
  Minus,
  RefreshCcw,
  Share2,
  Sparkles,
  TrendingDown,
  TrendingUp,
  UploadCloud,
  X,
} from "lucide-react"

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

function fmtCurrency(n: number): string {
  if (Math.abs(n) >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(1)}B`
  if (Math.abs(n) >= 1_000_000)     return `$${(n / 1_000_000).toFixed(1)}M`
  if (Math.abs(n) >= 1_000)         return `$${(n / 1_000).toFixed(0)}K`
  return `$${n.toFixed(0)}`
}

function fmtKPI(n: number, unit: string): string {
  if (unit === "$")    return fmtCurrency(n)
  if (unit === "%")    return `${n.toFixed(1)}%`
  if (unit === "days") return `${n.toFixed(1)}d`
  return n.toFixed(0)
}

function fmtChange(pct: number | null): string {
  if (pct === null) return ""
  const sign = pct >= 0 ? "+" : ""
  return `${sign}${pct.toFixed(1)}%`
}

// ---------------------------------------------------------------------------
// Colour helpers
// ---------------------------------------------------------------------------

const CHART_COLORS = [
  "#4f46e5", "#7c3aed", "#2563eb", "#0891b2", "#059669",
  "#d97706", "#dc2626", "#9333ea", "#0284c7", "#65a30d",
]

function getTrendColor(
  changePercent: number | null,
  invertGood = false
): "emerald" | "red" | "muted" {
  if (changePercent === null) return "muted"
  const good = changePercent >= 0
  const actuallyGood = invertGood ? !good : good
  if (actuallyGood) return "emerald"
  return "red"
}

// ---------------------------------------------------------------------------
// Deterministic recommendations
// ---------------------------------------------------------------------------

function buildRecommendations(metrics: PulseMetrics): PulseRecommendation[] {
  const recs: PulseRecommendation[] = []

  // Supplier consolidation: if there are many active suppliers
  if (metrics.activeSuppliers.current > 50) {
    recs.push({
      id: "supplier_consol",
      type: "supplier_consolidation",
      title: "Supplier Consolidation Opportunity",
      description: `With ${metrics.activeSuppliers.current} active suppliers, there is significant opportunity to consolidate spend and unlock volume-based leverage. Target a 20–30% reduction in the supplier base.`,
      impact: "High",
      actionLabel: "Review Supplier Base",
    })
  } else if (metrics.activeSuppliers.current > 20) {
    recs.push({
      id: "supplier_consol",
      type: "supplier_consolidation",
      title: "Supplier Panel Rationalisation",
      description: `${metrics.activeSuppliers.current} active suppliers presents a rationalisation opportunity. Consolidating to a preferred panel can reduce management overhead and improve pricing.`,
      impact: "Medium",
      actionLabel: "Assess Supplier Panel",
    })
  }

  // Maverick spend: if maverick % is high
  const mavPct = metrics.maverickSpend.current
  if (mavPct > 0 && mavPct > 20) {
    recs.push({
      id: "maverick_high",
      type: "maverick",
      title: "High Maverick Spend Remediation",
      description: `Maverick spend at ${mavPct.toFixed(1)}% is significantly above the best-practice threshold of 10%. Implement purchase order controls and catalogue enforcement to redirect spend to contracted suppliers.`,
      impact: "High",
      actionLabel: "Launch PO Control Initiative",
    })
  } else if (mavPct > 10) {
    recs.push({
      id: "maverick_med",
      type: "maverick",
      title: "Reduce Off-Contract Spend",
      description: `Maverick spend at ${mavPct.toFixed(1)}% exceeds the 10% benchmark. Targeted training and improved catalogue availability could reduce this by 30–50%.`,
      impact: "Medium",
      actionLabel: "Improve Catalogue Coverage",
    })
  }

  // Compliance: if compliance is low
  const compPct = metrics.contractCompliance.current
  if (compPct > 0 && compPct < 70) {
    recs.push({
      id: "compliance_low",
      type: "compliance",
      title: "Contract Compliance Improvement",
      description: `Contract compliance at ${compPct.toFixed(1)}% is well below the 85% target. Review the root causes — catalogue gaps, rogue purchasing, or expired contracts — and implement remediation within 60 days.`,
      impact: "High",
      actionLabel: "Launch Compliance Review",
    })
  } else if (compPct > 0 && compPct < 85) {
    recs.push({
      id: "compliance_med",
      type: "compliance",
      title: "Strengthen Contract Compliance",
      description: `Contract compliance at ${compPct.toFixed(1)}% is below the 85% best-practice target. Focused effort on the top non-compliant categories should close the gap within one quarter.`,
      impact: "Medium",
      actionLabel: "Identify Compliance Gaps",
    })
  }

  // Cycle time: if cycle time is long
  const cycleDays = metrics.cycleTimeDays.current
  if (cycleDays > 30) {
    recs.push({
      id: "cycle_long",
      type: "payment_terms",
      title: "Procurement Cycle Time Reduction",
      description: `Average cycle time of ${cycleDays.toFixed(0)} days is above the 30-day benchmark. Review approval workflows and pre-qualify strategic categories to target a 25–40% reduction.`,
      impact: "High",
      actionLabel: "Streamline Approvals",
    })
  } else if (cycleDays > 15) {
    recs.push({
      id: "cycle_med",
      type: "payment_terms",
      title: "Optimise Procurement Cycle",
      description: `Cycle time of ${cycleDays.toFixed(0)} days has improvement potential. Introducing e-sourcing tools and delegated authority thresholds can shorten cycles for low-risk purchases.`,
      impact: "Medium",
      actionLabel: "Review Delegation Thresholds",
    })
  }

  // Spend concentration: top supplier takes > 30% of spend
  if (metrics.topSuppliers.length > 0 && metrics.topSuppliers[0].share > 30) {
    recs.push({
      id: "concentration",
      type: "rebid",
      title: "Reduce Single-Supplier Concentration",
      description: `${metrics.topSuppliers[0].name} accounts for ${metrics.topSuppliers[0].share.toFixed(1)}% of total spend, creating significant supply chain concentration risk. Develop an alternate supplier qualification programme.`,
      impact: "High",
      actionLabel: "Qualify Alternative Suppliers",
    })
  }

  // Category savings: top category if it's large
  if (metrics.byCategory.length > 0 && metrics.byCategory[0].share > 25) {
    recs.push({
      id: "cat_savings",
      type: "category_savings",
      title: `Category Deep-Dive: ${metrics.byCategory[0].name}`,
      description: `${metrics.byCategory[0].name} represents ${metrics.byCategory[0].share.toFixed(1)}% of total spend (${fmtCurrency(metrics.byCategory[0].amount)}). A focused RFP or strategic negotiation in this category offers the highest savings potential.`,
      impact: "High",
      actionLabel: "Initiate Category Review",
    })
  }

  return recs.slice(0, 6)
}

// ---------------------------------------------------------------------------
// KPI Card
// ---------------------------------------------------------------------------

function KPICard({ kpi, invertGood = false }: {
  kpi: PulseMetrics["totalSpend"]
  invertGood?: boolean
}) {
  const colorKey = getTrendColor(kpi.changePercent, invertGood)
  const colorMap = {
    emerald: {
      badge: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20",
      icon:  "text-emerald-600 dark:text-emerald-400",
    },
    red: {
      badge: "bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/20",
      icon:  "text-red-600 dark:text-red-400",
    },
    muted: {
      badge: "bg-muted text-muted-foreground border-border",
      icon:  "text-muted-foreground",
    },
  }
  const colors = colorMap[colorKey]

  const TrendIcon =
    kpi.trend === "up" ? TrendingUp : kpi.trend === "down" ? TrendingDown : Minus

  return (
    <Card className="shadow-sm">
      <CardContent className="p-5">
        <div className="flex items-start justify-between gap-2 mb-3">
          <p className="text-sm font-medium text-muted-foreground leading-tight">{kpi.label}</p>
          {kpi.changePercent !== null && (
            <Badge
              variant="outline"
              className={cn("text-[10px] font-bold shrink-0 flex items-center gap-0.5", colors.badge)}
            >
              {kpi.trend === "up"
                ? <ArrowUp className="w-2.5 h-2.5" />
                : kpi.trend === "down"
                  ? <ArrowDown className="w-2.5 h-2.5" />
                  : <Minus className="w-2.5 h-2.5" />}
              {fmtChange(kpi.changePercent)}
            </Badge>
          )}
        </div>
        <div className="flex items-end gap-2">
          <span className="text-2xl font-bold tracking-tight">
            {fmtKPI(kpi.current, kpi.unit)}
          </span>
          {kpi.changePercent !== null && (
            <TrendIcon className={cn("w-4 h-4 mb-0.5 shrink-0", colors.icon)} />
          )}
        </div>
        {kpi.previous !== null && (
          <p className="text-xs text-muted-foreground mt-1">
            Prior year: {fmtKPI(kpi.previous, kpi.unit)}
          </p>
        )}
      </CardContent>
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Upload zone
// ---------------------------------------------------------------------------

function UploadZone({
  onFile,
  error,
}: {
  onFile: (file: File) => void
  error: string | null
}) {
  const [dragging, setDragging] = React.useState(false)
  const inputRef = React.useRef<HTMLInputElement>(null)

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setDragging(false)
    const file = e.dataTransfer.files[0]
    if (file) onFile(file)
  }

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) onFile(file)
    e.target.value = ""
  }

  return (
    <div className="max-w-2xl mx-auto pt-12 pb-16 animate-in fade-in duration-500">
      <div className="text-center mb-8">
        <div className="w-14 h-14 bg-primary/10 rounded-2xl mx-auto flex items-center justify-center mb-4">
          <BarChart2 className="w-7 h-7 text-primary" />
        </div>
        <h1 className="text-2xl font-bold tracking-tight mb-2">Pulse</h1>
        <p className="text-muted-foreground max-w-md mx-auto">
          Upload a spend data file (CSV or Excel) to generate your procurement
          performance dashboard. All processing happens in your browser — data never leaves your device.
        </p>
      </div>

      <div
        className={cn(
          "border-2 border-dashed rounded-2xl p-12 text-center cursor-pointer transition-all duration-200",
          "hover:border-primary hover:bg-primary/5",
          dragging ? "border-primary bg-primary/10 scale-[1.01]" : "border-border bg-muted/30"
        )}
        onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        onClick={() => inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === "Enter" && inputRef.current?.click()}
        aria-label="Upload spend data file"
      >
        <UploadCloud className="w-10 h-10 text-muted-foreground mx-auto mb-4" />
        <p className="text-base font-medium text-foreground mb-1">
          Drop your spend file here or click to browse
        </p>
        <p className="text-sm text-muted-foreground">
          Supports CSV, .xlsx, .xls — any size
        </p>
        <input
          ref={inputRef}
          type="file"
          accept=".csv,.xlsx,.xls"
          className="hidden"
          onChange={handleChange}
          aria-hidden="true"
        />
      </div>

      {error && (
        <div className="mt-4 flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive animate-in fade-in duration-300">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-3">
        {[
          { icon: CheckCircle2, label: "Auto-detects columns", desc: "Spend, supplier, category, region, date" },
          { icon: BarChart2,    label: "Instant KPI dashboard", desc: "6 KPIs computed from your data" },
          { icon: Sparkles,     label: "AI executive insights", desc: "Optional AI narrative on your metrics" },
        ].map(({ icon: Icon, label, desc }) => (
          <div key={label} className="rounded-xl border bg-card p-4">
            <Icon className="w-5 h-5 text-primary mb-2" />
            <p className="text-sm font-medium text-foreground">{label}</p>
            <p className="text-xs text-muted-foreground mt-0.5">{desc}</p>
          </div>
        ))}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Parsing overlay
// ---------------------------------------------------------------------------

function ParsingOverlay({ fileName }: { fileName: string }) {
  return (
    <div className="max-w-xl mx-auto pt-20 flex flex-col items-center text-center animate-in fade-in duration-300">
      <div className="relative w-16 h-16 mb-5">
        <div className="absolute inset-0 rounded-full border-4 border-primary/20" />
        <div className="absolute inset-0 rounded-full border-4 border-primary border-t-transparent animate-spin" />
        <FileSpreadsheet className="absolute inset-0 m-auto w-6 h-6 text-primary" />
      </div>
      <p className="text-lg font-semibold mb-1">Parsing spend data…</p>
      <p className="text-sm text-muted-foreground">
        Reading <span className="font-medium text-foreground">{fileName}</span> and computing KPIs
      </p>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Executive Briefing panel
// ---------------------------------------------------------------------------

function InsightsPanel({
  state,
  insights,
  error,
  onGenerate,
  retrySeconds,
}: {
  state: PulseInsightsState
  insights: PulseInsights | null
  error: string | null
  onGenerate: () => void
  retrySeconds: number | null
}) {
  if (state === "ready" && insights) {
    return (
      <Card className="shadow-sm animate-in fade-in duration-500">
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-primary" />
            <CardTitle className="text-base font-semibold">Executive Procurement Briefing</CardTitle>
            <Badge variant="outline" className="text-[10px] ml-auto">Pulse AI</Badge>
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            AI-generated executive analysis based on uploaded procurement data, KPIs, and year-over-year performance.
          </p>
        </CardHeader>
        <CardContent className="space-y-5">
          {/* Executive Summary */}
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-1.5">Executive Summary</p>
            <p className="text-sm text-foreground leading-relaxed">{insights.executiveSummary}</p>
          </div>

          {/* Performance Highlights + Key Risks */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {insights.performanceHighlights && insights.performanceHighlights.length > 0 && (
              <div className="rounded-xl bg-emerald-500/5 border border-emerald-500/15 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400 mb-2">
                  Performance Highlights
                </p>
                <ul className="space-y-1.5">
                  {insights.performanceHighlights.map((item, i) => (
                    <li key={i} className="flex items-start gap-2 text-sm text-foreground">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 mt-0.5 shrink-0" />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="rounded-xl bg-red-500/5 border border-red-500/15 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-red-600 dark:text-red-400 mb-2">
                Key Risks
              </p>
              <ul className="space-y-1.5">
                {insights.risks.map((item, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm text-foreground">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-500 mt-0.5 shrink-0" />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Improvement Opportunities */}
          {insights.improvements && insights.improvements.length > 0 && (
            <div className="rounded-xl bg-amber-500/5 border border-amber-500/15 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-400 mb-2">
                Improvement Opportunities
              </p>
              <ul className="space-y-1.5">
                {insights.improvements.map((item, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm text-foreground">
                    <ChevronRight className="w-3.5 h-3.5 text-amber-500 mt-0.5 shrink-0" />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Recommended Actions */}
          <div className="rounded-xl bg-primary/5 border border-primary/15 p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-primary mb-2">
              Recommended Executive Actions
            </p>
            <ol className="space-y-1.5 list-none">
              {insights.recommendedActions.map((action, i) => (
                <li key={i} className="flex items-start gap-2 text-sm text-foreground">
                  <span className="w-5 h-5 rounded-full bg-primary/10 text-primary text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                    {i + 1}
                  </span>
                  {action}
                </li>
              ))}
            </ol>
          </div>

          {/* Expected Business Impact */}
          {insights.businessImpact && (
            <div className="rounded-xl bg-muted/40 border p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-1.5">
                Expected Business Impact
              </p>
              <p className="text-sm text-foreground leading-relaxed">{insights.businessImpact}</p>
            </div>
          )}

          {/* YoY Interpretation */}
          {insights.yoyInterpretation && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-1.5">
                Year-over-Year Interpretation
              </p>
              <p className="text-sm text-foreground leading-relaxed">{insights.yoyInterpretation}</p>
            </div>
          )}
        </CardContent>
      </Card>
    )
  }

  if (state === "loading") {
    return (
      <Card className="shadow-sm">
        <CardContent className="p-8 flex flex-col items-center text-center">
          <Loader2 className="w-8 h-8 text-primary animate-spin mb-3" />
          <p className="text-sm font-medium">Generating Executive Briefing…</p>
          <p className="text-xs text-muted-foreground mt-1">This usually takes 10–20 seconds</p>
        </CardContent>
      </Card>
    )
  }

  if (state === "error") {
    return (
      <Card className="shadow-sm border-destructive/30">
        <CardContent className="p-5 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-destructive mt-0.5 shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-destructive mb-1">Executive Briefing generation failed</p>
            <p className="text-xs text-muted-foreground">{error}</p>
            <button
              onClick={onGenerate}
              disabled={retrySeconds !== null}
              className="mt-3 flex items-center gap-1.5 text-xs font-medium text-primary hover:underline disabled:opacity-50 disabled:no-underline"
            >
              <RefreshCcw className="w-3.5 h-3.5" />
              {retrySeconds !== null ? `Retry in ${retrySeconds}s` : "Try again"}
            </button>
          </div>
        </CardContent>
      </Card>
    )
  }

  // idle state
  return (
    <Card className="shadow-sm border-dashed">
      <CardContent className="p-8 flex flex-col items-center text-center">
        <div className="w-12 h-12 bg-primary/10 rounded-xl flex items-center justify-center mb-4">
          <Sparkles className="w-6 h-6 text-primary" />
        </div>
        <p className="text-sm font-semibold mb-1">Generate Executive Briefing</p>
        <p className="text-xs text-muted-foreground mb-4 max-w-xs">
          Pulse will interpret your KPI data and generate an executive narrative, risk analysis, and recommended actions.
        </p>
        <button
          onClick={onGenerate}
          aria-label="Generate Executive Briefing"
          className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow-sm hover:bg-primary/90 active:scale-95 transition-all"
        >
          <Sparkles className="w-4 h-4" />
          Generate Executive Briefing
        </button>
      </CardContent>
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Recommendations panel
// ---------------------------------------------------------------------------

const IMPACT_STYLES: Record<string, string> = {
  High:   "bg-destructive/10 text-destructive border-destructive/20",
  Medium: "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20",
  Low:    "bg-muted text-muted-foreground border-border",
}

function RecommendationsPanel({ recs }: { recs: PulseRecommendation[] }) {
  if (recs.length === 0) return null
  return (
    <Card className="shadow-sm">
      <CardHeader className="pb-3">
        <CardTitle className="text-base font-semibold">Deterministic Recommendations</CardTitle>
        <CardDescription>Derived from computed metrics — no AI call required</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {recs.map((rec) => (
          <div
            key={rec.id}
            className="rounded-xl border bg-muted/20 p-4 flex items-start gap-3 animate-in fade-in duration-300"
          >
            <ChevronRight className="w-4 h-4 text-primary mt-0.5 shrink-0" />
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap mb-1">
                <span className="text-sm font-semibold text-foreground">{rec.title}</span>
                <Badge
                  variant="outline"
                  className={cn("text-[10px] font-bold shrink-0", IMPACT_STYLES[rec.impact])}
                >
                  {rec.impact} Impact
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">{rec.description}</p>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Main page component
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Health Score gauge helpers
// ---------------------------------------------------------------------------

function getHealthColor(score: number): { ring: string; text: string; label: string } {
  if (score >= 80) return { ring: "text-emerald-500", text: "text-emerald-700 dark:text-emerald-400", label: "Strong" }
  if (score >= 65) return { ring: "text-blue-500",    text: "text-blue-700 dark:text-blue-400",    label: "Good" }
  if (score >= 50) return { ring: "text-amber-500",   text: "text-amber-700 dark:text-amber-400",  label: "Fair" }
  return               { ring: "text-red-500",        text: "text-red-700 dark:text-red-400",      label: "Needs Attention" }
}

// ---------------------------------------------------------------------------
// Main page component
// ---------------------------------------------------------------------------

export default function SpendIntelligence() {
  const [uploadState, setUploadState] = React.useState<PulseUploadState>("idle")
  const [uploadError, setUploadError] = React.useState<string | null>(null)
  const [metrics, setMetrics]         = React.useState<PulseMetrics | null>(null)
  const [fileName, setFileName]       = React.useState<string>("")
  const [warnings, setWarnings]       = React.useState<string[]>([])
  const [columnsExpanded, setColumnsExpanded] = React.useState(false)

  const [insightsState, setInsightsState] = React.useState<PulseInsightsState>("idle")
  const [insights, setInsights]           = React.useState<PulseInsights | null>(null)
  const [insightsError, setInsightsError] = React.useState<string | null>(null)
  const [retrySeconds, setRetrySeconds]   = React.useState<number | null>(null)
  const retryTimerRef = React.useRef<ReturnType<typeof setInterval> | null>(null)

  // Sync parsed metrics + AI insights to the shared PulseContext so the
  // Executive Dashboard can display live data without a duplicate API call.
  const { setMetrics: setSharedMetrics, setInsights: setSharedInsights } = usePulseContext()

  const recommendations = React.useMemo(
    () => (metrics ? buildRecommendations(metrics) : []),
    [metrics]
  )

  // ── File upload handler ────────────────────────────────────────────────────
  const handleFile = React.useCallback(async (file: File) => {
    const allowed = ["text/csv", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/vnd.ms-excel", ""]
    const ext = file.name.split(".").pop()?.toLowerCase()
    if (!["csv", "xlsx", "xls"].includes(ext ?? "")) {
      setUploadError(`Unsupported file type: .${ext ?? "unknown"}. Please upload a CSV or Excel file.`)
      return
    }

    setFileName(file.name)
    setUploadState("parsing")
    setUploadError(null)
    setInsights(null)
    setInsightsState("idle")

    try {
      const buffer = await file.arrayBuffer()
      const { metrics: parsed, warnings: warns } = parseSpendData(buffer, file.name)
      setMetrics(parsed)
      setSharedMetrics(parsed)   // sync to Executive Dashboard
      setWarnings(warns)
      setUploadState("ready")
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to parse file."
      setUploadError(msg)
      setUploadState("error")
    }
  }, [])

  // ── AI insights handler ────────────────────────────────────────────────────
  const handleGenerateInsights = React.useCallback(async () => {
    if (!metrics) return
    setInsightsState("loading")
    setInsightsError(null)

    // Clear any running retry countdown
    if (retryTimerRef.current) {
      clearInterval(retryTimerRef.current)
      retryTimerRef.current = null
    }
    setRetrySeconds(null)

    try {
      const result = await PulseService.generateInsights(metrics)
      setInsights(result)
      setSharedInsights(result)  // sync to Executive Dashboard
      setInsightsState("ready")
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Executive Briefing generation failed."
      setInsightsError(msg)
      setInsightsState("error")

      if (err instanceof RateLimitError && err.retryAfterSeconds !== null) {
        let secs = err.retryAfterSeconds
        setRetrySeconds(secs)
        retryTimerRef.current = setInterval(() => {
          secs -= 1
          if (secs <= 0) {
            clearInterval(retryTimerRef.current!)
            retryTimerRef.current = null
            setRetrySeconds(null)
          } else {
            setRetrySeconds(secs)
          }
        }, 1000)
      }
    }
  }, [metrics])

  // Cleanup timer on unmount
  React.useEffect(() => () => {
    if (retryTimerRef.current) clearInterval(retryTimerRef.current)
  }, [])

  // ── Share handler ──────────────────────────────────────────────────────────
  const handleShare = async () => {
    if (!metrics) return
    const text = [
      `Pulse Procurement Report — ${metrics.currentYear}`,
      `Total Spend: ${fmtCurrency(metrics.totalSpend.current)}`,
      metrics.hasYoY && metrics.totalSpend.changePercent !== null
        ? `YoY Change: ${fmtChange(metrics.totalSpend.changePercent)}`
        : null,
      `Contract Compliance: ${metrics.contractCompliance.current.toFixed(1)}%`,
      `Generated by ProcureMind AI · Pulse`,
    ].filter(Boolean).join("\n")

    if (navigator.share) {
      try {
        await navigator.share({ title: "Pulse Procurement Report", text })
      } catch { /* user cancelled */ }
    } else {
      await navigator.clipboard.writeText(text)
    }
  }

  // ── Idle / error / parsing states ─────────────────────────────────────────
  if (uploadState === "idle" || uploadState === "error") {
    return (
      <div className="container max-w-screen-xl mx-auto px-6 py-8">
        <UploadZone
          onFile={handleFile}
          error={uploadState === "error" ? uploadError : null}
        />
      </div>
    )
  }

  if (uploadState === "parsing") {
    return (
      <div className="container max-w-screen-xl mx-auto px-6 py-8">
        <ParsingOverlay fileName={fileName} />
      </div>
    )
  }

  if (!metrics) return null

  // ── Dashboard ─────────────────────────────────────────────────────────────
  return (
    <div className="container max-w-screen-xl mx-auto px-6 py-8 space-y-6 animate-in fade-in duration-500">

      {/* ── Page header ──────────────────────────────────────────────────── */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <BarChart2 className="w-5 h-5 text-primary" />
            <h1 className="text-xl font-bold tracking-tight">Pulse</h1>
            <Badge variant="outline" className="text-[10px]">
              {metrics.currentYear}
            </Badge>
            {metrics.hasYoY && (
              <Badge variant="outline" className="text-[10px] bg-primary/5 text-primary border-primary/20">
                YoY Available
              </Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            {fileName}
            {warnings.length > 0 && (
              <span className="ml-2 text-amber-600 dark:text-amber-400">
                · {warnings.length} column{warnings.length !== 1 ? "s" : ""} not detected
              </span>
            )}
          </p>
        </div>

        {/* Export toolbar */}
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => { setUploadState("idle"); setSharedMetrics(null); setSharedInsights(null) }}
            className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted transition-colors"
          >
            <X className="w-3.5 h-3.5" />
            New File
          </button>
          <button
            onClick={() => exportPulseToPDF(metrics, insights, fileName)}
            className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            PDF Export
          </button>
          <button
            onClick={() => exportPulseToExcel(metrics, fileName)}
            className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted transition-colors"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Excel Export
          </button>
          <button
            onClick={handleShare}
            className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted transition-colors"
          >
            <Share2 className="w-3.5 h-3.5" />
            Share
          </button>
        </div>
      </div>

      {/* ── Warnings ─────────────────────────────────────────────────────── */}
      {warnings.length > 0 && (
        <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-3">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-medium text-amber-700 dark:text-amber-400 mb-1">
                Partial data detection — some metrics are unavailable
              </p>
              <ul className="text-xs text-muted-foreground space-y-0.5">
                {warnings.map((w, i) => <li key={i}>• {w}</li>)}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* ── Procurement Health Score ──────────────────────────────────────── */}
      {(() => {
        const hc = getHealthColor(metrics.healthScore)
        return (
          <Card className="shadow-sm">
            <CardContent className="p-5">
              <div className="flex items-center gap-5 flex-wrap">
                {/* Score ring */}
                <div className="relative w-20 h-20 shrink-0">
                  <svg viewBox="0 0 80 80" className="w-20 h-20 -rotate-90">
                    <circle cx="40" cy="40" r="32" strokeWidth="8" fill="none" className="stroke-muted" />
                    <circle
                      cx="40" cy="40" r="32" strokeWidth="8" fill="none"
                      strokeLinecap="round"
                      className={hc.ring}
                      style={{
                        strokeDasharray: `${2 * Math.PI * 32}`,
                        strokeDashoffset: `${2 * Math.PI * 32 * (1 - metrics.healthScore / 100)}`,
                        transition: "stroke-dashoffset 0.6s ease",
                      }}
                    />
                  </svg>
                  <span className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-xl font-bold leading-none">{metrics.healthScore}</span>
                    <span className="text-[9px] text-muted-foreground leading-none mt-0.5">/100</span>
                  </span>
                </div>
                {/* Labels */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-0.5">
                    <p className="text-base font-bold tracking-tight">Procurement Health Score</p>
                    <Badge variant="outline" className={cn("text-[10px] font-bold border", hc.text)}>
                      {hc.label}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {metrics.healthScoreExplain}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
        )
      })()}

      {/* ── KPI Cards ────────────────────────────────────────────────────── */}
      <div>
        <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-3">
          Key Performance Indicators
        </h2>
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
          <KPICard kpi={metrics.totalSpend} invertGood={false} />
          <KPICard kpi={metrics.costSavings} invertGood={false} />
          {/* cycleTimeDays: lower is better, so trend "down" = good */}
          <KPICard kpi={metrics.cycleTimeDays} invertGood={true} />
          {/* contractCompliance: higher is better */}
          <KPICard kpi={metrics.contractCompliance} invertGood={false} />
          {/* maverickSpend: lower is better */}
          <KPICard kpi={metrics.maverickSpend} invertGood={true} />
          <KPICard kpi={metrics.activeSuppliers} invertGood={false} />
        </div>
      </div>

      {/* ── YoY Comparison ───────────────────────────────────────────────── */}
      {metrics.hasYoY && (
        <Card className="shadow-sm">
          <CardHeader className="pb-3">
            <CardTitle className="text-base font-semibold">
              Year-over-Year Comparison
            </CardTitle>
            <CardDescription>
              {metrics.previousYear} vs {metrics.currentYear} — absolute values
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Total Spend YoY */}
              {metrics.monthlySeries.length > 0 ? (
                <div>
                  <p className="text-xs font-medium text-muted-foreground mb-3">Monthly Spend Trend</p>
                  <ResponsiveContainer width="100%" height={200}>
                    <AreaChart data={metrics.monthlySeries}>
                      <CartesianGrid strokeDasharray="3 3" stroke="currentColor" strokeOpacity={0.08} />
                      <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                      <YAxis tickFormatter={(v) => fmtCurrency(v)} tick={{ fontSize: 10 }} width={55} />
                      <Tooltip formatter={(v: number) => fmtCurrency(v)} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      {metrics.hasYoY && (
                        <Area
                          type="monotone"
                          dataKey="previousYear"
                          name={String(metrics.previousYear)}
                          stroke="#94a3b8"
                          fill="#94a3b8"
                          fillOpacity={0.15}
                          strokeWidth={1.5}
                          dot={false}
                        />
                      )}
                      <Area
                        type="monotone"
                        dataKey="currentYear"
                        name={String(metrics.currentYear)}
                        stroke="#4f46e5"
                        fill="#4f46e5"
                        fillOpacity={0.2}
                        strokeWidth={2}
                        dot={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              ) : null}

              {/* KPI bar chart YoY */}
              <div>
                <p className="text-xs font-medium text-muted-foreground mb-3">KPI YoY Change (%)</p>
                <ResponsiveContainer width="100%" height={200}>
                  <BarChart
                    data={[
                      metrics.totalSpend,
                      metrics.cycleTimeDays,
                      metrics.contractCompliance,
                      metrics.maverickSpend,
                    ]
                      .filter((k) => k.changePercent !== null)
                      .map((k) => ({
                        name: k.label.split(" ").slice(0, 2).join(" "),
                        change: parseFloat((k.changePercent ?? 0).toFixed(1)),
                      }))}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="currentColor" strokeOpacity={0.08} />
                    <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                    <YAxis tickFormatter={(v) => `${v}%`} tick={{ fontSize: 10 }} />
                    <Tooltip formatter={(v: number) => `${v}%`} />
                    <Bar dataKey="change" name="YoY Δ" radius={[4, 4, 0, 0]}>
                      {[
                        metrics.totalSpend,
                        metrics.cycleTimeDays,
                        metrics.contractCompliance,
                        metrics.maverickSpend,
                      ]
                        .filter((k) => k.changePercent !== null)
                        .map((k, idx) => (
                          <Cell
                            key={idx}
                            fill={(k.changePercent ?? 0) >= 0 ? "#4f46e5" : "#ef4444"}
                          />
                        ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Supporting Analytics ─────────────────────────────────────────── */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

        {/* Spend by Category */}
        {metrics.byCategory.length > 0 && (
          <Card className="shadow-sm">
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-semibold">Spend by Category</CardTitle>
              <CardDescription>Top {metrics.byCategory.length} categories</CardDescription>
            </CardHeader>
            <CardContent>
              <ResponsiveContainer width="100%" height={220}>
                <PieChart>
                  <Pie
                    data={metrics.byCategory}
                    dataKey="amount"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    outerRadius={80}
                    label={({ name, share }: { name: string; share: number }) =>
                      `${name} ${share.toFixed(0)}%`
                    }
                    labelLine={false}
                  >
                    {metrics.byCategory.map((_, idx) => (
                      <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(v: number) => fmtCurrency(v)} />
                </PieChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        )}

        {/* Spend by Region */}
        {metrics.byRegion.length > 0 && (
          <Card className="shadow-sm">
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-semibold">Spend by Region</CardTitle>
              <CardDescription>Top {metrics.byRegion.length} regions</CardDescription>
            </CardHeader>
            <CardContent>
              <ResponsiveContainer width="100%" height={220}>
                <BarChart
                  data={metrics.byRegion}
                  layout="vertical"
                  margin={{ right: 16 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="currentColor" strokeOpacity={0.08} horizontal={false} />
                  <XAxis type="number" tickFormatter={fmtCurrency} tick={{ fontSize: 10 }} />
                  <YAxis type="category" dataKey="name" tick={{ fontSize: 10 }} width={80} />
                  <Tooltip formatter={(v: number) => fmtCurrency(v)} />
                  <Bar dataKey="amount" radius={[0, 4, 4, 0]}>
                    {metrics.byRegion.map((_, idx) => (
                      <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        )}

        {/* Spend by Supplier (bar) */}
        {metrics.bySupplier.length > 0 && (
          <Card className="shadow-sm">
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-semibold">Top Suppliers by Spend</CardTitle>
              <CardDescription>Top {metrics.bySupplier.length} suppliers</CardDescription>
            </CardHeader>
            <CardContent>
              <ResponsiveContainer width="100%" height={220}>
                <BarChart
                  data={metrics.bySupplier.slice(0, 8)}
                  layout="vertical"
                  margin={{ right: 16 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="currentColor" strokeOpacity={0.08} horizontal={false} />
                  <XAxis type="number" tickFormatter={fmtCurrency} tick={{ fontSize: 10 }} />
                  <YAxis type="category" dataKey="name" tick={{ fontSize: 10 }} width={90} />
                  <Tooltip formatter={(v: number) => fmtCurrency(v)} />
                  <Bar dataKey="amount" radius={[0, 4, 4, 0]}>
                    {metrics.bySupplier.slice(0, 8).map((_, idx) => (
                      <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        )}

        {/* Columns detected — collapsed by default */}
        <Card className="shadow-sm">
          <CardHeader
            className="pb-3 cursor-pointer select-none"
            onClick={() => setColumnsExpanded((v) => !v)}
          >
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-base font-semibold">Column Detection</CardTitle>
                <CardDescription>Auto-detected columns from your file</CardDescription>
              </div>
              <ChevronRight
                className={cn(
                  "w-4 h-4 text-muted-foreground transition-transform duration-200",
                  columnsExpanded && "rotate-90"
                )}
              />
            </div>
          </CardHeader>
          {columnsExpanded && (
            <CardContent>
              <div className="space-y-2">
                {(Object.entries(metrics.columnsDetected) as [string, string | null][]).map(([key, col]) => (
                  <div key={key} className="flex items-center justify-between py-1.5 border-b last:border-0">
                    <span className="text-xs font-medium capitalize text-muted-foreground">
                      {key.replace(/([A-Z])/g, " $1").toLowerCase()}
                    </span>
                    {col ? (
                      <Badge variant="outline" className="text-[10px] bg-emerald-500/5 text-emerald-700 dark:text-emerald-400 border-emerald-500/20">
                        {col}
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-[10px] text-muted-foreground">
                        Not found
                      </Badge>
                    )}
                  </div>
                ))}
              </div>
            </CardContent>
          )}
        </Card>
      </div>

      {/* ── Top 10 Suppliers Table ───────────────────────────────────────── */}
      {metrics.topSuppliers.length > 0 && (
        <Card className="shadow-sm">
          <CardHeader className="pb-3">
            <CardTitle className="text-base font-semibold">Top 10 Suppliers</CardTitle>
            <CardDescription>By total spend in {metrics.currentYear}</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40">
                    <TableHead className="w-10">#</TableHead>
                    <TableHead>Supplier</TableHead>
                    <TableHead className="text-right">Spend</TableHead>
                    <TableHead className="text-right">Share</TableHead>
                    {metrics.hasYoY && <TableHead className="text-right">YoY Δ</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {metrics.topSuppliers.map((s) => {
                    const yoyGood = s.yoyChangePercent !== null && s.yoyChangePercent >= 0
                    return (
                      <TableRow key={s.name} className="hover:bg-muted/20">
                        <TableCell className="text-muted-foreground text-xs">{s.rank}</TableCell>
                        <TableCell className="font-medium text-sm">{s.name}</TableCell>
                        <TableCell className="text-right text-sm">{fmtCurrency(s.amount)}</TableCell>
                        <TableCell className="text-right text-sm">{s.share.toFixed(1)}%</TableCell>
                        {metrics.hasYoY && (
                          <TableCell className="text-right text-sm">
                            {s.yoyChangePercent !== null ? (
                              <span className={cn(
                                "font-medium",
                                yoyGood ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"
                              )}>
                                {fmtChange(s.yoyChangePercent)}
                              </span>
                            ) : (
                              <span className="text-muted-foreground">N/A</span>
                            )}
                          </TableCell>
                        )}
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Executive Briefing panel ─────────────────────────────────────── */}
      <InsightsPanel
        state={insightsState}
        insights={insights}
        error={insightsError}
        onGenerate={handleGenerateInsights}
        retrySeconds={retrySeconds}
      />

      {/* ── Recommendations panel ────────────────────────────────────────── */}
      <RecommendationsPanel recs={recommendations} />

    </div>
  )
}
