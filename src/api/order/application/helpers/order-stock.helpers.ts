import { Order } from '@api/order/domain'
import { ILogger } from '@common/logger'

import { IOrderStock, OrderStockItem } from '../ports'

export const toStockItems = (order: Order): OrderStockItem[] =>
    order.lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity }))

export async function releaseStockQuietly(
    stock: IOrderStock,
    logger: ILogger,
    orderId: string,
    module: string,
): Promise<void> {
    try {
        await stock.release(orderId)
    } catch (error) {
        void logger.error('The stock of a closed order could not be put back, the periodic check will retry', {
            module,
            operation: 'releaseStock',
            event: 'order.stock.release',
            resourceId: orderId,
            err: error,
        })
    }
}