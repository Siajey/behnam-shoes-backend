import { ExternalVariantSnapshot, Variant } from '@api/product/domain'

export type ExternalVariantInput = ExternalVariantSnapshot & { externalId: string }

export interface UpsertVariantsFromExternalCommand {
    source: string
    items: ExternalVariantInput[]
}
export interface VariantSnapshotView {
    price: number
    stock: number
    isActive: boolean
    title: string
}

export interface VariantChange {
    externalId: string
    sku: string
    kind: 'created' | 'updated' | 'rejected'
    before: VariantSnapshotView | null
    after: VariantSnapshotView | null
}

export interface UpsertVariantsResult {
    created: number
    updated: number
    unchanged: number
    overridden: number
    rejectedExternalIds: string[]
    unpublishedProductIds: string[]
    changes: VariantChange[]
}

export interface DeactivatedVariantItem {
    externalId: string
    sku: string
}

export interface DeactivateMissingVariantsResult {
    deactivated: number
    deactivatedItems: DeactivatedVariantItem[]
    unpublishedProductIds: string[]
}

export interface DeactivateMissingVariantsCommand {
    source: string
    presentExternalIds: string[]
}

export interface IUpsertVariantsFromExternal {
    execute(command: UpsertVariantsFromExternalCommand): Promise<UpsertVariantsResult>
}
export interface IDeactivateMissingVariants {
    execute(command: DeactivateMissingVariantsCommand): Promise<DeactivateMissingVariantsResult>
}
export interface IGetVariantsByIds {
    execute(ids: string[]): Promise<Variant[]>
}