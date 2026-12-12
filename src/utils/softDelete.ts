import {
  deleteField,
  getDocs,
  serverTimestamp,
  Timestamp,
  type Query
} from "firebase/firestore";
import type { User } from "../types";

export const DEFAULT_RETENTION_DAYS = 90;

export const FINANCIAL_DELETE_BLOCK_MESSAGE =
  "Financial records cannot be deleted. Use cancel/refund instead.";

export const FINANCIAL_COLLECTIONS = new Set([
  "payments",
  "trainerPayroll",
  "expenses"
]);

/**
 * Treats missing `isDeleted` as `false` for backward compatibility with existing documents.
 */
export function isRecordDeleted(record: unknown): boolean {
  return Boolean(
    record &&
      typeof record === "object" &&
      (record as { isDeleted?: unknown }).isDeleted === true
  );
}

/**
 * Returns true if the record exists and is NOT soft-deleted (`isDeleted !== true`).
 */
export function isRecordActive<T extends object>(
  record: T | null | undefined
): record is T {
  return Boolean(record) && (record as { isDeleted?: unknown }).isDeleted !== true;
}

/**
 * Centralized shared list/search/report/dropdown filter:
 * excludes all soft-deleted (`isDeleted: true`) records while keeping legacy records
 * where `isDeleted` is undefined or `false`.
 */
export function filterActiveRecords<T extends object>(
  records: readonly T[] | null | undefined
): T[] {
  if (!Array.isArray(records)) return [];
  return records.filter((item) => isRecordActive(item));
}

/**
 * Extracts only soft-deleted records (`isDeleted === true`).
 */
export function filterDeletedRecords<T extends object>(
  records: readonly T[] | null | undefined
): T[] {
  if (!Array.isArray(records)) return [];
  return records.filter((item) => isRecordDeleted(item));
}

/**
 * Partitions a list into active and soft-deleted buckets in a single pass.
 */
export function partitionActiveAndDeleted<T extends object>(
  records: readonly T[] | null | undefined
): { active: T[]; deleted: T[] } {
  const active: T[] = [];
  const deleted: T[] = [];
  if (!Array.isArray(records)) return { active, deleted };
  for (const item of records) {
    if (isRecordDeleted(item)) {
      deleted.push(item);
    } else if (item) {
      active.push(item);
    }
  }
  return { active, deleted };
}

/**
 * Shared Firestore query helper that executes a Firestore Query and centrally
 * excludes `isDeleted === true` records while returning soft-deleted docs separately if needed.
 * Note: Client-side filtering guarantees legacy docs lacking `isDeleted` are never dropped.
 */
export async function fetchActiveDocs<
  T extends object = { id: string; isDeleted?: unknown; [key: string]: any }
>(
  qRef: Query,
  mapDoc?: (id: string, data: Record<string, any>) => T
): Promise<{ active: T[]; deleted: T[]; all: T[] }> {
  const snap = await getDocs(qRef);
  const all: T[] = snap.docs.map((d) => {
    const raw = d.data() as Record<string, any>;
    return mapDoc ? mapDoc(d.id, raw) : ({ ...raw, id: d.id } as T);
  });
  const { active, deleted } = partitionActiveAndDeleted(all);
  return { active, deleted, all };
}

export function clampRetentionDays(days?: number | null): number {
  const numeric = Number(days);
  if (!Number.isFinite(numeric) || numeric < 1) return DEFAULT_RETENTION_DAYS;
  return Math.min(3650, Math.max(1, Math.round(numeric)));
}

export function computeExpiresAtDate(
  retentionDays = DEFAULT_RETENTION_DAYS,
  fromDate = new Date()
): Date {
  const days = clampRetentionDays(retentionDays);
  return new Date(fromDate.getTime() + days * 24 * 60 * 60 * 1000);
}

export function assertCollectionDeletable(collectionName: string): void {
  if (FINANCIAL_COLLECTIONS.has(collectionName)) {
    throw new Error(FINANCIAL_DELETE_BLOCK_MESSAGE);
  }
}

export function createDeleteBatchId(): string {
  const rand = Math.floor(Math.random() * 100000);
  return `delb-${Date.now()}-${rand}`;
}

export interface SoftDeletePayloadOptions {
  originalCollection: string;
  reason?: string;
  retentionDays?: number;
  deleteBatchId?: string;
  includeUpdatedAt?: boolean;
}

