import { useEffect, useRef, useState, useSyncExternalStore, type ComponentProps } from 'react'
import type { UiText } from './text'

export type ShareNetwork = 'whatsapp' | 'facebook' | 'x' | 'telegram' | 'pinterest' | 'linkedin'

export type ShareButtonsProps = Omit<ComponentProps<'div'>, 'children' | 'title'> & {
  /** The page's full address (`https://…`): what gets shared. */
  url: string
  /** The page's title, as the share should say it. */
  title: string
  /** The page's share picture (a full address). Pinterest needs one: without it, its button is left out. */
  image?: string | undefined
  /**
   * Where the icons' file is served: import `@jgb-solutions/kit/ui/share-icons.svg` as a URL with
   * your bundler and pass it here. One cached file, instead of icon paths in every page's JavaScript.
   */
  sprite: string
  /** The buttons' names, in the page's language (`uiTextEn` and its siblings have them). */
  text: Pick<UiText, 'shareOn' | 'shareByEmail' | 'copyLink' | 'linkCopied' | 'shareMore'>
  /** `sm` for a row that sits under a list's intro: it looks smaller and keeps a 44 px touch area. */
  size?: 'md' | 'sm'
}

const NAMES: Record<ShareNetwork, string> = {
  whatsapp: 'WhatsApp',
  facebook: 'Facebook',
  x: 'X',
  telegram: 'Telegram',
  pinterest: 'Pinterest',
  linkedin: 'LinkedIn',
}

/** The share link of each network, in the one order every page uses. Plain links: no script of theirs runs. */
export function shareLinks({
  url,
  title,
  image,
}: {
  url: string
  title: string
  image?: string | undefined
}): { network: ShareNetwork; href: string }[] {
  const enc = encodeURIComponent
  return [
    { network: 'whatsapp', href: `https://wa.me/?text=${enc(`${title} ${url}`)}` },
    { network: 'facebook', href: `https://www.facebook.com/sharer/sharer.php?u=${enc(url)}` },
    { network: 'x', href: `https://x.com/intent/post?text=${enc(title)}&url=${enc(url)}` },
    { network: 'telegram', href: `https://t.me/share/url?url=${enc(url)}&text=${enc(title)}` },
    ...(image
      ? [
          {
            network: 'pinterest' as const,
            href: `https://pinterest.com/pin/create/button/?url=${enc(url)}&media=${enc(image)}&description=${enc(title)}`,
          },
        ]
      : []),
    { network: 'linkedin', href: `https://www.linkedin.com/sharing/share-offsite/?url=${enc(url)}` },
  ]
}

/** The share-by-email link: the title as the subject, the title and the address as the message. */
export function shareEmailHref({ url, title }: { url: string; title: string }): string {
  return `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(`${title}\n${url}`)}`
}

const noSubscribe = () => () => {}

/** Copies through a selected, off-screen field: for browsers that refuse the clipboard API. True when it worked. */
function copyWithSelection(value: string): boolean {
  const field = document.createElement('textarea')
  field.value = value
  field.readOnly = true
  field.style.position = 'fixed'
  field.style.opacity = '0'
  document.body.append(field)
  field.select()
  let done = false
  try {
    done = document.execCommand('copy')
  } catch {
    // Refused here too: the caller falls back to the browser's own box.
    done = false
  }
  field.remove()
  return done
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function Icon({ sprite, id }: { sprite: string; id: string }) {
  return (
    <svg data-icon="" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <use href={`${sprite}#${id}`} />
    </svg>
  )
}

/**
 * Share buttons for a page: WhatsApp, Facebook, X, Telegram, Pinterest (when the page has a
 * picture), LinkedIn, email, copy link, and the phone's own share sheet where the browser has one
 * (first on a phone, last on a wide screen). Plain links that open in a new tab, with no third-party
 * script. Each is a 44 px target. On a phone the buttons wrap into even rows (4 + 4, 5 + 4), never
 * one left alone on a line.
 */
export function ShareButtons({ url, title, image, sprite, text, size = 'md', ...props }: ShareButtonsProps) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  // The phone's share sheet exists only in the browser, so the server can't know. Until the page
  // comes alive its button is `pending`: a phone keeps its place free (nearly every phone has the
  // sheet, so nothing moves when it appears), a wide screen leaves it out.
  const sheet = useSyncExternalStore<'pending' | 'yes' | 'no'>(
    noSubscribe,
    () => (typeof navigator.share === 'function' ? 'yes' : 'no'),
    () => 'pending',
  )
  const links = shareLinks({ url, title, image })
  // How many buttons there are: the stylesheet wraps them into even rows on a phone.
  const count = links.length + 2 + (sheet === 'no' ? 0 : 1)

  async function copy() {
    let done = false
    try {
      await navigator.clipboard.writeText(url)
      done = true
    } catch {
      // No clipboard access (an old browser, a page inside a frame, a refused permission): the older way.
      done = copyWithSelection(url)
    }
    if (done) {
      setCopied(true)
      clearTimeout(timer.current)
      timer.current = setTimeout(() => setCopied(false), 2000)
      return
    }
    try {
      // The browser's own box, with the address selected, to copy by hand.
      window.prompt(text.copyLink, url)
    } catch {
      // Some embedded browsers have no prompt either. Nothing is left to try, and nothing was copied,
      // so the status line stays silent rather than claim it.
    }
  }

  function more() {
    // The person closing the sheet is not an error.
    navigator.share({ title, url }).catch(() => {})
  }

  // Cloudflare's email obfuscation rewrites every mailto: link into one that works only once its
  // script has run. Its documented off switch is a pair of HTML comments around the link, and React
  // can't write comments, so this one item is written as HTML. Every value in it is escaped.
  const email = `<!--email_off--><a data-slot="share-button" data-network="email" href="${escapeAttribute(
    shareEmailHref({ url, title }),
  )}" aria-label="${escapeAttribute(text.shareByEmail)}" title="${escapeAttribute(
    text.shareByEmail,
  )}"><svg data-icon="" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><use href="${escapeAttribute(
    `${sprite}#email`,
  )}"></use></svg></a><!--/email_off-->`

  return (
    <div {...props} data-slot="share" data-size={size} data-count={count}>
      <ul data-slot="share-list">
        {links.map(({ network, href }) => {
          const name = text.shareOn.replace('{network}', NAMES[network])
          return (
            <li key={network}>
              <a
                data-slot="share-button"
                data-network={network}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={name}
                title={name}
              >
                <Icon sprite={sprite} id={network} />
              </a>
            </li>
          )
        })}
        <li dangerouslySetInnerHTML={{ __html: email }} />
        <li>
          <button
            type="button"
            data-slot="share-button"
            data-network="copy"
            data-copied={copied ? '' : undefined}
            aria-label={text.copyLink}
            title={text.copyLink}
            onClick={copy}
          >
            <Icon sprite={sprite} id="copy" />
          </button>
        </li>
        {sheet !== 'no' && (
          // Last in the page's order; the stylesheet shows it first on a phone, where it is the one most people want.
          <li
            data-slot="share-sheet"
            data-pending={sheet === 'pending' ? '' : undefined}
            aria-hidden={sheet === 'pending' ? true : undefined}
          >
            <button
              type="button"
              data-slot="share-button"
              data-network="more"
              aria-label={text.shareMore}
              title={text.shareMore}
              disabled={sheet === 'pending'}
              onClick={more}
            >
              <Icon sprite={sprite} id="more" />
            </button>
          </li>
        )}
      </ul>
      <span data-slot="share-status" role="status" aria-live="polite">
        {copied ? text.linkCopied : ''}
      </span>
    </div>
  )
}
