// presentation/decorators/req-agent.decorator.ts
import {createParamDecorator, ExecutionContext} from '@nestjs/common'
import {AccountingAgent} from '@api/accounting/domain'

export const ReqAgent = createParamDecorator(
    (_data: unknown, context: ExecutionContext): AccountingAgent =>
        context.switchToHttp().getRequest<{ agent: AccountingAgent }>().agent,
)
