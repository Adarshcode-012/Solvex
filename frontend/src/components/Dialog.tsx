import { useEffect, useRef, type ReactNode } from 'react'

export function Dialog({ title, close, children, variant = 'config' }: {
  title: string
  close: () => void
  children: ReactNode
  variant?: 'memory' | 'explanation' | 'config'
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])

  return (
    <dialog ref={ref} aria-label={title} className={variant}
      onCancel={close} onClick={event => { if (event.target === event.currentTarget) close() }}>
      <div>{children}</div>
    </dialog>
  )
}
