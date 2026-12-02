import { IStockRepository } from '@api/product/domain'
import { ILogger } from '@common/logger'

import { IReserveVariantStock, ReserveVariantStockCommand } from '../../interfaces'

export default class ReserveVariantStockUseCase implements IReserveVariantStock {
    constructor(
        private readonly stock: IStockRepository,
        private readonly logger: ILogger,
    ) {}

    async execute(command: ReserveVariantStockCommand) {
        const shortages = await this.stock.reserve(
            command.orderId,
            command.items,
            command.allowShortfall ? 'lenient' : 'strict',
        )

        if (shortages.length > 0) {
            void this.logger.warn('Not enough stock for an order', {
                module: 'ReserveVariantStockUseCase',
                operation: 'execute',
                event: 'variant.stock.shortage',
                resourceId: command.orderId,
                data: { shortages },
            })
        }
        return { shortages }
    }
}