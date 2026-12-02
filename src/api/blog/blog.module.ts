import { Module } from '@nestjs/common'
import { AuthModule } from '@api/auth'
import { FilesModule } from '@api/files'
import { SessionModule } from '@api/session'
import { ConfigProvider } from '@common/configuration'
import { DatabaseModule } from '@common/db'
import { BLOG_CONTENT_RENDERER, BLOG_POST_REPOSITORY, CONFIG_PROVIDER } from '@common/di'

import {
  BlogPostRepository, BlogUseCaseProviders, MarkdownItContentRenderer,
} from './infrastructure'
import { AdminBlogController, BlogController } from './presentation'

@Module({
  imports: [DatabaseModule, FilesModule, SessionModule, AuthModule],
  controllers: [BlogController, AdminBlogController],
  providers: [
    { provide: BLOG_POST_REPOSITORY, useClass: BlogPostRepository },
    {
      provide: BLOG_CONTENT_RENDERER,
      inject: [CONFIG_PROVIDER],
      // images are accepted only from our own storage address
      useFactory: (config: ConfigProvider) => new MarkdownItContentRenderer(config.get('STORAGE_PUBLIC_BASE_URL')),
    },
    ...BlogUseCaseProviders,
  ],
})
export class BlogModule {}
