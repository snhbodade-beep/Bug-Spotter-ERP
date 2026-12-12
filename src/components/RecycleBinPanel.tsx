import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArchiveRestore,
  CheckCircle2,
  Clock,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2
} from "lucide-react";
import { Batch, RecycleBinCollectionName, RecycleBinEntry, User } from "../types";
import {
  bulkPurgeRecycleBinItemsDocs,
  bulkRestoreRecycleBinItemsDocs,
  loadRecycleBinItems,
  purgeRecycleBinItemDoc,
  restoreRecycleBinItemDoc
} from "../services/erpFirestore";
import { canAccessRecycleBin, canPurgeRecycleBin, formatTimestampReadable } from "../utils/rbac";
import { isExpiredForPurge } from "../utils/softDelete";

interface RecycleBinPanelProps {
  currentUser: User;
  batches: Batch[];
  onRefreshWorkspace?: () => Promise<void> | void;
}

const COLLECTION_LABELS: Record<RecycleBinCollectionName, string> = {
  students: "Students",
  courses: "Courses",
  batches: "Batches",
  facultyProfiles: "Faculty Profiles",
  teachers: "Teachers",
  teacherInvites: "Teacher Invites",
  batchAssignments: "Batch Assignments",
  trainerBatchAssignments: "Trainer Assignments",
  studentAttendanceSummary: "Attendance Summaries",
  recycleBinDocuments: "Documents & Files",
  users: "User Accounts",
  notifications: "Notifications"
};

function makeItemKey(item: Pick<RecycleBinEntry, "collection" | "id">): string {
  return `${item.collection}::${item.id}`;
}

