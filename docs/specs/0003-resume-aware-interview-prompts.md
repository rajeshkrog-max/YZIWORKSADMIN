# 0003 Résumé-aware interviewers (Vapi prompt changes)

Status: applied 29 Oct 2026 after the owner's OK. Live in Vapi; conditions are written as `{% if resume_brief and resume_brief != "" %}` so a missing variable also reads as before.

## Why

Admins reviewed the 27 Oct Product Support Specialist report: the candidate had real Zendesk experience, but the interview and the report treated them like a fresher. Today Sera knows one sentence of the résumé (`{{resume_highlight}}`), and Vinit and Sonia know nothing about it, so they cannot ask about the candidate's real work.

## What the code already sends (shipped with the report changes)

Two new call variables, filled from the résumé check at upload (`netlify/lib/seraResume/profile.js`). Empty for sessions read before 29 Oct.

| Variable | Example |
|---|---|
| `{{experience_level}}` | `Experienced (3+ years of work), about 6 years` |
| `{{resume_brief}}` | `Product support specialist at a SaaS company for 3 years. Managed Zendesk queues, escalations to engineering...` (2–3 factual sentences, no contact details) |

Vapi ignores variables a prompt does not use, so these are harmless until the prompts below change.

## Prompt changes

Each block is wrapped in `{% if %}` so an old session with empty variables reads exactly as today.

### Sera (Screening)

Replace in the first paragraph:

> You've read their résumé; the one detail you know from it is: {{resume_highlight}}. You know nothing else about their résumé, so never claim otherwise.

with:

> You've read their résumé; the one detail you know from it is: {{resume_highlight}}.{% if resume_brief != "" %} You also know this about their background: {{resume_brief}} ({{experience_level}}).{% endif %} You know nothing else about their résumé, so never claim otherwise.

Add to "Keeping the flow":

> - {% if experience_level != "" %}Pitch your questions at their level ({{experience_level}}). If they have years of work, ask about real situations from that work (a customer they handled, a decision they made, a tool they use every day), not about college.{% else %}Pitch your questions at the level their answers show.{% endif %}

### Vinit (HR)

Add after the first paragraph:

> {% if resume_brief != "" %}From their résumé ({{experience_level}}): {{resume_brief}} Use it only to ask better questions. Never read it back to them and never claim more than it says.{% endif %}

Add to "What you must assess", item 2 (Requirements):

> Where their résumé shows they have used a requirement, ask about that real experience first.

### Sonia (Final)

Add after the first paragraph:

> {% if resume_brief != "" %}From their résumé ({{experience_level}}): {{resume_brief}} Use it only to ask sharper questions; never read it back and never claim more than it says.{% endif %}

Add to "What you must assess", item 3 (Problem-solving):

> If they have work experience, set the situation in the kind of work their résumé shows, at their level.

## Not changing

Round times, question counts, tone, closing and time-management rules, the tools, the voices.

## Rollout

1. Backup of all three assistants before the change: `/home/yzi/backups/vapi-assistants-before-0003-20261029.json` on YZIVPS (outside git).
2. Apply the three edits through the Vapi API (`PATCH /assistant/{id}`, `model.messages` only).
3. One full test interview with an experienced résumé and one with a fresher résumé (still to do).
4. Rollback: PATCH the backed-up `model` back.
