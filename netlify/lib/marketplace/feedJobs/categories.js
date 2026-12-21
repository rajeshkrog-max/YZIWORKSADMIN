// The industry / category list shown in the filter (spec 0016). Each board has its own categories, so every job is
// put into one of these by the board's own category first, then by words in the title. Pure.

export const CATEGORIES = [
  ['software', 'Software & IT'],
  ['data', 'Data & Analytics'],
  ['design', 'Design & Creative'],
  ['marketing', 'Sales & Marketing'],
  ['support', 'Customer Support'],
  ['finance', 'Finance, Accounting & Legal'],
  ['hr', 'HR & Recruiting'],
  ['writing', 'Writing, Content & Languages'],
  ['operations', 'Operations, Admin & Management'],
  ['product', 'Product & Project Management'],
  ['engineering', 'Engineering & Manufacturing'],
  ['healthcare', 'Healthcare & Science'],
  ['education', 'Education & Training'],
  ['hospitality', 'Retail, Hospitality & Logistics'],
  ['other', 'Other'],
]
export const CATEGORY_KEYS = CATEGORIES.map(([key]) => key)
export const CATEGORY_LABELS = Object.fromEntries(CATEGORIES)

// What the boards call things (lower case) -> our key.
const SOURCE_MAP = {
  'software development': 'software', 'devops / sysadmin': 'software', qa: 'software', 'websites, it & software': 'software', 'mobile phones & computing': 'software',
  data: 'data', 'data entry & admin': 'operations',
  design: 'design', 'design, media & architecture': 'design',
  marketing: 'marketing', 'sales / business': 'marketing', 'sales & marketing': 'marketing',
  'customer service': 'support',
  'finance / legal': 'finance', 'business, accounting, human resources & legal': 'finance',
  'human resources': 'hr',
  writing: 'writing', 'writing & content': 'writing', 'translation & languages': 'writing',
  product: 'product', 'project management': 'product',
  'engineering & science': 'engineering', 'product sourcing & manufacturing': 'engineering',
  'training & education': 'education',
  'local jobs & services': 'hospitality',
}

// Words in a title, tried in order (the job's role first, the tools it names last: a "Sales Manager, software" is sales) when the board's category is missing or vague ("All others").
const TITLE_RULES = [
  ['data', /\b(data (scientist|analyst|engineer)|analytics|machine learning|\bml\b|business intelligence|\bbi\b)\b/i],
  ['support', /\b(customer (support|service|success)|support (agent|specialist|executive)|call cent(er|re)|help ?desk)\b/i],
  ['hr', /\b(recruit|talent acquisition|human resources|\bhr\b|people operations)\b/i],
  ['product', /\b(product (manager|owner)|project manager|program manager|scrum)\b/i],
  ['marketing', /\b(marketing|seo|sales|business development|account executive|growth|brand|social media|advertis)\b/i],
  ['finance', /\b(account(ant|ing)|finance|financial|audit|tax|bookkeep|payroll|legal|lawyer|compliance|banking)\b/i],
  ['design', /\b(designer|ux|ui|graphic|illustrat|animator|video editor|3d|creative)\b/i],
  ['writing', /\b(writer|copywrit|content|editor|translator|transcription|proofread)\b/i],
  ['healthcare', /\b(nurse|doctor|medical|clinical|pharma|health ?care|therap|laborator)\b/i],
  ['education', /\b(teacher|tutor|trainer|lecturer|professor|instructor|education)\b/i],
  ['engineering', /\b(mechanical|electrical|civil|manufactur|production engineer|plant|maintenance|cad|autocad)\b/i],
  ['hospitality', /\b(chef|cook|waiter|restaurant|hotel|retail|store|warehouse|driver|delivery|logistics|supply chain|cashier|shop)\b/i],
  ['software', /\b(developer|engineer(ing)? manager|software|frontend|front-end|backend|back-end|full[- ]?stack|devops|sre|python|java(script)?|react|node|php|android|ios|qa|tester|cloud|security engineer|sysadmin|it support|programmer|web developer)\b/i],
  ['operations', /\b(operations|administrat|assistant|coordinator|office|manager|executive|receptionist|data entry|virtual assistant)\b/i],
]

/** → one of CATEGORY_KEYS. */
export function categoryOf({ sourceCategory, title = '', tags = [] } = {}) {
  const mapped = SOURCE_MAP[String(sourceCategory ?? '').trim().toLowerCase()]
  if (mapped) return mapped
  const text = `${title} ${(tags ?? []).slice(0, 5).join(' ')}`
  for (const [key, re] of TITLE_RULES) if (re.test(text)) return key
  return 'other'
}
