import {z} from 'zod'

import {isNonEmptyBody, uuidSchema} from '@common/validations'

const invalid = {error: 'errors.validation.invalidFieldValue'}
const flag = z.enum(['true', 'false']).transform((v) => v === 'true')

const attributeSchema = z.object({
    name: z.string().trim().min(1, invalid).max(50, invalid),
    value: z.string().trim().min(1, invalid).max(100, invalid),
})
const sku = z.string().trim().min(1, invalid).max(100, invalid)
const title = z.string().trim().min(1, invalid).max(255, invalid)
const amount = z.number(invalid).int(invalid).min(0, invalid) // price in Toman, or a stock count

export const CreateManualVariantSchema = z.object({
    sku,
    title,
    price: amount,
    stock: amount,
    isActive: z.boolean(invalid).optional(),
    attributes: z.array(attributeSchema).max(20, invalid).optional(),
    productId: uuidSchema.optional(),
})
export type CreateManualVariantBody = z.infer<typeof CreateManualVariantSchema>

export const EditVariantSchema = z
    .object({
        sku: sku.optional(),
        title: title.optional(),
        price: amount.optional(),
        stock: amount.optional(),
        isActive: z.boolean(invalid).optional(),
        attributes: z.array(attributeSchema).max(20, invalid).optional(),
        productId: uuidSchema.optional(),
    })
    .refine(isNonEmptyBody, {error: 'errors.validation.requiredRequestBody'})
export type EditVariantBody = z.infer<typeof EditVariantSchema>

export const ListVariantsQuerySchema = z.object({
    q: z.string().trim().min(1, invalid).max(100, invalid).optional(),
    source: z.string().trim().min(1, invalid).max(50, invalid).optional(),
    isActive: flag.optional(),
    assigned: flag.optional(),
    overridden: flag.optional(),
    productId: uuidSchema.optional(),
    pageSize: z.coerce.number(invalid).int(invalid).min(1, invalid).max(100, invalid).default(30),
    nextCursor: z.string().trim().min(1, invalid).max(200, invalid).optional(),
})
export type ListVariantsQuery = z.infer<typeof ListVariantsQuerySchema>
