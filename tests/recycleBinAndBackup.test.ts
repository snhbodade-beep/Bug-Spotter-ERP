import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  assertCollectionDeletable,
  buildRestoreFields,
  buildTeacherRestoreFields,
  buildUserRestoreFields,
  computeDaysRemaining,
  isExpiredForPurge
} from "../src/utils/softDelete.ts";
import {
  BACKUP_COLLECTIONS,
  buildBackupSnapshotObject,
  computeRestorePreview,
  computeSnapshotChecksum,
  deserializeBackupValue,
  formatBackupError,
  reassembleBackupChunks,
  serializeBackupValue,
  splitBackupIntoChunks,
  validateBackupSnapshot
} from "../src/utils/backupUtils.ts";
import {
  ALLOWED_TABS_BY_ROLE,
  canAccessRecycleBin,
  canAccessTab,
  canDeleteRecord,
  canEditRecord,
  canManageBackups,
  canPurgeRecycleBin,
  TEACHER_ROUTE_TABS
} from "../src/utils/rbac.ts";
import type { User } from "../src/types.ts";

describe("Recycle Bin Retention, Restore Payloads & Financial Guards", () => {
  it("computes daysRemaining and expiration accurately", () => {
    const now = new Date("2026-06-15T12:00:00.000Z");
    const future = new Date("2026-06-22T12:00:00.000Z");
    const past = new Date("2026-06-14T12:00:00.000Z");

    assert.equal(computeDaysRemaining(future, now), 7);
    assert.equal(computeDaysRemaining(past, now), 0);
    assert.equal(computeDaysRemaining(null, now), null);

    assert.equal(isExpiredForPurge(future, now), false);
    assert.equal(isExpiredForPurge(past, now), true);
    assert.equal(isExpiredForPurge(now, now), true);
    assert.equal(isExpiredForPurge(undefined, now), false);
  });

  it("blocks permanent deletion of financial collections while allowing non-financial collections", () => {
    assert.throws(() => assertCollectionDeletable("payments"), /Financial records cannot be deleted/);
    assert.throws(() => assertCollectionDeletable("trainerPayroll"), /Financial records cannot be deleted/);
    assert.throws(() => assertCollectionDeletable("expenses"), /Financial records cannot be deleted/);

    assert.doesNotThrow(() => assertCollectionDeletable("students"));
    assert.doesNotThrow(() => assertCollectionDeletable("courses"));
    assert.doesNotThrow(() => assertCollectionDeletable("teachers"));
  });

  it("builds valid restore fields for generic records, teachers, and users", () => {
    const actor = { id: "u-sa", uid: "u-sa", name: "Super Admin" };
    const base = buildRestoreFields(actor);
    assert.equal(base.isDeleted, false);
    assert.equal(base.restoredBy, "u-sa");
    assert.equal(base.restoredByName, "Super Admin");

    const teacherRestore = buildTeacherRestoreFields(actor, ["b1", "b2"]);
    assert.equal(teacherRestore.isDeleted, false);
    assert.equal(teacherRestore.active, true);
    assert.deepEqual(teacherRestore.assignedBatchIds, ["b1", "b2"]);

    const userRestore = buildUserRestoreFields(actor, "active");
    assert.equal(userRestore.isDeleted, false);
    assert.equal(userRestore.status, "active");
  });
});

describe("Backup Serialization, Checksums, Chunking & Restore Preview", () => {
  it("losslessly serializes and rehydrates Date and Firestore-like Timestamp objects", () => {
    const sampleDate = new Date("2026-03-10T09:30:00.000Z");
    const fakeFsTimestamp = { toDate: () => new Date("2026-04-01T00:00:00.000Z") };
    const plainSeconds = { seconds: 1775001600, nanoseconds: 0 };

    const encoded = serializeBackupValue({
      name: "QA Student",
      createdAt: sampleDate,
      updatedAt: fakeFsTimestamp,
      expiresAt: plainSeconds,
      nested: [{ ts: sampleDate }]
    });

    assert.deepEqual(encoded.createdAt, { __bsTimestampIso: "2026-03-10T09:30:00.000Z" });
    assert.deepEqual(encoded.updatedAt, { __bsTimestampIso: "2026-04-01T00:00:00.000Z" });
    assert.equal(typeof encoded.expiresAt.__bsTimestampIso, "string");

    const rehydrated = deserializeBackupValue(encoded, (d) => ({ rehydratedIso: d.toISOString() }));
    assert.deepEqual(rehydrated.createdAt, { rehydratedIso: "2026-03-10T09:30:00.000Z" });
    assert.deepEqual(rehydrated.nested[0].ts, { rehydratedIso: "2026-03-10T09:30:00.000Z" });
  });

  it("computes deterministic checksums independent of key order and detects tampering", () => {
    const colA = {
      students: [{ id: "s1", data: { name: "Alice", age: 21 } }],
      batches: [{ id: "b1", data: { title: "Morning" } }]
    };
    const colB = {
      batches: [{ id: "b1", data: { title: "Morning" } }],
      students: [{ id: "s1", data: { age: 21, name: "Alice" } }]
    };

    const hA = computeSnapshotChecksum(colA);
    const hB = computeSnapshotChecksum(colB);
    assert.equal(hA, hB);

    const { snapshot } = buildBackupSnapshotObject({
      collections: colA,
      trigger: "manual",
      createdByUid: "sa-1",
      createdByName: "Super Admin"
    });
    assert.equal(validateBackupSnapshot(snapshot).valid, true);

    const tampered = structuredClone(snapshot);
    tampered.collections.students[0].data.name = "Mallory";
    const tamperedCheck = validateBackupSnapshot(tampered);
    assert.equal(tamperedCheck.valid, false);
    assert.equal(tamperedCheck.checksumValid, false);
  });

  it("splits large JSON payloads into bounded chunks and rejects missing chunks", () => {
    const bigPayload = JSON.stringify({ data: "X".repeat(5500) });
    const chunks = splitBackupIntoChunks("bkp-test", bigPayload, 1024);
    assert.ok(chunks.length >= 5);
    assert.equal(reassembleBackupChunks([...chunks].reverse()), bigPayload);

    assert.throws(
      () => reassembleBackupChunks(chunks.slice(0, chunks.length - 1)),
      /Backup is incomplete/
    );
  });

  it("computes restore preview across standard and custom collections excluding backups", () => {
    assert.equal((BACKUP_COLLECTIONS as readonly string[]).includes("backups"), false);

    const { snapshot } = buildBackupSnapshotObject({
      collections: {
        students: [
          { id: "s1", data: { name: "A" } },
          { id: "s2", data: { name: "B" } }
        ],
        courses: [{ id: "c1", data: { name: "QA" } }],
        customArchive: [{ id: "x1", data: { ok: true } }]
      },
      trigger: "scheduled",
      createdByUid: "system",
      createdByName: "Scheduler"
    });

    const preview = computeRestorePreview(snapshot);
    assert.equal(preview.checksumValid, true);
    assert.equal(preview.totalRecords, 4);
    assert.equal(preview.collectionCounts.length, 3);
  });
});

