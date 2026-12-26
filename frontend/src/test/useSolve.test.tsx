import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useSolve } from '@/hooks/useSolve'
import { useSolveStore } from '@/store/useSolveStore'
import { makeResult } from './fixtures'
import { api } from '@/utils/api'
import toast from 'react-hot-toast'
import { credentials } from '@/utils/credentials'

vi.mock('@/utils/api', () => ({
  api: {
    solverAvailable: vi.fn(),
    solveText: vi.fn(),
    solveImage: vi.fn(),
    startSolveJob: vi.fn(),
    getSolveJob: vi.fn(),
    getUsage: vi.fn().mockResolvedValue(null),
  },
}))

describe('useSolve', () => {
  beforeEach(() => {
    useSolveStore.setState({ aiConfig: { byok: false } as import('@/types').AiConfig })
    useSolveStore.getState().resetPipeline()
    useSolveStore.getState().setProblem('Print one')
    useSolveStore.getState().setError(null)
    useSolveStore.getState().setRateLimitInfo(null)
    vi.clearAllMocks()
  })

  it('keeps echoed credential headers out of errors and toasts', async () => {
    const value = crypto.randomUUID()
    const notify = vi.spyOn(toast, 'error')
    try {
      credentials.set('gemini', value)
      vi.mocked(api.startSolveJob).mockRejectedValueOnce(new Error('X-LLM-Key: ' + value))
      const { result } = renderHook(() => useSolve())
      await act(async () => { await result.current.solve() })
      expect(notify).toHaveBeenCalledOnce()
      for (const text of [useSolveStore.getState().error, notify.mock.calls[0][0]]) {
        expect(Boolean(text)).toBe(true)
        expect(String(text).includes(value) || /x-llm-key/i.test(String(text))).toBe(false)
      }
    } finally {
      notify.mockRestore()
      credentials.clear()
    }
  })

  it('opens the panel without submitting when a key is required', async () => {
    useSolveStore.setState({ aiConfig: null, showAiPanel: false })
    const { result } = renderHook(() => useSolve())
    await act(async () => { await result.current.solve() })
    expect(useSolveStore.getState().showAiPanel).toBe(true)
    expect(api.startSolveJob).not.toHaveBeenCalled()
  })

  it('checks for a free slot without automatically resubmitting the problem', async () => {
    vi.useFakeTimers()
    try {
      vi.mocked(api.startSolveJob).mockRejectedValueOnce(new Error('server_busy: Another request is running.'))
      vi.mocked(api.solverAvailable).mockResolvedValueOnce(false).mockResolvedValueOnce(true)
      const { result } = renderHook(() => useSolve())
      await act(async () => { await result.current.solve() })
      expect(result.current.busy).toBe(true)
      await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
      await act(async () => { await result.current.solve() })
      expect(result.current.busy).toBe(true)
      await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
      expect(result.current.busy).toBe(false)
      expect(api.startSolveJob).toHaveBeenCalledTimes(1)
      expect(useSolveStore.getState().problem).toBe('Print one')
    } finally {
      vi.useRealTimers()
    }
  })

  it('handles a successful solve', async () => {
    vi.mocked(api.startSolveJob).mockResolvedValue({ job_id: 'job-1' })
    vi.mocked(api.getSolveJob)
      .mockResolvedValueOnce({ status: 'running', events: [{ agent: 'analyzer', status: 'started' }], result: null, error: null })
      .mockResolvedValueOnce({ status: 'complete', events: [{ agent: 'analyzer', status: 'done' }], result: makeResult(), error: null })
    const { result } = renderHook(() => useSolve())

    await act(async () => {
      await result.current.solve()
    })

    expect(useSolveStore.getState().result?.status).toBe('passed')
    expect(useSolveStore.getState().solving).toBe(false)
  })

  it('maps a structured rate-limit error', async () => {
    vi.mocked(api.startSolveJob).mockResolvedValue({ job_id: 'job-2' })
    vi.mocked(api.getSolveJob).mockResolvedValue({
      status: 'failed', events: [], result: null,
      error: { type: 'rate_limit', ai: 'claude', ai_label: 'Claude', message: 'Limit reached' },
    })
    const { result } = renderHook(() => useSolve())

    await act(async () => {
      await result.current.solve()
    })

    await waitFor(() => expect(useSolveStore.getState().rateLimitInfo).toMatchObject({ ai: 'claude' }))
    expect(useSolveStore.getState().error).toBeNull()
  })

  it('keeps completed steps and leaves later steps idle after a provider failure', async () => {
    vi.mocked(api.startSolveJob).mockResolvedValue({ job_id: 'job-503' })
    vi.mocked(api.getSolveJob).mockResolvedValue({
      status: 'failed', result: null,
      events: [{ agent: 'analyzer', status: 'done' }, { agent: 'strategist', status: 'failed' }],
      error: { code: 'ai_unavailable', message: 'Unavailable' },
    })
    const { result } = renderHook(() => useSolve())
    await act(async () => { await result.current.solve() })
    expect(useSolveStore.getState().pipelineSteps.map(step => step.status))
      .toEqual(['done', 'failed', 'idle', 'idle', 'idle'])
  })

  it('stores a generic error', async () => {
    vi.mocked(api.startSolveJob).mockResolvedValue({ job_id: 'job-3' })
    vi.mocked(api.getSolveJob).mockResolvedValue({
      status: 'failed', events: [], result: null,
      error: { code: 'solve_failed', message: 'network failure' },
    })
    const { result } = renderHook(() => useSolve())

    await act(async () => {
      await result.current.solve()
    })

    expect(useSolveStore.getState().error).toBe('network failure')
  })
})
