import {NotFoundError, ValidationError} from '@common/errors'

export class StoryNotFoundError extends NotFoundError {
    constructor(details?: unknown) {
        super({message: 'errors.story.notFound', code: 'STORY_NOT_FOUND', details})
    }
}

export class InvalidStoryError extends ValidationError {
    constructor(reason: string) {
        super({message: 'errors.story.invalid', code: 'STORY_INVALID', details: {reason}})
    }
}
