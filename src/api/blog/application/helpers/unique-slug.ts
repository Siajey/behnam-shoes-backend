import { InvalidBlogPostError } from '@api/blog/domain'

export async function uniqueSlug(
  base: string,
  exists: (slug: string) => Promise<boolean>,
): Promise<string> {
  let slug = base
  for (let n = 2; await exists(slug); n++) {
    if (n > 50) throw new InvalidBlogPostError('slug')
    slug = `${base.slice(0, 110)}-${n}`
  }
  return slug
}
