import {ExternalVariantInput} from '@api/product/application'
import {rialToToman} from '@common/money'
import {normalizeText} from '@common/util'

import {AccountingSettings} from '../ports'

export interface AgentItem {
    externalId: string
    code: string | null
    title: string | null
    isActive: boolean
    properties: { title: string; value: string }[]
    prices: Record<string, number>
    stocks: { stockId: number; quantity: number }[]
}

export function toExternalVariant(item: AgentItem, s: AccountingSettings): ExternalVariantInput {
    const raw = item.prices[s.priceField]
    const price = raw === undefined ? undefined : s.priceUnit === 'rial' ? rialToToman(raw) : Math.round(raw)

    const stock = item.stocks
        .filter((x) => !s.stockIds || s.stockIds.has(x.stockId))
        .reduce((sum, x) => sum + x.quantity, 0)

    return {
        externalId: item.externalId,
        sku: (item.code ?? item.externalId).slice(0, 100),
        title: (item.title ?? '').slice(0, 255),
        price: price ?? 0,
        stock: Math.max(0, Math.floor(stock)),
        isActive: item.isActive && price !== undefined && price > 0,
        attributes: item.properties.flatMap((p) => {
            const name = s.attributeMap.get(normalizeText(p.title))
            return name && p.value ? [{name, value: p.value.slice(0, 100)}] : []
        }),
    }
}
