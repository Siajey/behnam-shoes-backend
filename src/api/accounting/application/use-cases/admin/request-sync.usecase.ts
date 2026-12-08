import {IAgentRepository, NoActiveAgentError} from '@api/accounting/domain'

import {IRequestSync} from '../../interfaces'
import {AuditWriter} from '../../services'

export default class RequestSyncUseCase implements IRequestSync {
    constructor(
        private readonly agents: IAgentRepository,
        private readonly audit: AuditWriter,
    ) {
    }

    async execute(actorId: string): Promise<{ agents: number }> {
        const active = await this.agents.findActive()
        if (active.length === 0) throw new NoActiveAgentError()

        const now = new Date()
        for (const agent of active) {
            agent.requestSync(now)
            await this.agents.save(agent)
        }
        await this.audit.write({event: 'sync.requested', summary: 'An admin asked for a sync', data: {by: actorId}})
        return {agents: active.length}
    }
}
