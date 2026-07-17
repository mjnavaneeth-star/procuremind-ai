/**
 * PulseService
 * ---------------------------------------------------------------------------
 * Service layer for AI-powered procurement performance insights backed by the
 * project's own API server at /api/pulse-insights (which calls the AI server-side).
 *
 * Architecture mirrors AtlasService.ts exactly:
 * - AI API keys stay server-only. They never touch the browser bundle.
 * - generateInsights() is the single entry point. Pass the computed PulseMetrics.
 * - Throws `RateLimitError` (re-exported from GeminiService) on HTTP 429.
 * - On other non-2xx responses throws a plain Error with rich dev diagnostics.
 */

import type { PulseInsights, PulseMetrics } from "@/types/pulse"
import { RateLimitError } from "@/services/GeminiService"

// Re-export so page components only need one import for Pulse error handling.
export { RateLimitError }

// ---------------------------------------------------------------------------
// Internal error response types
// ---------------------------------------------------------------------------

interface ServerErrorDetail {
  stage?: string
  message?: string
  geminiCode?: number
  geminiStatus?: string
  promptLength?: number
}

interface ServerErrorBody {
  error?: string
  retryAfterSeconds?: number
  detail?: ServerErrorDetail
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Request timeout: 90 seconds — generous window for AI narrative generation. */
const REQUEST_TIMEOUT_MS = 90_000

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------

class PulseServiceImpl {
  /**
   * Sends a compact KPI snapshot to the Pulse insights API endpoint and
   * returns a structured `PulseInsights` executive narrative.
   *
   * Throws `RateLimitError` on HTTP 429 (carries `retryAfterSeconds`).
   * Throws `Error` for all other failures with dev-mode diagnostic detail.
   */
  async generateInsights(metrics: PulseMetrics): Promise<PulseInsights> {
    // ── Build compact KPI snapshot for the prompt ─────────────────────────
    const snapshot = {
      currentYear: metrics.currentYear,
      previousYear: metrics.previousYear,
      hasYoY: metrics.hasYoY,
      totalSpend: {
        current: metrics.totalSpend.current,
        previous: metrics.totalSpend.previous,
        changePercent: metrics.totalSpend.changePercent,
      },
      costSavings: { current: metrics.costSavings.current },
      cycleTimeDays: {
        current: metrics.cycleTimeDays.current,
        previous: metrics.cycleTimeDays.previous,
        changePercent: metrics.cycleTimeDays.changePercent,
      },
      contractCompliance: {
        current: metrics.contractCompliance.current,
        previous: metrics.contractCompliance.previous,
        changePercent: metrics.contractCompliance.changePercent,
      },
      maverickSpend: {
        current: metrics.maverickSpend.current,
        previous: metrics.maverickSpend.previous,
        changePercent: metrics.maverickSpend.changePercent,
      },
      activeSuppliers: { current: metrics.activeSuppliers.current },
      healthScore: metrics.healthScore,
      topCategories: metrics.byCategory.slice(0, 5).map((c) => ({
        name: c.name,
        amount: c.amount,
        share: c.share,
      })),
      topSuppliers: metrics.topSuppliers.slice(0, 5).map((s) => ({
        name: s.name,
        amount: s.amount,
        share: s.share,
        yoyChangePercent: s.yoyChangePercent,
      })),
      topRegions: metrics.byRegion.slice(0, 5).map((r) => ({
        name: r.name,
        amount: r.amount,
        share: r.share,
      })),
    }

    const bodyText = JSON.stringify({ snapshot })
    const bodyBytes = new TextEncoder().encode(bodyText).length

    console.info(
      `[Pulse/PulseService] generateInsights — snapshot body: ${bodyBytes.toLocaleString()} bytes` +
        ` | currentYear: ${metrics.currentYear} | hasYoY: ${metrics.hasYoY}`
    )

    // ── Timeout ────────────────────────────────────────────────────────────
    const controller = new AbortController()
    const timeoutHandle = setTimeout(() => {
      console.warn(
        `[Pulse/PulseService] Request timeout after ${REQUEST_TIMEOUT_MS / 1000}s — aborting`
      )
      controller.abort()
    }, REQUEST_TIMEOUT_MS)

    // ── Fetch ──────────────────────────────────────────────────────────────
    let response: Response
    try {
      response = await fetch("/api/pulse-insights", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: bodyText,
        signal: controller.signal,
      })
    } catch (fetchErr) {
      clearTimeout(timeoutHandle)
      if (fetchErr instanceof Error && fetchErr.name === "AbortError") {
        const msg =
          `Insights generation timed out after ${REQUEST_TIMEOUT_MS / 1000} seconds. ` +
          "The AI service may be slow. Please try again."
        console.error("[Pulse/PulseService] Fetch aborted (timeout)")
        throw new Error(msg)
      }
      console.error("[Pulse/PulseService] Fetch threw a network error", { fetchErr })
      throw fetchErr
    } finally {
      clearTimeout(timeoutHandle)
    }

    // ── Error response handling ────────────────────────────────────────────
    if (!response.ok) {
      let errorBody: ServerErrorBody = {}
      let rawErrorText = ""

      try {
        rawErrorText = await response.text()
        errorBody = JSON.parse(rawErrorText) as ServerErrorBody
      } catch {
        // keep rawErrorText as-is if body wasn't JSON
      }

      console.error("[Pulse/PulseService] Server returned error response", {
        status: response.status,
        statusText: response.statusText,
        errorBody,
      })

      // 429 — throw typed error so the UI can show the rate-limit countdown
      if (response.status === 429) {
        const retryAfterSeconds = errorBody.retryAfterSeconds ?? null
        const userMessage =
          errorBody.error ?? "AI service rate limit reached — please wait a moment and try again."
        throw new RateLimitError(userMessage, retryAfterSeconds)
      }

      // Other errors — build a rich diagnostic message
      const parts: string[] = []
      const topLevel = errorBody.error ?? `HTTP ${response.status} ${response.statusText}`
      parts.push(topLevel)

      const d = errorBody.detail
      if (d) {
        if (d.stage)        parts.push(`Stage: ${d.stage}`)
        if (d.message && d.message !== topLevel) parts.push(`Cause: ${d.message}`)
        if (d.geminiCode)   parts.push(`AI code: ${d.geminiCode} (${d.geminiStatus ?? ""})`)
        if (d.promptLength) parts.push(`Prompt size: ${d.promptLength.toLocaleString()} chars`)
      }

      throw new Error(parts.join("\n"))
    }

    // ── Success response parsing ───────────────────────────────────────────
    let result: PulseInsights
    try {
      result = (await response.json()) as PulseInsights
    } catch (parseErr) {
      const msg = parseErr instanceof Error ? parseErr.message : String(parseErr)
      console.error(
        "[Pulse/PulseService] Failed to parse successful API response as JSON",
        { parseErr }
      )
      throw new Error(`Server returned a successful response but it was not valid JSON: ${msg}`)
    }

    console.info("[Pulse/PulseService] generateInsights succeeded", {
      hasExecutiveSummary: !!result.executiveSummary,
      improvementsCount: result.improvements?.length,
      risksCount: result.risks?.length,
      actionsCount: result.recommendedActions?.length,
    })

    return result
  }
}

export const PulseService = new PulseServiceImpl()
