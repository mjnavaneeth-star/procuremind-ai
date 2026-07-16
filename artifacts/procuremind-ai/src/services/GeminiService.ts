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
 *   extracted text of the uploaded contract as `documentText`; a filename is
 *   accepted as a fallback while text extraction is not yet wired in.
 * - On any non-2xx response the method throws, letting the UI surface an
 *   error state rather than silently rendering stale mock data.
 */

import type { ContractAnalysisReport } from "@/types/contract-analysis"

class GeminiServiceImpl {
  /**
   * Sends `documentText` to the Gemini-backed API endpoint and returns a
   * structured `ContractAnalysisReport`. Throws if the server returns an
   * error or if the response cannot be parsed.
   */
  async analyzeContract(documentText: string): Promise<ContractAnalysisReport> {
    const response = await fetch("/api/analyze-contract", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ documentText }),
    })

    if (!response.ok) {
      let message = `Analysis request failed (HTTP ${response.status}).`
      try {
        const body = (await response.json()) as { error?: string }
        if (body.error) message = body.error
      } catch {
        // ignore parse errors on the error body
      }
      throw new Error(message)
    }

    const report = (await response.json()) as ContractAnalysisReport
    return report
  }
}

export const GeminiService = new GeminiServiceImpl()
