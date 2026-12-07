import { IOrderRepository } from '@api/order/domain'

import { IListPaidOrderRefs } from '../../interfaces'

export default class ListPaidOrderRefsUseCase implements IListPaidOrderRefs {
    constructor(private readonly orders: IOrderRepository) {}

    execute(since: Date, limit: number) {
        return this.orders.findPaidRefsSince(since, limit)
    }
}