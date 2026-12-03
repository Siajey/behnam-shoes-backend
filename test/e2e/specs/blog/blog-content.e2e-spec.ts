import {beforeAll, describe, expect, it} from '@jest/globals'

import {UserRole} from '@api/users/domain'

import {TestContext, testContextE2e} from '../test-context.e2e'
import {Api, anonymousApi, createUserSession} from '../../util/test.util'
import {cdnUrl} from '../../util/fake-file-storage'
import {adminPost, blogTracker, previewHtml, words} from './blog-test.util'

/** Nothing in readers' HTML may be able to run code or load things from elsewhere. */
function expectSafe(html: string) {
    const tags = html.match(/<\/?[a-z][^>]*>/gi) ?? []

    const forbiddenTags = new Set([
        'script',
        'iframe',
        'style',
        'svg',
        'object',
        'embed',
        'form',
        'input',
        'button',
        'link',
        'meta',
        'base',
    ])

    for (const tag of tags) {
        const tagName = tag.match(/^<\/?([a-z][\w-]*)/i)?.[1]?.toLowerCase()

        if (!tagName || tag.startsWith('</')) continue

        // Forbidden HTML elements
        expect(forbiddenTags.has(tagName)).toBe(false)

        // Extract actual attributes from this HTML element.
        const attributes = [
            ...tag.matchAll(
                /\s([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g,
            ),
        ]

        for (const attribute of attributes) {
            const name = attribute[1].toLowerCase()
            const value = attribute[2] ?? attribute[3] ?? attribute[4] ?? ''

            // Event handlers
            expect(name).not.toMatch(/^on/i)

            if (tagName === 'a' && name === 'href') {
                expect(value).not.toMatch(/^\s*(javascript|vbscript|data|file):/i)
                expect(value).not.toMatch(/^\s*\/\//)
            }

            if (tagName === 'img' && name === 'src') {
                expect(value).toMatch(/^https:\/\/cdn\.test\//i)
            }
        }
    }

    expect(html).not.toContain('<!--')
}

describe('Blog content: Markdown to safe HTML (e2e)', () => {
    let ctx: TestContext
    let admin: Api
    let anonymous: Api
    let posts: ReturnType<typeof blogTracker>
    const html = (md: string) => previewHtml(admin, md)
    const own = (key = 'blog/2030/01/a.png') => cdnUrl(key)

    beforeAll(async () => {
        ctx = await testContextE2e()
        admin = (await createUserSession(ctx, UserRole.ADMIN)).api
        anonymous = anonymousApi(ctx.app)
        posts = blogTracker(admin)
    })

    describe('what is allowed', () => {
        it.each([
            ['headings h1 to h6', '# A\n\n## B\n\n### C\n\n#### D\n\n##### E\n\n###### F', ['<h1>A</h1>', '<h2>B</h2>', '<h3>C</h3>', '<h4>D</h4>', '<h5>E</h5>', '<h6>F</h6>']],
            ['paragraphs and line breaks', 'one\n\ntwo', ['<p>one</p>', '<p>two</p>']],
            ['bold, italic and inline code', '**b** *i* `c`', ['<strong>b</strong>', '<em>i</em>', '<code>c</code>']],
            ['strikethrough', '~~gone~~', [/<(s|del)>gone<\/(s|del)>/]],
            ['an unordered list', '- one\n- two', ['<ul>', '<li>one</li>', '<li>two</li>']],
            ['an ordered list that starts at 3', '3. a\n4. b', ['<ol start="3">', '<li>a</li>']],
            ['a blockquote and a rule', '> quoted\n\n---', ['<blockquote>', '<hr']],
            ['a fenced code block with a language', '```js\nconst a = 1\n```', ['<pre>', 'class="language-js"', 'const a = 1']],
            ['a table with centred text', '| a | b |\n|:-:|---|\n| 1 | 2 |', ['<table>', '<thead>', '<th style="text-align:center">a</th>', '<td>2</td>']],
            ['Persian text', 'سلام **دنیا**', ['<p>سلام <strong>دنیا</strong></p>']],
        ] as [string, string, (string | RegExp)[]][])('renders %s', async (_label, markdown, expected) => {
            const out = await html(markdown)

            for (const part of expected) {
                if (part instanceof RegExp) expect(out).toMatch(part)
                else expect(out).toContain(part)
            }
        })

        it('escapes code, so HTML inside it is shown, not run', async () => {
            const out = await html('`<b>x</b>`\n\n```\n<script>alert(1)</script>\n```')

            expect(out).toContain('&lt;b&gt;x&lt;/b&gt;')
            expect(out).toContain('&lt;script&gt;')
            expectSafe(out)
        })
    })

    describe('links', () => {
        it('opens web links in a new tab with nofollow, and keeps the title', async () => {
            const out = await html('[site](https://example.com/page "A title")')

            expect(out).toContain('href="https://example.com/page"')
            expect(out).toContain('rel="noopener noreferrer nofollow"')
            expect(out).toContain('target="_blank"')
            expect(out).toContain('title="A title"')
        })

        it('keeps mailto and relative links, without a new tab', async () => {
            const mail = await html('[mail](mailto:a@example.com)')
            const relative = await html('[products](/products?tag=new)')

            expect(mail).toContain('href="mailto:a@example.com"')
            expect(mail).not.toContain('target=')
            expect(relative).toContain('href="/products?tag=new"')
            expect(relative).toContain('rel="noopener noreferrer nofollow"')
            expect(relative).not.toContain('target=')
        })

        it('turns bare addresses and autolinks into links', async () => {
            const out = await html('see https://example.com/a and <https://example.org/b>')

            expect(out).toContain('href="https://example.com/a"')
            expect(out).toContain('href="https://example.org/b"')
        })

        it.each([
            ['javascript:', '[x](javascript:alert(1))'],
            ['JaVaScRiPt:', '[x](JaVaScRiPt:alert(1))'],
            ['an entity-encoded javascript:', '[x](java&#x73;cript:alert(1))'],
            ['vbscript:', '[x](vbscript:msgbox(1))'],
            ['data:', '[x](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)'],
            ['file:', '[x](file:///etc/passwd)'],
            ['a protocol-relative address', '[x](//evil.example/path)'],
            ['an ftp address', '[x](ftp://example.com/file)'],
        ])('never produces a link for %s', async (_label, markdown) => {
            const out = await html(markdown)

            expectSafe(out)
            expect(out).not.toMatch(/href="(javascript|vbscript|data|file|ftp):/i)
        })
    })

    describe('images (only from our own storage)', () => {
        it('keeps an image from our storage, lazy loaded, with alt and title', async () => {
            const out = await html(`![A shoe](${own()} "Nice")`)

            expect(out).toContain(`src="${own()}"`)
            expect(out).toContain('alt="A shoe"')
            expect(out).toContain('title="Nice"')
            expect(out).toContain('loading="lazy"')
        })

        it('keeps a query string on our own images', async () => {
            expect(await html(`![x](${own()}?w=100)`)).toContain(`src="${own()}?w=100"`)
        })

        it.each([
            ['another site', '![x](https://evil.example/a.png)'],
            ['a tracking pixel', '![x](http://tracker.example/pixel.gif)'],
            ['a look-alike host', '![x](https://cdn.test.evil.com/blog/a.png)'],
            ['a user-info trick', '![x](https://cdn.test@evil.com/blog/a.png)'],
            ['plain http on our host', '![x](http://cdn.test/blog/a.png)'],
            ['a relative path', '![x](/blog/a.png)'],
            ['a protocol-relative address', '![x](//cdn.test/blog/a.png)'],
            ['a data image', '![x](data:image/png;base64,iVBORw0KGgo=)'],
            ['javascript:', '![x](javascript:alert(1))'],
        ])('drops an image from %s', async (_label, markdown) => {
            const out = await html(markdown)

            expect(out).not.toMatch(/<img/i)
            expectSafe(out)
        })

        it('keeps the other content around a dropped image', async () => {
            const out = await html('before ![x](https://evil.example/a.png) after')

            expect(out).toContain('before')
            expect(out).toContain('after')
            expect(out).not.toMatch(/<img|evil\.example/i)
        })
    })

    describe('raw HTML in the text is escaped, never passed on', () => {
        it.each([
            ['a script tag', '<script>alert(1)</script>'],
            ['an image with an event handler', '<img src=x onerror=alert(1)>'],
            ['an iframe', '<iframe src="https://evil.example"></iframe>'],
            ['a style block', '<style>body{display:none}</style>'],
            ['an svg with onload', '<svg onload=alert(1)>'],
            ['a form', '<form action="https://evil.example"><input name=x></form>'],
            ['a raw link with javascript:', '<a href="javascript:alert(1)">x</a>'],
            ['a link with an event handler', '<a href="https://example.com" onclick="alert(1)">x</a>'],
            ['an HTML comment', 'before <!-- hidden --> after'],
            ['an object tag', '<object data="https://evil.example"></object>'],
            ['a meta refresh', '<meta http-equiv="refresh" content="0;url=https://evil.example">'],
        ])('escapes %s', async (_label, markdown) => {
            const out = await html(markdown)

            expectSafe(out)
            expect(out).toContain('&lt;')
        })

        it('is safe inside tables, lists, quotes and headings too', async () => {
            const out = await html('# <img src=x onerror=alert(1)>\n\n> <script>x</script>\n\n- <iframe></iframe>\n\n| <b>a</b> |\n|---|\n| <svg onload=x> |')

            expectSafe(out)
        })
    })

    describe('saved posts', () => {
        it('stores and serves exactly the sanitised HTML, never the raw text as markup', async () => {
            const post = await posts.published({contentMarkdown: 'Hi <script>alert(1)</script> [x](javascript:alert(1)) ![y](https://evil.example/a.png)'})

            const stored = (await adminPost(admin, post.id)).contentHtml as string
            const served = (await anonymous.get(`/blog/posts/${post.slug}`)).json().data.contentHtml as string

            expect(served).toBe(stored)
            expectSafe(stored)
            await posts.cleanup()
        })

        it('has the same HTML as the preview of the same text', async () => {
            const markdown = '# Same\n\n[link](https://example.com)\n\n```ts\nx\n```'
            const post = await posts.create({contentMarkdown: markdown})

            expect(post.contentHtml).toBe(await html(markdown))
            await posts.cleanup()
        })

        it('re-renders on edit, so removing the dangerous part removes it from the page', async () => {
            const post = await posts.published({contentMarkdown: '<script>bad</script>'})

            await admin.patch(`/admin/blog/posts/${post.id}`, {contentMarkdown: 'good'})

            expect((await anonymous.get(`/blog/posts/${post.slug}`)).json().data.contentHtml).toContain('<p>good</p>')
            await posts.cleanup()
        })
    })

    describe('the excerpt', () => {
        const excerptOf = async (markdown: string) => (await posts.create({contentMarkdown: markdown})).excerpt as string

        it('is the plain text of the content: markup removed, headings and links included, images and code blocks left out', async () => {
            expect(await excerptOf('# Title\n\nSome **bold** and a [link](https://example.com) here.')).toBe('Title Some bold and a link here.')
            expect(await excerptOf('Text ![alt text](https://cdn.test/blog/a.png) more')).toBe('Text more')
            expect(await excerptOf('Intro\n\n```\ncode that is not text\n```\n\nOutro')).toBe('Intro Outro')
            expect(await excerptOf('Inline `code` stays')).toBe('Inline code stays')
            await posts.cleanup()
        })

        it('collapses whitespace and line breaks', async () => {
            expect(await excerptOf('one   two\nthree\n\n\nfour')).toBe('one two three four')
            await posts.cleanup()
        })

        it('is the whole text when it is up to 200 characters', async () => {
            const text = 'a'.repeat(200)

            expect(await excerptOf(text)).toBe(text)
            await posts.cleanup()
        })

        it('is cut at the last word before 200 characters and ends with an ellipsis', async () => {
            const excerpt = await excerptOf(words(300))

            expect(excerpt).toHaveLength(200)
            expect(excerpt.endsWith('word…')).toBe(true)
            await posts.cleanup()
        })

        it('is cut hard at 200 characters when there is no suitable space, plus an ellipsis', async () => {
            const excerpt = await excerptOf('a'.repeat(500))

            expect(excerpt).toBe(`${'a'.repeat(200)}…`)
            await posts.cleanup()
        })

        it('is empty for content without text', async () => {
            expect(await excerptOf('')).toBe('')
            expect(await excerptOf('```\nonly code\n```')).toBe('')
            await posts.cleanup()
        })
    })

    describe('the reading time', () => {
        it.each([
            [0, 1],
            [1, 1],
            [200, 1],
            [201, 2],
            [400, 2],
            [401, 3],
            [1000, 5],
        ])('%d words take %d minute(s)', async (count, minutes) => {
            const post = await posts.create({contentMarkdown: words(count)})

            expect(post.readingMinutes).toBe(minutes)
            await posts.cleanup()
        })

        it('counts the words of headings and links, but not code blocks', async () => {
            const post = await posts.create({contentMarkdown: `# ${words(100)}\n\n[${words(101)}](https://example.com)\n\n\`\`\`\n${words(500)}\n\`\`\``})

            expect(post.readingMinutes).toBe(2) // 201 words
            await posts.cleanup()
        })
    })
})
