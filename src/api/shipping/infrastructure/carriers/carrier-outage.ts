import { ShippingCarrierError } from '@api/shipping/domain'

export const isCarrierOutage = (error: unknown): boolean =>
  error instanceof ShippingCarrierError &&
  (error.details as { retryable?: boolean }).retryable === true
