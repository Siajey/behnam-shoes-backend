import { IVariantRepository } from '@api/product/domain'

import { decodeVariantCursor, toVariantPage } from '../../../helpers'
import { IListVariants, ListVariantsCommand, VariantPage } from '../../../interfaces'

export default class ListVariantsUseCase implements IListVariants {
  constructor(private readonly variants: IVariantRepository) {}

  async execute(command: ListVariantsCommand): Promise<VariantPage> {
    const rows = await this.variants.search({
      q: command.q,
      source: command.source,
      isActive: command.isActive,
      assigned: command.assigned,
      overridden: command.overridden,
      productId: command.productId,
      nextCursor: decodeVariantCursor(command.nextCursor),
      limit: command.pageSize + 1,
    })
    return toVariantPage(rows, command.pageSize)
  }
}
