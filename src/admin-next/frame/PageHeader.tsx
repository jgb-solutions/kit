import type { ReactNode } from 'react'
import { ChevronLeftIcon, ChevronRightIcon } from './icons'
import { localLinks, plainAdminLink, type AdminLink } from './AdminFrame'
import { adminFrameTextEn, type AdminFrameText } from './text'

export type PageHeaderProps = {
  /** The page's one h1. */
  title: string
  /** A status next to the title (a kit/ui <Badge>). */
  badge?: ReactNode
  /** The list this page belongs to, on a line of its own above the title. Give the list's URL with its filters, so Back keeps them. */
  backTo?: { href: string; label?: string | undefined } | undefined
  /** The page's main action (a primary <Button>). */
  primaryAction?: ReactNode
  /** Other actions, before the main one. On phones they wrap under the title. */
  secondaryActions?: ReactNode
  /** Previous and next record, on detail pages. */
  pagination?: { previous?: string | undefined; next?: string | undefined } | undefined
  text?: AdminFrameText
  renderLink?: AdminLink
}

/**
 * The top of every admin page (admin-patterns, pattern 2): back link, title and status, then the
 * actions on the right. One h1; the main action last, so it sits at the far right.
 */
export function PageHeader({
  title,
  badge,
  backTo,
  primaryAction,
  secondaryActions,
  pagination,
  text = adminFrameTextEn,
  renderLink: anyLink = plainAdminLink,
}: PageHeaderProps) {
  const renderLink = localLinks(anyLink)
  const backLabel = backTo?.label ?? text.back
  return (
    <div data-slot="admin-page-header">
      {backTo &&
        renderLink({
          href: backTo.href,
          'data-slot': 'admin-back',
          children: (
            <>
              <ChevronLeftIcon />
              {backLabel}
            </>
          ),
        })}
      <div data-slot="admin-page-title-row">
        {/* An app can move the focus here after a page change or an action. */}
        <h1 data-slot="admin-page-title" tabIndex={-1}>
          {title}
        </h1>
        {badge}
      </div>
      {(secondaryActions || primaryAction || pagination) && (
        <div data-slot="admin-page-actions">
          {secondaryActions}
          {primaryAction}
          {pagination && (
            <span data-slot="admin-record-pager">
              <Pager href={pagination.previous} label={text.previous} renderLink={renderLink}>
                <ChevronLeftIcon />
              </Pager>
              <Pager href={pagination.next} label={text.next} renderLink={renderLink}>
                <ChevronRightIcon />
              </Pager>
            </span>
          )}
        </div>
      )}
    </div>
  )
}

/** A previous/next record arrow; without a record it stays in place, disabled. */
function Pager({
  href,
  label,
  renderLink,
  children,
}: {
  href?: string | undefined
  label: string
  renderLink: AdminLink
  children: ReactNode
}) {
  if (!href)
    return (
      <span data-slot="admin-pager" role="link" aria-disabled="true" aria-label={label}>
        {children}
      </span>
    )
  return renderLink({ href, 'data-slot': 'admin-pager', 'aria-label': label, title: label, children })
}
