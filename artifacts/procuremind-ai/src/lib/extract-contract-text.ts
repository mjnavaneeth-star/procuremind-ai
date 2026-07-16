/**
 * extract-contract-text.ts
 * ---------------------------------------------------------------------------
 * Client-side text extraction for PDF and DOCX contract files.
 *
 * - PDF  → pdfjs-dist (Mozilla PDF.js, runs fully in the browser)
 * - DOCX → mammoth (converts Word XML to plain text, runs fully in the browser)
 *
 * The extracted text is sent to /api/analyze-contract as `documentText`.
 * Nothing here is generated from the filename — this is always raw document
 * content.
 *
 * Large-document handling:
 *   gemini-3-flash-preview has a 1 M token input window. 400,000 characters
 *   is roughly 100k tokens — well within that limit. Documents longer than
 *   400,000 chars are truncated with a notice appended so Gemini knows the
 *   document was cut, and a `truncated` flag is returned to the UI.
 */

import * as pdfjsLib from "pdfjs-dist"
// Vite resolves ?url imports to the final asset URL at build time.
// This correctly sets up the PDF.js Web Worker without CORS issues.
import pdfjsWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url"
import mammoth from "mammoth"

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export interface ExtractionResult {
  /** Full extracted text (may be truncated — check `truncated`). */
  text: string
  /** Character count of the original text before any truncation. */
  charCount: number
  /** Page count (PDF only). */
  pageCount?: number
  /** True when the document exceeded MAX_CHARS and was sliced. */
  truncated: boolean
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** ~100k tokens — safely under the 1M token input limit for gemini-3-flash-preview. */
const MAX_CHARS = 400_000

const TRUNCATION_NOTICE =
  "\n\n[Note: This document exceeds 400,000 characters. " +
  "The analysis covers the first 400,000 characters only.]"

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Extracts plain text from a browser File object (PDF or DOCX).
 * Throws a descriptive Error if the file type is unsupported or extraction
 * fails. Never returns mock or fallback text.
 */
export async function extractTextFromFile(file: File): Promise<ExtractionResult> {
  const lower = file.name.toLowerCase()
  const mime = file.type

  if (lower.endsWith(".pdf") || mime === "application/pdf") {
    return extractFromPDF(file)
  }

  if (
    lower.endsWith(".docx") ||
    mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    return extractFromDOCX(file)
  }

  throw new Error(
    `Unsupported file type "${mime || lower}". Please upload a PDF (.pdf) or Word document (.docx).`
  )
}

// ---------------------------------------------------------------------------
// PDF extraction
// ---------------------------------------------------------------------------

async function extractFromPDF(file: File): Promise<ExtractionResult> {
  const arrayBuffer = await file.arrayBuffer()

  // getDocument accepts a Uint8Array — avoids detached-buffer issues
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) })
  const pdf = await loadingTask.promise

  const pageTexts: string[] = []

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum)
    const content = await page.getTextContent()

    // TextItem has a `str` property; TextMarkedContent does not.
    // Cast through unknown to avoid pdfjs-dist's internal type complexity.
    const pageText = content.items
      .filter((item) => "str" in item)
      .map((item) => (item as unknown as { str: string }).str)
      .join(" ")
      .replace(/\s{2,}/g, " ") // collapse runs of whitespace
      .trim()

    if (pageText.length > 0) {
      pageTexts.push(pageText)
    }
  }

  const fullText = pageTexts.join("\n\n")
  const truncated = fullText.length > MAX_CHARS

  return {
    text: truncated ? fullText.slice(0, MAX_CHARS) + TRUNCATION_NOTICE : fullText,
    charCount: fullText.length,
    pageCount: pdf.numPages,
    truncated,
  }
}

// ---------------------------------------------------------------------------
// DOCX extraction
// ---------------------------------------------------------------------------

async function extractFromDOCX(file: File): Promise<ExtractionResult> {
  const arrayBuffer = await file.arrayBuffer()
  const result = await mammoth.extractRawText({ arrayBuffer })
  const fullText = result.value
  const truncated = fullText.length > MAX_CHARS

  return {
    text: truncated ? fullText.slice(0, MAX_CHARS) + TRUNCATION_NOTICE : fullText,
    charCount: fullText.length,
    truncated,
  }
}
