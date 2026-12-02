import {expect} from '@jest/globals'

import {Api, uid} from '../../util/test.util'
import {fakeFileStorage} from '../../util/fake-file-storage'

export const MB = 1024 * 1024
export const HOUR = 3_600_000
export const DAY = 24 * HOUR
export const UPLOAD_URL = '/admin/stories/images/upload-url'
/** An ISO instant `ms` from now (negative = past), with an offset as the API requires. */
export const iso = (ms: number) => new Date(Date.now() + ms).toISOString()
export const PUBLIC_CACHE = 'public, max-age=0, s-maxage=30, stale-while-revalidate=60'

/** Requests an upload URL and simulates the browser PUT. */
export const uploadStoryImage = async (admin: Api, body: {contentType?: string; sizeBytes?: number} = {}) => {
    const payload = {contentType: 'image/webp', sizeBytes: 2048, ...body}
    const res = await admin.post(UPLOAD_URL, payload)
    expect(res.statusCode).toBe(200)
    const target = res.json().data as {key: string; method: string; url: string; headers: Record<string, string>; expiresInSeconds: number; publicUrl: string}
    fakeFileStorage.simulateUpload(target.key, {sizeBytes: payload.sizeBytes, contentType: payload.contentType})
    return target
}

export const storyBody = (imageKey: string, overrides: Record<string, unknown> = {}) => ({imageKey, title: `Story ${uid()}`, ...overrides})

export const postStory = (admin: Api, body: Record<string, unknown>) => admin.post('/admin/stories', body)

/** Uploads a fresh image and creates a story with it. Returns the created story and its image. */
export const createStory = async (admin: Api, overrides: Record<string, unknown> = {}) => {
    const image = await uploadStoryImage(admin)
    const res = await postStory(admin, storyBody(image.key, overrides))
    expect(res.statusCode).toBe(201)
    return {story: res.json().data, image}
}

/** Stories are global (the public list shows every visible one), so specs delete what they created. */
export const storyTracker = (admin: Api) => {
    const ids: string[] = []
    return {
        create: async (overrides: Record<string, unknown> = {}) => {
            const made = await createStory(admin, overrides)
            ids.push(made.story.id)
            return made
        },
        /** Same image for many stories (the object must exist; deleting one story removes the shared file). */
        createWithKey: async (imageKey: string, overrides: Record<string, unknown> = {}) => {
            const res = await postStory(admin, storyBody(imageKey, overrides))
            expect(res.statusCode).toBe(201)
            ids.push(res.json().data.id)
            return res.json().data
        },
        cleanup: async () => {
            for (const id of ids.splice(0)) await admin.delete(`/admin/stories/${id}`)
        },
    }
}

export const publicStories = async (api: Api) => {
    const res = await api.get('/stories')
    expect(res.statusCode).toBe(200)
    return res.json().data.stories as any[]
}

export const adminStory = async (admin: Api, id: string) => {
    const res = await admin.get(`/admin/stories/${id}`)
    expect(res.statusCode).toBe(200)
    return res.json().data
}

export const myState = async (api: Api) => {
    const res = await api.get('/stories/me')
    expect(res.statusCode).toBe(200)
    return res.json().data as {seenIds: string[]; likedIds: string[]}
}
