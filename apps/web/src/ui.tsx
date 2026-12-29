import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import {
  Ban,
  CheckCircle2,
  CircleDashed,
  Clock3,
  AlertTriangle,
  ShieldQuestion,
  X,
  GitCommitHorizontal,
  UserRoundCheck,
  MoveRight,
} from 'lucide-react'
import { gateLabels, type Status } from './model'

export function Logo() {
  return (
    <div className="brand">
      <svg viewBox="0 0 40 40" width="38" height="38" aria-hidden="true">
        <path fill="#35d3b8" d="M20 1 39 34H28L15 10Z" />
        <path fill="#97f8da" d="M13 14 18 23 12 34H1Z" />
        <path fill="#fff" d="m20 26 5 8H15Z" />
      </svg>
      <span>AEK</span>
      <span className="brand-tag">交付工作台</span>
    </div>
  )
}

const icons = {
  unknown: ShieldQuestion,
  stale: Clock3,
  rejected: Ban,
  failed: AlertTriangle,
  pending: CircleDashed,
  approval: UserRoundCheck,
  ready: CheckCircle2,
  local: AlertTriangle,
}
export function Badge({ status }: { status: Status }) {
  const Icon = icons[status] ?? ShieldQuestion
  return (
    <span className={'badge ' + status}>
      <Icon size={15} />
      {gateLabels[status] ?? '无法核验'}
    </span>
  )
}
export function Commit({ sha, full = false }: { sha: string; full?: boolean }) {
  return (
    <span className="commit" title={sha}>
      <GitCommitHorizontal size={16} />
      <code>{full ? sha : sha.slice(0, 9)}</code>
    </span>
  )
}
export function Empty({
  title,
  children,
  onClick,
  action,
}: {
  title: string
  children?: ReactNode
  onClick?: () => void
  action?: string
}) {
  return (
    <div className="empty">
      <CircleDashed size={28} />
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {onClick && (
        <button className="secondary" onClick={onClick}>
          {action}
          <MoveRight size={16} />
        </button>
      )}
    </div>
  )
}
export function Notice({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="notice">
      <AlertTriangle size={17} />
      <span>{children}</span>
    </div>
  )
}
export function Dialog({
  title,
  children,
  close,
  busy,
}: {
  title: string
  children: ReactNode
  close: () => void
  busy: boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current!
    const prev = document.activeElement
    element.showModal()
    return () => {
      element.close()
      if (prev instanceof HTMLElement) prev.focus()
    }
  }, [])
  return (
    <dialog
      aria-labelledby="dialog-title"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      <header className="row between">
        <h2 id="dialog-title">{title}</h2>
        <button aria-label="关闭" className="icon" type="button" disabled={busy} onClick={close}>
          <X />
        </button>
      </header>
      {children}
    </dialog>
  )
}
