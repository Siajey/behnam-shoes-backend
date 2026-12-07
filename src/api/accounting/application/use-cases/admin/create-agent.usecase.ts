import {AccountingAgent, IAgentRepository} from '@api/accounting/domain'

import {ICreateAgent} from '../../interfaces'
import {IAgentKeyService} from '../../ports'
import {AuditWriter} from '../../services'

export default class CreateAgentUseCase implements ICreateAgent {
    constructor(
        private readonly agents: IAgentRepository,
        private readonly keys: IAgentKeyService,
        private readonly audit: AuditWriter,
    ) {
    }

    async execute(command: { name: string; provider: string }, actorId: string) {
        const key = this.keys.generate()
        const agent = AccountingAgent.register({...command, createdBy: actorId}, {keyId: key.keyId, hash: key.hash})
        await this.agents.save(agent)

        await this.audit.write({
            event: 'agent.created',
            summary: `Agent ${agent.name} created`,
            agentId: agent.id,
            data: {by: actorId}
        })
        return {agent, token: key.token}
    }
}
