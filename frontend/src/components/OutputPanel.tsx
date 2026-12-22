import { providerLabel } from '@/types'
import { credentials } from '@/utils/credentials'
import { useState } from 'react'
import { clsx } from 'clsx'
import { Copy, Check, ChevronDown, ChevronRight } from 'lucide-react'
import CodeMirror from '@uiw/react-codemirror'
import { python } from '@codemirror/lang-python'
import { cpp } from '@codemirror/lang-cpp'
import { java } from '@codemirror/lang-java'

import toast from 'react-hot-toast'
import { useSolveStore } from '@/store/useSolveStore'
import { api } from '@/utils/api'
import type { Language } from '@/types'

function getLangExt(lang: Language) {
  if (lang === 'python') return [python()]
  if (lang === 'cpp')    return [cpp()]
  return [java()]
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    await navigator.clipboard.writeText(text)
    setCopied(true)
    toast.success('Copied!')
    setTimeout(() => setCopied(false), 2000)
  }
  return (
    <button onClick={copy} className="btn flex items-center gap-1.5">
      {copied ? <Check size={11} /> : <Copy size={11} />}
      {copied ? 'Copied' : 'Copy'}
    </button>
  )
}

function Collapsible({
  title, children, defaultOpen = false,
}: {
  title: React.ReactNode
  children: React.ReactNode
  defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="card">
      <button
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="card-header w-full text-left hover:bg-surface2 transition-colors"
      >
        <div className="card-title">{title}</div>
        {open ? <ChevronDown size={14} className="text-mid" /> : <ChevronRight size={14} className="text-mid" />}
      </button>
      {open && <div className="p-4">{children}</div>}
    </div>
  )
}

