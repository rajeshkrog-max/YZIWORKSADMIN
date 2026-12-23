# Scope: YZI Works

YZI Works is the live Young Zone India platform: the marketing site and application forms, Meet Ai Sera (a paid AI voice interview), and from the 23 Nov 2026 plan a work marketplace where guests browse real opportunities, candidates build profiles and apply, businesses submit requirements, and the YZI team matches and tracks engagements. Everything is built in this repo (Vite site in `src/`, Node backend in `server/`), self hosted on the BigRock VPS.

**Build approach:** Tracer Bullet (prove the whole pipe works end to end before thickening any part of it). In the marketplace the first slice is one real thread: admin posts, guest browses, candidate applies, admin reviews. (basis: tracer bullets prove the layers connect early)
**Workflow:** GA (after develop: `/check verify`, `/test`, a fresh model `/check review`, then `/document`). Confirmed again on 27 Nov for the marketplace, because it holds personal data, roles and payment status, and the plan's definition of done asks for tests and owner sign off. `/architect` is the recommended first stop for a feature with a real decision, but skippable when you already know the build. Any feature can carry its own tag (e.g. `· Beta`) to do more or less.

_These are recommendations to keep your build orderly, not requirements. Skip anything that does not fit: if you already know how to build a feature, use `/develop` and skip `/architect`. You decide when a feature is `done`._

**Deadline check.** The plan wants Phase 1 and Phase 2 by 30 Nov 2026 (operations from 1 Dec). On 27 Nov that is 26 marketplace features plus 4 launch checks (5, 7, 8, 12) at GA rigor in about three days. The order below puts launch blockers first, so whatever is finished on 30 Nov is the most useful part. The plan asks you to raise a deadline risk with a recommendation rather than drop items quietly: a sensible line to propose to Anurag and Shivam is features 12 to 27 (plus 5, 7, 8) for 1 Dec, the rest in the following week.

## Epics

- [Hardening](hardening.md): make what is already built work every time. 9 enrolled, 1 done, 12 planned or in progress (adds 12, BigRock migration verification, and 41, field validation on every form).
- [Work marketplace](marketplace.md): the 23 Nov Phase 1 and Phase 2 plan plus Jira epic YW-4. 13 planned, 15 in progress (13, data store, spec 0005; 14, data model, spec 0006; 39, Jira YW-4, spec 0007, which also covers 15, 17 and 19; 16, 18 and 21 to 24, candidate side, spec 0008; 25 and 26, intake and job management, spec 0009; 40, locations by PIN code and HR lists, spec 0011).

**Jira first (owner, 29 Nov).** Cards on the YW Jira board go before the scope order below, and where a card and the scope disagree, the card wins.

## At a glance

Rows are in recommended build order: launch readiness and marketplace first, the remaining hardening after.

| # | Feature | Epic · Phase | Status |
|---|---------|-------|--------|
| A | Marketing site | Hardening · Existing | existing |
| B | Application and contact forms | Hardening · Existing | in-progress |
| C | Meet Sera login and student codes | Hardening · Existing | in-progress |
| D | Meet Sera résumé check and offers | Hardening · Existing | existing |
| E | Meet Sera payment | Hardening · Existing | in-progress |
| F | Meet Sera live interview (Vapi squad) | Hardening · Existing | in-progress |
| G | Meet Sera report and PDF | Hardening · Existing | in-progress |
| H | Backend service (now on BigRock) | Hardening · Existing | in-progress |
| I | Deploy and sync checks | Hardening · Existing | in-progress |
| 1 | Reliable backend runtime | Hardening · Foundation | done |
| 12 | BigRock migration verification | Hardening · Launch readiness | in-progress |
| 41 | Field validation on every form | Hardening · Data quality | in-progress |
| 13 | Marketplace data store | Marketplace · Foundation | in-progress |
| 5 | Backups of server data | Hardening · Foundation | planned |
| 14 | Marketplace data model | Marketplace · Foundation | in-progress |
| 39 | Jira YW-4: HR jobs, bulk import, visibility and gated apply | Marketplace · Jira first | in-progress |
| 15 | Accounts and roles | Marketplace · Foundation | in-progress |
| 16 | Navigation and page shells | Marketplace · Foundation | in-progress |
| 17 | Core loop: post, browse, apply, review | Marketplace · Slice 1 | in-progress |
| 18 | Search and filters | Marketplace · Slice 2 | in-progress |
| 19 | Employer name masking | Marketplace · Slice 2 | in-progress |
| 21 | Privacy and consent update | Marketplace · Slice 3 | in-progress |
| 22 | Candidate profile and work preferences | Marketplace · Slice 3 | in-progress |
| 23 | Relevant opportunities | Marketplace · Slice 3 | in-progress |
| 24 | Candidate dashboard (My Work) | Marketplace · Slice 3 | in-progress |
| 25 | Requirement intake with JD upload | Marketplace · Slice 4 | in-progress |
| 26 | Admin opportunity management | Marketplace · Slice 4 | in-progress |
| 40 | Locations by PIN code and HR lists | Marketplace · Slice 4 | in-progress |
| 8 | Payment safety | Hardening · Slice 2 | planned |
| 27 | Payment records in admin | Marketplace · Slice 4 | planned |
| 7 | Real call end to end test | Hardening · Slice 1 | planned |
| 28 | Candidate quick assessment | Marketplace · Slice 5 | planned |
| 29 | Assessment review and history | Marketplace · Slice 5 | planned |
| 30 | Employer sign up and approval | Marketplace · Slice 6 | planned |
| 31 | Employer dashboard | Marketplace · Slice 6 | planned |
| 32 | Employer quick assessment | Marketplace · Slice 6 | planned |
| 33 | Talent browsing for employers | Marketplace · Slice 6 | planned |
| 34 | Candidate availability upkeep | Marketplace · Slice 7 | planned |
| 35 | Matching and shortlisting | Marketplace · Slice 7 | planned |
| 36 | Engagement status tracking | Marketplace · Slice 7 | planned |
| 37 | Admin coordination tools | Marketplace · Slice 7 | planned |
| 20 | SEO for opportunity pages | Marketplace · Slice 2 | planned |
| 38 | Usage tracking | Marketplace · Slice 8 | planned |
| 2 | Source control and push time checks | Hardening · Foundation | planned |
| 3 | Uptime monitor and alert | Hardening · Foundation | planned |
| 4 | Error log and failure alerts | Hardening · Foundation | planned |
| 6 | Real browser check of the application forms | Hardening · Slice 1 | planned |
| 9 | WhatsApp login verification | Hardening · Slice 2 | planned |
| 10 | Retire legacy code and rotate secrets | Hardening · Slice 3 | planned |
| 11 | New favicon and app icons | Hardening · Slice 3 | in-progress |

