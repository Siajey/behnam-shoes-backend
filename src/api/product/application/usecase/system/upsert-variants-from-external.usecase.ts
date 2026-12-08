import {IProductRepository, IVariantRepository, Variant} from '@api/product/domain'
import {AppError} from '@common/errors'

import {collectProductsToUnpublish} from '../../helpers'
import {
    IUpsertVariantsFromExternal,
    UpsertVariantsFromExternalCommand,
    UpsertVariantsResult,
    VariantChange,
    VariantSnapshotView,
} from '../../interfaces'

const view = (v: VariantSnapshotView): VariantSnapshotView => ({
    price: v.price, stock: v.stock, isActive: v.isActive, title: v.title,
})

export default class UpsertVariantsFromExternalUseCase implements IUpsertVariantsFromExternal {
    constructor(
        private readonly products: IProductRepository,
        private readonly variants: IVariantRepository,
    ) {
    }

    async execute(command: UpsertVariantsFromExternalCommand): Promise<UpsertVariantsResult> {
        const items = new Map(command.items.map((item) => [item.externalId, item]))
        const existing = await this.variants.findByExternalIds(command.source, [...items.keys()])
        const existingByExternalId = new Map(existing.map((v) => [v.externalId, v]))

        const changed: Variant[] = []
        const changes: VariantChange[] = []
        const rejectedExternalIds: string[] = []
        let created = 0
        let updated = 0
        let unchanged = 0
        let overridden = 0

        for (const [externalId, {externalId: _id, ...snapshot}] of items) {
            try {
                const current = existingByExternalId.get(externalId)

                if (!current) {
                    changed.push(Variant.createFromExternal(command.source, externalId, snapshot))
                    changes.push({externalId, sku: snapshot.sku, kind: 'created', before: null, after: view(snapshot)})
                    created++
                } else if (current.hasManualOverride) {
                    overridden++
                } else if (current.isUpToDate(snapshot)) {
                    unchanged++
                } else {
                    const before = view(current)
                    current.applySnapshot(snapshot)
                    changed.push(current)
                    changes.push({externalId, sku: current.sku, kind: 'updated', before, after: view(current)})
                    updated++
                }
            } catch (error) {
                if (!(error instanceof AppError)) throw error
                rejectedExternalIds.push(externalId)
                changes.push({externalId, sku: snapshot.sku, kind: 'rejected', before: null, after: null})
            }
        }

        const unpublished = await collectProductsToUnpublish(this.products, this.variants, changed)
        await this.products.saveChanges({products: unpublished, variants: changed})

        return {
            created,
            updated,
            unchanged,
            overridden,
            rejectedExternalIds,
            unpublishedProductIds: unpublished.map((p) => p.id),
            changes,
        }
    }
}