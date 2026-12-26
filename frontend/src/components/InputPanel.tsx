import { useRef, useState } from 'react'
import { BookOpen, ChevronDown, FileText, ImagePlus, LoaderCircle, Play, Trash2, X } from 'lucide-react'
import CodeMirror, { EditorView } from '@uiw/react-codemirror'
import toast from 'react-hot-toast'
import { useSolveStore } from '@/store/useSolveStore'
import { useSolve } from '@/hooks/useSolve'

const examples = [
  ['Two Sum', 'Given an array of integers and a target, return the indices of two distinct elements that add up to the target. Exactly one pair exists.\n\nInput: nums = [2, 7, 11, 15], target = 9\nOutput: [0, 1]'],
  ['Valid Parentheses', 'Determine whether every opening bracket has a matching closing bracket in the correct order. The string contains only (), [] and {}.\n\nInput: "([])"\nOutput: true\n\nInput: "([)]"\nOutput: false'],
  ['Maximum Subarray', 'Find the largest possible sum of a nonempty contiguous subarray of the given integer array.\n\nInput: [-2, 1, -3, 4, -1, 2, 1, -5, 4]\nOutput: 6'],
]

const editorOptions = [EditorView.lineWrapping, EditorView.contentAttributes.of({ 'aria-label': 'Problem statement' })]

export function InputPanel() {
  const { problem, setProblem, imageFile, setImageFile, solving, aiConfig, resetPipeline } = useSolveStore()
  const { solve, busy } = useSolve()
  const fileRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const canUpload = aiConfig && !aiConfig.jobs_only && !solving

  function attach(file?: File) {
    if (!file || !canUpload) return
    if (!file.type.startsWith('image/')) return toast.error('Choose an image file.')
    setImageFile(file)
  }

  function replaceProblem(text: string) {
    if ((problem.trim() || imageFile) && !confirm(text ? 'Replace the current problem and solution?' : 'Clear the problem and solution?')) return
    setProblem(text)
    setImageFile(null)
    resetPipeline()
  }

  return (
    <section className="pane problem" aria-label="Problem"
      onKeyDown={event => {
        if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
          event.preventDefault()
          solve()
        }
      }}
      onDragOver={event => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        setDragging(Boolean(canUpload))
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={event => {
        event.preventDefault()
        setDragging(false)
        attach(event.dataTransfer.files[0])
      }}>
      <div className="pane-heading">
        <h2><FileText />Problem statement</h2>
        <div className="flex items-center">
          {aiConfig && !aiConfig.jobs_only && (
            <button className="icon-button" title="Upload screenshot" aria-label="Upload screenshot"
              disabled={solving} onClick={() => fileRef.current?.click()}><ImagePlus /></button>
          )}
          <input ref={fileRef} type="file" accept="image/*" hidden
            onChange={event => { attach(event.target.files?.[0]); event.target.value = '' }} />
          <button className="icon-button" aria-label="Clear problem" title="Clear problem"
            disabled={solving || (!problem && !imageFile)} onClick={() => replaceProblem('')}><Trash2 /></button>
        </div>
      </div>
      <CodeMirror className="statement" height="100%" value={problem} onChange={setProblem}
        editable={!solving} extensions={editorOptions} placeholder="Paste or type your problem here…"
        basicSetup={{ lineNumbers: false, foldGutter: false, highlightActiveLine: false, closeBrackets: false }} />
      {imageFile && (
        <button className="attachment" disabled={solving} onClick={() => setImageFile(null)}>
          <span className="truncate">{imageFile.name}</span><X size={16} aria-label="Remove screenshot" />
        </button>
      )}
      {dragging && <div className="drop-target">Drop screenshot here</div>}
      <div className="actions">
        <label className="examples">
          <BookOpen size={17} />Examples<ChevronDown size={14} />
          <select aria-label="Load example" value="" disabled={solving}
            onChange={event => replaceProblem(examples[Number(event.target.value)].join('\n\n'))}>
            <option value="" disabled>Load example</option>
            {examples.map(([title], index) => <option key={title} value={index}>{title}</option>)}
          </select>
        </label>
        <button className="solve" onClick={solve} disabled={solving || busy}>
          {busy ? 'Server busy' : solving ? <><LoaderCircle className="animate-spin" size={16} />Solving…</> :
            <><Play fill="currentColor" size={14} />Solve<kbd>{/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'} ↵</kbd></>}
        </button>
      </div>
    </section>
  )
}
