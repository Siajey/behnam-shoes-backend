import {IAgentRepository, ISyncRepository} from '@api/accounting/domain'
import {ILogger} from '@common/logger'

import {STALE_SYNC_MS} from '../../helpers'
import {IAccountingSettings} from '../../ports'
import {AuditWriter} from '../../services'
import {IWatchAgents} from "../../interfaces";

export default class WatchAgentsUseCase implements IWatchAgents {
    constructor(
        private readonly agents: IAgentRepository,
        private readonly syncs: ISyncRepository,
        private readonly settings: IAccountingSettings,
        private readonly audit: AuditWriter,
        private readonly logger: ILogger,
    ) {
    }

    async execute(): Promise<void> {
        const now = new Date()

        const quiet = await this.agents.findStale(new Date(now.getTime() - this.settings.get().onlineWindowSeconds * 1000))
        for (const agent of quiet) {
            agent.markOffline(now)
            await this.agents.save(agent)
            await this.audit.write({
                event: 'agent.offline',
                level: 'warn',
                summary: `Agent ${agent.name} stopped answering`,
                agentId: agent.id
            })
            void this.logger.warn('An accounting agent went offline', {
                module: 'WatchAgentsUseCase',
                operation: 'execute',
                event: 'accounting.agent.offline',
                resourceId: agent.id,
            })
        }

        for (const run of await this.syncs.findStaleRunning(new Date(now.getTime() - STALE_SYNC_MS))) {
            run.abandon(now)
            await this.syncs.save(run)
            await this.audit.write({
                event: 'sync.abandoned',
                level: 'warn',
                summary: 'A sync stopped making progress',
                agentId: run.agentId,
                data: {syncId: run.id}
            })
        }
    }
}
