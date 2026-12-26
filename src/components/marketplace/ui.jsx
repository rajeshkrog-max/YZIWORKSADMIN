// Building blocks for the marketplace pages, in the site's look (tokens from src/index.css).
// One place for buttons, fields, cards, badges, avatars and empty states, so every page reads the same.
import Icon from './icons'
import Icon3d from './Icon3d'

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yzi-orange/60 focus-visible:ring-offset-2 focus-visible:ring-offset-surface'

export const BTN_PRIMARY = `inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-gradient-to-r from-yzi-orange to-yzi-pink text-white text-sm font-semibold shadow-[0_8px_24px_-8px_rgba(255,0,138,0.55)] hover:brightness-110 hover:shadow-[0_10px_28px_-8px_rgba(255,0,138,0.7)] active:scale-[0.98] transition disabled:opacity-45 disabled:shadow-none disabled:cursor-not-allowed disabled:active:scale-100 ${FOCUS}`
export const BTN_GHOST = `inline-flex items-center justify-center gap-2 px-4 py-2 rounded-full border border-fg/15 bg-fg/[0.03] text-sm font-medium text-fg/85 hover:border-fg/30 hover:bg-fg/[0.06] hover:text-fg active:scale-[0.98] transition disabled:opacity-45 disabled:cursor-not-allowed ${FOCUS}`
export const BTN_TEXT = `inline-flex items-center gap-1.5 rounded-md text-sm font-medium text-fg/65 hover:text-fg transition ${FOCUS}`
export const INPUT =
  'w-full rounded-xl bg-surface-2/70 border border-fg/12 px-3.5 py-2.5 text-sm text-fg placeholder:text-fg/35 hover:border-fg/25 focus:outline-none focus:border-yzi-orange/70 focus:ring-4 focus:ring-yzi-orange/15 transition disabled:opacity-60'
export const SELECT = `${INPUT} appearance-none bg-no-repeat pr-9 bg-[length:16px] bg-[right_0.75rem_center] bg-[url("data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20viewBox='0%200%2024%2024'%20fill='none'%20stroke='%23888'%20stroke-width='2'%20stroke-linecap='round'%20stroke-linejoin='round'%3E%3Cpath%20d='m6%209%206%206%206-6'/%3E%3C/svg%3E")]`
export const CARD = 'rounded-2xl bg-card border border-fg/10 shadow-[0_1px_0_rgba(255,255,255,0.04)_inset] light:shadow-[0_1px_3px_rgba(15,15,30,0.06)]'

export function Spinner({ label = 'Loading' }) {
  return (
    <div role="status" className="flex items-center gap-3 text-fg/60 text-sm py-10 justify-center">
      <span className="h-4 w-4 rounded-full border-2 border-fg/20 border-t-yzi-orange animate-spin" aria-hidden="true" />
      {label}…
    </div>
  )
}

/** tone: 'error' | 'ok' | 'info' | 'warn' */
export function Notice({ tone = 'info', children, className = '' }) {
  const styles = {
    error: ['border-red-500/30 bg-red-500/[0.08] text-red-200 light:text-red-800', 'alert', 'text-red-400 light:text-red-600'],
    ok: ['border-emerald-500/30 bg-emerald-500/[0.08] text-emerald-100 light:text-emerald-900', 'checkCircle', 'text-emerald-400 light:text-emerald-600'],
    warn: ['border-amber-500/30 bg-amber-500/[0.08] text-amber-100 light:text-amber-900', 'alert', 'text-amber-400 light:text-amber-600'],
    info: ['border-fg/12 bg-fg/[0.04] text-fg/80', 'info', 'text-fg/50'],
  }
  const [box, icon, iconColor] = styles[tone]
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`flex gap-3 rounded-xl border px-4 py-3 text-sm leading-relaxed ${box} ${className}`}>
      <Icon name={icon} className={`h-[18px] w-[18px] mt-px ${iconColor}`} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}

export function Field({ label, hint, children, htmlFor, optional }) {
  return (
    <label className="block" htmlFor={htmlFor}>
      <span className="flex items-baseline gap-2 text-sm font-medium text-fg/85 mb-1.5">
        {label}
        {optional && <span className="text-xs font-normal text-fg/40">Optional</span>}
      </span>
      {children}
      {hint && <span className="block text-xs text-fg/50 mt-1.5 leading-relaxed">{hint}</span>}
    </label>
  )
}

