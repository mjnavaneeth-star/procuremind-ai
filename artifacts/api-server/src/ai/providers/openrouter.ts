/**
 * OpenRouterProvider — calls OpenRouter's OpenAI-compatible chat completions API.
 *
 * OpenRouter is a multi-model gateway, enabling access to GPT-4o, Claude,
 * Gemini, Llama, and many others through a single endpoint.
 *
 * Default model: openai/gpt-4o-mini (reliable JSON, low cost, widely available).
 * Override: set OPENROUTER_MODEL env var, e.g. "anthropic/claude-haiku-4-5".
 *
 * Structured output strategy:
 *   response_format: { type: "json_object" } ensures valid JSON output.
 *   The full JSON schema is embedded in the system instruction so the model
 *   produces a correctly shaped object.
 *
 * Timeout: 90 s per attempt via AbortController.
 * Rate-limit detection: reads Retry-After header and response body.
 */

import type { AIProvider, AIProviderResult, AIRequest } from "../types.js"
import { ProviderError } from "../errors.js"

const DEFAULT_MODEL = "openai/gpt-4o-mini"
const API_BASE = "https://openrouter.ai/api/v1"
const PROVIDER_TIMEOUT_MS = 90_000

// ─────────────────────────────────────────────────────────────────────────────
// Schema embedding helper
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Appends a JSON schema requirement to the system instruction.
 * Placed at the end so it does not override the persona/instruction content.
 */
function buildSystemInstruction(instruction: string, schema: object): string {
  return (
    instruction.trimEnd() +
    "\n\n---\n\n" +
    "OUTPUT FORMAT REQUIREMENT\n" +
    "=========================\n" +
    "Respond with ONLY a valid JSON object. " +
    "Do not include markdown code fences, prose, or any content outside the JSON.\n\n" +
    "Your response MUST exactly conform to this JSON Schema:\n\n" +
    JSON.stringify(schema, null, 2)
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// OpenRouter response shapes
// ─────────────────────────────────────────────────────────────────────────────

interface OpenRouterChoice {
  message?: { content?: string | null }
  finish_reason?: string
}

interface OpenRouterUsage {
  prompt_tokens?: number
  completion_tokens?: number
  total_tokens?: number
}

interface OpenRouterResponse {
  choices?: OpenRouterChoice[]
  usage?: OpenRouterUsage
  model?: string
  error?: { message?: string; code?: number | string; type?: string }
}

// ─────────────────────────────────────────────────────────────────────────────
// Retry-After extraction
// ─────────────────────────────────────────────────────────────────────────────

function parseRetryAfterSeconds(headers: Headers): number | undefined {
  // Standard HTTP header: value is seconds as an integer
  for (const name of ["retry-after", "x-ratelimit-reset-requests", "x-ratelimit-reset"]) {
    const val = headers.get(name)
    if (val) {
      const secs = parseInt(val, 10)
      if (!isNaN(secs) && secs > 0) return secs
    }
  }
  return undefined
}

// ─────────────────────────────────────────────────────────────────────────────
// OpenRouterProvider
// ─────────────────────────────────────────────────────────────────────────────

export class OpenRouterProvider implements AIProvider {
  readonly name = "openrouter"

  private readonly apiKey: string
  private readonly model: string

  constructor(apiKey: string) {
    this.apiKey = apiKey
    this.model = process.env["OPENROUTER_MODEL"] ?? DEFAULT_MODEL
  }

  async generate(request: AIRequest): Promise<AIProviderResult> {
    const controller = new AbortController()
    const timeoutId = setTimeout(
      () => controller.abort(new Error(`OpenRouter timed out after ${PROVIDER_TIMEOUT_MS / 1000}s`)),
      PROVIDER_TIMEOUT_MS,
    )

    try {
      const systemContent = buildSystemInstruction(
        request.systemInstruction,
        request.responseSchema,
      )

      const res = await fetch(`${API_BASE}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
          // OpenRouter uses these headers to attribute usage and display app context
          "HTTP-Referer": "https://procuremind.ai",
          "X-Title": "ProcureMind AI",
        },
        body: JSON.stringify({
          model: this.model,
          messages: [
            { role: "system", content: systemContent },
            { role: "user", content: request.userPrompt },
          ],
          // json_object mode guarantees a parseable JSON response.
          // The schema is enforced via the system instruction above.
          response_format: { type: "json_object" },
          max_tokens: request.maxOutputTokens,
        }),
        signal: controller.signal,
      })

      clearTimeout(timeoutId)

      const body = (await res.json()) as OpenRouterResponse

      if (!res.ok) {
        const message =
          body.error?.message ?? `OpenRouter returned HTTP ${res.status}`
        const retryAfterSeconds =
          res.status === 429 ? parseRetryAfterSeconds(res.headers) : undefined
        // 429 and 5xx are transient; 400/401/403 are configuration errors.
        const isTransient = res.status === 429 || res.status >= 500 || res.status === 408
        throw new ProviderError(message, this.name, res.status, isTransient, retryAfterSeconds)
      }

      const text = body.choices?.[0]?.message?.content ?? ""
      if (!text) {
        throw new ProviderError(
          `OpenRouter returned empty content (finish_reason=${body.choices?.[0]?.finish_reason ?? "unknown"})`,
          this.name,
          500,
          /* isTransient */ true,
        )
      }

      return {
        text,
        model: body.model ?? this.model,
        usage: {
          promptTokens: body.usage?.prompt_tokens,
          completionTokens: body.usage?.completion_tokens,
          totalTokens: body.usage?.total_tokens,
        },
      }
    } catch (err) {
      clearTimeout(timeoutId)

      if (err instanceof ProviderError) throw err

      // AbortController fired → timeout
      if (err instanceof Error && err.name === "AbortError") {
        throw new ProviderError(
          `OpenRouter timed out after ${PROVIDER_TIMEOUT_MS / 1000}s`,
          this.name,
          408,
          /* isTransient */ true,
        )
      }

      // Network / DNS / TLS error — no HTTP response
      const msg = err instanceof Error ? err.message : String(err)
      throw new ProviderError(msg, this.name, 0, /* isTransient */ true)
    }
  }
}
