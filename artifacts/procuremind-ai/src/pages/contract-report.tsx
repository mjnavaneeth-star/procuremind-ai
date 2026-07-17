import * as React from "react"
import { Link, useLocation } from "wouter"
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
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table"
import {
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  Radar,
  ResponsiveContainer,
} from "recharts"
import { useToast } from "@/hooks/use-toast"
import {
  ArrowLeft,
  Sparkles,
  FileText,
  Building2,
  DollarSign,
  CalendarDays,
  CalendarCheck,
  RefreshCcw,
  CreditCard,
  Coins,
  Tag,
  Wallet,
  ShieldAlert,
  Clock3,
  Leaf,
  FileDown,
  FileSpreadsheet,
  Share2,
  CheckCircle2,
  Handshake,
  ScrollText,
  Gavel,
  Lock,
  CloudLightning,
  BookCheck,
  Loader2,
  type LucideIcon,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { readStoredContractFile, type StoredContractFile } from "@/lib/lex-contract-store"
import { GeminiService, RateLimitError } from "@/services/GeminiService"
import { exportToPDF, exportToExcel } from "@/lib/export-report"
import type {
  ContractAnalysisReport,
  ContractInfoIconKey,
  RecommendationIconKey,
  ClauseIconKey,
  RiskCategoryScore,
} from "@/types/contract-analysis"

const PROCESSING_STEPS = [
  "Analyzing Contract...",
  "Reading Clauses...",
  "Checking Risks...",
  "Generating Summary...",
]

// Icon lookups: the analysis report from Gemini returns plain string icon
// keys so the data contract stays JSON-serializable. The UI maps those keys
// to concrete icon components here.
const CONTRACT_INFO_ICONS: Record<ContractInfoIconKey, LucideIcon> = {
  supplier: Building2,
  contractValue: DollarSign,
  startDate: CalendarDays,
  endDate: CalendarCheck,
  autoRenewal: RefreshCcw,
  paymentTerms: CreditCard,
  currency: Coins,
  category: Tag,
}

const RECOMMENDATION_ICONS: Record<RecommendationIconKey, LucideIcon> = {
  paymentTerms: Wallet,
  slaPenalties: ShieldAlert,
  renewalRisk: Clock3,
  esgObligations: Leaf,
  terminationProtection: Handshake,
}

const CLAUSE_ICONS: Record<ClauseIconKey, LucideIcon> = {
  payment: Wallet,
  termination: Gavel,
  liability: ShieldAlert,
  confidentiality: Lock,
  forceMajeure: CloudLightning,
  compliance: BookCheck,
}

function getRiskProfile(score: number) {
  if (score <= 20) {
    return {
      label: "Very Low Risk",
      textClass: "text-emerald-600 dark:text-emerald-400",
      ringClass: "stroke-emerald-500",
      badgeClass: "bg-emerald-500 text-white",
      trackTint: "text-emerald-500/10",
    }
  }
  if (score <= 40) {
    return {
      label: "Low Risk",
      textClass: "text-primary",
      ringClass: "stroke-primary",
      badgeClass: "bg-primary text-primary-foreground",
      trackTint: "text-primary/10",
    }
  }
  if (score <= 60) {
    return {
      label: "Medium Risk",
      textClass: "text-amber-500",
      ringClass: "stroke-amber-500",
      badgeClass: "bg-amber-500 text-white",
      trackTint: "text-amber-500/10",
    }
  }
  if (score <= 80) {
    return {
      label: "High Risk",
      textClass: "text-orange-600 dark:text-orange-400",
      ringClass: "stroke-orange-500",
      badgeClass: "bg-orange-500 text-white",
      trackTint: "text-orange-500/10",
    }
  }
  return {
    label: "Critical Risk",
    textClass: "text-destructive",
    ringClass: "stroke-destructive",
    badgeClass: "bg-destructive text-destructive-foreground",
    trackTint: "text-destructive/10",
  }
}

function getCategoryBarProfile(score: number) {
  if (score <= 20) return { bar: "bg-emerald-500", text: "text-emerald-600 dark:text-emerald-400" }
  if (score <= 40) return { bar: "bg-primary", text: "text-primary" }
  if (score <= 60) return { bar: "bg-amber-500", text: "text-amber-600 dark:text-amber-400" }
  if (score <= 80) return { bar: "bg-orange-500", text: "text-orange-600 dark:text-orange-400" }
  return { bar: "bg-destructive", text: "text-destructive" }
}

function RiskBreakdownCard({
  breakdown,
  confidence,
}: {
  breakdown: RiskCategoryScore[]
  confidence: string
}) {
  const confidenceColor =
    confidence === "High"
      ? "border-emerald-500 text-emerald-600 dark:text-emerald-400"
      : confidence === "Medium"
        ? "border-amber-500 text-amber-600 dark:text-amber-400"
        : "border-destructive text-destructive"

  return (
    <Card className="shadow-sm">
      <CardHeader className="flex flex-row items-start justify-between pb-4">
        <div>
          <CardTitle className="text-base font-semibold">Risk Breakdown</CardTitle>
          <CardDescription className="mt-0.5">
            Weighted score across 6 procurement risk categories
          </CardDescription>
        </div>
        <div className="flex items-center gap-2 shrink-0 pt-0.5">
          <span className="text-xs text-muted-foreground font-medium">Confidence</span>
          <Badge variant="outline" className={cn("text-xs font-bold", confidenceColor)}>
            {confidence}
          </Badge>
        </div>
      </CardHeader>
      <CardContent>
        <div className="space-y-5">
          {breakdown.map((item) => {
            const profile = getCategoryBarProfile(item.score)
            const weightedContribution = Math.round((item.score * item.weight) / 100)
            return (
              <div key={item.category} className="space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-sm font-semibold text-foreground truncate">
                      {item.category}
                    </span>
                    <span className="shrink-0 text-[10px] font-bold text-muted-foreground bg-muted rounded px-1.5 py-0.5 leading-none">
                      {item.weight}%
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] text-muted-foreground tabular-nums">
                      contributes {weightedContribution}
                    </span>
                    <span className={cn("text-sm font-bold tabular-nums w-7 text-right", profile.text)}>
                      {item.score}
                    </span>
                  </div>
                </div>
                <div className="h-2 rounded-full bg-muted overflow-hidden">
                  <div
                    className={cn("h-full rounded-full transition-all duration-700 ease-out", profile.bar)}
                    style={{ width: `${item.score}%` }}
                  />
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">{item.rationale}</p>
              </div>
            )
          })}
        </div>
      </CardContent>
    </Card>
  )
}

