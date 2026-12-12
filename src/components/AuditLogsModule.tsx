import React, { useState, useMemo } from "react";
import {
  ArchiveRestore,
  ArrowLeftRight,
  Clock,
  Download,
  FileSpreadsheet,
  Search
} from "lucide-react";
import { AuditLog, Batch, ExportFilters, ExportScope, User } from "../types";
import { canAccessRecycleBin, formatTimestampReadable } from "../utils/rbac";
import RecycleBinPanel from "./RecycleBinPanel";

interface AuditLogsModuleProps {
  logs: AuditLog[];
  currentUser?: User | null;
  batches?: Batch[];
  onRefreshWorkspace?: () => Promise<void> | void;
  initialView?: "logs" | "recycle-bin";
  onOpenExport?: (opts: {
    scope?: ExportScope;
    filters?: ExportFilters;
    selectedIds?: string[];
  }) => void;
}

export default function AuditLogsModule({
  logs,
  currentUser,
  batches = [],
  onRefreshWorkspace,
  initialView = "logs",
  onOpenExport
}: AuditLogsModuleProps) {
  const canShowRecycleBin = Boolean(currentUser && canAccessRecycleBin(currentUser.role));
  const [activeView, setActiveView] = useState<"logs" | "recycle-bin">(
    initialView === "recycle-bin" && canShowRecycleBin ? "recycle-bin" : "logs"
  );
  const [searchTerm, setSearchTerm] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [actionFilter, setActionFilter] = useState("all");
  const [selectedLogIds, setSelectedLogIds] = useState<string[]>([]);

  const categories = [
    "Auth",
    "Student",
    "Attendance",
    "Course",
    "Batch",
    "Faculty",
    "Teacher",
    "Syllabus",
    "Marks",
    "Payroll",
    "Fees",
    "Expense",
    "Notifications",
    "RecycleBin",
    "Settings",
    "Export"
  ];
  const actions = [
    "login",
    "logout",
    "register",
    "role change",
    "status change",
    "Create",
    "Update",
    "Delete",
    "Purge",
    "Payment",
    "Restore",
    "Export"
  ];

  const filteredLogs = useMemo(() => {
    const q = searchTerm.toLowerCase();
    return logs.filter((log) => {
      const email = (log.userEmail || "").toLowerCase();
      const desc = (log.description || "").toLowerCase();
      const uid = (log.userId || "").toLowerCase();
      const act = (log.action || "").toLowerCase();
      const matchesSearch =
        email.includes(q) || desc.includes(q) || uid.includes(q) || act.includes(q);

      const matchesCategory = categoryFilter === "all" || (log.category || "Auth") === categoryFilter;
      const matchesAction = actionFilter === "all" || act === actionFilter.toLowerCase();

      return matchesSearch && matchesCategory && matchesAction;
    });
  }, [logs, searchTerm, categoryFilter, actionFilter]);

  return (
    <div className="space-y-6">
      {canShowRecycleBin && (
        <div className="flex flex-wrap gap-2 border-b border-erp-border pb-3">
          <button
            type="button"
            onClick={() => setActiveView("logs")}
            className={`px-3.5 py-2 text-xs font-semibold transition-all rounded-[10px] cursor-pointer inline-flex items-center gap-1.5 ${
              activeView === "logs"
                ? "erp-sidebar-active"
                : "text-erp-muted hover:text-erp-ink hover:bg-[var(--erp-bg-hover)]"
            }`}
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Sequential Audit Trail ({logs.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveView("recycle-bin")}
            className={`px-3.5 py-2 text-xs font-semibold transition-all rounded-[10px] cursor-pointer inline-flex items-center gap-1.5 ${
              activeView === "recycle-bin"
                ? "erp-sidebar-active"
                : "text-erp-muted hover:text-erp-ink hover:bg-[var(--erp-bg-hover)]"
            }`}
          >
            <ArchiveRestore className="w-4 h-4" />
            <span>Recycle Bin &amp; Recovery</span>
          </button>
        </div>
      )}

      {activeView === "recycle-bin" && currentUser && canShowRecycleBin ? (
        <RecycleBinPanel
          currentUser={currentUser}
          batches={batches}
          onRefreshWorkspace={onRefreshWorkspace}
        />
      ) : (
        <div className="erp-card p-6 space-y-6">
          {/* Header section */}
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-erp-border pb-5">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-[var(--erp-primary-soft)] text-erp-primary rounded-[12px] shrink-0">
                <FileSpreadsheet className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-xl font-bold text-erp-ink">Sequential System Audit Trails</h2>
                <p className="text-xs text-erp-muted">
                  Verifiable logging of authentication events, operator interventions, transaction records, and database modifications.
                </p>
              </div>
            </div>
            {onOpenExport && (
              <button
                type="button"
                onClick={() => {
                  const hasFilters = Boolean(searchTerm.trim() || categoryFilter !== "all" || actionFilter !== "all");
                  const statusVal =
                    actionFilter !== "all" ? actionFilter : categoryFilter !== "all" ? categoryFilter : undefined;
                  onOpenExport({
                    scope: selectedLogIds.length > 0 ? "selected" : hasFilters ? "filtered" : "all",
                    selectedIds: selectedLogIds,
                    filters: {
                      studentQuery: searchTerm.trim() || undefined,
                      status: statusVal
                    }
                  });
                }}
                className="erp-btn-secondary px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{selectedLogIds.length > 0 ? `Export (${selectedLogIds.length})` : "Export Audit Trail"}</span>
              </button>
            )}
          </div>

          {/* Selector filters bar */}
          <div className="erp-subcard grid grid-cols-1 md:grid-cols-4 gap-3 p-4">
        <div className="relative text-xs">
          <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-erp-muted">
            <Search className="w-4 h-4" />
          </span>
          <input
            type="text"
            placeholder="Search by operator email, description..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="erp-input w-full pl-9 pr-3 py-2 text-xs"
          />
        </div>

        {/* Category */}
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="erp-input px-3 py-2 text-xs"
        >
          <option value="all">📁 Filter by Module (All)</option>
          {categories.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>

        {/* Action type */}
        <select
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          className="erp-input px-3 py-2 text-xs"
        >
          <option value="all">⚡ Filter by Action (All)</option>
          {actions.map((act) => (
            <option key={act} value={act}>
              {act}
            </option>
          ))}
        </select>

        {/* Counter */}
        <div className="flex items-center justify-center bg-[var(--erp-primary-soft)] border border-[var(--erp-primary-soft-border)] text-erp-primary rounded-[10px] px-3 py-2 font-semibold font-mono text-xs tabular-nums">
          Returned: {filteredLogs.length} matching events
        </div>
      </div>

      {/* Audit table listing */}
      <div className="erp-table-wrap overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="erp-table-head font-bold uppercase tracking-wider text-[10px]">
              {onOpenExport && (
                <th className="p-3.5 w-9">
                  <input
                    type="checkbox"
                    aria-label="Select all visible audit logs"
                    checked={filteredLogs.length > 0 && filteredLogs.every((l) => selectedLogIds.includes(l.id))}
                    onChange={(e) =>
                      setSelectedLogIds(e.target.checked ? filteredLogs.map((l) => l.id) : [])
                    }
                    className="rounded border-erp-border accent-[var(--erp-primary)]"
                  />
                </th>
              )}
              <th className="p-3.5">Event Timestamp</th>
              <th className="p-3.5">Operator Context</th>
              <th className="p-3.5">Component / Action</th>
              <th className="p-3.5">Change Description</th>
              <th className="p-3.5 text-center">Value Auditing Diff</th>
            </tr>
          </thead>
          <tbody className="text-erp-ink">
            {filteredLogs.length > 0 ? (
              filteredLogs.map((log) => {
                const actLower = String(log.action || "").toLowerCase();
                const categoryLabel = log.category || "Auth";
                const descLabel = log.description || log.action;
                const isDanger =
                  actLower === "delete" || actLower === "failed login" || actLower === "lockout";
                const isSuccess =
                  actLower === "payment" || actLower === "login" || actLower === "register";
                const isAuthNotice =
                  actLower === "logout" ||
                  actLower === "role change" ||
                  actLower === "status change" ||
                  actLower === "password reset";

                return (
                  <tr key={log.id} className="erp-table-row">
                    {onOpenExport && (
                      <td className="p-3.5">
                        <input
                          type="checkbox"
                          aria-label={`Select audit log ${log.id}`}
                          checked={selectedLogIds.includes(log.id)}
                          onChange={(e) =>
                            setSelectedLogIds((prev) =>
                              e.target.checked ? [...prev, log.id] : prev.filter((id) => id !== log.id)
                            )
                          }
                          className="rounded border-erp-border accent-[var(--erp-primary)]"
                        />
                      </td>
                    )}
                    <td className="p-3.5 whitespace-nowrap font-mono text-[10px] text-erp-muted tabular-nums">
                      <div className="flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 shrink-0" />
                        <span>{formatTimestampReadable(log.timestamp)}</span>
                      </div>
                    </td>

                    <td className="p-3.5">
                      <div className="font-bold text-erp-ink">{log.userEmail || log.userId}</div>
                      <div className="text-[10px] text-erp-muted font-semibold">
                        {log.userRole || `UID: ${log.userId}`}
                      </div>
                    </td>

                    <td className="p-3.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="bg-[var(--erp-bg-subtle)] border border-erp-border text-erp-muted px-2 py-0.5 rounded-md text-[9px] font-bold uppercase tracking-wider">
                          {categoryLabel}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[9px] font-bold border ${
                            isDanger
                              ? "bg-[var(--erp-danger-soft)] text-[var(--erp-danger-ink)] border-[var(--erp-danger-border)]"
                              : isSuccess
                              ? "bg-[var(--erp-success-soft)] text-[var(--erp-success-ink)] border-[var(--erp-success-border)]"
                              : isAuthNotice
                              ? "bg-[var(--erp-warning-soft)] text-[var(--erp-warning-ink)] border-[var(--erp-warning-border)]"
                              : "bg-[var(--erp-primary-soft)] text-erp-primary border-[var(--erp-primary-soft-border)]"
                          }`}
                        >
                          {log.action}
                        </span>
                      </div>
                    </td>

                    <td className="p-3.5 max-w-sm">
                      <p className="text-erp-ink leading-relaxed font-medium">{descLabel}</p>
                    </td>

                  <td className="p-3.5 text-center">
                    <div className="bg-[var(--erp-bg-subtle)] border border-erp-border p-2 rounded-[10px] inline-flex items-center gap-3 text-[10px] text-erp-muted font-mono text-left max-w-xs overflow-x-auto">
                      <div className="truncate max-w-[80px]">
                        <span className="block text-[8px] text-[var(--erp-danger-ink)] uppercase font-semibold">
                          Old Value
                        </span>
                        <span className="line-through">
                          {categoryLabel === "Auth" ? "Session" : descLabel.includes("Added") ? "—" : "Previous State"}
                        </span>
                      </div>
                      <ArrowLeftRight className="w-3 h-3 text-erp-muted shrink-0" />
                      <div className="truncate max-w-[80px]">
                        <span className="block text-[8px] text-[var(--erp-success-ink)] uppercase font-semibold">
                          New Value
                        </span>
                        <span className="text-erp-ink font-bold">
                          {actLower === "delete" || actLower === "purge"
                            ? "PURGED"
                            : categoryLabel === "Auth"
                            ? log.action
                            : "Updated State"}
                        </span>
                      </div>
                    </div>
                  </td>
                </tr>
              );
            })
          ) : (
            <tr>
              <td colSpan={onOpenExport ? 6 : 5} className="text-center p-12 text-erp-muted">
                No sequential audit trails logged matching criteria.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
        </div>
      )}
    </div>
  );
}
