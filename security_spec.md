# Bug Spotter ERP — Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Verified Identity & Zero-Trust Access**: No unauthenticated or unverified (`email_verified != true`) user may read or write any document in Firestore.
2. **No Self-Assigned Privileges**: A newly authenticated Google user creating `/users/{uid}` cannot assign themselves `Super Admin`, `Admin`, `Contributor`, `Counselor`, `Accountant`, or `Read-Only Management` unless they are the bootstrapped owner (`snhbodade@gmail.com` with `email_verified == true`) or hold a matching, active `/roleGrants/{grantId}` document provisioned by a `Super Admin`. Otherwise, self-registration is strictly restricted to `role == 'Pending'`.
3. **PII Isolation**: `/users/{userId}` contains `email` and `mobile` PII. Reads (`get` and `list`) are restricted to the document owner (`uid == request.auth.uid`) or `Super Admin` / `Admin`. `/students/{studentId}` contains student PII and is readable/listable ONLY by active, verified ERP staff (`role != 'Pending' && status == 'Active'`).
4. **Relational Integrity**:
   - Creating a `/batches/{batchId}` requires `exists(/courses/$(incoming().courseId))`.
   - Creating a `/students/{studentId}` requires `exists(/courses/$(incoming().courseId))` and `exists(/batches/$(incoming().batchId))`.
   - Creating a `/payments/{paymentId}` requires `exists(/students/$(incoming().studentId))`.
5. **Immutable Audit & Payment Ledger**:
   - `/auditLogs/{logId}` is strictly append-only (`actorUid == request.auth.uid`); `update` is forbidden (`false`), and `delete` is restricted to `Super Admin` (for factory reset).
   - `/payments/{paymentId}` records are immutable to staff (`update` forbidden for non-`Super Admin`).
6. **Terminal State Locking**:
   - `batches` with `status == 'Completed'`, `students` with `status in ['Completed', 'Dropped', 'DropOut']`, `expenses` with `status == 'Paid'`, and `exportHistory` with `status in ['completed', 'failed', 'expired']` reject non-Admin state/field mutations.
7. **Temporal & Resource Boundaries**:
   - Server timestamps (`createdAt == request.time`, `updatedAt == request.time`) are strictly enforced on create/update and `createdAt` / `createdByUid` are immutable after create.
   - All document IDs match `^[a-zA-Z0-9_-]+$` (`<= 128` chars), all strings enforce explicit `.size()` upper bounds, and arrays (`syllabus`, `installments`, `modules`, `maskedFields`) enforce `.size()` bounds and first-element type validation.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Self-Privilege Escalation on Signup (`/users/attackerUid`)**: `{ "uid": "attackerUid", "role": "Super Admin", "status": "Active", ... }` -> **PERMISSION_DENIED**
2. **Email Spoofing Admin Bypass**: Token with `email: "snhbodade@gmail.com"` and `email_verified: false` reading `/students` -> **PERMISSION_DENIED**
3. **PII Blanket Read on `/users` by Contributor**: Verified `Contributor` calling `getDocs(collection(db, "users"))` -> **PERMISSION_DENIED**
4. **Shadow/Ghost Field Injection on Student Create**: Valid student payload plus `"isVerifiedAdmin": true` -> **PERMISSION_DENIED** (`hasOnly` rejects ghost key)
5. **Value Poisoning on Batch Action Update**: Contributor/Counselor updating `filledSeats` with a string `"hacked"` or negative `-5` -> **PERMISSION_DENIED** (`isValidBatch` enforces `int`/`number >= 0`)
6. **Path ID Poisoning**: Creating `/courses/invalid!id$with*2kb...` -> **PERMISSION_DENIED** (`isValidId`)
7. **Orphaned Student Record**: Creating `/students/s-999` referencing nonexistent `courseId: "fake-course"` -> **PERMISSION_DENIED** (`exists()` check)
8. **Orphaned Payment Record**: Creating `/payments/p-999` referencing nonexistent `studentId: "fake-student"` -> **PERMISSION_DENIED** (`exists()` check)
9. **Client Timestamp Forgery**: Creating `/expenses/exp-999` with `createdAt: Timestamp(2020-01-01)` instead of `serverTimestamp()` -> **PERMISSION_DENIED** (`createdAt == request.time`)
10. **Immortal Field Tampering**: Updating `/expenses/exp-1` while mutating `createdByUid` or `createdAt` -> **PERMISSION_DENIED**
11. **Terminal State Mutation**: Non-Admin modifying a `Completed` batch or `Paid` expense status back to `Pending` -> **PERMISSION_DENIED**
12. **Read-Only Management Mutation Attempt**: `Read-Only Management` user attempting to create a student, collect a payment, or delete an expense -> **PERMISSION_DENIED**
