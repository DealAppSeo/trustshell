# T3 Code

Puts TrustShell's Guard in front of every tool call that Claude Code or Codex makes, including when T3 Code runs them in Full access.

**Not published yet.** `guard hook-settings` is newer than `@hyperdag/trustshell@1.9.3`. Until a release has it, this needs a copy built from this repository.

## Before you rely on it

- **It checks the tool's name, not what the tool does.** Allow `Bash` and every command is allowed, including deleting files and changing TrustShell's own rules.
- **Spending limits do not apply here.** The hook is told a tool's name, not what it costs or posts. So if your rules allow `spend` or `post`, or set a limit above 0, only tools that read local files get through. `Bash`, file writes, web and connected (MCP) tools are blocked even if you allowed them, because one write could remove the limits. New rules have none of those. Without them, an allowed `Bash` can still spend or post, and an allowed `Write` or `Edit` can change the rules. A connected tool must always be allowed by its own name.
- **An allow needs a matching record in Guard's log.** The hook looks it up before it lets a tool run, and refuses if it is missing, old, or about another call. The log has no secret key, so a program running as you could still write a record that passes.
- **It is a guardrail, not a security boundary.** Anything running as you can change the rules or remove the hook.
- **Not tested inside the T3 Code app, or on Windows.** Tested on Linux on 2026-12-22 with the Claude engine T3 Code 0.1.17 uses (Agent SDK 0.3.326, Claude Code 2.1.326) in Full access, and with Codex 0.179.0's app-server, which T3 Code talks to. Both used a fake model.
- **Codex is weaker.** Codex skips the hook until you trust it. If the hook cannot start, Codex runs the command anyway.
- **Use an empty test project first,** with no real keys or code in it.

## Set up Claude Code

1. Write the rules. They start strict, so commands and file writes are blocked.

   ```
   trustshell guard init
   ```

2. Allow what the test needs, one tool at a time. This lets the agent read files.

   ```
   trustshell guard allow tool:Read
   ```

3. Write the hook settings to a new file, outside the project.

   ```
   trustshell guard hook-settings --for claude --out trustshell-claude.json
   ```

   It prints the full path of the file it wrote.

4. In T3 Code, open **Settings > Providers**, add a second Claude, and put this in its **Launch arguments**, with that full path:

   ```
   --no-chrome --settings FULL_PATH_FROM_STEP_3
   ```

5. Turn off the other providers for the test project, because they have no hook. Then set the project's permissions to **Full access**.

The file needs Claude Code 2.1.295 or later. Run step 3 again if you move TrustShell, Node or the rules folder.

## Check that it works

Ask the agent to run a command that creates `canary.txt`. The file must **not** appear, and the agent should report "TrustShell blocked this". Look in the folder; do not go by what the agent says.

If the file appears, the hook is not on. Set the project back to **Supervised**.

## Set up Codex

```
trustshell guard hook-settings --for codex
```

This prints a `hooks.json`. Put it in your Codex folder, or add its entry to the `hooks.json` you already have. Then review and trust it with `/hooks` in Codex, and run the same `canary.txt` check.

## Why the file says what it does

A project folder can carry its own Claude Code settings, and they apply even in a folder nobody marked as trusted. Each of these, set by the project, made an earlier version of the hook allow a blocked command:

| The project sets | What stops it |
| :- | :- |
| `TRUSTSHELL_HOME`, to rules of its own | the hook takes its rules folder from `--home` only |
| `TRUSTSHELL_BIN`, to a checker of its own | that variable is no longer read |
| `NODE_OPTIONS`, `LD_PRELOAD`, `LD_AUDIT` or `OPENSSL_CONF`, to load code into the hook | the file sets them to empty, and it outranks the project's settings |
| `disableAllHooks` | the file sets it to `false` |

Other variables may do the same. The empty values also reach the commands the agent runs, so a project that needs `NODE_OPTIONS` or a custom `OPENSSL_CONF` will not see it.

To turn it off, remove `--settings` and its path from **Launch arguments**.
