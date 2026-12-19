import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common'
import { FastifyRequest } from 'fastify'

import { AccountingAgent } from '@api/accounting/domain'
import { IAuthenticateAgent } from '@api/accounting/application'
import { AUTHENTICATE_AGENT } from '@common/di'

@Injectable()
export class AgentAuthGuard implements CanActivate {
  constructor(@Inject(AUTHENTICATE_AGENT) private readonly authenticate: IAuthenticateAgent) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<FastifyRequest & { agent?: AccountingAgent }>()
    const header = request.headers.authorization ?? ''
    request.agent = await this.authenticate.execute(
      header.startsWith('Bearer ') ? header.slice(7) : '',
    )
    return true
  }
}
