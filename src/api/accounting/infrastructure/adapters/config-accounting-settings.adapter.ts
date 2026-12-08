import {Inject, Injectable} from '@nestjs/common'

import {ConfigProvider} from '@common/configuration'
import {CONFIG_PROVIDER} from '@common/di'
import {normalizeText} from '@common/util'
import {AccountingSettings, IAccountingSettings, InvoicingSettings} from '@api/accounting/application'

@Injectable()
export class ConfigAccountingSettings implements IAccountingSettings {
    constructor(@Inject(CONFIG_PROVIDER) private readonly config: ConfigProvider) {
    }

    get(): AccountingSettings {
        const stockIds = this.config.getOptional('ACCOUNTING_STOCK_IDS')
        const map = JSON.parse(this.config.getOptional('ACCOUNTING_ATTRIBUTE_MAP') ?? '{}') as Record<string, string>

        return {
            priceField: this.config.getOptional('ACCOUNTING_PRICE_FIELD') ?? 'DefaultPrice',
            priceUnit: this.config.getOptional('ACCOUNTING_PRICE_UNIT') === 'toman' ? 'toman' : 'rial',
            stockIds: stockIds ? new Set(stockIds.split(',').map((s) => Number(s.trim())).filter(Number.isFinite)) : null,
            attributeMap: new Map(Object.entries(map).map(([title, name]) => [normalizeText(title), name])),
            syncIntervalSeconds: this.number('ACCOUNTING_SYNC_INTERVAL_SECONDS', 21600),
            pollIntervalSeconds: this.number('ACCOUNTING_POLL_INTERVAL_SECONDS', 30),
            onlineWindowSeconds: this.number('ACCOUNTING_ONLINE_SECONDS', 180),
            provider: this.config.getOptional('ACCOUNTING_PROVIDER') ?? 'dasht',
            invoicing: this.invoicing(),
        }
    }

    private invoicing(): InvoicingSettings {
        const saleType = this.int('ACCOUNTING_SALE_TYPE')
        const stockId = this.int('ACCOUNTING_SALE_STOCK_ID')
        return {
            enabled: this.config.getOptional('ACCOUNTING_INVOICING_ENABLED') === 'true' && saleType !== null && stockId !== null,
            saleType,
            stockId,
            sellerPartyId: this.int('ACCOUNTING_SELLER_PARTY_ID'),
            customerType: this.int('ACCOUNTING_CUSTOMER_TYPE') ?? 1, // check it with the reference-data job
            shippingItemId: this.int('ACCOUNTING_SHIPPING_ITEM_ID'),
            defaultCityRef: this.int('ACCOUNTING_DEFAULT_CITY_REF'),
            lookbackDays: this.int('ACCOUNTING_INVOICE_LOOKBACK_DAYS') ?? 7,
        }
    }

    private int(key: string): number | null {
        const raw = this.config.getOptional(key)
        const value = raw === undefined || raw === '' ? NaN : Number(raw)
        return Number.isInteger(value) ? value : null
    }

    private number(key: string, fallback: number): number {
        const value = Number(this.config.getOptional(key) ?? fallback)
        return Number.isFinite(value) && value > 0 ? value : fallback
    }
}
