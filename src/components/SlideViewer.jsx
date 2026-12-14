import { useEffect } from 'react'

// Full-screen view of the same image the phone slider shows, whole. Sits above the announcement bar (z-200).
function SlideViewer({ src, alt, onClose }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = previous
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  return (
    <div role="dialog" aria-modal="true" aria-label={alt} className="fixed inset-0 z-[250] bg-black flex flex-col">
      <div className="flex justify-end p-4">
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="w-11 h-11 rounded-full bg-white/15 flex items-center justify-center text-white transition hover:bg-white/25"
        >
          ✕
        </button>
      </div>

      <div className="flex-1 min-h-0 flex items-center justify-center px-2">
        <img src={src} alt={alt} className="max-w-full max-h-full object-contain" />
      </div>

      <p className="py-5 text-center text-sm text-white/70">Tap ✕ to go back</p>
    </div>
  )
}

export default SlideViewer
