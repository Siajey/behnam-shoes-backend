import { normalizePersianLetters, toLatinDigits } from '@common/util'

import { InvalidBlogPostError } from '../errors'

const SLUG = /^[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u

export const isValidSlug = (slug: string): boolean =>
  slug.length >= 1 && slug.length <= 120 && SLUG.test(slug)

export function slugify(title: string): string {
  return toLatinDigits(normalizePersianLetters(title.trim()))
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120)
    .replace(/-+$/g, '')
}

export function makeExcerpt(plainText: string, max = 200): string {
  const text = plainText.replace(/\s+/g, ' ').trim()
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  const lastSpace = cut.lastIndexOf(' ')
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`
}

export function estimateReadingMinutes(plainText: string): number {
  const words = plainText.split(/\s+/).filter(Boolean).length
  return Math.max(1, Math.ceil(words / 200))
}

export function cleanList(
  values: readonly string[],
  maxItems: number,
  maxLength: number,
  reason: string,
): string[] {
  const seen = new Set<string>()
  for (const value of values) {
    const cleaned = normalizePersianLetters(value.trim().replace(/\s+/g, ' '))
    if (cleaned.length === 0) continue
    if (cleaned.length > maxLength) throw new InvalidBlogPostError(reason)
    seen.add(cleaned)
  }
  if (seen.size > maxItems) throw new InvalidBlogPostError(reason)
  return [...seen]
}
