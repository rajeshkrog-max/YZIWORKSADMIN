// Reusable Share button with a compact channel menu (Copy link, WhatsApp, LinkedIn, X, Email, plus native share when available).
// Designed to stay quiet at rest on job cards and elevate cleanly with clear confirmation feedback when used.
import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon, { WhatsAppMark } from './icons'
import { BTN_GHOST } from './ui'

function LinkedInMark({ className = 'h-4 w-4' }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={`shrink-0 ${className}`} aria-hidden="true">
      <path d="M20.45 20.45h-3.56v-5.57c0-1.33-.02-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28zM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13zM7.12 20.45H3.56V9h3.56v11.45zM22.22 0H1.77C.79 0 0 .77 0 1.72v20.56C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.72V1.72C24 .77 23.2 0 22.22 0z" />
    </svg>
  )
}

function XMark({ className = 'h-3.5 w-3.5' }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={`shrink-0 ${className}`} aria-hidden="true">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  )
}

function absoluteUrl(pathOrUrl) {
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl
  if (typeof window === 'undefined') return pathOrUrl
  return new URL(pathOrUrl, window.location.origin).toString()
}

async function copyToClipboard(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fall back to execCommand when Clipboard API is blocked (e.g. in-app browsers or restricted permissions).
  }
  const el = document.createElement('textarea')
  el.value = text
  el.setAttribute('readonly', '')
  el.style.position = 'fixed'
  el.style.opacity = '0'
  document.body.appendChild(el)
  el.select()
  const ok = document.execCommand('copy')
  el.remove()
  if (!ok) throw new Error('Copy failed')
  return true
}

