import {
  CHECK_READINESS,
  createProvider,
  GET_HEALTH_REPORT,
  HEALTH_CHECKER,
  HEALTH_PROBES,
} from '@common/di'

import { CheckReadinessUseCase, GetHealthReportUseCase, HealthChecker } from '../../application'

export const HealthUseCaseProviders = [
  createProvider<HealthChecker>(HEALTH_CHECKER, HealthChecker, [HEALTH_PROBES]),
  createProvider<CheckReadinessUseCase>(CHECK_READINESS, CheckReadinessUseCase, [HEALTH_CHECKER]),
  createProvider<GetHealthReportUseCase>(GET_HEALTH_REPORT, GetHealthReportUseCase, [
    HEALTH_CHECKER,
  ]),
]
