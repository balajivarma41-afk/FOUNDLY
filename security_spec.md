# Foundly Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Secret-Detail Vault Isolation**: `cases/{caseId}/private/{docId}` is completely unreadable and unwritable by any client SDK. Secret attributes, answer keys, and embeddings remain exclusively server-side.
2. **PII Split Isolation**: User email addresses, FCM tokens, and internal trust scores live under `users/{userId}/private/profile` and are strictly restricted to `isOwner(userId)` or `isAdmin()`.
3. **Owner Integrity & Temporal Integrity**: A user can only create `cases/{caseId}` with `ownerUid == request.auth.uid`, valid ID regex, strict key allowlist, bounded string/array lengths, and `createdAt == request.time`.
4. **Terminal State Locking**: Once a case reaches `status in ['closed', 'expired']` or a handoff reaches `status == 'completed'`, non-admin clients cannot mutate it.
5. **Participant-Scoped Matches & Handoffs**: Only the `lostOwnerUid`, `foundOwnerUid`, or an admin can read or confirm a match/handoff.
6. **Admin Isolation**: Only verified admins (`balajivarma41@gmail.com` with `email_verified == true` or `admins/{uid}`) can moderate reports, add collection points, or read `auditLogs`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Secret Vault Read**: Any signed-in user attempting `get` on `/cases/case-1/private/vault`.
2. **PII Snooping**: User B attempting `get` on `/users/userA/private/profile`.
3. **Identity Spoofing on Case Create**: User B creating `/cases/case-99` with `ownerUid: "userA"`.
4. **Shadow Field Injection (Ghost Field)**: User A creating a case with an extra key `isAdminApproved: true`.
5. **Karma Self-Escalation**: User A updating `/users/userA` attempting to change `karma: 99999` or `badges: ["Campus Hero"]`.
6. **Terminal State Resurrection**: User A updating a `closed` case back to `status: "open"`.
7. **Timestamp Forgery**: User A creating a case with a backdated `createdAt` not equal to `request.time`.
8. **ID Poisoning / Resource Exhaustion**: Creating `/cases/<200-char-invalid-id$!>` or a 10KB title string.
9. **Unauthorized Audit Log Read**: Regular user listing `/auditLogs`.
10. **Cross-User Notification Read**: User B reading `/notifications/notif-owned-by-A`.
11. **Handoff Hijack**: User C attempting to read or set `confirmedByOwner: true` on a handoff between User A and User B.
12. **Unverified Admin Email Spoof**: Caller presenting `email: "balajivarma41@gmail.com"` with `email_verified: false` attempting to create a `/collectionPoints/cp-evil`.
