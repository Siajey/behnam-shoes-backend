import { Module } from '@nestjs/common'

import { AuthModule } from '@api/auth'
import { SessionModule } from '@api/session'
import { DatabaseModule } from '@common/db'
import { STORY_ENGAGEMENT_REPOSITORY, STORY_REPOSITORY } from '@common/di'
import { FilesModule } from '@common/files'

import {
  StoriesUseCaseProviders,
  StoryEngagementRepository,
  StoryRepository,
} from './infrastructure'
import { AdminStoriesController, StoriesController } from './presentation'

@Module({
  imports: [DatabaseModule, FilesModule, SessionModule, AuthModule],
  controllers: [StoriesController, AdminStoriesController],
  providers: [
    { provide: STORY_REPOSITORY, useClass: StoryRepository },
    { provide: STORY_ENGAGEMENT_REPOSITORY, useClass: StoryEngagementRepository },
    ...StoriesUseCaseProviders,
  ],
})
export class StoriesModule {}
