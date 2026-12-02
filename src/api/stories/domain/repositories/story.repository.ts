import {Story, StoryStatus} from '../entities'

export interface StoryListQuery {
    status?: StoryStatus;
    now: Date;
    cursor?: { at: Date; id: string } | null;
    limit: number
}

export interface IStoryRepository {
    findById(id: string): Promise<Story | null>

    findVisible(now: Date, limit: number): Promise<Story[]>

    list(query: StoryListQuery): Promise<Story[]>

    save(story: Story): Promise<void>

    delete(id: string): Promise<void>
}

export interface StoryCounts {
    views: number;
    likes: number
}

export interface StoryViewer {
    userId: string;
    viewedAt: Date;
    liked: boolean
}

export interface IStoryEngagementRepository {
    recordView(storyId: string, userId: string, at: Date): Promise<void>

    like(storyId: string, userId: string, at: Date): Promise<void>

    unlike(storyId: string, userId: string): Promise<void>

    findUserState(userId: string, storyIds: string[]): Promise<{ seenIds: string[]; likedIds: string[] }>

    countsFor(storyIds: string[]): Promise<Map<string, StoryCounts>>

    listViewers(storyId: string, cursor: { at: Date; id: string } | null, limit: number): Promise<StoryViewer[]>
}
