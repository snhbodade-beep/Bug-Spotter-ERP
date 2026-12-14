import type {
  BackupChunk,
  BackupRestorePreview,
  BackupSnapshotPayload,
  BackupTrigger
} from "../types";

export const BACKUP_SCHEMA_VERSION = 1;
export const DEFAULT_MAX_CHUNK_CHARS = 320_000;

/**
 * All workspace collections included in full snapshots (excludes `backups` itself).
 * Ordered cleanly by creation / foreign-reference dependencies for restore.
 */
export const BACKUP_COLLECTIONS = [
  "settings",
  "settingsPublic",
  "rolePermissions",
  "meta",
  "users",
  "courses",
  "courseSyllabi",
  "batches",
  "facultyProfiles",
  "teachers",
  "teacherInvites",
  "students",
  "studentRoster",
  "studentAttendanceSummary",
  "batchAssignments",
  "trainerBatchAssignments",
  "attendance",
  "syllabusProgress",
  "assessments",
  "marks",
  "payments",
  "trainerPayroll",
  "expenses",
  "notifications",
  "notificationRules",
  "notificationTemplates",
  "notificationPreferences",
  "notificationLogs",
  "recycleBinDocuments",
  "exportHistory",
  "auditLogs"
] as const;

export type BackupCollectionName = (typeof BACKUP_COLLECTIONS)[number];

const TIMESTAMP_MARKER = "__bsTimestampIso";

function isTimestampLike(val: unknown): val is { toDate: () => Date } {
  return (
    typeof val === "object" &&
    val !== null &&
    "toDate" in val &&
    typeof (val as { toDate: unknown }).toDate === "function"
  );
}

function isPlainSecondsNano(
  val: unknown
): val is { seconds: number; nanoseconds?: number } {
  return (
    typeof val === "object" &&
    val !== null &&
    "seconds" in val &&
    typeof (val as { seconds: unknown }).seconds === "number"
  );
}

/**
 * Converts Firestore values (including Timestamp instances and Dates) into pure JSON-safe values
 * that preserve timestamp identity across backup export/import.
 */
export function serializeBackupValue(val: unknown): any {
  if (val === null || val === undefined) return val;
  if (val instanceof Date) {
    return { [TIMESTAMP_MARKER]: val.toISOString() };
  }
  if (isTimestampLike(val)) {
    const d = val.toDate();
    return { [TIMESTAMP_MARKER]: d.toISOString() };
  }
  if (isPlainSecondsNano(val) && Object.keys(val).every((k) => k === "seconds" || k === "nanoseconds")) {
    const ms = val.seconds * 1000 + Math.floor((val.nanoseconds || 0) / 1_000_000);
    return { [TIMESTAMP_MARKER]: new Date(ms).toISOString() };
  }
  if (Array.isArray(val)) {
    return val.map((item) => serializeBackupValue(item));
  }
  if (typeof val === "object") {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = serializeBackupValue(v);
      }
    }
    return out;
  }
  return val;
}

/**
 * Rehydrates JSON-serialized backup values, passing marked timestamps through `makeTimestamp(date)`.
 */
export function deserializeBackupValue<T = any>(
  val: unknown,
  makeTimestamp: (date: Date) => any
): T {
  if (val === null || val === undefined) return val as T;
  if (Array.isArray(val)) {
    return val.map((item) => deserializeBackupValue(item, makeTimestamp)) as unknown as T;
  }
  if (typeof val === "object") {
    const record = val as Record<string, unknown>;
    if (
      typeof record[TIMESTAMP_MARKER] === "string" &&
      Object.keys(record).length === 1
    ) {
      const parsed = new Date(record[TIMESTAMP_MARKER] as string);
      if (!Number.isNaN(parsed.getTime())) {
        return makeTimestamp(parsed);
      }
      return makeTimestamp(new Date()) as T;
    }
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(record)) {
      if (v !== undefined) {
        out[k] = deserializeBackupValue(v, makeTimestamp);
      }
    }
    return out as T;
  }
  return val as T;
}

/**
 * Deterministic canonical JSON stringification for checksum computation across environments.
 */
function canonicalizeForHash(collections: BackupSnapshotPayload["collections"]): string {
  const ordered: Record<string, Array<{ id: string; data: Record<string, any> }>> = {};
  for (const name of Object.keys(collections).sort()) {
    const items = Array.isArray(collections[name]) ? collections[name] : [];
    ordered[name] = [...items]
      .sort((a, b) => String(a.id).localeCompare(String(b.id)))
      .map((item) => ({
        id: item.id,
        data: sortObjectKeysDeep(item.data)
      }));
  }
  return JSON.stringify(ordered);
}

function sortObjectKeysDeep(obj: unknown): any {
  if (obj === null || typeof obj !== "object") return obj;
  if (Array.isArray(obj)) return obj.map(sortObjectKeysDeep);
  const sorted: Record<string, any> = {};
  for (const k of Object.keys(obj as Record<string, unknown>).sort()) {
    sorted[k] = sortObjectKeysDeep((obj as Record<string, unknown>)[k]);
  }
  return sorted;
}

