const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const encodeKeysetCursor = (at: Date, id: string): string =>
    Buffer.from(`${at.toISOString()}|${id}`).toString('base64url')

export function decodeKeysetCursor(raw: string | undefined): { at: Date; id: string } | null {
    if (!raw) return null
    const [iso, id] = Buffer.from(raw, 'base64url').toString('utf8').split('|')
    const at = new Date(iso ?? '')
    return id && UUID.test(id) && !Number.isNaN(at.getTime()) ? { at, id } : null
}