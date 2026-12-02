import { IOrderRepository } from '@api/order/domain'
import { ILogger } from '@common/logger'

import { IReleaseClosedOrderStock } from '../../interfaces'
import { IOrderStock } from '../../ports'

const LOOKBACK_DAYS = 3
const LIMIT = 200

export default class ReleaseClosedOrderStockUseCase implements IReleaseClosedOrderStock {
    constructor(
        private readonly orders: IOrderRepository,
        private readonly stock: IOrderStock,
        private readonly logger: ILogger,
    ) {}

    async execute(): Promise<{ released: number }> {
        const since = new Date(Date.now() - LOOKBACK_DAYS * 24 * 60 * 60 * 1000)
        const orderIds = await this.orders.findClosedIdsSince(since, LIMIT)

        let released = 0
        for (const orderId of orderIds) released += await this.stock.release(orderId)

        if (released > 0) {
            void this.logger.warn('Stock of closed orders was still held and has been put back', {
                module: 'ReleaseClosedOrderStockUseCase',
                operation: 'execute',
                event: 'order.stock.recovered',
                data: { variants: released },
            })
        }
        return { released }
    }
}