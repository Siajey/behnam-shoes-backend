export interface RenderedContent {
  html: string
  plainText: string
  imageKeys: string[]
}

export interface IContentRenderer {
  render(markdown: string): RenderedContent
}
