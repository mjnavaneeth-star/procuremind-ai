/**
 * Error classes for the AI provider layer.
 *
 * ProviderError        — thrown by individual providers; consumed by the factory.
 * AllProvidersFailedError — thrown by the factory when every provider has failed.
 * NoProvidersAvailableError — thrown when no providers are configured.
 *
 * Routes should catch AllProvidersFailedError and NoProvidersAvailableError.
 * ProviderError is an internal detail of the fallback loop.
 */

// ─────────────────────────────────────────────────────────────────────────────
// ProviderError — internal to the factory
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Thrown by an AIProvider implementation when a call fails.
 *
 * isTransient=true   → the factory will attempt the next configured provider.
 * isTransient=false  → the factory stops immediately (e.g. auth failure).
 *
 * Transient: 429, 408, 5xx, network/timeout.
 * Non-transient: 400, 401, 403.
 */
export class ProviderError extends Error {
  constructor(
    message: string,
    /** Canonical provider name, e.g. "gemini". */
    public readonly providerName: string,
    /**
     * HTTP status code associated with the failure.
     * Use 0 for pure network errors (no HTTP response).
     * Use 408 for timeouts.
     */
    public readonly statusCode: number,
    /** If true, the factory will attempt the next available provider. */
    public readonly isTransient: boolean,
    /** Seconds the caller should wait before retrying, from Retry-After or API body. */
    public readonly retryAfterSeconds?: number,
  ) {
    super(message)
    this.name = "ProviderError"
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// AllProvidersFailedError — thrown by the factory
// ─────────────────────────────────────────────────────────────────────────────

/** Summary of a single provider attempt, attached to AllProvidersFailedError. */
export interface ProviderAttempt {
  provider: string
  error: string
  statusCode?: number
  retryAfterSeconds?: number
}

/**
 * Thrown by AIProviderFactory.generate() when every configured provider fails.
 *
 * Routes should check isAllRateLimited to decide the HTTP status code:
 *   isAllRateLimited === true  → respond 429 with retryAfterSeconds
 *   isAllRateLimited === false → respond 500
 */
export class AllProvidersFailedError extends Error {
  constructor(
    public readonly attempts: ProviderAttempt[],
    /**
     * Maximum retry-after seconds across all rate-limited attempts.
     * Present only when isAllRateLimited is true.
     */
    public readonly retryAfterSeconds?: number,
  ) {
    super(
      `All AI providers failed after ${attempts.length} attempt${attempts.length !== 1 ? "s" : ""}` +
        (attempts.length > 0
          ? ` (${attempts.map((a) => `${a.provider}:${a.statusCode ?? "err"}`).join(", ")})`
          : ""),
    )
    this.name = "AllProvidersFailedError"
  }

  /** True if every attempt ended with a 429 rate-limit response. */
  get isAllRateLimited(): boolean {
    return this.attempts.length > 0 && this.attempts.every((a) => a.statusCode === 429)
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// NoProvidersAvailableError — configuration problem
// ─────────────────────────────────────────────────────────────────────────────

/** Thrown when the factory is called but no providers are configured. */
export class NoProvidersAvailableError extends Error {
  constructor() {
    super(
      "No AI providers are configured. " +
        "Set at least one of: GEMINI_API_KEY, OPENROUTER_API_KEY, GROQ_API_KEY",
    )
    this.name = "NoProvidersAvailableError"
  }
}
