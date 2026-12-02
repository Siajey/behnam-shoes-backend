import {IStoryRepository, Story} from '@api/stories/domain'

import {MAX_PUBLIC_STORIES} from '../../constants'
import {IListActiveStories} from '../../interfaces'

export default class ListActiveStoriesUseCase implements IListActiveStories {
    constructor(private readonly stories: IStoryRepository) {
    }

    execute(): Promise<Story[]> {
        return this.stories.findVisible(new Date(), MAX_PUBLIC_STORIES)
    }
}
