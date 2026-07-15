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
} from "lucide-react"
import { cn } from "@/lib/utils"
import { readStoredContractFile, type StoredContractFile } from "@/lib/lex-contract-store"

const PROCESSING_STEPS = [
  "Analyzing Contract...",
  "Reading Clauses...",
  "Checking Risks...",
  "Generating Summary...",
]

const RISK_SCORE = 58

function getRiskProfile(score: number) {
  if (score < 40) {
    return {
      label: "Low Risk",
      textClass: "text-primary",
      ringClass: "stroke-primary",
      badgeClass: "bg-primary text-primary-foreground",
      trackTint: "text-primary/10",
    }
  }
  if (score < 70) {
    return {
      label: "Medium Risk",
      textClass: "text-amber-500",
      ringClass: "stroke-amber-500",
      badgeClass: "bg-amber-500 text-white",
      trackTint: "text-amber-500/10",
    }
  }
  return {
    label: "High Risk",
    textClass: "text-destructive",
    ringClass: "stroke-destructive",
    badgeClass: "bg-destructive text-destructive-foreground",
    trackTint: "text-destructive/10",
  }
}

const KEY_INFO = [
  { icon: Building2, label: "Supplier Name", value: "TechCorp Solutions Inc." },
  { icon: DollarSign, label: "Contract Value", value: "$4,200,000 / year" },
  { icon: CalendarDays, label: "Start Date", value: "Jan 15, 2023" },
  { icon: CalendarCheck, label: "End Date", value: "Jan 14, 2026" },
  { icon: RefreshCcw, label: "Auto Renewal", value: "Enabled (12-month terms)" },
  { icon: CreditCard, label: "Payment Terms", value: "Net 45 days" },
  { icon: Coins, label: "Currency", value: "USD" },
  { icon: Tag, label: "Category", value: "IT Hardware & Infrastructure" },
]

const COMMERCIAL_RISKS: {
  risk: string
  severity: "High" | "Medium" | "Low"
  clause: string
  recommendation: string
}[] = [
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
]

const SEVERITY_BADGE: Record<string, string> = {
  High: "bg-destructive text-destructive-foreground",
  Medium: "bg-amber-500 text-white",
  Low: "bg-muted text-muted-foreground",
}

const RECOMMENDATIONS = [
  {
    icon: Wallet,
    title: "Renegotiate payment terms",
    detail: "Shift from Net 45 to Net 30 to improve working capital, or secure a 2% early-payment discount.",
  },
  {
    icon: ShieldAlert,
    title: "Clarify SLA penalties",
    detail: "Define explicit service credits tied to uptime and response-time thresholds.",
  },
  {
    icon: Clock3,
    title: "Reduce renewal risk",
    detail: "Extend the auto-renewal opt-out window to 90 days and set an internal alert 120 days out.",
  },
  {
    icon: Leaf,
    title: "Strengthen ESG obligations",
    detail: "Request an updated labor practice attestation and annual carbon disclosure commitment.",
  },
  {
    icon: Handshake,
    title: "Improve termination protection",
    detail: "Add a mutual termination clause for change-of-control events and cap early termination fees.",
  },
]

const CLAUSES = [
  {
    key: "payment",
    icon: Wallet,
    title: "Payment Terms",
    summary:
      "Net 45-day payment cycle with monthly invoicing. A 1.5% monthly penalty applies to late payments, while a 2% discount is available for payment within 10 days. No CPI-indexed pricing protection was identified for the remaining contract term.",
  },
  {
    key: "termination",
    icon: Gavel,
    title: "Termination",
    summary:
      "Either party may terminate for convenience with 90 days' written notice. Termination for cause requires a 30-day cure period. Early termination triggers a fee equal to the remaining 6 months of contract value — no exception carved out for change-of-control events.",
  },
  {
    key: "liability",
    icon: ShieldAlert,
    title: "Liability",
    summary:
      "Liability for direct damages is capped at 12 months of fees paid, but indirect and consequential damages remain uncapped under Section 9.3. This is the single highest-priority item for renegotiation identified in this contract.",
  },
  {
    key: "confidentiality",
    icon: Lock,
    title: "Confidentiality",
    summary:
      "Standard mutual NDA terms apply, surviving 3 years past termination. Data handling provisions reference SOC 2 Type II controls but do not specify breach notification timelines — recommend adding a 72-hour notification requirement.",
  },
  {
    key: "force-majeure",
    icon: CloudLightning,
    title: "Force Majeure",
    summary:
      "Broad force majeure language covers natural disasters, labor disputes, and supply chain disruptions. No carve-out exists for prolonged events exceeding 90 days, which could leave the organization without a clear off-ramp during extended disruptions.",
  },
  {
    key: "compliance",
    icon: BookCheck,
    title: "Compliance",
    summary:
      "Supplier attests to compliance with export control regulations and anti-bribery statutes. Code of conduct was last signed in 2023 and is due for renewal. Labor practice attestation is not currently on file.",
  },
]

