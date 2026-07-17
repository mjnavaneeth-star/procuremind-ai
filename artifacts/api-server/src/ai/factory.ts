/**
 * AIProviderFactory — provider detection, instantiation, and automatic fallback.
 *
 * Behaviour:
 *   1. At startup, reads environment variables to detect configured providers.
 *   2. Builds a priority-ordered list based on AI_PROVIDER_PRIORITY env var
 *      (default: "gemini,openrouter,groq").
 *   3. On each generate() call, tries providers in priority order.
 *   4. On a transient failure (429, timeout, 5xx, network error), logs the
 *      failure and falls back to the next available provider automatically.
 *   5. On a non-transient failure (401, 403, 400), stops immediately.
 *   6. If all providers fail, throws AllProvidersFailedError.
 *
 * Logging:
 *   Every request logs the active provider name and model.
 *   Fallbacks are logged explicitly so operators can track quota pressure.
 *   API keys and sensitive content are never logged.
 *
 * Extension:
 *   Add a new provider by implementing AIProvider and adding it to the
 *   `registry` map below. No other changes required.
 */

import { logger } from "../lib/logger.js"
import type { AIProvider, AIRequest, AIResponse } from "./types.js"
import { GeminiProvider } from "./providers/gemini.js"
import { OpenRouterProvider } from "./providers/openrouter.js"
import { GroqProvider } from "./providers/groq.js"
import {
  ProviderError,
  AllProvidersFailedError,
  NoProvidersAvailableError,
  type ProviderAttempt,
} from "./errors.js"

const DEFAULT_PRIORITY = "gemini,openrouter,groq"

// ─────────────────────────────────────────────────────────────────────────────
// AIProviderFactory
// ─────────────────────────────────────────────────────────────────────────────

class AIProviderFactory {
  private readonly providers: AIProvider[]

  constructor() {
    this.providers = this.detectProviders()

    if (this.providers.length === 0) {
      logger.warn(
        "AI provider factory: no providers configured — all AI requests will fail. " +
          "Set at least one of: GEMINI_API_KEY, OPENROUTER_API_KEY, GROQ_API_KEY",
      )
    } else {
      logger.info(
        {
          providers: this.providers.map((p) => p.name),
          count: this.providers.length,
          priority: process.env["AI_PROVIDER_PRIORITY"] ?? DEFAULT_PRIORITY,
        },
        "AI provider factory initialised",
      )
    }
  }

  // ── Provider detection ────────────────────────────────────────────────────

  private detectProviders(): AIProvider[] {
    const priority = (process.env["AI_PROVIDER_PRIORITY"] ?? DEFAULT_PRIORITY)
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)

    // Registry: provider name → factory function (returns null if key missing)
    const registry: Record<string, () => AIProvider | null> = {
      gemini: () =>
        process.env["GEMINI_API_KEY"]
          ? new GeminiProvider(process.env["GEMINI_API_KEY"]!)
          : null,
      openrouter: () =>
        process.env["OPENROUTER_API_KEY"]
          ? new OpenRouterProvider(process.env["OPENROUTER_API_KEY"]!)
          : null,
      groq: () =>
        process.env["GROQ_API_KEY"]
          ? new GroqProvider(process.env["GROQ_API_KEY"]!)
          : null,
    }

    const providers: AIProvider[] = []
    for (const name of priority) {
      const build = registry[name]
      if (!build) {
        logger.warn({ name }, "AI factory: unrecognised provider name in AI_PROVIDER_PRIORITY — skipping")
        continue
      }
      const provider = build()
      if (provider) {
        providers.push(provider)
      } else {
        logger.debug({ name }, "AI factory: provider skipped — API key not set")
      }
    }

    return providers
  }

  // ── Public surface ────────────────────────────────────────────────────────

  /** Priority-ordered list of configured provider names — useful for request logging. */
  get providerNames(): string[] {
    return this.providers.map((p) => p.name)
  }

  /**
   * Generate a structured AI response using the configured providers.
   *
   * Tries providers in priority order, falling back automatically on transient
   * failures. Throws AllProvidersFailedError if every provider fails.
   */
  async generate(request: AIRequest): Promise<AIResponse> {
    if (this.providers.length === 0) {
      throw new NoProvidersAvailableError()
    }

    const attempts: ProviderAttempt[] = []

    for (let i = 0; i < this.providers.length; i++) {
      const provider = this.providers[i]
      const isFirstAttempt = i === 0
      const remainingAfterThis = this.providers.length - i - 1

      // Log the fallback transition before attempting
      if (!isFirstAttempt) {
        logger.info(
          {
            provider: provider.name,
            attempt: i + 1,
            totalProviders: this.providers.length,
            operation: request.operationName,
            previousFailures: attempts.map((a) => ({
              provider: a.provider,
              status: a.statusCode ?? "network",
            })),
          },
          `AI factory [${request.operationName}] — falling back to provider "${provider.name}"`,
        )
      }

      try {
        const result = await provider.generate(request)

        // Success — log which provider handled it and whether a fallback occurred
        logger.info(
          {
            provider: provider.name,
            model: result.model,
            operation: request.operationName,
            fallbackOccurred: !isFirstAttempt,
            attemptCount: i + 1,
            promptTokens: result.usage?.promptTokens,
            completionTokens: result.usage?.completionTokens,
            totalTokens: result.usage?.totalTokens,
            ...(isFirstAttempt
              ? {}
              : { recoveredFrom: attempts.map((a) => a.provider) }),
          },
          isFirstAttempt
            ? `AI factory [${request.operationName}] — primary provider succeeded`
            : `AI factory [${request.operationName}] — fallback provider "${provider.name}" succeeded`,
        )

        return {
          ...result,
          providerName: provider.name,
          fallbackOccurred: !isFirstAttempt,
          attemptCount: i + 1,
        }
      } catch (err) {
        const attempt: ProviderAttempt =
          err instanceof ProviderError
            ? {
                provider: provider.name,
                error: err.message,
                statusCode: err.statusCode,
                retryAfterSeconds: err.retryAfterSeconds,
              }
            : {
                provider: provider.name,
                error: err instanceof Error ? err.message : String(err),
              }

        attempts.push(attempt)

        const isTransient =
          err instanceof ProviderError ? err.isTransient : true // unknown errors → treat as transient

        logger.warn(
          {
            provider: provider.name,
            statusCode: attempt.statusCode,
            isTransient,
            operation: request.operationName,
            remainingProviders: remainingAfterThis,
          },
          isTransient && remainingAfterThis > 0
            ? `AI factory [${request.operationName}] — provider "${provider.name}" failed (transient), trying next`
            : `AI factory [${request.operationName}] — provider "${provider.name}" failed`,
        )

        if (!isTransient) {
          // Non-transient failure (e.g. 401 auth, 400 bad request):
          // do not try other providers — the error will recur.
          throw new AllProvidersFailedError(attempts)
        }

        // Transient — continue to next provider
      }
    }

    // All providers exhausted — compute the max retry-after across rate-limited attempts
    const rateLimitedAttempts = attempts.filter((a) => a.statusCode === 429)
    const maxRetryAfter =
      rateLimitedAttempts.length > 0
        ? Math.max(...rateLimitedAttempts.map((a) => a.retryAfterSeconds ?? 60))
        : undefined

    throw new AllProvidersFailedError(attempts, maxRetryAfter)
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Singleton — instantiated once at module load.
// Provider detection and startup logging happen here.
// ─────────────────────────────────────────────────────────────────────────────

export const aiFactory = new AIProviderFactory()
