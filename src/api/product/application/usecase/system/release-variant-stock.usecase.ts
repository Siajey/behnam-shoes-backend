import { IStockRepository } from '@api/product/domain'

import { IReleaseVariantStock } from '../../interfaces'

export default class ReleaseVariantStockUseCase implements IReleaseVariantStock {
    constructor(private readonly stock: IStockRepository) {}

    async execute(orderId: string): Promise<{ released: number }> {
        return { released: await this.stock.release(orderId) }
    }
}