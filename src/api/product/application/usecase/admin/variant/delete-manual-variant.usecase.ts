import {
  IVariantRepository,
  VariantNotDeletableError,
  VariantNotFoundError,
} from '@api/product/domain'
import { ILogger } from '@common/logger'

import { IDeleteManualVariant } from '../../../interfaces'

export default class DeleteManualVariantUseCase implements IDeleteManualVariant {
  constructor(
    private readonly variants: IVariantRepository,
    private readonly logger: ILogger,
  ) {}

  async execute(variantId: string, actorId: string): Promise<void> {
    const variant = await this.variants.findById(variantId)
    if (!variant) throw new VariantNotFoundError({ id: variantId })
    if (!variant.isManual || variant.isAssigned) throw new VariantNotDeletableError()

    await this.variants.delete(variant.id)

    void this.logger.info('Manual variant deleted', {
      module: 'DeleteManualVariantUseCase',
      operation: 'execute',
      event: 'variant.manual.delete',
      userId: actorId,
      resourceId: variant.id,
    })
  }
}
