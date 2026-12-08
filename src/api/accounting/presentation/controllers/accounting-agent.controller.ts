import {Body, Controller, Inject, Ip, Param, Post, UseGuards} from '@nestjs/common'
import {Throttle} from '@nestjs/throttler'

import {
    IClaimJobs,
    ICompleteJob,
    ICompleteSync,
    IFailJob,
    IFailSync,
    IHeartbeat,
    IReceiveSyncBatch,
    IStartSync,
} from '@api/accounting/application'
import {AccountingAgent} from '@api/accounting/domain'
import {AgentAuthGuard} from '@api/accounting/infrastructure'
import {SuccessResponse} from '@common/api'
import {
    CLAIM_JOBS,
    COMPLETE_JOB,
    COMPLETE_SYNC,
    FAIL_JOB,
    FAIL_SYNC,
    HEARTBEAT,
    RECEIVE_SYNC_BATCH,
    START_SYNC,
} from '@common/di'
import {ZodValidationPipe} from '@common/validations'

import {ReqAgent} from '../decorators'
import {
    ClaimJobsBody,
    ClaimJobsSchema,
    CompleteJobBody,
    CompleteJobSchema,
    CompleteSyncBody,
    CompleteSyncSchema,
    FailJobBody,
    FailJobSchema,
    FailSyncBody,
    FailSyncSchema,
    HeartbeatBody,
    HeartbeatSchema,
    IdParamSchema,
    StartSyncBody,
    StartSyncSchema,
    SyncBatchBody,
    SyncBatchSchema,
} from '../dto'
import {AccountingPresenter} from '../presenters'

const idPipe = new ZodValidationPipe(IdParamSchema)
const MESSAGE = 'common.accounting.agentSuccess'

const ok = (code: string, path: string, data: unknown) =>
    new SuccessResponse({messageObj: {message: MESSAGE}, code, path, data})

@Controller('accounting/agent')
@UseGuards(AgentAuthGuard)
@Throttle({default: {ttl: 60_000, limit: 600}})
export default class AccountingAgentController {
    constructor(
        @Inject(HEARTBEAT) private readonly heartbeat: IHeartbeat,
        @Inject(START_SYNC) private readonly startSync: IStartSync,
        @Inject(RECEIVE_SYNC_BATCH) private readonly receiveBatch: IReceiveSyncBatch,
        @Inject(COMPLETE_SYNC) private readonly completeSync: ICompleteSync,
        @Inject(FAIL_SYNC) private readonly failSync: IFailSync,
        @Inject(CLAIM_JOBS) private readonly claimJobs: IClaimJobs,
        @Inject(COMPLETE_JOB) private readonly completeJob: ICompleteJob,
        @Inject(FAIL_JOB) private readonly failJob: IFailJob,
    ) {
    }

    @Post('heartbeat')
    async heartbeatController(
        @ReqAgent() agent: AccountingAgent,
        @Ip() ip: string,
        @Body(new ZodValidationPipe(HeartbeatSchema)) body: HeartbeatBody,
    ) {
        const r = await this.heartbeat.execute(agent, body, ip)
        return ok('ACCOUNTING_HEARTBEAT', '/accounting/agent/heartbeat', {...r, serverTime: r.serverTime.toISOString()})
    }

    @Post('sync/start')
    async startController(
        @ReqAgent() agent: AccountingAgent,
        @Body(new ZodValidationPipe(StartSyncSchema)) body: StartSyncBody,
    ) {
        return ok('ACCOUNTING_SYNC_START', '/accounting/agent/sync/start', await this.startSync.execute(agent, body.trigger))
    }

    @Post('sync/:id/items')
    async batchController(
        @ReqAgent() agent: AccountingAgent,
        @Param('id', idPipe) id: string,
        @Body(new ZodValidationPipe(SyncBatchSchema)) body: SyncBatchBody,
    ) {
        return ok('ACCOUNTING_SYNC_BATCH', `/accounting/agent/sync/${id}/items`, await this.receiveBatch.execute(agent, id, body.items))
    }

    @Post('sync/:id/complete')
    async completeController(
        @ReqAgent() agent: AccountingAgent,
        @Param('id', idPipe) id: string,
        @Body(new ZodValidationPipe(CompleteSyncSchema)) body: CompleteSyncBody,
    ) {
        const run = await this.completeSync.execute(agent, id, body)
        return ok('ACCOUNTING_SYNC_COMPLETE', `/accounting/agent/sync/${id}/complete`, AccountingPresenter.sync(run))
    }

    @Post('sync/:id/fail')
    async failController(
        @ReqAgent() agent: AccountingAgent,
        @Param('id', idPipe) id: string,
        @Body(new ZodValidationPipe(FailSyncSchema)) body: FailSyncBody,
    ) {
        await this.failSync.execute(agent, id, body.error)
        return ok('ACCOUNTING_SYNC_FAIL', `/accounting/agent/sync/${id}/fail`, null)
    }

    @Post('jobs/claim')
    async claimController(
        @ReqAgent() agent: AccountingAgent,
        @Body(new ZodValidationPipe(ClaimJobsSchema)) body: ClaimJobsBody,
    ) {
        const jobs = await this.claimJobs.execute(agent, body)
        return ok('ACCOUNTING_JOBS_CLAIM', '/accounting/agent/jobs/claim', jobs.map(AccountingPresenter.agentJob))
    }

    @Post('jobs/:id/complete')
    async jobCompleteController(
        @ReqAgent() agent: AccountingAgent,
        @Param('id', idPipe) id: string,
        @Body(new ZodValidationPipe(CompleteJobSchema)) body: CompleteJobBody,
    ) {
        await this.completeJob.execute(agent, id, body.result)
        return ok('ACCOUNTING_JOB_COMPLETE', `/accounting/agent/jobs/${id}/complete`, null)
    }

    @Post('jobs/:id/fail')
    async jobFailController(
        @ReqAgent() agent: AccountingAgent,
        @Param('id', idPipe) id: string,
        @Body(new ZodValidationPipe(FailJobSchema)) body: FailJobBody,
    ) {
        await this.failJob.execute(agent, id, body)
        return ok('ACCOUNTING_JOB_FAIL', `/accounting/agent/jobs/${id}/fail`, null)
    }
}
