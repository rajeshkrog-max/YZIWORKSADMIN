# 0004. BigRock migration verification: decision record

Build spec: [index.md](index.md).

## Context

> ⚠️ Premise note: the migration itself is probably fine. The 22 Nov session already compared files and tables against the old server and found only WordPress transients different. The real gaps are that this proof lives only in a chat log, the repo docs describe a server that no longer runs production, and recovery depends on one person at one computer. So this feature is mostly about producing a durable, repeatable record and closing what the checks turn up, not about finding a broken migration.

Production moved from the Bluehost VPS (YZIVPS, `129.121.169.26`) to the BigRock NVMe VPS (YZINEW, `64.247.186.129`) on 2026-11-22: the Sera backend, the tenant app, WordPress, MariaDB, Dovecot and Postfix. The 23 Nov plan asks for evidence that the move is complete across seven bullets ("domain availability alone is not proof"), plus a second authorised technical owner, and Vaibhav owns the technical sign off. Launch is 1 Dec.

What the checks on 27 Nov found:
- **Cloudflare:** the proxy is on for all web names, with Full (strict) and real IP restore, set deliberately on 22 Nov. `AGENTS.md` and `docs/dns/*.zone` still say "DNS only" and still list the old IP.
- **Services:** two services exist that the docs do not mention: `yzi-portal-api` (:4000) and an internal PHP login API (:8088).
- **Login secret:** `JWT_SECRET` is unset, so the tenant app signs logins with a fallback secret that ships in its source code.
- **Reverse DNS:** reverse DNS for the new IP says `yziworks.com`, not `mail.youngzoneindia.com`.
- **Old server:** YZIVPS is still running eight days after its planned deletion. It holds candidate data and old secrets, and it is the only remaining "before" copy.
- **Sera data access:** Sera sessions are read by an unguessable random id, with no per user token.
- **Razorpay webhook:** the webhook that `docs/BACKEND_HANDOFF.md` documents (`/api/sera/payment/webhook`) was never built. The live server answers `Endpoint not found`, and the logs show no Razorpay calls in 7 days. Payments count only through the browser's `/verify` call or the server's later reconcile with Razorpay.
- **Vapi on BigRock:** no accepted Vapi webhook call has reached BigRock since 22 Nov. The only calls were five refused probes during the move, so no real interview has run on the new host yet.

A read only cross check by a second model (27 Nov) found 12 gaps in the first draft. All were applied:
- the data rule needs a cutover time and a frozen result;
- redaction needs typed slots, not a regex;
- the drill needs a terminal, a second guard check, a console test and a snapshot;
- `JWT_SECRET` readers must be found before the change;
- the real visitor IP check cannot use `cdn-cgi/trace` as the marker;
- the log search had no log lines to find.

One suggestion was rejected: opening port 25, which is not needed because mail for the domain goes to Microsoft 365.

Constraints: candidate data must stay out of git and chat; the deadline leaves about three days for this plus the marketplace; the team is one engineer.

## Options considered

### Option 1: Manual checklist
Run each check by hand and paste results into a markdown file.
**Pros**: fastest to start; no code to review.
**Cons**: nothing repeatable for the next host change; easy to paste personal data or a session id by accident; no unit tests for the GA tier.

### Option 2: Read only Node script plus a manual block (chosen)
A script on this computer runs public checks and read only ssh commands on both hosts, writes the evidence, and keeps a preserved block for checks only a human can do; mutations sit behind `--drill`.
**Pros**: repeatable; redaction and pass/fail rules are unit tested; same Node style as `smoke-live.mjs`; installs nothing on the servers.
**Cons**: about a day of build; needs root ssh on both hosts; the hostname and service lists need upkeep.

### Option 3: Extend `npm run smoke`
Add the checks to `scripts/smoke-live.mjs`.
**Pros**: one existing tool.
**Cons**: smoke is an outside view that the deploy runs on every release; mixing in ssh, data comparison and a reboot drill would make every deploy slow and riskier.

### Option 4: Script installed on the server
Run the checks on BigRock, possibly inside `yzi-health`.
**Pros**: could run on a schedule.
**Cons**: cannot see DNS, Cloudflare or certificates from outside; cannot compare against YZIVPS without server to server keys.

## Rationale

The plan's definition of done rejects "a one time success on a developer machine", and the same verification will be needed again (BigRock has been the third host in two months). A script with a manual block is the smallest thing that is both repeatable and honest about the checks a machine cannot do. Keeping it read only by default and running it from this computer avoids adding anything to a production box days before launch.

Comparing against YZIVPS in place, with hashes and counts only, keeps candidate data on the servers and keeps session ids (which grant access to reports) out of the repo. Deleting YZIVPS afterwards removes a second copy of that data and of every old secret.

Keeping the Cloudflare proxy follows what was set up on purpose and already works; switching it off three days before launch would be change for the sake of matching docs. Setting `JWT_SECRET` is in scope, unlike rotation, because a public fallback secret is an authentication hole rather than hygiene, and the plan names "authentication permissions" directly. Secret rotation and the second named owner are recorded as open by the owner's decision, so the evidence shows them instead of hiding them, as the plan's scope rule asks.

On the Razorpay webhook, the recommendation was to record its absence and leave the build to feature 8 (payment safety), keeping this feature to verification only. The owner chose to build it here, so the plan's "callbacks and webhooks" item can be closed with proof before 1 Dec. That works, but it means new payment code ships inside a verification feature three days before launch. The child spec limits the risk: the webhook can only move an order forward to `verified`, it never touches sessions, and `/verify` is unchanged. The cost is one real ₹249 payment, a failed attempt and a refund.

The drill keeps the owner's "any time with the guard" choice. The guard only sees Sera interviews, so the console test and a snapshot are hard preconditions before the reboot. A box that does not come back four days before launch would cost far more than the drill proves.