/**
 * Computes a deterministic 64-bit hex digest (dual FNV-1a) over the canonicalized collections payload.
 */
export function computeSnapshotChecksum(
  collections: BackupSnapshotPayload["collections"]
): string {
  const canonical = canonicalizeForHash(collections);
  let h1 = 0x811c9dc5;
  let h2 = 0x84222325;
  for (let i = 0; i < canonical.length; i++) {
    const code = canonical.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= (code + (i & 0xff)) & 0xffff;
    h2 = Math.imul(h2, 0x01000193);
  }
  const p1 = (h1 >>> 0).toString(16).padStart(8, "0");
  const p2 = (h2 >>> 0).toString(16).padStart(8, "0");
  return `fnv-${p1}${p2}-${canonical.length.toString(16)}`;
}

export function buildBackupSnapshotObject(params: {
  collections: BackupSnapshotPayload["collections"];
  trigger: BackupTrigger;
  createdByUid: string;
  createdByName: string;
  createdByEmail?: string;
  notes?: string;
  exportedAt?: string;
}): {
  snapshot: BackupSnapshotPayload;
  collectionCounts: Record<string, number>;
  totalRecords: number;
} {
  const collectionCounts: Record<string, number> = {};
  let totalRecords = 0;
  for (const name of Object.keys(params.collections)) {
    const count = Array.isArray(params.collections[name])
      ? params.collections[name].length
      : 0;
    collectionCounts[name] = count;
    totalRecords += count;
  }
  const checksum = computeSnapshotChecksum(params.collections);
  const snapshot: BackupSnapshotPayload = {
    version: BACKUP_SCHEMA_VERSION,
    exportedAt: params.exportedAt || new Date().toISOString(),
    trigger: params.trigger,
    createdByUid: params.createdByUid,
    createdByName: params.createdByName,
    ...(params.createdByEmail ? { createdByEmail: params.createdByEmail } : {}),
    ...(params.notes ? { notes: params.notes } : {}),
    checksum,
    collections: params.collections
  };
  return { snapshot, collectionCounts, totalRecords };
}

/**
 * Splits serialized JSON into bounded chunks safely below Firestore's 1 MiB document size limit.
 */
export function splitBackupIntoChunks(
  backupId: string,
  serializedJson: string,
  maxChunkChars: number = DEFAULT_MAX_CHUNK_CHARS
): Array<Omit<BackupChunk, "createdAt">> {
  const safeMax = Math.max(1024, Math.min(400_000, maxChunkChars));
  const chunksRaw: string[] = [];
  if (serializedJson.length === 0) {
    chunksRaw.push("{}");
  } else {
    for (let offset = 0; offset < serializedJson.length; offset += safeMax) {
      chunksRaw.push(serializedJson.slice(offset, offset + safeMax));
    }
  }
  const totalChunks = chunksRaw.length;
  return chunksRaw.map((payload, index) => ({
    id: `chunk-${String(index).padStart(4, "0")}`,
    backupId,
    index,
    totalChunks,
    payload,
    byteLength: payload.length
  }));
}

export function reassembleBackupChunks(
  chunks: Array<Pick<BackupChunk, "index" | "totalChunks" | "payload">>
): string {
  if (!Array.isArray(chunks) || chunks.length === 0) {
    throw new Error("Backup contains no data chunks.");
  }
  const ordered = [...chunks].sort((a, b) => a.index - b.index);
  const expectedTotal = ordered[0].totalChunks;
  if (ordered.length !== expectedTotal) {
    throw new Error(
      `Backup is incomplete: expected ${expectedTotal} chunks, found ${ordered.length}.`
    );
  }
  for (let i = 0; i < ordered.length; i++) {
    if (ordered[i].index !== i) {
      throw new Error(`Backup chunk sequence gap at index ${i}.`);
    }
  }
  return ordered.map((c) => c.payload).join("");
}

