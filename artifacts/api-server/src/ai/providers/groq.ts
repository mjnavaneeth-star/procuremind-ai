/**
 * GroqProvider — calls Groq's OpenAI-compatible inference API.
 *
 * Groq offers ultra-low-latency inference on open-weight models (Llama, Mixtral, Gemma).
 * It is an excellent fallback when Gemini/OpenRouter are rate-limited or unavailable.
 *
 * Default model: llama-3.3-70b-versatile (large context, strong JSON instruction following).
 * Override: set GROQ_MODEL env var, e.g. "llama-3.1-8b-instant".
 *
 * Structured output strategy:
 *   response_format: { type: "json_object" } ensures valid JSON.
 *   JSON schema is embedded in the system instruction for shape guidance.
 *   temperature is set to 0.1 for maximally deterministic JSON output.
 *
 * Timeout: 90 s per attempt via AbortController.
 * Rate-limit detection: reads standard Retry-After header.
 */

import type { AIProvider, AIProviderResult, AIRequest } from "../types.js"
import { ProviderError } from "../errors.js"

const DEFAULT_MODEL = "llama-3.3-70b-versatile"
const API_BASE = "https://api.groq.com/openai/v1"
const PROVIDER_TIMEOUT_MS = 90_000

// ─────────────────────────────────────────────────────────────────────────────
// Schema embedding helper
// ─────────────────────────────────────────────────────────────────────────────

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
// Groq response shapes (OpenAI-compatible)
// ─────────────────────────────────────────────────────────────────────────────

interface GroqChoice {
  message?: { content?: string | null }
  finish_reason?: string
}

interface GroqUsage {
  prompt_tokens?: number
  completion_tokens?: number
  total_tokens?: number
}

interface GroqResponse {
  choices?: GroqChoice[]
  usage?: GroqUsage
  model?: string
  error?: { message?: string; code?: number | string; type?: string }
}

// ─────────────────────────────────────────────────────────────────────────────
// Retry-After extraction
// ─────────────────────────────────────────────────────────────────────────────

function parseRetryAfterSeconds(headers: Headers): number | undefined {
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
// GroqProvider
// ─────────────────────────────────────────────────────────────────────────────

export class GroqProvider implements AIProvider {
  readonly name = "groq"

  private readonly apiKey: string
  private readonly model: string

  constructor(apiKey: string) {
    this.apiKey = apiKey
    this.model = process.env["GROQ_MODEL"] ?? DEFAULT_MODEL
  }

  async generate(request: AIRequest): Promise<AIProviderResult> {
    const controller = new AbortController()
    const timeoutId = setTimeout(
      () => controller.abort(new Error(`Groq timed out after ${PROVIDER_TIMEOUT_MS / 1000}s`)),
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
          // Low temperature for deterministic, schema-compliant output.
          temperature: 0.1,
        }),
        signal: controller.signal,
      })

      clearTimeout(timeoutId)

      const body = (await res.json()) as GroqResponse

      if (!res.ok) {
        const message =
          body.error?.message ?? `Groq returned HTTP ${res.status}`
        const retryAfterSeconds =
          res.status === 429 ? parseRetryAfterSeconds(res.headers) : undefined
        const isTransient = res.status === 429 || res.status >= 500 || res.status === 408
        throw new ProviderError(message, this.name, res.status, isTransient, retryAfterSeconds)
      }

      const text = body.choices?.[0]?.message?.content ?? ""
      if (!text) {
        throw new ProviderError(
          `Groq returned empty content (finish_reason=${body.choices?.[0]?.finish_reason ?? "unknown"})`,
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
          `Groq timed out after ${PROVIDER_TIMEOUT_MS / 1000}s`,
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
