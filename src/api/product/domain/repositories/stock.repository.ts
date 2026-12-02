export interface StockItem {
    variantId: string
    quantity: number
}

export interface StockShortage {
    variantId: string
    requested: number
    reserved: number
}

export type StockReserveMode = 'strict' | 'lenient'

export interface IStockRepository {
    reserve(orderId: string, items: StockItem[], mode: StockReserveMode): Promise<StockShortage[]>
    release(orderId: string): Promise<number>
}