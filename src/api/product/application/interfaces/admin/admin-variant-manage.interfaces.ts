import {Variant, VariantAttribute} from '@api/product/domain'

export interface CreateManualVariantCommand {
    sku: string
    title: string
    price: number
    stock: number
    isActive?: boolean
    attributes?: VariantAttribute[]
    productId?: string
}

export interface EditVariantCommand {
    variantId: string
    sku?: string
    title?: string
    price?: number
    stock?: number
    isActive?: boolean
    attributes?: VariantAttribute[]
    productId?: string
}

export interface ListVariantsCommand {
    q?: string
    source?: string
    isActive?: boolean
    assigned?: boolean
    overridden?: boolean
    productId?: string
    nextCursor?: string
    pageSize: number
}

export interface VariantPage {
    variants: Variant[]
    nextCursor: string | null
}

export interface EditVariantResult {
    variant: Variant
    unpublishedProductIds: string[]
}

export interface ICreateManualVariant {
    execute(command: CreateManualVariantCommand, actorId: string): Promise<Variant>
}

export interface IEditVariant {
    execute(command: EditVariantCommand, actorId: string): Promise<EditVariantResult>
}

export interface IReleaseVariantOverride {
    execute(variantId: string, actorId: string): Promise<Variant>
}

export interface IDeleteManualVariant {
    execute(variantId: string, actorId: string): Promise<void>
}

export interface IListVariants {
    execute(command: ListVariantsCommand): Promise<VariantPage>
}
