import {Module} from '@nestjs/common'
import {ProductModule} from '@api/product/product.module'
import {SessionModule} from '@api/session'
import {DatabaseModule} from '@common/db'
import {
    ACCOUNTING_SETTINGS,
    AGENT_KEY_SERVICE,
    AGENT_REPOSITORY,
    AUDIT_REPOSITORY,
    CUSTOMER_LINK_REPOSITORY,
    INVOICE_ORDERS,
    JOB_REPOSITORY,
    SYNC_REPOSITORY,
    VARIANT_INGEST,
} from '@common/di'

import {
    AccountingMaintenanceJob,
    AccountingUseCaseProviders,
    AgentAuthGuard,
    AgentRepository,
    AuditRepository,
    ConfigAccountingSettings,
    CustomerLinkRepository,
    JobRepository,
    NodeAgentKeyService,
    OrderModuleInvoiceOrders,
    ProductVariantIngest,
    SyncRepository,
} from './infrastructure'
import {AccountingAgentController, AdminAccountingController} from './presentation'
import {OrderModule} from "@api/order/order.module";

@Module({
    imports: [DatabaseModule, ProductModule, SessionModule, OrderModule],
    controllers: [AccountingAgentController, AdminAccountingController],
    providers: [
        {provide: AGENT_REPOSITORY, useClass: AgentRepository},
        {provide: SYNC_REPOSITORY, useClass: SyncRepository},
        {provide: JOB_REPOSITORY, useClass: JobRepository},
        {provide: AUDIT_REPOSITORY, useClass: AuditRepository},
        {provide: AGENT_KEY_SERVICE, useClass: NodeAgentKeyService},
        {provide: VARIANT_INGEST, useClass: ProductVariantIngest},
        {provide: ACCOUNTING_SETTINGS, useClass: ConfigAccountingSettings},
        {provide: CUSTOMER_LINK_REPOSITORY, useClass: CustomerLinkRepository},
        {provide: INVOICE_ORDERS, useClass: OrderModuleInvoiceOrders},
        ...AccountingUseCaseProviders,
        AgentAuthGuard,
        AccountingMaintenanceJob,
    ],
})
export class AccountingModule {
}
