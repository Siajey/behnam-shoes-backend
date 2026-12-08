import {randomUUID} from 'node:crypto'

import {
    InvalidVariantFieldError,
    InvalidVariantPriceError,
    InvalidVariantStockError,
    VariantNotOverriddenError
} from '../errors'
import {normalizeAttributes} from "@common/util";

export const MANUAL_VARIANT_SOURCE = 'manual'

export interface VariantOverride {
    by: string
    at: Date
}

export interface VariantAttribute {
    name: string
    value: string
}

export interface ExternalVariantSnapshot {
    title: string
    sku: string
    price: number
    stock: number
    isActive: boolean
    attributes: VariantAttribute[]
}

export interface VariantProps extends ExternalVariantSnapshot {
    id: string
    source: string
    externalId: string
    productId: string | null
    manualOverride: VariantOverride | null
    createdAt: Date
    updatedAt: Date
}

export interface NewManualVariant {
    sku: string
    title: string
    price: number
    stock: number
    isActive?: boolean
    attributes?: VariantAttribute[]
}

export interface VariantChanges {
    sku?: string
    title?: string
    price?: number
    stock?: number
    isActive?: boolean
    attributes?: VariantAttribute[]
}

export class Variant {
    private constructor(private props: VariantProps) {
    }

    static restore(props: VariantProps): Variant {
        return new Variant(props)
    }

    private static assertSnapshot(s: ExternalVariantSnapshot): void {
        Variant.cleanText(s.sku, 100, 'sku')
        Variant.cleanText(s.title, 255, 'title')

        if (!Number.isInteger(s.price) || s.price < 0) {
            throw new InvalidVariantPriceError()
        }

        if (!Number.isInteger(s.stock) || s.stock < 0) {
            throw new InvalidVariantStockError()
        }
    }

    static createFromExternal(source: string, externalId: string, snapshot: ExternalVariantSnapshot) {
        Variant.assertSnapshot(snapshot)
        const now = new Date()
        return new Variant({
            ...snapshot,
            attributes: normalizeAttributes(snapshot.attributes),
            id: randomUUID(),
            source,
            externalId,
            manualOverride: null,
            productId: null,
            createdAt: now,
            updatedAt: now,
        })
    }


    private static cleanText(value: string, max: number, field: string): string {
        const text = value.trim()
        if (text.length < 1 || text.length > max) {
            throw new InvalidVariantFieldError(field)
        }
        return text
    }

    get isManual(): boolean {
        return this.props.source === MANUAL_VARIANT_SOURCE
    }

    get manualOverride(): VariantOverride | null {
        return this.props.manualOverride
    }

    get hasManualOverride(): boolean {
        return this.props.manualOverride !== null
    }

    edit(changes: VariantChanges, actorId: string): void {
        const next: ExternalVariantSnapshot = {
            sku: changes.sku !== undefined ? Variant.cleanText(changes.sku, 100, 'sku') : this.props.sku,
            title: changes.title !== undefined ? Variant.cleanText(changes.title, 255, 'title') : this.props.title,
            price: changes.price ?? this.props.price,
            stock: changes.stock ?? this.props.stock,
            isActive: changes.isActive ?? this.props.isActive,
            attributes: changes.attributes ?? [...this.props.attributes],
        }
        Variant.assertSnapshot(next)

        const now = new Date()
        Object.assign(this.props, next, {attributes: normalizeAttributes(next.attributes), updatedAt: now})
        if (!this.isManual) this.props.manualOverride = {by: actorId, at: now}
    }

    releaseOverride(): void {
        if (!this.props.manualOverride) throw new VariantNotOverriddenError()
        this.props.manualOverride = null
        this.props.updatedAt = new Date()
    }

    static createManual(input: NewManualVariant): Variant {
        const snapshot: ExternalVariantSnapshot = {
            sku: Variant.cleanText(input.sku, 100, 'sku'),
            title: Variant.cleanText(input.title, 255, 'title'),
            price: input.price,
            stock: input.stock,
            isActive: input.isActive ?? true,
            attributes: input.attributes ?? [],
        }
        Variant.assertSnapshot(snapshot)

        const now = new Date()
        return new Variant({
            ...snapshot,
            attributes: normalizeAttributes(snapshot.attributes),
            id: randomUUID(),
            source: MANUAL_VARIANT_SOURCE,
            externalId: randomUUID(), // satisfies UNIQUE(source, external_id), nothing outside ever looks it up
            productId: null,
            manualOverride: null,
            createdAt: now,
            updatedAt: now,
        })
    }

    applySnapshot(snapshot: ExternalVariantSnapshot): void {
        Variant.assertSnapshot(snapshot)
        Object.assign(this.props, snapshot, {
            attributes: normalizeAttributes(snapshot.attributes),
            updatedAt: new Date(),
        })
    }

    isUpToDate(snapshot: ExternalVariantSnapshot): boolean {
        const incoming = normalizeAttributes(snapshot.attributes)
        const current = this.props.attributes
        const sameAttributes =
            incoming.length === current.length &&
            incoming.every((a) => current.some((c) => c.name === a.name && c.value === a.value))

        return (
            sameAttributes &&
            this.props.sku === snapshot.sku &&
            this.props.title === snapshot.title &&
            this.props.price === snapshot.price &&
            this.props.stock === snapshot.stock &&
            this.props.isActive === snapshot.isActive
        )
    }

    attribute(name: string): string | undefined {
        return this.props.attributes.find((a) => a.name === name)?.value
    }

    get id() {
        return this.props.id
    }

    get title() {
        return this.props.title
    }

    get source() {
        return this.props.source
    }

    get externalId() {
        return this.props.externalId
    }

    get sku() {
        return this.props.sku
    }

    get price() {
        return this.props.price
    }

    get stock() {
        return this.props.stock
    }

    get isActive() {
        return this.props.isActive
    }

    get attributes(): readonly VariantAttribute[] {
        return this.props.attributes
    }

    get productId() {
        return this.props.productId
    }

    get createdAt() {
        return this.props.createdAt
    }

    get updatedAt() {
        return this.props.updatedAt
    }

    get isAvailable(): boolean {
        return this.props.isActive && this.props.stock > 0
    }

    get isAssigned(): boolean {
        return this.props.productId !== null
    }

    deactivate(): void {
        this.props.isActive = false
        this.props.updatedAt = new Date()
    }

    assignTo(productId: string): void {
        this.props.productId = productId
        this.props.updatedAt = new Date()
    }

    unassign(): void {
        this.props.productId = null
        this.props.updatedAt = new Date()
    }

}