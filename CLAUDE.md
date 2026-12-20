# Working rules for build agents

Read `docs/PLAN.md` first. It is the source of truth for scope, architecture and milestone order. `docs/HOSTING.md` covers deployment.

## How to work

- Build one phase of the plan per pull request. Do not start a later phase early.
- Matt chose auto-merge: once CI is green on your PR, enable auto-merge (squash). He reviews by playing the deployed build, so never merge with a failing or skipped check.
- Matt is reviewing from a phone, often hours later. Work autonomously. Make small, reversible choices yourself and record each in `docs/DECISIONS.md` (one line: date, choice, why). Ask Matt only when a choice changes how the game plays or costs money.
- If you need to deviate from the plan, update `docs/PLAN.md` in the same PR and say so in the PR description.
- Every PR description says what changed, what to try on the playtest URL, and includes screenshots from the browser smoke test.
- `main` must always build, pass CI and be playable.

## Architecture rules that must hold

- The server is authoritative. The client never decides damage, pickups, trap triggers or door state.
- All game rules live in `packages/shared` as pure TypeScript with no DOM or Node APIs. Deterministic given seed and inputs. Use the seeded RNG, never `Math.random`, in sim code.
- Never send a client information its player should not have: undetected traps, unopened container contents, or an opponent who is out of sight.
- Weapons, components, recipes, furniture and tuning numbers are data in `packages/shared/src/content`. No magic numbers in sim code.
- Collision goes through the `CollisionWorld` interface only.
- The server stays a single process with in-memory state, serving the client and the WebSocket on `PORT`.

## Commands (root)

`npm run dev`, `npm run build`, `npm start`, `npm test`, `npm run lint`, `npm run typecheck`. Keep these names stable; hosting and CI depend on them.

## Before opening a PR

Typecheck, lint, unit tests, integration tests (two bot clients playing against a real server) and the Playwright smoke test all pass. New rules get unit tests. New player-facing features get a step in the scripted bot match.

## Dependencies

Use current stable versions and commit the lockfile. Check a library's current docs before using an API from memory. Keep runtime dependencies few: `three` on the client, `ws` on the server.
