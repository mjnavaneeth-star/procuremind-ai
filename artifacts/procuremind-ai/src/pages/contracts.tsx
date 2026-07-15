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
} from "lucide-react"
import { cn } from "@/lib/utils"
import { LEX_CONTRACT_STORAGE_KEY, type StoredContractFile } from "@/lib/lex-contract-store"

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
  const [, navigate] = useLocation()
  const [file, setFile] = React.useState<StoredContractFile | null>(null)
  const [isDragging, setIsDragging] = React.useState(false)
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
    setError(null)
    if (inputRef.current) inputRef.current.value = ""
  }

  const goToAnalysis = () => {
    if (!file) return
    sessionStorage.setItem(LEX_CONTRACT_STORAGE_KEY, JSON.stringify(file))
    navigate("/contracts/report")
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
                  <span className="flex items-center gap-1 font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5 text-primary" /> Uploaded successfully
                  </span>
                </div>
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

          {file && (
            <button
              onClick={goToAnalysis}
              className="w-full py-4 bg-primary text-primary-foreground rounded-xl text-base font-semibold hover:bg-primary/90 transition-all shadow-md hover:shadow-lg flex items-center justify-center gap-2"
            >
              <Sparkles className="w-5 h-5" />
              Analyze Contract
            </button>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
