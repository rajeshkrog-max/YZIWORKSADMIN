import { PANEL, SECTION_LABEL, SECTION_TITLE } from './reportStyles'

// Experience on the resume that would have strengthened an answer. Each fact is
// copied word for word from the resume (checked by the server).
function ResumeLinks({ links }) {
  return (
    <section className={PANEL} aria-labelledby="sera-resume-links">
      <p className={SECTION_LABEL}>From your resume</p>
      <h2 id="sera-resume-links" className={`${SECTION_TITLE} mt-1`}>Worth bringing up next time</h2>
      <p className="mt-2 text-sm text-fg/60">
        Your resume shows this experience, but it didn't come up where it would have helped. It is not part of your score.
      </p>
      <ul className="mt-5 flex flex-col gap-4">
        {links.map((link) => (
          <li key={link.fact} className="rounded-2xl border border-fg/10 bg-fg/[0.03] p-4">
            <p className="text-sm font-semibold text-fg">“{link.fact}”</p>
            <p className="mt-1.5 text-sm text-fg/75 leading-relaxed">{link.tip}</p>
          </li>
        ))}
      </ul>
    </section>
  )
}

export default ResumeLinks
