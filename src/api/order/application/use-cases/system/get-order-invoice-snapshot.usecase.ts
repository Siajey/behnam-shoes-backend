import {IOrderRepository, OrderStatus} from '@api/order/domain'

import {IGetOrderInvoiceSnapshot, OrderInvoiceSnapshot} from '../../interfaces'

const BILLABLE = new Set<OrderStatus>(['paid', 'processing', 'shipped', 'delivered'])

export default class GetOrderInvoiceSnapshotUseCase implements IGetOrderInvoiceSnapshot {
    constructor(private readonly orders: IOrderRepository) {
    }

    async execute(orderId: string): Promise<OrderInvoiceSnapshot | null> {
        const order = await this.orders.findById(orderId)
        if (!order || !BILLABLE.has(order.status)) return null

        const a = order.shippingAddress
        return {
            orderId: order.id,
            orderNumber: order.orderNumber ?? 0,
            userId: order.userId,
            paidAt: order.paidAt,
            lines: order.lines.map((l) => ({
                productName: l.productName,
                sku: l.sku,
                quantity: l.quantity,
                originalUnitPrice: l.originalUnitPrice,
                unitPrice: l.unitPrice,
                couponAllocation: l.couponAllocation,
                externalSource: l.externalSource,
                externalId: l.externalId,
            })),
            shippingFee: order.shippingFee,
            total: order.total,
            recipient: {
                firstName: order.recipient.firstName,
                lastName: order.recipient.lastName,
                phoneNumber: order.recipient.phoneNumber,
            },
            address: {
                province: a.province,
                city: a.city,
                postalCode: a.postalCode,
                text: [a.province, a.city, a.street].filter(Boolean).join('، '),
            },
        }
    }
}