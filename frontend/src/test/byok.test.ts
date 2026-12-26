import { afterEach, expect, it, vi } from 'vitest'
import { credentials } from '@/utils/credentials'

const mock = vi.hoisted(() => ({
  post: vi.fn(),
  request: vi.fn(),
  response: vi.fn(),
}))
vi.mock('axios', () => ({ default: { create: () => ({
  post: mock.post,
  interceptors: { request: { use: mock.request }, response: { use: mock.response } },
}) } }))
import { api } from '@/utils/api'

const request = mock.request.mock.calls[0][0]
const reject = mock.response.mock.calls[0][1]

afterEach(() => credentials.clear())

it('only sends the opted-in Flash model with Gemini generation requests', () => {
  const headers = (url = '/solve/jobs') => request({ url, method: 'post', baseURL: '/api', headers: {} }).headers
  credentials.set('gemini', 'fake-test-value')
  expect(headers()['X-LLM-Model']).toBeUndefined()
  credentials.useFlash(true)
  expect(headers()['X-LLM-Model']).toBe('gemini-3.8-flash')
  expect(headers('/health')).toEqual({})
  credentials.set('openai', 'another-test-value')
  expect(headers()['X-LLM-Model']).toBe('gemini-3.8-flash')
  credentials.clear('gemini')
  expect(headers()['X-LLM-Model']).toBeUndefined()
})

it('limits keys to generation POSTs and clears both keys', () => {
  const headers = (url: string, method = 'post') => request({ url, method, baseURL: '/api', headers: {} }).headers
  credentials.set('gemini', 'fake-test-value', 'fake-test-judge')
  for (const path of ['/solve', '/solve/jobs', '/solve-image', '/explain']) {
    expect(headers(path)['X-LLM-Key']).toBe('fake-test-value')
    expect(headers(path)['X-Judge0-Key']).toBe(path === '/explain' ? undefined : 'fake-test-judge')
    expect(headers(path, 'get')).toEqual({})
  }
  for (const path of ['/brain', '/ai-config', '/brain/stats', '/usage', '/solve/jobs/1', '/health', '/brain/reset', 'https://elsewhere/solve']) {
    expect(headers(path)).toEqual({})
    expect(headers(path, 'get')).toEqual({})
  }
  credentials.clear()
  expect(headers('/solve')).toEqual({})
})

it('retains independent provider keys and redacts every header after clearing', () => {
  const headers = () => request({ url: '/solve/jobs', method: 'post', baseURL: '/api', headers: {} }).headers
  credentials.set('openai', 'test-openai')
  credentials.set('gemini', 'test-gemini', 'test-judge')
  credentials.set('anthropic', 'test-anthropic')
  credentials.set('openai', 'new-openai')
  const sent = headers()
  expect(sent).toMatchObject({
    'X-LLM-Provider': 'gemini', 'X-LLM-Key': 'test-gemini',
    'X-LLM-openai-Key': 'new-openai', 'X-LLM-anthropic-Key': 'test-anthropic',
    'X-Judge0-Key': 'test-judge',
  })
  credentials.clear('openai')
  expect(credentials.connected()).toEqual(['gemini', 'anthropic'])
  credentials.clear()
  expect(credentials.safe('new-openai test-anthropic test-gemini test-judge', sent))
    .toBe('[redacted] [redacted] [redacted] [redacted]')
})

it('removes request credentials from errors even after clear and handles expired jobs', async () => {
  const config = { headers: { 'X-LLM-Key': 'fake-test-value' } }
  await expect(reject({ config, message: 'fake-test-value' })).rejects.toThrow('network_error: [redacted]')
  await expect(reject({ config: { url: '/solve/jobs/id' }, response: { status: 404 } })).rejects.toThrow('server restarted')
})

it('reuses one submission UUID on a network retry for a returning guest', async () => {
  document.cookie = 'solvex_csrf=test'
  mock.post.mockRejectedValueOnce(new Error('network_error: disconnected')).mockResolvedValueOnce({ data: { job_id: '1' } })
  await api.startSolveJob('one', 'python')
  const ids = mock.post.mock.calls.map((args) => args[2].headers['Idempotency-Key'])
  expect(ids).toHaveLength(2)
  expect(ids[0]).toMatch(/^[0-9a-f-]{36}$/)
  expect(ids[0]).toBe(ids[1])
  mock.post.mockResolvedValueOnce({ data: { job_id: '2' } })
  await api.startSolveJob('one', 'python')
  const next = mock.post.mock.calls[2][2].headers['Idempotency-Key']
  expect(next).toMatch(/^[0-9a-f-]{36}$/)
  expect(next).not.toBe(ids[0])
})
