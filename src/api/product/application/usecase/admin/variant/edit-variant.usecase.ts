import {
  IProductRepository, IVariantRepository, Product, VariantNotFoundError, VariantSkuAlreadyExistsError,
} from '@api/product/domain'
import { ILogger } from '@common/logger'

import { collectProductsToUnpublish } from '../../../helpers'
import { EditVariantCommand, EditVariantResult, IEditVariant } from '../../../interfaces'

export default class EditVariantUseCase implements IEditVariant {
  constructor(
    private readonly products: IProductRepository,
    private readonly variants: IVariantRepository,
    private readonly logger: ILogger,
  ) {}

  async execute(command: EditVariantCommand, actorId: string): Promise<EditVariantResult> {
    const variant = await this.variants.findById(command.variantId)
    if (!variant) throw new VariantNotFoundError({ id: command.variantId })

    const skuBefore = variant.sku
    const { variantId: _id, ...changes } = command
    variant.edit(changes, actorId)

    if (variant.sku !== skuBefore && (await this.variants.skuExists(variant.sku, variant.id))) {
      throw new VariantSkuAlreadyExistsError(variant.sku)
    }

    let unpublished: Product[] = []
    if (variant.productId) {
      const product = await this.products.findById(variant.productId)
      if (product && changes.attributes !== undefined) product.assertAcceptsVariants([variant])
      unpublished = await collectProductsToUnpublish(this.products, this.variants, [variant])
    }

    await this.products.saveChanges({ products: unpublished, variants: [variant] })

    void this.logger.info('Variant edited by an admin', {
      module: 'EditVariantUseCase',
      operation: 'execute',
      event: 'variant.edit',
      userId: actorId,
      resourceId: variant.id,
      data: {
        source: variant.source,
        held: variant.hasManualOverride,
        unpublishedProductIds: unpublished.map((p) => p.id),
      },
    })
    return { variant, unpublishedProductIds: unpublished.map((p) => p.id) }
  }
}
