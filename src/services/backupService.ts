import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  Timestamp,
  writeBatch
} from "firebase/firestore";
import { db, handleFirestoreError, OperationType, sanitizeStr } from "../firebase";
import type {
  BackupChunk,
  BackupRecord,
  BackupRestoreMode,
  BackupRestorePreview,
  BackupSnapshotPayload,
  BackupTrigger,
  User
} from "../types";
import {
  BACKUP_COLLECTIONS,
  BACKUP_SCHEMA_VERSION,
  buildBackupSnapshotObject,
  computeRestorePreview,
  deserializeBackupValue,
  formatBackupError,
  reassembleBackupChunks,
  serializeBackupValue,
  splitBackupIntoChunks,
  validateBackupSnapshot,
  type RestoreProgressUpdate
} from "../utils/backupUtils";

export { formatBackupError, type RestoreProgressUpdate };

function makeBackupId(): string {
  const rand = Math.floor(Math.random() * 100000);
  return `bkp-${Date.now()}-${rand}`;
}

function makeBackupAuditId(): string {
  const rand = Math.floor(Math.random() * 100000);
  return `log-${Date.now()}-${rand}`;
}

function assertSuperAdmin(user: User, actionLabel: string): void {
  if (!user || user.role !== "SUPER_ADMIN") {
    throw new Error(`Access denied: Only SUPER_ADMIN can ${actionLabel}.`);
  }
}

async function writeBackupAuditLog(
  actor: User,
  action: "Export" | "Restore" | "Purge",
  description: string
): Promise<void> {
  const id = makeBackupAuditId();
  const uid = actor.uid || actor.id;
  try {
    const wb = writeBatch(db);
    wb.set(doc(db, "auditLogs", id), {
      id,
      userId: uid,
      userEmail: sanitizeStr(actor.email || "", 160),
      userRole: actor.role || "SUPER_ADMIN",
      category: "Settings",
      action,
      description: sanitizeStr(description, 600),
      timestamp: serverTimestamp()
    });
    await wb.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `auditLogs/${id}`);
  }
}

export async function fetchBackupRecords(user: User): Promise<BackupRecord[]> {
  assertSuperAdmin(user, "view cloud backups");
  try {
    const snap = await getDocs(
      query(collection(db, "backups"), orderBy("createdAt", "desc"), limit(60))
    );
    return snap.docs.map((d) => ({
      ...(d.data() as BackupRecord),
      id: d.id
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, "backups");
    return [];
  }
}

export async function createWorkspaceBackup(
  actor: User,
  options: { trigger?: BackupTrigger; notes?: string } = {}
): Promise<{
  record: BackupRecord;
  snapshot: BackupSnapshotPayload;
  serializedJson: string;
}> {
  assertSuperAdmin(actor, "create workspace backups");
  const uid = actor.uid || actor.id;
  const trigger: BackupTrigger = options.trigger || "manual";
  const backupId = makeBackupId();

  const collectionsData: Record<string, Array<{ id: string; data: Record<string, any> }>> = {};

  for (const colName of BACKUP_COLLECTIONS) {
    try {
      const snap = await getDocs(collection(db, colName));
      collectionsData[colName] = snap.docs.map((d) => ({
        id: d.id,
        data: serializeBackupValue(d.data())
      }));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, colName);
    }
  }

  const { snapshot, collectionCounts, totalRecords } = buildBackupSnapshotObject({
    collections: collectionsData,
    trigger,
    createdByUid: uid,
    createdByName: sanitizeStr(actor.name || "Super Admin", 120),
    createdByEmail: actor.email ? sanitizeStr(actor.email, 160) : undefined,
    notes: options.notes ? sanitizeStr(options.notes, 500) : undefined
  });

  const serializedJson = JSON.stringify(snapshot);
  const chunks = splitBackupIntoChunks(backupId, serializedJson);

  const manifestData: Omit<BackupRecord, "createdAt"> & { createdAt: any } = {
    id: backupId,
    trigger,
    createdByUid: uid,
    createdByName: sanitizeStr(actor.name || "Super Admin", 120),
    ...(actor.email ? { createdByEmail: sanitizeStr(actor.email, 160) } : {}),
    createdAt: serverTimestamp(),
    totalRecords,
    totalBytes: serializedJson.length,
    chunkCount: chunks.length,
    checksum: snapshot.checksum,
    collectionCounts,
    ...(options.notes ? { notes: sanitizeStr(options.notes, 500) } : {}),
    version: BACKUP_SCHEMA_VERSION
  };

  // Write manifest + chunks in bounded batches
  const MAX_OPS = 380;
  const writeOps: Array<(wb: ReturnType<typeof writeBatch>) => void> = [
    (wb) => wb.set(doc(db, "backups", backupId), manifestData)
  ];
  for (const ch of chunks) {
    writeOps.push((wb) =>
      wb.set(doc(db, "backups", backupId, "chunks", ch.id), {
        ...ch,
        createdAt: serverTimestamp()
      })
    );
  }

  for (let i = 0; i < writeOps.length; i += MAX_OPS) {
    const slice = writeOps.slice(i, i + MAX_OPS);
    const wb = writeBatch(db);
    for (const apply of slice) apply(wb);
    try {
      await wb.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `backups/${backupId}`);
    }
  }

  await writeBackupAuditLog(
    actor,
    "Export",
    `Created cloud backup snapshot ${backupId} (${trigger}, ${totalRecords} records, ${Math.round(
      serializedJson.length / 1024
    )} KB).`
  );

  return {
    record: {
      ...manifestData,
      createdAt: Timestamp.now()
    },
    snapshot,
    serializedJson
  };
}

