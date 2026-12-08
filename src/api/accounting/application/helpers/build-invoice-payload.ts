import { createHash } from 'node:crypto'

import { ExternalCustomerLink } from '@api/accounting/domain'
import { tomanToRial } from '@common/money'

import { AccountingSettings, InvoiceOrder } from '../ports'

export const INVOICE_JOB = 'invoice.create'

export interface InvoiceJobPayload {
    orderId: string
    orderNumber: number
    customer: {
        guid: string
        knownCustomerId: number | null
        knownAddressId: number | null
        addressFingerprint: string
        phoneNumber: string
        name: string
        lastName: string
        customerType: number
        address: {
            title: string
            text: string
            zipCode: string
            guid: string
            province: string
            city: string
            fallbackCityRef: number | null
        }
    }
    invoice: {
        guid: string
        saleType: number
        stockRef: number
        sellerPartyRef: number | null
        description: string
        attachAddress: boolean
        searchFrom: string
        items: {
            rowNumber: number
            itemId: number
            quantity: number
            fee: number
            price: number
            discount: number
            description: string | null
        }[]
        expectedNetPrice: number
    }
}

export interface InvoiceJobResult {
    invoiceId: number
    invoiceNumber: number
    customerId: number
    addressId: number | null
    createdCustomer: boolean
    recovered: boolean
    totalNetPrice: number
    netPriceMatches: boolean
}

export type InvoiceBuild = { ok: true; payload: InvoiceJobPayload } | { ok: false; reason: string }

const uuidFromHash = (h: string): string =>
    `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`

export function buildInvoicePayload(
    order: InvoiceOrder,
    link: ExternalCustomerLink | null,
    s: AccountingSettings,
): InvoiceBuild {
    const inv = s.invoicing
    if (inv.saleType === null || inv.stockId === null) return { ok: false, reason: 'invoicing is not configured' }

    const foreign = order.lines.filter((l) => l.externalSource !== s.provider || !l.externalId || !/^\d+$/.test(l.externalId))
    if (foreign.length > 0) {
        return { ok: false, reason: `no ${s.provider} item for: ${foreign.map((l) => l.sku).join(', ')} (manual variants), enter this order by hand` }
    }

    const money = (toman: number): number => (s.priceUnit === 'rial' ? tomanToRial(toman) : toman)

    const items = order.lines.map((l, i) => {
        const fee = money(l.originalUnitPrice)
        return {
            rowNumber: i + 1,
            itemId: Number(l.externalId),
            quantity: l.quantity,
            fee,
            price: fee * l.quantity,
            discount: money((l.originalUnitPrice - l.unitPrice) * l.quantity + l.couponAllocation), // product discount + coupon share
            description: null as string | null,
        }
    })

    const shippingOnInvoice = order.shippingFee > 0 && inv.shippingItemId !== null
    if (shippingOnInvoice) {
        const fee = money(order.shippingFee)
        items.push({ rowNumber: items.length + 1, itemId: inv.shippingItemId as number, quantity: 1, fee, price: fee, discount: 0, description: null })
    }

    const fingerprint = createHash('sha256').update(`${order.address.postalCode}|${order.address.text}`).digest('hex')
    const knownAddressMatches = link !== null && link.addressRef !== null && link.addressFingerprint === fingerprint
    const attachAddress = link === null || knownAddressMatches

    const notes = [`سفارش اینترنتی شماره ${order.orderNumber}`]
    if (order.shippingFee > 0 && !shippingOnInvoice) notes.push(`هزینه ارسال ${order.shippingFee} تومان (خارج از فاکتور)`)
    if (!attachAddress) notes.push(`آدرس تحویل: ${order.address.text} - کدپستی ${order.address.postalCode}`)

    const paidAt = order.paidAt ?? new Date()
    return {
        ok: true,
        payload: {
            orderId: order.orderId,
            orderNumber: order.orderNumber,
            customer: {
                guid: order.userId,
                knownCustomerId: link ? Number(link.externalCustomerId) : null,
                knownAddressId: knownAddressMatches ? Number(link.addressRef) : null,
                addressFingerprint: fingerprint,
                phoneNumber: order.recipient.phoneNumber,
                name: order.recipient.firstName,
                lastName: order.recipient.lastName,
                customerType: inv.customerType,
                address: {
                    title: 'آدرس سایت',
                    text: order.address.text,
                    zipCode: order.address.postalCode,
                    guid: uuidFromHash(fingerprint),
                    province: order.address.province,
                    city: order.address.city,
                    fallbackCityRef: inv.defaultCityRef,
                },
            },
            invoice: {
                guid: order.orderId,
                saleType: inv.saleType,
                stockRef: inv.stockId,
                sellerPartyRef: inv.sellerPartyId,
                description: notes.join(' - '),
                attachAddress,
                searchFrom: new Date(paidAt.getTime() - 24 * 60 * 60 * 1000).toISOString(),
                items,
                expectedNetPrice: items.reduce((sum, x) => sum + x.price - x.discount, 0),
            },
        },
    }
}