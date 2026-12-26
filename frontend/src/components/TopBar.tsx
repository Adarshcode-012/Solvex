import { History, Settings2 } from 'lucide-react'
import { useSolveStore } from '@/store/useSolveStore'

export function TopBar() {
  const { connectedProviders, setShowBrainPanel, setShowAiPanel } = useSolveStore()
  return (
    <header className="toolbar">
      <div className="toolbar-inner">
        <div className="brand"><img src="/mark.svg" alt="" width="32" />SolveX</div>
        <button onClick={() => setShowBrainPanel(true)}><History />Memory</button>
        <span className="h-5 w-px bg-border2" />
        <button onClick={() => setShowAiPanel(true)}>
          <Settings2 />
          AI Config
          {connectedProviders.length > 0 && (
            <span className="text-xs bg-green/10 text-green px-1.5 rounded-md"
              aria-label={connectedProviders.length + ' provider keys saved'}>{connectedProviders.length}</span>
          )}
        </button>
      </div>
    </header>
  )
}
