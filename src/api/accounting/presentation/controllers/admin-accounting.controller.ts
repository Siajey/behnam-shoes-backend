import {Body, Controller, Get, HttpStatus, Inject, Param, Post, Query} from '@nestjs/common'

import {
    ICreateAgent, IEnqueueDiagnosticJob,
    IGetAccountingStatus,
    IGetSync,
    IListAudit,
    IListJobs,
    IListSyncs,
    IRequestSync,
    IRetryJob,
    IRevokeAgent,
    IResolveJob
} from '@api/accounting/application'
import {User} from '@api/users/domain'
import {SuccessResponse} from '@common/api'
import {AdminOnly, AdminWriteOnly, ReqUser} from '@common/decorator'
import {
    CREATE_AGENT, ENQUEUE_DIAGNOSTIC_JOB,
    GET_ACCOUNTING_STATUS,
    GET_SYNC,
    LIST_AUDIT,
    LIST_JOBS,
    LIST_SYNCS,
    REQUEST_SYNC, RESOLVE_JOB,
    RETRY_JOB,
    REVOKE_AGENT,
} from '@common/di'
import {ZodValidationPipe} from '@common/validations'

import {
    AuditQuery,
    AuditQuerySchema,
    CreateAgentBody,
    CreateAgentSchema,
    IdParamSchema,
    JobsQuery,
    JobsQuerySchema,
    PagingQuery,
    PagingQuerySchema, ResolveJobBody, ResolveJobSchema,
    SyncDetailQuery,
    SyncDetailQuerySchema,
} from '../dto'
import {AccountingPresenter as P} from '../presenters'

const idPipe = new ZodValidationPipe(IdParamSchema)

@Controller('admin/accounting')
export default class AdminAccountingController {
    constructor(
        @Inject(GET_ACCOUNTING_STATUS) private readonly getStatus: IGetAccountingStatus,
        @Inject(CREATE_AGENT) private readonly createAgent: ICreateAgent,
        @Inject(REVOKE_AGENT) private readonly revokeAgent: IRevokeAgent,
        @Inject(REQUEST_SYNC) private readonly requestSync: IRequestSync,
        @Inject(LIST_SYNCS) private readonly listSyncs: IListSyncs,
        @Inject(GET_SYNC) private readonly getSync: IGetSync,
        @Inject(LIST_AUDIT) private readonly listAudit: IListAudit,
        @Inject(LIST_JOBS) private readonly listJobs: IListJobs,
        @Inject(RETRY_JOB) private readonly retryJob: IRetryJob,
        @Inject(ENQUEUE_DIAGNOSTIC_JOB) private readonly enqueueDiagnostic: IEnqueueDiagnosticJob,
        @Inject(RESOLVE_JOB) private readonly resolveJob: IResolveJob,
    ) {
    }

    @Get('status')
    @AdminOnly()
    async statusController() {
        const s = await this.getStatus.execute()
        return new SuccessResponse({
            messageObj: {message: 'common.accounting.statusSuccess'},
            code: 'ACCOUNTING_STATUS_SUCCESS',
            path: '/admin/accounting/status',
            data: {
                now: s.now.toISOString(),
                agents: s.agents.map((v) => P.agent(v.agent, v.status)),
                lastSync: s.lastSync ? P.sync(s.lastSync) : null,
                lastCompletedSync: s.lastCompletedSync ? P.sync(s.lastCompletedSync) : null,
                dataAgeSeconds: s.lastCompletedSync?.finishedAt
                    ? Math.round((s.now.getTime() - s.lastCompletedSync.finishedAt.getTime()) / 1000)
                    : null,
                jobs: s.jobCounts,
            },
        })
    }

    @Post('agents')
    @AdminWriteOnly()
    async createAgentController(
        @Body(new ZodValidationPipe(CreateAgentSchema)) body: CreateAgentBody,
        @ReqUser() user: User,
    ) {
        const {agent, token} = await this.createAgent.execute(body, user.id)
        return new SuccessResponse({
            messageObj: {message: 'common.accounting.agentCreateSuccess'},
            code: 'ACCOUNTING_AGENT_CREATE_SUCCESS',
            path: '/admin/accounting/agents',
            status: HttpStatus.CREATED,
            data: {agent: P.agent(agent, 'never_connected'), token},
        })
    }

    @Post('agents/:id/revoke')
    @AdminWriteOnly()
    async revokeController(@Param('id', idPipe) id: string, @ReqUser() user: User) {
        const agent = await this.revokeAgent.execute(id, user.id)
        return new SuccessResponse({
            messageObj: {message: 'common.accounting.agentRevokeSuccess'},
            code: 'ACCOUNTING_AGENT_REVOKE_SUCCESS',
            path: `/admin/accounting/agents/${id}/revoke`,
            data: P.agent(agent, 'revoked'),
        })
    }