/** An on/off switch with an accessible label (AC-10 flags). */
export function Switch({ checked, onChange, label, disabled }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${FOCUS} disabled:opacity-50 disabled:cursor-wait ${
        checked ? 'bg-gradient-to-r from-yzi-orange to-yzi-pink' : 'bg-fg/15 hover:bg-fg/25'
      }`}
    >
      <span className={`inline-block h-5 w-5 rounded-full bg-white shadow-md transition-transform duration-200 ${checked ? 'translate-x-[22px]' : 'translate-x-0.5'}`} />
    </button>
  )
}

/** A small pill. tone: neutral | brand | ok | warn | muted | info */
export function Badge({ tone = 'neutral', icon, children, className = '' }) {
  const tones = {
    neutral: 'bg-fg/[0.06] text-fg/75 border-fg/10',
    brand: 'bg-yzi-orange/12 text-accent-orange-fg border-yzi-orange/25',
    ok: 'bg-emerald-500/12 text-emerald-300 light:text-emerald-700 border-emerald-500/25',
    warn: 'bg-amber-500/12 text-amber-300 light:text-amber-700 border-amber-500/25',
    info: 'bg-yzi-blue/12 text-sky-300 light:text-sky-700 border-yzi-blue/25',
    muted: 'bg-transparent text-fg/45 border-fg/10',
  }
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium ${tones[tone]} ${className}`}>
      {icon && <Icon name={icon} className="h-3.5 w-3.5" />}
      {children}
    </span>
  )
}

/** A fact with an icon, used on job cards and the job page. */
export function Meta({ icon, children }) {
  if (!children) return null
  return (
    <span className="inline-flex items-center gap-1.5 text-fg/65">
      <Icon name={icon} className="h-4 w-4 text-fg/40" />
      {children}
    </span>
  )
}

const AVATAR_GRADIENTS = [
  'from-yzi-orange to-yzi-pink',
  'from-yzi-pink to-yzi-purple',
  'from-yzi-purple to-yzi-blue',
  'from-yzi-blue to-yzi-cyan',
  'from-yzi-cyan to-emerald-400',
  'from-amber-400 to-yzi-orange',
]
const MASK = '********'
const CONFIDENTIAL_NAMES = new Set(['confidential employer', 'undisclosed'])

/** A company's initials on a brand gradient; a shield-check when confidential; a lock when the name is hidden (masked jobs, AC-16). */
export function CompanyAvatar({ name, size = 'md' }) {
  const sizes = { sm: 'h-9 w-9 text-xs rounded-lg', md: 'h-11 w-11 text-sm rounded-xl', lg: 'h-14 w-14 text-base rounded-2xl' }
  const hidden = !name || name === MASK
  if (hidden) {
    return (
      <span className={`grid place-items-center border border-fg/10 bg-fg/[0.06] text-fg/45 ${sizes[size]}`} aria-hidden="true">
        <Icon name="lock" className="h-[45%] w-[45%]" />
      </span>
    )
  }
  if (CONFIDENTIAL_NAMES.has(String(name).trim().toLowerCase())) {
    return (
      <span className={`grid place-items-center border border-fg/10 bg-fg/[0.06] text-fg/65 ${sizes[size]}`} aria-hidden="true">
        <Icon name="shieldCheck" className="h-[52%] w-[52%]" />
      </span>
    )
  }
  const words = name.replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/)
  const initials = ((words[0]?.[0] ?? '') + (words[1]?.[0] ?? '')).toUpperCase() || '·'
  let hash = 0
  for (const ch of name) hash = (hash * 31 + ch.codePointAt(0)) >>> 0
  return (
    <span className={`grid place-items-center bg-gradient-to-br font-bold text-white shadow-inner ${AVATAR_GRADIENTS[hash % AVATAR_GRADIENTS.length]} ${sizes[size]}`} aria-hidden="true">
      {initials}
    </span>
  )
}

