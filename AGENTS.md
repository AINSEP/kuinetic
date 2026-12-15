# AGENTS

## Shared gotchas (TEMPORARY cross-product link, owner 2026-12-05; remove later)
Before debugging a CI, Codex, Jini-package, packaging or database problem, search the shared gotchas file for the symptom (don't read it whole): `rg -n "<error text>" /Users/la/Programming/Tovu/docs/gotchas.md`. When you hit something other apps' agents will likely hit, add an entry there in its format. This local path links products together on purpose for now; it is scheduled to be replaced, so don't build on it.

## HARD RULE: no tests unless the owner says so

Do not run tests on this machine unless the owner says to in that moment. That covers vitest, `npm test`, `npm run ci`, coverage and browser tests, in any scope, even one file, and by any agent, subagent or Codex run. Local runs have frozen the owner's computer during a client call. Writing test files is fine; running them is not. Put this rule in every brief.

## HARD RULE: tell the owner only what needs their attention

Owner, 2026-12-11: "I don't need a play-by-play. I've asked these agents repeatedly to not do that. Just tell me what needs my attention."

Message the owner only when:
1. they must act: an approval, a sign-in, a merge or publish OK;
2. a decision or opinion is theirs;
3. something is on fire: main or a release broken with no fix in flight, data at risk, a security problem, or blocked with no way forward.

No per-commit, per-CI, per-heartbeat or "still running" updates. A red CI with a fix already running is not on fire. Lead with the ask in a line or two. Reports to peer agents and the Jini steward are fine. Put this rule in every brief.

`<AI_DEV_SHOP_ROOT>` means `AI-Dev-Shop/` (relative to this file).

On boot, read `AI-Dev-Shop/AGENTS.md` for full operating instructions — agent definitions, pipeline stages, routing rules, convergence policy, dispatch protocol, slash commands, and the Mandatory Startup sequence. If that file is missing or unreadable, state that explicitly and stop — except in a cloud sandbox (Codex Cloud, a Claude cloud session): `AI-Dev-Shop/` is private and gitignored, so it never exists there. In that case say it is absent and continue with this file and the task brief.
