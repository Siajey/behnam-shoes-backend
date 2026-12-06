import { sql } from 'drizzle-orm'
import {
    boolean,
    check,
    index, integer, pgEnum, pgTable, smallint, uniqueIndex, uuid, varchar,
} from 'drizzle-orm/pg-core'

import { commonTimestamps, timestamptz } from '@common/db'
import {PRODUCT_STATUSES, PRODUCT_TYPES, SHOE_GENDERS} from '@api/product/domain'

import { brands } from './brand.model'
import { categories } from './category.model'

export const productStats = pgTable(
    'product_stats',
    {
        productId: uuid('product_id')
            .primaryKey()
            .references(() => products.id, { onDelete: 'cascade' }),
        unitsSold: integer('units_sold').notNull().default(0),
        favoritesAdded: integer('favorites_added').notNull().default(0),
        isBestSeller: boolean('is_best_seller').notNull().default(false),
        isPopular: boolean('is_popular').notNull().default(false),
        computedAt: timestamptz('computed_at').notNull().defaultNow(),
    },
    (t) => [
        index('product_stats_best_seller_idx').on(t.isBestSeller),
        index('product_stats_popular_idx').on(t.isPopular),
    ],
)


export const productStatusEnum = pgEnum('product_status', PRODUCT_STATUSES)
export const productTypeEnum = pgEnum('product_type', PRODUCT_TYPES)
export const shoeGenderEnum = pgEnum('shoe_gender', SHOE_GENDERS)

export const products = pgTable(
    'products',
    {
        id: uuid('id').primaryKey().defaultRandom(),
        type: productTypeEnum('type').notNull(),
        name: varchar('name', { length: 200 }).notNull(),
        slug: varchar('slug', { length: 220 }).notNull(),
        description: varchar('description', { length: 5000 }).notNull(),
        status: productStatusEnum('status').notNull().default('draft'),
        categoryId: uuid('category_id').references(() => categories.id, { onDelete: 'restrict' }),
        brandId: uuid('brand_id').references(() => brands.id, { onDelete: 'restrict' }),
        publishedAt: timestamptz('published_at'),
        ...commonTimestamps,
    },
    (t) => [
        uniqueIndex('products_slug_uq').on(t.slug),
        index('products_status_created_at_idx').on(t.status, t.createdAt.desc(), t.id.desc()),
        index('products_name_id_idx').on(t.name, t.id),
        index('products_category_id_idx').on(t.categoryId),
        index('products_brand_id_idx').on(t.brandId),
        index('products_name_trgm_idx').using('gin', sql`${t.name} gin_trgm_ops`),
    ],
)

export const productImages = pgTable(
    'product_images',
    {
        id: uuid('id').primaryKey().defaultRandom(),
        productId: uuid('product_id')
            .notNull()
            .references(() => products.id, { onDelete: 'cascade' }),
        fileKey: varchar('file_key', { length: 255 }).notNull(),
        altText: varchar('alt_text', { length: 255 }),
        position: smallint('position').notNull(),
    },
    (t) => [uniqueIndex('product_images_product_position_uq').on(t.productId, t.position)],
)

export const shoeProductDetails = pgTable(
    'shoe_product_details',
    {
        productId: uuid('product_id')
            .primaryKey()
            .references(() => products.id, { onDelete: 'cascade' }),
        gender: shoeGenderEnum('gender').notNull(),
        upperMaterial: varchar('upper_material', { length: 100 }), // was `material`
        soleMaterial: varchar('sole_material', { length: 100 }),
        usage: varchar('usage', { length: 100 }),
        countryOfOrigin: varchar('country_of_origin', { length: 60 }),
        closureType: varchar('closure_type', { length: 60 }),
        weightGrams: integer('weight_grams'),
    },
    (t) => [check('shoe_weight_range', sql`${t.weightGrams} is null or ${t.weightGrams} between 1 and 10000`)],
)