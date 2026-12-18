// Sample resume for the unit tests and the DEV mock. Invented person.
// SAMPLE_RESUME = what the resume check stores for it (highlight + field + the profile from seraResume/profile.js).

export const SAMPLE_RESUME_TEXT = `Priya Sharma
Pune, Maharashtra · priya.sample@example.com

EDUCATION
B.Com (Computer Applications), Savitri College of Commerce, Pune — 2025, 7.8 CGPA

EXPERIENCE
Data Analyst Intern — Meridale Home Stores (retail chain, 14 stores), Pune · Jan 2025 – Jun 2025
- Cleaned the monthly sales data in Excel: removed duplicates, fixed date formats, merged two regional sheets.
- Built a Power BI dashboard showing sales by region; used by the regional manager every Monday.
- Found that two regions used different product codes; built a mapping table so totals matched.
- Wrote a one-page weekly summary for store managers.

PROJECTS
Expense tracker (college) — Excel + basic SQL on a sample dataset of 2,000 transactions.

SKILLS
Excel (pivot tables, VLOOKUP, data cleaning), Power BI, basic SQL, Google Sheets, clear written reports

LANGUAGES
English, Hindi, Marathi`

export const SAMPLE_RESUME = {
  objectKey: 'sera-interviews/mock/Priya_Sharma_Resume.pdf',
  highlight: 'I saw you built a Power BI sales dashboard at Meridale Home Stores that your manager used every Monday.',
  field: 'data analysis',
  level: 'fresher',
  yearsExperience: 0.5,
  brief: 'Data analyst intern at a 14-store retail chain (Jan–Jun 2025). Cleaned monthly sales data in Excel and built a Power BI sales dashboard the regional manager used every Monday; fixed mismatched product codes with a mapping table.',
}
