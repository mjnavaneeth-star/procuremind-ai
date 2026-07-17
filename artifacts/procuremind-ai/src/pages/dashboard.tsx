/**
 * Executive Dashboard — ProcureMind AI
 * ---------------------------------------------------------------------------
 * Live procurement intelligence aggregated from Lex, Atlas, and Pulse.
 *
 * KPI data comes from the shared PulseContext (populated when the user uploads
 * a spend file in Pulse). Professional empty states are shown when no module
 * data is available — no hardcoded or mock values.
 */

import * as React from "react"
import { useLocation } from "wouter"
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
  ResponsiveContainer,
} from "recharts"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"
import { usePulseContext } from "@/contexts/pulse-context"
import { PulseService, RateLimitError } from "@/services/PulseService"
import type { PulseInsights, PulseInsightsState } from "@/types/pulse"
import {
  AlertTriangle, ArrowDown, ArrowUp, BarChart2, Briefcase,
  CheckCircle2, ChevronRight, FileSignature, FileText, Loader2,
  Map, Minus, RefreshCcw, Search, Sparkles, TrendingDown, TrendingUp,
  UploadCloud, Zap,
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
// Health score colour helper
// ---------------------------------------------------------------------------

function getHealthColor(score: number) {
  if (score >= 80) return { ring: "text-emerald-500", text: "text-emerald-700 dark:text-emerald-400", label: "Strong",           badge: "border-emerald-500/30 text-emerald-700 dark:text-emerald-400" }
  if (score >= 65) return { ring: "text-blue-500",    text: "text-blue-700 dark:text-blue-400",       label: "Good",             badge: "border-blue-500/30 text-blue-700 dark:text-blue-400" }
  if (score >= 50) return { ring: "text-amber-500",   text: "text-amber-700 dark:text-amber-400",     label: "Fair",             badge: "border-amber-500/30 text-amber-700 dark:text-amber-400" }
  return               { ring: "text-red-500",        text: "text-red-700 dark:text-red-400",         label: "Needs Attention",  badge: "border-red-500/30 text-red-700 dark:text-red-400" }
}

// ---------------------------------------------------------------------------
// Procurement Health Score card
// ---------------------------------------------------------------------------

function HealthScoreCard({ score, explain }: { score: number; explain: string }) {
  const hc = getHealthColor(score)
  return (
    <Card className="hover:border-primary/30 transition-all hover:shadow-md cursor-default relative overflow-hidden">
      <div className="absolute top-0 right-0 w-20 h-20 bg-primary/5 rounded-full blur-2xl -mr-8 -mt-8" />
      <CardContent className="p-5">
        <div className="flex items-center gap-3">
          <div className="relative w-14 h-14 shrink-0">
            <svg viewBox="0 0 56 56" className="w-14 h-14 -rotate-90">
              <circle cx="28" cy="28" r="22" strokeWidth="5" fill="none" className="stroke-muted" />
              <circle
                cx="28" cy="28" r="22" strokeWidth="5" fill="none"
                strokeLinecap="round"
                className={hc.ring}
                style={{
                  strokeDasharray: `${2 * Math.PI * 22}`,
                  strokeDashoffset: `${2 * Math.PI * 22 * (1 - score / 100)}`,
                  transition: "stroke-dashoffset 0.6s ease",
                }}
              />
            </svg>
            <span className="absolute inset-0 flex items-center justify-center">
              <span className="text-sm font-bold leading-none">{score}</span>
            </span>
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-muted-foreground mb-0.5">Procurement Health</p>
            <Badge variant="outline" className={cn("text-[10px] font-bold border", hc.badge)}>
              {hc.label}
            </Badge>
            <p className="text-[10px] text-muted-foreground mt-1 leading-relaxed line-clamp-2">{explain}</p>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Live Pulse KPI card
// ---------------------------------------------------------------------------

function PulseKPICard({
  label,
  value,
  unit,
  changePercent,
  trend,
  invertGood = false,
}: {
  label:         string
  value:         number
  unit:          string
  changePercent: number | null
  trend:         "up" | "down" | "flat" | null
  invertGood?:   boolean
}) {
  const isGood = trend === null ? null : invertGood ? trend === "down" : trend === "up"
  const colorClass = isGood === null
    ? "bg-muted text-muted-foreground border-border"
    : isGood
      ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20"
      : "bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/20"
  const iconColor = isGood === null
    ? "text-muted-foreground"
    : isGood ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"

  const TrendIcon = trend === "up" ? TrendingUp : trend === "down" ? TrendingDown : Minus

  return (
    <Card className="hover:border-primary/30 transition-all hover:shadow-md cursor-default">
      <CardContent className="p-5">
        <div className="flex items-start justify-between gap-2 mb-3">
          <p className="text-xs font-medium text-muted-foreground leading-tight">{label}</p>
          {changePercent !== null && (
            <Badge variant="outline" className={cn("text-[10px] font-bold shrink-0 flex items-center gap-0.5", colorClass)}>
              {trend === "up" ? <ArrowUp className="w-2.5 h-2.5" /> : trend === "down" ? <ArrowDown className="w-2.5 h-2.5" /> : <Minus className="w-2.5 h-2.5" />}
              {fmtChange(changePercent)}
            </Badge>
          )}
        </div>
        <div className="flex items-end gap-1.5">
          <span className="text-2xl font-bold tracking-tight">{fmtKPI(value, unit)}</span>
          {trend && <TrendIcon className={cn("w-4 h-4 mb-0.5 shrink-0", iconColor)} />}
        </div>
        {changePercent !== null && (
          <p className="text-[10px] text-muted-foreground mt-1">vs prior year</p>
        )}
      </CardContent>
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Empty state KPI card (for Lex / Atlas or unloaded Pulse)
// ---------------------------------------------------------------------------

function EmptyKPICard({
  label,
  icon: Icon,
  cta,
  onCta,
}: {
  label:  string
  icon:   React.ElementType
  cta:    string
  onCta?: () => void
}) {
  return (
    <Card className="hover:border-primary/30 transition-all hover:shadow-md cursor-default">
      <CardContent className="p-5">
        <div className="flex items-start justify-between gap-2 mb-3">
          <p className="text-xs font-medium text-muted-foreground leading-tight">{label}</p>
          <Icon className="w-3.5 h-3.5 text-muted-foreground/40 shrink-0" />
        </div>
        <div className="text-2xl font-bold tracking-tight text-muted-foreground/30">—</div>
        {onCta && (
          <button
            onClick={onCta}
            className="text-[10px] text-primary font-medium hover:underline mt-1 flex items-center gap-0.5"
          >
            {cta} <ChevronRight className="w-3 h-3" />
          </button>
        )}
        {!onCta && (
          <p className="text-[10px] text-muted-foreground mt-1">{cta}</p>
        )}
      </CardContent>
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Module summary card
// ---------------------------------------------------------------------------

interface ModuleMetric { label: string; value: string }

function ModuleSummaryCard({
  title, badge, icon: Icon, metrics, href, onNavigate,
}: {
  title:      string
  badge:      string
  icon:       React.ElementType
  metrics:    ModuleMetric[]
  href:       string
  onNavigate: (href: string) => void
}) {
  return (
    <Card className="hover:border-primary/30 transition-all hover:shadow-md">
      <CardContent className="p-4">
        <div className="flex items-center gap-2 mb-3">
          <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
            <Icon className="w-3.5 h-3.5 text-primary" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold leading-tight truncate">{title}</p>
            <p className="text-[10px] text-muted-foreground">{badge}</p>
          </div>
        </div>
        <div className="space-y-1.5 mb-3">
          {metrics.map((m) => (
            <div key={m.label} className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">{m.label}</span>
              <span className="text-xs font-semibold text-foreground">{m.value}</span>
            </div>
          ))}
        </div>
        <button
          onClick={() => onNavigate(href)}
          className="w-full flex items-center justify-center gap-1 py-1.5 rounded-md bg-muted hover:bg-muted/80 text-xs font-medium transition-colors"
        >
          Open module <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </CardContent>
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Executive Briefing panel (inline — reads from PulseContext)
// ---------------------------------------------------------------------------

function ExecutiveBriefingPanel({
  hasPulseData,
  insightsState,
  insights,
  insightsError,
  retrySeconds,
  onGenerate,
  onGoToPulse,
}: {
  hasPulseData:   boolean
  insightsState:  PulseInsightsState
  insights:       PulseInsights | null
  insightsError:  string | null
  retrySeconds:   number | null
  onGenerate:     () => void
  onGoToPulse:    () => void
}) {
  // No Pulse data at all — prompt to upload
  if (!hasPulseData) {
    return (
      <Card className="shadow-sm border-dashed h-full">
        <CardContent className="p-6 flex flex-col items-center text-center h-full justify-center min-h-[280px]">
          <div className="w-12 h-12 bg-muted rounded-xl flex items-center justify-center mb-4">
            <UploadCloud className="w-6 h-6 text-muted-foreground" />
          </div>
          <p className="text-sm font-semibold mb-1">No spend data yet</p>
          <p className="text-xs text-muted-foreground mb-4 max-w-[220px]">
            Upload a spend file in Pulse to generate your Executive Procurement Briefing.
          </p>
          <button
            onClick={onGoToPulse}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-medium text-primary-foreground shadow-sm hover:bg-primary/90 transition-all"
          >
            <BarChart2 className="w-3.5 h-3.5" />
            Open Pulse
          </button>
        </CardContent>
      </Card>
    )
  }

  if (insightsState === "ready" && insights) {
    return (
      <Card className="shadow-sm animate-in fade-in duration-500">
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-primary" />
            <CardTitle className="text-sm font-semibold">Executive Procurement Briefing</CardTitle>
            <Badge variant="outline" className="text-[10px] ml-auto">AI · Pulse</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1.5">Executive Summary</p>
            <p className="text-xs text-foreground leading-relaxed">{insights.executiveSummary}</p>
          </div>

          {insights.performanceHighlights && insights.performanceHighlights.length > 0 && (
            <div className="rounded-lg bg-emerald-500/5 border border-emerald-500/15 p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400 mb-2">
                Performance Highlights
              </p>
              <ul className="space-y-1">
                {insights.performanceHighlights.slice(0, 3).map((item, i) => (
                  <li key={i} className="flex items-start gap-1.5 text-xs text-foreground">
                    <CheckCircle2 className="w-3 h-3 text-emerald-500 mt-0.5 shrink-0" />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="rounded-lg bg-red-500/5 border border-red-500/15 p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-red-600 dark:text-red-400 mb-2">Key Risks</p>
            <ul className="space-y-1">
              {insights.risks.slice(0, 3).map((item, i) => (
                <li key={i} className="flex items-start gap-1.5 text-xs text-foreground">
                  <AlertTriangle className="w-3 h-3 text-amber-500 mt-0.5 shrink-0" />
                  {item}
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-lg bg-primary/5 border border-primary/15 p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-primary mb-2">Recommended Actions</p>
            <ol className="space-y-1">
              {insights.recommendedActions.slice(0, 3).map((action, i) => (
                <li key={i} className="flex items-start gap-1.5 text-xs text-foreground">
                  <span className="w-4 h-4 rounded-full bg-primary/10 text-primary text-[9px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                    {i + 1}
                  </span>
                  {action}
                </li>
              ))}
            </ol>
          </div>
        </CardContent>
      </Card>
    )
  }

  if (insightsState === "loading") {
    return (
      <Card className="shadow-sm">
        <CardContent className="p-8 flex flex-col items-center text-center min-h-[280px] justify-center">
          <Loader2 className="w-8 h-8 text-primary animate-spin mb-3" />
          <p className="text-sm font-medium">Generating Executive Briefing…</p>
          <p className="text-xs text-muted-foreground mt-1">This usually takes 10–20 seconds</p>
        </CardContent>
      </Card>
    )
  }

  if (insightsState === "error") {
    return (
      <Card className="shadow-sm border-destructive/30">
        <CardContent className="p-5 flex items-start gap-3 min-h-[280px]">
          <AlertTriangle className="w-5 h-5 text-destructive mt-0.5 shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-destructive mb-1">Briefing generation failed</p>
            <p className="text-xs text-muted-foreground">{insightsError}</p>
            <button
              onClick={onGenerate}
              disabled={retrySeconds !== null}
              className="mt-3 flex items-center gap-1.5 text-xs font-medium text-primary hover:underline disabled:opacity-50"
            >
              <RefreshCcw className="w-3.5 h-3.5" />
              {retrySeconds !== null ? `Retry in ${retrySeconds}s` : "Try again"}
            </button>
          </div>
        </CardContent>
      </Card>
    )
  }

  // idle — Pulse data present but briefing not yet generated
  return (
    <Card className="shadow-sm border-dashed">
      <CardContent className="p-6 flex flex-col items-center text-center min-h-[280px] justify-center">
        <div className="w-12 h-12 bg-primary/10 rounded-xl flex items-center justify-center mb-4">
          <Sparkles className="w-6 h-6 text-primary" />
        </div>
        <p className="text-sm font-semibold mb-1">Executive Procurement Briefing</p>
        <p className="text-xs text-muted-foreground mb-4 max-w-[220px]">
          Generate an AI executive narrative, risk analysis, and recommended actions from your Pulse data.
        </p>
        <button
          onClick={onGenerate}
          className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-medium text-primary-foreground shadow-sm hover:bg-primary/90 active:scale-95 transition-all"
        >
          <Sparkles className="w-3.5 h-3.5" />
          Generate Briefing
        </button>
      </CardContent>
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Quick action button
// ---------------------------------------------------------------------------

function QuickAction({
  icon: Icon, title, description, onClick,
}: {
  icon:        React.ElementType
  title:       string
  description: string
  onClick:     () => void
}) {
  return (
    <button
      onClick={onClick}
      className="group flex items-start gap-3 rounded-xl border bg-card p-4 text-left hover:border-primary/40 hover:bg-primary/5 transition-all hover:shadow-sm"
    >
      <div className="w-9 h-9 rounded-lg bg-muted group-hover:bg-primary/10 flex items-center justify-center shrink-0 transition-colors">
        <Icon className="w-4 h-4 text-muted-foreground group-hover:text-primary transition-colors" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-foreground">{title}</p>
        <p className="text-xs text-muted-foreground mt-0.5">{description}</p>
      </div>
      <ChevronRight className="w-4 h-4 text-muted-foreground group-hover:text-primary mt-0.5 shrink-0 transition-colors" />
    </button>
  )
}

// ---------------------------------------------------------------------------
// Main Dashboard component
// ---------------------------------------------------------------------------

export default function Dashboard() {
  const [, navigate] = useLocation()
  const { metrics: pulseMetrics, insights: pulseInsights, setInsights: setPulseInsights } = usePulseContext()

  const hasPulseData = pulseMetrics !== null

  // Insights state — local to Dashboard for generation progress
  const [insightsState, setInsightsState] = React.useState<PulseInsightsState>("idle")
  const [insightsError, setInsightsError] = React.useState<string | null>(null)
  const [retrySeconds, setRetrySeconds]   = React.useState<number | null>(null)
  const retryTimerRef = React.useRef<ReturnType<typeof setInterval> | null>(null)

  // If insights arrive from Pulse page (already generated there), show immediately
  React.useEffect(() => {
    if (pulseInsights && insightsState === "idle") {
      setInsightsState("ready")
    }
  }, [pulseInsights]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleGenerateInsights = React.useCallback(async () => {
    if (!pulseMetrics) return
    setInsightsState("loading")
    setInsightsError(null)
    if (retryTimerRef.current) { clearInterval(retryTimerRef.current); retryTimerRef.current = null }
    setRetrySeconds(null)

    try {
      const result = await PulseService.generateInsights(pulseMetrics)
      setPulseInsights(result)
      setInsightsState("ready")
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Briefing generation failed."
      setInsightsError(msg)
      setInsightsState("error")

      if (err instanceof RateLimitError && err.retryAfterSeconds !== null) {
        let secs = err.retryAfterSeconds
        setRetrySeconds(secs)
        retryTimerRef.current = setInterval(() => {
          secs -= 1
          if (secs <= 0) {
            clearInterval(retryTimerRef.current!); retryTimerRef.current = null; setRetrySeconds(null)
          } else {
            setRetrySeconds(secs)
          }
        }, 1000)
      }
    }
  }, [pulseMetrics, setPulseInsights])

  React.useEffect(() => () => { if (retryTimerRef.current) clearInterval(retryTimerRef.current) }, [])

  // Module summary metrics
  const pulseModuleMetrics = pulseMetrics
    ? [
        { label: "Health Score",   value: `${pulseMetrics.healthScore}/100` },
        { label: "Total Spend",    value: fmtCurrency(pulseMetrics.totalSpend.current) },
        { label: "Cost Savings",   value: fmtCurrency(pulseMetrics.costSavings.current) },
      ]
    : [
        { label: "Health Score", value: "—" },
        { label: "Total Spend",  value: "—" },
        { label: "Cost Savings", value: "—" },
      ]

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-12 animate-in fade-in duration-700">

      {/* ── Header ──────────────────────────────────────────────────────────── */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-3xl font-semibold tracking-tight text-foreground">Executive Dashboard</h1>
          <p className="text-muted-foreground">
            Live procurement intelligence across Lex, Atlas, and Pulse.
            {!hasPulseData && (
              <span className="ml-2 text-amber-600 dark:text-amber-400 text-sm font-medium">
                · Upload spend data in Pulse to populate KPIs
              </span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate("/spend")}
            className="px-4 py-2 bg-background border rounded-lg text-sm font-medium hover:bg-muted transition-colors flex items-center gap-2"
          >
            <UploadCloud className="w-4 h-4" />
            Upload Spend Data
          </button>
          <button
            onClick={() => navigate("/copilot")}
            className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors shadow-sm flex items-center gap-2"
          >
            <Search className="w-4 h-4" />
            Ask Nova
          </button>
        </div>
      </div>

      {/* ── KPI Row ─────────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">

        {/* Procurement Health Score */}
        {hasPulseData && pulseMetrics ? (
          <HealthScoreCard score={pulseMetrics.healthScore} explain={pulseMetrics.healthScoreExplain} />
        ) : (
          <EmptyKPICard label="Procurement Health Score" icon={Zap} cta="Upload spend data" onCta={() => navigate("/spend")} />
        )}

        {/* Total Spend */}
        {hasPulseData && pulseMetrics ? (
          <PulseKPICard
            label="Total Spend"
            value={pulseMetrics.totalSpend.current}
            unit={pulseMetrics.totalSpend.unit}
            changePercent={pulseMetrics.totalSpend.changePercent}
            trend={pulseMetrics.totalSpend.trend}
          />
        ) : (
          <EmptyKPICard label="Total Spend" icon={BarChart2} cta="Upload spend data" onCta={() => navigate("/spend")} />
        )}

        {/* Cost Savings Achieved */}
        {hasPulseData && pulseMetrics ? (
          <PulseKPICard
            label="Cost Savings Achieved"
            value={pulseMetrics.costSavings.current}
            unit={pulseMetrics.costSavings.unit}
            changePercent={pulseMetrics.costSavings.changePercent}
            trend={pulseMetrics.costSavings.trend}
          />
        ) : (
          <EmptyKPICard label="Cost Savings Achieved" icon={Zap} cta="Upload spend data" onCta={() => navigate("/spend")} />
        )}

        {/* Contracts at Risk — Lex (no cross-module state yet) */}
        <EmptyKPICard
          label="Contracts at Risk"
          icon={FileSignature}
          cta="Open Lex to analyse"
          onCta={() => navigate("/contracts")}
        />

        {/* Active Sourcing Events — Atlas */}
        <EmptyKPICard
          label="Active Sourcing Events"
          icon={Map}
          cta="Open Atlas to source"
          onCta={() => navigate("/sourcing")}
        />

        {/* High-Risk Suppliers — Lex + Atlas */}
        <EmptyKPICard
          label="High-Risk Suppliers"
          icon={Briefcase}
          cta="Analyse contracts & suppliers"
          onCta={() => navigate("/contracts")}
        />
      </div>

      {/* ── Main content + Briefing sidebar ─────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

        {/* Left column: chart + module summaries */}
        <div className="lg:col-span-2 space-y-6">

          {/* Spend Trajectory */}
          <Card className="shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-base font-semibold">Spend Trajectory</CardTitle>
            </CardHeader>
            {hasPulseData && pulseMetrics && pulseMetrics.monthlySeries.length > 0 ? (
              <div className="px-6 pb-6">
                <div className="h-[280px] w-full mt-4">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={pulseMetrics.monthlySeries} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                      <defs>
                        <linearGradient id="colorCurr" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%"  stopColor="#4f46e5" stopOpacity={0.25} />
                          <stop offset="95%" stopColor="#4f46e5" stopOpacity={0} />
                        </linearGradient>
                        <linearGradient id="colorPrev" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%"  stopColor="#94a3b8" stopOpacity={0.15} />
                          <stop offset="95%" stopColor="#94a3b8" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" opacity={0.5} />
                      <XAxis
                        dataKey="month"
                        axisLine={false} tickLine={false}
                        tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11, fontWeight: 500 }}
                        dy={10}
                      />
                      <YAxis
                        axisLine={false} tickLine={false}
                        tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11, fontWeight: 500 }}
                        tickFormatter={(v) => fmtCurrency(v)}
                        width={60}
                      />
                      <Tooltip
                        contentStyle={{ backgroundColor: "hsl(var(--card))", borderColor: "hsl(var(--border))", borderRadius: "8px", boxShadow: "0 4px 6px -1px rgb(0 0 0 / 0.1)" }}
                        formatter={(v: number) => fmtCurrency(v)}
                      />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      {pulseMetrics.hasYoY && (
                        <Area
                          type="monotone" dataKey="previousYear"
                          name={String(pulseMetrics.previousYear)}
                          stroke="#94a3b8" fill="url(#colorPrev)"
                          strokeWidth={1.5} dot={false}
                        />
                      )}
                      <Area
                        type="monotone" dataKey="currentYear"
                        name={String(pulseMetrics.currentYear)}
                        stroke="#4f46e5" fill="url(#colorCurr)"
                        strokeWidth={2.5} dot={false}
                        activeDot={{ r: 5, fill: "#4f46e5", stroke: "hsl(var(--background))", strokeWidth: 2 }}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
                <p className="text-xs text-muted-foreground mt-2 text-center">
                  Source: Pulse — {pulseMetrics.currentYear}{pulseMetrics.hasYoY ? ` vs ${pulseMetrics.previousYear}` : ""}
                </p>
              </div>
            ) : (
              <div className="px-6 pb-6">
                <div className="h-[280px] flex flex-col items-center justify-center text-center text-muted-foreground border-2 border-dashed rounded-xl bg-muted/20">
                  <BarChart2 className="w-8 h-8 mb-3 text-muted-foreground/40" />
                  <p className="text-sm font-medium text-foreground">No spend data loaded</p>
                  <p className="text-xs mt-1 max-w-[200px]">Upload a CSV or Excel file in Pulse to see the spend trajectory chart.</p>
                  <button
                    onClick={() => navigate("/spend")}
                    className="mt-3 text-xs text-primary font-medium hover:underline flex items-center gap-1"
                  >
                    Open Pulse <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </Card>

          {/* Module Summary Cards */}
          <div>
            <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-3">Module Overview</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <ModuleSummaryCard
                title="Contract Intelligence"
                badge="Lex"
                icon={FileText}
                metrics={[
                  { label: "Contracts analysed", value: "—" },
                  { label: "Clauses extracted",  value: "—" },
                  { label: "Risks identified",   value: "—" },
                ]}
                href="/contracts"
                onNavigate={navigate}
              />
              <ModuleSummaryCard
                title="Strategic Sourcing"
                badge="Atlas"
                icon={Map}
                metrics={[
                  { label: "Evaluations run",   value: "—" },
                  { label: "Markets analysed",  value: "—" },
                  { label: "Suppliers scored",  value: "—" },
                ]}
                href="/sourcing"
                onNavigate={navigate}
              />
              <ModuleSummaryCard
                title="Spend Intelligence"
                badge="Pulse"
                icon={BarChart2}
                metrics={pulseModuleMetrics}
                href="/spend"
                onNavigate={navigate}
              />
            </div>
          </div>

          {/* Quick Actions */}
          <div>
            <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-3">Quick Actions</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <QuickAction
                icon={FileText}
                title="Analyse Contract"
                description="Upload and extract clauses, risks, and obligations with Lex."
                onClick={() => navigate("/contracts")}
              />
              <QuickAction
                icon={Map}
                title="Start Strategic Sourcing"
                description="Evaluate suppliers and generate market intelligence with Atlas."
                onClick={() => navigate("/sourcing")}
              />
              <QuickAction
                icon={UploadCloud}
                title="Upload Spend Dataset"
                description="Compute KPIs and generate procurement insights with Pulse."
                onClick={() => navigate("/spend")}
              />
              <QuickAction
                icon={Search}
                title="Ask Nova"
                description="Query your procurement data with natural language."
                onClick={() => navigate("/copilot")}
              />
            </div>
          </div>
        </div>

        {/* Right column: Executive Briefing */}
        <div className="lg:col-span-1">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-primary" />
              Executive Briefing
            </h2>
            {insightsState === "ready" && (
              <Badge variant="outline" className="text-[10px] bg-primary/5 text-primary border-primary/20">
                Live · Pulse AI
              </Badge>
            )}
          </div>
          <ExecutiveBriefingPanel
            hasPulseData={hasPulseData}
            insightsState={insightsState}
            insights={pulseInsights}
            insightsError={insightsError}
            retrySeconds={retrySeconds}
            onGenerate={handleGenerateInsights}
            onGoToPulse={() => navigate("/spend")}
          />
        </div>
      </div>
    </div>
  )
}
