import { useId } from 'react'

// Soft 3D illustrations for empty screens (22 Dec 2026): flat shapes with a lit face, a darker side and a
// highlight, drawn as inline SVG so they need no files and follow both themes. Decorative (aria-hidden).
// names: matches, applications, work, business, requirements

const ORANGE = ['#FF9A3D', '#FF3D6E']
const PINK = ['#FF5E9C', '#8B5CF6']
const CYAN = ['#38E1F5', '#6366F1']

function Defs({ id }) {
  const g = (key, [a, b]) => (
    <linearGradient key={key} id={`${id}-${key}`} x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stopColor={a} />
      <stop offset="1" stopColor={b} />
    </linearGradient>
  )
  return (
    <defs>
      {g('o', ORANGE)}
      {g('p', PINK)}
      {g('c', CYAN)}
      <linearGradient id={`${id}-d`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#000" stopOpacity="0.28" />
        <stop offset="1" stopColor="#000" stopOpacity="0.5" />
      </linearGradient>
      <linearGradient id={`${id}-w`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#fff" stopOpacity="0.95" />
        <stop offset="1" stopColor="#fff" stopOpacity="0.75" />
      </linearGradient>
      <radialGradient id={`${id}-s`} cx="0.5" cy="0.5" r="0.5">
        <stop offset="0" stopColor="#000" stopOpacity="0.35" />
        <stop offset="1" stopColor="#000" stopOpacity="0" />
      </radialGradient>
    </defs>
  )
}

/** One slab of the stack: a lit top, a left side and a right side. */
function Slab({ id, y, fill }) {
  return (
    <g>
      <polygon points={`14,${y} 48,${y + 16} 48,${y + 25} 14,${y + 9}`} fill={`url(#${fill})`} />
      <polygon points={`14,${y} 48,${y + 16} 48,${y + 25} 14,${y + 9}`} fill={`url(#${id}-d)`} />
      <polygon points={`82,${y} 48,${y + 16} 48,${y + 25} 82,${y + 9}`} fill={`url(#${fill})`} />
      <polygon points={`82,${y} 48,${y + 16} 48,${y + 25} 82,${y + 9}`} fill={`url(#${id}-d)`} opacity="0.65" />
      <polygon points={`48,${y - 16} 82,${y} 48,${y + 16} 14,${y}`} fill={`url(#${fill})`} />
      <polygon points={`48,${y - 16} 82,${y} 48,${y + 16} 14,${y}`} fill="none" stroke="#fff" strokeOpacity="0.35" strokeWidth="1" />
    </g>
  )
}

const ART = {
  // Three layers, the top one marked: opportunities stacked and ranked for you.
  matches: (id) => (
    <>
      <ellipse cx="48" cy="86" rx="32" ry="6" fill={`url(#${id}-s)`} />
      <Slab id={id} y={62} fill={`${id}-c`} />
      <Slab id={id} y={46} fill={`${id}-p`} />
      <Slab id={id} y={30} fill={`${id}-o`} />
      <path d="M48 18.5l2.2 6 6 2.2-6 2.2-2.2 6-2.2-6-6-2.2 6-2.2z" fill="#fff" opacity="0.95" transform="translate(0 4)" />
    </>
  ),
  // A clipboard with a check: an application you can follow.
  applications: (id) => (
    <>
      <ellipse cx="50" cy="88" rx="28" ry="5" fill={`url(#${id}-s)`} />
      <rect x="24" y="16" width="52" height="68" rx="9" fill={`url(#${id}-p)`} />
      <rect x="24" y="16" width="52" height="68" rx="9" fill={`url(#${id}-d)`} opacity="0.6" />
      <rect x="20" y="12" width="52" height="68" rx="9" fill={`url(#${id}-o)`} />
      <rect x="20" y="12" width="52" height="68" rx="9" fill="none" stroke="#fff" strokeOpacity="0.4" />
      <rect x="27" y="22" width="38" height="52" rx="5" fill={`url(#${id}-w)`} />
      <rect x="34" y="6" width="24" height="12" rx="5" fill={`url(#${id}-c)`} />
      <rect x="34" y="6" width="24" height="12" rx="5" fill="none" stroke="#fff" strokeOpacity="0.45" />
      <circle cx="35" cy="36" r="4.5" fill={`url(#${id}-c)`} />
      <path d="m32.8 36 1.6 1.7 3-3.2" stroke="#fff" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="44" y="33.5" width="16" height="5" rx="2.5" fill="#94a3b8" opacity="0.7" />
      <rect x="31" y="48" width="29" height="5" rx="2.5" fill="#94a3b8" opacity="0.5" />
      <rect x="31" y="58" width="22" height="5" rx="2.5" fill="#94a3b8" opacity="0.5" />
    </>
  ),
  // A briefcase: work to find.
  work: (id) => (
    <>
      <ellipse cx="48" cy="86" rx="32" ry="6" fill={`url(#${id}-s)`} />
      <path d="M34 30v-6a6 6 0 0 1 6-6h16a6 6 0 0 1 6 6v6" fill="none" stroke={`url(#${id}-c)`} strokeWidth="6" strokeLinecap="round" />
      <rect x="12" y="30" width="72" height="50" rx="10" fill={`url(#${id}-p)`} />
      <rect x="12" y="30" width="72" height="50" rx="10" fill={`url(#${id}-d)`} opacity="0.55" />
      <rect x="12" y="28" width="72" height="34" rx="10" fill={`url(#${id}-o)`} />
      <rect x="12" y="28" width="72" height="34" rx="10" fill="none" stroke="#fff" strokeOpacity="0.4" />
      <rect x="40" y="54" width="16" height="14" rx="4" fill={`url(#${id}-w)`} />
      <rect x="45" y="58" width="6" height="6" rx="3" fill={`url(#${id}-c)`} />
      <path d="M18 34h60" stroke="#fff" strokeOpacity="0.35" strokeLinecap="round" />
    </>
  ),
  // A building: a business.
  business: (id) => (
    <>
      <ellipse cx="50" cy="88" rx="32" ry="6" fill={`url(#${id}-s)`} />
      <polygon points="64,26 82,34 82,82 64,82" fill={`url(#${id}-p)`} />
      <polygon points="64,26 82,34 82,82 64,82" fill={`url(#${id}-d)`} opacity="0.7" />
      <rect x="22" y="14" width="42" height="68" rx="4" fill={`url(#${id}-c)`} />
      <rect x="22" y="14" width="42" height="68" rx="4" fill="none" stroke="#fff" strokeOpacity="0.4" />
      {[24, 38, 52].map((y) => [30, 44].map((x) => <rect key={`${x}-${y}`} x={x} y={y} width="9" height="9" rx="2" fill={`url(#${id}-w)`} />))}
      <rect x="37" y="66" width="12" height="16" rx="2" fill={`url(#${id}-o)`} />
      {[44, 58, 70].map((y) => <rect key={y} x="69" y={y} width="7" height="7" rx="1.5" fill="#fff" opacity="0.7" />)}
    </>
  ),
  // A document with lines: a requirement.
  requirements: (id) => (
    <>
      <ellipse cx="50" cy="88" rx="26" ry="5" fill={`url(#${id}-s)`} />
      <path d="M26 14h30l18 18v46a6 6 0 0 1-6 6H26a6 6 0 0 1-6-6V20a6 6 0 0 1 6-6Z" fill={`url(#${id}-c)`} transform="translate(4 4)" />
      <path d="M26 14h30l18 18v46a6 6 0 0 1-6 6H26a6 6 0 0 1-6-6V20a6 6 0 0 1 6-6Z" fill={`url(#${id}-o)`} />
      <path d="M56 14l18 18H62a6 6 0 0 1-6-6V14Z" fill="#000" opacity="0.28" />
      <path d="M26 14h30l18 18v46a6 6 0 0 1-6 6H26a6 6 0 0 1-6-6V20a6 6 0 0 1 6-6Z" fill="none" stroke="#fff" strokeOpacity="0.4" />
      <rect x="28" y="40" width="32" height="5" rx="2.5" fill="#fff" opacity="0.9" />
      <rect x="28" y="52" width="40" height="5" rx="2.5" fill="#fff" opacity="0.75" />
      <rect x="28" y="64" width="26" height="5" rx="2.5" fill="#fff" opacity="0.6" />
    </>
  ),
}

export default function Icon3d({ name = 'work', className = 'h-20 w-20' }) {
  const id = useId().replace(/:/g, '')
  const art = ART[name] ?? ART.work
  return (
    <svg viewBox="0 0 96 96" className={className} aria-hidden="true" focusable="false">
      <Defs id={id} />
      {art(id)}
    </svg>
  )
}
