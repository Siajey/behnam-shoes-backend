import {normalizePersianLetters} from '@common/util'

import {ShoeDetails} from '../child-entities'
import {InvalidShoeDetailsError} from '../errors'

export const MAX_SHOE_WEIGHT_GRAMS = 10_000

const TEXT_LIMITS = {
    upperMaterial: 100,
    soleMaterial: 100,
    usage: 100,
    countryOfOrigin: 60,
    closureType: 60,
} as const

export type ShoeExtras = Omit<ShoeDetails, 'gender'>

export function cleanShoeDetails(input: Partial<ShoeExtras>): Partial<ShoeExtras> {
    const result: Partial<ShoeExtras> = {}

    for (const field of Object.keys(TEXT_LIMITS) as (keyof typeof TEXT_LIMITS)[]) {
        const value = input[field]
        if (value === undefined) continue

        const text = normalizePersianLetters((value ?? '').trim())
        if (text.length > TEXT_LIMITS[field]) throw new InvalidShoeDetailsError(field)
        result[field] = text.length > 0 ? text : null
    }

    if (input.weightGrams !== undefined) {
        const weight = input.weightGrams === null ? null : Number(input.weightGrams)

        if (
            weight !== null &&
            (!Number.isSafeInteger(weight) || weight < 1 || weight > MAX_SHOE_WEIGHT_GRAMS)
        ) {
            throw new InvalidShoeDetailsError('weightGrams')
        }
        result.weightGrams = input.weightGrams
    }

    return result
}