import {ExternalVariantInput} from '@api/product/application'
import {VariantSnapshot} from '@api/accounting/domain'

export interface InvoiceOrderLine {
    productName: string
    sku: string
    quantity: number
    originalUnitPrice: number
    unitPrice: number
    couponAllocation: number
    externalSource: string | null
    externalId: string | null
}

export interface InvoiceOrder {
    orderId: string
    orderNumber: number
    userId: string
    paidAt: Date | null
    lines: InvoiceOrderLine[]
    shippingFee: number
    total: number
    recipient: { firstName: string; lastName: string; phoneNumber: string }
    address: { province: string; city: string; postalCode: string; text: string }
}

export interface IInvoiceOrders {
    listPaidSince(since: Date, limit: number): Promise<{ orderId: string; paidAt: Date }[]>
    snapshot(orderId: string): Promise<InvoiceOrder | null>
}

export interface InvoicingSettings {
    enabled: boolean
    saleType: number | null
    stockId: number | null
    sellerPartyId: number | null
    customerType: number
    shippingItemId: number | null
    defaultCityRef: number | null
    lookbackDays: number
}

export interface IAgentKeyService {
    generate(): { keyId: string; token: string; hash: string }

    parse(token: string): { keyId: string; secret: string } | null

    matches(hash: string, secret: string): boolean
}

export interface IngestChange {
    externalId: string
    sku: string
    kind: 'created' | 'updated' | 'rejected'
    before: VariantSnapshot | null
    after: VariantSnapshot | null
}

export interface IngestResult {
    created: number
    updated: number
    unchanged: number
    overridden: number
    rejected: number
    changes: IngestChange[]
}

export interface IVariantIngest {
    upsert(source: string, items: ExternalVariantInput[]): Promise<IngestResult>

    deactivateMissing(source: string, presentExternalIds: string[]): Promise<{
        deactivated: { externalId: string; sku: string }[]
    }>
}

export interface AccountingSettings {
    priceField: string
    provider: string
    invoicing: InvoicingSettings
    priceUnit: 'rial' | 'toman'
    stockIds: Set<number> | null
    attributeMap: Map<string, string>
    syncIntervalSeconds: number
    pollIntervalSeconds: number
    onlineWindowSeconds: number
}

export interface IAccountingSettings {
    get(): AccountingSettings
}