export function validateBackupSnapshot(
  raw: unknown
): { valid: boolean; error?: string; snapshot?: BackupSnapshotPayload; checksumValid: boolean } {
  if (!raw || typeof raw !== "object") {
    return { valid: false, error: "Backup file is not a valid JSON object.", checksumValid: false };
  }
  const obj = raw as Partial<BackupSnapshotPayload>;
  if (typeof obj.version !== "number" || obj.version < 1) {
    return { valid: false, error: "Missing or unsupported backup schema version.", checksumValid: false };
  }
  if (!obj.collections || typeof obj.collections !== "object" || Array.isArray(obj.collections)) {
    return { valid: false, error: "Backup file is missing the collections payload.", checksumValid: false };
  }
  for (const [colName, docs] of Object.entries(obj.collections)) {
    if (!Array.isArray(docs)) {
      return { valid: false, error: `Collection "${colName}" is not an array.`, checksumValid: false };
    }
    for (const item of docs) {
      if (!item || typeof item !== "object" || typeof item.id !== "string" || !item.id.trim() || !item.data || typeof item.data !== "object") {
        return {
          valid: false,
          error: `Collection "${colName}" contains a malformed document record.`,
          checksumValid: false
        };
      }
    }
  }
  const recomputed = computeSnapshotChecksum(obj.collections);
  const checksumValid = !obj.checksum || obj.checksum === recomputed;
  if (!checksumValid) {
    return {
      valid: false,
      error: "Checksum verification failed. The backup file appears corrupted or modified.",
      checksumValid: false
    };
  }
  return {
    valid: true,
    checksumValid,
    snapshot: {
      version: obj.version,
      exportedAt: obj.exportedAt || new Date().toISOString(),
      trigger: (obj.trigger as BackupTrigger) || "import",
      createdByUid: String(obj.createdByUid || "imported"),
      createdByName: String(obj.createdByName || "Imported Backup"),
      ...(obj.createdByEmail ? { createdByEmail: String(obj.createdByEmail) } : {}),
      ...(obj.notes ? { notes: String(obj.notes) } : {}),
      checksum: obj.checksum || recomputed,
      collections: obj.collections
    }
  };
}

export function computeRestorePreview(
  snapshot: BackupSnapshotPayload
): BackupRestorePreview {
  const collectionCounts: Array<{ collection: string; count: number }> = [];
  let totalRecords = 0;
  for (const colName of BACKUP_COLLECTIONS) {
    const arr = snapshot.collections[colName];
    const count = Array.isArray(arr) ? arr.length : 0;
    if (count > 0) {
      collectionCounts.push({ collection: colName, count });
      totalRecords += count;
    }
  }
  // Include any custom/extra collections present in snapshot
  for (const colName of Object.keys(snapshot.collections)) {
    if (!(BACKUP_COLLECTIONS as readonly string[]).includes(colName)) {
      const count = Array.isArray(snapshot.collections[colName])
        ? snapshot.collections[colName].length
        : 0;
      if (count > 0) {
        collectionCounts.push({ collection: colName, count });
        totalRecords += count;
      }
    }
  }
  const expectedChecksum = computeSnapshotChecksum(snapshot.collections);
  return {
    version: snapshot.version,
    exportedAt: snapshot.exportedAt,
    trigger: snapshot.trigger,
    createdByName: snapshot.createdByName,
    notes: snapshot.notes,
    checksumValid: !snapshot.checksum || snapshot.checksum === expectedChecksum,
    checksum: snapshot.checksum || expectedChecksum,
    totalRecords,
    collectionCounts
  };
}

export interface RestoreProgressUpdate {
  phase: "validating" | "safety_backup" | "clearing" | "restoring" | "audit" | "completed";
  message: string;
  current: number;
  total: number;
  collection?: string;
  percent: number;
}

export function formatBackupError(
  err: unknown,
  fallbackMessage = "Backup or restore operation failed."
): string {
  const rawStr =
    err instanceof Error
      ? err.message
      : typeof err === "string"
      ? err
      : (err as any)?.message
      ? String((err as any).message)
      : "";
  const code = String((err as any)?.code || "");

  let parsed: {
    error?: string;
    operationType?: string;
    path?: string | null;
    authInfo?: { email?: string | null; userId?: string | null };
  } | null = null;

  const trimmed = rawStr.trim();
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      const candidate = JSON.parse(trimmed);
      if (candidate && typeof candidate === "object") {
        parsed = candidate;
      }
    } catch {
      parsed = null;
    }
  }

  const innerError = parsed?.error ? String(parsed.error) : rawStr;
  const pathLabel = parsed?.path ? String(parsed.path) : "";
  const opType = parsed?.operationType ? String(parsed.operationType) : "";
  const authEmail = parsed?.authInfo?.email ? String(parsed.authInfo.email) : "";

  const isPermissionError =
    code === "permission-denied" ||
    /missing or insufficient permissions|permission[- ]denied|insufficient permissions/i.test(
      innerError
    );

  if (isPermissionError) {
    const opVerb =
      opType === "list" || opType === "get"
        ? "read"
        : opType === "delete"
        ? "clear/delete"
        : opType === "create" || opType === "update" || opType === "write"
        ? "write"
        : "access";
    const targetPhrase = pathLabel
      ? ` while trying to ${opVerb} "${pathLabel}"`
      : opType
      ? ` during a ${opVerb} operation`
      : "";
    const accountPhrase = authEmail ? ` for account ${authEmail}` : "";
    return `Permission denied${targetPhrase}${accountPhrase}. Confirm your profile has role SUPER_ADMIN and status Active, refresh your sign-in session, and ensure the latest Firestore security rules are deployed.`;
  }

  if (parsed && innerError) {
    return pathLabel ? `${innerError} (${pathLabel})` : innerError;
  }

  return innerError || fallbackMessage;
}

