import { useState, useEffect, useRef, useCallback } from 'react'
import { useTheme } from '../theme/useTheme'
import SlideViewer from './SlideViewer'
import slide1 from '../assets/slide1.webp'
import slide2 from '../assets/slide2.webp'
import slide3 from '../assets/slide3.webp'
import slide4 from '../assets/slide4.webp'
import slideLight1 from '../assets/slides-light/slide1.webp'
import slideLight2 from '../assets/slides-light/slide2.webp'
import slideLight3 from '../assets/slides-light/slide3.webp'
import slideLight4 from '../assets/slides-light/slide4.webp'
import phoneDark1 from '../assets/phone/home-dark-1.webp'
import phoneDark2 from '../assets/phone/home-dark-2.webp'
import phoneDark3 from '../assets/phone/home-dark-3.webp'
import phoneDark4 from '../assets/phone/home-dark-4.webp'
import phoneLight1 from '../assets/phone/home-light-1.webp'
import phoneLight2 from '../assets/phone/home-light-2.webp'
import phoneLight3 from '../assets/phone/home-light-3.webp'
import phoneLight4 from '../assets/phone/home-light-4.webp'

// Same index = same slide in both themes. Pairs share dimensions
// (slide1 1810×869, slides 2–4 1915×821), so layout never shifts.
const HOME_DARK_SLIDES = [slide1, slide2, slide3, slide4]
const HOME_LIGHT_SLIDES = [slideLight1, slideLight2, slideLight3, slideLight4]
// Tall versions for phones, built from the slides above by scripts/build-phone-slides.py.
const HOME_DARK_PHONE_SLIDES = [phoneDark1, phoneDark2, phoneDark3, phoneDark4]
const HOME_LIGHT_PHONE_SLIDES = [phoneLight1, phoneLight2, phoneLight3, phoneLight4]
const SWIPE_THRESHOLD = 45 // px — how far a touch must move to count as a swipe, not a tap
const AUTOPLAY_MS = 10000  // desktop-only autoplay speed (10 s, 22 Dec 2026 request; the dots and swipe still work by hand)

const HOME_SLIDE_ALTS = [
  'YZI Works — AI-powered flexible work platform connecting talent and businesses',
  'Find flexible full-time, part-time, freelance, and project opportunities across India',
  'Hire verified, matched talent faster for your business requirements',
  'Prepare for your next opportunity with Meet AI Sera',
]

