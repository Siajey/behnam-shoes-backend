import { Inject, Injectable } from '@nestjs/common'
import { asc, eq, inArray, sql } from 'drizzle-orm'

import {
    InsufficientStockError, IStockRepository, MANUAL_VARIANT_SOURCE, StockItem, StockReserveMode,
    StockShortage,
} from '@api/product/domain'

import { Database } from '@common/db'
import { DATABASE } from '@common/di'
import * as schema from '../models'

@Injectable()
export class StockRepository implements IStockRepository {
    constructor(@Inject(DATABASE) private readonly db: Database<typeof schema>) {}

    async reserve(orderId: string, items: StockItem[], mode: StockReserveMode): Promise<StockShortage[]> {
        const wanted = new Map<string, number>()
        for (const item of items) wanted.set(item.variantId, (wanted.get(item.variantId) ?? 0) + item.quantity)
        if (wanted.size === 0) return []

        return this.db.transaction(async (tx) => {
            const rows = await tx
                .select({
                    id: schema.variants.id,
                    stock: schema.variants.stock,
                    source: schema.variants.source,
                    overriddenAt: schema.variants.overriddenAt,
                })
                .from(schema.variants)
                .where(inArray(schema.variants.id, [...wanted.keys()]))
                .orderBy(asc(schema.variants.id))
                .for('update')

            const [already] = await tx
                .select({ orderId: schema.stockReservations.orderId })
                .from(schema.stockReservations)
                .where(eq(schema.stockReservations.orderId, orderId))
                .limit(1)
            if (already) return []

            const plan = rows

                .filter((row) => row.source === MANUAL_VARIANT_SOURCE || row.overriddenAt !== null)
                .map((row) => {
                    const requested = wanted.get(row.id) as number
                    return { variantId: row.id, requested, take: Math.min(row.stock, requested) }
                })

            const short = plan.filter((p) => p.take < p.requested)
            if (mode === 'strict' && short.length > 0) {
                throw new InsufficientStockError(short.map((p) => p.variantId)) // rolls everything back
            }

            for (const p of plan.filter((x) => x.take > 0)) {
                await tx
                    .update(schema.variants)
                    .set({ stock: sql`${schema.variants.stock} - ${p.take}`, updatedAt: new Date() })
                    .where(eq(schema.variants.id, p.variantId))
                await tx
                    .insert(schema.stockReservations)
                    .values({ orderId, variantId: p.variantId, quantity: p.take })
            }

            return short.map((p) => ({ variantId: p.variantId, requested: p.requested, reserved: p.take }))
        })
    }

    async release(orderId: string): Promise<number> {
        return this.db.transaction(async (tx) => {

            const taken = await tx
                .delete(schema.stockReservations)
                .where(eq(schema.stockReservations.orderId, orderId))
                .returning({ variantId: schema.stockReservations.variantId, quantity: schema.stockReservations.quantity })

            for (const r of [...taken].sort((a, b) => a.variantId.localeCompare(b.variantId))) {
                await tx
                    .update(schema.variants)
                    .set({ stock: sql`${schema.variants.stock} + ${r.quantity}`, updatedAt: new Date() })
                    .where(eq(schema.variants.id, r.variantId))
            }
            return taken.length
        })
    }
}