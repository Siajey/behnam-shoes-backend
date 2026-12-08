import { and, eq } from 'drizzle-orm'
import { Inject, Injectable } from '@nestjs/common'

import { ExternalCustomerLink, ICustomerLinkRepository } from '@api/accounting/domain'
import {  Database } from '@common/db'
import { DATABASE } from '@common/di'

import * as schema from '../models'


const c = schema.accountingCustomers

@Injectable()
export class CustomerLinkRepository implements ICustomerLinkRepository {
    constructor(@Inject(DATABASE) private readonly db: Database<typeof schema>) {}

    async find(userId: string, provider: string): Promise<ExternalCustomerLink | null> {
        const [row] = await this.db.select().from(c).where(and(eq(c.userId, userId), eq(c.provider, provider))).limit(1)
        return row
            ? {
                userId: row.userId, provider: row.provider, externalCustomerId: row.externalCustomerId,
                addressRef: row.addressRef, addressFingerprint: row.addressFingerprint,
            }
            : null
    }

    async save(link: ExternalCustomerLink): Promise<void> {
        await this.db
            .insert(c)
            .values(link)
            .onConflictDoUpdate({
                target: [c.userId, c.provider],
                set: {
                    externalCustomerId: link.externalCustomerId,
                    addressRef: link.addressRef,
                    addressFingerprint: link.addressFingerprint,
                    updatedAt: new Date(),
                },
            })
    }
}