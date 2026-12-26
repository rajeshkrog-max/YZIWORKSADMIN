// Single source of truth for per-route SEO metadata (browser hook + build-time static HTML generator).
// Pure ES module with no React or Node dependencies so both Vite/browser and scripts/prerender-seo.mjs share it.
import { SERA_VISITOR_PLAN, formatRupees } from './seraPricing.js'

export const SITE_ORIGIN = 'https://yziworks.com'
export const SITE_NAME = 'YZI Works'
export const DEFAULT_OG_IMAGE = `${SITE_ORIGIN}/web-app-manifest-512x512.png`

const PRICE = formatRupees(SERA_VISITOR_PLAN.pricePaise)
const MRP = formatRupees(SERA_VISITOR_PLAN.mrpPaise)
const PRICE_INR = SERA_VISITOR_PLAN.pricePaise / 100

export const ORGANIZATION_SAME_AS = [
  'https://www.youngzoneindia.com',
  'https://www.instagram.com/yziworks',
  'https://www.linkedin.com/in/yziworks',
  'https://www.facebook.com/youngzoneindia',
]

export const SERA_FAQ_LD = {
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: [
    {
      '@type': 'Question',
      name: 'Who is this interview for?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'Experienced professionals, freshers, interns, students, freelancers, gig workers, contract workers and more, who want to use AI SERA to match with better opportunities, apply for them and prepare for them.',
      },
    },
    {
      '@type': 'Question',
      name: 'What do I receive?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'Resume Review + Matching Opportunities + Quick Interview Session + Detailed PDF Report.',
      },
    },
    {
      '@type': 'Question',
      name: 'Does this guarantee a job or interview selection?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'No. SERA Interview is a preparation tool. Your interview outcome depends on many factors, and results are not guaranteed.',
      },
    },
    {
      '@type': 'Question',
      name: 'How much does it cost?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: `The introductory purchase price is ${PRICE}, against the stated ${MRP} actual price.`,
      },
    },
    {
      '@type': 'Question',
      name: 'When will I receive my report?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'Immediately after the interview ends. SERA might take 1–2 minutes for processing.',
      },
    },
    {
      '@type': 'Question',
      name: 'What happens if I experience a technical issue?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'Please email us at support@yziworks.com with a screenshot of the error message or your session ID, and our team will help you recover your session, or with a refund if applicable.',
      },
    },
  ],
}

export const SERA_SERVICE_LD = {
  '@context': 'https://schema.org',
  '@type': 'Service',
  name: 'Meet AI Sera — AI Interview & Resume Review',
  provider: { '@type': 'Organization', name: SITE_NAME, url: `${SITE_ORIGIN}/` },
  serviceType: 'AI Resume Review and Mock Voice Interview',
  areaServed: { '@type': 'Country', name: 'India' },
  url: `${SITE_ORIGIN}/meet-sera`,
  offers: {
    '@type': 'Offer',
    price: PRICE_INR,
    priceCurrency: SERA_VISITOR_PLAN.currency,
    url: `${SITE_ORIGIN}/meet-sera`,
    availability: 'https://schema.org/InStock',
  },
}

export const DEFAULT_SEO = {
  title: 'YZI Works | AI-Powered Flexible Work Platform',
  description:
    'AI-powered flexible work platform by Young Zone India connecting talent and businesses across full-time, part-time, freelance, and project roles in India.',
  canonical: `${SITE_ORIGIN}/`,
  ogType: 'website',
  robots: null,
  jsonLd: null,
}

/** Public static routes mirrored into dist/seo/*.html by scripts/prerender-seo.mjs. */
export const PUBLIC_ROUTES_SEO = {
  '/': {
    file: 'home.html',
    ...DEFAULT_SEO,
  },
  '/work': {
    file: 'work.html',
    title: 'Find Work — Jobs & Flexible Opportunities | YZI Works',
    description:
      'Browse verified full-time, part-time, freelance, and remote opportunities on YZI Works and across the web. Prepare with AI Sera and apply in one step.',
    canonical: `${SITE_ORIGIN}/work`,
    ogType: 'website',
  },
  '/business': {
    file: 'business.html',
    title: 'Find People — Hire Talent Faster | YZI Works',
    description:
      'Submit hiring requirements for full-time, part-time, project, or task-based roles. YZI Works screens, shortlists, and coordinates reliable candidates.',
    canonical: `${SITE_ORIGIN}/business`,
    ogType: 'website',
  },
  '/meet-sera': {
    file: 'meet-sera.html',
    title: 'Meet AI Sera — Resume Review & Voice Interview | YZI Works',
    description: `Upload your resume, get matched role offers, complete a 3-round AI voice interview, and receive a detailed PDF report. One-time ${PRICE} introductory offer.`,
    canonical: `${SITE_ORIGIN}/meet-sera`,
    ogType: 'website',
    jsonLd: [SERA_SERVICE_LD, SERA_FAQ_LD],
  },
  '/about': {
    file: 'about.html',
    title: 'About Young Zone India & YZI Works | Our Story',
    description:
      'Learn how Young Zone India (DPIIT Startup India-recognised, est. 2017) built YZI Works to make work more flexible, accessible, and independent for India.',
    canonical: `${SITE_ORIGIN}/about`,
    ogType: 'website',
  },
  '/application-process': {
    file: 'application-process.html',
    title: 'Application Process — How Review Works | YZI Works',
    description:
      'Understand the three-stage YZI Works application process: Program Fit Check (2–3 days), Internal Review (7 days), and Result Announcement (14 days).',
    canonical: `${SITE_ORIGIN}/application-process`,
    ogType: 'website',
  },
  '/terms': {
    file: 'terms.html',
    title: 'Terms of Use | YZI Works',
    description:
      'Terms of Use for YZI Works by YZI Productions Private Limited covering talent, businesses, Meet AI Sera, payments, and data protection under DPDP Act, 2023.',
    canonical: `${SITE_ORIGIN}/terms`,
    ogType: 'article',
  },
  '/refund-policy': {
    file: 'refund-policy.html',
    title: 'Refund Policy | YZI Works',
    description:
      'Refund eligibility, timelines, and support instructions for paid Meet AI Sera sessions on YZI Works, processed back to your original Razorpay payment method.',
    canonical: `${SITE_ORIGIN}/refund-policy`,
    ogType: 'article',
  },
}

export function privatePageSeo(title, path) {
  return {
    title: `${title} · ${SITE_NAME}`,
    description: DEFAULT_SEO.description,
    canonical: `${SITE_ORIGIN}${path}`,
    ogType: 'website',
    robots: 'noindex, nofollow',
    jsonLd: null,
  }
}
