export const LEX_CONTRACT_STORAGE_KEY = "lex-contract-file"

export type StoredContractFile = {
  name: string
  size: number
  type: string
}

export function readStoredContractFile(): StoredContractFile | null {
  try {
    const raw = sessionStorage.getItem(LEX_CONTRACT_STORAGE_KEY)
    if (!raw) return null
    return JSON.parse(raw) as StoredContractFile
  } catch {
    return null
  }
}
