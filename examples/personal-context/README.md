# Personal context: one file about you, for any AI

Every AI chat starts by not knowing you. This example keeps what you want an AI to know in **one
file on your computer**, lets you read and edit it, signs it so a changed copy is caught, and prints
it as plain text you can paste into Claude, ChatGPT, Grok, Gemini or a local model.

Everything below was run on **2026-11-29** on Windows 11, PowerShell 5.1, Node 22.17, against the
**published** package (`@hyperdag/trustshell@1.9.3`, npm `latest` that day), installed the way a
stranger would. The output is pasted as it was printed. Two things differ from what you will see,
and only these two: the run pointed `TRUSTSHELL_HOME` and `TRUSTSHELL_MEMORY` at a scratch folder so
it would not touch a real home folder (shown below as `<scratch>`), and your `author` line will be a
different 64 characters.

## What this is, and what it is not

- **It is** a file you own (`.trustshell/profile.md`, plain Markdown), a few commands that edit it,
  and a signed copy (`my-context.json`) you can carry to another computer.
- **"Works with any AI" means copy and paste today.** `bundle context` prints text. You paste it at
  the start of a chat, or into the AI's "custom instructions" box. Nothing here connects to an AI
  for you, and no AI reads the file by itself.
- **The file is signed, not encrypted.** Anyone who has `my-context.json` can read it. The signature
  tells you whether it was changed after you made it. It does not hide it.
- **What was measured about the network.** The nine commands in steps 1 to 7 were re-run with Node's
  `fetch`, `http`, `https` and `undici` replaced by stubs that refuse and log every call
  (`scripts/check-egress.cjs`, used as a preload). All nine finished with exit 0 and the log stayed
  empty; a control `fetch` under the same stubs was refused and logged. That shows these commands
  made no web request. It does not cover raw sockets, and it says nothing about `npm install`, which
  downloads the package, or about the AI you paste the text into: **once you paste it, it goes to
  that AI's provider.**
- **Not used here:** `trustshell init --pai`. That is a different command: it registers an agent on
  the live HyperDAG backend. Plain `trustshell init` does not.

## Before you start

