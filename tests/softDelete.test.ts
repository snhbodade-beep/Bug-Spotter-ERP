import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  assertCollectionDeletable,
  clampRetentionDays,
  computeExpiresAtDate,
  DEFAULT_RETENTION_DAYS,
  filterActiveRecords,
  filterDeletedRecords,
  FINANCIAL_DELETE_BLOCK_MESSAGE,
  isRecordActive,
  isRecordDeleted,
  partitionActiveAndDeleted
} from "../src/utils/softDelete.ts";

describe("Soft Delete Utilities (softDelete.ts)", () => {
  it("treats missing or false isDeleted as active, and only isDeleted === true as deleted", () => {
    assert.equal(isRecordDeleted(undefined), false);
    assert.equal(isRecordDeleted(null), false);
    assert.equal(isRecordDeleted({}), false);
    assert.equal(isRecordDeleted({ isDeleted: false }), false);
    assert.equal(isRecordDeleted({ isDeleted: true }), true);

    assert.equal(isRecordActive(undefined), false);
    assert.equal(isRecordActive(null), false);
    assert.equal(isRecordActive({}), true);
    assert.equal(isRecordActive({ isDeleted: false }), true);
    assert.equal(isRecordActive({ isDeleted: true }), false);
  });

  it("filters active and deleted records while keeping legacy records without isDeleted", () => {
    const records = [
      { id: "legacy_1", name: "Legacy Student" },
      { id: "active_2", name: "Restored Student", isDeleted: false },
      { id: "deleted_3", name: "Deleted Student", isDeleted: true }
    ];

    const active = filterActiveRecords(records);
    assert.deepEqual(
      active.map((r) => r.id),
      ["legacy_1", "active_2"]
    );

    const deleted = filterDeletedRecords(records);
    assert.deepEqual(
      deleted.map((r) => r.id),
      ["deleted_3"]
    );

    const partitioned = partitionActiveAndDeleted(records);
    assert.deepEqual(
      partitioned.active.map((r) => r.id),
      ["legacy_1", "active_2"]
    );
    assert.deepEqual(
      partitioned.deleted.map((r) => r.id),
      ["deleted_3"]
    );
  });

  it("computes expiry timestamps using clamped retention days (default 90 days)", () => {
    assert.equal(clampRetentionDays(undefined), DEFAULT_RETENTION_DAYS);
    assert.equal(clampRetentionDays(0), DEFAULT_RETENTION_DAYS);
    assert.equal(clampRetentionDays(-5), DEFAULT_RETENTION_DAYS);
    assert.equal(clampRetentionDays(30), 30);
    assert.equal(clampRetentionDays(5000), 3650);

    const anchor = new Date("2026-01-01T00:00:00.000Z");
    const expiresDefault = computeExpiresAtDate(undefined, anchor);
    assert.equal(expiresDefault.getTime() - anchor.getTime(), 90 * 24 * 60 * 60 * 1000);

    const expires30 = computeExpiresAtDate(30, anchor);
    assert.equal(expires30.getTime() - anchor.getTime(), 30 * 24 * 60 * 60 * 1000);
  });

  it("blocks deletion of financial collections with the exact required message", () => {
    for (const col of ["payments", "trainerPayroll", "expenses"]) {
      assert.throws(
        () => assertCollectionDeletable(col),
        (err: unknown) => err instanceof Error && err.message === FINANCIAL_DELETE_BLOCK_MESSAGE
      );
    }

    for (const col of ["students", "courses", "batches", "facultyProfiles", "users", "studentAttendanceSummary"]) {
      assert.doesNotThrow(() => assertCollectionDeletable(col));
    }
  });
});
