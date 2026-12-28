import { monitorEventLoopDelay } from 'node:perf_hooks'
import { getHeapStatistics } from 'node:v8'
import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common'

import { ConfigProvider } from '@common/configuration'
import { CONFIG_PROVIDER } from '@common/di'

import { IHealthProbe, ProbeOutcome } from '../../application'

const MB = 1024 * 1024

@Injectable()
export class ProcessProbe implements IHealthProbe, OnModuleDestroy {
  readonly name = 'process'
  readonly group = 'infrastructure'
  readonly critical = false
  readonly timeoutMs = 1000
  readonly cacheSeconds = 10

  private readonly histogram = monitorEventLoopDelay({ resolution: 20 })

  constructor(@Inject(CONFIG_PROVIDER) private readonly config: ConfigProvider) {
    this.histogram.enable()
  }

  onModuleDestroy(): void {
    this.histogram.disable()
  }

  async check(): Promise<ProbeOutcome> {
    const p99 = this.histogram.percentile(99) / 1e6
    const delayMs = Number.isFinite(p99) ? p99 : 0
    this.histogram.reset()

    const heap = getHeapStatistics()
    const heapRatio = heap.used_heap_size / heap.heap_size_limit

    const maxDelay = Number(this.config.getOptional('HEALTH_MAX_EVENT_LOOP_DELAY_MS') ?? 500)
    const maxHeap = Number(this.config.getOptional('HEALTH_MAX_HEAP_RATIO') ?? 0.9)

    const issues: string[] = []
    if (delayMs > maxDelay)
      issues.push(`the event loop is blocked for up to ${Math.round(delayMs)} ms`)
    if (heapRatio > maxHeap) issues.push(`memory is ${Math.round(heapRatio * 100)}% of the limit`)

    return {
      status: issues.length > 0 ? 'degraded' : 'up',
      message: issues.length > 0 ? issues.join('; ') : undefined,
      details: {
        eventLoopP99Ms: Math.round(delayMs),
        heapUsedMb: Math.round(heap.used_heap_size / MB),
        heapLimitMb: Math.round(heap.heap_size_limit / MB),
        rssMb: Math.round(process.memoryUsage().rss / MB),
        uptimeSeconds: Math.round(process.uptime()),
      },
    }
  }
}
