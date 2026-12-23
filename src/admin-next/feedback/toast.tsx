import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { CloseIcon } from '../frame/icons'

/**
 * Toasts for the admin (admin-patterns, pattern 7): a short confirmation of what the user just did,
 * bottom centre, gone after 5 s (the timer waits while the pointer or focus is on it). A toast with
 * an action ("Undo") stays until it is used or closed: 5 s is too short to reach it by keyboard or
 * with a screen reader. Errors are alerts; the rest is read politely.
 *
 * Provisional: this moves onto kit/ui's Toast when it lands, with the same `useAdminToast()` call.
 */
export type AdminToast = {
  message: string
  tone?: 'default' | 'error' | undefined
  action?: { label: string; run: () => void } | undefined
}

type Shown = AdminToast & { id: number }

const ToastContext = createContext<(toast: AdminToast) => void>(() => {})

/** Shows a toast: `toast({ message: '3 users suspended', action: { label: 'Undo', run } })`. */
export function useAdminToast(): (toast: AdminToast) => void {
  return useContext(ToastContext)
}

const MAX = 3
const DURATION = 5000

export function AdminToaster({
  children,
  label,
  dismiss,
}: {
  children: ReactNode
  /** The region's name ("Notifications"). */
  label: string
  /** The close button's name. */
  dismiss: string
}) {
  const [toasts, setToasts] = useState<Shown[]>([])
  const next = useRef(0)
  const show = useCallback((toast: AdminToast) => {
    next.current += 1
    const id = next.current
    setToasts((current) => [...current, { ...toast, id }].slice(-MAX))
  }, [])
  const close = useCallback((id: number) => setToasts((current) => current.filter((toast) => toast.id !== id)), [])
  return (
    <ToastContext value={show}>
      {children}
      <section data-slot="admin-toaster" aria-label={label}>
        <div data-slot="admin-toast-list" role="status" aria-live="polite">
          {toasts.map((toast) => (
            <ToastItem key={toast.id} toast={toast} dismiss={dismiss} onClose={() => close(toast.id)} />
          ))}
        </div>
      </section>
    </ToastContext>
  )
}

function ToastItem({ toast, dismiss, onClose }: { toast: Shown; dismiss: string; onClose: () => void }) {
  const [paused, setPaused] = useState(false)
  const latest = useRef(onClose)
  latest.current = onClose
  useEffect(() => {
    if (toast.action || paused) return
    const timer = setTimeout(() => latest.current(), DURATION)
    return () => clearTimeout(timer)
  }, [toast.action, paused])
  return (
    <div
      data-slot="admin-toast"
      data-tone={toast.tone ?? 'default'}
      role={toast.tone === 'error' ? 'alert' : undefined}
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <span data-slot="admin-toast-message">{toast.message}</span>
      {toast.action && (
        <button
          type="button"
          data-slot="admin-toast-action"
          onClick={() => {
            toast.action?.run()
            onClose()
          }}
        >
          {toast.action.label}
        </button>
      )}
      <button type="button" data-slot="admin-toast-close" aria-label={dismiss} onClick={onClose}>
        <CloseIcon />
      </button>
    </div>
  )
}
