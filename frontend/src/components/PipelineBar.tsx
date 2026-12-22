import { Search, Workflow, CodeXml, ScanEye, Scale, Check, LoaderCircle, CircleAlert } from 'lucide-react'
import { providerLabel } from '@/types'
import { useSolveStore } from '@/store/useSolveStore'

const icons = { analyzer: Search, strategist: Workflow, coder: CodeXml, reviewer: ScanEye, judge: Scale }

export function PipelineBar() {
  const { pipelineSteps, result } = useSolveStore()
  const unavailable = result?.status === 'unverified' || result?.status === 'judge_unavailable'
  return (
    <ol className="pipeline" aria-label="Agent pipeline">
      {pipelineSteps.map(step => {
        const state = step.role === 'judge' && (unavailable || result?.verified === false) ? 'unverified' : step.status
        const Icon = state === 'done' ? Check : state === 'active' ? LoaderCircle
          : state === 'failed' || state === 'unverified' ? CircleAlert : icons[step.role]
        return (
          <li key={step.role} data-state={state}>
            <span className="step-icon"><Icon size={17} className={state === 'active' ? 'animate-spin' : ''} /></span>
            <span>{step.label}<span className="sr-only"> {state}</span>
              {state === 'unverified' ? <small>{unavailable ? 'Unavailable' : 'Unverified'}</small> : step.ai && <small>{providerLabel(step.ai)}</small>}
            </span>
          </li>
        )
      })}
    </ol>
  )
}
