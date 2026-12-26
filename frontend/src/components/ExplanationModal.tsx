import { X } from 'lucide-react'
import { useSolveStore } from '@/store/useSolveStore'
import { Dialog } from './Dialog'

export function ExplanationModal() {
  const { showExplanation, explanationText, setShowExplanation } = useSolveStore()
  if (!showExplanation || !explanationText) return null
  const close = () => setShowExplanation(false)
  return (
    <Dialog title="Algorithm explanation" variant="explanation" close={close}>
      <div className="pane-heading">
        <h2>Algorithm explanation</h2>
        <button className="icon-button" aria-label="Close" onClick={close}><X /></button>
      </div>
      <pre className="p-5 text-sm leading-relaxed text-mid whitespace-pre-wrap break-words">{explanationText}</pre>
    </Dialog>
  )
}
