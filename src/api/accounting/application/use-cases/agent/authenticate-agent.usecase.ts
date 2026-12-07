import {AccountingAgent, AgentUnauthorizedError, IAgentRepository} from '@api/accounting/domain'

import {IAuthenticateAgent} from '../../interfaces'
import {IAgentKeyService} from '../../ports'

export default class AuthenticateAgentUseCase implements IAuthenticateAgent {
    constructor(
        private readonly agents: IAgentRepository,
        private readonly keys: IAgentKeyService,
    ) {
    }

    async execute(token: string): Promise<AccountingAgent> {
        const parsed = this.keys.parse(token)
        const agent = parsed ? await this.agents.findByKeyId(parsed.keyId) : null
        if (!parsed || !agent || !agent.isActive || !this.keys.matches(agent.keyHash, parsed.secret)) {
            throw new AgentUnauthorizedError()
        }
        return agent
    }
}
