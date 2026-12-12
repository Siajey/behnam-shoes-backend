import {
  IProductRepository,
  IVariantRepository,
  ProductNotFoundError,
  Variant,
  VariantSkuAlreadyExistsError,
} from '@api/product/domain'
import { ILogger } from '@common/logger'

import { CreateManualVariantCommand, ICreateManualVariant } from '../../../interfaces'

export default class CreateManualVariantUseCase implements ICreateManualVariant {
  constructor(
    private readonly products: IProductRepository,
    private readonly variants: IVariantRepository,
    private readonly logger: ILogger,
  ) {}

  async execute(command: CreateManualVariantCommand, actorId: string): Promise<Variant> {
    const variant = Variant.createManual(command)
    if (await this.variants.skuExists(variant.sku))
      throw new VariantSkuAlreadyExistsError(variant.sku)

    if (command.productId) {
      const product = await this.products.findById(command.productId)
      if (!product) throw new ProductNotFoundError({ id: command.productId })
      product.assertAcceptsVariants([variant])
      variant.assignTo(product.id)
    }

    await this.variants.save(variant)

    void this.logger.info('Manual variant created', {
      module: 'CreateManualVariantUseCase',
      operation: 'execute',
      event: 'variant.manual.create',
      userId: actorId,
      resourceId: variant.id,
      data: { productId: variant.productId },
    })
    return variant
  }
}