const SEVERITY_BADGE: Record<string, string> = {
  High: "bg-destructive text-destructive-foreground",
  Medium: "bg-amber-500 text-white",
  Low: "bg-muted text-muted-foreground",
}

function ScoreRing({ score }: { score: number }) {
  const profile = getRiskProfile(score)
  const radius = 70
  const circumference = 2 * Math.PI * radius
  const offset = circumference - (score / 100) * circumference

  return (
    <div className="relative w-[180px] h-[180px] shrink-0">
      <svg width="180" height="180" viewBox="0 0 180 180" className="-rotate-90">
        <circle
          cx="90"
          cy="90"
          r={radius}
          strokeWidth="14"
          fill="none"
          className={cn("stroke-muted")}
        />
        <circle
          cx="90"
          cy="90"
          r={radius}
          strokeWidth="14"
          fill="none"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
          className={cn("transition-all duration-1000 ease-out", profile.ringClass)}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className={cn("text-4xl font-bold tracking-tight", profile.textClass)}>{score}</span>
        <span className="text-xs text-muted-foreground font-medium">out of 100</span>
      </div>
    </div>
  )
}

function AnalyzingScreen({ fileName }: { fileName: string }) {
  const [stepIndex, setStepIndex] = React.useState(0)
  const [progress, setProgress] = React.useState(0)

  React.useEffect(() => {
    const totalDurationMs = 5000
    const stepDurationMs = totalDurationMs / PROCESSING_STEPS.length

    const stepTimers = PROCESSING_STEPS.map((_, idx) =>
      setTimeout(() => setStepIndex(idx), idx * stepDurationMs)
    )

    const progressInterval = setInterval(() => {
      setProgress((p) => Math.min(p + 100 / (totalDurationMs / 100), 100))
    }, 100)

    return () => {
      stepTimers.forEach(clearTimeout)
      clearInterval(progressInterval)
    }
  }, [])

  return (
    <div className="max-w-2xl mx-auto pt-16 pb-16 animate-in fade-in duration-500">
      <Card className="shadow-sm">
        <CardContent className="p-10 flex flex-col items-center text-center">
          <div className="relative w-16 h-16 mb-5">
            <div className="absolute inset-0 rounded-full border-4 border-primary/15" />
            <div className="absolute inset-0 rounded-full border-4 border-primary border-t-transparent animate-spin" />
            <Sparkles className="absolute inset-0 m-auto w-6 h-6 text-primary" />
          </div>
          <p className="text-lg font-semibold text-foreground mb-1">{PROCESSING_STEPS[stepIndex]}</p>
          <p className="text-sm text-muted-foreground mb-1 truncate max-w-full">{fileName}</p>
          <p className="text-sm text-muted-foreground mb-6">
            Lex is reviewing your document. This usually takes a few seconds.
          </p>
          <div className="h-2 w-full max-w-sm bg-muted rounded-full overflow-hidden">
            <div
              className="h-full bg-primary rounded-full transition-all duration-150 ease-linear"
              style={{ width: `${progress}%` }}
            />
          </div>
          <div className="flex items-center gap-2 mt-5 flex-wrap justify-center">
            {PROCESSING_STEPS.map((step, idx) => (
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

export default function ContractReport() {
  const [file, setFile] = React.useState<StoredContractFile | null | undefined>(undefined)
  const [ready, setReady] = React.useState(false)
  const [report, setReport] = React.useState<ContractAnalysisReport | null>(null)
  const [analysisError, setAnalysisError] = React.useState<string | null>(null)
  // retryCount increments on each manual retry, re-triggering the analysis effect
  const [retryCount, setRetryCount] = React.useState(0)
  // rateLimitSeconds: the initial wait duration from the server (fixed once set)
  const [rateLimitSeconds, setRateLimitSeconds] = React.useState<number | null>(null)
  // countdown: ticks down from rateLimitSeconds to 0; null = not rate-limited
  const [countdown, setCountdown] = React.useState<number | null>(null)

  React.useEffect(() => {
    setFile(readStoredContractFile())
  }, [])

  // Decrement countdown by 1 every second until it reaches 0
  React.useEffect(() => {
    if (countdown === null || countdown <= 0) return
    const id = setTimeout(() => {
      setCountdown((c) => (c !== null && c > 1 ? c - 1 : 0))
    }, 1000)
    return () => clearTimeout(id)
  }, [countdown])

  // Re-runs on initial load and on every manual retry
  React.useEffect(() => {
    if (!file) return
    let cancelled = false

    // First analysis: wait 5 s to let the animated loader play.
    // Retries: 800 ms — just enough to show the loader before re-calling.
    const delay = retryCount === 0 ? 5000 : 800

    const timer = setTimeout(async () => {
      try {
        const result = await GeminiService.analyzeContract(file.text)
        if (!cancelled) {
          setReport(result)
          setReady(true)
        }
      } catch (err) {
        if (!cancelled) {
          if (err instanceof RateLimitError) {
            setAnalysisError(err.message)
            setRateLimitSeconds(err.retryAfterSeconds)
            setCountdown(err.retryAfterSeconds)
          } else {
            setAnalysisError(err instanceof Error ? err.message : "An unexpected error occurred.")
          }
          setReady(true)
        }
      }
    }, delay)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file, retryCount])

  const { toast } = useToast()

  const handleRetry = React.useCallback(() => {
    setAnalysisError(null)
    setRateLimitSeconds(null)
    setCountdown(null)
    setReady(false)
    setRetryCount((n) => n + 1)
  }, [])

  // ── PDF export ─────────────────────────────────────────────────────────────
  const [isPdfLoading, setIsPdfLoading] = React.useState(false)

  const handlePdfExport = React.useCallback(async () => {
    if (!report || !file) return
    setIsPdfLoading(true)
    try {
      // Yield one frame so the loading state renders before jsPDF's
      // synchronous document-building blocks the main thread.
      await new Promise<void>((resolve) => setTimeout(resolve, 16))
      exportToPDF(report, file.name)
    } catch (err) {
      toast({
        title: "PDF export failed",
        description:
          err instanceof Error
            ? err.message
            : "Could not generate the PDF. Please try again.",
        variant: "destructive",
      })
    } finally {
      setIsPdfLoading(false)
    }
  }, [report, file, toast])

  // ── Share report ───────────────────────────────────────────────────────────
  const [isShareLoading, setIsShareLoading] = React.useState(false)

  const handleShare = React.useCallback(async () => {
    if (!report || !file) return
    setIsShareLoading(true)
    const url = window.location.href
    const title = `Lex Analysis — ${file.name}`
    const text = `AI contract analysis · Risk Score: ${report.riskScore.score}/100 (${report.riskScore.level} Risk)`

    try {
      if (typeof navigator.share === "function") {
        // Web Share API — works on mobile and some desktop browsers (Edge, Chrome)
        await navigator.share({ title, text, url })
        // navigator.share resolves on success; AbortError if user cancels — not an error
      } else {
        // Desktop fallback: copy the current URL to clipboard
        await navigator.clipboard.writeText(url)
        toast({
          title: "Link copied to clipboard",
          description: "Paste it anywhere to share this report.",
        })
      }
    } catch (err) {
      // AbortError = user cancelled the native share sheet — silent
      if (err instanceof Error && err.name === "AbortError") return
      // Clipboard blocked (e.g. permissions) → final fallback: prompt
      toast({
        title: "Could not copy link",
        description: "Please copy the URL from your browser's address bar.",
        variant: "destructive",
      })
    } finally {
      setIsShareLoading(false)
    }
  }, [report, file, toast])

  if (file === undefined) {
    return (
      <div className="flex items-center justify-center py-24 text-muted-foreground">
        <Loader2 className="w-5 h-5 animate-spin" />
      </div>
    )
  }

  if (!file) {
    return (
      <div className="max-w-lg mx-auto text-center py-24 space-y-4 animate-in fade-in duration-500">
        <div className="w-14 h-14 bg-muted rounded-2xl mx-auto flex items-center justify-center">
          <FileText className="w-6 h-6 text-muted-foreground" />
        </div>
        <h2 className="text-xl font-semibold">No contract selected</h2>
        <p className="text-muted-foreground">
          Upload a contract on the Contract Intelligence page to generate an AI analysis report.
        </p>
        <Link href="/contracts">
          <span className="inline-flex items-center gap-2 text-primary font-medium hover:underline cursor-pointer">
            <ArrowLeft className="w-4 h-4" />
            Back to Contract Intelligence
          </span>
        </Link>
      </div>
    )
  }

  if (!ready) {
    return <AnalyzingScreen fileName={file.name} />
  }

  // ── Rate-limit screen ───────────────────────────────────────────────────────
  if (analysisError && rateLimitSeconds !== null) {
    const initialSeconds = rateLimitSeconds
    const isReady = countdown === null || countdown <= 0
    const ringRadius = 44
    const circumference = 2 * Math.PI * ringRadius
    // Ring shows time REMAINING (full = all time left, empty = elapsed)
    const ringOffset = isReady || initialSeconds === 0
      ? circumference
      : circumference - (countdown! / initialSeconds) * circumference

    return (
      <div className="max-w-lg mx-auto py-16 space-y-8 animate-in fade-in duration-500">
        {/* Icon + title */}
        <div className="flex flex-col items-center text-center space-y-3">
          <div className="w-14 h-14 bg-amber-500/10 rounded-2xl flex items-center justify-center">
            <Clock3 className="w-7 h-7 text-amber-500" />
          </div>
          <h2 className="text-xl font-semibold">AI Quota Temporarily Reached</h2>
          <p className="text-muted-foreground text-sm max-w-sm">
            Lex uses Google Gemini, which applies a short request limit. Your contract
            is still loaded — no need to re-upload.
          </p>
        </div>

        {/* Contract file chip */}
        {file && (
          <div className="flex items-center gap-3 rounded-xl border bg-muted/30 px-4 py-3 mx-auto max-w-sm">
            <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4 text-primary" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium truncate text-foreground">{file.name}</p>
              <p className="text-xs text-muted-foreground">Contract loaded · ready to retry</p>
            </div>
            <CheckCircle2 className="w-4 h-4 text-primary shrink-0" />
          </div>
        )}

        {/* Countdown ring */}
        {initialSeconds > 0 && (
          <div className="flex flex-col items-center gap-3">
            <div className="relative w-28 h-28">
              <svg width="112" height="112" viewBox="0 0 112 112" className="-rotate-90">
                <circle
                  cx="56" cy="56" r={ringRadius}
                  strokeWidth="6" fill="none"
                  className="stroke-muted"
                />
                <circle
                  cx="56" cy="56" r={ringRadius}
                  strokeWidth="6" fill="none"
                  strokeDasharray={circumference}
                  strokeDashoffset={ringOffset}
                  strokeLinecap="round"
                  className="stroke-amber-500 transition-all duration-1000 ease-linear"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                {isReady ? (
                  <CheckCircle2 className="w-7 h-7 text-amber-500" />
                ) : (
                  <>
                    <span className="text-2xl font-bold tabular-nums text-amber-600 dark:text-amber-400 leading-none">
                      {countdown}
                    </span>
                    <span className="text-[10px] text-muted-foreground font-medium">sec</span>
                  </>
                )}
              </div>
            </div>
            <p className="text-sm text-muted-foreground text-center">
              {isReady
                ? "Ready — click Retry Analysis to continue"
                : `Retry available in ${countdown} second${countdown === 1 ? "" : "s"}`}
            </p>
          </div>
        )}

        {/* Actions */}
        <div className="flex flex-col items-center gap-3">
          <button
            onClick={handleRetry}
            disabled={!isReady}
            className={cn(
              "inline-flex items-center gap-2 px-6 py-3 rounded-xl text-sm font-semibold transition-all",
              isReady
                ? "bg-primary text-primary-foreground hover:bg-primary/90 shadow-md"
                : "bg-muted text-muted-foreground cursor-not-allowed"
            )}
          >
            <RefreshCcw className={cn("w-4 h-4", !isReady && "animate-spin-slow")} />
            Retry Analysis
          </button>
          <Link href="/contracts">
            <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors cursor-pointer">
              <ArrowLeft className="w-3.5 h-3.5" />
              Upload a different contract
            </span>
          </Link>
        </div>
      </div>
    )
  }

  // ── Generic error screen ─────────────────────────────────────────────────
  if (analysisError || !report) {
    // Split the error message into a headline (first line) and a diagnostic
    // detail block (remaining lines).  The detail is populated by the server
    // in development builds and by the client timeout / network handler.
    const errorLines = (analysisError ?? "Lex could not generate a report for this contract.").split("\n")
    const errorHeadline = errorLines[0]
    const errorDetail = errorLines.slice(1).join("\n").trim()

    return (
      <div className="max-w-2xl mx-auto py-16 space-y-6 animate-in fade-in duration-500">
        {/* Icon + headline */}
        <div className="flex flex-col items-center text-center space-y-3">
          <div className="w-14 h-14 bg-destructive/10 rounded-2xl flex items-center justify-center">
            <Sparkles className="w-6 h-6 text-destructive" />
          </div>
          <h2 className="text-xl font-semibold">Analysis failed</h2>
          <p className="text-muted-foreground text-sm max-w-md">{errorHeadline}</p>
        </div>

        {/* Diagnostic detail block — shown whenever extra context is present */}
        {errorDetail && (
          <div className="rounded-lg border border-destructive/30 bg-destructive/5 overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2 border-b border-destructive/20 bg-destructive/10">
              <span className="text-xs font-semibold text-destructive uppercase tracking-wider">
                Diagnostic detail
              </span>
              <button
                onClick={() => {
                  void navigator.clipboard.writeText(
                    [errorHeadline, errorDetail].filter(Boolean).join("\n")
                  )
                }}
                className="text-xs text-destructive/70 hover:text-destructive transition-colors font-medium"
              >
                Copy
              </button>
            </div>
            <pre className="text-xs font-mono text-destructive/80 p-4 overflow-x-auto whitespace-pre-wrap break-all max-h-72 overflow-y-auto leading-relaxed">
              {errorDetail}
            </pre>
          </div>
        )}

        {/* Actions */}
        <div className="flex flex-col items-center gap-3">
          <button
            onClick={handleRetry}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-primary text-primary-foreground rounded-lg text-sm font-semibold hover:bg-primary/90 transition-colors shadow-sm"
          >
            <RefreshCcw className="w-4 h-4" />
            Retry Analysis
          </button>
          <Link href="/contracts">
            <span className="inline-flex items-center gap-2 text-muted-foreground hover:text-foreground transition-colors cursor-pointer text-sm">
              <ArrowLeft className="w-4 h-4" />
              Upload a different contract
            </span>
          </Link>
        </div>
      </div>
    )
  }

  const riskProfile = getRiskProfile(report.riskScore.score)

  return (
    <div className="max-w-6xl mx-auto space-y-8 pb-16 animate-in fade-in slide-in-from-bottom-3 duration-700">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <Link href="/contracts">
            <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors cursor-pointer mb-1">
              <ArrowLeft className="w-3.5 h-3.5" />
              Contract Intelligence
            </span>
          </Link>
          <div className="flex items-center gap-2 text-primary text-sm font-semibold uppercase tracking-wider">
            <Sparkles className="w-4 h-4" />
            Lex — AI Analysis Report
          </div>
          <h1 className="text-3xl font-semibold tracking-tight text-foreground">{file.name}</h1>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => { void handlePdfExport() }}
            disabled={isPdfLoading}
            className="px-4 py-2 bg-background border rounded-lg text-sm font-medium hover:bg-muted transition-colors flex items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {isPdfLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileDown className="w-4 h-4" />}
            {isPdfLoading ? "Generating…" : "Download PDF"}
          </button>
          <button
            onClick={() => exportToExcel(report, file.name)}
            className="px-4 py-2 bg-background border rounded-lg text-sm font-medium hover:bg-muted transition-colors flex items-center gap-2"
          >
            <FileSpreadsheet className="w-4 h-4" />
            Export Excel
          </button>
          <button
            onClick={() => { void handleShare() }}
            disabled={isShareLoading}
            className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors shadow-sm flex items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {isShareLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Share2 className="w-4 h-4" />}
            Share Report
          </button>
        </div>
      </div>

      {/* Executive Summary + Risk Score */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2 shadow-sm border-primary/20 bg-primary/5">
          <CardHeader className="flex flex-row items-center gap-2 pb-2">
            <Sparkles className="w-4 h-4 text-primary" />
            <CardTitle className="text-base font-semibold">Executive Summary</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm leading-relaxed text-foreground/90">{report.executiveSummary.summary}</p>
          </CardContent>
        </Card>

        <Card className="shadow-sm flex flex-col">
          <CardHeader className="pb-2">
            <CardTitle className="text-base font-semibold">Overall Risk Score</CardTitle>
          </CardHeader>
          <CardContent className="flex-1 flex flex-col items-center justify-center gap-3">
            <ScoreRing score={report.riskScore.score} />
            <Badge className={cn("text-xs font-bold px-3 py-1", riskProfile.badgeClass)}>
              {riskProfile.label}
            </Badge>
            {report.riskScore.confidence && (
              <p className="text-xs text-muted-foreground">
                Confidence:{" "}
                <span
                  className={cn(
                    "font-semibold",
                    report.riskScore.confidence === "High"
                      ? "text-emerald-600 dark:text-emerald-400"
                      : report.riskScore.confidence === "Medium"
                        ? "text-amber-600 dark:text-amber-400"
                        : "text-destructive"
                  )}
                >
                  {report.riskScore.confidence}
                </span>
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Risk Breakdown */}
      {report.riskScore.breakdown?.length > 0 && (
        <RiskBreakdownCard
          breakdown={report.riskScore.breakdown}
          confidence={report.riskScore.confidence ?? "Medium"}
        />
      )}

      {/* Key Contract Information */}
      <div>
        <h2 className="text-base font-semibold mb-4">Key Contract Information</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {report.contractInformation.items.map((item) => {
            const Icon = CONTRACT_INFO_ICONS[item.iconKey]
            return (
              <Card key={item.label} className="shadow-sm hover:border-primary/30 transition-colors">
                <CardContent className="p-4 flex items-start gap-3">
                  <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4 text-primary" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs text-muted-foreground font-medium mb-0.5">{item.label}</p>
                    <p className="text-sm font-semibold text-foreground truncate">{item.value}</p>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      </div>

      {/* Commercial Risk Analysis */}
      <Card className="shadow-sm">
        <CardHeader>
          <CardTitle className="text-base font-semibold">Commercial Risk Analysis</CardTitle>
          <CardDescription>Clause-level risks identified across the agreement.</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Risk</TableHead>
                <TableHead>Severity</TableHead>
                <TableHead>Clause</TableHead>
                <TableHead>Recommendation</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {report.commercialRisks.map((row) => (
                <TableRow key={row.risk}>
                  <TableCell className="font-medium text-foreground">{row.risk}</TableCell>
                  <TableCell>
                    <Badge className={cn("font-bold", SEVERITY_BADGE[row.severity])}>
                      {row.severity}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{row.clause}</TableCell>
                  <TableCell className="text-muted-foreground max-w-xs">{row.recommendation}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* AI Recommendations */}
      <div>
        <h2 className="text-base font-semibold mb-4 flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-primary" />
          AI Recommendations
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {report.aiRecommendations.map((rec) => {
            const Icon = RECOMMENDATION_ICONS[rec.iconKey]
            return (
              <Card key={rec.title} className="shadow-sm hover:border-primary/30 hover:shadow-md transition-all">
                <CardContent className="p-5 space-y-3">
                  <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
                    <Icon className="w-5 h-5 text-primary" />
                  </div>
                  <p className="text-sm font-semibold text-foreground leading-snug">{rec.title}</p>
                  <p className="text-xs text-muted-foreground leading-relaxed">{rec.detail}</p>
                </CardContent>
              </Card>
            )
          })}
        </div>
      </div>

      {/* Clause Analysis */}
      <Card className="shadow-sm">
        <CardHeader>
          <CardTitle className="text-base font-semibold flex items-center gap-2">
            <ScrollText className="w-4 h-4 text-primary" />
            Clause Analysis
          </CardTitle>
          <CardDescription>Expand each clause for an AI-generated summary.</CardDescription>
        </CardHeader>
        <CardContent>
          <Accordion type="single" collapsible className="w-full">
            {report.clauseAnalysis.map((clause) => {
              const Icon = CLAUSE_ICONS[clause.iconKey]
              return (
                <AccordionItem key={clause.key} value={clause.key}>
                  <AccordionTrigger>
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4 text-primary" />
                      {clause.title}
                    </span>
                  </AccordionTrigger>
                  <AccordionContent>
                    <p className="text-sm text-muted-foreground leading-relaxed pl-6.5">{clause.summary}</p>
                  </AccordionContent>
                </AccordionItem>
              )
            })}
          </Accordion>
        </CardContent>
      </Card>

      {/* ESG Assessment */}
      <Card className="shadow-sm">
        <CardHeader>
          <CardTitle className="text-base font-semibold flex items-center gap-2">
            <Leaf className="w-4 h-4 text-primary" />
            ESG Assessment
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-center">
            <div className="space-y-4">
              {report.esgAssessment.categories.map((item) => (
                <div key={item.subject} className="space-y-1.5">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-medium text-muted-foreground">{item.subject}</span>
                    <span className="font-bold text-foreground">{item.score}/100</span>
                  </div>
                  <div className="h-2.5 w-full bg-muted rounded-full overflow-hidden">
                    <div
                      className="h-full bg-primary rounded-full transition-all duration-700"
                      style={{ width: `${item.score}%` }}
                    />
                  </div>
                </div>
              ))}
              <p className="text-sm text-muted-foreground leading-relaxed pt-2">
                {report.esgAssessment.narrative}
              </p>
            </div>
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={report.esgAssessment.categories} outerRadius="75%">
                  <PolarGrid stroke="hsl(var(--border))" />
                  <PolarAngleAxis
                    dataKey="subject"
                    tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 12, fontWeight: 500 }}
                  />
                  <PolarRadiusAxis
                    angle={30}
                    domain={[0, 100]}
                    tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 10 }}
                  />
                  <Radar
                    dataKey="score"
                    stroke="hsl(var(--primary))"
                    fill="hsl(var(--primary))"
                    fillOpacity={0.35}
                    strokeWidth={2}
                  />
                </RadarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Footer actions */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4 rounded-xl border bg-muted/30 p-5">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <CheckCircle2 className="w-4 h-4 text-primary" />
          Report generated by Lex · Powered by Gemini (gemini-3-flash-preview)
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => { void handlePdfExport() }}
            disabled={isPdfLoading}
            className="px-4 py-2 bg-background border rounded-lg text-sm font-medium hover:bg-muted transition-colors flex items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {isPdfLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileDown className="w-4 h-4" />}
            {isPdfLoading ? "Generating…" : "Download PDF"}
          </button>
          <button
            onClick={() => exportToExcel(report, file.name)}
            className="px-4 py-2 bg-background border rounded-lg text-sm font-medium hover:bg-muted transition-colors flex items-center gap-2"
          >
            <FileSpreadsheet className="w-4 h-4" />
            Export Excel
          </button>
          <button
            onClick={() => { void handleShare() }}
            disabled={isShareLoading}
            className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors shadow-sm flex items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {isShareLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Share2 className="w-4 h-4" />}
            Share Report
          </button>
        </div>
      </div>
    </div>
  )
}