export function OutputPanel() {
  const { aiConfig, setShowAiPanel, result, error, rateLimitInfo, solving, problem, setExplanationText, setShowExplanation } = useSolveStore()
  const [explaining, setExplaining] = useState(false)
  const aiErrorCode = error?.match(/^(ai_auth_failed|ai_key_missing|ai_provider_timeout):\s*/)?.[1]
  const displayError = aiErrorCode
    ? error!.replace(/^(ai_auth_failed|ai_key_missing|ai_provider_timeout):\s*/, '')
    : error

  const requestExplanation = async () => {
    if (!problem.trim() || !result?.final_solution || explaining) return
    if (aiConfig?.byok !== false && !credentials.ready()) return setShowAiPanel(true)
    setExplaining(true)
    try {
      toast('Generating explanation…')
      const res = await api.explain(
        problem,
        result.final_solution,
        result.language,
        result.chosen_approach,
        result.reasoning_chain,
      )
      setExplanationText(res.explanation)
      setShowExplanation(true)
    } catch {
      toast.error('Could not generate explanation.')
    } finally {
      setExplaining(false)
    }
  }

  if (!result && !error && !rateLimitInfo) {
    return (
      <div className="empty-state">
        <div className="illustration"><img src="/solution.svg" alt="" /></div>
        <h3>{solving ? 'Solving your problem…' : 'Your solution will appear here'}</h3>
        <p>{solving ? 'Follow the progress below.' : 'Run a problem to see code, complexity analysis and test results.'}</p>
      </div>
    )
  }

  if (rateLimitInfo) {
    return (
      <div className="p-4">
        <div className="card">
          <div className="card-header">
            <div className="card-title">Rate limit reached</div>
            <span className="badge badge-yellow">SWITCH AI</span>
          </div>
          <div className="p-4 space-y-2">
            <p className="text-sm text-yellow">{rateLimitInfo.message}</p>
              {rateLimitInfo.retryAfterSeconds != null && Number.isFinite(rateLimitInfo.retryAfterSeconds) && (
                <p className="text-[12px] text-mid">Try again in {rateLimitInfo.retryAfterSeconds} seconds.</p>
              )}
            <p className="text-[12px] text-mid leading-relaxed">
              Go to <strong className="text-slate-900">AI Config</strong> and
              choose a different provider,
              or wait for your limit to reset.
            </p>
          </div>
        </div>
      </div>
    )
  }

  if (error?.startsWith('server_busy:')) {
    return (
      <div role="status" className="p-5 text-sm space-y-2">
        <h3 className="font-semibold">Waiting for the solver to free up</h3>
        <p className="text-mid">{error.slice('server_busy:'.length).trim()}</p>
        <p className="text-mid">You can keep editing. When Solve is available again, select it to submit.</p>
      </div>
    )
  }

  if (error && !result) {
    return (
      <div className="p-4">
        <div className="card">
          <div className="card-header">
            <div className="card-title">
              {aiErrorCode === 'ai_auth_failed'
                ? '⚠️ AI provider key rejected'
                : aiErrorCode === 'ai_key_missing'
                  ? '⚠️ No AI provider key configured'
                  : aiErrorCode === 'ai_provider_timeout'
                    ? '⏱️ AI request timed out'
                  : 'Error'}
            </div>
            <span className="badge badge-red">{aiErrorCode ? 'ACTION REQUIRED' : 'FAILED'}</span>
          </div>
          <div className="p-4 space-y-2">
            <p className="text-sm text-red">{displayError}</p>
            {error.startsWith('network_error:') && (
              <p className="text-[11px] text-mid">
                {import.meta.env.DEV
                  ? 'Make sure the backend is running and the Vite proxy points to its port.'
                  : 'The server may be waking up. Check your connection and try again.'}
              </p>
            )}
          </div>
        </div>
      </div>
    )
  }

  if (!result) return null

  const passed = result.status === 'passed'
  const judgeUnavailable = result.status === 'unverified' || result.status === 'judge_unavailable'
  const unverifiedRun = !passed || result.verified === false

  return (
    <div className="flex flex-col gap-3 p-4">

      <div className="card">
        <div className="card-header">
          <div className="card-title">
            Test results
          </div>
          <div className="flex gap-2">
            <span className={clsx('badge', passed && !unverifiedRun ? 'badge-green' : unverifiedRun ? 'badge-yellow' : 'badge-red')}>
              {passed ? (unverifiedRun ? 'NOT VERIFIED' : 'ALL TESTS PASSED') : judgeUnavailable ? 'NOT VERIFIED' : 'PARTIAL'}
            </span>
            {result.dsa_category && (
              <span className="badge badge-accent">{result.dsa_category}</span>
            )}
          </div>
        </div>
        {unverifiedRun && (
          <p className="px-4 pt-2 text-xs text-yellow">
            Unverified. {judgeUnavailable ? 'Judge0 not available.' : 'The solution has not passed all tests.'}
          </p>
        )}
        <div className="p-4 grid grid-cols-3 gap-3">
          <div className="min-w-0">
            <div className="text-xs font-medium text-dim mb-1.5">Time</div>
            <div className="font-mono text-base font-semibold break-words">{result.time_complexity || 'N/A'}</div>
          </div>
          <div className="min-w-0">
            <div className="text-xs font-medium text-dim mb-1.5">Space</div>
            <div className="font-mono text-base font-semibold break-words">{result.space_complexity || 'N/A'}</div>
          </div>
          <div className="min-w-0">
            <div className="text-xs font-medium text-dim mb-1.5">Algorithm</div>
            <div className="text-[11px] font-bold text-accent leading-tight">{result.chosen_approach || 'N/A'}</div>
          </div>
        </div>

        {result.agents_ai_used && Object.keys(result.agents_ai_used).length > 0 && (
          <div className="px-4 pb-3 flex flex-wrap gap-2">
            {Object.entries(result.agents_ai_used).map(([role, ai]) => (
              <span key={role} className="text-xs text-mid">
                {role}: {providerLabel(ai)}
              </span>
            ))}
            <span className="text-xs text-dim">
              {result.iterations_used} iteration{result.iterations_used !== 1 ? 's' : ''}
            </span>
          </div>
        )}
        {result.timings && result.timings.length > 0 && (
          <div className="px-4 pb-3 flex flex-wrap items-center gap-2 text-[10px] font-mono text-mid">
            <span className="font-bold uppercase tracking-wider text-dim">Time per agent</span>
            {result.timings.map((timing, index) => (
              <span key={`${timing.role}-${index}`}>
                {timing.role}: {timing.seconds.toFixed(2)}s
              </span>
            ))}
          </div>
        )}
      </div>

      {result.final_solution ? (
        <div className="card">
          <div className="card-header">
            <div className="card-title">{result.language === 'cpp' ? 'C++' : result.language === 'java' ? 'Java' : 'Python'}</div>
            <div className="flex gap-2">
              {!aiConfig?.jobs_only && <button onClick={requestExplanation} className="btn text-[10px]" disabled={explaining}>
                {explaining ? 'Explaining…' : 'Explain'}
              </button>}
              <CopyButton text={result.final_solution} />
            </div>
          </div>
          <div className="border-t border-border">
            <CodeMirror
              value={result.final_solution}
              extensions={getLangExt(result.language)}
              theme="light"
              editable={false}
              style={{ fontSize: '0.875rem' }}
              basicSetup={{ lineNumbers: true, foldGutter: false, highlightActiveLine: false }}
            />
          </div>
        </div>
      ) : (
        <div className="card p-4 text-sm text-mid">No code was produced.</div>
      )}

      {result.reasoning_chain && (
        <Collapsible title="Agent reasoning">
          <pre className="text-[12px] leading-relaxed text-mid whitespace-pre-wrap font-mono">
            {result.reasoning_chain}
          </pre>
        </Collapsible>
      )}

      {result.alternate_approaches?.length > 0 && (
        <Collapsible title="Alternate approaches">
          <div className="space-y-2">
            {result.alternate_approaches.map((alt, i) => (
              <div key={i} className="min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-[12px] font-semibold text-slate-900">{alt.name}</span>
                  <span className="font-mono text-[11px] text-accent">{alt.time_complexity}</span>
                </div>
                <p className="text-[11px] text-mid leading-relaxed">
                  Not chosen: {alt.why_not_chosen}
                </p>
              </div>
            ))}
          </div>
        </Collapsible>
      )}

      {result.error_message && (
        <div className="card">
          <div className="card-header">
            <div className="card-title">Solver note</div>
          </div>
          <div className="p-4">
            <p className="text-[12px] text-yellow leading-relaxed">{result.error_message}</p>
          </div>
        </div>
      )}
    </div>
  )
}
