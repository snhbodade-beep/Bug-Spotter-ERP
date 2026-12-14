import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Columns3,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Filter,
  Loader2,
  Lock,
  Table2,
  X
} from "lucide-react";
import {
  canUserExport,
  canUserUnmaskSensitive,
  EXPORT_MODULES_REGISTRY,
  getAllowedModulesForRole
} from "../export/exportConfig";
import {
  Batch,
  Course,
  ExportFilters,
  ExportFormat,
  ExportHistoryRecord,
  ExportModuleId,
  ExportPreviewResult,
  ExportRequestPayload,
  ExportScope,
  User
} from "../types";
import { buildOfflinePreview, executeOfflineExport, getModuleDefaultColumns } from "../utils/clientExport";

export interface ExportBuilderProps {
  initialModules: ExportModuleId[];
  initialScope?: ExportScope;
  initialFilters?: ExportFilters;
  selectedIdsByModule?: Partial<Record<ExportModuleId, string[]>>;
  currentUser: User | null;
  courses: Course[];
  batches: Batch[];
  localDataSnapshot?: any;
  isOfflineMode: boolean;
  useClientExport?: boolean;
  authFetch: (url: string, options?: RequestInit) => Promise<Response>;
  getOfflineDB: () => any;
  saveOfflineDB: (db: any) => void;
  onExportCompleted: (job: ExportHistoryRecord, message: string) => void;
  onExportBackgroundStarted: (job: ExportHistoryRecord) => void;
  onClose?: () => void;
  embedded?: boolean;
}

const FORMAT_LABELS: Record<ExportFormat, string> = {
  xlsx: "Excel",
  pdf: "PDF",
  csv: "CSV"
};