describe("Unrestricted SUPER_ADMIN Access vs Strict Role Isolation", () => {
  const superAdmin: User = {
    id: "sa-uid",
    uid: "sa-uid",
    name: "Root Super Admin",
    email: "superadmin@bugspotter.in",
    role: "SUPER_ADMIN",
    status: "active",
    authProvider: "password",
    createdAt: "2026-01-01T00:00:00.000Z"
  };

  const admin: User = {
    ...superAdmin,
    id: "adm-uid",
    uid: "adm-uid",
    role: "ADMIN"
  };

  const contributor: User = {
    ...superAdmin,
    id: "con-uid",
    uid: "con-uid",
    role: "CONTRIBUTOR"
  };

  it("grants SUPER_ADMIN access to every ERP, Recycle Bin, Backup, and Teacher route/feature", () => {
    for (const tab of [
      ...ALLOWED_TABS_BY_ROLE.SUPER_ADMIN,
      ...TEACHER_ROUTE_TABS,
      "recycle-bin",
      "backup",
      "any-future-route"
    ]) {
      assert.equal(canAccessTab(superAdmin.role, tab), true);
    }
    assert.equal(canAccessRecycleBin(superAdmin.role), true);
    assert.equal(canPurgeRecycleBin(superAdmin.role), true);
    assert.equal(canManageBackups(superAdmin.role), true);
    assert.equal(canEditRecord(superAdmin, { createdByUid: "someone-else" }), true);
    assert.equal(canDeleteRecord(superAdmin, { createdByUid: "someone-else" }), true);
  });

  it("keeps ADMIN able to recover from Recycle Bin while blocking Purge & Backups", () => {
    assert.equal(canAccessRecycleBin(admin.role), true);
    assert.equal(canPurgeRecycleBin(admin.role), false);
    assert.equal(canManageBackups(admin.role), false);
    assert.equal(canAccessTab(admin.role, "backup"), false);
  });

  it("restricts CONTRIBUTOR from Recycle Bin, Backups, and editing others records", () => {
    assert.equal(canAccessRecycleBin(contributor.role), false);
    assert.equal(canPurgeRecycleBin(contributor.role), false);
    assert.equal(canManageBackups(contributor.role), false);
    assert.equal(canEditRecord(contributor, { createdByUid: "someone-else" }), false);
    assert.equal(canEditRecord(contributor, { createdByUid: contributor.uid }), true);
  });

  it("formats Firestore permission errors into friendly actionable messages", () => {
    const jsonErr = new Error(
      JSON.stringify({
        error: "Missing or insufficient permissions.",
        operationType: "write",
        path: "rolePermissions",
        authInfo: { email: "ashwa052@gmail.com" }
      })
    );
    const friendly = formatBackupError(jsonErr);
    assert.match(friendly, /Permission denied while trying to write "rolePermissions" for account ashwa052@gmail\.com/i);
    assert.match(friendly, /SUPER_ADMIN/);
    assert.doesNotMatch(friendly, /"operationType"/);

    const codeErr = Object.assign(new Error("Missing or insufficient permissions."), {
      code: "permission-denied"
    });
    assert.match(formatBackupError(codeErr), /Permission denied/i);

    const nonPermJson = new Error(
      JSON.stringify({
        error: "Quota exceeded",
        operationType: "write",
        path: "backups/bkp-1"
      })
    );
    assert.equal(formatBackupError(nonPermJson), "Quota exceeded (backups/bkp-1)");

    assert.equal(formatBackupError(new Error("Checksum verification failed.")), "Checksum verification failed.");
    assert.equal(formatBackupError(null, "Fallback message"), "Fallback message");
  });
});
