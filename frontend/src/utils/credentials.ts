import type { Provider } from '@/types'

const paths = new Set(['/solve', '/solve/jobs', '/solve-image', '/explain'])
export const providers: Provider[] = ['gemini', 'openai', 'anthropic']
export type KeySlot = Provider | 'judge'
const keyHeaders = ['X-LLM-Key', 'X-Judge0-Key', ...providers.map(p => `X-LLM-${p}-Key`)]

export const credentials = (() => {
  const keys = new Map<KeySlot, string>()
  let flash = false
  const connected = () => providers.filter(p => keys.has(p))
  return {
    connected,
    has(slot: KeySlot) { return keys.has(slot) },
    set(slot: KeySlot, key: string, judge?: string) {
      if (key) keys.set(slot, key)
      if (judge) keys.set('judge', judge)
    },
    clear(slot?: KeySlot) {
      if (slot) keys.delete(slot)
      else keys.clear()
      if (!slot || slot === 'gemini') flash = false
    },
    ready() { return connected().length > 0 },
    useFlash(enabled: boolean) { flash = keys.has('gemini') && enabled },
    flashEnabled() { return flash },
    attach(method: string, url: string, headers: Record<string, unknown>) {
      if (method.toLowerCase() !== 'post' || !paths.has(url)) return
      const [first, ...others] = connected()
      if (!first) return
      // Keep the single-provider wire format for existing clients.
      headers['X-LLM-Provider'] = first
      headers['X-LLM-Key'] = keys.get(first)
      for (const provider of others) headers[`X-LLM-${provider}-Key`] = keys.get(provider)
      if (flash) headers['X-LLM-Model'] = 'gemini-3.8-flash'
      if (keys.has('judge') && url !== '/explain') headers['X-Judge0-Key'] = keys.get('judge')
    },
    safe(text: string, headers?: Record<string, unknown>) {
      // A diagnostic can echo multiple headers, including values already cleared.
      if (/\b(?:x-llm-(?:[a-z]+-)?key|x-judge0-key|authorization|x-goog-api-key|x-api-key|x-csrf-token)\b/i.test(text)) {
        return 'Request failed. Credential details were hidden.'
      }
      const secrets = [...keys.values()]
      for (const name of keyHeaders) {
        const value = headers?.[name]
        if (typeof value === 'string' && value) secrets.push(value)
      }
      for (const key of secrets.sort((a, b) => b.length - a.length)) text = text.split(key).join('[redacted]')
      return text
    },
  }
})()