const ESG_SCORES = [
  { subject: "Environmental", score: 74, fullMark: 100 },
  { subject: "Social", score: 61, fullMark: 100 },
  { subject: "Governance", score: 83, fullMark: 100 },
]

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

  React.useEffect(() => {
    setFile(readStoredContractFile())
  }, [])

  React.useEffect(() => {
    if (!file) return
    const timer = setTimeout(() => setReady(true), 5000)
    return () => clearTimeout(timer)
  }, [file])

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

  const riskProfile = getRiskProfile(RISK_SCORE)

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
          <button className="px-4 py-2 bg-background border rounded-lg text-sm font-medium hover:bg-muted transition-colors flex items-center gap-2">
            <FileDown className="w-4 h-4" />
            Download PDF
          </button>
          <button className="px-4 py-2 bg-background border rounded-lg text-sm font-medium hover:bg-muted transition-colors flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4" />
            Export Excel
          </button>
          <button className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors shadow-sm flex items-center gap-2">
            <Share2 className="w-4 h-4" />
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
            <p className="text-sm leading-relaxed text-foreground/90">
              This Master Service Agreement between the buying organization and{" "}
              <span className="font-medium text-foreground">TechCorp Solutions Inc.</span> covers
              enterprise IT hardware procurement valued at approximately{" "}
              <span className="font-medium text-foreground">$4.2M annually</span>. The contract runs a
              3-year term with Net 45 payment terms and auto-renews annually. Lex flagged an{" "}
              <span className="font-medium text-foreground">uncapped liability clause</span> and a{" "}
              <span className="font-medium text-foreground">narrow renewal opt-out window</span> as the
              most material commercial risks. Overall risk exposure is moderate — 5 clauses were
              identified for renegotiation ahead of the January 2026 renewal.
            </p>
          </CardContent>
        </Card>

        <Card className="shadow-sm flex flex-col">
          <CardHeader className="pb-2">
            <CardTitle className="text-base font-semibold">Overall Risk Score</CardTitle>
          </CardHeader>
          <CardContent className="flex-1 flex flex-col items-center justify-center gap-3">
            <ScoreRing score={RISK_SCORE} />
            <Badge className={cn("text-xs font-bold px-3 py-1", riskProfile.badgeClass)}>
              {riskProfile.label}
            </Badge>
          </CardContent>
        </Card>
      </div>

      {/* Key Contract Information */}
      <div>
        <h2 className="text-base font-semibold mb-4">Key Contract Information</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {KEY_INFO.map((item) => (
            <Card key={item.label} className="shadow-sm hover:border-primary/30 transition-colors">
              <CardContent className="p-4 flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                  <item.icon className="w-4 h-4 text-primary" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground font-medium mb-0.5">{item.label}</p>
                  <p className="text-sm font-semibold text-foreground truncate">{item.value}</p>
                </div>
              </CardContent>
            </Card>
          ))}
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
              {COMMERCIAL_RISKS.map((row) => (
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
          {RECOMMENDATIONS.map((rec) => (
            <Card key={rec.title} className="shadow-sm hover:border-primary/30 hover:shadow-md transition-all">
              <CardContent className="p-5 space-y-3">
                <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
                  <rec.icon className="w-5 h-5 text-primary" />
                </div>
                <p className="text-sm font-semibold text-foreground leading-snug">{rec.title}</p>
                <p className="text-xs text-muted-foreground leading-relaxed">{rec.detail}</p>
              </CardContent>
            </Card>
          ))}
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
            {CLAUSES.map((clause) => (
              <AccordionItem key={clause.key} value={clause.key}>
                <AccordionTrigger>
                  <span className="flex items-center gap-2.5">
                    <clause.icon className="w-4 h-4 text-primary" />
                    {clause.title}
                  </span>
                </AccordionTrigger>
                <AccordionContent>
                  <p className="text-sm text-muted-foreground leading-relaxed pl-6.5">{clause.summary}</p>
                </AccordionContent>
              </AccordionItem>
            ))}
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
              {ESG_SCORES.map((item) => (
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
                Governance practices lead the ESG profile, while social scoring is dragged down by a
                missing labor practice attestation on file for this supplier.
              </p>
            </div>
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={ESG_SCORES} outerRadius="75%">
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
          Report generated by Lex. Not connected to a live model yet — sample data shown.
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button className="px-4 py-2 bg-background border rounded-lg text-sm font-medium hover:bg-muted transition-colors flex items-center gap-2">
            <FileDown className="w-4 h-4" />
            Download PDF
          </button>
          <button className="px-4 py-2 bg-background border rounded-lg text-sm font-medium hover:bg-muted transition-colors flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4" />
            Export Excel
          </button>
          <button className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors shadow-sm flex items-center gap-2">
            <Share2 className="w-4 h-4" />
            Share Report
          </button>
        </div>
      </div>
    </div>
  )
}
