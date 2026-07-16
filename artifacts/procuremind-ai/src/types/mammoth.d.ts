/**
 * Minimal type declaration for mammoth (no @types/mammoth on npm).
 * Only the browser-compatible extractRawText API is declared here.
 */
declare module "mammoth" {
  export interface ExtractionResult {
    value: string
    messages: Array<{ type: string; message: string }>
  }
  export function extractRawText(options: {
    arrayBuffer: ArrayBuffer
  }): Promise<ExtractionResult>
}
