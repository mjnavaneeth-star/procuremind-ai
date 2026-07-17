/**
 * AtlasService
 * ---------------------------------------------------------------------------
 * Service layer for AI-powered supplier evaluation backed by the project's
 * own API server at /api/assess-suppliers (which calls Gemini server-side).
 *
 * Architecture mirrors GeminiService.ts for contract analysis:
 * - GEMINI_API_KEY stays server-only. It never touches the browser bundle.
 * - assessSuppliers() is the single entry point. Pass the name and full
 *   extracted text of each supplier quotation.
 * - Throws `RateLimitError` (re-exported from GeminiService) on HTTP 429 so
 *   callers can show a retry-with-countdown UI identical to Lex's.
 * - On other non-2xx responses throws a plain Error with rich dev diagnostics.
 */

import type { MarketBriefing, SupplierEvaluationResult } from "@/types/atlas"
import { RateLimitError } from "@/services/GeminiService"

// Re-export so page components only need one import for Atlas error handling.
export { RateLimitError }

// ---------------------------------------------------------------------------
// Market briefing request shape
// ---------------------------------------------------------------------------

export interface MarketBriefingSessionContext {
  recommendedSupplierName: string
  overallScore: number
  savingsVsNextBest: string
  keyFactors: string[]
  negotiationLevers: { lever: string; suggestion: string; priority: string }[]
}

// ---------------------------------------------------------------------------
// Request / response shape
// ---------------------------------------------------------------------------

export interface SupplierInput {
  /** Display name shown in the comparison table and scorecards. */
  name: string
  /** Full extracted text of the supplier's quotation document. */
  quotationText: string
}

// ---------------------------------------------------------------------------
// Internal error response types
// ---------------------------------------------------------------------------

interface ServerErrorDetail {
  stage?: string
  message?: string
  geminiCode?: number
  geminiStatus?: string
  rawTextLength?: number
  rawTextPreview?: string
  promptLength?: number
  supplierCount?: number
}

interface ServerErrorBody {
  error?: string
  retryAfterSeconds?: number
  detail?: ServerErrorDetail
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/**
 * Request timeout in ms. Multi-supplier evaluation prompts are significantly
 * larger than single-contract prompts, so we allow a generous window.
 */
const REQUEST_TIMEOUT_MS = 120_000  // 2 minutes

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------

class AtlasServiceImpl {
  /**
   * Sends supplier quotation texts to the Atlas API endpoint and returns a
   * fully structured `SupplierEvaluationResult`.
   *
   * Throws `RateLimitError` on HTTP 429 (carries `retryAfterSeconds`).
   * Throws `Error` for all other failures with dev-mode diagnostic detail.
   */
  async assessSuppliers(suppliers: SupplierInput[]): Promise<SupplierEvaluationResult> {
    // ── Request preparation ──────────────────────────────────────────────────
    const bodyText = JSON.stringify({ suppliers })
    const bodyBytes = new TextEncoder().encode(bodyText).length
    const totalQuotationChars = suppliers.reduce((sum, s) => sum + s.quotationText.length, 0)

    console.info(
      `[Atlas/AtlasService] assessSuppliers — suppliers: ${suppliers.length}` +
        ` | total quotation chars: ${totalQuotationChars.toLocaleString()}` +
        ` | request body: ${bodyBytes.toLocaleString()} bytes`
    )

    // ── Timeout ──────────────────────────────────────────────────────────────
    const controller = new AbortController()
    const timeoutHandle = setTimeout(() => {
      console.warn(
        `[Atlas/AtlasService] Request timeout after ${REQUEST_TIMEOUT_MS / 1000}s — aborting`
      )
      controller.abort()
    }, REQUEST_TIMEOUT_MS)

    // ── Fetch ────────────────────────────────────────────────────────────────
    let response: Response
    try {
      response = await fetch("/api/assess-suppliers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: bodyText,
        signal: controller.signal,
      })
    } catch (fetchErr) {
      clearTimeout(timeoutHandle)
      if (fetchErr instanceof Error && fetchErr.name === "AbortError") {
        const msg =
          `Assessment timed out after ${REQUEST_TIMEOUT_MS / 1000} seconds. ` +
          "The quotations may be very large or the AI service is slow. Please try again."
        console.error("[Atlas/AtlasService] Fetch aborted (timeout)", {
          supplierCount: suppliers.length,
          totalQuotationChars,
        })
        throw new Error(msg)
      }
      console.error("[Atlas/AtlasService] Fetch threw a network error", { fetchErr })
      throw fetchErr
    } finally {
      clearTimeout(timeoutHandle)
    }

