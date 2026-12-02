export interface OrderStockItem {
    variantId: string
    quantity: number
}

export interface OrderStockShortage {
    variantId: string
    requested: number
    reserved: number
}

export interface IOrderStock {
    reserve(orderId: string, items: OrderStockItem[]): Promise<void>
    reserveLate(orderId: string, items: OrderStockItem[]): Promise<OrderStockShortage[]>
    release(orderId: string): Promise<number>
}