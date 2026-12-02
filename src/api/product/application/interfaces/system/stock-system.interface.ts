import { StockItem, StockShortage } from '@api/product/domain'

export interface ReserveVariantStockCommand {
    orderId: string
    items: StockItem[]
    allowShortfall?: boolean
}

export interface IReserveVariantStock {
    execute(command: ReserveVariantStockCommand): Promise<{ shortages: StockShortage[] }>
}

export interface IReleaseVariantStock {
    execute(orderId: string): Promise<{ released: number }>
}