    // ── Error response handling ──────────────────────────────────────────────
    if (!response.ok) {
      let errorBody: ServerErrorBody = {}
      let rawErrorText = ""

      try {
        rawErrorText = await response.text()
        errorBody = JSON.parse(rawErrorText) as ServerErrorBody
      } catch {
        // keep rawErrorText as-is if body wasn't JSON
      }

      console.error("[Atlas/AtlasService] Server returned error response", {
        status: response.status,
        statusText: response.statusText,
        errorBody,
      })

      // 429 — throw typed error so the UI can show the rate-limit countdown
      if (response.status === 429) {
        const retryAfterSeconds = errorBody.retryAfterSeconds ?? null
        const userMessage =
          errorBody.error ?? "Gemini rate limit reached — please wait a moment and try again."
        throw new RateLimitError(userMessage, retryAfterSeconds)
      }

      // Other errors — build a rich diagnostic message
      const parts: string[] = []
      const topLevel = errorBody.error ?? `HTTP ${response.status} ${response.statusText}`
      parts.push(topLevel)

      const d = errorBody.detail
      if (d) {
        if (d.stage)          parts.push(`Stage: ${d.stage}`)
        if (d.message && d.message !== topLevel) parts.push(`Cause: ${d.message}`)
        if (d.geminiCode)     parts.push(`Gemini code: ${d.geminiCode} (${d.geminiStatus ?? ""})`)
        if (d.promptLength)   parts.push(`Prompt size: ${d.promptLength.toLocaleString()} chars`)
        if (d.supplierCount)  parts.push(`Supplier count: ${d.supplierCount}`)
        if (d.rawTextPreview) parts.push(`AI response preview:\n${d.rawTextPreview}`)
      }

      throw new Error(parts.join("\n"))
    }

    // ── Success response parsing ─────────────────────────────────────────────
    let result: SupplierEvaluationResult
    try {
      result = (await response.json()) as SupplierEvaluationResult
    } catch (parseErr) {
      const msg = parseErr instanceof Error ? parseErr.message : String(parseErr)
      console.error(
        "[Atlas/AtlasService] Failed to parse successful API response as JSON",
        { parseErr }
      )
      throw new Error(`Server returned a successful response but it was not valid JSON: ${msg}`)
    }

    console.info("[Atlas/AtlasService] assessSuppliers succeeded", {
      supplierCount:    result.suppliers?.length,
      termCount:        result.comparisonTerms?.length,
      recommendedId:    result.awardRecommendation?.recommendedSupplierId,
    })

    return result
  }

  /**
   * Calls POST /api/market-briefing and returns a live MarketBriefing.
   * Accepts an optional sessionContext to tailor the briefing to an active
   * Atlas sourcing session (recommended supplier, scores, levers).
   *
   * Throws `RateLimitError` on HTTP 429.
   * Throws `Error` for all other failures.
   */
  async generateMarketBriefing(
    category: string,
    sessionContext?: MarketBriefingSessionContext,
  ): Promise<MarketBriefing> {
    const bodyText = JSON.stringify({ category, sessionContext })

    console.info(
      `[Atlas/AtlasService] generateMarketBriefing — category: ${category}` +
        ` | hasSessionContext: ${!!sessionContext}`
    )

    const controller = new AbortController()
    const timeoutHandle = setTimeout(() => {
      console.warn("[Atlas/AtlasService] Market briefing request timed out — aborting")
      controller.abort()
    }, 60_000)

    let response: Response
    try {
      response = await fetch("/api/market-briefing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: bodyText,
        signal: controller.signal,
      })
    } catch (fetchErr) {
      clearTimeout(timeoutHandle)
      if (fetchErr instanceof Error && fetchErr.name === "AbortError") {
        throw new Error("Market briefing timed out after 60 seconds. Please try again.")
      }
      throw fetchErr
    } finally {
      clearTimeout(timeoutHandle)
    }

    if (!response.ok) {
      let errorBody: { error?: string; retryAfterSeconds?: number } = {}
      try { errorBody = await response.json() } catch { /* ignore */ }

      console.error("[Atlas/AtlasService] market-briefing server error", {
        status: response.status,
        errorBody,
      })

      if (response.status === 429) {
        throw new RateLimitError(
          errorBody.error ?? "Rate limit reached — please wait and try again.",
          errorBody.retryAfterSeconds ?? null,
        )
      }

      throw new Error(errorBody.error ?? `HTTP ${response.status} — market briefing failed.`)
    }

    let result: MarketBriefing
    try {
      result = (await response.json()) as MarketBriefing
    } catch (parseErr) {
      const msg = parseErr instanceof Error ? parseErr.message : String(parseErr)
      throw new Error(`Server returned a successful response but it was not valid JSON: ${msg}`)
    }

    console.info("[Atlas/AtlasService] generateMarketBriefing succeeded", {
      category: result.category,
      trend: result.trend,
      trendPercent: result.trendPercent,
    })

    return result
  }
}

export const AtlasService = new AtlasServiceImpl()
