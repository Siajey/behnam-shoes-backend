import { Inject, Injectable } from '@nestjs/common'

import { IReleaseVariantStock, IReserveVariantStock } from '@api/product/application'
import { RELEASE_VARIANT_STOCK, RESERVE_VARIANT_STOCK } from '@common/di'
import { IOrderStock, OrderStockItem, OrderStockShortage } from '@api/order/application'

@Injectable()
export class ProductModuleStock implements IOrderStock {
    constructor(
        @Inject(RESERVE_VARIANT_STOCK) private readonly reserveStock: IReserveVariantStock,
        @Inject(RELEASE_VARIANT_STOCK) private readonly releaseStock: IReleaseVariantStock,
    ) {}

    async reserve(orderId: string, items: OrderStockItem[]): Promise<void> {
        await this.reserveStock.execute({ orderId, items })
    }

    async reserveLate(orderId: string, items: OrderStockItem[]): Promise<OrderStockShortage[]> {
        const { shortages } = await this.reserveStock.execute({ orderId, items, allowShortfall: true })
        return shortages
    }

    async release(orderId: string): Promise<number> {
        return (await this.releaseStock.execute(orderId)).released
    }
}