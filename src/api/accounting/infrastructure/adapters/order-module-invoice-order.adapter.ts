import { Inject, Injectable } from '@nestjs/common'

import { IGetOrderInvoiceSnapshot, IListPaidOrderRefs } from '@api/order/application'
import { GET_ORDER_INVOICE_SNAPSHOT, LIST_PAID_ORDER_REFS } from '@common/di'
import { IInvoiceOrders, InvoiceOrder } from '@api/accounting/application'

@Injectable()
export class OrderModuleInvoiceOrders implements IInvoiceOrders {
    constructor(
        @Inject(LIST_PAID_ORDER_REFS) private readonly listRefs: IListPaidOrderRefs,
        @Inject(GET_ORDER_INVOICE_SNAPSHOT) private readonly getSnapshot: IGetOrderInvoiceSnapshot,
    ) {}

    listPaidSince(since: Date, limit: number) {
        return this.listRefs.execute(since, limit)
    }

    snapshot(orderId: string): Promise<InvoiceOrder | null> {
        return this.getSnapshot.execute(orderId)
    }
}