export function ExportBuilderContent({
  initialModules,
  initialScope = "all",
  initialFilters = {},
  selectedIdsByModule = {},
  currentUser,
  courses,
  batches,
  localDataSnapshot,
  isOfflineMode,
  useClientExport = false,
  authFetch,
  getOfflineDB,
  saveOfflineDB,
  onExportCompleted,
  onExportBackgroundStarted,
  onClose,
  embedded = false
}: ExportBuilderProps) {
  const allowedModules = useMemo(() => getAllowedModulesForRole(currentUser?.role), [currentUser?.role]);
  const canUnmask = canUserUnmaskSensitive(currentUser?.role);
  const initialModulesKey = initialModules.join(",");

  const [selectedModules, setSelectedModules] = useState<ExportModuleId[]>(() => {
    const valid = initialModules.filter((m) => allowedModules.includes(m));
    return valid.length > 0 ? valid : allowedModules.slice(0, 1);
  });
  const [format, setFormat] = useState<ExportFormat>("xlsx");
  const [scope, setScope] = useState<ExportScope>(initialScope);
  const [filters, setFilters] = useState<ExportFilters>(initialFilters);
  const [includeSensitive, setIncludeSensitive] = useState(false);

  const [selectedColumnsByModule, setSelectedColumnsByModule] = useState<Partial<Record<ExportModuleId, string[]>>>(() => {
    const initial: Partial<Record<ExportModuleId, string[]>> = {};
    allowedModules.forEach((mod) => {
      initial[mod] = getModuleDefaultColumns(mod);
    });
    return initial;
  });

  const [activeColumnTab, setActiveColumnTab] = useState<ExportModuleId>(
    initialModules[0] || allowedModules[0] || "students"
  );
  const [showColumnsPanel, setShowColumnsPanel] = useState(false);
  const [showPreviewPanel, setShowPreviewPanel] = useState(false);
  const [remotePreview, setRemotePreview] = useState<ExportPreviewResult | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [backgroundJob, setBackgroundJob] = useState<ExportHistoryRecord | null>(null);

  useEffect(() => {
    const valid = initialModules.filter((m) => allowedModules.includes(m));
    if (valid.length > 0) {
      setSelectedModules(valid);
      setActiveColumnTab(valid[0]);
    }
  }, [initialModulesKey, allowedModules]);

  useEffect(() => {
    if (!selectedModules.includes(activeColumnTab) && selectedModules.length > 0) {
      setActiveColumnTab(selectedModules[0]);
    }
  }, [selectedModules, activeColumnTab]);

  const totalSelectedRowCount = useMemo(() => {
    return selectedModules.reduce((acc, mod) => acc + (selectedIdsByModule[mod]?.length || 0), 0);
  }, [selectedModules, selectedIdsByModule]);

  const payload = useMemo<ExportRequestPayload>(() => {
    const colsMap: Partial<Record<ExportModuleId, string[]>> = {};
    selectedModules.forEach((mod) => {
      colsMap[mod] = selectedColumnsByModule[mod] || getModuleDefaultColumns(mod);
    });
    return {
      modules: selectedModules,
      format,
      scope,
      filters: scope === "filtered" ? filters : {},
      selectedIdsByModule: scope === "selected" ? selectedIdsByModule : undefined,
      selectedColumnsByModule: colsMap,
      includeSensitive: canUnmask ? includeSensitive : false
    };
  }, [selectedModules, format, scope, filters, selectedIdsByModule, selectedColumnsByModule, canUnmask, includeSensitive]);

  // Synchronous 0ms preview whenever local snapshot or offline DB is available
  const instantPreview = useMemo<ExportPreviewResult | null>(() => {
    if (!canUserExport(currentUser?.role) || selectedModules.length === 0) return null;
    const sourceDb = localDataSnapshot || (isOfflineMode ? getOfflineDB() : null);
    if (!sourceDb) return null;
    try {
      return buildOfflinePreview(sourceDb, payload, currentUser?.role || "").preview;
    } catch {
      return null;
    }
  }, [localDataSnapshot, isOfflineMode, getOfflineDB, payload, currentUser?.role, selectedModules.length]);

  const payloadKey = useMemo(() => JSON.stringify(payload), [payload]);

  // Fallback remote preview only when no local data snapshot is supplied
  useEffect(() => {
    if (localDataSnapshot || isOfflineMode || !canUserExport(currentUser?.role) || selectedModules.length === 0) {
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setPreviewLoading(true);
      try {
        const resp = await authFetch("/api/exports/preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: payloadKey
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error || "Failed to load preview.");
        if (!cancelled) {
          setRemotePreview(data);
          setErrorMsg("");
        }
      } catch (err: any) {
        if (!cancelled) {
          setRemotePreview(null);
          setErrorMsg(err?.message || "Preview unavailable.");
        }
      } finally {
        if (!cancelled) setPreviewLoading(false);
      }
    }, 200);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [localDataSnapshot, isOfflineMode, currentUser?.role, selectedModules.length, payloadKey, authFetch]);

  const preview = instantPreview || remotePreview;

  const toggleModule = (modId: ExportModuleId) => {
    setErrorMsg("");
    setSelectedModules((prev) => {
      if (prev.includes(modId)) {
        if (prev.length === 1) return prev;
        return prev.filter((m) => m !== modId);
      }
      return [...prev, modId];
    });
  };

  const toggleColumn = (modId: ExportModuleId, colKey: string) => {
    setSelectedColumnsByModule((prev) => {
      const current = prev[modId] || getModuleDefaultColumns(modId);
      if (current.includes(colKey)) {
        if (current.length === 1) return prev;
        return { ...prev, [modId]: current.filter((k) => k !== colKey) };
      }
      return { ...prev, [modId]: [...current, colKey] };
    });
  };

  const setColumnsPreset = (modId: ExportModuleId, mode: "all" | "defaults") => {
    const def = EXPORT_MODULES_REGISTRY[modId];
    const keys =
      mode === "all"
        ? def.columns.map((c) => c.key)
        : def.columns.filter((c) => c.defaultSelected !== false).map((c) => c.key);
    setSelectedColumnsByModule((prev) => ({ ...prev, [modId]: keys }));
  };

  const downloadServerArtifact = async (job: ExportHistoryRecord) => {
    const dlResp = await authFetch(`/api/exports/${encodeURIComponent(job.id)}/download`);
    if (!dlResp.ok) {
      let msg = "Download failed.";
      try {
        const errJson = await dlResp.json();
        msg = errJson.error || msg;
      } catch {
        // ignore JSON parse failure
      }
      throw new Error(msg);
    }
    const blob = await dlResp.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = job.fileName || `export-${job.id}.${job.format}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleStartExport = async () => {
    if (!currentUser || !canUserExport(currentUser.role)) return;
    if (scope === "selected" && totalSelectedRowCount === 0) {
      setErrorMsg("Select at least one row before exporting.");
      return;
    }

    setSubmitting(true);
    setErrorMsg("");
    try {
      if (isOfflineMode || useClientExport) {
        const dbSnapshot = localDataSnapshot || getOfflineDB();
        if (!dbSnapshot) throw new Error("Workspace data unavailable.");
        const { job } = executeOfflineExport(dbSnapshot, currentUser, payload);
        if (isOfflineMode) {
          if (!Array.isArray(dbSnapshot.exportHistory)) dbSnapshot.exportHistory = [];
          dbSnapshot.exportHistory.unshift(job);
          if (!Array.isArray(dbSnapshot.logs)) dbSnapshot.logs = [];
          const modLabels = payload.modules.map((m) => EXPORT_MODULES_REGISTRY[m].label).join(", ");
          dbSnapshot.logs.unshift({
            id: `log-${Date.now()}`,
            timestamp: new Date().toISOString(),
            category: "Export",
            action: "Export",
            description: `Exported [${modLabels}] in ${payload.format.toUpperCase()} (${job.rowCount} rows; offline sandbox).`,
            userEmail: currentUser.email,
            userRole: currentUser.role
          });
          saveOfflineDB(dbSnapshot);
        }
        onExportCompleted(job, `Downloaded ${job.fileName} (${job.rowCount} rows).`);
        if (onClose) onClose();
        return;
      }

      const resp = await authFetch("/api/exports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || "Failed to generate export.");
      }

      const job: ExportHistoryRecord = data.job;
      if (job.isBackground && job.status !== "completed") {
        setBackgroundJob(job);
        onExportBackgroundStarted(job);
      } else {
        await downloadServerArtifact(job);
        onExportCompleted(job, `Downloaded ${job.fileName} (${job.rowCount} rows).`);
        if (onClose) onClose();
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Export failed.");
    } finally {
      setSubmitting(false);
    }
  };

  useEffect(() => {
    if (!backgroundJob || backgroundJob.status === "completed" || backgroundJob.status === "failed") return;
    const interval = setInterval(async () => {
      try {
        const resp = await authFetch(`/api/exports/${encodeURIComponent(backgroundJob.id)}`);
        if (!resp.ok) return;
        const data = await resp.json();
        if (data.job) {
          setBackgroundJob(data.job);
          if (data.job.status === "completed") {
            clearInterval(interval);
            onExportCompleted(data.job, `Export ready: ${data.job.fileName}`);
          }
        }
      } catch {
        // ignore transient poll error
      }
    }, 800);
    return () => clearInterval(interval);
  }, [backgroundJob?.id, backgroundJob?.status, authFetch, onExportCompleted]);

  if (!canUserExport(currentUser?.role)) {
    return (
      <div className="p-6 text-center space-y-2">
        <Lock className="w-7 h-7 text-[var(--erp-danger)] mx-auto" />
        <p className="text-sm font-bold text-erp-ink">Export Access Restricted</p>
        <p className="text-xs text-erp-muted">
          Your role ({currentUser?.role}) cannot export institute data.
        </p>
      </div>
    );
  }

  const activeColDef = EXPORT_MODULES_REGISTRY[activeColumnTab];
  const activeSelectedCols = selectedColumnsByModule[activeColumnTab] || getModuleDefaultColumns(activeColumnTab);
  const totalSelectedColsCount = selectedModules.reduce(
    (sum, mod) => sum + (selectedColumnsByModule[mod]?.length || getModuleDefaultColumns(mod).length),
    0
  );

  return (
    <div className={`space-y-5 ${embedded ? "" : "p-6"}`}>
      {errorMsg && (
        <div className="px-3.5 py-2.5 rounded-[10px] border border-[var(--erp-danger-border)] bg-[var(--erp-danger-soft)] text-[var(--erp-danger-ink)] text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg("")}
            aria-label="Dismiss error"
            className="text-[var(--erp-danger-ink)] hover:opacity-75"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {backgroundJob && (
        <div className="p-4 rounded-[12px] border border-[var(--erp-primary-soft-border)] bg-[var(--erp-primary-soft)] space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-erp-ink">
              {backgroundJob.status === "completed"
                ? `Ready: ${backgroundJob.fileName}`
                : backgroundJob.status === "failed"
                ? `Export failed: ${backgroundJob.error}`
                : `Preparing download (${backgroundJob.rowCount.toLocaleString()} rows)...`}
            </span>
            <span className="font-mono tabular-nums font-bold text-erp-primary">
              {backgroundJob.progress}%
            </span>
          </div>
          <div className="w-full h-2 bg-[var(--erp-border)] rounded-full overflow-hidden">
            <div
              className="h-full bg-[var(--erp-primary)] transition-all duration-300"
              style={{ width: `${Math.min(100, Math.max(5, backgroundJob.progress))}%` }}
            />
          </div>
          {backgroundJob.status === "completed" && (
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => downloadServerArtifact(backgroundJob)}
                className="erp-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold"
              >
                <Download className="w-3.5 h-3.5" />
                Download File
              </button>
            </div>
          )}
        </div>
      )}

      {/* Step 1: Select Data */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <label className="text-xs font-bold text-erp-ink">Select Data</label>
          {allowedModules.length > 1 && (
            <div className="flex items-center gap-2 text-[11px]">
              <button
                type="button"
                onClick={() => setSelectedModules([...allowedModules])}
                className="text-erp-primary hover:underline font-semibold"
              >
                Select all
              </button>
              {selectedModules.length > 1 && (
                <>
                  <span className="text-erp-muted opacity-40">·</span>
                  <button
                    type="button"
                    onClick={() => setSelectedModules((prev) => prev.slice(0, 1))}
                    className="text-erp-muted hover:text-erp-ink hover:underline"
                  >
                    Single
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {allowedModules.map((modId) => {
            const mod = EXPORT_MODULES_REGISTRY[modId];
            const isChecked = selectedModules.includes(modId);
            const selCount = selectedIdsByModule[modId]?.length || 0;
            return (
              <button
                key={modId}
                type="button"
                onClick={() => toggleModule(modId)}
                className={`flex items-center gap-2 px-3 py-2.5 rounded-[10px] border text-left transition-all ${
                  isChecked
                    ? "erp-sidebar-active border-transparent"
                    : "bg-[var(--erp-bg-card)] text-erp-ink border-erp-border hover:bg-[var(--erp-bg-hover)]"
                }`}
              >
                <span
                  className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                    isChecked
                      ? "bg-[#04111d]/90 border-[#04111d] text-[#22d3ee]"
                      : "border-erp-border bg-[var(--erp-bg-subtle)]"
                  }`}
                >
                  {isChecked && <Check className="w-3 h-3 stroke-[3]" />}
                </span>
                <span className="text-xs font-semibold truncate flex-1">{mod.label}</span>
                {selCount > 0 && (
                  <span className="text-[10px] font-mono opacity-85 shrink-0 tabular-nums">({selCount})</span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Step 2: Format & Rows */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <label className="text-xs font-bold text-erp-ink block">File Format</label>
          <div className="grid grid-cols-3 gap-2">
            {[
              { id: "xlsx" as ExportFormat, label: "Excel", hint: selectedModules.length > 1 ? "Multi-sheet" : ".xlsx", icon: FileSpreadsheet },
              { id: "pdf" as ExportFormat, label: "PDF", hint: selectedModules.length > 1 ? "ZIP" : ".pdf", icon: FileText },
              { id: "csv" as ExportFormat, label: "CSV", hint: selectedModules.length > 1 ? "ZIP" : ".csv", icon: Table2 }
            ].map((opt) => {
              const active = format === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFormat(opt.id)}
                  className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-[10px] border text-xs font-semibold transition-all whitespace-nowrap ${
                    active
                      ? "bg-[var(--erp-primary-soft)] border-[var(--erp-primary)] text-erp-primary"
                      : "bg-[var(--erp-bg-card)] border-erp-border text-erp-muted hover:text-erp-ink hover:bg-[var(--erp-bg-hover)]"
                  }`}
                >
                  <opt.icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{opt.label}</span>
                  <span className="text-[10px] font-normal opacity-75">({opt.hint})</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-bold text-erp-ink block">Rows to Include</label>
          <div className="flex items-center gap-1 p-1 bg-[var(--erp-bg-subtle)] border border-erp-border rounded-[10px]">
            {[
              { id: "all" as ExportScope, label: "All rows" },
              { id: "filtered" as ExportScope, label: "Filter rows" },
              ...(totalSelectedRowCount > 0
                ? [{ id: "selected" as ExportScope, label: `Selected (${totalSelectedRowCount})` }]
                : [])
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setScope(tab.id)}
                className={`flex-1 px-3 py-1.5 text-xs font-semibold rounded-[8px] transition-all whitespace-nowrap ${
                  scope === tab.id
                    ? "bg-[var(--erp-bg-card)] text-erp-ink shadow-xs border border-erp-border"
                    : "text-erp-muted hover:text-erp-ink"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Conditional Filters (only when Filter rows is chosen) */}
      {scope === "filtered" && (
        <div className="erp-subcard p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-bold text-erp-ink">
              <Filter className="w-3.5 h-3.5 text-erp-primary" />
              <span>Filters</span>
            </div>
            <button
              type="button"
              onClick={() => setFilters({})}
              className="text-[11px] text-erp-muted hover:text-erp-ink underline"
            >
              Reset
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="text-[11px] text-erp-muted block mb-1">From Date</label>
              <input
                type="date"
                value={filters.dateFrom || ""}
                onChange={(e) => setFilters((f) => ({ ...f, dateFrom: e.target.value || undefined }))}
                className="erp-input w-full px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="text-[11px] text-erp-muted block mb-1">To Date</label>
              <input
                type="date"
                value={filters.dateTo || ""}
                onChange={(e) => setFilters((f) => ({ ...f, dateTo: e.target.value || undefined }))}
                className="erp-input w-full px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="text-[11px] text-erp-muted block mb-1">Course</label>
              <select
                value={filters.courseId || "all"}
                onChange={(e) =>
                  setFilters((f) => ({ ...f, courseId: e.target.value === "all" ? undefined : e.target.value }))
                }
                className="erp-input w-full px-2.5 py-1.5 text-xs"
              >
                <option value="all">All Courses</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[11px] text-erp-muted block mb-1">Batch</label>
              <select
                value={filters.batchId || "all"}
                onChange={(e) =>
                  setFilters((f) => ({ ...f, batchId: e.target.value === "all" ? undefined : e.target.value }))
                }
                className="erp-input w-full px-2.5 py-1.5 text-xs"
              >
                <option value="all">All Batches</option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[11px] text-erp-muted block mb-1">Status</label>
              <select
                value={filters.status || "all"}
                onChange={(e) =>
                  setFilters((f) => ({ ...f, status: e.target.value === "all" ? undefined : e.target.value }))
                }
                className="erp-input w-full px-2.5 py-1.5 text-xs"
              >
                <option value="all">All Statuses</option>
                <option value="Active">Active</option>
                <option value="Completed">Completed</option>
                <option value="Upcoming">Upcoming</option>
                <option value="Paid">Paid</option>
                <option value="Pending">Pending</option>
                <option value="UPI">UPI</option>
                <option value="Bank Transfer">Bank Transfer</option>
                <option value="Cash">Cash</option>
              </select>
            </div>
            <div>
              <label className="text-[11px] text-erp-muted block mb-1">Fee Status</label>
              <select
                value={filters.paymentStatus || "all"}
                onChange={(e) =>
                  setFilters((f) => ({
                    ...f,
                    paymentStatus: e.target.value === "all" ? undefined : e.target.value
                  }))
                }
                className="erp-input w-full px-2.5 py-1.5 text-xs"
              >
                <option value="all">All Fee States</option>
                <option value="Paid">Fully Paid</option>
                <option value="Partial">Partial</option>
                <option value="Pending">Pending</option>
                <option value="Overdue">Overdue</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="text-[11px] text-erp-muted block mb-1">Search</label>
              <input
                type="text"
                placeholder="Student name, ID, or receipt..."
                value={filters.studentQuery || ""}
                onChange={(e) => setFilters((f) => ({ ...f, studentQuery: e.target.value || undefined }))}
                className="erp-input w-full px-2.5 py-1.5 text-xs"
              />
            </div>
          </div>
        </div>
      )}

      {/* Optional Controls Row (Columns + Preview + Sensitive Toggle) */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowColumnsPanel((s) => !s)}
            className="erp-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold tabular-nums"
          >
            <Columns3 className="w-3.5 h-3.5" />
            <span>Columns ({totalSelectedColsCount})</span>
            {showColumnsPanel ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => setShowPreviewPanel((s) => !s)}
            className="erp-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold tabular-nums"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>
              Preview{preview ? ` (${preview.totalRows.toLocaleString()})` : ""}
            </span>
            {showPreviewPanel ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>

        {canUnmask && (
          <label className="inline-flex items-center gap-2 text-xs text-erp-ink cursor-pointer">
            <input
              type="checkbox"
              checked={includeSensitive}
              onChange={(e) => setIncludeSensitive(e.target.checked)}
              className="rounded border-erp-border accent-[var(--erp-primary)]"
            />
            <span>Include full phone &amp; email</span>
          </label>
        )}
      </div>

      {/* Collapsible Columns Picker */}
      {showColumnsPanel && (
        <div className="erp-subcard p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              {selectedModules.map((modId) => (
                <button
                  key={modId}
                  type="button"
                  onClick={() => setActiveColumnTab(modId)}
                  className={`px-2.5 py-1 text-xs rounded-[8px] font-semibold transition-colors whitespace-nowrap ${
                    activeColumnTab === modId
                      ? "erp-sidebar-active"
                      : "bg-[var(--erp-bg-card)] text-erp-muted hover:text-erp-ink border border-erp-border"
                  }`}
                >
                  {EXPORT_MODULES_REGISTRY[modId].label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 text-[11px]">
              <button
                type="button"
                onClick={() => setColumnsPreset(activeColumnTab, "all")}
                className="text-erp-primary hover:underline font-semibold"
              >
                All
              </button>
              <span className="text-erp-muted opacity-40">·</span>
              <button
                type="button"
                onClick={() => setColumnsPreset(activeColumnTab, "defaults")}
                className="text-erp-muted hover:text-erp-ink hover:underline"
              >
                Defaults
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
            {activeColDef?.columns.map((col) => {
              const checked = activeSelectedCols.includes(col.key);
              return (
                <label
                  key={col.key}
                  className={`flex items-center gap-2 p-2 rounded-[10px] border text-xs cursor-pointer transition-colors ${
                    checked
                      ? "border-[var(--erp-primary-soft-border)] bg-[var(--erp-primary-soft)] text-erp-ink font-semibold"
                      : "border-erp-border bg-[var(--erp-bg-card)] text-erp-muted"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleColumn(activeColumnTab, col.key)}
                    className="rounded border-erp-border accent-[var(--erp-primary)]"
                  />
                  <span className="truncate flex-1">{col.label}</span>
                </label>
              );
            })}
          </div>
        </div>
      )}

      {/* Collapsible Sample Preview */}
      {showPreviewPanel && preview && (
        <div className="erp-table-wrap overflow-hidden">
          {preview.sampleRows.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="erp-table-head font-bold uppercase tracking-wider text-[10px]">
                    {preview.sampleColumns.slice(0, 6).map((c) => (
                      <th key={c.key} className="px-3.5 py-2.5 whitespace-nowrap">
                        {c.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {preview.sampleRows.map((row, idx) => (
                    <tr key={idx} className="erp-table-row">
                      {preview.sampleColumns.slice(0, 6).map((c) => (
                        <td
                          key={c.key}
                          className="px-3.5 py-2.5 text-erp-ink max-w-[200px] truncate tabular-nums"
                        >
                          {String(row[c.key] || "-")}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-5 text-center text-xs text-erp-muted">
              No records match the current selection.
            </div>
          )}
        </div>
      )}

      {/* Clean Footer */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-erp-border">
        <div className="text-xs text-erp-muted font-medium tabular-nums">
          {previewLoading ? (
            <span className="inline-flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Calculating...
            </span>
          ) : preview ? (
            <span>
              {preview.totalRows.toLocaleString()} {preview.totalRows === 1 ? "row" : "rows"} ready
              {preview.isBackground ? " (background download)" : ""}
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-2 ml-auto">
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="erp-btn-secondary px-4 py-2 text-xs font-semibold"
            >
              Cancel
            </button>
          )}
          <button
            type="button"
            disabled={submitting || selectedModules.length === 0}
            onClick={handleStartExport}
            className="erp-btn-primary inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {submitting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Preparing...</span>
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5" />
                <span>Download {FORMAT_LABELS[format]}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

interface ExportModalProps extends ExportBuilderProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
}

export default function ExportModal({ isOpen, onClose, title, ...rest }: ExportModalProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 erp-modal-backdrop z-50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-[var(--erp-bg-card-solid)] border border-erp-border rounded-[16px] shadow-2xl max-w-3xl w-full max-h-[92vh] overflow-y-auto">
        <div className="px-6 py-4 border-b border-erp-border flex items-center justify-between sticky top-0 bg-[var(--erp-bg-header)] z-20 isolate">
          <h2 className="text-sm font-bold text-erp-ink">
            {title || "Export Data"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export modal"
            className="p-1.5 text-erp-muted hover:text-erp-ink rounded-[8px] hover:bg-[var(--erp-bg-subtle)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <ExportBuilderContent {...rest} onClose={onClose} />
      </div>
    </div>
  );
}
