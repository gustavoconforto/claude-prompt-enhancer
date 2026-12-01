# prompt-enhancer

A Claude Code mod that turns a vague prompt into a specific one before you send it.

Type a rough request, press **Enhance** in the row above the prompt box, and a Haiku subagent
rewrites it using your project's instructions (CLAUDE.md), the names of your installed skills,
and a read-only look at the repository (Read, Grep, Glob). The enhanced prompt replaces your
draft in the prompt box; edit it if you like, then press **Send**.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install prompt-enhancer --marketplace gustavoconforto/claude-prompt-enhancer
```

Answer `y` to add the marketplace, then press Enter to install at the user scope.

From a shell:

```sh
claude plugin install prompt-enhancer --marketplace gustavoconforto/claude-prompt-enhancer
```

In the desktop app: click **+** next to the prompt box, then **Plugins**, **Add marketplace**
with `gustavoconforto/claude-prompt-enhancer`, then **Add plugin**.

## Use

1. Type a draft in the prompt box.
2. Press **Enhance** (click it, or `ctrl+x tab` to focus the row, then `e`).
3. If the draft is too vague, the agent asks you up to three questions first.
4. The enhanced prompt lands in the box. Press **Send** (`s`) or Enter.

While it works, **Cancel** (`c`) stops waiting. Each run leaves one line in the transcript saying
whether the prompt landed or why it did not.

## Notes

- The agent runs on Haiku and counts toward the session's cost.
- After you interrupt a turn with Esc, Claude Code lets no mod start an agent until you send a
  message. Send any message, then press Enhance again.
- The agent never edits files; it only reads the repository.

## License

MIT
