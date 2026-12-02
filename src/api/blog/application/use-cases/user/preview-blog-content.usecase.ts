import { InvalidBlogPostError, MAX_CONTENT_LENGTH } from '@api/blog/domain'

import { IPreviewBlogContent } from '../../interfaces'
import { IContentRenderer } from '../../ports'

export default class PreviewBlogContentUseCase implements IPreviewBlogContent {
  constructor(private readonly renderer: IContentRenderer) {}

  execute(markdown: string): { html: string } {
    if (markdown.length > MAX_CONTENT_LENGTH) throw new InvalidBlogPostError('content')
    return { html: this.renderer.render(markdown).html }
  }
}