export default function RecycleBinPanel({
  currentUser,
  batches,
  onRefreshWorkspace
}: RecycleBinPanelProps) {
  const [items, setItems] = useState<RecycleBinEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [collectionFilter, setCollectionFilter] = useState<"all" | RecycleBinCollectionName>("all");
  const [expiryFilter, setExpiryFilter] = useState<"all" | "expiring_soon" | "expired">("all");
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [purgeConfirm, setPurgeConfirm] = useState<
    | { mode: "single"; item: RecycleBinEntry }
    | { mode: "bulk"; items: RecycleBinEntry[]; label: string }
    | null
  >(null);

  const canView = canAccessRecycleBin(currentUser?.role);
  const canPurge = canPurgeRecycleBin(currentUser?.role);

  const fetchItems = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    setErrorMsg("");
    try {
      const data = await loadRecycleBinItems(currentUser);
      setItems(data);
      setSelectedKeys((prev) => {
        const valid = new Set(data.map(makeItemKey));
        return prev.filter((k) => valid.has(k));
      });
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to load Recycle Bin records.");
    } finally {
      setLoading(false);
    }
  }, [canView, currentUser]);

  useEffect(() => {
    fetchItems();
  }, [fetchItems]);

  const stats = useMemo(() => {
    let expiringSoon = 0;
    let expired = 0;
    const cols = new Set<string>();
    for (const item of items) {
      cols.add(item.collection);
      if (isExpiredForPurge(item.expiresAt)) {
        expired += 1;
      } else if (item.daysRemaining !== null && item.daysRemaining <= 7) {
        expiringSoon += 1;
      }
    }
    return {
      total: items.length,
      expiringSoon,
      expired,
      collections: cols.size
    };
  }, [items]);

  const expiredItems = useMemo(
    () => items.filter((item) => isExpiredForPurge(item.expiresAt)),
    [items]
  );

  const filteredItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return items.filter((item) => {
      if (collectionFilter !== "all" && item.collection !== collectionFilter) return false;
      const expired = isExpiredForPurge(item.expiresAt);
      if (expiryFilter === "expired" && !expired) return false;
      if (
        expiryFilter === "expiring_soon" &&
        (expired || item.daysRemaining === null || item.daysRemaining > 7)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.secondaryLabel.toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q) ||
        item.deletedByName.toLowerCase().includes(q) ||
        item.deletedByEmail.toLowerCase().includes(q) ||
        item.deleteReason.toLowerCase().includes(q) ||
        item.collection.toLowerCase().includes(q)
      );
    });
  }, [items, searchTerm, collectionFilter, expiryFilter]);

  const selectedItems = useMemo(() => {
    const set = new Set(selectedKeys);
    return items.filter((item) => set.has(makeItemKey(item)));
  }, [items, selectedKeys]);

  const handleRestoreSingle = async (item: RecycleBinEntry) => {
    const key = makeItemKey(item);
    setBusyKey(key);
    setErrorMsg("");
    setNotice("");
    try {
      await restoreRecycleBinItemDoc(currentUser, item, { batches });
      setNotice(`Restored "${item.label}" (${COLLECTION_LABELS[item.collection]}) back to active workspace.`);
      await fetchItems();
      await onRefreshWorkspace?.();
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to restore record.");
    } finally {
      setBusyKey(null);
    }
  };

  const handleBulkRestore = async () => {
    if (selectedItems.length === 0) return;
    setBusyKey("bulk-restore");
    setErrorMsg("");
    setNotice("");
    try {
      const count = await bulkRestoreRecycleBinItemsDocs(currentUser, selectedItems, { batches });
      setSelectedKeys([]);
      setNotice(`Restored ${count} record${count === 1 ? "" : "s"} from the Recycle Bin.`);
      await fetchItems();
      await onRefreshWorkspace?.();
    } catch (err: any) {
      setErrorMsg(err?.message || "Bulk restore failed.");
    } finally {
      setBusyKey(null);
    }
  };

  const handleConfirmPurge = async () => {
    if (!purgeConfirm || !canPurge) return;
    setErrorMsg("");
    setNotice("");
    try {
      if (purgeConfirm.mode === "single") {
        setBusyKey(makeItemKey(purgeConfirm.item));
        await purgeRecycleBinItemDoc(currentUser, purgeConfirm.item);
        setNotice(`Permanently purged "${purgeConfirm.item.label}" from Firestore.`);
      } else {
        setBusyKey("bulk-purge");
        const count = await bulkPurgeRecycleBinItemsDocs(currentUser, purgeConfirm.items);
        setSelectedKeys([]);
        setNotice(`Permanently purged ${count} record${count === 1 ? "" : "s"} from Firestore.`);
      }
      setPurgeConfirm(null);
      await fetchItems();
      await onRefreshWorkspace?.();
    } catch (err: any) {
      setErrorMsg(err?.message || "Permanent purge failed.");
    } finally {
      setBusyKey(null);
    }
  };

  if (!canView) {
    return (
      <div className="erp-card p-6 text-center space-y-2">
        <ShieldAlert className="w-6 h-6 text-[var(--erp-danger)] mx-auto" />
        <h3 className="text-sm font-bold text-erp-ink">Access Restricted</h3>
        <p className="text-xs text-erp-muted">
          Only Super Admin and Admin accounts can inspect or restore deleted records.
        </p>
      </div>
    );
  }

  return (
    <div id="recycle-bin-panel" className="space-y-6">
      {/* Header */}
      <div className="erp-card p-6 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 bg-[var(--erp-primary-soft)] text-erp-primary rounded-[12px] shrink-0">
            <ArchiveRestore className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-erp-ink">Recycle Bin &amp; Soft-Delete Recovery</h2>
            <p className="text-xs text-erp-muted mt-0.5">
              Restore deleted students, courses, batches, faculty, and documents before their retention window expires.
              Financial records (<span className="font-mono">payments</span>,{" "}
              <span className="font-mono">trainerPayroll</span>, <span className="font-mono">expenses</span>) are protected and never deleted.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canPurge && expiredItems.length > 0 && (
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() =>
                setPurgeConfirm({
                  mode: "bulk",
                  items: expiredItems,
                  label: `${expiredItems.length} expired Recycle Bin record${expiredItems.length === 1 ? "" : "s"}`
                })
              }
              className="px-3.5 py-2 rounded-[10px] text-xs font-semibold bg-[var(--erp-danger-soft)] text-[var(--erp-danger-ink)] border border-[var(--erp-danger-border)] hover:brightness-95 inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Purge Expired ({expiredItems.length})</span>
            </button>
          )}

          <button
            type="button"
            disabled={loading || busyKey !== null}
            onClick={fetchItems}
            className="erp-btn-secondary px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh Bin</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="erp-kpi-card p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-erp-muted">Deleted Records</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-erp-ink mt-1">
            {stats.total}
          </div>
          <div className="text-[11px] text-erp-muted mt-0.5">Recoverable items</div>
        </div>
        <div className="erp-kpi-card p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-erp-muted">Expiring (&le; 7d)</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-[var(--erp-warning-ink)] mt-1">
            {stats.expiringSoon}
          </div>
          <div className="text-[11px] text-erp-muted mt-0.5">Prioritize review</div>
        </div>
        <div className="erp-kpi-card p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-erp-muted">Expired Window</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-[var(--erp-danger-ink)] mt-1">
            {stats.expired}
          </div>
          <div className="text-[11px] text-erp-muted mt-0.5">Queued for daily purge</div>
        </div>
        <div className="erp-kpi-card p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-erp-muted">Entity Modules</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-erp-primary mt-1">
            {stats.collections}
          </div>
          <div className="text-[11px] text-erp-muted mt-0.5">Active collections represented</div>
        </div>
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

      {/* Filter Toolbar & Bulk Bar */}
      <div className="erp-card p-5 space-y-4">
        <div className="erp-subcard grid grid-cols-1 md:grid-cols-3 gap-3 p-3.5 text-xs">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-erp-muted absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search name, ID, actor, reason..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="erp-input w-full pl-9 pr-3 py-2 text-xs"
            />
          </div>

          <select
            value={collectionFilter}
            onChange={(e) => setCollectionFilter(e.target.value as "all" | RecycleBinCollectionName)}
            className="erp-input px-3 py-2 text-xs"
            aria-label="Filter Recycle Bin by module"
          >
            <option value="all">All Deleted Modules ({items.length})</option>
            {(Object.keys(COLLECTION_LABELS) as RecycleBinCollectionName[]).map((col) => (
              <option key={col} value={col}>
                {COLLECTION_LABELS[col]}
              </option>
            ))}
          </select>

          <select
            value={expiryFilter}
            onChange={(e) => setExpiryFilter(e.target.value as "all" | "expiring_soon" | "expired")}
            className="erp-input px-3 py-2 text-xs"
            aria-label="Filter Recycle Bin by expiry state"
          >
            <option value="all">All Retention Windows</option>
            <option value="expiring_soon">Expiring Within 7 Days</option>
            <option value="expired">Retention Expired</option>
          </select>
        </div>

        {selectedItems.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-[10px] bg-[var(--erp-primary-soft)] border border-[var(--erp-primary-soft-border)] text-xs">
            <span className="font-semibold text-erp-ink tabular-nums">
              {selectedItems.length} item{selectedItems.length === 1 ? "" : "s"} selected
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={handleBulkRestore}
                className="erp-btn-primary px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <ArchiveRestore className="w-3.5 h-3.5" />
                <span>{busyKey === "bulk-restore" ? "Restoring..." : "Restore Selected"}</span>
              </button>
              {canPurge && (
                <button
                  type="button"
                  disabled={busyKey !== null}
                  onClick={() =>
                    setPurgeConfirm({
                      mode: "bulk",
                      items: selectedItems,
                      label: `${selectedItems.length} selected Recycle Bin record${selectedItems.length === 1 ? "" : "s"}`
                    })
                  }
                  className="px-3 py-1.5 rounded-[8px] text-xs font-semibold bg-[var(--erp-danger)] text-white hover:opacity-90 inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Purge Permanently</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Table */}
        <div className="erp-table-wrap overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="erp-table-head font-bold uppercase tracking-wider text-[10px]">
                <th className="p-3.5 w-9">
                  <input
                    type="checkbox"
                    aria-label="Select all visible Recycle Bin rows"
                    checked={
                      filteredItems.length > 0 &&
                      filteredItems.every((item) => selectedKeys.includes(makeItemKey(item)))
                    }
                    onChange={(e) => {
                      const visibleKeys = filteredItems.map(makeItemKey);
                      setSelectedKeys(e.target.checked ? visibleKeys : []);
                    }}
                    className="rounded border-erp-border accent-[var(--erp-primary)]"
                  />
                </th>
                <th className="p-3.5">Module / Record</th>
                <th className="p-3.5">Deleted By</th>
                <th className="p-3.5">Deleted &amp; Reason</th>
                <th className="p-3.5">Retention</th>
                <th className="p-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="text-erp-ink">
              {loading ? (
                <tr>
                  <td colSpan={6} className="p-10 text-center text-erp-muted">
                    Scanning recoverable collections...
                  </td>
                </tr>
              ) : filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-10 text-center text-erp-muted">
                    No deleted records match the selected filters.
                  </td>
                </tr>
              ) : (
                filteredItems.map((item) => {
                  const key = makeItemKey(item);
                  const expired = isExpiredForPurge(item.expiresAt);
                  const isSoon = !expired && item.daysRemaining !== null && item.daysRemaining <= 7;
                  const isRowBusy = busyKey === key;

                  return (
                    <tr key={key} className="erp-table-row">
                      <td className="p-3.5">
                        <input
                          type="checkbox"
                          aria-label={`Select ${item.label}`}
                          checked={selectedKeys.includes(key)}
                          onChange={(e) =>
                            setSelectedKeys((prev) =>
                              e.target.checked ? [...prev, key] : prev.filter((k) => k !== key)
                            )
                          }
                          className="rounded border-erp-border accent-[var(--erp-primary)]"
                        />
                      </td>

                      <td className="p-3.5">
                        <div className="flex flex-wrap items-center gap-1.5 mb-1">
                          <span className="px-2 py-0.5 rounded-md text-[9px] font-bold uppercase tracking-wider bg-[var(--erp-primary-soft)] text-erp-primary border border-[var(--erp-primary-soft-border)]">
                            {COLLECTION_LABELS[item.collection] || item.collection}
                          </span>
                          <span className="font-mono text-[10px] text-erp-muted">{item.id}</span>
                        </div>
                        <div className="font-bold text-erp-ink">{item.label}</div>
                        {item.secondaryLabel && (
                          <div className="text-[11px] text-erp-muted truncate max-w-xs">
                            {item.secondaryLabel}
                          </div>
                        )}
                      </td>

                      <td className="p-3.5">
                        <div className="font-semibold text-erp-ink">{item.deletedByName || "Admin"}</div>
                        <div className="text-[11px] text-erp-muted font-mono">
                          {item.deletedByEmail || item.deletedBy || "—"}
                        </div>
                        <div className="text-[10px] text-erp-primary font-semibold uppercase">
                          {item.deletedByRole}
                        </div>
                      </td>

                      <td className="p-3.5 max-w-xs">
                        <div className="font-mono text-[11px] text-erp-muted tabular-nums flex items-center gap-1">
                          <Clock className="w-3 h-3 shrink-0" />
                          <span>{item.deletedAt ? formatTimestampReadable(item.deletedAt) : "—"}</span>
                        </div>
                        <div className="text-xs text-erp-ink mt-1 break-words">
                          {item.deleteReason || <span className="text-erp-muted">No reason recorded</span>}
                        </div>
                      </td>

                      <td className="p-3.5 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border tabular-nums ${
                            expired
                              ? "bg-[var(--erp-danger-soft)] text-[var(--erp-danger-ink)] border-[var(--erp-danger-border)]"
                              : isSoon
                              ? "bg-[var(--erp-warning-soft)] text-[var(--erp-warning-ink)] border-[var(--erp-warning-border)]"
                              : "bg-[var(--erp-bg-subtle)] text-erp-muted border-erp-border"
                          }`}
                        >
                          {expired
                            ? "Expired"
                            : item.daysRemaining !== null
                            ? `${item.daysRemaining}d left`
                            : "Retained"}
                        </span>
                        {item.expiresAt && (
                          <div className="text-[10px] text-erp-muted font-mono mt-1 tabular-nums">
                            {formatTimestampReadable(item.expiresAt)}
                          </div>
                        )}
                      </td>

                      <td className="p-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() => handleRestoreSingle(item)}
                            className="erp-btn-secondary px-2.5 py-1.5 text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                          >
                            <ArchiveRestore className="w-3.5 h-3.5 text-[var(--erp-success)]" />
                            <span>{isRowBusy ? "Restoring..." : "Restore"}</span>
                          </button>

                          {canPurge && (
                            <button
                              type="button"
                              disabled={busyKey !== null}
                              onClick={() => setPurgeConfirm({ mode: "single", item })}
                              className="px-2.5 py-1.5 rounded-[8px] text-[11px] font-semibold bg-[var(--erp-danger-soft)] text-[var(--erp-danger-ink)] border border-[var(--erp-danger-border)] hover:brightness-95 inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Purge</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Permanent Purge Confirmation Modal */}
      {purgeConfirm && canPurge && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="erp-card w-full max-w-md p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-[10px] bg-[var(--erp-danger-soft)] text-[var(--erp-danger)] shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-erp-ink">Confirm Permanent Purge</h3>
                <p className="text-xs text-erp-muted mt-1 leading-relaxed">
                  You are about to permanently delete{" "}
                  <span className="font-semibold text-erp-ink">
                    {purgeConfirm.mode === "single" ? purgeConfirm.item.label : purgeConfirm.label}
                  </span>
                  . This action cannot be undone from the Recycle Bin.
                </p>
              </div>
            </div>

            <div className="erp-subcard p-3 text-[11px] text-erp-muted">
              Linked soft-deleted projection records will also be purged. Historical financial receipts (
              <span className="font-mono">payments</span>, <span className="font-mono">trainerPayroll</span>,{" "}
              <span className="font-mono">expenses</span>) are protected and remain untouched.
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={() => setPurgeConfirm(null)}
                className="erp-btn-secondary px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={handleConfirmPurge}
                className="px-4 py-2 rounded-[10px] text-xs font-bold bg-[var(--erp-danger)] text-white hover:opacity-90 inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{busyKey ? "Purging..." : "Delete Permanently"}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
