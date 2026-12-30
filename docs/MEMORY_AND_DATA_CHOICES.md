# Memory and data choices: a user-controlled memory feature

**Status: SPEC plus a verified data-flow inventory. No code. Nothing here is published copy.**
Written 2026-12-20 from `origin/main` at `b002da4a`. Governing rules: CLAUDE_RULES r23 (a new mechanism lands
default-OFF and shadow-only until Sean ratifies), r31 (a NEW public claim is MAJOR: Sean only), D-218 (no
credential is opened, printed or sent).

Tags used below: **[verified: file:line]** = read in this checkout. **[reported: where]** = a document or a person
said it, I did not confirm it in code. **[NOT CHECKED: why]** = I could not check it from here.

---

## Part 1. Data-flow inventory

The question: everywhere TrustShell stores, logs or forwards what a person types or gets back. Grouped by who
holds it. "Delete?" means: can the person remove it without asking us.

### A. Held only in the person's browser (TrustShell servers never get it)

| # | What | Where | How long | Delete? | Evidence |
|---|---|---|---|---|---|
| A1 | PAI profile, interview answers, receipts (`trustshell.pai-receipts.v1`), check-ins | `localStorage`, `/my-pai` | until the person clears it | yes: "Forget" per field, "Delete everything" | [verified: app/my-pai/page.tsx:27,43,114,221,466] |
| A2 | Run history ("Decision history"): every prompt run, model, verdict | IndexedDB, unencrypted | until site data is cleared | yes: clear site data; export to JSON | [verified: components/privacy-posture.tsx:12; app/history/page.tsx:34-42] |
| A3 | Provider-key vault | IndexedDB, AES-GCM, passphrase never leaves the device | until wiped | yes | [verified: components/privacy-posture.tsx:7; docs/KNOWN-LIMITS.md:170-185] |
| A4 | Agents list, founder notes, skill links | IndexedDB (idb-keyval's one store) | until wiped | yes: `wipeBrowser` | [verified: lib/wipe-browser.ts:122-139] |
| A5 | Interview answers on the front page | session memory only, until the person presses "Keep this on this device" (then one `localStorage` key, with an expiry) | tab lifetime, or the expiry | yes: Delete button, Download is a file the person asks for | [verified: components/onboarding-talk.tsx:10-50] |
| A6 | Gate token, verified email, login token, account | `localStorage` | until sign-out or wipe | yes | [verified: lib/agent-gate.ts:25-36,96-97; lib/account.ts:63-70] |
| A7 | Shared-link tag, "already sent" marks, step counts | `localStorage` | until wipe | yes | [verified: lib/onboarding.ts:255-310] |
| A8 | Chrome extension: settings and the last 20 stamps (stamp, site, time, who decided; "never the text") | `chrome.storage.local` | until Clear | yes | [reported: public/privacy.html; extension/options.js:6 says "none ever sent"] |

### B. Held in files on the person's own computer (CLI and MCP server)

| # | What | Where | How long | Delete? | Evidence |
|---|---|---|---|---|---|
| B1 | Local memory notes, preferences, "do not send" items, learning-loop lessons | `~/.trustshell/memory.sqlite`; optional AES-256-GCM sealing with `TRUSTSHELL_MEMORY_ENCRYPT=on` plus a key | until deleted | yes: it is their file | [verified: src/memory/local-store.ts:1-60; src/memory/encrypt.ts:1-40] |
| B2 | Notes an agent writes over MCP | same file, stored UNTRUSTED and QUARANTINED, left out of `recall` until the operator releases them | same | yes | [verified: src/mcp/memory.ts:1-12; src/memory/quarantine.ts:1-20] |
| B3 | Spend audit rows (intent, amount, cap, agent id; not prompts) | `~/.trustshell` append-only file | forever | yes: it is their file | [verified: src/lib/audit.ts:1,33,57] |
| B4 | Install signing key | `~/.trustshell/bundle-signing-key.pem`, mode 0600 | forever | yes | [verified: src/lib/install-key.ts:2,50] |
| B5 | Inspect records and "autonomy history" | I found no storage call in `src/lib/inspect.ts` or `src/lib/autonomy.ts` (searched for writeFile, appendFile, sqlite, homedir). The nearest thing is B3. | n/a | n/a | [verified by search only, files not read end to end] |

There is also a "local-only" switch (`TRUSTSHELL_LOCAL_ONLY=1`) that makes text-sending paths answer NOT_CHECKED
before any fetch, and a `seenBy` field naming the providers that received a HAL-checked text. It covers HAL,
classify and the verify lane, not reads. [verified: src/lib/local-only.ts:1-30]

### C. Sent to TrustShell's engine (repid-engine) and onward to a provider

Every hosted path below posts to the engine; the engine then calls an outside model company. The site never calls
a model company directly. [verified for the site side, listed per row]

| # | What is sent | From | Goes to | Held by | How long | Delete? |
|---|---|---|---|---|---|---|
| C1 | The job text, progress, approved lessons, ticked AI tools and limits, any correction, and the saved name, composed into one prompt | `/my-pai` "Show my next step" | `POST /api/v1/llm/complete`, then one provider: Groq or Cerebras first; else Z.AI, SambaNova, NVIDIA, Google Gemini, Cohere, DeepSeek or OpenRouter | engine routing log (first characters, see Part 1 notes); the provider under its own terms | log: no deletion schedule yet; provider: its terms | no |
| C2 | Chat message plus bounded earlier turns plus the owner's rules | `/pai` | same | same | same | no |
| C3 | Prompt plus the owner's rules plus optional job text; with `user_paid_keys` (the OpenAI and Anthropic keys, if saved) on Auto or Paid only | `/run/[agentId]` | same, using the person's own paid key | same | same | no |
| C4 | Typed answers and the "stuck" box | `/ikigai` "Ask an AI for ideas" (only after the button) | same | engine keeps "first 500 characters" per the published policy | no schedule | no |
| C5 | The earning question and first box | `/about-me` "Send my answers" | same | same | same | no |
| C6 | Test key | `/connect` "Test" sends one key and the word "Hi" | same | in memory; "never stored, redacted from logs" | n/a | n/a |
| C7 | The decision text and the prompt, as a score event | `/run` after an answer; `/pai` after an answer | `POST /api/v1/agents/{id}/score-event` with `decision_text: data.answer` and `prompt` | what the engine does with these two fields | **[NOT CHECKED: engine code and database are not in this repo]** | no |
| C8 | Text to be fact-checked (HAL) | `/create` | `POST /api/v1/hal/evaluate` | engine and its checkers | **[NOT CHECKED]** | no |
| C9 | Original draft, revised draft, context | `/my-pai` correction check, only when `VERIFIER_ON` | `POST` corrections path, signed with the PAI's key | engine | **[NOT CHECKED]**; flag state not confirmed | no |
| C10 | A reply or a selected sentence, after the person switches a chat site on or clicks | Chrome extension and `/check` | `POST /api/v1/classify`: arithmetic, else two checkers (Groq, Cerebras; backups Cloudflare Workers AI, OpenRouter, and Mistral, Together, Fireworks only when paid checkers are on). Known secret and personal-data shapes are removed first | published as "not stored" | n/a | n/a |
| C11 | A GitHub run URL and a claim | `/lab` try-door | this site's `POST /api/lab/try`, which reads `api.github.com` only; 64 KB cap; `no-store` | the route's own comment says nothing is cached; request logging by the host is **[NOT CHECKED]** | n/a | n/a |

[verified: app/my-pai/page.tsx:142-146; app/pai/page.tsx:259-275,297; app/run/[agentId]/page.tsx:119-132,186-200;
components/ikigai/ask-ai.tsx:26-31; app/about-me/EarnIdeas.tsx:27-32; app/connect/page.tsx:56-65;
app/create/page.tsx:44-50; lib/pai-receipt.ts:206-220; app/api/lab/try/route.ts:1-26; public/privacy.html]

**Settled 2026-12-28 (F3, F4).** Both numbers were real: 200 characters in `prompt_preview`, 500 in `request_text`. The scoring step (C7) also kept the full answer. The engine change that goes with this edit stops all of it for C1 to C5 and C7; older rows remain. The table and notes below describe the state before it.

**Notes on C.**

1. **Provider list and terms.** The list in C1 is the published policy's list [reported: public/privacy.html]. The
   engine's real routing order and current provider set live in repid-engine and I did not check production.
   [NOT CHECKED: production engine configuration]
2. **The engine keeps a prompt preview, and the repo disagrees with itself about its length.** KNOWN-LIMITS says
   the first **200** characters (`anfis_routing_logs.prompt_preview`) [verified: docs/KNOWN-LIMITS.md:98], and
   `components/privacy-posture.tsx:39` and `app/history/page.tsx:42` say 200. The published policy says the first
   **500** characters for `/my-pai`, `/ikigai` and `/about-me` [verified: public/privacy.html]. A local checkout of
   repid-engine (branch `XC3/t12-one-task`, last commit 2026-10-02, NOT production) has `prompt.substring(0, 200)`
   for the preview and `request_text: prompt.substring(0, 500)` in a shadow log
   [verified: repid-engine src/routes/route.ts:398,414; read-only, stale branch]. So both numbers may be true of
   two different tables. Which is live and whether a deletion job exists **[NOT CHECKED: production database;
   not touched on purpose]**.
3. **"Does not keep the answer" may be too strong.** The same stale engine checkout stores 500-character previews
   of provider *answers* in the HAL cross-LLM path (`answer_preview`)
   [verified: repid-engine src/hal/cross-llm-client.ts:654-664; stale branch]. Whether the live routes for C1-C5 do
   that is **[NOT CHECKED]**. Until someone checks, do not publish "we never keep answers".
4. **The published privacy policy says it does not yet cover `/run`, the vault, agent registration or wallets**
   [verified: public/privacy.html, first paragraph]. C3, C6, C7 are therefore in no published policy today.
5. **Free tiers and training.** The team's own notes say "The Gemini free tier trains on input: never customer
   text" [verified: docs/living/BUS.md:131]. Gemini is on the published fallback list for C1, C5, so customer text
   can reach it. A Chat/Codex report says the NVIDIA free-trial route records inputs and outputs for product
   improvement and is for synthetic testing only [reported: Chat/Codex via the session that started this one; not
   confirmed against NVIDIA's terms]; BUS.md:129-130 says NVIDIA NIM is "trial / evaluation only" and not for the
   public route unless Sean sets it, yet the published policy lists NVIDIA as a possible fallback. That is a
   conflict between two team documents, to be settled by whoever owns the engine's provider list.
6. **Each answer names the provider that gave it** on `/my-pai` and the idea pages
   [verified: app/my-pai/page.tsx:158; components/ikigai/ask-ai.tsx:31; app/about-me/EarnIdeas.tsx:43]. That is
   the basis for the `provider` field in the spec below.

### D. Held by TrustShell or its processors, by choice of the person

| # | What | Where | Holder | How long | Delete? | Evidence |
|---|---|---|---|---|---|---|
| D1 | Email and the name of the page it came from | Supabase table `trustshell_v15_waitlist`, inserted from the browser with the publishable key | TrustShell Supabase project; engine `subscribe` then adds it to the mailing list, sent via Resend | indefinite; no deletion path found | no, ask us | [verified: lib/signup.ts:12-17; components/roadmap-v15.tsx:39; public/privacy.html] |
| D2 | Email (older form) | Supabase table `waitlist` | same | indefinite | no | [verified: components/builder-waitlist.tsx:20]. Per Sean's own notes, a trigger on this table mails a TrustTrader promotion [reported: team memory, not verified in the database] |
| D3 | Name, work email, note, referral tag | Supabase (table name in a constant, not opened) | TrustShell; also posted to the engine, which can email a confirmation (switched off for now) | indefinite | no | [verified: app/professional/page.tsx:36-52; public/privacy.html] |
| D4 | Email, GitHub name, suggestion | Supabase `repid_governance_suggestions`, written server-side with the service key; the page also reads it back | TrustShell | indefinite | no | [verified: app/repid/actions.ts:36-43; lib/supabase.ts:57-71; app/repid/page.tsx:21] |
| D5 | Email for a one-time code | engine `agent-gate/request-otp`, code sent through Resend | engine | **[NOT CHECKED]** | no | [verified: lib/agent-gate.ts:70-76; public/privacy.html] |
| D6 | Public agent ID, score, score dates | engine | TrustShell; anyone with the ID can read it | indefinite; "cannot remove the ID from the engine yet" | no | [verified: public/privacy.html] |
| D7 | Shared-link step counts (tag, step, time; a random session id for a saved PAI) | engine `REF_TRACK_PATH` | engine | no schedule stated | no | [verified: lib/onboarding.ts:255-310; public/privacy.html] |
| D8 | Daily checker counts (day, checker, true/false/unsure, agreement) | engine | TrustShell | n/a | n/a | [reported: public/privacy.html] |

The TrustShell Supabase project is `lfobifwxwaaqyyaodnxd` per team notes; the browser client takes its URL and key
from `NEXT_PUBLIC_SUPABASE_*` [verified: lib/supabase.ts:24-37]. I did not open the database, list tables, or check
row-level security, on purpose.

### E. Held by hosting and infrastructure

| # | What | Holder | Evidence |
|---|---|---|---|
| E1 | Request logs with IP address | Railway (engine); the policy says "standard request logs, which can include the IP address" | [reported: public/privacy.html] |
| E2 | Request logs for this Next.js site | Vercel, platform default | **[NOT CHECKED: no dashboard access, nothing in the repo configures it]** |
| E3 | Per-IP rate-limit counters | engine memory, cleared within a day | [reported: public/privacy.html] |
| E4 | Analytics and error reporting | Vercel Web Analytics page counts, live site only, no cookies, nothing after `?` or `#` (`components/visit-count.tsx`, `public/privacy.html#visits`). No Sentry or PostHog | [verified in code, 2026-12-30]. Anything the host adds on its own is E2 |
| E5 | Other outside calls from the browser | `api.github.com` (ecosystem page), the engine, Supabase. No third-party scripts found | [verified: fetch search over app, components, lib, src, extension] |

---

## Verdict on the three candidate sentences

| Sentence | Verdict | Why, and the exact wording that is true |
|---|---|---|
| "TrustShell does not train on user data" | **TRUE only with a narrower wording** | Nothing in this repo trains or fine-tunes on user text [verified by search of this repo; the engine, T12 swarm and HAL corpora were not searched, **NOT CHECKED**]. But the outside providers a request can land on may train: the Gemini free tier does [verified: BUS.md:131], and NVIDIA's free trial reportedly records inputs [reported]. A bare "does not train" lets a reader hear "nobody trains on it", which is false. **Narrower wording:** "TrustShell does not train AI models on what you type. The outside AI company that answers a request follows its own rules, and on some free plans those companies may train on what they receive. Every answer names the company that gave it." |
| "TrustShell does not sell user data" | **TRUE only with a narrower wording** | I found no sale, no ad network, no data-broker call, and no analytics in the repo beyond anonymous page counts (E4) [verified by search]. A negative about the engine, the mailing-list vendor and business contracts cannot be proved from a code read, and it is a statement of intent only Sean can make [NOT CHECKED]. Emails do go to Supabase and Resend, and request text goes to model companies; those are sharing with processors, not sale, and the sentence should not hide them. **Narrower wording:** "We do not sell your data or use it for advertising. Your email goes to our database and our email sender. Text you send for an AI answer goes to the AI company that answers it." |
| "TrustShell does not keep user data" | **FALSE today** | Contradicted by D1-D7 (emails, names, notes, suggestions in Supabase with no deletion path; PAI public IDs and scores), by the engine routing log that keeps the first 200 or 500 characters of prompts with "no deletion schedule" (docs/KNOWN-LIMITS.md:98; public/privacy.html), by request logs with IP (E1), and by C7, where the engine receives `decision_text` and `prompt` and what it keeps is unchecked. **True sentence in its place:** "TrustShell keeps nothing you type unless you choose to save it, with these exceptions, listed on one page: your email if you give it, a short routing preview of prompts you send for an AI answer, and standard server logs." That sentence is true only after the retention number is settled (decision 2 below). |

Also found: two sentences already public that this inventory complicates. `components/privacy-posture.tsx:40` and
`app/history/page.tsx:42` say "200 characters", the policy page says 500, and "We do not store full prompts or
answers" (privacy-posture.tsx:40) is unconfirmed for answers (note 3). Not edited here; listed so Sean can decide.

---

## Part 2. Spec: user-controlled memory

### 2.1 Goal, in plain words

A person can use any AI through TrustShell and decide, every session, whether anything is saved and where. The
default is **do not save**. TrustShell does not become the place their history lives. Saved memory is theirs: a
file or folder they hold, or this browser, or nothing.

Non-goals: no server-side memory; no account needed; no automatic recall into prompts (save only in phase 1);
no promise about what outside AI companies do with text they receive (see 2.8).

### 2.2 What already exists, and gets reused instead of rebuilt

- **The keep / download / delete pattern**: `components/onboarding-talk.tsx` is session-only by default, with one
  consent button, an expiry, a download and a delete. The memory screen copies this exactly.
  [verified: components/onboarding-talk.tsx:10-50]
- **Backup file**: `lib/pai-export.ts` already exports a PAI. Memory export follows its shape and shares its
  "plain text, keep it private" warning. [verified: lib/pai-export.ts exists; app/my-pai/page.tsx:195 `export_click`]
- **Delete everything**: `wipeBrowser` clears every `trustshell*` key and the IndexedDB store; the memory keys must
  use the `trustshell` prefix so one button still means everything. [verified: lib/wipe-browser.ts:128-139]
- **Scrubber**: `src/memory/redact.ts` removes known secret and personal-data shapes and says plainly it cannot
  recognise a name, address or health detail in prose. [verified: src/memory/redact.ts:1-15]
- **Local sqlite memory** with encryption, untrusted/quarantine labels and an MCP door. The new feature is a
  second, browser-first door onto the same idea, and its export must be importable by `trustshell remember`.
  [verified: src/memory/local-store.ts; src/mcp/memory.ts]
- **Crisis pause**: `/my-pai` stops before anything is saved or sent when text looks like a crisis
  [verified: app/my-pai/page.tsx:136,329]. A paused turn is never offered for saving.
- **Local-only switch** and `seenBy`: the record's provider field reuses the same idea. [verified: src/lib/local-only.ts]

### 2.3 The choices the person sees

**At session start** (one screen, nothing sent, nothing saved until they answer):

> Where should this session be remembered?
> ( ) Nowhere (default)  ( ) This browser only  ( ) A file I download  ( ) A folder I choose  ( ) My notes app

- "A file I download": Markdown or JSON. Always available, works in every browser.
- "A folder I choose": the browser's File System Access API with a directory the person picks, for example an
  Obsidian vault folder. Chromium-based browsers only; elsewhere the choice is hidden and the download is offered.
  [NOT CHECKED: browser support matrix; re-verify at build time]
- "My notes app (Notion)": **not in phase 1.** As far as I know the Notion API cannot be called from a web page
  (no browser access), so saving there would need a relay or a token, and a relay means TrustShell would see the
  content, which breaks the point. [reported from general knowledge, NOT CHECKED against Notion's current docs]
  The honest route is the person's own tool (their Notion connector or the downloaded Markdown file).

Per-kind switches, each off by default, shown under the destination:

| Switch | Meaning |
|---|---|
| Inputs | what the person typed to an AI (job text, answers, rules sent along) |
| Queries | the question or request sentence itself, apart from supporting text |
| Answers | what the AI said |
| Outputs | what the person made from it (an edited plan, a downloaded receipt) |

"Inputs" and "Queries" are separate so a person can keep the question and drop the pasted background.

**At session end** (or when the tab is closing, or on a visible "End session" button), ask again with a preview:

> This is exactly what would be kept, and where: 4 inputs, 4 answers. [full list, scrolled]
> Items with something removed are marked. [Save] [Change where] [Don't save] [Edit first]

The preview is the same text that will be written. Nothing is written unless they press Save. Closing the tab
without pressing Save saves nothing. (A closing tab cannot reliably show a dialog; see 2.7.)

### 2.4 Record format (provider-neutral)

One JSON object per item, schema name `trustshell.memory-record/v1`. The Markdown export renders the same fields
as front matter plus a body, so an Obsidian vault can search them.

```json
{
  "schema": "trustshell.memory-record/v1",
  "id": "random uuid",
  "session_id": "random, made for this session, linked to nothing",
  "saved_at": "2026-12-20T09:00:00Z",
  "kind": "input | query | answer | output",
  "text": "after scrubbing",
  "scrub": { "ran": true, "removed": 2, "refused": false },
  "provenance": "typed-by-person | model-answer | made-by-person",
  "provider": {
    "name": "groq",
    "model": "as reported by the answer",
    "route": "trustshell-engine | direct-with-own-key | local-model | unknown",
    "policy_url": "link to that provider's data policy, from a table kept in the repo",
    "policy_checked_on": "date the link was last confirmed",
    "may_train_on_input": "yes | no | unknown"
  },
  "sink": "browser | file | folder"
}
```

Rules for the format:

- `provider` is filled from the answer's own metadata (`provider`, `model_served`) when it exists, otherwise
  `"unknown"`. It is never guessed. On `input` and `query` items it names the provider that *received* them.
- `policy_url` and `may_train_on_input` come from one table in the repo (`lib/provider-policies.ts`, phase 1),
  with a `policy_checked_on` date per row. A row older than 90 days shows as `unknown`. **I did not write the URLs
  in this spec**: each must be opened and confirmed when the table is built, not copied from memory.
- No field carries the person's name, email, IP, or the engine's agent key. `session_id` is random per session.
- `provenance` marks model answers as untrusted text, the same posture as quarantined MCP notes (B2): a saved
  answer that a later tool reads back must not be treated as an instruction.
- Works the same whichever model answered: nothing in the format names a vendor except the `provider` block.

### 2.5 Where capture happens (so "any LLM" is honest)

1. **TrustShell's own chat surfaces** (`/pai`, `/my-pai`, `/run`): capture at the code that already has the
   request and answer in hand (the `llm/complete` call sites listed in C1-C3). Phase 1-2.
2. **Chrome extension** (ChatGPT, Claude, Gemini, Grok, DeepSeek pages): today it keeps "never the text".
   Saving a reply from another company's chat is a new promise and a new permission surface. Separate flag,
   separate consent screen, later phase. [verified: public/privacy.html, extension paragraph]
3. **CLI and MCP**: export and import with the sqlite memory (B1), same record shape. Later phase.

A text typed into a chat site outside TrustShell is never captured unless the extension path above is built and
switched on by the person.

### 2.6 Multi-provider, honestly

The idea: if a person's questions go to several AI companies, no single company holds all of their history.
What that does, and does not, do:

**It does:** reduce what any one provider can assemble. Provider A never sees what only went to B. A person can
send a sensitive question only through a provider whose policy they accept, and the record shows which.

**It does not:**
- Hide anything from TrustShell's router. The engine sees every prompt in transit, and keeps a preview (C-notes 2).
- Hide anything from the person's chosen sinks. A folder or notes app holds everything saved, in one place, and if
  it syncs to a cloud drive, that drive does too.
- Stop a provider from training on what it receives: a request that lands on a free tier that trains is used
  there, wherever else the person also asks. Splitting reduces how much each one gets; it does not make any one
  copy safe.
- Guarantee one provider per prompt. The fallback chain can send the same text to several companies in turn when
  one fails [reported: public/privacy.html, "If neither answers, it can use ..."], so one prompt can reach more
  than one. The current routes do not say in advance which ones.
- Remove the need to trust the people who write the routing. Whoever controls the router controls the split.
- Delete anything at a provider. TrustShell cannot.
- Include earlier turns for free: `/pai` sends bounded earlier turns with each message
  [verified: app/pai/page.tsx:259-275], so a provider that answers turn 5 may also see turns 1-4.

So the accurate claim is "spread across providers, so no single company sees everything you ask", not "private".
Whether the engine can promise one provider per prompt, or tell the person in advance which provider will answer,
is a product decision (decision 3 below, follow-up F7).

### 2.7 Failure and threat notes

| Situation | Behaviour |
|---|---|
| **Destination unwritable** (permission revoked, folder gone, storage full, private window, API missing) | Say so on the end-of-session screen. Offer the download as the fallback. Never drop the record silently and never switch to a different destination without asking. Keep the preview on screen until the person leaves. |
| **A record contains a secret** | Run the scrubber before the preview. Known shapes are removed and the item is marked. If a PEM private key, seed phrase or live-looking API key is found, **refuse that item** (it is not offered), and say why. Over-removal is the safe direction. |
| **Personal details in prose** (names, addresses, health) | The scrubber cannot see these (redact.ts header). The preview is the control: the person reads exactly what is kept, and can edit or drop an item. The screen says it in those words. |
| **Crisis text** | A paused turn is never offered for saving. [verified: app/my-pai/page.tsx:136,329] |
| **Shared computer** | Browser and file destinations are plain text unless the person encrypts them. The screen says so. Persistent browser memory has an expiry (as A5) and one-click delete. |
| **Folder or sync folder** | Write only inside the chosen directory; sanitise file names; never overwrite, always add a new file per session; never follow a path from record text. A synced folder is a copy on someone else's server; say it once on the choose-folder screen. |
| **A saved answer is later read by another AI** | Marked `provenance: model-answer`, untrusted; the Markdown file starts with a line saying so. Recall into prompts is not part of phase 1. |
| **Tab closes without pressing Save** | Nothing is saved. A "you have unsaved items" prompt on `beforeunload` is best-effort only (browsers limit it), so the visible "End session" button is the real path. |
| **Delete** | "Forget" removes what TrustShell wrote to a browser or a folder it was given access to. For a file the person downloaded, TrustShell cannot delete it and says so. TrustShell cannot delete anything at a provider and says so. |
| **Phishing or injection in a pasted source** | Text that screens as injection (`src/lib/ingest.ts`) is saved marked, never printed back as an instruction. [verified: src/memory/quarantine.ts:1-20 uses the same detector] |
| **Medical or financial content** | r31 makes personal and medical records MAJOR. The feature adds no server sink, so nothing new reaches TrustShell, but no copy may promise safety for such data. |

### 2.8 Phased build (phase 1 is default-off and shadow-only, per r23)

**Phase 0 (this PR).** This document. No code.

**Phase 1: shadow.** Behind `NEXT_PUBLIC_MEMORY_CHOICE`, default OFF, no UI link anywhere.
- `lib/memory-choice.ts`: record type, the four switches, the preview builder, a `scrub()` that calls the existing
  redactor, and refusal rules. Pure functions, no network.
- `lib/provider-policies.ts`: the provider table (name, policy URL, trains-on-input, checked-on date).
- Destinations: none, session memory, download (Markdown and JSON). No persistence, no folder.
- Tests: refuses secret shapes; the preview equals the written text byte for byte; nothing is written with all
  switches off; a source-scan test like onboarding-talk's that asserts no `fetch`, beacon or script in the
  module; crisis turn never offered.
- Ratification (r23): a measurement Sean has seen (the preview test output and a screen recording), plus his GO.

**Phase 2: browser destination and start/end screens** on `/my-pai` and `/pai`, still flagged. Keys use the
`trustshell` prefix so `wipeBrowser` clears them. Expiry on persistent browser memory.

**Phase 3: folder destination** (File System Access API, Chromium; Obsidian-friendly Markdown with front matter).

**Phase 4: CLI/MCP parity**: export/import with the sqlite memory (B1); same record shape.

**Phase 5: extension capture**, separate consent and separate flag; changes the extension's "never the text"
promise, so the privacy page changes first.

**Phase 6: Notion or other notes apps**, only through the person's own connector or a design that keeps TrustShell
out of the path. Decide after a threat review.

Each public sentence about any of this is a NEW public claim (r31, MAJOR): Sean only, one item at a time.

### 2.9 Follow-up implementation tasks (not filed anywhere)

- F1. Write `lib/memory-choice.ts` and its tests (phase 1).
- F2. Build `lib/provider-policies.ts`: open each provider's current data policy, record URL, date and whether free
  and paid tiers train; refuse to ship a row without a date.
- F3. Settle the retention numbers: find which table keeps 200 and which keeps 500 characters in production, then
  fix whichever of KNOWN-LIMITS, `privacy-posture.tsx`, `history/page.tsx` and `privacy.html` is wrong. Needs
  access to the engine and its database (Sean's or an authorised session's).
- F4. Settle C7: what the engine stores from `score-event` (`decision_text`, `prompt`) and from the HAL cross-LLM
  path (`answer_preview`), then update the policy page, which today excludes `/run`.
- F5. Reconcile the NVIDIA conflict (BUS.md:129-130 says not on the public route; the policy lists it).
- F6. Add a deletion path or a deletion schedule for the waitlist, professional and suggestion rows (D1-D4) and for
  the routing log; today "no schedule yet" is the honest answer.
- F7. Decide whether the engine can return the provider that WILL answer, or pin one provider per prompt, so the
  spreading claim in 2.6 can be stated without caveats.
- F8. Find out whether Vercel's request logs and the Railway logs keep request bodies (E1, E2).
- F9. Folder destination spike (File System Access) and a Chromium/Firefox/Safari support table.
- F10. Extension capture design review (phase 5).

### 2.10 DRAFT public wording. NOT FOR PUBLICATION.

Nothing below is on any page. Each line needs Sean's approval one at a time (r31) and the checks named.

1. DRAFT: "TrustShell saves nothing you type unless you choose to. At the start of a session you pick where it goes:
   nowhere, this browser, a file you download, or a folder you choose. At the end we show you exactly what would be
   kept and ask again." *Needs: phase 2 shipped and the retention exceptions listed beside it.*
2. DRAFT: "TrustShell does not train AI models on what you type. The company that answers a request follows its own
   rules, and some free plans may train on what they receive. Every answer names the company that gave it, with a
   link to its data policy." *Needs: F2 done, F5 settled.*
3. DRAFT: "We do not sell your data or use it for advertising. Your email goes to our database and our email sender.
   Text you send for an AI answer goes to the AI company that answers it." *Needs: Sean's own statement of intent;
   F4 and F8.*
4. DRAFT: "Using more than one AI company means no single company sees everything you ask. It does not make a request
   private: our router sees it in transit, and the company that answers sees what is sent to it." *Needs: F7.*
5. DRAFT, replacing "keeps no data": "We keep only what you choose to save, plus your email if you give it, a short
   preview of prompts you send for an AI answer, and standard server logs." *Needs: F3 (the length and the
   deletion schedule stated as fact).*

Do NOT use: "we keep no data", "your data never leaves your device", "we never keep answers", "private by design".
Each is false or unconfirmed today.

---

## Decisions for Sean

1. **Which sentences may go public, and in what wording?** Approve, change or reject the five drafts in 2.10.
   The recommendation: use none of them until F2 and F3 are done, and drop "keeps no data" for good.
2. **Shorten and schedule the engine's routing log?** Today it keeps a short slice of prompts with no deletion
   schedule. Options: keep and disclose (cheapest), cut to a smaller preview, or delete after N days. This is a
   repid-engine change and a MAJOR item.
3. **Go for phase 1?** Build the default-off, no-network library (download and session memory only), with the
   provider-policy table, and leave folders, Notion and the extension for later. Say yes or change the order.

## Not checked, on purpose or for lack of access

- Production engine code, database, routing order, retention, and the answer/score-event storage (repid-engine
  production; only a stale local checkout was read, read-only).
- Supabase tables, row-level security, triggers (no database access used).
- Vercel and Railway logs, and what the hosts keep (E1, E2).
- Each provider's current data policy and training terms (nothing was fetched; Gemini and NVIDIA statements are
  team notes and a report, not confirmations).
- Browser support for the File System Access API; Notion's browser access.
- The T12 swarm and HAL corpus building, which could use user text outside this repo.
