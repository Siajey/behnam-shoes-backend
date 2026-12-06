import {
    IProductRepository,
    IVariantRepository,
    Product,
    ProductNotFoundError,
    VariantAlreadyAssignedError,
    VariantNotFoundError,
    VariantSkuAlreadyExistsError,
} from '@api/product/domain'
import {ILogger} from '@common/logger'

import {collectProductsToUnpublish} from '../../../helpers'
import {EditVariantCommand, EditVariantResult, IEditVariant} from '../../../interfaces'

export default class EditVariantUseCase implements IEditVariant {
    constructor(
        private readonly products: IProductRepository,
        private readonly variants: IVariantRepository,
        private readonly logger: ILogger,
    ) {
    }

    async execute(command: EditVariantCommand, actorId: string): Promise<EditVariantResult> {
        const variant = await this.variants.findById(command.variantId)
        if (!variant) throw new VariantNotFoundError({id: command.variantId})

        const {variantId: _id, productId: targetProductId, ...changes} = command
        const hasDataChanges = Object.values(changes).some((value) => value !== undefined)

        if (hasDataChanges) {
            const skuBefore = variant.sku
            variant.edit(changes, actorId)
            if (variant.sku !== skuBefore && (await this.variants.skuExists(variant.sku, variant.id))) {
                throw new VariantSkuAlreadyExistsError(variant.sku)
            }
        }

        let target: Product | null = null
        if (targetProductId !== undefined && targetProductId !== variant.productId) {
            if (variant.isAssigned) throw new VariantAlreadyAssignedError([variant.id])

            target = await this.products.findById(targetProductId)
            if (!target) throw new ProductNotFoundError({id: targetProductId})

            target.assertAcceptsVariants([variant])
            variant.assignTo(target.id)
        }


        if (!target && variant.productId && changes.attributes !== undefined) {
            const current = await this.products.findById(variant.productId)
            current?.assertAcceptsVariants([variant])
        }

        const unpublished: Product[] = variant.productId
            ? await collectProductsToUnpublish(this.products, this.variants, [variant])
            : []
        await this.products.saveChanges({products: unpublished, variants: [variant]})

        void this.logger.info('Variant edited by an admin', {
            module: 'EditVariantUseCase',
            operation: 'execute',
            event: 'variant.edit',
            userId: actorId,
            resourceId: variant.id,
            data: {
                source: variant.source,
                held: variant.hasManualOverride,
                attachedTo: target?.id ?? null,
                unpublishedProductIds: unpublished.map((p) => p.id),
            },
        })
        return {variant, unpublishedProductIds: unpublished.map((p) => p.id)}
    }
}