import { ConflictError, NotFoundError, ValidationError } from '@common/errors'

export class BlogPostNotFoundError extends NotFoundError {
  constructor(details?: unknown) {
    super({ message: 'errors.blog.notFound', code: 'BLOG_POST_NOT_FOUND', details })
  }
}

export class BlogSlugTakenError extends ConflictError {
  constructor(slug: string) {
    super({ message: 'errors.blog.slugTaken', code: 'BLOG_SLUG_TAKEN', details: { slug } })
  }
}

export class InvalidBlogPostError extends ValidationError {
  constructor(reason: string) {
    super({ message: 'errors.blog.invalid', code: 'BLOG_POST_INVALID', details: { reason } })
  }
}

export class BlogPostNotPublishableError extends ConflictError {
  constructor() {
    super({ message: 'errors.blog.notPublishable', code: 'BLOG_POST_NOT_PUBLISHABLE' })
  }
}
