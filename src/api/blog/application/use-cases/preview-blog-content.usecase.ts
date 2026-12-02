import { InvalidBlogPostError, MAX_CONTENT_LENGTH } from '@api/blog/domain'

import { IPreviewBlogContent } from '../../interfaces'
import { IContentRenderer } from '../../ports'

/** Shows exactly what readers will get, from the same renderer, without saving anything. */
export default class PreviewBlogContentUseCase implements IPreviewBlogContent {
  constructor(private readonly renderer: IContentRenderer) {}

  execute(markdown: string): { html: string } {
    if (markdown.length > MAX_CONTENT_LENGTH) throw new InvalidBlogPostError('content')
    return { html: this.renderer.render(markdown).html }
  }
}
