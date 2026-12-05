import { useEffect, useState } from 'react'
import { currentMe, getMe, onMeChange } from '../../services/marketplaceAuthService'

/** { me, loading }: the signed in person (or null), shared across the page. */
export function useMe() {
  const [me, setMe] = useState(currentMe() ?? null)
  const [loading, setLoading] = useState(currentMe() === undefined)
  useEffect(() => {
    let alive = true
    const off = onMeChange((u) => {
      if (!alive) return
      setMe(u)
      setLoading(false)
    })
    getMe().then((u) => {
      if (!alive) return
      setMe(u)
      setLoading(false)
    })
    return () => {
      alive = false
      off()
    }
  }, [])
  return { me, loading }
}

/** A same site path to go back to after sign in, or My Work (spec 0008 AC-2). Never another site (no open redirect). */
export function safeNext(value) {
  const v = String(value ?? '')
  return v.startsWith('/') && !v.startsWith('//') && !v.startsWith('/\\') ? v : '/my-work'
}