Why this order: launch evidence (12) is cheap and the plan needs it before 1 Dec; the data store, backups, model, roles and shell are the ground every marketplace page stands on; the core loop proves every layer connects; then each slice thickens one strand, Phase 1 before Phase 2. Payment safety (8) comes right before its admin view (27), and the real Sera call test (7) before the new assessment, so both plan verification items land in the Phase 1 window. SEO (20) and usage tracking (38) wait until there are real opportunities and visitors to measure. (basis: foundations before features; tracer bullets)

## Legend

**The decision box.** Every feature carries exactly one, the sub-task whose label ends with `(spec)`. Its wording varies (`Design it (spec)` normally, `Decide the stack (spec)` on Stack & architecture), so skills locate it by that `(spec)` suffix, never by an exact label. Every other box is an execution box and `/architect` never ticks one.

**Feature lifecycle**: the scope updates as a feature moves; each row is what it shows and who sets it:

| State | Set by | The feature shows |
|---|---|---|
| `planned` · needs a decision | `/scope` | one box: `Design it (spec): /architect <feature>` |
| `in-progress` (designed) | **`/architect` at spec capture** | `Design it` ticked; spec linked; `Build it: /develop <feature>` + **2 to 5 milestones**; the tier's closing boxes (`Verify it` Alpha+, `Test it` Beta+, `Review it` + `Document it` GA); any surfaced follow-up enrolled |
| `in-progress` (building) | `/develop` | milestone sub-boxes tick one by one; code pointer filled |
| `in-progress` (verified) | `/check verify` | `Build it` + milestones ticked; `Verify it` ticked |
| `done` | **you, when you decide it is** (any skill sets it when you say so); `/sync` reconciles | boxes you ran ticked, skipped ones marked skipped; the tier's last stage (`Prototype` → after `/develop`; `Alpha` → after `/check verify`; `Beta`/`GA` → after `/test`) is the suggested point to call it done; `/sync` captures conventions |

- **Next step** = the first unticked box (always a command or a tracked milestone).
- **needs a decision** = run `/architect` first; otherwise straight to `/develop` (or `/audit` for standards & tooling). The tag drops once the spec is captured.
- **Atomic build tasks live in the spec's `## Build plan`, not here**: the scope carries only the milestone rollup.
- **Status** `planned` → `in-progress` → `done`, plus `existing` (pre-workflow) and `dropped` (de-scoped, kept for history).
- **Approach tag** beside a heading (e.g. `· Facade`) overrides the project default for that feature; no tag = inherits it.
- **Workflow tier tag** beside a heading (e.g. `· GA`, `· Beta`) sets that one feature's rigor above or below the project default; no tag inherits the default.
- **Workflow** (header line) is the project default, what runs after `/develop`: **Prototype** = nothing; **Alpha** = `/check verify`; **Beta** = `/check verify` then `/test`; **GA** = adds a fresh model `/check review` then `/document`. A feature built on an unratified decision (an `Assumed` spec) stays flagged, but that never blocks `done`.
- **Pointer line** (`spec <n> · code in <path>`): the spec link added by `/architect`, the code path by `/develop`.
- **Epics**: each feature's section lives in its epic file ([hardening.md](hardening.md), [marketplace.md](marketplace.md)); this table is the index across both. Specs 0001 and 0002 still mention `docs/scope/scope.md`, which is now `hardening.md`.