// Home and Meet Sera share this slider (same frame, height, dots, autoplay,
// swipe and full-screen viewer); only the slide sets differ.
// Pass darkSlides/lightSlides as module-level arrays so they stay stable.
function HeroSlider({
  darkSlides = HOME_DARK_SLIDES,
  lightSlides = HOME_LIGHT_SLIDES,
  darkPhoneSlides = HOME_DARK_PHONE_SLIDES,
  lightPhoneSlides = HOME_LIGHT_PHONE_SLIDES,
  phoneAspect = 'aspect-[900/1180]', // the shape of the phone images (a full class name, for Tailwind)
  altLabel = 'YZI Works slide',
  altTexts = HOME_SLIDE_ALTS,
}) {
  const { isDark } = useTheme()
  const slides = isDark ? darkSlides : lightSlides
  const phoneSlides = isDark ? darkPhoneSlides : lightPhoneSlides
  const slideCount = darkSlides.length
  const [current, setCurrent] = useState(0)
  const [isViewerOpen, setIsViewerOpen] = useState(false)
  const closeViewer = useCallback(() => setIsViewerOpen(false), [])
  const [isDesktop, setIsDesktop] = useState(
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  )

  const touchStartX = useRef(0)
  const touchStartY = useRef(0)
  const didSwipe = useRef(false)

  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth >= 768)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // Autoplay — desktop only
  useEffect(() => {
    if (!isDesktop) return
    const timer = setInterval(() => {
      setCurrent((prev) => (prev + 1) % slideCount)
    }, AUTOPLAY_MS)
    return () => clearInterval(timer)
  }, [isDesktop, slideCount])

  // Warm the other theme's slides so a switch is instant. Skipped on Data Saver.
  useEffect(() => {
    if (navigator.connection?.saveData) return
    const inactive = isDesktop
      ? (isDark ? lightSlides : darkSlides)
      : (isDark ? lightPhoneSlides : darkPhoneSlides)
    const run = () => inactive.forEach((src) => { new Image().src = src })
    if ('requestIdleCallback' in window) {
      const id = window.requestIdleCallback(run)
      return () => window.cancelIdleCallback(id)
    }
    const id = setTimeout(run, 2000)
    return () => clearTimeout(id)
  }, [isDark, isDesktop, darkSlides, lightSlides, darkPhoneSlides, lightPhoneSlides])

  const goTo = (index) => setCurrent(((index % slideCount) + slideCount) % slideCount)
  const goNext = () => goTo(current + 1)
  const goPrev = () => goTo(current - 1)

  const handleTouchStart = (e) => {
    didSwipe.current = false
    touchStartX.current = e.touches[0].clientX
    touchStartY.current = e.touches[0].clientY
  }

  const handleTouchEnd = (e) => {
    const dx = e.changedTouches[0].clientX - touchStartX.current
    const dy = e.changedTouches[0].clientY - touchStartY.current

    if (Math.abs(dx) < Math.abs(dy)) return // vertical scroll, not a swipe

    if (Math.abs(dx) > SWIPE_THRESHOLD) {
      didSwipe.current = true
      if (dx < 0) goNext()
      else goPrev()
    }
  }

  const handleSlideClick = () => {
    if (didSwipe.current) {
      didSwipe.current = false
      return
    }
    if (window.innerWidth < 768) {
      setIsViewerOpen(true)
    }
  }

  return (
    <>
      <section className="relative w-full pt-[108px] md:pt-[112px]">
        <div
          className={`relative w-full overflow-hidden bg-pure
                     ${phoneAspect} md:aspect-auto md:h-[78vh] lg:h-[85vh]`}
        >
          {/* Sliding Track */}
          <div
            className="flex h-full transition-transform duration-700 ease-in-out"
            style={{ transform: `translateX(-${current * 100}%)` }}
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
          >
            {slides.map((slide, index) => (
              <div
                key={index}
                className="w-full h-full flex-shrink-0 relative cursor-pointer md:cursor-default"
                onClick={handleSlideClick}
              >
                <picture className="contents">
                  <source media="(max-width: 767px)" srcSet={phoneSlides[index]} />
                  <img
                    src={slide}
                    alt={altTexts[index] ?? `${altLabel} ${index + 1}`}
                    className="w-full h-full object-cover md:object-contain md:object-center"
                  />
                </picture>
                {/* Desktop, dark slides only: a wash greys out light artwork and dims the phone versions */}
                {isDark && (
                  <div className="hidden md:block absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-black/40 pointer-events-none"></div>
                )}

                {/* Small hint only on mobile */}
                <div className="absolute bottom-5 left-1/2 -translate-x-1/2 md:hidden pointer-events-none whitespace-nowrap">
                  <span className="text-[11px] text-white/70 tracking-wide bg-black/40 px-3 py-1 rounded-full">
                    Swipe, or tap to view full screen
                  </span>
                </div>
              </div>
            ))}
          </div>

          {/* Indicators */}
          <div className="absolute bottom-1 md:bottom-5 left-1/2 -translate-x-1/2 z-20 flex gap-2">
            {slides.map((_, index) => (
              <button
                key={index}
                aria-label={`Go to slide ${index + 1}`}
                onClick={(e) => {
                  e.stopPropagation()
                  goTo(index)
                }}
                // after: pseudo-element widens the tap target without changing the look
                className={`relative h-1.5 rounded-full transition-all duration-300 after:absolute after:-inset-x-1 after:-inset-y-3 ${
                  index === current ? 'bg-fg w-7' : 'bg-fg/50 w-2.5'
                }`}
              />
            ))}
          </div>
        </div>
      </section>

      {/* ===== Full Image Viewer (Mobile only) ===== */}
      {isViewerOpen && (
        <SlideViewer src={phoneSlides[current]} alt={altTexts[current] ?? `${altLabel} ${current + 1}`} onClose={closeViewer} />
      )}
    </>
  )
}

export default HeroSlider
