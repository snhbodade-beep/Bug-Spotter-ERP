import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  CloudUpload,
  Database,
  Download,
  FileJson,
  HardDriveDownload,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X
} from "lucide-react";
import {
  BackupRecord,
  BackupRestoreMode,
  BackupRestorePreview,
  BackupSnapshotPayload,
  User
} from "../types";
import {
  createWorkspaceBackup,
  deleteCloudBackup,
  downloadBackupAsJson,
  fetchBackupRecords,
  formatBackupError,
  loadCloudBackupPreview,
  parseAndValidateUploadedBackup,
  restoreWorkspaceFromBackup,
  type RestoreProgressUpdate
} from "../services/backupService";
import { canManageBackups, formatTimestampReadable } from "../utils/rbac";

interface BackupRestorePanelProps {
  currentUser: User;
  onWorkspaceRestored?: () => Promise<void> | void;
}

const PHASE_LABELS: Record<RestoreProgressUpdate["phase"], string> = {
  validating: "Validating Snapshot",
  safety_backup: "Creating Safety Backup",
  clearing: "Clearing Workspace Data",
  restoring: "Restoring Collections",
  audit: "Recording Audit Trail",
  completed: "Completed"
};

export default function BackupRestorePanel({
  currentUser,
  onWorkspaceRestored
}: BackupRestorePanelProps) {
  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [backupNotes, setBackupNotes] = useState("");
  const [notice, setNotice] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  const [restoreTarget, setRestoreTarget] = useState<{
    sourceLabel: string;
    snapshot: BackupSnapshotPayload;
    preview: BackupRestorePreview;
  } | null>(null);
  const [restoreMode, setRestoreMode] = useState<BackupRestoreMode>("merge");
  const [replaceConfirmText, setReplaceConfirmText] = useState("");
  const [restoreProgress, setRestoreProgress] = useState<RestoreProgressUpdate | null>(null);
  const [restoreError, setRestoreError] = useState("");
  const [restoreResult, setRestoreResult] = useState<{
    mode: BackupRestoreMode;
    restoredCount: number;
    collectionsRestored: number;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const canManage = canManageBackups(currentUser?.role);

  const closeRestoreModal = () => {
    if (busyAction === "execute-restore") return;
    setRestoreTarget(null);
    setRestoreProgress(null);
    setRestoreError("");
    setRestoreResult(null);
    setReplaceConfirmText("");
  };

  const loadBackups = useCallback(async () => {
    if (!canManage) return;
    setLoading(true);
    setErrorMsg("");
    try {
      const list = await fetchBackupRecords(currentUser);
      setBackups(list);
    } catch (err: any) {
      setErrorMsg(formatBackupError(err, "Failed to load cloud backup history."));
    } finally {
      setLoading(false);
    }
  }, [canManage, currentUser]);

  useEffect(() => {
    loadBackups();
  }, [loadBackups]);

  const handleCreateCloudBackup = async (alsoDownload: boolean) => {
    if (!canManage) return;
    setBusyAction(alsoDownload ? "create-download" : "create");
    setErrorMsg("");
    setNotice("");
    try {
      if (alsoDownload) {
        const rec = await downloadBackupAsJson(currentUser);
        setNotice(
          `Created backup snapshot ${rec?.id || ""} (${rec?.totalRecords ?? 0} records) and downloaded JSON.`
        );
      } else {
        const created = await createWorkspaceBackup(currentUser, {
          trigger: "manual",
          notes: backupNotes.trim() || "Manual Super Admin snapshot"
        });
        setBackupNotes("");
        setNotice(
          `Cloud snapshot ${created.record.id} saved (${created.record.totalRecords} records across ${created.record.chunkCount} chunk${created.record.chunkCount === 1 ? "" : "s"}).`
        );
      }
      await loadBackups();
    } catch (err: any) {
      setErrorMsg(formatBackupError(err, "Failed to create workspace backup."));
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadExisting = async (backupId: string) => {
    if (!canManage) return;
    setBusyAction(`dl-${backupId}`);
    setErrorMsg("");
    try {
      await downloadBackupAsJson(currentUser, backupId);
      setNotice(`Downloaded JSON archive for backup ${backupId}.`);
    } catch (err: any) {
      setErrorMsg(formatBackupError(err, "Failed to download cloud backup."));
    } finally {
      setBusyAction(null);
    }
  };

  const handleOpenCloudPreview = async (backupId: string) => {
    if (!canManage) return;
    setBusyAction(`prev-${backupId}`);
    setErrorMsg("");
    try {
      const { snapshot, preview } = await loadCloudBackupPreview(currentUser, backupId);
      setRestoreMode("merge");
      setReplaceConfirmText("");
      setRestoreProgress(null);
      setRestoreError("");
      setRestoreResult(null);
      setRestoreTarget({
        sourceLabel: `Cloud Snapshot (${backupId})`,
        snapshot,
        preview
      });
    } catch (err: any) {
      setErrorMsg(formatBackupError(err, "Failed to load backup preview."));
    } finally {
      setBusyAction(null);
    }
  };

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg("");
    setNotice("");
    setBusyAction("parse-upload");
    try {
      const text = await file.text();
      const { snapshot, preview } = parseAndValidateUploadedBackup(text);
      setRestoreMode("merge");
      setReplaceConfirmText("");
      setRestoreProgress(null);
      setRestoreError("");
      setRestoreResult(null);
      setRestoreTarget({
        sourceLabel: `Uploaded File (${file.name})`,
        snapshot,
        preview
      });
    } catch (err: any) {
      setErrorMsg(formatBackupError(err, "Failed to validate uploaded backup JSON."));
    } finally {
      setBusyAction(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleExecuteRestore = async () => {
    if (!restoreTarget || !canManage) return;
    if (!restoreTarget.preview.checksumValid) {
      setRestoreError("Restore blocked: backup checksum validation failed.");
      return;
    }
    if (restoreMode === "replace" && replaceConfirmText.trim().toUpperCase() !== "RESTORE") {
      setRestoreError('Type "RESTORE" to confirm full workspace replacement.');
      return;
    }

    setBusyAction("execute-restore");
    setRestoreError("");
    setRestoreResult(null);
    setRestoreProgress({
      phase: "validating",
      message: `Preparing ${restoreMode === "replace" ? "Full Workspace Replace" : "Merge / Upsert"} restore...`,
      current: 0,
      total: 1,
      percent: 0
    });
    setErrorMsg("");
    setNotice("");

    try {
      const result = await restoreWorkspaceFromBackup(
        currentUser,
        restoreTarget.snapshot,
        restoreMode,
        {
          onProgress: (progress) => setRestoreProgress(progress)
        }
      );
      setRestoreResult({
        mode: restoreMode,
        restoredCount: result.restoredCount,
        collectionsRestored: result.collectionsRestored
      });
      setNotice(
        `Restore (${restoreMode === "replace" ? "Full Workspace Replace" : "Merge / Upsert"}) completed: ${result.restoredCount} records restored across ${result.collectionsRestored} collections.`
      );
      try {
        await loadBackups();
        await onWorkspaceRestored?.();
      } catch (refreshErr: any) {
        setRestoreError(
          `Restore succeeded, but refreshing workspace state failed: ${formatBackupError(
            refreshErr,
            "Please reload the page."
          )}`
        );
      }
    } catch (err: any) {
      const friendly = formatBackupError(
        err,
        `Workspace ${restoreMode === "replace" ? "replace" : "merge"} restore failed.`
      );
      setRestoreError(friendly);
      setErrorMsg(friendly);
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteBackup = async (backupId: string) => {
    if (!canManage) return;
    setBusyAction(`del-${backupId}`);
    setErrorMsg("");
    try {
      await deleteCloudBackup(currentUser, backupId);
      setDeleteConfirmId(null);
      setNotice(`Deleted cloud backup ${backupId}.`);
      await loadBackups();
    } catch (err: any) {
      setErrorMsg(formatBackupError(err, "Failed to delete cloud backup."));
    } finally {
      setBusyAction(null);
    }
  };

  if (!canManage) {
    return (
      <div className="erp-card p-6 text-center space-y-2">
        <ShieldAlert className="w-6 h-6 text-[var(--erp-danger)] mx-auto" />
        <h3 className="text-sm font-bold text-erp-ink">Super Admin Clearance Required</h3>
        <p className="text-xs text-erp-muted">
          Full workspace snapshots, JSON imports, and database restores are restricted to SUPER_ADMIN accounts.
        </p>
      </div>
    );
  }

  return (
    <div id="backup-restore-panel" className="space-y-6">
      {/* Header */}
      <div className="erp-card p-6 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 bg-[var(--erp-primary-soft)] text-erp-primary rounded-[12px] shrink-0">
            <Database className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-erp-ink">Workspace Backup &amp; Disaster Recovery</h2>
            <p className="text-xs text-erp-muted mt-0.5">
              Create checksum-verified multi-collection cloud snapshots, export portable JSON archives, or restore
              workspace data with dry-run collection previews. Daily scheduled backups run automatically at 02:00 IST.
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={loading || busyAction !== null}
          onClick={loadBackups}
          className="erp-btn-secondary px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Refresh History</span>
        </button>
      </div>

      {notice && (
        <div className="bg-[var(--erp-success-soft)] border border-[var(--erp-success-border)] text-[var(--erp-success-ink)] px-4 py-2.5 rounded-[10px] text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {errorMsg && (
        <div className="bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] text-[var(--erp-danger-ink)] px-4 py-2.5 rounded-[10px] text-xs font-semibold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Action Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="erp-card p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-[10px] bg-[var(--erp-primary-soft)] text-erp-primary shrink-0">
              <HardDriveDownload className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-erp-ink">Create Full Workspace Snapshot</h3>
              <p className="text-[11px] text-erp-muted">
                Captures all 31 Firestore collections with lossless Timestamp encoding and FNV-1a checksum.
              </p>
            </div>
          </div>

          <input
            type="text"
            value={backupNotes}
            onChange={(e) => setBackupNotes(e.target.value)}
            placeholder="Optional snapshot label (e.g., Pre-migration checkpoint)"
            maxLength={140}
            className="erp-input w-full px-3 py-2 text-xs"
          />

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => handleCreateCloudBackup(false)}
              className="erp-btn-primary px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <Database className="w-3.5 h-3.5" />
              <span>{busyAction === "create" ? "Saving Snapshot..." : "Create Cloud Snapshot"}</span>
            </button>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => handleCreateCloudBackup(true)}
              className="erp-btn-secondary px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>
                {busyAction === "create-download" ? "Exporting JSON..." : "Create & Download JSON"}
              </span>
            </button>
          </div>
        </div>

        <div className="erp-card p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-[10px] bg-[var(--erp-success-soft)] text-[var(--erp-success)] shrink-0">
              <CloudUpload className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-erp-ink">Import &amp; Restore from JSON Backup</h3>
              <p className="text-[11px] text-erp-muted">
                Upload a BugSpotter <span className="font-mono">.json</span> backup archive to inspect record counts
                before merging or replacing data.
              </p>
            </div>
          </div>

          <div className="erp-subcard p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-[11px] text-erp-muted space-y-0.5">
              <div className="font-semibold text-erp-ink">Dry-Run Validation Built-In</div>
              <div>Verifies schema version, checksum integrity, and per-collection counts before writing.</div>
            </div>
            <label className="erp-btn-secondary px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer">
              <FileJson className="w-3.5 h-3.5 text-erp-primary" />
              <span>{busyAction === "parse-upload" ? "Validating..." : "Select Backup JSON"}</span>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                disabled={busyAction !== null}
                onChange={handleFileImport}
                className="hidden"
              />
            </label>
          </div>
        </div>
      </div>

      {/* Cloud Backup History */}
      <div className="erp-card p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-erp-border pb-3">
          <div>
            <h3 className="text-base font-bold text-erp-ink">Cloud Backup Snapshots ({backups.length})</h3>
            <p className="text-xs text-erp-muted">
              Chunked snapshots persisted under <span className="font-mono">/backups</span>. Newest 30 scheduled
              snapshots are retained automatically.
            </p>
          </div>
        </div>

        <div className="erp-table-wrap overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="erp-table-head font-bold uppercase tracking-wider text-[10px]">
                <th className="p-3.5">Snapshot &amp; Timestamp</th>
                <th className="p-3.5">Trigger</th>
                <th className="p-3.5">Created By</th>
                <th className="p-3.5">Payload Stats</th>
                <th className="p-3.5">Notes</th>
                <th className="p-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="text-erp-ink">
              {loading ? (
                <tr>
                  <td colSpan={6} className="p-10 text-center text-erp-muted">
                    Loading cloud backups...
                  </td>
                </tr>
              ) : backups.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-10 text-center text-erp-muted">
                    No cloud backup snapshots recorded yet. Create one above to protect your workspace.
                  </td>
                </tr>
              ) : (
                backups.map((bkp) => {
                  const isDeleting = deleteConfirmId === bkp.id;
                  return (
                    <tr key={bkp.id} className="erp-table-row">
                      <td className="p-3.5 whitespace-nowrap">
                        <div className="font-mono font-semibold text-erp-ink text-[11px]">{bkp.id}</div>
                        <div className="text-[11px] text-erp-muted font-mono tabular-nums mt-0.5">
                          {formatTimestampReadable(bkp.createdAt)}
                        </div>
                      </td>

                      <td className="p-3.5">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border ${
                            bkp.trigger === "pre_reset"
                              ? "bg-[var(--erp-warning-soft)] text-[var(--erp-warning-ink)] border-[var(--erp-warning-border)]"
                              : bkp.trigger === "scheduled"
                              ? "bg-[var(--erp-success-soft)] text-[var(--erp-success-ink)] border-[var(--erp-success-border)]"
                              : "bg-[var(--erp-primary-soft)] text-erp-primary border-[var(--erp-primary-soft-border)]"
                          }`}
                        >
                          {bkp.trigger}
                        </span>
                      </td>

                      <td className="p-3.5">
                        <div className="font-semibold text-erp-ink">{bkp.createdByName}</div>
                        <div className="text-[10px] text-erp-muted font-mono">
                          {bkp.createdByEmail || bkp.createdByUid}
                        </div>
                      </td>

                      <td className="p-3.5 font-mono tabular-nums text-[11px]">
                        <div className="font-semibold text-erp-ink">{bkp.totalRecords} records</div>
                        <div className="text-erp-muted">
                          {Math.max(1, Math.round((bkp.totalBytes || 0) / 1024))} KB &middot; {bkp.chunkCount} chunk
                          {bkp.chunkCount === 1 ? "" : "s"} &middot;{" "}
                          <span title={bkp.checksum}>{String(bkp.checksum || "").slice(0, 8)}</span>
                        </div>
                      </td>

                      <td className="p-3.5 max-w-xs text-erp-muted">
                        {bkp.notes || "—"}
                      </td>

                      <td className="p-3.5 text-right whitespace-nowrap">
                        {isDeleting ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() => setDeleteConfirmId(null)}
                              className="erp-btn-secondary px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() => handleDeleteBackup(bkp.id)}
                              className="px-2.5 py-1 rounded-[8px] text-[11px] font-bold bg-[var(--erp-danger)] text-white hover:opacity-90 cursor-pointer"
                            >
                              {busyAction === `del-${bkp.id}` ? "Deleting..." : "Confirm Delete"}
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() => handleOpenCloudPreview(bkp.id)}
                              className="erp-btn-secondary px-2.5 py-1.5 text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5 text-erp-primary" />
                              <span>{busyAction === `prev-${bkp.id}` ? "Loading..." : "Preview & Restore"}</span>
                            </button>
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() => handleDownloadExisting(bkp.id)}
                              className="erp-btn-secondary px-2.5 py-1.5 text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                              title="Download JSON archive"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() => setDeleteConfirmId(bkp.id)}
                              className="px-2 py-1.5 rounded-[8px] text-[11px] bg-[var(--erp-danger-soft)] text-[var(--erp-danger-ink)] border border-[var(--erp-danger-border)] hover:brightness-95 disabled:opacity-50 cursor-pointer"
                              title="Delete cloud backup"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Restore Preview & Mode Confirmation Modal */}
      {restoreTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 erp-modal-backdrop">
          <div className="erp-card w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-erp-border flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-[10px] bg-[var(--erp-primary-soft)] text-erp-primary">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-erp-ink">Dry-Run Backup Restore Preview</h3>
                  <p className="text-[11px] text-erp-muted">{restoreTarget.sourceLabel}</p>
                </div>
              </div>
              <button
                type="button"
                disabled={busyAction === "execute-restore"}
                onClick={closeRestoreModal}
                className="p-1.5 text-erp-muted hover:text-erp-ink rounded-[8px] disabled:opacity-40 cursor-pointer"
                title={busyAction === "execute-restore" ? "Restore in progress..." : "Close preview"}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="erp-subcard grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5">
                <div>
                  <div className="text-[10px] uppercase font-semibold text-erp-muted">Exported At</div>
                  <div className="font-mono text-erp-ink mt-0.5 tabular-nums">
                    {formatTimestampReadable(restoreTarget.preview.exportedAt)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase font-semibold text-erp-muted">Total Records</div>
                  <div className="font-mono font-bold text-erp-ink mt-0.5 tabular-nums">
                    {restoreTarget.preview.totalRecords}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase font-semibold text-erp-muted">Trigger / Schema</div>
                  <div className="font-mono text-erp-ink mt-0.5">
                    {restoreTarget.preview.trigger} &middot; v{restoreTarget.preview.version}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase font-semibold text-erp-muted">Checksum</div>
                  <div className="mt-0.5">
                    <span
                      className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border ${
                        restoreTarget.preview.checksumValid
                          ? "bg-[var(--erp-success-soft)] text-[var(--erp-success-ink)] border-[var(--erp-success-border)]"
                          : "bg-[var(--erp-danger-soft)] text-[var(--erp-danger-ink)] border-[var(--erp-danger-border)]"
                      }`}
                    >
                      {restoreTarget.preview.checksumValid ? "Verified" : "Checksum Invalid"}
                    </span>
                  </div>
                </div>
              </div>

              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-erp-muted mb-2">
                  Collections Included ({restoreTarget.preview.collectionCounts.length})
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-44 overflow-y-auto pr-1">
                  {restoreTarget.preview.collectionCounts.map((c) => (
                    <div
                      key={c.collection}
                      className="erp-subcard px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <span className="font-mono text-[11px] text-erp-ink truncate">{c.collection}</span>
                      <span className="font-mono font-bold text-erp-primary tabular-nums">{c.count}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-erp-muted">
                  Select Restore Strategy
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label
                    className={`p-3 rounded-[10px] border space-y-1 ${
                      busyAction === "execute-restore" ? "opacity-60 cursor-not-allowed" : "cursor-pointer"
                    } ${
                      restoreMode === "merge"
                        ? "border-[var(--erp-primary)] bg-[var(--erp-primary-soft)]"
                        : "border-erp-border bg-[var(--erp-bg-subtle)]"
                    }`}
                  >
                    <div className="flex items-center gap-2 font-bold text-erp-ink">
                      <input
                        type="radio"
                        name="restoreMode"
                        value="merge"
                        disabled={busyAction === "execute-restore"}
                        checked={restoreMode === "merge"}
                        onChange={() => {
                          setRestoreMode("merge");
                          setRestoreError("");
                          setRestoreResult(null);
                          setRestoreProgress(null);
                        }}
                        className="accent-[var(--erp-primary)]"
                      />
                      <span>Merge / Upsert</span>
                    </div>
                    <p className="text-[11px] text-erp-muted">
                      Restores missing documents and updates matching IDs without wiping newer records.
                    </p>
                  </label>

                  <label
                    className={`p-3 rounded-[10px] border space-y-1 ${
                      busyAction === "execute-restore" ? "opacity-60 cursor-not-allowed" : "cursor-pointer"
                    } ${
                      restoreMode === "replace"
                        ? "border-[var(--erp-danger)] bg-[var(--erp-danger-soft)]"
                        : "border-erp-border bg-[var(--erp-bg-subtle)]"
                    }`}
                  >
                    <div className="flex items-center gap-2 font-bold text-erp-ink">
                      <input
                        type="radio"
                        name="restoreMode"
                        value="replace"
                        disabled={busyAction === "execute-restore"}
                        checked={restoreMode === "replace"}
                        onChange={() => {
                          setRestoreMode("replace");
                          setRestoreError("");
                          setRestoreResult(null);
                          setRestoreProgress(null);
                        }}
                        className="accent-[var(--erp-danger)]"
                      />
                      <span>Full Workspace Replace</span>
                    </div>
                    <p className="text-[11px] text-erp-muted">
                      Creates an automatic pre-reset safety backup first, clears existing workspace data, and restores
                      exact snapshot state.
                    </p>
                  </label>
                </div>
              </div>

              {restoreMode === "replace" && (
                <div className="p-3 rounded-[10px] bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] space-y-2">
                  <div className="text-[11px] font-bold text-[var(--erp-danger-ink)]">
                    Type RESTORE to confirm full workspace replacement
                  </div>
                  <input
                    type="text"
                    disabled={busyAction === "execute-restore"}
                    value={replaceConfirmText}
                    onChange={(e) => setReplaceConfirmText(e.target.value)}
                    placeholder="RESTORE"
                    className="erp-input w-full px-3 py-1.5 text-xs font-mono uppercase disabled:opacity-60"
                  />
                </div>
              )}

              {/* Live Execution Progress (identical for Merge & Full Replace) */}
              {(busyAction === "execute-restore" || restoreProgress) && !restoreError && (
                <div className="p-3.5 rounded-[10px] bg-[var(--erp-bg-subtle)] border border-erp-border space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-bold text-erp-ink">
                      {busyAction === "execute-restore" ? (
                        <RefreshCw className="w-3.5 h-3.5 text-erp-primary animate-spin shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[var(--erp-success)] shrink-0" />
                      )}
                      <span>
                        {restoreProgress ? PHASE_LABELS[restoreProgress.phase] : "Restoring Workspace"}
                      </span>
                    </div>
                    <span className="font-mono font-bold text-erp-primary tabular-nums">
                      {restoreProgress?.percent ?? 0}%
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-md bg-[var(--erp-border)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--erp-primary)] transition-all duration-200"
                      style={{ width: `${restoreProgress?.percent ?? 0}%` }}
                    />
                  </div>
                  <div className="text-[11px] text-erp-muted flex items-center justify-between gap-2">
                    <span className="truncate">{restoreProgress?.message || "Starting restore..."}</span>
                    {restoreProgress && restoreProgress.total > 1 && (
                      <span className="font-mono tabular-nums shrink-0">
                        Step {restoreProgress.current}/{restoreProgress.total}
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* In-Modal Success Banner */}
              {restoreResult && !restoreError && (
                <div className="p-3.5 rounded-[10px] bg-[var(--erp-success-soft)] border border-[var(--erp-success-border)] text-[var(--erp-success-ink)] flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <div className="font-bold">
                      {restoreResult.mode === "replace" ? "Full Workspace Replace" : "Merge / Upsert"} Completed
                    </div>
                    <div className="text-[11px]">
                      Successfully restored <span className="font-mono font-bold">{restoreResult.restoredCount}</span>{" "}
                      record{restoreResult.restoredCount === 1 ? "" : "s"} across{" "}
                      <span className="font-mono font-bold">{restoreResult.collectionsRestored}</span> collection
                      {restoreResult.collectionsRestored === 1 ? "" : "s"}.
                    </div>
                  </div>
                </div>
              )}

              {/* In-Modal Error Banner (never auto-closes) */}
              {restoreError && (
                <div className="p-3.5 rounded-[10px] bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] text-[var(--erp-danger-ink)] flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="font-bold">
                      {restoreMode === "replace" ? "Full Workspace Replace" : "Merge / Upsert"} Failed
                    </div>
                    <div className="text-[11px] leading-relaxed">{restoreError}</div>
                  </div>
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-erp-border flex justify-end gap-2">
              {restoreResult && !restoreError ? (
                <button
                  type="button"
                  onClick={closeRestoreModal}
                  className="erp-btn-primary px-4 py-2 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Done</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={busyAction === "execute-restore"}
                    onClick={closeRestoreModal}
                    className="erp-btn-secondary px-4 py-2 text-xs font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    {restoreError ? "Close" : "Cancel"}
                  </button>
                  <button
                    type="button"
                    disabled={
                      busyAction === "execute-restore" ||
                      !restoreTarget.preview.checksumValid ||
                      (restoreMode === "replace" && replaceConfirmText.trim().toUpperCase() !== "RESTORE")
                    }
                    onClick={handleExecuteRestore}
                    className={`px-4 py-2 rounded-[10px] text-xs font-bold text-white inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer ${
                      restoreMode === "replace"
                        ? "bg-[var(--erp-danger)] hover:opacity-90"
                        : "erp-btn-primary"
                    }`}
                  >
                    {busyAction === "execute-restore" ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RotateCcw className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {busyAction === "execute-restore"
                        ? "Restoring Workspace..."
                        : restoreError
                        ? restoreMode === "replace"
                          ? "Retry Replace & Restore"
                          : "Retry Merge & Restore"
                        : restoreMode === "replace"
                        ? "Replace & Restore Snapshot"
                        : "Merge & Restore Snapshot"}
                    </span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
