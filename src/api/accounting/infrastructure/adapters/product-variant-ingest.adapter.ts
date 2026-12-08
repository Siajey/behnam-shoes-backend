import {Inject, Injectable} from '@nestjs/common'

import {ExternalVariantInput, IDeactivateMissingVariants, IUpsertVariantsFromExternal,} from '@api/product/application'
import {DEACTIVATE_MISSING_VARIANTS, UPSERT_VARIANTS_FROM_EXTERNAL} from '@common/di'
import {IngestResult, IVariantIngest} from '@api/accounting/application'

@Injectable()
export class ProductVariantIngest implements IVariantIngest {
    constructor(
        @Inject(UPSERT_VARIANTS_FROM_EXTERNAL) private readonly upsertVariants: IUpsertVariantsFromExternal,
        @Inject(DEACTIVATE_MISSING_VARIANTS) private readonly deactivateVariants: IDeactivateMissingVariants,
    ) {
    }

    async upsert(source: string, items: ExternalVariantInput[]): Promise<IngestResult> {
        const r = await this.upsertVariants.execute({source, items})
        return {
            created: r.created,
            updated: r.updated,
            unchanged: r.unchanged,
            overridden: r.overridden,
            rejected: r.rejectedExternalIds.length,
            changes: r.changes
        }
    }

    async deactivateMissing(source: string, presentExternalIds: string[]) {
        const r = await this.deactivateVariants.execute({source, presentExternalIds})
        return {
            deactivated: r.deactivatedItems
        }
    }
}