export async function loadCloudBackupSnapshot(
  user: User,
  backupId: string
): Promise<BackupSnapshotPayload> {
  assertSuperAdmin(user, "read cloud backup snapshots");
  let chunkDocs: BackupChunk[] = [];
  try {
    const snap = await getDocs(collection(db, "backups", backupId, "chunks"));
    chunkDocs = snap.docs.map((d) => ({
      ...(d.data() as BackupChunk),
      id: d.id
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `backups/${backupId}/chunks`);
  }

  const rawJson = reassembleBackupChunks(chunkDocs);
  const parsed = JSON.parse(rawJson);
  const validation = validateBackupSnapshot(parsed);
  if (!validation.valid || !validation.snapshot) {
    throw new Error(validation.error || "Cloud backup payload failed validation.");
  }
  return validation.snapshot;
}

export async function loadCloudBackupPreview(
  user: User,
  backupId: string
): Promise<{ snapshot: BackupSnapshotPayload; preview: BackupRestorePreview }> {
  const snapshot = await loadCloudBackupSnapshot(user, backupId);
  return {
    snapshot,
    preview: computeRestorePreview(snapshot)
  };
}

export async function deleteCloudBackup(actor: User, backupId: string): Promise<void> {
  assertSuperAdmin(actor, "delete cloud backups");
  try {
    const chunkSnap = await getDocs(collection(db, "backups", backupId, "chunks"));
    const refs = [...chunkSnap.docs.map((d) => d.ref), doc(db, "backups", backupId)];
    const MAX_OPS = 420;
    for (let i = 0; i < refs.length; i += MAX_OPS) {
      const wb = writeBatch(db);
      refs.slice(i, i + MAX_OPS).forEach((r) => wb.delete(r));
      await wb.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `backups/${backupId}`);
  }

  await writeBackupAuditLog(
    actor,
    "Purge",
    `Deleted cloud backup snapshot ${backupId}.`
  );
}

export function triggerJsonDownload(filename: string, jsonText: string): void {
  const blob = new Blob([jsonText], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadBackupAsJson(
  actor: User,
  backupId?: string
): Promise<BackupRecord | null> {
  assertSuperAdmin(actor, "download workspace backups");
  if (backupId) {
    const snapshot = await loadCloudBackupSnapshot(actor, backupId);
    const jsonText = JSON.stringify(snapshot, null, 2);
    const dateTag = (snapshot.exportedAt || new Date().toISOString()).slice(0, 10);
    triggerJsonDownload(`bugspotter-backup-${dateTag}-${backupId}.json`, jsonText);
    return null;
  }

  const created = await createWorkspaceBackup(actor, {
    trigger: "manual",
    notes: "Manual backup & JSON export"
  });
  const dateTag = created.snapshot.exportedAt.slice(0, 10);
  triggerJsonDownload(
    `bugspotter-backup-${dateTag}-${created.record.id}.json`,
    JSON.stringify(created.snapshot, null, 2)
  );
  return created.record;
}

export function parseAndValidateUploadedBackup(jsonText: string): {
  snapshot: BackupSnapshotPayload;
  preview: BackupRestorePreview;
} {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    throw new Error("Invalid JSON file. Please select a valid BugSpotter backup (.json).");
  }
  const result = validateBackupSnapshot(raw);
  if (!result.valid || !result.snapshot) {
    throw new Error(result.error || "Invalid backup snapshot format.");
  }
  return {
    snapshot: result.snapshot,
    preview: computeRestorePreview(result.snapshot)
  };
}

export async function restoreWorkspaceFromBackup(
  actor: User,
  snapshot: BackupSnapshotPayload,
  mode: BackupRestoreMode,
  options?: {
    onProgress?: (progress: RestoreProgressUpdate) => void;
  }
): Promise<{ restoredCount: number; collectionsRestored: number }> {
  assertSuperAdmin(actor, "restore workspace backups");

  const emit = (
    phase: RestoreProgressUpdate["phase"],
    message: string,
    current: number,
    total: number,
    collection?: string
  ) => {
    const safeTotal = Math.max(1, total);
    const percent = Math.min(100, Math.max(0, Math.round((current / safeTotal) * 100)));
    options?.onProgress?.({
      phase,
      message,
      current,
      total: safeTotal,
      collection,
      percent
    });
  };

  emit("validating", "Validating backup snapshot and checksum...", 0, 1);

  const validation = validateBackupSnapshot(snapshot);
  if (!validation.valid || !validation.snapshot) {
    throw new Error(validation.error || "Snapshot validation failed before restore.");
  }

  const orderedCollections: string[] = [
    ...BACKUP_COLLECTIONS.filter((c) => c !== "auditLogs"),
    ...Object.keys(snapshot.collections).filter(
      (c) => !(BACKUP_COLLECTIONS as readonly string[]).includes(c)
    )
  ];

  const nonEmptyWriteCollections = orderedCollections.filter((colName) => {
    const items = snapshot.collections[colName];
    return Array.isArray(items) && items.length > 0;
  });
  const auditItems = snapshot.collections.auditLogs;
  const hasAuditItems = Array.isArray(auditItems) && auditItems.length > 0;
  const colsToClear =
    mode === "replace"
      ? BACKUP_COLLECTIONS.filter((c) => c !== "auditLogs" && c !== "users")
      : [];

  const totalSteps =
    (mode === "replace" ? 1 + colsToClear.length : 0) +
    nonEmptyWriteCollections.length +
    (hasAuditItems ? 1 : 0) +
    1;
  let completedSteps = 0;

  if (mode === "replace") {
    emit(
      "safety_backup",
      "Creating automatic pre-reset safety snapshot before replacing data...",
      completedSteps,
      totalSteps
    );
    // Always create an automatic safety snapshot before destructive replace restore
    await createWorkspaceBackup(actor, {
      trigger: "pre_reset",
      notes: "Automatic safety snapshot prior to Replace Restore"
    });
    completedSteps += 1;

    for (const colName of colsToClear) {
      emit(
        "clearing",
        `Clearing existing "${colName}" records...`,
        completedSteps,
        totalSteps,
        colName
      );
      try {
        const snap = await getDocs(collection(db, colName));
        if (!snap.empty) {
          const MAX_OPS = 420;
          for (let i = 0; i < snap.docs.length; i += MAX_OPS) {
            const wb = writeBatch(db);
            snap.docs.slice(i, i + MAX_OPS).forEach((d) => wb.delete(d.ref));
            await wb.commit();
          }
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, colName);
      }
      completedSteps += 1;
    }
  }

  let restoredCount = 0;
  let collectionsRestored = 0;
  const MAX_WRITES = 400;
  const actorUid = actor.uid || actor.id;

  for (const colName of nonEmptyWriteCollections) {
    const items = snapshot.collections[colName];
    if (!Array.isArray(items) || items.length === 0) continue;
    collectionsRestored += 1;

    emit(
      "restoring",
      `${mode === "replace" ? "Restoring" : "Merging"} "${colName}" (${items.length} record${
        items.length === 1 ? "" : "s"
      })...`,
      completedSteps,
      totalSteps,
      colName
    );

    for (let i = 0; i < items.length; i += MAX_WRITES) {
      const slice = items.slice(i, i + MAX_WRITES);
      const wb = writeBatch(db);
      for (const entry of slice) {
        const rehydrated = deserializeBackupValue<Record<string, any>>(
          entry.data,
          (d) => Timestamp.fromDate(d)
        );
        // Never downgrade or lock out the currently signed-in Super Admin mid-restore
        if (colName === "users" && entry.id === actorUid && rehydrated && typeof rehydrated === "object") {
          rehydrated.role = "SUPER_ADMIN";
          rehydrated.status = "Active";
        }
        wb.set(doc(db, colName, entry.id), rehydrated);
        restoredCount += 1;
      }
      try {
        await wb.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, colName);
      }
    }
    completedSteps += 1;
  }

  // Merge missing auditLogs if any exist in snapshot without overwriting existing ones
  if (hasAuditItems && auditItems) {
    emit(
      "restoring",
      `Merging missing "auditLogs" entries...`,
      completedSteps,
      totalSteps,
      "auditLogs"
    );
    try {
      const existingAuditSnap = await getDocs(collection(db, "auditLogs"));
      const existingAuditIds = new Set(existingAuditSnap.docs.map((d) => d.id));
      const missingAudits = auditItems.filter((a) => !existingAuditIds.has(a.id));
      if (missingAudits.length > 0) {
        collectionsRestored += 1;
        for (let i = 0; i < missingAudits.length; i += MAX_WRITES) {
          const wb = writeBatch(db);
          for (const entry of missingAudits.slice(i, i + MAX_WRITES)) {
            const rehydrated = deserializeBackupValue<Record<string, any>>(
              entry.data,
              (d) => Timestamp.fromDate(d)
            );
            wb.set(doc(db, "auditLogs", entry.id), rehydrated);
            restoredCount += 1;
          }
          await wb.commit();
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, "auditLogs");
    }
    completedSteps += 1;
  }

  emit("audit", "Recording restore event to Audit Logs...", completedSteps, totalSteps, "auditLogs");

  await writeBackupAuditLog(
    actor,
    "Restore",
    `Restored ${restoredCount} records across ${collectionsRestored} collections from backup (${snapshot.exportedAt}) using ${mode.toUpperCase()} mode.`
  );

  emit(
    "completed",
    `Restore completed: ${restoredCount} records restored across ${collectionsRestored} collections.`,
    totalSteps,
    totalSteps
  );

  return { restoredCount, collectionsRestored };
}
