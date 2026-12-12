import { expect } from '@jest/globals'

import { Api, uid } from '../../util/test.util'
import { fakeFileStorage } from '../../util/fake-file-storage'

export const MB = 1024 * 1024
export const UPLOAD_URL = '/admin/settings/images/upload-url'
export const HERO_URL = '/admin/settings/hero'

/** Requests an upload URL and simulates the browser PUT. */
export const uploadSettingsImage = async (
  admin: Api,
  body: { contentType?: string; sizeBytes?: number } = {},
) => {
  const payload = { contentType: 'image/webp', sizeBytes: 2048, ...body }
  const res = await admin.post(UPLOAD_URL, payload)
  expect(res.statusCode).toBe(200)
  const target = res.json().data as {
    key: string
    method: string
    url: string
    headers: Record<string, string>
    expiresInSeconds: number
    publicUrl: string
  }
  fakeFileStorage.simulateUpload(target.key, {
    sizeBytes: payload.sizeBytes,
    contentType: payload.contentType,
  })
  return target
}

export const slideInput = (imageKey: string, overrides: Record<string, unknown> = {}) => ({
  imageKey,
  title: `Slide ${uid()}`,
  ...overrides,
})

/** Uploads `count` images and builds the matching slide inputs (`over(i)` customises slide i). */
export const uploadSlides = async (
  admin: Api,
  count = 3,
  over: (i: number) => Record<string, unknown> = () => ({}),
) => {
  const targets: Awaited<ReturnType<typeof uploadSettingsImage>>[] = []
  for (let i = 0; i < count; i++) targets.push(await uploadSettingsImage(admin))
  return { targets, slides: targets.map((t, i) => slideInput(t.key, over(i))) }
}

export const putHero = (admin: Api, slides: unknown) => admin.put(HERO_URL, { slides })

/** Uploads images, saves them as the hero and returns everything the test may need. */
export const setHero = async (
  admin: Api,
  count = 3,
  over: (i: number) => Record<string, unknown> = () => ({}),
) => {
  const { targets, slides } = await uploadSlides(admin, count, over)
  const res = await putHero(admin, slides)
  expect(res.statusCode).toBe(200)
  return { targets, slides, hero: res.json().data.hero as { slides: any[] } }
}

export const publicSettings = async (api: Api) => {
  const res = await api.get('/settings')
  expect(res.statusCode).toBe(200)
  return res.json().data as { hero: { slides: any[] } }
}

export const adminSettings = async (admin: Api) => {
  const res = await admin.get('/admin/settings')
  expect(res.statusCode).toBe(200)
  return res.json().data as { hero: { slides: any[] } }
}

/** The hero is one global row per database, so every test puts it back to "not set up". */
export const resetHero = async (admin: Api) => {
  await admin.delete(HERO_URL)
}
