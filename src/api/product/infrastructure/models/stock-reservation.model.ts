import { sql } from 'drizzle-orm'
import { check, index, integer, pgTable, primaryKey, uuid } from 'drizzle-orm/pg-core'

import { timestamptz } from '@common/db'

import { variants } from './variant.model'

export const stockReservations = pgTable(
    'stock_reservations',
    {
        orderId: uuid('order_id').notNull(),
        variantId: uuid('variant_id')
            .notNull()
            .references(() => variants.id, { onDelete: 'cascade' }),
        quantity: integer('quantity').notNull(),
        createdAt: timestamptz('created_at').notNull().defaultNow(),
    },
    (t) => [
        primaryKey({ columns: [t.orderId, t.variantId] }),
        index('stock_reservations_variant_idx').on(t.variantId),
        check('stock_reservations_quantity_positive', sql`${t.quantity} > 0`),
    ],
)