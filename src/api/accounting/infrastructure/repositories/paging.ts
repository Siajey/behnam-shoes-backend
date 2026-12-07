import {PageQuery} from '@api/accounting/domain'

export const offsetOf = (q: PageQuery): number => (q.page - 1) * q.pageSize

export const isUniqueViolation = (error: unknown): boolean => {
    const e = error as { code?: string; cause?: { code?: string } } | null
    return e?.code === '23505' || e?.cause?.code === '23505'
}
