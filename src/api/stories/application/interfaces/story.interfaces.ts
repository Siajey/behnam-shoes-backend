import {Story, StoryCounts, StoryStatus, StoryViewer} from '@api/stories/domain'
import {UploadTarget} from '@common/storage'

export interface MyStoryState {
    seenIds: string[];
    likedIds: string[]
}

export interface IListActiveStories {
    execute(): Promise<Story[]>
}

export interface IGetMyStoryState {
    execute(userId: string): Promise<MyStoryState>
}

export interface IViewStory {
    execute(storyId: string, userId: string): Promise<void>
}

export interface ILikeStory {
    execute(storyId: string, userId: string): Promise<void>
}

export interface IUnlikeStory {
    execute(storyId: string, userId: string): Promise<void>
}

export interface CreateStoryCommand {
    imageKey: string;
    title?: string | null;
    caption?: string | null;
    ctaLabel?: string | null;
    ctaHref?: string | null
    startsAt?: Date;
    expiresAt?: Date;
    isActive?: boolean;
    position?: number
}

export interface EditStoryCommand {
    storyId: string;
    title?: string | null;
    caption?: string | null;
    ctaLabel?: string | null;
    ctaHref?: string | null
    startsAt?: Date;
    expiresAt?: Date;
    isActive?: boolean;
    position?: number
}

export interface AdminListStoriesCommand {
    status?: StoryStatus;
    nextCursor?: string;
    pageSize: number
}

export interface StoryWithStats {
    story: Story;
    counts: StoryCounts
}

export interface AdminStoryPage {
    items: StoryWithStats[];
    nextCursor: string | null
}

export interface ListStoryViewersCommand {
    storyId: string;
    nextCursor?: string;
    pageSize: number
}

export interface StoryViewerPage {
    viewers: StoryViewer[];
    nextCursor: string | null
}

export interface ICreateStoryImageUpload {
    execute(command: { contentType: string; sizeBytes: number }): Promise<UploadTarget>
}

export interface ICreateStory {
    execute(command: CreateStoryCommand, actorId: string): Promise<Story>
}

export interface IEditStory {
    execute(command: EditStoryCommand, actorId: string): Promise<Story>
}

export interface IDeleteStory {
    execute(storyId: string, actorId: string): Promise<void>
}

export interface IAdminListStories {
    execute(command: AdminListStoriesCommand): Promise<AdminStoryPage>
}

export interface IAdminGetStory {
    execute(storyId: string): Promise<StoryWithStats>
}

export interface IListStoryViewers {
    execute(command: ListStoryViewersCommand): Promise<StoryViewerPage>
}
