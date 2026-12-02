import { IVariantRepository, Variant, VariantNotFoundError } from '@api/product/domain'
import { ILogger } from '@common/logger'

import { IReleaseVariantOverride } from '../../../interfaces'

export default class ReleaseVariantOverrideUseCase implements IReleaseVariantOverride {
  constructor(
    private readonly variants: IVariantRepository,
    private readonly logger: ILogger,
  ) {}

  async execute(variantId: string, actorId: string): Promise<Variant> {
    const variant = await this.variants.findById(variantId)
    if (!variant) throw new VariantNotFoundError({ id: variantId })

    variant.releaseOverride()
    await this.variants.save(variant)

    void this.logger.info('Variant handed back to accounting', {
      module: 'ReleaseVariantOverrideUseCase',
      operation: 'execute',
      event: 'variant.override.release',
      userId: actorId,
      resourceId: variant.id,
    })
    return variant
  }
}
