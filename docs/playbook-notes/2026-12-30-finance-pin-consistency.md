# 2026-12-30 Finance: Playbook pin-consistency test

- WHAT: `scripts/playbook-pin-consistency.test.mjs` (vitest, mirrors Fitness #343 and Mazer #965) reads DEFAULT_PLAYBOOK_VERSION, the derived release URL and DEFAULT_OFFICIAL_FALLBACK_SHA256 from `scripts/playbook-runtime.mjs` (in a child node process) and every `PLAYBOOK_OFFICIAL_FALLBACK_SPEC` / `_SHA256` env line in `.github/workflows/*.yml`, and fails naming file:line and both values when they differ or when no workflow carries the pin line.
- WHY: a pin changed in only one of the runtime script and the CI workflow makes local verify and CI validate different Playbook builds (weekly digest 2026-12-29).
- Rule: the test holds no pin literal, so a re-pin edits only the runtime script and the workflow env. `PLAYBOOK_PIN_ROOT` points it at a scratch copy for mutation proofs.
- Status: source proof; mutation proof (version, URL, sha256 each red, green after restore) run on a scratch copy. Finance is not yet a repo in `repin-targets.json`.
