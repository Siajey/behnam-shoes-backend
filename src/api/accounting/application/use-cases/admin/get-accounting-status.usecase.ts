import {IAgentRepository, IJobRepository, ISyncRepository} from '@api/accounting/domain'

import {AccountingStatus, IGetAccountingStatus} from '../../interfaces'
import {IAccountingSettings} from '../../ports'

export default class GetAccountingStatusUseCase implements IGetAccountingStatus {
    constructor(
        private readonly agents: IAgentRepository,
        private readonly syncs: ISyncRepository,
        private readonly jobs: IJobRepository,
        private readonly settings: IAccountingSettings,
    ) {
    }

    async execute(): Promise<AccountingStatus> {
        const now = new Date()
        const windowMs = this.settings.get().onlineWindowSeconds * 1000
        const [agents, lastSync, lastCompletedSync, jobCounts] = await Promise.all([
            this.agents.findAll(), this.syncs.findLast(), this.syncs.findLastCompleted(), this.jobs.countByStatus(),
        ])
        return {
            now,
            agents: agents.map((agent) => ({agent, status: agent.statusAt(now, windowMs)})),
            lastSync, lastCompletedSync, jobCounts,
        }
    }
}
