import { useEffect, useRef } from 'react'
import { CodeXml } from 'lucide-react'
import { Dialog } from '@/components/Dialog'
import { TopBar } from '@/components/TopBar'
import { PipelineBar } from '@/components/PipelineBar'
import { InputPanel } from '@/components/InputPanel'
import { OutputPanel } from '@/components/OutputPanel'
import { BrainPanel } from '@/components/BrainPanel'
import { AiConfigPanel } from '@/components/AiConfigPanel'
import { ExplanationModal } from '@/components/ExplanationModal'
import { useSolveStore } from '@/store/useSolveStore'
import { api } from '@/utils/api'
import { credentials } from '@/utils/credentials'

function GeminiModel() {
  const { connectedProviders, solving } = useSolveStore()
  if (!connectedProviders.includes('gemini')) return null
  return (
    <select aria-label="Gemini model" disabled={solving}
      className="ml-auto max-[530px]:ml-0 bg-white border border-border2 rounded-lg h-10 px-3 text-sm font-medium"
      defaultValue={credentials.flashEnabled() ? 'flash' : 'default'}
      onChange={event => credentials.useFlash(event.target.value === 'flash')}>
      <option value="default">Gemini 4 Hydrogen</option>
      <option value="flash">Gemini 3.8 Flash</option>
    </select>
  )
}

export default function App() {
  const { showBrainPanel, setShowBrainPanel, showAiPanel, setShowAiPanel, setAiConfig, language, setLanguage,
    solving, result, error, rateLimitInfo } = useSolveStore()
  const output = useRef<HTMLElement>(null)
  const verified = result?.status === 'passed' && result.verified !== false
  const status = solving ? 'Solving' : error?.startsWith('server_busy:') ? 'Busy' : error || rateLimitInfo ? 'Stopped'
    : !result ? 'Idle' : verified ? 'Verified' : 'Unverified'

  useEffect(() => {
    api.getAiConfig().then(setAiConfig).catch(() => {})
  }, [setAiConfig])

  useEffect(() => {
    if (!solving || !output.current) return
    output.current.scrollTop = 0
    if (window.matchMedia('(max-width: 760px)').matches) output.current.scrollIntoView()
  }, [solving])

  return (
    <>
      <TopBar />
      <main className="workspace">
        <div className="workspace-heading">
          <h1>Problem solver</h1>
          <GeminiModel />
          <div role="group" aria-label="Solution language" className="languages">
            {(['python', 'cpp', 'java'] as const).map((lang, index) => (
              <button key={lang} aria-pressed={lang === language} disabled={solving}
                onClick={() => setLanguage(lang)}>
                {['Python', 'C++', 'Java'][index]}
              </button>
            ))}
          </div>
        </div>
        <div className="panes">
          <InputPanel />
          <section className="pane solution" ref={output} aria-label="Solution">
            <div className="pane-heading">
              <h2><CodeXml />Solution</h2>
              <span className="status" role="status" data-state={status}>{status}</span>
            </div>
            <div className="output"><OutputPanel /></div>
          </section>
        </div>
        <PipelineBar />
      </main>
      {showBrainPanel && (
        <Dialog title="Memory" variant="memory" close={() => setShowBrainPanel(false)}>
          <BrainPanel />
        </Dialog>
      )}
      {showAiPanel && (
        <Dialog title="AI configuration" close={() => setShowAiPanel(false)}>
          <AiConfigPanel onClose={() => setShowAiPanel(false)} />
        </Dialog>
      )}
      <ExplanationModal />
    </>
  )
}
