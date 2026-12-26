import { ProviderKeys } from './ProviderKeys'
import { clsx } from 'clsx'
import { useSolveStore } from '@/store/useSolveStore'
import type { AgentRole } from '@/types'

const AGENTS: { role: AgentRole; label: string }[] = [
  { role: 'analyzer',   label: 'Analyzer'  },
  { role: 'strategist', label: 'Strategist'  },
  { role: 'coder',      label: 'Coder' },
  { role: 'reviewer',   label: 'Reviewer'  },
  { role: 'judge',      label: 'Judge' },
]

const AI_BADGE_COLORS: Record<string, string> = {
  claude:     'bg-amber-400/10 text-yellow',
  gpt4o:      'bg-green/10 text-green',
  gpt4o_mini: 'bg-green/10 text-green',
  gemini:     'bg-blue/10 text-blue',
  none:       'bg-surface3 text-mid',
}

export function AiConfigPanel({ onClose }: { onClose: () => void }) {
  const {
    aiMode, setAiMode, aiConfig,
    manualOverrides, setManualOverride,
  } = useSolveStore()

  if (aiConfig?.byok !== false) return <ProviderKeys onClose={onClose} />

  return (
    <div className="p-2">
      <div className="p-4">
        <div className="flex items-center justify-between mb-3">
          <span className="text-base font-semibold">
            AI Configuration
          </span>
          <button aria-label="Close" onClick={onClose} className="text-dim hover:text-mid transition-colors text-lg leading-none">×</button>
        </div>

        <div className="flex gap-2 mb-4">
          {(['auto', 'manual'] as const).map((mode) => (
            <button
              key={mode}
              onClick={() => setAiMode(mode)}
              className={clsx(
                'flex-1 py-1.5 rounded-lg text-sm font-semibold capitalize transition-all duration-150 border',
                aiMode === mode
                  ? 'bg-accent border-accent text-white'
                  : 'border-border2 text-mid hover:border-accent hover:text-accent'
              )}
            >
              {mode}
            </button>
          ))}
        </div>

        {aiMode === 'auto' && aiConfig && (
          <div className="space-y-1">
            {AGENTS.map(({ role, label }) => {
              const assignment = aiConfig.auto_assignment[role]
              const aiKey = assignment?.ai ?? 'none'
              return (
                <div key={role} className="flex items-center justify-between py-2 border-b border-border last:border-0">
                  <span className="text-[12px] font-medium text-slate-900">
                    {label}
                  </span>
                  <span className={clsx('badge text-xs', AI_BADGE_COLORS[aiKey] ?? AI_BADGE_COLORS.none)}>
                    {assignment?.label ?? 'No key'}
                  </span>
                </div>
              )
            })}
            <p className="text-xs text-dim mt-2 leading-relaxed">
              Auto assigns best AI per role based on available keys.
            </p>
          </div>
        )}

        {aiMode === 'manual' && (
          <div className="space-y-1">
            {AGENTS.map(({ role, label }) => (
              <div key={role} className="flex items-center justify-between py-2 border-b border-border last:border-0">
                <div>
                  <span className="text-[12px] font-medium text-slate-900">{label}</span>
                </div>
                <select
                  value={manualOverrides[role] ?? 'auto'}
                  onChange={(e) => setManualOverride(role, e.target.value)}
                  aria-label={label} className="bg-surface3 border border-border2 rounded-lg text-sm text-slate-900 px-2 py-1 cursor-pointer outline-none focus:border-accent"
                >
                  <option value="auto">Auto</option>
                  {aiConfig?.available.claude     && <option value="claude">Claude</option>}
                  {aiConfig?.available.gpt4o      && <option value="gpt4o">OpenAI · primary</option>}
                  {aiConfig?.available.gpt4o_mini && <option value="gpt4o_mini">OpenAI · small</option>}
                  {aiConfig?.available.gemini     && <option value="gemini">Gemini</option>}
                </select>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
