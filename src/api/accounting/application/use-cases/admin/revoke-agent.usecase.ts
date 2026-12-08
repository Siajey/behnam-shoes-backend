import {AccountingAgent, AgentNotFoundError, IAgentRepository} from '@api/accounting/domain'

import {IRevokeAgent} from '../../interfaces'
import {AuditWriter} from '../../services'

export default class RevokeAgentUseCase implements IRevokeAgent {
    constructor(
        private readonly agents: IAgentRepository,
        private readonly audit: AuditWriter,
    ) {
    }

    async execute(agentId: string, actorId: string): Promise<AccountingAgent> {
        const agent = await this.agents.findById(agentId)
        if (!agent) throw new AgentNotFoundError({agentId})

        agent.revoke(new Date())
        await this.agents.save(agent)
        await this.audit.write({
            event: 'agent.revoked',
            level: 'warn',
            summary: `Agent ${agent.name} revoked`,
            agentId,
            data: {by: actorId}
        })
        return agent
    }
}
