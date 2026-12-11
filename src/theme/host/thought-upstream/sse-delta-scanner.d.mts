export interface SseDeltaScannerResult {
  appended: boolean
  done: boolean
  full: boolean
  error: Error | null
}

export interface SseDeltaScanner {
  acc: string
  sawAngleTag: boolean
  push(chunk: string | Uint8Array | null, isFinalFlush?: boolean): SseDeltaScannerResult
}

export function createSseDeltaScanner(options: { maxBytes: number; maxChars: number }): SseDeltaScanner
