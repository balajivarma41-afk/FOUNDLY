# Release scorecard

Use one candidate commit for the evidence. Record the SHA, environment, commands or steps, expected result, observed result, and a link for each check. Use test accounts and non-personal data in evidence. Earn points when the listed checks pass. Mark missing evidence as open, with zero points. An unresolved authorization, data-loss, or core accessibility blocker holds the release.

## Scoring

| Category | Points | Evidence |
| --- | ---: | --- |
| Code quality | 8 | A two-account recovery completes and both case states persist after reload. |
| Code quality | 7 | Cancellation and expiry release unconfirmed reports, partial confirmations go to staff, and a retried answer consumes one attempt. |
| Code quality | 5 | An older valid match still wins in a fixture with 250 newer ineligible reports. |
| Security | 8 | Policy tests verify participant access and owner-only photo delivery. |
| Security | 6 | Policy tests deny peer profile reads. Report filing sends no draft to an AI provider, and external map tiles load only after opt-in. |
| Security | 6 | Staging checks verify the workload identity, private bucket, revoked legacy download links, publication rules, and the retention policy. |
| Efficiency | 5 | The startup bundle and precache pass the checked-in budgets. |
| Efficiency | 10 | Staging meets the pilot latency and consistency targets below. |
| Efficiency | 5 | Median mobile lab LCP is at most 2.5 seconds across five cold staging runs with the same device and network settings. |
| Testing | 7 | The exact candidate has passing `verify` and `functions` jobs, and GitHub requires both on the default branch. |
| Testing | 8 | Two separate browser sessions complete the recovery through the UI with the Auth, Firestore, and Storage emulators. |
| Testing | 4 | The real worker recovers queued work after restart, and concurrent confirmations produce one terminal result and one notification per participant. |
| Testing | 1 | An independent reviewer repeats the release checks and records the results for the same SHA. |
| Accessibility | 3 | Keyboard navigation and dialog focus tests pass. |
| Accessibility | 3 | Automated scans cover populated report, verification, and handoff states and finish with zero serious or critical findings. |
| Accessibility | 4 | Landmark selection saves the correct coordinates, staff drafts survive a failed save, verification and handoff results receive focus, and chart data has a text equivalent. |
| Accessibility | 10 | Manual desktop and mobile screen-reader and reflow checks pass the applicable WCAG 2.2 AA criteria for report through handoff and staff resolution. |

The first 99 points are release requirements. Independent verification earns the final point. The previous engineering estimate and this evidence-based score use different scoring methods.

## Reproduce repository checks

Run `bun run lint`, `bun run lint:rules`, `bun run test`, `bun run build`, `bun run test:build-size`, `bun run test:integration`, and the browser jobs declared in [.github/workflows/verify.yml](../.github/workflows/verify.yml). The GitHub Actions run is the record of the commands and results. The signed-in UI test uses verified accounts from the local Auth emulator. Live Google OAuth is a staging check.

## Collect deployment evidence

- Deploy the candidate to the intended HTTPS staging environment. Verify that Google sign-in, named Firestore indexes, private storage permissions, and role checks work with two synthetic accounts and a staff account. Complete a handoff and a cancelled or staff-resolved handoff. Compare the staging results with the emulator results.
- Validate cleanup on synthetic abandoned uploads and protect an active report in the same sample. Agree on retention for committed reports and verify it separately. Inventory legacy links in private and verify revocation with a synthetic prior URL. Keep tokens and legacy URLs out of the public log.
- Pilot profile for a small campus rollout. Use 1,000 representative synthetic reports, 20 concurrent users, and a ten-minute test on an authorized staging project. Record p95 under 2 seconds for the core API mix, under 1% unexpected errors, and zero lost or duplicated case-state transitions. Record queue age after an Express restart, Firestore reads, and original-photo uploads. Document the location, data mix, and network conditions.
- Record manual results with NVDA on desktop and VoiceOver on iOS. Verify keyboard-only operation, focus after failures and completion, 320 CSS-pixel reflow, and 200% zoom. Add links to redacted transcripts or screenshots and any resolved scan findings.
