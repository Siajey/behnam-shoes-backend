import {IOrderRepository, Order, OrderNotFoundError} from '@api/order/domain'
import {ILogger} from '@common/logger'

import {toStockItems, withOrderRetry} from '../../helpers'
import {IMarkOrderPaid} from '../../interfaces'
import {ICartGateway, IOrderPromotions, IOrderStock} from '../../ports'

export default class MarkOrderPaidUseCase implements IMarkOrderPaid {
    constructor(
        private readonly orders: IOrderRepository,
        private readonly promotions: IOrderPromotions,
        private readonly cart: ICartGateway,
        private readonly stock: IOrderStock,
        private readonly logger: ILogger,
    ) {
    }

    async execute(orderId: string): Promise<void> {
        const result = await withOrderRetry(async (): Promise<{ order: Order; wasExpired: boolean } | null> => {
            const order = await this.orders.findById(orderId)
            if (!order) throw new OrderNotFoundError({id: orderId})
            if (order.hasBeenPaid) return null

            const wasExpired = order.status === 'expired'
            order.markPaid()
            await this.orders.save(order)
            return {order, wasExpired}
        })
        if (!result) return
        const {order: paid, wasExpired} = result

        void this.logger.info('Order paid', {
            module: 'MarkOrderPaidUseCase',
            operation: 'execute',
            event: 'order.pay',
            resourceId: paid.id,
            data: {orderNumber: paid.orderNumber, total: paid.total, currency: paid.currency},
        })

        await this.bestEffort(paid.id, 'order.coupon.commit', () => this.promotions.commitCoupon(paid.id))
        await this.bestEffort(paid.id, 'order.cart.clear', () => this.cart.clear(paid.userId))

        if (wasExpired) {
            await this.bestEffort(paid.id, 'order.stock.reserve', async () => {
                const shortages = await this.stock.reserveLate(paid.id, toStockItems(paid))
                if (shortages.length > 0) {
                    void this.logger.error('A late payment could not get all its stock, the order needs follow-up', {
                        module: 'MarkOrderPaidUseCase',
                        operation: 'execute',
                        event: 'order.stock.shortage',
                        resourceId: paid.id,
                        data: {shortages},
                    })
                }
            })
        }
    }

    private async bestEffort(orderId: string, event: string, action: () => Promise<void>): Promise<void> {
        try {
            await action()
        } catch (error) {
            void this.logger.error('A step after payment failed and needs follow-up', {
                module: 'MarkOrderPaidUseCase',
                operation: 'execute',
                event,
                resourceId: orderId,
                err: error,
            })
        }
    }
}