/** A person's initial in a circle, for the account menu and lists. */
export function PersonAvatar({ name, email, className = 'h-8 w-8 text-xs' }) {
  const letter = (name || email || '?').trim()[0]?.toUpperCase() ?? '?'
  return (
    <span className={`grid place-items-center rounded-full bg-gradient-to-br from-yzi-orange to-yzi-pink font-semibold text-white ${className}`} aria-hidden="true">
      {letter}
    </span>
  )
}

/** The page title block: an optional eyebrow, the title, a line under it, and actions on the right. */
export function PageHeader({ eyebrow, title, subtitle, actions, children }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="min-w-0 max-w-3xl">
        {eyebrow && <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent-orange-fg">{eyebrow}</p>}
        <h1 className="mt-1.5 text-3xl sm:text-4xl font-bold tracking-tight text-fg break-words">{title}</h1>
        {subtitle && <p className="mt-2 text-[15px] leading-relaxed text-fg/60">{subtitle}</p>}
        {children}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-3">{actions}</div>}
    </header>
  )
}

/** A calm "nothing here" block with an icon, a line, and an optional action. */
export function EmptyState({ icon = 'briefcase', icon3d, title, children, action }) {
  return (
    <div className={`${CARD} flex flex-col items-center px-6 py-14 text-center`}>
      {icon3d ? (
        <Icon3d name={icon3d} className="h-20 w-20 drop-shadow-[0_10px_18px_rgba(255,61,110,0.25)]" />
      ) : (
        <span className="grid h-14 w-14 place-items-center rounded-2xl border border-fg/10 bg-gradient-to-br from-yzi-orange/15 to-yzi-pink/10 text-accent-orange-fg">
          <Icon name={icon} className="h-6 w-6" />
        </span>
      )}
      <h2 className="mt-5 text-lg font-semibold">{title}</h2>
      {children && <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-fg/60">{children}</p>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  )
}

/** A grey placeholder bar that shimmers while content loads. */
export function Skeleton({ className = 'h-4 w-full' }) {
  return <span className={`block rounded-md bg-fg/[0.07] skeleton-shine motion-safe:animate-shine ${className}`} aria-hidden="true" />
}

/** A number with a label, for summary rows. */
export function StatCard({ label, value, icon, tone = 'neutral', active, onClick }) {
  const ring = { neutral: 'text-fg/50', ok: 'text-emerald-400 light:text-emerald-600', warn: 'text-amber-400 light:text-amber-600', muted: 'text-fg/40', brand: 'text-accent-orange-fg' }
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      aria-pressed={onClick ? Boolean(active) : undefined}
      className={`${CARD} flex items-center gap-4 p-4 text-left transition ${onClick ? `hover:border-fg/25 ${FOCUS}` : ''} ${active ? 'border-yzi-orange/50 bg-yzi-orange/[0.05]' : ''}`}
    >
      {icon && (
        <span className={`grid h-10 w-10 place-items-center rounded-xl bg-fg/[0.05] ${ring[tone]}`}>
          <Icon name={icon} className="h-5 w-5" />
        </span>
      )}
      <span>
        <span className="block text-2xl font-bold leading-none tabular-nums">{value}</span>
        <span className="mt-1 block text-xs text-fg/55">{label}</span>
      </span>
    </Tag>
  )
}

/** A titled card section for long forms. */
export function Section({ title, description, children, className = '' }) {
  return (
    <section className={`${CARD} p-5 sm:p-6 ${className}`}>
      {title && (
        <div className="mb-5">
          <h2 className="text-base font-semibold">{title}</h2>
          {description && <p className="mt-1 text-sm text-fg/55">{description}</p>}
        </div>
      )}
      {children}
    </section>
  )
}

/** A pill that toggles on and off (filters, skills). */
export function Chip({ on, onClick, children, count }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm transition ${FOCUS} ${
        on ? 'border-yzi-orange/60 bg-yzi-orange/15 text-fg' : 'border-fg/12 bg-fg/[0.03] text-fg/70 hover:border-fg/25 hover:text-fg'
      }`}
    >
      {on && <Icon name="check" className="h-3.5 w-3.5 text-accent-orange-fg" />}
      {children}
      {count != null && <span className="text-xs text-fg/45 tabular-nums">{count}</span>}
    </button>
  )
}
