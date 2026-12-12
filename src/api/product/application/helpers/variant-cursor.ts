import { InvalidVariantFieldError, Variant } from '@api/product/domain'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function decodeVariantCursor(
  raw: string | undefined,
): { createdAt: Date; id: string } | null {
  if (!raw) return null
  const [iso, id] = Buffer.from(raw, 'base64url').toString('utf8').split('|')
  const createdAt = new Date(iso ?? '')
  if (!id || !UUID.test(id) || Number.isNaN(createdAt.getTime()))
    throw new InvalidVariantFieldError('nextCursor')
  return { createdAt, id }
}

export function toVariantPage(
  rows: Variant[],
  pageSize: number,
): { variants: Variant[]; nextCursor: string | null } {
  const variants = rows.slice(0, pageSize)
  const last = variants[variants.length - 1]
  const nextCursor =
    rows.length > pageSize && last
      ? Buffer.from(`${last.createdAt.toISOString()}|${last.id}`).toString('base64url')
      : null
  return { variants, nextCursor }
}
