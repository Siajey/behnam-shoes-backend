import {expect} from '@jest/globals'

import {Api, uid} from '../../util/test.util'
import { fakeFileStorage} from '../../util/fake-file-storage'

export const MB = 1024 * 1024
export const HOUR = 3_600_000
export const DAY = 24 * HOUR
export const UPLOAD_URL = '/admin/blog/images/upload-url'
export const CACHE_60 = 'public, max-age=0, s-maxage=60, stale-while-revalidate=120'
export const CACHE_SITEMAP = 'public, max-age=0, s-maxage=300, stale-while-revalidate=600'

export const iso = (ms: number) => new Date(Date.now() + ms).toISOString()
export const words = (n: number, word = 'word') => Array.from({length: n}, () => word).join(' ')

/* Persian text as escapes, so editors cannot mangle it. */
export const FA_GUIDE = '\u0631\u0627\u0647\u0646\u0645\u0627\u06CC \u062E\u0631\u06CC\u062F' // راهنمای خرید
export const FA_GUIDE_SLUG = FA_GUIDE.replace(' ', '-')

export const uploadBlogImage = async (admin: Api, body: {contentType?: string; sizeBytes?: number} = {}) => {
    const payload = {contentType: 'image/webp', sizeBytes: 2048, ...body}
    const res = await admin.post(UPLOAD_URL, payload)
    expect(res.statusCode).toBe(200)
    const target = res.json().data as {key: string; method: string; url: string; headers: Record<string, string>; expiresInSeconds: number; publicUrl: string}
    fakeFileStorage.simulateUpload(target.key, {sizeBytes: payload.sizeBytes, contentType: payload.contentType})
    return target
}

export const postBody = (overrides: Record<string, unknown> = {}) => ({
    title: `Post ${uid()}`,
    contentMarkdown: 'Some words for the body.',
    ...overrides,
})

export const createPost = async (admin: Api, overrides: Record<string, unknown> = {}) => {
    const res = await admin.post('/admin/blog/posts', postBody(overrides))
    expect(res.statusCode).toBe(201)
    return res.json().data
}

export const publishPost = (admin: Api, id: string, publishedAt?: string) =>
    admin.post(`/admin/blog/posts/${id}/publish`, publishedAt ? {publishedAt} : {})

export const publishOk = async (admin: Api, id: string, publishedAt?: string) => {
    const res = await publishPost(admin, id, publishedAt)
    expect(res.statusCode).toBe(200)
    return res.json().data
}

/** Posts are global (the public list shows every published one), so specs delete what they created. */
export const blogTracker = (admin: Api) => {
    const ids: string[] = []
    return {
        create: async (overrides: Record<string, unknown> = {}) => {
            const post = await createPost(admin, overrides)
            ids.push(post.id)
            return post
        },
        /** Creates and publishes (default: one hour ago, so it is visible). */
        published: async (overrides: Record<string, unknown> = {}, publishedAt: string = iso(-HOUR)) => {
            const post = await createPost(admin, overrides)
            ids.push(post.id)
            return publishOk(admin, post.id, publishedAt)
        },
        cleanup: async () => {
            for (const id of ids.splice(0)) await admin.delete(`/admin/blog/posts/${id}`)
        },
    }
}

export const adminPost = async (admin: Api, id: string) => {
    const res = await admin.get(`/admin/blog/posts/${id}`)
    expect(res.statusCode).toBe(200)
    return res.json().data
}

export const publicPosts = async (api: Api, query = '') => {
    const res = await api.get(`/blog/posts${query}`)
    expect(res.statusCode).toBe(200)
    return res.json().data as {items: any[]; nextCursor: string | null}
}

export const previewHtml = async (admin: Api, contentMarkdown: string) => {
    const res = await admin.post('/admin/blog/preview', {contentMarkdown})
    expect(res.statusCode).toBe(200)
    return res.json().data.html as string
}

/** True when a shared cache (CDN) would be allowed to store the response. */
export const isSharedCacheable = (header: unknown): boolean => {
    if (typeof header !== 'string') return false
    const d = Object.fromEntries(header.split(',').map((p) => {
        const [name, value] = p.trim().toLowerCase().split('=')
        return [name, value ?? true]
    }))
    return !!d['public'] && !d['private'] && !d['no-store'] && Number(d['s-maxage'] ?? 0) > 0
}

import MarkdownIt from 'markdown-it'
import sanitizeHtml from 'sanitize-html'

import {IContentRenderer, RenderedContent} from '@api/blog/application'

const ALLOWED_TAGS = [
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'br', 'hr', 'strong', 'em', 'del', 's', 'code', 'pre',
    'blockquote', 'ul', 'ol', 'li', 'a', 'img', 'table', 'thead', 'tbody', 'tr', 'th', 'td',
]
const ALIGN = {'text-align': [/^(left|right|center)$/]}

export class MarkdownItContentRenderer implements IContentRenderer {
    private readonly md = new MarkdownIt({html: false, linkify: true, breaks: false})
    private readonly imageBase: string

    constructor(publicBaseUrl: string) {
        this.imageBase = `${publicBaseUrl.replace(/\/+$/, '')}/`
    }

    render(markdown: string): RenderedContent {
        const tokens = this.md.parse(markdown, {})
        const html = sanitizeHtml(this.md.renderer.render(tokens, this.md.options, {}), this.sanitizeOptions())

        const lines: string[] = []
        const imageKeys = new Set<string>()
        for (const token of tokens) {
            if (token.type !== 'inline' || !token.children) continue

            const parts: string[] = []
            for (const child of token.children) {
                if (child.type === 'text' || child.type === 'code_inline') parts.push(child.content)
                else if (child.type === 'softbreak' || child.type === 'hardbreak') parts.push(' ')
                else if (child.type === 'image') {
                    const src = child.attrGet('src') ?? ''
                    if (typeof src !== "number" && src?.startsWith(this.imageBase)) imageKeys.add(src.slice(this.imageBase.length).split('?')[0])
                }
            }
            lines.push(parts.join(''))
        }

        return {html, plainText: lines.join('\n'), imageKeys: [...imageKeys]}
    }

    private sanitizeOptions(): sanitizeHtml.IOptions {
        return {
            allowedTags: ALLOWED_TAGS,
            allowedAttributes: {
                a: ['href', 'title', 'rel', 'target'],
                img: ['src', 'alt', 'title', 'loading'],
                code: ['class'],
                th: ['style'],
                td: ['style'],
                ol: ['start'],
            },
            allowedClasses: {code: ['language-*']},
            allowedStyles: {th: ALIGN, td: ALIGN},
            allowedSchemes: ['http', 'https', 'mailto'], // no javascript: or data:
            allowProtocolRelative: false,
            transformTags: {
                a: (tagName, attribs) => ({
                    tagName,
                    attribs: {
                        ...attribs,
                        rel: 'noopener noreferrer nofollow',
                        ...(attribs.href?.startsWith('http') ? {target: '_blank'} : {}),
                    },
                }),
                img: (tagName, attribs) => ({tagName, attribs: {...attribs, loading: 'lazy'}}),
            },
            exclusiveFilter: (frame) => frame.tag === 'img' && !(frame.attribs.src ?? '').startsWith(this.imageBase),
        }
    }
}

