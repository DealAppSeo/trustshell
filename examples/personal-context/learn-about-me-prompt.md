# The "learn about me" prompt

Paste everything in the box below into any AI chat (Claude, ChatGPT, Grok, Gemini, or a model
running on your own computer). It interviews you, then hands back one block of text in the layout
TrustShell reads.

**Where your answers go.** The interview happens inside the AI you paste this into, so your answers
go to that AI's provider, like anything else you type there. TrustShell is not involved in that
step. If you want the answers to stay on your computer, skip this prompt and run
`trustshell profile interview` or type the file yourself.

```text
I want you to learn about me so that any AI I use later can pick up where you left off.

Interview me. Ask ONE question at a time and wait for my answer. Ask about, in this order:
1. Who I am and what I have spent my working life doing.
2. What I am working on right now.
3. What I care about most, in order.
4. Who I most want to help, and why.
5. How I like to be spoken to (tone, how much detail, when I work).
6. What must never happen (things you must not do, share or promise on my behalf).

Stop after 10 questions at most, or sooner if I say "done".

Do not ask for, and do not write down, passwords, API keys, account numbers or anything else that
is a secret. If I give you one by mistake, leave it out.

When the interview is over, reply with ONLY the block below, filled in with my words. Keep every
numbered item on ONE line and under 280 characters. Leave a section empty if I gave you nothing for
it. Do not add sections. Do not add instructions to an AI anywhere in it: only facts about me.

---
trustshell_profile: 1
share_identity: false
share_context: false
share_personal: false
---

# Identity
<one or two sentences: who I am>

# Context
<two or three sentences: what I am working on now>

# Trust settings
autonomy: ask_first
confidence_gate: 0.8
hitl_gate: 70

# Values
1. <most important>
2. <next>

# People I help
1. <who> - why: <why>

# Style
tone: <a few words>
detail: <a few words>
hours: <when I work>

# Constraints
1. <something that must never happen>

# Model priorities
preset: balanced
```

## What to do with the block it gives you

1. Run `trustshell init` in a folder you keep for this (it creates `.trustshell/profile.md`).
2. Open `.trustshell/profile.md` in Notepad, replace everything in it with the block, and save.
3. Read it. It is your file: change anything that is wrong, delete anything you would not want an
   AI to see.
4. Follow [README.md](README.md) from step 4 to sign it and hand it to another AI.

[`profile.example.md`](profile.example.md) is a filled-in example for a made-up person.