You need [Node.js](https://nodejs.org) 22.13 or newer. Then, in PowerShell, make a folder and
install the package into it:

```powershell
mkdir my-ai-context; cd my-ai-context; npm init -y; npm install @hyperdag/trustshell@1.9.3
```

Run every command below from inside that folder. Your profile lives in that folder
(`.trustshell\profile.md`). Your notes and your signing key live in your home folder
(`C:\Users\<you>\.trustshell\`).

## The demo

### 1. Make the file

```powershell
npx trustshell init
```

```text
trustshell init

  created  ./.trustshell/profile.md

  no network  ·  no account  ·  nothing collected

  Optional: `trustshell profile interview` asks three questions, each skippable.

  Still manual:
    - Nothing writes .trustshell/session.jsonl yet. `inspect` will report NO_LOG until a recorder appends to it.
    - The OpenClaw plugin seam is not implemented — its interface is not in this repository, so init cannot register a recorder.
    - Every share flag is false: share_identity, share_context, and share_personal (written once a values, people, style, constraints or priorities section holds something). `report` will withhold identity, context and those personal sections until you set them yourself.
[exit 0]
```

### 2. Answer three questions

Run `npx trustshell profile interview` and type your answers. The run below passed them on the
command line so the output could be captured:

```powershell
npx trustshell profile interview --answers "First-time founders over 40|Outline my first three videos|Never share my client list"
```

```text
1/3  Who do you most want to help?
     why I ask: So the agent knows whose good its work is for.
2/3  What is one thing you need done this week?
     why I ask: So the first job the agent learns is one you actually need.
3/3  What must never happen?
     why I ask: So the agent has a red line to hold, whatever else it is asked.
people I help 1: First-time founders over 40
Jobs are not kept in your profile. Add it with: trustshell learn job add "Outline my first three videos"
constraint 1: Never share my client list
.trustshell/profile.md — stays local: report leaves the personal sections out while share_personal is false
[exit 0]
```

Want a longer interview? [`learn-about-me-prompt.md`](learn-about-me-prompt.md) has an AI ask the
questions and hand back the whole file. Read the note there about where those answers go.

### 3. Add more, one line at a time

```powershell
npx trustshell profile add value "Plain words over jargon"
```

```text
added values 1: Plain words over jargon
.trustshell/profile.md — stays local: report leaves the personal sections out while share_personal is false
[exit 0]
```

```powershell
npx trustshell profile set style tone direct
```

```text
style tone: direct
.trustshell/profile.md — stays local: report leaves the personal sections out while share_personal is false
[exit 0]
```

You can also open `.trustshell\profile.md` in Notepad and type. Who you are goes under
`# Identity`; what you are working on goes under `# Context`.
[`profile.example.md`](profile.example.md) is a filled-in file for a made-up person.

### 4. Save a note you want to carry

```powershell
npx trustshell remember --trusted "I ran a print shop for 18 years before teaching small-business owners."
```

```text
remembered
[exit 0]
```

```powershell
npx trustshell recall
```

```text
I ran a print shop for 18 years before teaching small-business owners.
do_not_send COUNT 0
[exit 0]
```

`--trusted` means you are saying you wrote it. Without it the note is held back until it is checked.

### 5. Make the signed copy

```powershell
npx trustshell bundle export my-context.json --notes released
```

```text
created this install's signing key: <scratch>\home\bundle-signing-key.pem (private; it never goes in a bundle)
exported my-context.json
author      b2968aebe55d9511fd0003c4a87162f285f547e9ef8fd87bdfebef4ca3ac6ece
A bundle is signed, NOT encrypted: anyone with the file can read it. Keep it out of git and shared folders.
profile     yes
policy      none
memories    1 note(s) you selected (they import as untrusted, quarantined)
evidence    none

On the other machine: trustshell bundle import my-context.json --signer b2968aebe55d9511fd0003c4a87162f285f547e9ef8fd87bdfebef4ca3ac6ece
[exit 0]
```

### 6. Check it

```powershell
npx trustshell bundle verify my-context.json
```

```text
VERIFIED signature good, author trusted as this install
author      b2968aebe55d9511fd0003c4a87162f285f547e9ef8fd87bdfebef4ca3ac6ece
profile     yes
policy      none
memories    1 note(s) you selected (they import as untrusted, quarantined)
evidence    none
[exit 0]
```

### 7. Print it for an AI

```powershell
npx trustshell bundle context my-context.json
```

```text
# The person this agent works for (from their signed TrustShell bundle)

Values, most important first:
1. Plain words over jargon

People they help:
- First-time founders over 40

Style: tone: direct

Constraints that must hold:
1. Never share my client list

Trust settings: autonomy ask_first; confidence gate 0.8; human-in-the-loop gate 70

Notes they chose to carry:
- I ran a print shop for 18 years before teaching small-business owners.

[exit 0]
```

Copy that text and paste it as the first message in any AI chat. The same text works in every one
of them, because it is only text.

To put it on the clipboard in one step:

```powershell
npx trustshell bundle context my-context.json | Set-Clipboard
```

NOT_CHECKED: the `Set-Clipboard` line was not run for this page, because the run was automated on a
computer whose clipboard was in use. It is a standard PowerShell command. Writing the same text to a
file was run and worked (`npx trustshell bundle context my-context.json | Out-File my-context.txt -Encoding utf8`).

NOT_CHECKED: pasting the text into Claude, ChatGPT, Grok or a local model, and how each of them uses
it, was not run for this page.

### 8. Change one word, and it is caught

A copy of `my-context.json` was made with "18 years" changed to "28 years", and nothing else:

```powershell
npx trustshell bundle verify tampered.json
```

```text
REFUSED the signature does not verify: the bundle was altered after it was signed, or never signed by this key
[exit 1]
```

`bundle context tampered.json` prints the same refusal and no text, so an altered file never reaches
the step where you would paste it.

### 9. On another computer

A second install has its own key, so it does not trust your file until you name yours. This was run
with a second, empty home folder standing in for the other computer:

```powershell
npx trustshell bundle verify my-context.json
```

```text
NOT_CHECKED signed by b2968aebe55d9511fd0003c4a87162f285f547e9ef8fd87bdfebef4ca3ac6ece, which is not this install's key. If it is yours, pass --signer b2968aebe55d9511fd0003c4a87162f285f547e9ef8fd87bdfebef4ca3ac6ece (export prints it on the machine that made it). Nothing was imported.
[exit 2]
```

```powershell
npx trustshell bundle context my-context.json --signer b2968aebe55d9511fd0003c4a87162f285f547e9ef8fd87bdfebef4ca3ac6ece
```

That printed the same text as step 7, exit 0. Take the `--signer` value from what step 5 printed on
your own computer, not from the file: a file can claim any author.

## Limits worth knowing

- The profile is in the folder you ran `init` in. Run the commands from another folder and they will
  not find it.
- The notes file (`memory.sqlite`) is not encrypted unless you turn that on
  (`TRUSTSHELL_MEMORY_ENCRYPT`, see "Encryption at rest" in [docs/api-reference.md](../../docs/api-reference.md)).
- `bundle export` refuses a profile that holds something shaped like a password or key, and
  `bundle context` leaves out any line that reads like an order to an AI. Both are pattern checks:
  they catch common shapes, not every one.
- A file saved with a byte-order mark (PowerShell 5.1's `Set-Content -Encoding utf8` adds one) is
  refused as "not complete JSON". Copy the bundle as a file; do not re-save it through PowerShell.
- The "Trust settings" line in the printed text is for agent tools. A chat AI can ignore it.
