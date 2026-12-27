export interface OrderShipmentInfo {
  orderId: string
  carrier: string
  trackingCode: string
  trackingUrl: string | null
  autoTracked: boolean
  status: string
  charges: OrderShipmentCharges | null
  deliveredAt: Date | null
  events: { status: string; description: string; location: string | null; occurredAt: Date }[]
}

export interface OrderShipmentCharges {
  freight: number
  packaging: number
  specialService: number
  sms: number
  barcodePrint: number
  tax: number
  discount: number
  total: number
  prePaid: number
  payInPlace: number
  paymentKind: string | null
}

export interface IOrderShipments {
  register(input: {
    orderId: string
    methodCode: string
    trackingCode: string
  }): Promise<OrderShipmentInfo>
  findByOrderIds(orderIds: string[]): Promise<OrderShipmentInfo[]>
  listDeliveredOrderIds(since: Date, limit: number): Promise<string[]>
}
