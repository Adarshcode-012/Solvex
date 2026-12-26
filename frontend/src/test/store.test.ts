import { describe, expect, it } from 'vitest'
import { useSolveStore } from '@/store/useSolveStore'

describe('useSolveStore', () => {
  it('opens key entry only on first BYOK configuration', () => {
    const store = useSolveStore.getState()
    const config = { byok: true, jobs_only: true } as Parameters<typeof store.setAiConfig>[0]
    store.setAiConfig(config)
    expect(useSolveStore.getState().showAiPanel).toBe(true)
    store.setShowAiPanel(false)
    store.setAiConfig(config)
    expect(useSolveStore.getState().showAiPanel).toBe(false)
  })

  it('updates a pipeline step and resets pipeline state', () => {
    const store = useSolveStore.getState()
    store.resetPipeline()
    store.setStepStatus('judge', 'failed', 'judge0')

    expect(useSolveStore.getState().pipelineSteps.find((step) => step.role === 'judge')).toMatchObject({
      status: 'failed',
      ai: 'judge0',
    })

    store.setError('failure')
    store.resetPipeline()
    expect(useSolveStore.getState().pipelineSteps.every((step) => step.status === 'idle')).toBe(true)
    expect(useSolveStore.getState().result).toBeNull()
    expect(useSolveStore.getState().error).toBeNull()
  })
})