export default function ShareButton({
  url,
  title = 'Job opportunity — YZI Works',
  text,
  jobTitle,
  compact = true,
  align = 'right',
  className = '',
}) {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const [openUp, setOpenUp] = useState(false)
  const [pop, setPop] = useState(false)
  const rootRef = useRef(null)
  const triggerRef = useRef(null)
  const copyTimerRef = useRef(null)
  const menuId = useId()
  const fullUrl = absoluteUrl(url)
  const shareBody = text || title
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'

  useEffect(() => () => clearTimeout(copyTimerRef.current), [])

  useEffect(() => {
    if (!open) return undefined
    const isMobile = typeof window !== 'undefined' && window.innerWidth < 640
    const prevOverflow = isMobile ? document.body.style.overflow : ''
    if (isMobile) document.body.style.overflow = 'hidden'
    const onPointerDown = (e) => {
      if (!isMobile && !rootRef.current?.contains(e.target)) setOpen(false)
    }
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      if (isMobile) document.body.style.overflow = prevOverflow
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const stop = (e) => {
    e.stopPropagation()
  }

  const toggleMenu = (e) => {
    e.preventDefault()
    e.stopPropagation()
    if (!open && triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect()
      const spaceBelow = window.innerHeight - rect.bottom
      setOpenUp(spaceBelow < 250 && rect.top > 250)
    }
    setOpen((v) => !v)
  }

  const handleCopy = async (e) => {
    e.preventDefault()
    e.stopPropagation()
    try {
      await copyToClipboard(fullUrl)
      setCopied(true)
      setPop(true)
      clearTimeout(copyTimerRef.current)
      copyTimerRef.current = setTimeout(() => {
        setCopied(false)
      }, 2200)
    } catch {
      // Clipboard blocked by browser policy; keep the menu open so the person can use another channel.
    }
  }

  const handleNativeShare = async (e) => {
    e.preventDefault()
    e.stopPropagation()
    setOpen(false)
    try {
      await navigator.share({ title, text: shareBody, url: fullUrl })
    } catch {
      // User dismissed the native share sheet.
    }
  }

  const channels = [
    {
      key: 'whatsapp',
      label: 'WhatsApp',
      href: `https://wa.me/?text=${encodeURIComponent(`${shareBody}\n${fullUrl}`)}`,
      icon: <WhatsAppMark className="h-4 w-4 text-emerald-500" />,
      hover: 'hover:bg-emerald-500/12 hover:text-emerald-300 light:hover:text-emerald-700',
    },
    {
      key: 'linkedin',
      label: 'LinkedIn',
      href: `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(fullUrl)}`,
      icon: <LinkedInMark className="h-4 w-4 text-[#0A66C2]" />,
      hover: 'hover:bg-[#0A66C2]/12 hover:text-sky-300 light:hover:text-[#0A66C2]',
    },
    {
      key: 'x',
      label: 'X',
      href: `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareBody)}&url=${encodeURIComponent(fullUrl)}`,
      icon: <XMark className="h-3.5 w-3.5 text-fg/80" />,
      hover: 'hover:bg-fg/[0.07] hover:text-fg',
    },
    {
      key: 'email',
      label: 'Email',
      href: `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(`${shareBody}\n\n${fullUrl}`)}`,
      icon: <Icon name="mail" className="h-4 w-4 text-fg/60" />,
      hover: 'hover:bg-fg/[0.07] hover:text-fg',
    },
  ]

  const buttonLabel = copied ? 'Link copied' : jobTitle ? `Share ${jobTitle}` : 'Share job'
  const triggerClass = compact
    ? `relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition duration-200 active:scale-[0.94] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yzi-orange/60 focus-visible:ring-offset-2 focus-visible:ring-offset-card ${
        copied
          ? 'border-emerald-500/45 bg-emerald-500/12 text-emerald-400 light:text-emerald-700'
          : open
            ? 'border-yzi-orange/50 bg-yzi-orange/10 text-yzi-orange shadow-[0_0_0_3px_rgba(255,94,0,0.08)]'
            : 'border-fg/15 bg-fg/[0.03] text-fg/70 hover:border-yzi-orange/45 hover:bg-yzi-orange/[0.08] hover:text-yzi-orange'
      }`
    : `${BTN_GHOST} ${
        copied
          ? 'border-emerald-500/45 bg-emerald-500/10 text-emerald-400 light:text-emerald-700'
          : open
            ? 'border-yzi-orange/50 bg-yzi-orange/10 text-yzi-orange'
            : ''
      }`

  return (
    <div ref={rootRef} className={`relative inline-flex ${className}`} onClick={stop} onMouseDown={stop}>
      <button
        ref={triggerRef}
        type="button"
        onClick={toggleMenu}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={compact ? buttonLabel : undefined}
        title={compact ? (copied ? 'Link copied' : 'Share') : undefined}
        className={triggerClass}
      >
        <span onAnimationEnd={() => setPop(false)} className={`inline-flex ${pop && copied ? 'motion-safe:animate-pop' : ''}`}>
          <Icon name={copied ? 'check' : 'share'} className="h-[15px] w-[15px]" />
        </span>
        {!compact && <span>{copied ? 'Link copied' : 'Share'}</span>}
      </button>

      {open && (
        <>
          {/* Desktop popover menu (sm and up) */}
          <div
            id={menuId}
            role="menu"
            aria-label="Share this job"
            className={`hidden sm:block absolute z-40 w-52 rounded-2xl border border-fg/15 bg-card p-1.5 shadow-[0_20px_50px_-10px_rgba(0,0,0,0.7)] ring-1 ring-white/[0.06] light:border-fg/12 light:shadow-[0_18px_42px_-12px_rgba(15,15,30,0.18)] light:ring-black/[0.03] motion-safe:animate-fade ${
              openUp ? 'bottom-full mb-2' : 'top-full mt-2'
            } ${align === 'left' ? 'left-0' : 'right-0'}`}
          >
            <p className="px-2.5 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-fg/40">
              Share role
            </p>

            <button
              type="button"
              role="menuitem"
              onClick={handleCopy}
              className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yzi-orange/60 ${
                copied
                  ? 'bg-emerald-500/12 text-emerald-400 light:text-emerald-700'
                  : 'text-fg/90 hover:bg-fg/[0.07] hover:text-fg'
              }`}
            >
              <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg border ${copied ? 'border-emerald-500/30 bg-emerald-500/15' : 'border-fg/10 bg-fg/[0.04]'}`}>
                <Icon name={copied ? 'check' : 'copy'} className="h-3.5 w-3.5" />
              </span>
              <span className="truncate">{copied ? 'Link copied!' : 'Copy link'}</span>
            </button>

            <div className="my-1 border-t border-fg/[0.07]" role="separator" />

            {channels.map((ch) => (
              <a
                key={ch.key}
                role="menuitem"
                href={ch.href}
                target={ch.key === 'email' ? undefined : '_blank'}
                rel={ch.key === 'email' ? undefined : 'noopener noreferrer'}
                onClick={() => setOpen(false)}
                className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm text-fg/80 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yzi-orange/60 ${ch.hover}`}
              >
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-fg/10 bg-fg/[0.04]">
                  {ch.icon}
                </span>
                <span>{ch.label}</span>
              </a>
            ))}

            {canNativeShare && (
              <>
                <div className="my-1 border-t border-fg/[0.07]" role="separator" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleNativeShare}
                  className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm text-fg/75 transition hover:bg-fg/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yzi-orange/60"
                >
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-fg/10 bg-fg/[0.04]">
                    <Icon name="share" className="h-3.5 w-3.5" />
                  </span>
                  <span>More options…</span>
                </button>
              </>
            )}
          </div>

          {/* Mobile bottom sheet (below sm), portaled to body so card transforms never clip fixed positioning */}
          {typeof document !== 'undefined' &&
            createPortal(
              <div
                className="sm:hidden fixed inset-0 z-[320] flex items-end bg-black/60 backdrop-blur-[2px] motion-safe:animate-fade"
                onClick={(e) => {
                  e.stopPropagation()
                  if (e.target === e.currentTarget) setOpen(false)
                }}
                onMouseDown={stop}
              >
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-label="Share this job"
                  className="w-full rounded-t-3xl border-t border-fg/12 bg-card px-5 pb-[max(1.75rem,env(safe-area-inset-bottom))] pt-3 shadow-[0_-16px_48px_rgba(0,0,0,0.45)] motion-safe:animate-rise"
                >
                  <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-fg/15" aria-hidden="true" />
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-fg/45">Share role</p>
                      <h3 className="mt-0.5 truncate text-base font-semibold text-fg">{jobTitle || 'Job opportunity'}</h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setOpen(false)}
                      aria-label="Close share sheet"
                      className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-fg/12 bg-fg/[0.04] text-fg/70 active:scale-95"
                    >
                      <Icon name="x" className="h-4 w-4" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleCopy}
                    className={`mt-4 flex w-full items-center justify-center gap-2 rounded-2xl border px-4 py-3 text-sm font-semibold transition active:scale-[0.98] ${
                      copied
                        ? 'border-emerald-500/45 bg-emerald-500/14 text-emerald-400 light:text-emerald-700'
                        : 'border-fg/15 bg-fg/[0.05] text-fg active:bg-fg/[0.1]'
                    }`}
                  >
                    <Icon name={copied ? 'check' : 'copy'} className="h-4 w-4" />
                    {copied ? 'Link copied!' : 'Copy link'}
                  </button>

                  <div className="mt-4 grid grid-cols-4 gap-2">
                    {channels.map((ch) => (
                      <a
                        key={ch.key}
                        href={ch.href}
                        target={ch.key === 'email' ? undefined : '_blank'}
                        rel={ch.key === 'email' ? undefined : 'noopener noreferrer'}
                        onClick={() => setOpen(false)}
                        className="flex flex-col items-center gap-1.5 rounded-2xl py-2.5 text-center transition active:scale-95 active:bg-fg/[0.06]"
                      >
                        <span className="grid h-12 w-12 place-items-center rounded-2xl border border-fg/10 bg-fg/[0.04]">
                          {ch.icon}
                        </span>
                        <span className="text-xs font-medium text-fg/75">{ch.label}</span>
                      </a>
                    ))}
                  </div>

                  {canNativeShare && (
                    <button
                      type="button"
                      onClick={handleNativeShare}
                      className="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl border border-fg/10 bg-transparent py-2.5 text-sm font-medium text-fg/70 active:bg-fg/[0.05]"
                    >
                      <Icon name="share" className="h-4 w-4" />
                      More options…
                    </button>
                  )}
                </div>
              </div>,
              document.body,
            )}
        </>
      )}
    </div>
  )
}
