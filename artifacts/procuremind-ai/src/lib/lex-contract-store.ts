export const LEX_CONTRACT_STORAGE_KEY = "lex-contract-file"

export type StoredContractFile = {
  name: string
  size: number
  type: string
  /** Full plain-text content extracted from the uploaded document. */
  text: string
}

export function readStoredContractFile(): StoredContractFile | null {
  try {
    const raw = sessionStorage.getItem(LEX_CONTRACT_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as StoredContractFile
    // Guard: reject any stored object that is missing extracted text —
    // this catches stale sessions from before the text-extraction refactor.
    if (!parsed.text || parsed.text.trim().length === 0) return null
    return parsed
  } catch {
    return null
  }
}
