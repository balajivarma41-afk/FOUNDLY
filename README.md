# FOUNDLY

FOUNDLY is a campus lost-and-found app. People file reports, compare possible matches, and confirm a handoff in person at a staffed location. The live workflow uses React, Express, Firebase Authentication, Firestore, and Cloud Storage. The interactive walkthrough uses synthetic cases.

## Run locally

Use Node.js 24 and Bun 1.4.5.

```bash
bun install --frozen-lockfile
bun run dev
```

Open `http://127.0.0.1:3000`. The landing page, gallery, and demo can open without a Gemini key. To file real reports, configure a Firebase project, enable Google sign-in, and give the Express server Firebase Application Default Credentials. For a local development setup, secure ADC or a local Firebase Emulator Suite can provide those credentials. Keep service-account files outside the repository. `firebase-applet-config.json` contains the public browser settings and default project, database, and bucket identifiers. Update it and the database entry in `firebase.json` together when changing projects.

Set `GEMINI_API_KEY` to enable optional recovery guidance and prevention tips. Report submission stays within FOUNDLY. The location picker loads third-party tiles only after a user chooses to open the external map. Matching, ownership verification, and handoffs run independently of Gemini. The server requires a verified Firebase account for AI requests and enforces shared quotas.

## Verify a change

```bash
bun run lint
bun run lint:rules
bun run test
bun run build
bun run test:build-size
bun run test:integration
bunx playwright install --only-shell chromium
bun run test:e2e
```

Integration tests require Java 21 and start local Auth, Firestore, and Storage emulators under the synthetic project `demo-foundly`. They use two test accounts, run the real HTTP workflow, and check closed case state and access rules. Playwright checks the built UI in Chromium. GitHub Actions runs these checks and installs the optional Functions helpers from their separate lockfile.

```bash
npm --prefix functions ci
npm --prefix functions run build
```

## Reports and handoffs

- Public listings contain structured item traits, a coarse location, and the event day. Free text, precise location, custody details, and photos live in server-only records and objects. Public listings carry the internal Firebase UID used for case routing. Member profile records are visible to their owner and staff. Signed-in owners can open their original report details and privately view their photos.
- Finder reports require a short private description of a distinctive feature the owner could know. The server checks the claimant's answer against the stored detail. Verification attempts and lockouts persist in Firestore.
- A saved report is checked against a bounded set of eligible opposite-type reports. Matching uses deterministic scoring and sends notifications to both affected accounts. A durable queue retries interrupted scans while the Express service is running.
- After verification, the owner can see a short-lived pickup PIN and QR token. The finder enters either credential in person. Firestore commits both confirmations, both case closures, and the completed match atomically on the second confirmation. Only the owner receives the credential through the API. An unconfirmed reservation lasts up to 72 hours and either participant can cancel it earlier. A partially confirmed handoff goes to staff review on cancellation or expiry.
- The moderation console uses a verified account with an `admin: true` Firebase custom claim or a trusted `admins/{uid}` record. Provision that role from a privileged operator environment.

## Deploy

Build the client, then serve it and the API from the same Express origin behind HTTPS. The API expects Firebase ADC through an attached workload identity or a secure `GOOGLE_APPLICATION_CREDENTIALS` path. Use the least-privileged identity that can read Auth users, manage the app's Firestore records, and read and write report objects. The browser project, server project, Firestore database, and bucket must agree. Keep report objects private at the bucket IAM level as well as in Firebase Storage rules.

```powershell
bun run build
$env:NODE_ENV = 'production'
bun run start
```

Use `GET /api/health` for process liveness. Release verification also needs a signed-in staging report and handoff to confirm Auth, database indexes, Storage, and that environment's HTTPS and OAuth configuration. The optional Firebase Hosting SPA needs an explicit `/api/**` route to the Express service before its catch-all HTML rewrite. The `functions/` helpers do not implement that route.

Deploy the checked-in Firestore rules, indexes, and Storage rules to the configured staging project first. Wait for the indexes to become ready before trying the flow. Coordinate the same changes with the production client and API rollout. The server checks for abandoned uploads on startup and hourly. It scrubs unpublished reservations idle for at least 30 minutes and deletes their original objects. Configure a separate retention policy for committed reports and images. Record results in the [release scorecard](docs/release-scorecard.md).

### Existing deployments

Earlier reports remain readable by their owners in My Cases. They are omitted from the upgraded public gallery and matching. Earlier claims and handoffs need manual reconciliation. For ongoing cases, ask their owners to refile the report and preserve any required history in a restricted backup. Simply marking earlier records with the new publication version may expose their unsanitized text and coordinates.

As part of rollout, inventory and revoke old Firebase Storage download tokens for legacy uploads, and verify object IAM. A Firebase download URL can stay usable after a rules update until its token is revoked. Perform the token review before taking real reports on the new service.
