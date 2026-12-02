export interface RenderedContent {
  html: string // sanitized, safe to show as it is
  plainText: string
  imageKeys: string[] // storage keys of the images from our own storage, to clean up on delete
}

export interface IContentRenderer {
  render(markdown: string): RenderedContent
}
