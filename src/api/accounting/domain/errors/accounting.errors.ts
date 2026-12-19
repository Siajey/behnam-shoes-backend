import { AppError, ConflictError, NotFoundError, ValidationError } from '@common/errors'

export class AgentUnauthorizedError extends AppError {
  constructor() {
    super({
      message: 'errors.accounting.agentUnauthorized',
      code: 'ACCOUNTING_AGENT_UNAUTHORIZED',
      status: 401,
    })
  }
}

export class AgentNotFoundError extends NotFoundError {
  constructor(details?: unknown) {
    super({
      message: 'errors.accounting.agentNotFound',
      code: 'ACCOUNTING_AGENT_NOT_FOUND',
      details,
    })
  }
}

export class InvalidAgentError extends ValidationError {
  constructor(reason: string) {
    super({
      message: 'errors.accounting.invalidAgent',
      code: 'ACCOUNTING_INVALID_AGENT',
      details: { reason },
    })
  }
}

export class SyncInProgressError extends ConflictError {
  constructor() {
    super({ message: 'errors.accounting.syncInProgress', code: 'ACCOUNTING_SYNC_IN_PROGRESS' })
  }
}

export class SyncNotFoundError extends NotFoundError {
  constructor(details?: unknown) {
    super({ message: 'errors.accounting.syncNotFound', code: 'ACCOUNTING_SYNC_NOT_FOUND', details })
  }
}

export class SyncNotRunningError extends ConflictError {
  constructor() {
    super({ message: 'errors.accounting.syncNotRunning', code: 'ACCOUNTING_SYNC_NOT_RUNNING' })
  }
}

export class SyncIncompleteError extends ConflictError {
  constructor() {
    super({ message: 'errors.accounting.syncIncomplete', code: 'ACCOUNTING_SYNC_INCOMPLETE' })
  }
}

export class JobNotFoundError extends NotFoundError {
  constructor(details?: unknown) {
    super({ message: 'errors.accounting.jobNotFound', code: 'ACCOUNTING_JOB_NOT_FOUND', details })
  }
}

export class JobNotRetryableError extends ConflictError {
  constructor() {
    super({ message: 'errors.accounting.jobNotRetryable', code: 'ACCOUNTING_JOB_NOT_RETRYABLE' })
  }
}

export class NoActiveAgentError extends ConflictError {
  constructor() {
    super({ message: 'errors.accounting.noActiveAgent', code: 'ACCOUNTING_NO_ACTIVE_AGENT' })
  }
}
