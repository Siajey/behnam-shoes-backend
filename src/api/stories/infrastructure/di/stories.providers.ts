import {
  ADMIN_GET_STORY,
  ADMIN_LIST_STORIES,
  CREATE_STORY,
  CREATE_STORY_IMAGE_UPLOAD,
  createProvider,
  DELETE_STORY,
  EDIT_STORY,
  FILE_STORAGE,
  GET_MY_STORY_STATE,
  LIKE_STORY,
  LIST_ACTIVE_STORIES,
  LIST_STORY_VIEWERS,
  STORY_ENGAGEMENT_REPOSITORY,
  STORY_REPOSITORY,
  UNLIKE_STORY,
  VIEW_STORY,
} from '@common/di'
import {
  AdminGetStoryUseCase,
  AdminListStoriesUseCase,
  CreateStoryImageUploadUseCase,
  CreateStoryUseCase,
  DeleteStoryUseCase,
  EditStoryUseCase,
  GetMyStoryStateUseCase,
  LikeStoryUseCase,
  ListActiveStoriesUseCase,
  ListStoryViewersUseCase,
  UnlikeStoryUseCase,
  ViewStoryUseCase,
} from '@api/stories/application'

export const StoriesUseCaseProviders = [
  createProvider<ListActiveStoriesUseCase>(LIST_ACTIVE_STORIES, ListActiveStoriesUseCase, [
    STORY_REPOSITORY,
  ]),
  createProvider<GetMyStoryStateUseCase>(GET_MY_STORY_STATE, GetMyStoryStateUseCase, [
    STORY_REPOSITORY,
    STORY_ENGAGEMENT_REPOSITORY,
  ]),
  createProvider<ViewStoryUseCase>(VIEW_STORY, ViewStoryUseCase, [
    STORY_REPOSITORY,
    STORY_ENGAGEMENT_REPOSITORY,
  ]),
  createProvider<LikeStoryUseCase>(LIKE_STORY, LikeStoryUseCase, [
    STORY_REPOSITORY,
    STORY_ENGAGEMENT_REPOSITORY,
  ]),
  createProvider<UnlikeStoryUseCase>(UNLIKE_STORY, UnlikeStoryUseCase, [
    STORY_ENGAGEMENT_REPOSITORY,
  ]),
  createProvider<CreateStoryImageUploadUseCase>(
    CREATE_STORY_IMAGE_UPLOAD,
    CreateStoryImageUploadUseCase,
    [FILE_STORAGE],
  ),
  createProvider<CreateStoryUseCase>(CREATE_STORY, CreateStoryUseCase, [
    STORY_REPOSITORY,
    FILE_STORAGE,
  ]),
  createProvider<EditStoryUseCase>(EDIT_STORY, EditStoryUseCase, [STORY_REPOSITORY]),
  createProvider<DeleteStoryUseCase>(DELETE_STORY, DeleteStoryUseCase, [
    STORY_REPOSITORY,
    FILE_STORAGE,
  ]),
  createProvider<AdminListStoriesUseCase>(ADMIN_LIST_STORIES, AdminListStoriesUseCase, [
    STORY_REPOSITORY,
    STORY_ENGAGEMENT_REPOSITORY,
  ]),
  createProvider<AdminGetStoryUseCase>(ADMIN_GET_STORY, AdminGetStoryUseCase, [
    STORY_REPOSITORY,
    STORY_ENGAGEMENT_REPOSITORY,
  ]),
  createProvider<ListStoryViewersUseCase>(LIST_STORY_VIEWERS, ListStoryViewersUseCase, [
    STORY_REPOSITORY,
    STORY_ENGAGEMENT_REPOSITORY,
  ]),
]
