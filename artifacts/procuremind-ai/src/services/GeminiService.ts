/**
 * GeminiService
 * ---------------------------------------------------------------------------
 * Service layer for AI-powered contract analysis backed by the Google Gemini
 * API (via the project's own API server at /api/analyze-contract).
 *
 * Architecture notes:
 * - The API server reads GEMINI_API_KEY from its environment (Replit Secret)
 *   and calls Gemini with a structured JSON output schema. The key never
 *   touches the browser bundle.
 * - `analyzeContract` is the single entry point the UI calls. Pass the full
 *   extracted text of the uploaded contract as `documentText`.
 * - On any non-2xx response the method throws a richly-detailed Error so the
 *   UI can surface the exact failure stage rather than a generic message.
 * - In development the server embeds a `detail` object in error responses;
 *   the service formats that into the thrown message so it appears both in
 *   the UI and in browser devtools without opening server logs.
 */

import type { ContractAnalysisReport } from "@/types/contract-analysis"

// Shape of the `detail` block the server includes in dev-mode error responses
interface ServerErrorDetail {
  stage?: string
  message?: string
  geminiCode?: number
  geminiStatus?: string
  rawTextLength?: number
  rawTextPreview?: string
  promptLength?: number
  documentTextLength?: number
  safeTextLength?: number
}

interface ServerErrorBody {
  error?: string
  detail?: ServerErrorDetail
}

/** Request timeout in milliseconds.  Gemini can be slow on large documents. */
const REQUEST_TIMEOUT_MS = 90_000

class GeminiServiceImpl {
  /**
   * Sends `documentText` to the Gemini-backed API endpoint and returns a
   * structured `ContractAnalysisReport`.
   *
   * Throws a descriptive Error on any failure.  In development the error
   * message includes the pipeline stage, Gemini error detail, and a preview
   * of the raw AI response so failures are diagnosable without server logs.
   */
  async analyzeContract(documentText: string): Promise<ContractAnalysisReport> {
    // ── Request preparation ─────────────────────────────────────────────────
    const bodyText = JSON.stringify({ documentText })
    const bodyBytes = new TextEncoder().encode(bodyText).length

    console.info(
      `[Lex/GeminiService] analyzeContract — documentText: ${documentText.length} chars` +
        ` | request body: ${bodyBytes.toLocaleString()} bytes`
    )

    // ── Timeout ─────────────────────────────────────────────────────────────
    const controller = new AbortController()
    const timeoutHandle = setTimeout(() => {
      console.warn(
        `[Lex/GeminiService] Request timeout after ${REQUEST_TIMEOUT_MS / 1000}s — aborting`
      )
      controller.abort()
    }, REQUEST_TIMEOUT_MS)

    // ── Fetch ───────────────────────────────────────────────────────────────
    let response: Response
    try {
      response = await fetch("/api/analyze-contract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: bodyText,
        signal: controller.signal,
      })
    } catch (fetchErr) {
      clearTimeout(timeoutHandle)
      if (fetchErr instanceof Error && fetchErr.name === "AbortError") {
        const msg =
          `Analysis timed out after ${REQUEST_TIMEOUT_MS / 1000} seconds. ` +
          "The document may be too large or the AI service is slow. Please try again."
        console.error("[Lex/GeminiService] Fetch aborted (timeout)", { documentTextLength: documentText.length })
        throw new Error(msg)
      }
      console.error("[Lex/GeminiService] Fetch threw a network error", { fetchErr })
      throw fetchErr
    } finally {
      clearTimeout(timeoutHandle)
    }

    // ── Error response handling ─────────────────────────────────────────────
    if (!response.ok) {
      let errorBody: ServerErrorBody = {}
      let rawErrorText = ""

      try {
        rawErrorText = await response.text()
        errorBody = JSON.parse(rawErrorText) as ServerErrorBody
      } catch {
        // keep rawErrorText as-is if it wasn't JSON
      }

      console.error("[Lex/GeminiService] Server returned error response", {
        status: response.status,
        statusText: response.statusText,
        errorBody,
      })

      // Build a message that includes every diagnostic detail available.
      // The `detail` block is only present in development builds.
      const parts: string[] = []

      const topLevel = errorBody.error ?? `HTTP ${response.status} ${response.statusText}`
      parts.push(topLevel)

      const d = errorBody.detail
      if (d) {
        if (d.stage)   parts.push(`Stage: ${d.stage}`)
        if (d.message && d.message !== topLevel) parts.push(`Cause: ${d.message}`)
        if (d.geminiCode)   parts.push(`Gemini code: ${d.geminiCode} (${d.geminiStatus ?? ""})`)
        if (d.promptLength) parts.push(`Prompt size: ${d.promptLength.toLocaleString()} chars`)
        if (d.documentTextLength) parts.push(`Document text: ${d.documentTextLength.toLocaleString()} chars`)
        if (d.rawTextPreview) parts.push(`AI response preview:\n${d.rawTextPreview}`)
      }

      throw new Error(parts.join("\n"))
    }

    // ── Success response parsing ────────────────────────────────────────────
    let report: ContractAnalysisReport
    try {
      report = (await response.json()) as ContractAnalysisReport
    } catch (parseErr) {
      const msg = parseErr instanceof Error ? parseErr.message : String(parseErr)
      console.error("[Lex/GeminiService] Failed to parse successful API response as JSON", { parseErr })
      throw new Error(`Server returned a successful response but it was not valid JSON: ${msg}`)
    }

    console.info("[Lex/GeminiService] analyzeContract succeeded", {
      riskScore: report.riskScore?.score,
      riskLevel: report.riskScore?.level,
      breakdownCount: report.riskScore?.breakdown?.length,
    })

    return report
  }
}

export const GeminiService = new GeminiServiceImpl()
