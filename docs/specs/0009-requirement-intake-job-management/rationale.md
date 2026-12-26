# 0009. Requirement intake and job management: decision record

## Context

The 23 Nov plan's Phase 1 items 5 and 6 ask for employer requirement intake (a JD turned into a structured opportunity, saved as a draft linked to its employer and file) and admin opportunity management (create, edit, status, applications, stepping in when stuck). Spec 0007 already gave HR create, edit, switches and CSV import; spec 0006 has the status machine, `draft`, `jd_file_id`, employer contact fields and the activity log.

Clients send JDs in every format: PDFs, Word files, spreadsheets, slide decks, and photos forwarded on WhatsApp. HR has little time, and the owner wants AI to do the first pass on all of them (30 Nov and 3 Dec answers). OpenAI's Responses API now reads PDF, Word, RTF, text, spreadsheets and slides directly as file inputs (text only for non PDF documents, under 50 MB per request), and images as image inputs (checked 3 Dec on the OpenAI file inputs guide).

Forces: the JD is untrusted text going into a model; nothing half finished may reach candidates; the team is small, so nothing new to run; every status change must be traceable.

## Options considered

### Option 1: Manual intake, JD stored only

HR uploads the JD for reference and types every field.

**Pros**: no AI cost, no prompt injection surface.
**Cons**: slow; the owner asked for AI on every format.

### Option 2: AI drafts from the original file, HR reviews (chosen)

Send the stored file to the model in its own format; fill the form; HR checks and saves a draft; publish through the status machine.

**Pros**: one code path for every format; HR stays in control; reuses the OpenAI client, R2 and `changeStatus`.
**Cons**: a model call per draft; JD content goes to OpenAI.

### Option 3: Convert every file to text on our server, then ask the model

Extract text locally (pdfjs, a Word library, a spreadsheet parser, OCR for images) and send plain text.

**Pros**: smaller requests; full control of extraction.
**Cons**: several new libraries and OCR to run and maintain; worse on scans and photos than the model reading the file.

## Rationale

The owner wants every format handled with AI, and the API now accepts those formats directly, so Option 2 does it with no conversion code (Option 3's main cost). Keeping AI output as a review draft, never saved or published on its own, contains the prompt injection risk and the risk of misreads. Saving as `draft` uses a status the data model already has, so drafts are kept out of every public path by the existing view without new rules. Counting HR as admin for job status moves follows spec 0007, where HR already edits and switches jobs; without it HR could not pause or close the jobs it manages. History and Needs attention are reads over the activity log and existing columns, so they add no storage.
