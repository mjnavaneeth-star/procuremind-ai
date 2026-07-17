/**
 * AI Provider abstraction — shared by all ProcureMind AI modules.
 *
 * Lex (Contract Intelligence)  → analyzeContract
 * Atlas (Strategic Sourcing)   → assessSuppliers
 * Pulse (Spend Intelligence)   → (future)
 * Nova (Procurement Copilot)   → (future)
 *
 * Add a new provider by implementing AIProvider and registering it in AIProviderFactory.
 * Add a new AI feature by calling aiFactory.generate() with the appropriate AIRequest.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Token usage
// ─────────────────────────────────────────────────────────────────────────────

export interface AITokenUsage {
  promptTokens?: number
  completionTokens?: number
  totalTokens?: number
}

// ─────────────────────────────────────────────────────────────────────────────
// Request / response contracts
// ─────────────────────────────────────────────────────────────────────────────

/** The normalised request passed to every AI provider. */
export interface AIRequest {
  /**
   * Short label used in log lines, e.g. "analyze-contract", "assess-suppliers".
   * Never contains sensitive content.
   */
  operationName: string

  /** System-level persona and instructions for the model. */
  systemInstruction: string

  /** The user-turn content (document text, prompt, supplier registry, etc.). */
  userPrompt: string

  /**
   * JSON Schema object describing the required response shape.
   * Gemini uses this natively (responseSchema); OpenRouter/Groq providers
   * embed it in the system instruction alongside json_object mode.
   */
  responseSchema: object

  /** Maximum tokens to generate in the completion. */
  maxOutputTokens: number
}

/** Raw result returned by a single provider implementation. */
export interface AIProviderResult {
  /** Raw JSON string as produced by the model. */
  text: string
  /** Actual model identifier used for this call (may differ from the requested model). */
  model: string
  /** Token usage, when reported by the provider. */
  usage?: AITokenUsage
}

/**
 * Enriched result returned from AIProviderFactory.generate().
 * Callers receive the same shape regardless of which provider handled the request.
 */
export interface AIResponse extends AIProviderResult {
  /** Canonical provider name: "gemini" | "openrouter" | "groq". */
  providerName: string
  /** True if a higher-priority provider failed and a fallback provider succeeded. */
  fallbackOccurred: boolean
  /** Total number of provider attempts made, including failed ones. */
  attemptCount: number
}

// ─────────────────────────────────────────────────────────────────────────────
// Provider interface
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Contract every AI provider must satisfy.
 *
 * Implementations MUST throw ProviderError on any failure.
 * The factory interprets ProviderError.isTransient to decide whether to try
 * the next available provider.
 */
export interface AIProvider {
  /** Canonical name, e.g. "gemini". Used in logs and factory configuration. */
  readonly name: string

  /**
   * Execute the AI request and return a raw result.
   *
   * On failure, throw ProviderError — never throw generic errors.
   * isTransient=true  → factory tries the next provider.
   * isTransient=false → factory stops immediately.
   */
  generate(request: AIRequest): Promise<AIProviderResult>
}
