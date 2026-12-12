const NETWORK_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
])
const OUTAGE_NAMES = new Set([
  'TimeoutError',
  'RequestTimeout',
  'RequestTimeoutException',
  'NetworkingError',
  'ServiceUnavailable',
  'SlowDown',
  'InternalError',
])

export const isS3Outage = (error: unknown): boolean => {
  const e = error as {
    name?: string
    code?: string
    $metadata?: { httpStatusCode?: number }
  } | null
  const status = e?.$metadata?.httpStatusCode
  if (status !== undefined) return status >= 500 || status === 429
  return OUTAGE_NAMES.has(e?.name ?? '') || NETWORK_CODES.has(e?.code ?? '')
}
