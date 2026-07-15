import * as React from "react"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import {
  UploadCloud,
  FileText,
  File as FileIcon,
  X,
  Sparkles,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  Wallet,
  CalendarClock,
  RefreshCcw,
  Leaf,
  Lightbulb,
  Download,
  ScrollText,
} from "lucide-react"
import { cn } from "@/lib/utils"

type UploadedFile = {
  name: string
  size: number
  type: string
}

type AnalysisStage = "idle" | "uploading" | "analyzing" | "done"

const PROCESSING_STEPS = [
  "Analyzing Contract...",
  "Reading Clauses...",
  "Checking Risks...",
  "Generating Summary...",
]

const ACCEPTED_TYPES = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]

function formatBytes(bytes: number) {
  if (bytes === 0) return "0 KB"
  const kb = bytes / 1024
  if (kb < 1024) return `${kb.toFixed(1)} KB`
  return `${(kb / 1024).toFixed(2)} MB`
}

function isAcceptedFile(file: File) {
  const lower = file.name.toLowerCase()
  return (
    ACCEPTED_TYPES.includes(file.type) ||
    lower.endsWith(".pdf") ||
    lower.endsWith(".docx")
  )
}

export default function ContractIntelligence() {
  const [file, setFile] = React.useState<UploadedFile | null>(null)
  const [isDragging, setIsDragging] = React.useState(false)
  const [stage, setStage] = React.useState<AnalysisStage>("idle")
  const [stepIndex, setStepIndex] = React.useState(0)
  const [progress, setProgress] = React.useState(0)
  const [error, setError] = React.useState<string | null>(null)
  const inputRef = React.useRef<HTMLInputElement>(null)

  const handleFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return
    const candidate = fileList[0]
    if (!isAcceptedFile(candidate)) {
      setError("Unsupported file type. Please upload a PDF or DOCX contract.")
      return
    }
    setError(null)
    setStage("idle")
    setProgress(0)
    setFile({
      name: candidate.name,
      size: candidate.size,
      type: candidate.type || (candidate.name.toLowerCase().endsWith(".pdf") ? "PDF" : "DOCX"),
    })
  }

  const onDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setIsDragging(false)
    handleFiles(e.dataTransfer.files)
  }

  const removeFile = () => {
    setFile(null)
    setStage("idle")
    setProgress(0)
    setError(null)
    if (inputRef.current) inputRef.current.value = ""
  }

  const runAnalysis = () => {
    if (!file) return
    setStage("analyzing")
    setStepIndex(0)
    setProgress(0)

    const totalDurationMs = 5000
    const stepDurationMs = totalDurationMs / PROCESSING_STEPS.length

    PROCESSING_STEPS.forEach((_, idx) => {
      setTimeout(() => {
        setStepIndex(idx)
      }, idx * stepDurationMs)
    })

    const progressInterval = setInterval(() => {
      setProgress((p) => {
        const next = p + 100 / (totalDurationMs / 100)
        return next >= 100 ? 100 : next
      })
    }, 100)

    setTimeout(() => {
      clearInterval(progressInterval)
      setProgress(100)
      setStage("done")
    }, totalDurationMs)
  }

  const fileExt = file?.name.split(".").pop()?.toUpperCase() ?? ""

  return (
    <div className="max-w-6xl mx-auto space-y-8 pb-16 animate-in fade-in duration-700">
      {/* Header */}
      <div className="space-y-1">
        <div className="flex items-center gap-2 text-primary text-sm font-semibold uppercase tracking-wider">
          <Sparkles className="w-4 h-4" />
          Lex
        </div>
        <h1 className="text-3xl font-semibold tracking-tight text-foreground">
          Contract Intelligence (Lex)
        </h1>
        <p className="text-muted-foreground text-lg">
          AI-powered contract analysis for procurement agreements.
        </p>
      </div>

      {/* Upload Section */}
      <Card className="shadow-sm">
        <CardHeader>
          <CardTitle className="text-base font-semibold">Upload Contract</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          {!file && (
            <div
              onDragOver={(e) => {
                e.preventDefault()
                setIsDragging(true)
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={onDrop}
              className={cn(
                "relative rounded-xl border-2 border-dashed transition-all flex flex-col items-center justify-center text-center px-6 py-14 cursor-pointer group",
                isDragging
                  ? "border-primary bg-primary/5"
                  : "border-border hover:border-primary/40 hover:bg-muted/30"
              )}
              onClick={() => inputRef.current?.click()}
            >
              <input
                ref={inputRef}
                type="file"
                accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                className="hidden"
                onChange={(e) => handleFiles(e.target.files)}
              />
              <div
                className={cn(
                  "w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center mb-4 transition-transform",
                  isDragging && "scale-110"
                )}
              >
                <UploadCloud className="w-7 h-7 text-primary" />
              </div>
              <p className="text-base font-medium text-foreground mb-1">
                Drag and drop your contract here
              </p>
              <p className="text-sm text-muted-foreground mb-5">
                Supports PDF and DOCX files up to 25MB
              </p>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  inputRef.current?.click()
                }}
                className="px-5 py-2.5 bg-primary text-primary-foreground rounded-lg text-sm font-semibold hover:bg-primary/90 transition-colors shadow-sm"
              >
                Browse Files
              </button>
            </div>
          )}

          {error && (
            <div className="flex items-center gap-2 text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-lg px-4 py-3">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {error}
            </div>
          )}

          {file && (
            <div className="rounded-xl border bg-muted/30 p-5 flex items-start gap-4 animate-in fade-in slide-in-from-bottom-2 duration-500">
              <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                <FileIcon className="w-6 h-6 text-primary" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="font-medium text-foreground truncate">{file.name}</p>
                  <Badge variant="outline" className="text-[10px] font-bold">
                    {fileExt}
                  </Badge>
                </div>
                <div className="flex items-center gap-4 mt-1.5 text-sm text-muted-foreground">
                  <span>{formatBytes(file.size)}</span>
                  <span className="w-1 h-1 rounded-full bg-muted-foreground/40" />
                  {stage === "done" ? (
                    <span className="flex items-center gap-1 text-primary font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Analysis complete
                    </span>
                  ) : stage === "analyzing" ? (
                    <span className="flex items-center gap-1 text-primary font-medium">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> Processing
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5 text-primary" /> Uploaded successfully
                    </span>
                  )}
                </div>
              </div>
              {stage !== "analyzing" && (
                <button
                  onClick={removeFile}
                  className="text-muted-foreground hover:text-foreground transition-colors p-1 rounded-md hover:bg-muted"
                  aria-label="Remove file"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          )}

          {file && stage !== "analyzing" && stage !== "done" && (
            <button
              onClick={runAnalysis}
              className="w-full py-4 bg-primary text-primary-foreground rounded-xl text-base font-semibold hover:bg-primary/90 transition-all shadow-md hover:shadow-lg flex items-center justify-center gap-2"
            >
              <Sparkles className="w-5 h-5" />
              Analyze Contract
            </button>
          )}

          {stage === "analyzing" && (
            <div className="rounded-xl border bg-card p-8 flex flex-col items-center text-center animate-in fade-in duration-500">
              <div className="relative w-16 h-16 mb-5">
                <div className="absolute inset-0 rounded-full border-4 border-primary/15" />
                <div className="absolute inset-0 rounded-full border-4 border-primary border-t-transparent animate-spin" />
                <Sparkles className="absolute inset-0 m-auto w-6 h-6 text-primary" />
              </div>
              <p className="text-lg font-semibold text-foreground mb-1 transition-all">
                {PROCESSING_STEPS[stepIndex]}
              </p>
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
            </div>
          )}

          {stage === "done" && (
            <button
              onClick={runAnalysis}
              className="w-full py-3 bg-background border rounded-lg text-sm font-medium hover:bg-muted transition-colors flex items-center justify-center gap-2"
            >
              <RefreshCcw className="w-4 h-4" />
              Re-analyze Contract
            </button>
          )}
        </CardContent>
      </Card>

      {/* Report */}
      {stage === "done" && file && <AnalysisReport fileName={file.name} />}
    </div>
  )
}

function AnalysisReport({ fileName }: { fileName: string }) {
  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-700">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
            <ScrollText className="w-5 h-5 text-primary" />
          </div>
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-foreground">
              AI Contract Report
            </h2>
            <p className="text-sm text-muted-foreground">{fileName}</p>
          </div>
        </div>
        <button className="px-4 py-2 bg-background border rounded-lg text-sm font-medium hover:bg-muted transition-colors flex items-center gap-2 self-start sm:self-auto">
          <Download className="w-4 h-4" />
          Export Report
        </button>
      </div>

      {/* Executive Summary */}
      <Card className="shadow-sm border-primary/20 bg-primary/5">
        <CardHeader className="flex flex-row items-center gap-2 pb-2">
          <Sparkles className="w-4 h-4 text-primary" />
          <CardTitle className="text-base font-semibold">Executive Summary</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm leading-relaxed text-foreground/90">
            This Master Service Agreement between the buying organization and{" "}
            <span className="font-medium text-foreground">TechCorp Solutions Inc.</span> covers
            enterprise IT hardware procurement valued at approximately{" "}
            <span className="font-medium text-foreground">$4.2M annually</span>. The contract is
            structured as a 3-year term with standard net-45 payment terms. Overall risk exposure
            is <span className="font-medium text-foreground">moderate</span>, driven primarily by
            uncapped liability language and an auto-renewal clause with a narrow opt-out window.
            Lex identified 3 high-priority clauses requiring negotiation before renewal.
          </p>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Commercial Risks */}
        <ReportSection
          icon={AlertTriangle}
          title="Commercial Risks"
          accent="destructive"
        >
          <RiskRow
            level="high"
            title="Uncapped liability clause"
            detail="Section 9.3 does not cap liability for indirect damages, exposing the organization to unlimited financial risk in a dispute."
          />
          <RiskRow
            level="medium"
            title="No price protection clause"
            detail="Vendor may adjust unit pricing at renewal without a cap tied to CPI or a negotiated ceiling."
          />
          <RiskRow
            level="low"
            title="Single-source dependency"
            detail="No secondary supplier named for critical hardware components, increasing continuity risk."
          />
        </ReportSection>

        {/* Payment Terms */}
        <ReportSection icon={Wallet} title="Payment Terms" accent="primary">
          <DataRow label="Payment cycle" value="Net 45 days" />
          <DataRow label="Invoicing frequency" value="Monthly" />
          <DataRow label="Late payment penalty" value="1.5% per month" />
          <DataRow label="Early payment discount" value="2% if paid within 10 days" />
          <DataRow label="Currency" value="USD" />
        </ReportSection>

        {/* Termination Clauses */}
        <ReportSection icon={ShieldCheck} title="Termination Clauses" accent="muted">
          <DataRow label="Termination for convenience" value="90 days written notice" />
          <DataRow label="Termination for cause" value="30 day cure period" />
          <DataRow label="Early termination fee" value="Remaining 6 months of contract value" />
          <p className="text-sm text-muted-foreground leading-relaxed pt-1">
            No mutual termination clause was found for change-of-control events, which is
            non-standard relative to comparable vendor agreements.
          </p>
        </ReportSection>

        {/* Renewal Clauses */}
        <ReportSection icon={CalendarClock} title="Renewal Clauses" accent="muted">
          <DataRow label="Renewal type" value="Automatic (evergreen)" />
          <DataRow label="Renewal term length" value="12 months" />
          <DataRow label="Opt-out notice window" value="60 days before term end" />
          <p className="text-sm text-muted-foreground leading-relaxed pt-1">
            The opt-out window is narrower than the organization's standard 90-day policy —
            recommend flagging this contract 120 days ahead of the next renewal date.
          </p>
        </ReportSection>

        {/* ESG Compliance */}
        <ReportSection icon={Leaf} title="ESG Compliance" accent="primary">
          <div className="flex items-center justify-between mb-1">
            <span className="text-sm font-medium text-muted-foreground">Overall ESG Alignment</span>
            <Badge className="bg-primary text-primary-foreground">B+</Badge>
          </div>
          <DataRow label="Supplier code of conduct" value="Signed (2023)" />
          <DataRow label="Carbon disclosure" value="Reported annually" />
          <DataRow label="Labor practice attestation" value="Not on file" />
          <p className="text-sm text-muted-foreground leading-relaxed pt-1">
            Missing labor practice attestation should be requested before the next renewal cycle
            to maintain supplier scorecard eligibility.
          </p>
        </ReportSection>

        {/* Recommendations */}
        <ReportSection icon={Lightbulb} title="Recommendations" accent="primary">
          <RecommendationRow text="Negotiate a liability cap tied to 12 months of contract value." />
          <RecommendationRow text="Add a CPI-indexed pricing ceiling ahead of the next renewal." />
          <RecommendationRow text="Extend the opt-out notice window to 90 days to match internal policy." />
          <RecommendationRow text="Request updated labor practice attestation from TechCorp Solutions." />
        </ReportSection>
      </div>
    </div>
  )
}

