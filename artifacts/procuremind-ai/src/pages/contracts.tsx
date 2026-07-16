import * as React from "react"
import { useLocation } from "wouter"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import {
  UploadCloud,
  File as FileIcon,
  X,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  FileText,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { LEX_CONTRACT_STORAGE_KEY, type StoredContractFile } from "@/lib/lex-contract-store"
import { extractTextFromFile, type ExtractionResult } from "@/lib/extract-contract-text"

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

function formatChars(n: number) {
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n)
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
  const [, navigate] = useLocation()

  // File metadata — shown in the UI card
  const [file, setFile] = React.useState<StoredContractFile | null>(null)

  // Drag state
  const [isDragging, setIsDragging] = React.useState(false)

  // Upload/type validation error
  const [error, setError] = React.useState<string | null>(null)

  // Text extraction state
  const [extracting, setExtracting] = React.useState(false)
  const [extraction, setExtraction] = React.useState<ExtractionResult | null>(null)
  const [extractionError, setExtractionError] = React.useState<string | null>(null)

  const inputRef = React.useRef<HTMLInputElement>(null)

  // ---------------------------------------------------------------------------
  // File selection
  // ---------------------------------------------------------------------------

  const handleFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return
    const candidate = fileList[0]

    if (!isAcceptedFile(candidate)) {
      setError("Unsupported file type. Please upload a PDF or DOCX contract.")
      return
    }

    // Reset all state for fresh file
    setError(null)
    setExtraction(null)
    setExtractionError(null)

    // Store display metadata (without text yet)
    setFile({
      name: candidate.name,
      size: candidate.size,
      type:
        candidate.type ||
        (candidate.name.toLowerCase().endsWith(".pdf")
          ? "application/pdf"
          : "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
      text: "", // populated after extraction
    })

    // Begin client-side text extraction
    setExtracting(true)
    extractTextFromFile(candidate)
      .then((result) => {
        setExtraction(result)
        setExtracting(false)
      })
      .catch((err: unknown) => {
        setExtractionError(
          err instanceof Error ? err.message : "Could not read document content."
        )
        setExtracting(false)
      })
  }

  const onDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setIsDragging(false)
    handleFiles(e.dataTransfer.files)
  }

  const removeFile = () => {
    setFile(null)
    setExtraction(null)
    setExtractionError(null)
    setExtracting(false)
    setError(null)
    if (inputRef.current) inputRef.current.value = ""
  }

  // ---------------------------------------------------------------------------
  // Navigate to report — stores extracted text in sessionStorage
  // ---------------------------------------------------------------------------

  const goToAnalysis = () => {
    if (!file || !extraction) return
    const stored: StoredContractFile = { ...file, text: extraction.text }
    sessionStorage.setItem(LEX_CONTRACT_STORAGE_KEY, JSON.stringify(stored))
    navigate("/contracts/report")
  }

  const fileExt = file?.name.split(".").pop()?.toUpperCase() ?? ""

  // Analyze button is enabled only once extraction has succeeded
  const canAnalyze = !!file && !!extraction && !extracting && !extractionError

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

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

          {/* Drop zone — hidden once a file is selected */}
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
                Supports PDF and DOCX files up to 25 MB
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

          {/* Validation error */}
          {error && (
            <div className="flex items-center gap-2 text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-lg px-4 py-3">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {error}
            </div>
          )}

          {/* File card */}
          {file && (
            <div className="rounded-xl border bg-muted/30 p-5 flex items-start gap-4 animate-in fade-in slide-in-from-bottom-2 duration-500">
              <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                <FileIcon className="w-6 h-6 text-primary" />
              </div>
              <div className="flex-1 min-w-0 space-y-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="font-medium text-foreground truncate">{file.name}</p>
                  <Badge variant="outline" className="text-[10px] font-bold">
                    {fileExt}
                  </Badge>
                </div>
                <div className="flex items-center gap-4 text-sm text-muted-foreground">
                  <span>{formatBytes(file.size)}</span>
                  <span className="w-1 h-1 rounded-full bg-muted-foreground/40" />
                  {/* Extraction status */}
                  {extracting && (
                    <span className="flex items-center gap-1.5 text-primary font-medium">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Reading document…
                    </span>
                  )}
                  {!extracting && extraction && !extractionError && (
                    <span className="flex items-center gap-1.5 text-primary font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {formatChars(extraction.charCount)} chars extracted
                      {extraction.pageCount !== undefined && ` · ${extraction.pageCount} pages`}
                    </span>
                  )}
                  {!extracting && extractionError && (
                    <span className="flex items-center gap-1.5 text-destructive font-medium">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      Extraction failed
                    </span>
                  )}
                </div>

                {/* Truncation warning */}
                {extraction?.truncated && (
                  <p className="text-xs text-amber-600 dark:text-amber-400 flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3 shrink-0" />
                    Large document — first 400,000 characters will be sent to Gemini
                  </p>
                )}

                {/* Extraction error detail */}
                {extractionError && (
                  <p className="text-xs text-destructive">{extractionError}</p>
                )}
              </div>
              <button
                onClick={removeFile}
                className="text-muted-foreground hover:text-foreground transition-colors p-1 rounded-md hover:bg-muted"
                aria-label="Remove file"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Analyze button — gated on successful extraction */}
          {file && (
            <button
              onClick={goToAnalysis}
              disabled={!canAnalyze}
              className={cn(
                "w-full py-4 rounded-xl text-base font-semibold transition-all flex items-center justify-center gap-2",
                canAnalyze
                  ? "bg-primary text-primary-foreground hover:bg-primary/90 shadow-md hover:shadow-lg"
                  : "bg-muted text-muted-foreground cursor-not-allowed"
              )}
            >
              {extracting ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  Extracting document text…
                </>
              ) : extractionError ? (
                <>
                  <AlertTriangle className="w-5 h-5" />
                  Cannot analyze — extraction failed
                </>
              ) : canAnalyze ? (
                <>
                  <Sparkles className="w-5 h-5" />
                  Analyze Contract
                </>
              ) : (
                <>
                  <FileText className="w-5 h-5" />
                  Waiting for extraction…
                </>
              )}
            </button>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
