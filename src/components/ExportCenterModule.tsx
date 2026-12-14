import React, { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Clock,
  Download,
  Loader2,
  RefreshCw,
  XCircle
} from "lucide-react";
import {
  canUserExport,
  EXPORT_MODULES_REGISTRY,
  getAllowedModulesForRole,
  isModuleAllowedForRole
} from "../export/exportConfig";
import {
  Batch,
  Course,
  ExportHistoryRecord,
  User
} from "../types";
import { redownloadClientExport } from "../utils/clientExport";
import { ExportBuilderContent } from "./ExportModal";

interface ExportCenterModuleProps {
  currentUser: User | null;
  courses: Course[];
  batches: Batch[];
  localDataSnapshot?: any;
  exportHistory: ExportHistoryRecord[];
  isOfflineMode: boolean;
  useClientExport?: boolean;
  authFetch: (url: string, options?: RequestInit) => Promise<Response>;
  getOfflineDB: () => any;
  saveOfflineDB: (db: any) => void;
  onRefreshHistory: () => void;
  onExportCompleted: (job: ExportHistoryRecord, message: string) => void;
  onExportBackgroundStarted: (job: ExportHistoryRecord) => void;
  onExportRedownloaded?: (job: ExportHistoryRecord, message: string) => void;
}

export default function ExportCenterModule({
  currentUser,
  courses,
  batches,
  localDataSnapshot,
  exportHistory,
  isOfflineMode,
  useClientExport = false,
  authFetch,
  getOfflineDB,
  saveOfflineDB,
  onRefreshHistory,
  onExportCompleted,
  onExportBackgroundStarted,
  onExportRedownloaded
}: ExportCenterModuleProps) {
  const allowedModules = useMemo(() => getAllowedModulesForRole(currentUser?.role), [currentUser?.role]);
  const initialModules = useMemo(
    () => (allowedModules.includes("students") ? ["students"] : allowedModules.slice(0, 1)),
    [allowedModules]
  );
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string>("");

  useEffect(() => {
    if (!isOfflineMode) {
      onRefreshHistory();
    }
  }, [isOfflineMode]);

  const handleRedownload = async (job: ExportHistoryRecord) => {
    if (!currentUser || !canUserExport(currentUser.role)) return;
    setDownloadingId(job.id);
    setDownloadError("");
    try {
      if (isOfflineMode || useClientExport) {
        const dbSnapshot = localDataSnapshot || getOfflineDB();
        const res = redownloadClientExport(dbSnapshot, currentUser, job);
        onExportRedownloaded?.(
          job,
          res.filesCount > 1
            ? `Downloaded ${res.filesCount} CSV files for ${job.modules.length} modules.`
            : `Downloaded ${res.fileName}`
        );
        return;
      }

      const resp = await authFetch(`/api/exports/${encodeURIComponent(job.id)}/download`);
      if (resp.ok) {
        const blob = await resp.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = job.fileName || `export-${job.id}.${job.format}`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        onExportRedownloaded?.(job, `Downloaded ${job.fileName || `export-${job.id}.${job.format}`}`);
        return;
      }

      const dbSnapshot = localDataSnapshot || getOfflineDB();
      if (dbSnapshot) {
        const res = redownloadClientExport(dbSnapshot, currentUser, job);
        onExportRedownloaded?.(
          job,
          res.filesCount > 1
            ? `Regenerated and downloaded ${res.filesCount} CSV files.`
            : `Regenerated and downloaded ${res.fileName}`
        );
        return;
      }

      const err = await resp.json().catch(() => ({}));
      throw new Error(err.error || "File unavailable or expired. Download a fresh copy above.");
    } catch (err: any) {
      setDownloadError(err?.message || "Failed to download file.");
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-erp-ink">Export Center</h2>
        <p className="text-xs text-erp-muted">
          Download institute records in Excel, PDF, or CSV.
        </p>
      </div>

      {/* Main Export Builder */}
      <div className="erp-card p-5 sm:p-6">
        <ExportBuilderContent
          embedded
          initialModules={initialModules}
          currentUser={currentUser}
          courses={courses}
          batches={batches}
          localDataSnapshot={localDataSnapshot}
          isOfflineMode={isOfflineMode}
          useClientExport={useClientExport}
          authFetch={authFetch}
          getOfflineDB={getOfflineDB}
          saveOfflineDB={saveOfflineDB}
          onExportCompleted={(job, msg) => {
            onExportCompleted(job, msg);
            if (!isOfflineMode) onRefreshHistory();
          }}
          onExportBackgroundStarted={(job) => {
            onExportBackgroundStarted(job);
            if (!isOfflineMode) onRefreshHistory();
          }}
        />
      </div>

      {/* Recent Exports */}
      <div className="erp-card overflow-hidden">
        <div className="px-5 py-4 border-b border-erp-border flex items-center justify-between">
          <h3 className="text-sm font-bold text-erp-ink">Recent Exports</h3>
          {!isOfflineMode && (
            <button
              type="button"
              onClick={onRefreshHistory}
              className="erp-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
          )}
        </div>

        {downloadError && (
          <div className="mx-5 mt-3 p-3 rounded-[10px] bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] text-xs text-[var(--erp-danger-ink)]">
            {downloadError}
          </div>
        )}

        <div className="overflow-x-auto">
          {exportHistory.length > 0 ? (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="erp-table-head uppercase tracking-wider text-[10px] font-bold">
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Data</th>
                  <th className="px-4 py-3">Exported By</th>
                  <th className="px-4 py-3">Format</th>
                  <th className="px-4 py-3 text-right">Rows</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {exportHistory.map((item) => {
                  const modNames = item.modules
                    .map((m) => EXPORT_MODULES_REGISTRY[m]?.label || m)
                    .join(", ");
                  const userCanDownloadModules =
                    canUserExport(currentUser?.role) &&
                    item.modules.length > 0 &&
                    item.modules.every((m) => isModuleAllowedForRole(currentUser?.role, m));

                  return (
                    <tr key={item.id} className="erp-table-row">
                      <td className="px-4 py-3 font-mono text-[11px] text-erp-muted whitespace-nowrap tabular-nums">
                        {new Date(item.createdAt).toLocaleString()}
                      </td>
                      <td className="px-4 py-3 max-w-[240px] text-erp-ink font-medium truncate" title={modNames}>
                        {modNames}
                      </td>
                      <td className="px-4 py-3 text-erp-muted whitespace-nowrap">
                        {item.requestedByName || item.requestedByEmail}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap font-bold uppercase text-erp-ink">
                        {item.format}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-erp-ink font-semibold">
                        {item.rowCount.toLocaleString()}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {item.status === "completed" ? (
                          <span className="inline-flex items-center gap-1 text-[var(--erp-success-ink)] font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5 text-[var(--erp-success)]" /> Ready
                          </span>
                        ) : item.status === "failed" ? (
                          <span className="inline-flex items-center gap-1 text-[var(--erp-danger-ink)] font-semibold">
                            <XCircle className="w-3.5 h-3.5 text-[var(--erp-danger)]" /> Failed
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-erp-primary font-semibold tabular-nums">
                            <Clock className="w-3.5 h-3.5" /> {item.progress}%
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {item.status === "completed" && userCanDownloadModules ? (
                          <button
                            type="button"
                            disabled={downloadingId === item.id}
                            onClick={() => handleRedownload(item)}
                            title={`Re-download ${item.fileName || "export"}`}
                            className="erp-btn inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-erp-primary bg-[var(--erp-primary-soft)] hover:opacity-85 border border-[var(--erp-primary-soft-border)] cursor-pointer disabled:opacity-50"
                          >
                            {downloadingId === item.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Download className="w-3 h-3" />
                            )}
                            <span>Download</span>
                          </button>
                        ) : item.status === "completed" ? (
                          <span className="text-[11px] text-erp-muted">Restricted</span>
                        ) : item.status === "failed" ? (
                          <span className="text-[11px] text-erp-muted">Unavailable</span>
                        ) : (
                          <span className="text-[11px] text-erp-muted">Processing</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <div className="p-8 text-center text-xs text-erp-muted">
              No recent exports yet.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