function ReportSection({
  icon: Icon,
  title,
  accent,
  children,
}: {
  icon: React.ElementType
  title: string
  accent: "primary" | "destructive" | "muted"
  children: React.ReactNode
}) {
  const iconColor =
    accent === "destructive"
      ? "text-destructive"
      : accent === "primary"
        ? "text-primary"
        : "text-muted-foreground"
  const iconBg =
    accent === "destructive"
      ? "bg-destructive/10"
      : accent === "primary"
        ? "bg-primary/10"
        : "bg-muted"

  return (
    <Card className="shadow-sm">
      <CardHeader className="flex flex-row items-center gap-2 pb-2">
        <div className={cn("w-7 h-7 rounded-md flex items-center justify-center", iconBg)}>
          <Icon className={cn("w-4 h-4", iconColor)} />
        </div>
        <CardTitle className="text-base font-semibold">{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">{children}</CardContent>
    </Card>
  )
}

function DataRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between text-sm py-1 border-b border-border/50 last:border-0">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium text-foreground text-right">{value}</span>
    </div>
  )
}

function RiskRow({
  level,
  title,
  detail,
}: {
  level: "high" | "medium" | "low"
  title: string
  detail: string
}) {
  const config = {
    high: { label: "High", cls: "bg-destructive text-destructive-foreground" },
    medium: { label: "Medium", cls: "bg-amber-500 text-white" },
    low: { label: "Low", cls: "bg-muted text-muted-foreground" },
  }[level]

  return (
    <div className="flex gap-3 pb-3 border-b border-border/50 last:border-0 last:pb-0">
      <Badge className={cn("shrink-0 h-fit mt-0.5", config.cls)}>{config.label}</Badge>
      <div>
        <p className="text-sm font-medium text-foreground">{title}</p>
        <p className="text-sm text-muted-foreground mt-0.5 leading-relaxed">{detail}</p>
      </div>
    </div>
  )
}

function RecommendationRow({ text }: { text: string }) {
  return (
    <div className="flex gap-2.5 items-start">
      <CheckCircle2 className="w-4 h-4 text-primary shrink-0 mt-0.5" />
      <p className="text-sm text-foreground/90 leading-relaxed">{text}</p>
    </div>
  )
}
