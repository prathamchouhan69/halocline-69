# Security Specification — ṚTA by KARM Firestore Rules

## 1. Data Invariants
1. **Strict Single-Owner Isolation (PII Protection)**: Every document lives under `/users/{userId}` (or a subcollection beneath it) and is readable/writable only when `request.auth != null`, `request.auth.uid == userId`, and `request.auth.token.email_verified == true`.
2. **Master Gate & Atomicity**: Every subcollection write requires the parent `/users/{userId}` document to exist in the resulting database state (`existsAfter`), preventing orphaned subcollection records while allowing atomic first-sync batches.
3. **Immutable Accounting Records**: `journal` lines, `corrections`, and `auditLog` entries cannot be updated (`allow update: if false;`). Deleting is permitted only to the verified owner for an explicit full ledger reset.
4. **Terminal State Locking**: Once a `pendingTransfers` doc transitions to `SUCCEEDED` or `FAILED`, or a `futureMemos` doc transitions to `PROMOTED`, or an `unreconciled` doc transitions to `RESOLVED`, or a `vouchers` doc has `status == 'REVERSED'`, subsequent updates are denied.
5. **Strict Schema & Bounds**: Every `create` verifies `hasAll` and `hasOnly` (blocking shadow/ghost fields); every `update` verifies `isValid[Entity](incoming())`, unchanged `ownerId` and `createdAt`, server `updatedAt == request.time`, and `affectedKeys().hasOnly(...)`. Every string and list has explicit `.size()` bounds.

## 2. The "Dirty Dozen" Attack Payloads (All Must Be Denied)
1. **Unauthenticated read of workspace**: `GET /users/alice` with `auth: null` -> `PERMISSION_DENIED`
2. **Cross-user PII read**: `GET /users/alice/parties/P0001` with `auth: { uid: 'bob', email_verified: true }` -> `PERMISSION_DENIED`
3. **Unverified email write**: `CREATE /users/alice` with `auth: { uid: 'alice', email_verified: false }` -> `PERMISSION_DENIED`
4. **Identity spoofing (`ownerId` mismatch)**: `CREATE /users/alice/vouchers/V-1` with `{ ownerId: 'bob', ... }` -> `PERMISSION_DENIED`
5. **Shadow / ghost field injection**: `CREATE /users/alice/parties/P0099` with `{ ..., isAdmin: true }` -> `PERMISSION_DENIED`
6. **ID poisoning**: `CREATE /users/alice/parties/<150-char-invalid-id>` -> `PERMISSION_DENIED`
7. **Journal line tampering**: `UPDATE /users/alice/journal/J-1` with `{ debit: 999999 }` -> `PERMISSION_DENIED`
8. **Audit log tampering**: `UPDATE /users/alice/auditLog/A-1` with `{ details: 'erased' }` -> `PERMISSION_DENIED`
9. **Terminal state bypass**: `UPDATE /users/alice/pendingTransfers/T-1` where `existing.status == 'SUCCEEDED'` -> `PERMISSION_DENIED`
10. **Client-forged timestamp**: `CREATE /users/alice` with `{ createdAt: '1999-01-01T00:00:00Z' }` -> `PERMISSION_DENIED`
11. **Oversized array DoW attack**: `UPDATE /users/alice` with `categories` containing 100 items -> `PERMISSION_DENIED`
12. **Blanket list query by non-owner**: `LIST /users/alice/vouchers` with `auth: { uid: 'bob', email_verified: true }` -> `PERMISSION_DENIED`
