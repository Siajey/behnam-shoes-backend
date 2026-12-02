import {Inject, Injectable} from '@nestjs/common'
import {and, desc, eq, ilike, inArray, isNotNull, isNull, lt, ne, or} from 'drizzle-orm'

import {Database, DrizzleGetItemsQueryBuilder} from '@common/db'
import {CATALOG_CACHE, DATABASE} from '@common/di'
import {IVariantRepository, UnassignedVariantsCriteria, Variant, VariantSearchCriteria} from '@api/product/domain'

import {Executor, hydrateVariants} from './product-hydration'
import * as schema from '../models'
import {persistVariant} from "./product-persistence"
import {CatalogCache} from "../cache";

const escapeLike = (value: string): string => value.replace(/[\\%_]/g, '\\$&')

@Injectable()
export class VariantRepository implements IVariantRepository {
    constructor(
        @Inject(DATABASE) private readonly db: Database<typeof schema>,
        @Inject(CATALOG_CACHE) private readonly catalogCache: CatalogCache,
    ) {
    }

    async findById(id: string): Promise<Variant | null> {
        return (await this.findMany(eq(schema.variants.id, id)))[0] ?? null
    }

    findByIds(ids: string[]): Promise<Variant[]> {
        return ids.length ? this.findMany(inArray(schema.variants.id, ids)) : Promise.resolve([])
    }

    findByProductId(productId: string): Promise<Variant[]> {
        return this.findMany(eq(schema.variants.productId, productId))
    }

    async findByExternal(source: string, externalId: string): Promise<Variant | null> {
        return (
            (await this.findMany(
                and(eq(schema.variants.source, source), eq(schema.variants.externalId, externalId)),
            ))[0] ?? null
        )
    }

    async findUnassigned(
        criteria: UnassignedVariantsCriteria,
    ): Promise<{ variants: Variant[]; nextCursor: string | null }> {
        const builder = new DrizzleGetItemsQueryBuilder<never, 'createdAt'>(
            criteria,
            schema.variants,
            [],
            ['createdAt'],
        )
            .sort()
            .cursor()
            .pagination()

        const rows = await this.db
            .select()
            .from(schema.variants)
            .where(and(isNull(schema.variants.productId), builder.buildWhere()))
            .orderBy(...builder.orderBy)
            .limit(builder.pageSize + 1)

        const hasMore = rows.length > builder.pageSize
        const pageRows = hasMore ? rows.slice(0, builder.pageSize) : rows
        const last = pageRows[pageRows.length - 1]

        return {
            variants: await hydrateVariants(this.db, pageRows),
            nextCursor:
                hasMore && last
                    ? DrizzleGetItemsQueryBuilder.encodeCursor(
                        (last as Record<string, unknown>)[builder.sortField],
                        last.id,
                    )
                    : null,
        }
    }

    private async findMany(condition: ReturnType<typeof eq> | ReturnType<typeof and>): Promise<Variant[]> {
        const rows = await this.db.select().from(schema.variants).where(condition)
        return hydrateVariants(this.db as Executor, rows)
    }

    async save(variant: Variant): Promise<void> {
        await this.db.transaction((tx) => persistVariant(tx, variant))
        await this.catalogCache.invalidate()
    }

    async saveMany(variants: Variant[]): Promise<void> {
        await this.db.transaction(async (tx) => {
            for (const v of variants) await persistVariant(tx, v)
        })
        await this.catalogCache.invalidate()
    }

    findByExternalIds(source: string, externalIds: string[]): Promise<Variant[]> {
        if (externalIds.length === 0) return Promise.resolve([])
        return this.findMany(
            and(eq(schema.variants.source, source), inArray(schema.variants.externalId, externalIds)),
        )
    }

    findActiveBySource(source: string): Promise<Variant[]> {
        return this.findMany(and(eq(schema.variants.source, source), eq(schema.variants.isActive, true)))
    }

    async skuExists(sku: string, excludeId?: string): Promise<boolean> {
        const [row] = await this.db
            .select({id: schema.variants.id})
            .from(schema.variants)
            .where(and(eq(schema.variants.sku, sku), excludeId ? ne(schema.variants.id, excludeId) : undefined))
            .limit(1)
        return !!row
    }

    async search(criteria: VariantSearchCriteria): Promise<Variant[]> {
        const term = criteria.q?.trim()
        const like = term ? `%${escapeLike(term)}%` : null
        const v = schema.variants

        const rows = await this.db
            .select()
            .from(v)
            .where(
                and(
                    criteria.source ? eq(v.source, criteria.source) : undefined,
                    criteria.isActive !== undefined ? eq(v.isActive, criteria.isActive) : undefined,
                    criteria.assigned === true ? isNotNull(v.productId) : undefined,
                    criteria.assigned === false ? isNull(v.productId) : undefined,
                    criteria.overridden === true ? isNotNull(v.overriddenAt) : undefined,
                    criteria.overridden === false ? isNull(v.overriddenAt) : undefined,
                    criteria.productId ? eq(v.productId, criteria.productId) : undefined,
                    like ? or(ilike(v.sku, like), ilike(v.title, like)) : undefined,
                    criteria.nextCursor
                        ? or(
                            lt(v.createdAt, criteria.nextCursor.createdAt),
                            and(eq(v.createdAt, criteria.nextCursor.createdAt), lt(v.id, criteria.nextCursor.id)),
                        )
                        : undefined,
                ),
            )
            .orderBy(desc(v.createdAt), desc(v.id))
            .limit(criteria.limit)

        return hydrateVariants(this.db, rows)
    }

    async delete(id: string): Promise<void> {
        await this.db.delete(schema.variants).where(eq(schema.variants.id, id))
        await this.catalogCache.invalidate()
    }
}