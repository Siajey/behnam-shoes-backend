import {IOrderRepository, Order, OrderNotFoundError} from '@api/order/domain'
import {ILogger} from '@common/logger'

import {releaseStockQuietly, withOrderRetry} from '../../helpers'
import {IUpdateOrderStatus, UpdateOrderStatusCommand} from '../../interfaces'
import {IOrderPromotions, IOrderShipments, IOrderStock} from '../../ports'

export default class UpdateOrderStatusUseCase implements IUpdateOrderStatus {
    constructor(
        private readonly orders: IOrderRepository,
        private readonly promotions: IOrderPromotions,
        private readonly orderShipment: IOrderShipments,
        private readonly stock: IOrderStock,
        private readonly logger: ILogger,
    ) {
    }

    execute(command: UpdateOrderStatusCommand, actorId: string): Promise<Order> {
        return withOrderRetry(async () => {
            const order = await this.orders.findById(command.orderId)
            if (!order) throw new OrderNotFoundError({id: command.orderId})

            const note = command.note ?? null
            switch (command.action) {
                case 'startProcessing':
                    order.startProcessing(actorId, note)
                    break
                case 'deliver':
                    order.deliver(actorId, note)
                    break
                case 'cancel':
                    order.cancel(actorId, note)
                    break
                case 'ship': {
                    const shipment = command.trackingCode
                        ? await this.orderShipment.register({
                            orderId: order.id,
                            methodCode: order.shippingMethod.code,
                            trackingCode: command.trackingCode,
                        })
                        : null
                    order.ship(
                        actorId,
                        {
                            carrier: shipment?.carrier ?? command.carrier ?? null,
                            trackingCode: shipment?.trackingCode ?? null
                        },
                        command.note ?? null,
                    )
                    break
                }
                case 'updateTracking': {
                    const shipment = await this.orderShipment.register({
                        orderId: order.id,
                        methodCode: order.shippingMethod.code,
                        trackingCode: command.trackingCode,
                    })
                    order.updateShipment({carrier: shipment.carrier, trackingCode: shipment.trackingCode})
                    break
                }

            }

            await this.orders.save(order)
            if (command.action === 'cancel') {
                await this.promotions.releaseCoupon(order.id)
                await releaseStockQuietly(this.stock, this.logger, order.id, 'UpdateOrderStatusUseCase')
            }
            if (command.action === 'cancel') await this.promotions.releaseCoupon(order.id)

            void this.logger.info('Order status updated', {
                module: 'UpdateOrderStatusUseCase',
                operation: 'execute',
                event: 'order.status.update',
                userId: actorId,
                resourceId: order.id,
                data: {action: command.action, status: order.status},
            })
            return order
        })
    }
}