    @Post('sync-request')
    @AdminWriteOnly()
    async syncRequestController(@ReqUser() user: User) {
        return new SuccessResponse({
            messageObj: {message: 'common.accounting.syncRequestSuccess'},
            code: 'ACCOUNTING_SYNC_REQUEST_SUCCESS',
            path: '/admin/accounting/sync-request',
            data: await this.requestSync.execute(user.id),
        })
    }

    @Get('syncs')
    @AdminOnly()
    async syncsController(@Query(new ZodValidationPipe(PagingQuerySchema)) query: PagingQuery) {
        return new SuccessResponse({
            messageObj: {message: 'common.accounting.syncListSuccess'},
            code: 'ACCOUNTING_SYNC_LIST_SUCCESS',
            path: '/admin/accounting/syncs',
            data: P.paged(await this.listSyncs.execute(query), query, P.sync),
        })
    }

    @Get('syncs/:id')
    @AdminOnly()
    async syncController(
        @Param('id', idPipe) id: string,
        @Query(new ZodValidationPipe(SyncDetailQuerySchema)) query: SyncDetailQuery,
    ) {
        const {run, changes} = await this.getSync.execute(id, query.kind, query)
        return new SuccessResponse({
            messageObj: {message: 'common.accounting.syncGetSuccess'},
            code: 'ACCOUNTING_SYNC_GET_SUCCESS',
            path: `/admin/accounting/syncs/${id}`,
            data: {sync: P.sync(run), changes: P.paged(changes, query, P.change)},
        })
    }

    @Get('audit')
    @AdminOnly()
    async auditController(@Query(new ZodValidationPipe(AuditQuerySchema)) query: AuditQuery) {
        return new SuccessResponse({
            messageObj: {message: 'common.accounting.auditSuccess'},
            code: 'ACCOUNTING_AUDIT_SUCCESS',
            path: '/admin/accounting/audit',
            data: P.paged(await this.listAudit.execute({
                event: query.event,
                level: query.level
            }, query), query, P.audit),
        })
    }

    @Get('jobs')
    @AdminOnly()
    async jobsController(@Query(new ZodValidationPipe(JobsQuerySchema)) query: JobsQuery) {
        return new SuccessResponse({
            messageObj: {message: 'common.accounting.jobListSuccess'},
            code: 'ACCOUNTING_JOB_LIST_SUCCESS',
            path: '/admin/accounting/jobs',
            data: P.paged(await this.listJobs.execute({status: query.status, type: query.type,orderId: query.orderId}, query), query, P.job),
        })
    }


    @Post('jobs/:id/retry')
    @AdminWriteOnly()
    async retryController(@Param('id', idPipe) id: string, @ReqUser() user: User) {
        return new SuccessResponse({
            messageObj: {message: 'common.accounting.jobRetrySuccess'},
            code: 'ACCOUNTING_JOB_RETRY_SUCCESS',
            path: `/admin/accounting/jobs/${id}/retry`,
            data: P.job(await this.retryJob.execute(id, user.id)),
        })
    }

    @Post('jobs/ping')
    @AdminWriteOnly()
    async pingController(@ReqUser() user: User) {
        return this.diagnostic('ping', 'common.accounting.diagnosticSuccess', user)
    }

    @Post('jobs/reference-data')
    @AdminWriteOnly()
    async referenceDataController(@ReqUser() user: User) {
        return this.diagnostic('reference-data', 'common.accounting.diagnosticSuccess', user)
    }

    @Post('jobs/:id/resolve')
    @AdminWriteOnly()
    async resolveController(
        @Param('id', idPipe) id: string,
        @Body(new ZodValidationPipe(ResolveJobSchema)) body: ResolveJobBody,
        @ReqUser() user: User,
    ) {
        return new SuccessResponse({
            messageObj: { message: 'common.accounting.jobResolveSuccess' },
            code: 'ACCOUNTING_JOB_RESOLVE_SUCCESS',
            path: `/admin/accounting/jobs/${id}/resolve`,
            data: P.job(await this.resolveJob.execute(id, body.note, user.id)),
        })
    }

    private async diagnostic(type: 'ping' | 'reference-data', message: string, user: User) {
        return new SuccessResponse({
            messageObj: { message },
            code: 'ACCOUNTING_DIAGNOSTIC_SUCCESS',
            path: `/admin/accounting/jobs/${type}`,
            status: HttpStatus.CREATED,
            data: P.job(await this.enqueueDiagnostic.execute(type, user.id)),
        })
    }
}
