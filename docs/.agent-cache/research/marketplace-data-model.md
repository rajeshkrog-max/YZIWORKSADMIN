# Marketplace data model research (2026-11-29)

Read-only web research. Budget used: 2 searches of 5 (1 of them returned PIB results only), 8 fetches of 8.

## Findings

1. https://schema.org/JobPosting — fetched: yes. Confirms all 12 properties (employmentType, baseSalary, jobLocationType, validThrough, totalJobOpenings, jobStartDate, workHours, experienceRequirements, educationRequirements, skills, responsibilities, hiringOrganization) plus jobLocation, title, datePosted, etc. No discrepancy.

2. https://developers.google.com/search/docs/appearance/structured-data/job-posting — fetched: yes. Required: datePosted, description, hiringOrganization, jobLocation (not required for fully remote if applicantLocationRequirements is set), title. Recommended: applicantLocationRequirements, baseSalary, directApply, employmentType, identifier, jobLocationType, validThrough. employmentType values (case-sensitive, multiple allowed): FULL_TIME, PART_TIME, CONTRACTOR, TEMPORARY, INTERN, VOLUNTEER, PER_DIEM, OTHER. Matches your list. No discrepancy.

3. DPDP Act 2023 section 9 — official copy NOT verified. https://www.meity.gov.in/static/uploads/2024/06/2bf1f0e9f04e6fb4f8fef35e82c42aa5.pdf returned HTTP 403; https://www.indiacode.nic.in/handle/123456789/22037 returned HTTP 403; https://www.meity.gov.in/digital-personal-data-protection-act-2023 was not fetched (fetch budget exhausted). Not confirmed from an official copy. Your statement (section 9, verifiable parental consent under 18) is the commonly cited content but is unverified here.

4. DPDP Rules 2025 — Rule numbers NOT confirmed. Search (not fetch) results: PIB release https://www.pib.gov.in/PressReleasePage.aspx?PRID=2190014 and PDF https://static.pib.gov.in/WriteReadData/specificdocs/documents/2025/nov/doc20251117695301.pdf say verifiable consent is required before processing children's data (parent or lawful guardian), with exemptions (healthcare, education, safety), and that access/correction/erasure requests get a 90-day maximum. These are press-level, not rule text. Rule 10 and Rule 8 numbers were not confirmed. Discrepancy: notification date differs by source: PIB says 14 Nov 2025; India Code listing says 13 Nov 2025 (corrigendum 11 Dec 2025). Retention wording was only found in a MeitY draft-feedback PDF (https://www.meity.gov.in/static/uploads/2026/01/a49c50414777afc2af0b8d59dafacd60.pdf, draft, not notified text) and must not be treated as final. Check the gazette text before relying on rule numbers.

5. https://www.postgresql.org/docs/18/sql-altertype.html — fetched: yes. Notes: if ALTER TYPE ... ADD VALUE is run inside a transaction block, the new value cannot be used until the transaction commits. The page describes this case, which implies it is allowed in a transaction block, but does not state "allowed" outright. Not verified from the page: the PG 12+ note in my first draft was from memory, so treat it as unconfirmed. Practical point from the page: the restriction is on using the new value, not on running the statement.

6. https://www.prisma.io/docs/orm/prisma-client/queries/transactions?view=full — fetched: yes (the non-query URL returned a page without the OCC section; the ?view=full URL has it). Section "Optimistic concurrency control" says to add a version field as a concurrency token. Example: updateMany with where { id, version: <read value> } and data that increments version; the code checks seats.count === 0 to detect a conflict. The prose does not explicitly say to check the count; the code does. Discrepancy: the section lives under the full view, not the default URL you gave.

## Blocked or unverified
- MeitY and India Code DPDP pages: HTTP 403 to automated fetch.
- egazette not tried (no budget left).
