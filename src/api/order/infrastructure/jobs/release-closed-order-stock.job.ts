import {Inject, Injectable} from '@nestjs/common'
import {Cron, CronExpression} from '@nestjs/schedule'

import {IReleaseClosedOrderStock} from '@api/order/application'
import {RELEASE_CLOSED_ORDER_STOCK} from '@common/di'

@Injectable()
export class ReleaseClosedOrderStockJob {
    constructor(@Inject(RELEASE_CLOSED_ORDER_STOCK) private readonly release: IReleaseClosedOrderStock) {
    }

    @Cron(CronExpression.EVERY_10_MINUTES)
    async run(): Promise<void> {
        try {
            await this.release.execute()
        } catch {
        }
    }
}