/**
 * Builds the canonical Firestore soft-delete field payload for any record.
 */
export function buildSoftDeleteFields(
  actor: Pick<User, "id" | "uid" | "name" | "email" | "role">,
  options: SoftDeletePayloadOptions
): Record<string, any> {
  const actorUid = String(actor.uid || actor.id || "").trim();
  const expiresAtDate = computeExpiresAtDate(options.retentionDays);
  const payload: Record<string, any> = {
    isDeleted: true,
    deletedAt: serverTimestamp(),
    deletedBy: actorUid,
    deletedByName: String(actor.name || "Administrator").trim().slice(0, 120),
    deletedByEmail: String(actor.email || "").trim().slice(0, 160),
    deletedByRole: String(actor.role || "ADMIN"),
    expiresAt: Timestamp.fromDate(expiresAtDate),
    originalCollection: options.originalCollection,
    deleteBatchId: options.deleteBatchId || createDeleteBatchId()
  };
  if (options.includeUpdatedAt !== false) {
    payload.updatedAt = serverTimestamp();
  }
  const cleanReason = String(options.reason || "").trim().slice(0, 500);
  if (cleanReason) {
    payload.deleteReason = cleanReason;
  }
  return payload;
}

/**
 * Builds the canonical Firestore restore field payload, clearing soft-delete fields
 * and logging restoredAt / restoredBy.
 */
export function buildRestoreFields(
  actor: Pick<User, "id" | "uid" | "name">,
  options: { includeUpdatedAt?: boolean } = {}
): Record<string, any> {
  const actorUid = String(actor.uid || actor.id || "").trim();
  const payload: Record<string, any> = {
    isDeleted: false,
    deletedAt: deleteField(),
    deletedBy: deleteField(),
    deletedByName: deleteField(),
    deletedByEmail: deleteField(),
    deletedByRole: deleteField(),
    deleteReason: deleteField(),
    expiresAt: deleteField(),
    originalCollection: deleteField(),
    deleteBatchId: deleteField(),
    restoredAt: serverTimestamp(),
    restoredBy: actorUid,
    restoredByName: String(actor.name || "Administrator").trim().slice(0, 120)
  };
  if (options.includeUpdatedAt !== false) {
    payload.updatedAt = serverTimestamp();
  }
  return payload;
}

export const PURGEABLE_COLLECTIONS = [
  "students",
  "studentRoster",
  "courses",
  "courseSyllabi",
  "batches",
  "facultyProfiles",
  "trainerBatchAssignments",
  "teachers",
  "teacherInvites",
  "batchAssignments",
  "studentAttendanceSummary",
  "recycleBinDocuments",
  "notifications",
  "users"
] as const;

export function coerceToDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === "object" && value !== null) {
    if ("toDate" in value && typeof (value as { toDate: () => Date }).toDate === "function") {
      const d = (value as { toDate: () => Date }).toDate();
      return Number.isNaN(d.getTime()) ? null : d;
    }
    if ("seconds" in value && typeof (value as { seconds: unknown }).seconds === "number") {
      const d = new Date((value as { seconds: number }).seconds * 1000);
      return Number.isNaN(d.getTime()) ? null : d;
    }
  }
  if (typeof value === "string" || typeof value === "number") {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

export function computeDaysRemaining(
  expiresAt: unknown,
  now: Date = new Date()
): number | null {
  const exp = coerceToDate(expiresAt);
  if (!exp) return null;
  const diffMs = exp.getTime() - now.getTime();
  return Math.max(0, Math.ceil(diffMs / (24 * 60 * 60 * 1000)));
}

export function isExpiredForPurge(
  expiresAt: unknown,
  now: Date = new Date()
): boolean {
  const exp = coerceToDate(expiresAt);
  if (!exp) return false;
  return exp.getTime() <= now.getTime();
}

export function buildTeacherRestoreFields(
  actor: Pick<User, "id" | "uid" | "name">,
  assignedBatchIds: string[] = []
): Record<string, any> {
  return {
    ...buildRestoreFields(actor),
    active: true,
    assignedBatchIds
  };
}

export function buildUserRestoreFields(
  actor: Pick<User, "id" | "uid" | "name">,
  status: "active" | "disabled" | "pending" | "rejected" = "active"
): Record<string, any> {
  return {
    ...buildRestoreFields(actor, { includeUpdatedAt: false }),
    status
  };
}

