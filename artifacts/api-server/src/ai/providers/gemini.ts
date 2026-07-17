/**
 * GeminiProvider — wraps @google/genai for use in the AI provider abstraction.
 *
 * Advantages over OpenRouter/Groq:
 *   • Native responseSchema enforcement → guaranteed schema-compliant JSON output.
 *   • No need to embed the schema in the system instruction (lower token overhead).
 *
 * Model: gemini-3-flash-preview (the only model confirmed to work on this key).
 * Override: set GEMINI_MODEL env var.
 *
 * Timeout: 90 s per attempt via Promise.race (AbortController not exposed by SDK).
 */

import { GoogleGenAI } from "@google/genai"
import type { AIProvider, AIProviderResult, AIRequest } from "../types.js"
import { ProviderError } from "../errors.js"

const DEFAULT_MODEL = "gemini-3-flash-preview"
const PROVIDER_TIMEOUT_MS = 90_000

// ─────────────────────────────────────────────────────────────────────────────
// Gemini-specific error parsing
// (Previously duplicated in both route files — now lives here exclusively.)
// ─────────────────────────────────────────────────────────────────────────────

interface GeminiErrorBody {
  error?: {
    code?: number
    message?: string
    status?: string
    // Gemini includes a RetryInfo entry when rate-limited
    details?: Array<{ "@type"?: string; retryDelay?: string }>
  }
}

function parseGeminiApiError(err: unknown): {
  httpStatus: number
  geminiCode: number | undefined
  geminiStatus: string | undefined
  message: string
  retryAfterSeconds: number | undefined
} {
  const raw = err instanceof Error ? err.message : String(err)
  let httpStatus = 500
  let geminiCode: number | undefined
  let geminiStatus: string | undefined
  let message = raw
  let retryAfterSeconds: number | undefined

  // @google/genai's ApiError serialises the HTTP response body as the error
  // message string — try to pull structured fields out of it.
  try {
    const body = JSON.parse(raw) as GeminiErrorBody
    if (body.error) {
      geminiCode = body.error.code
      geminiStatus = body.error.status
      message = body.error.message ?? raw
      if (geminiCode) httpStatus = geminiCode

      // Extract the delay from RetryInfo detail
      const retryInfo = body.error.details?.find((d) => d.retryDelay)
      if (retryInfo?.retryDelay) {
        const match = retryInfo.retryDelay.match(/^([\d.]+)s?$/)
        if (match) retryAfterSeconds = Math.ceil(parseFloat(match[1]))
      }
    }
  } catch {
    // Not a JSON error body — raw message is already captured above
  }

  return { httpStatus, geminiCode, geminiStatus, message, retryAfterSeconds }
}

// ─────────────────────────────────────────────────────────────────────────────
// GeminiProvider
// ─────────────────────────────────────────────────────────────────────────────

export class GeminiProvider implements AIProvider {
  readonly name = "gemini"

  private readonly ai: GoogleGenAI
  private readonly model: string

  constructor(apiKey: string) {
    this.ai = new GoogleGenAI({ apiKey })
    this.model = process.env["GEMINI_MODEL"] ?? DEFAULT_MODEL
  }

  async generate(request: AIRequest): Promise<AIProviderResult> {
    // Race the Gemini SDK call against a hard timeout.
    // @google/genai does not expose AbortController on generateContent,
    // so Promise.race is used as a safety net against hung connections.
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(
        () =>
          reject(
            new Error(`Gemini timed out after ${PROVIDER_TIMEOUT_MS / 1000}s`),
          ),
        PROVIDER_TIMEOUT_MS,
      ),
    )

    type GeminiResult = Awaited<ReturnType<typeof this.ai.models.generateContent>>
    let geminiResponse: GeminiResult

    try {
      geminiResponse = await Promise.race([
        this.ai.models.generateContent({
          model: this.model,
          contents: [{ role: "user", parts: [{ text: request.userPrompt }] }],
          config: {
            systemInstruction: request.systemInstruction,
            // Native schema enforcement — no prompt embedding needed.
            responseMimeType: "application/json",
            responseSchema: request.responseSchema,
            maxOutputTokens: request.maxOutputTokens,
          },
        }),
        timeoutPromise,
      ]) as GeminiResult
    } catch (err) {
      const isTimeout =
        err instanceof Error &&
        err.message.startsWith(`Gemini timed out`)

      if (isTimeout) {
        throw new ProviderError(
          (err as Error).message,
          this.name,
          408,
          /* isTransient */ true,
        )
      }

      const { httpStatus, message, retryAfterSeconds } = parseGeminiApiError(err)
      // 429 and 5xx are transient; 400/401/403 are not.
      const isTransient = httpStatus === 429 || httpStatus >= 500 || httpStatus === 408
      throw new ProviderError(message, this.name, httpStatus, isTransient, retryAfterSeconds)
    }

    // Treat an empty/null text response as a transient failure so the factory
    // can attempt the next provider.
    const text = geminiResponse.text
    if (!text) {
      const finishReason = geminiResponse.candidates?.[0]?.finishReason ?? "unknown"
      throw new ProviderError(
        `Gemini returned an empty response (finishReason=${finishReason})`,
        this.name,
        500,
        /* isTransient */ true,
      )
    }

    const usage = geminiResponse.usageMetadata
    return {
      text,
      model: this.model,
      usage: {
        promptTokens: usage?.promptTokenCount,
        completionTokens: usage?.candidatesTokenCount,
        totalTokens: usage?.totalTokenCount,
      },
    }
  }
}
