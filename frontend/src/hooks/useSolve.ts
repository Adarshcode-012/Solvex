import { credentials } from '@/utils/credentials'
import { useCallback, useEffect } from 'react'
import toast from 'react-hot-toast'
import { api } from '@/utils/api'
import { useSolveStore } from '@/store/useSolveStore'
import type { AgentRole, SolveResult } from '@/types'

const AGENT_ORDER: AgentRole[] = ['analyzer', 'strategist', 'coder', 'reviewer', 'judge']

interface RateLimitError {
  type: 'rate_limit'
  ai?: string
  ai_label?: string
  message?: string
  retryAfter?: string
}

function isRateLimitError(err: unknown): err is RateLimitError {
  return (
    typeof err === 'object' &&
    err !== null &&
    'type' in err &&
    (err as Record<string, unknown>).type === 'rate_limit'
  )
}

export function useSolve() {
  const store = useSolveStore()
  const busy = store.error?.startsWith('server_busy:') ?? false

  useEffect(() => {
    if (!busy) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    async function check() {
      try {
        const available = await api.solverAvailable(controller.signal)
        if (controller.signal.aborted) return
        if (available) {
          useSolveStore.getState().setError(null)
          toast.success('Solver available. Select Solve to try again.')
        } else {
          timer = setTimeout(check, 5000)
        }
      } catch {
        if (!controller.signal.aborted) {
          useSolveStore.getState().setError('Could not check solver availability. Try again when connected.')
        }
      }
    }
    timer = setTimeout(check, 3000)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [busy])

  const applyPipelineEvents = useCallback(
    (result: SolveResult) => {
      const aiUsed = result.agents_ai_used ?? {}

      AGENT_ORDER.forEach((role) => {
        const ai = aiUsed[role]
        const passed = result.status === 'passed'
        const stepPassed = role === 'judge' ? passed : true
        store.setStepStatus(role, stepPassed ? 'done' : 'failed', ai)
      })

      if (result.status === 'max_retries') {
        store.setStepStatus('judge', 'failed')
      }
    },
    [store]
  )

  const applyLiveEvents = useCallback((events: Array<{ agent: AgentRole; status: string }>) => {
    events.forEach(({ agent, status }) => {
      if (status === 'started') store.setStepStatus(agent, 'active')
      else if (status === 'done' || status === 'unverified') store.setStepStatus(agent, 'done')
      else if (status === 'failed') store.setStepStatus(agent, 'failed')
    })
  }, [store])

  const solve = useCallback(async () => {
    const { problem, language, imageFile, aiMode, manualOverrides } = store

    if (useSolveStore.getState().solving || busy) return
    if (store.aiConfig?.byok !== false && !credentials.ready()) {
      store.setShowAiPanel(true)
      return
    }
    if (!problem.trim() && !imageFile) {
      toast.error('Enter a problem or upload a screenshot.')
      return
    }

    store.setSolving(true)
    store.resetPipeline()

    const wake = setTimeout(() => toast.loading('Waking up the server (can take ~1 minute)', { id: 'wake' }), 4000)
    try {
      if (!store.aiConfig) store.setAiConfig(await api.getAiConfig())
      let result: SolveResult

      const overrides = aiMode === 'manual' && Object.keys(manualOverrides).length > 0
        ? manualOverrides
        : null

      if (imageFile) {
        store.setStepStatus('analyzer', 'active')
        result = await api.solveImage(imageFile, language, problem, overrides)
      } else {
        const { job_id: jobId, max_seconds: maxSeconds } = await api.startSolveJob(problem, language, overrides)
        clearTimeout(wake)
        toast.dismiss('wake')
        const deadline = Date.now() + (maxSeconds ?? 900) * 1000
        while (true) {
          if (Date.now() >= deadline) throw new Error('Solving timed out. Please run it again.')
          await new Promise((resolve) => setTimeout(resolve, 350))
          const job = await api.getSolveJob(jobId)
          applyLiveEvents(job.events)
          if (job.status === 'complete' && job.result) {
            result = job.result
            break
          }
          if (job.status === 'failed') {
            if (job.error?.type === 'rate_limit') {
              throw {
                type: 'rate_limit',
                ai: job.error.ai,
                ai_label: job.error.ai_label,
                message: job.error.message,
                retryAfter: job.error.retry_after ? String(job.error.retry_after) : undefined,
              }
            }
            const hint = job.error?.code === 'ai_unavailable' && job.error.message?.startsWith('gemini/') && credentials.has('gemini')
              ? ' You can select another Gemini model above and solve again.'
              : ''
            throw new Error((job.error?.message ?? 'Solve failed.') + hint +
              (job.error?.request_id ? ` (Request ID: ${job.error.request_id})` : ''))
          }
        }
      }

      applyPipelineEvents(result)
      store.setResult(result)

      if (result.status === 'passed') {
        toast.success(`Solved in ${result.iterations_used} iteration${result.iterations_used !== 1 ? 's' : ''}!`)
      } else {
        toast('Unverified solution. Check it before submitting.', { icon: '⚠️' })
      }



    } catch (err: unknown) {
      if (isRateLimitError(err)) {
        const aiLabel = credentials.safe(err.ai_label || 'SolveX')
        store.setRateLimitInfo({
          ai: credentials.safe(err.ai || 'system'),
          ai_label: aiLabel,
          message: credentials.safe(err.message || 'Rate limit reached.'),
          retryAfterSeconds: err.retryAfter ? Number(err.retryAfter) : undefined,
        })
        toast.error(`${aiLabel} rate limit hit. Switch AI or wait for reset.`)
      } else {
        const message = err instanceof Error ? credentials.safe(err.message) : 'Unexpected error'
        store.setError(message)
        if (!message.startsWith('server_busy:')) toast.error(message)
      }
      for (const step of useSolveStore.getState().pipelineSteps) {
        if (step.status === 'active') store.setStepStatus(step.role, 'failed')
      }
    } finally {
      clearTimeout(wake)
      toast.dismiss('wake')
      store.setSolving(false)
    }
  }, [store, applyPipelineEvents, applyLiveEvents, busy])

  return { solve, busy }
}
