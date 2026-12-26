import { useState } from 'react'
import { X } from 'lucide-react'
import { useSolveStore } from '@/store/useSolveStore'
import { credentials, providers, type KeySlot } from '@/utils/credentials'
import type { AgentRole, Provider } from '@/types'

const slots: KeySlot[] = [...providers, 'judge']
const names = { gemini: 'Gemini', openai: 'OpenAI', anthropic: 'Anthropic', judge: 'Judge0' }
const links = {
  gemini: 'https://aistudio.google.com/apikey',
  anthropic: 'https://console.anthropic.com',
  openai: 'https://platform.openai.com/api-keys',
}
const aliases = { gemini: 'gemini', openai: 'gpt4o', anthropic: 'claude' }
const roles: AgentRole[] = ['analyzer', 'strategist', 'coder', 'reviewer']

export function ProviderKeys({ onClose }: { onClose: () => void }) {
  const { aiConfig, manualOverrides } = useSolveStore()
  // Keep the actual drafts in the password fields and only track their presence here.
  const [filled, setFilled] = useState<Partial<Record<KeySlot, boolean>>>({})
  const [removed, setRemoved] = useState<Partial<Record<KeySlot, boolean>>>({})
  const [overrides, setOverrides] = useState(manualOverrides)
  const present = (slot: KeySlot) => !removed[slot] && (filled[slot] || credentials.has(slot))
  const available = providers.filter(present)
  const selected = (role: AgentRole) => available.find(p => aliases[p] === overrides[role])

  function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    for (const slot of slots) {
      const value = form.get(slot)
      if (removed[slot]) credentials.clear(slot)
      else if (typeof value === 'string' && value) credentials.set(slot, value)
    }
    const assignments: Record<string, string> = {}
    for (const role of roles) {
      const provider = selected(role)
      if (provider) assignments[role] = aliases[provider]
    }
    useSolveStore.setState({
      connectedProviders: credentials.connected(),
      manualOverrides: assignments,
      aiMode: Object.keys(assignments).length ? 'manual' : 'auto',
    })
    onClose()
  }

  return (
    <form autoComplete="off" onSubmit={save} className="text-sm">
      <div className="pane-heading">
        <h2>AI providers</h2>
        <button type="button" aria-label="Close" onClick={onClose}><X size={18} /></button>
      </div>
      <div className="px-5 py-4 space-y-4">
        <p className="text-mid">Add one or more keys. Leave a saved key blank to keep it.</p>
        {slots.map(slot => {
          const saved = credentials.has(slot)
          const label = names[slot]
          return (
            <div key={slot}>
              <div className="flex items-center gap-2 mb-1">
                <label className="font-semibold" htmlFor={slot}>{label} API key</label>
                {slot !== 'judge' && (
                  <a className="text-accent text-xs" href={links[slot]} target="_blank" rel="noreferrer">Get key ↗</a>
                )}
                {saved && (
                  <button type="button" className="ml-auto text-xs text-mid hover:text-red py-1"
                    aria-label={(removed[slot] ? 'Undo removal of ' : 'Remove ') + label}
                    onClick={() => setRemoved({ ...removed, [slot]: !removed[slot] })}>
                    {removed[slot] ? 'Undo' : 'Remove'}
                  </button>
                )}
              </div>
              <input id={slot} name={slot} type="password" autoComplete="off" spellCheck={false}
                minLength={8} maxLength={512} pattern="[!-~]+" disabled={!!removed[slot]}
                placeholder={removed[slot] ? 'Will be removed on save' : saved ? 'Saved · Enter to replace' :
                  slot === 'judge' ? 'Optional · Run code tests' : 'Enter API key'}
                onChange={event => setFilled({ ...filled, [slot]: !!event.target.value })}
                className="block w-full p-2.5 disabled:opacity-60 placeholder:text-dim" />
            </div>
          )
        })}
        {available.length > 0 && aiConfig?.byok_routes && (
          <fieldset className="space-y-1.5">
            <legend className="font-semibold mb-2">Solver assignments</legend>
            {roles.map(role => {
              const auto = aiConfig.byok_routes?.[role]?.find(present)
              return (
                <label key={role} className="flex justify-between items-center gap-2 capitalize">
                  {role}
                  <select className="px-2 py-1.5 text-sm" value={selected(role) ?? ''}
                    onChange={event => setOverrides({ ...overrides, [role]: aliases[event.target.value as Provider] ?? '' })}>
                    <option value="">Auto{auto && ' · ' + names[auto]}</option>
                    {available.map(p => <option key={p} value={p}>{names[p]}</option>)}
                  </select>
                </label>
              )
            })}
          </fieldset>
        )}
        <p className="text-xs text-mid leading-relaxed">
          Refreshing clears all keys. Generation requests send keys to this server over {location.protocol === 'https:' ? 'HTTPS' : 'HTTP (local development only)'}.
          The server uses them for the request or job without saving them. Each assigned provider can receive your problem and code and bill your account.
          Judge0 receives code and test inputs when enabled.
        </p>
      </div>
      <div className="sticky bottom-0 bg-white border-t border-border flex justify-between items-center px-5 py-3">
        <button type="button" className="text-mid px-2 py-2" onClick={onClose}>Cancel</button>
        <button className="solve" type="submit" disabled={!available.length && !credentials.ready() && !credentials.has('judge')}>
          Save changes
        </button>
      </div>
    </form>
  )
}
