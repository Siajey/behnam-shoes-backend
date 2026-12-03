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
