# FOUNDLY security checks

## Trust boundaries

- Firebase verifies the identity and email of the caller before workflow requests. The server loads the stored match and case owners to authorize each transition.
- The public report is a limited projection. Original content and photos are written through Admin SDK credentials, with direct client access denied by Firebase rules.
- Verify a claim against the real finder-provided detail. Store the attempt count by claimant and found item. Expire verification sessions and apply the lockout across Express instances.
- Issue pickup credentials to the owner only. The finder redeems one credential, and the final transaction closes both reports. Clients read the shared handoff status and cannot create or advance it directly.
- Bound JSON and image sizes and meter authenticated API calls with shared Firestore quotas. Keep private details and pickup credentials out of provider prompts.

## Verification

- `bun run lint:rules` performs Firestore static linting.
- `bun run test:integration` checks deployed rule behavior in local emulators and exercises a normal two-account recovery across Auth, Storage, Firestore, and Express.
- Confirm staging IAM, token revocation for legacy objects, data retention, real OAuth, and the project-specific deploy configuration before a public rollout. See the README for migration notes.
