export interface PaidOrderRef {
    orderId: string
    paidAt: Date
}

export interface BillableOrderLine {
    productName: string
    sku: string
    quantity: number
    originalUnitPrice: number
    unitPrice: number
    couponAllocation: number
    externalSource: string | null
    externalId: string | null
}

export interface OrderInvoiceSnapshot {
    orderId: string
    orderNumber: number
    userId: string
    paidAt: Date | null
    lines: BillableOrderLine[]
    shippingFee: number
    total: number
    recipient: { firstName: string; lastName: string; phoneNumber: string }
    address: { province: string; city: string; postalCode: string; text: string }
}

export interface IListPaidOrderRefs {
    execute(since: Date, limit: number): Promise<PaidOrderRef[]>
}

export interface IGetOrderInvoiceSnapshot {
    execute(orderId: string): Promise<OrderInvoiceSnapshot | null>
}