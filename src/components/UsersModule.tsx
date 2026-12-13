import React, { useState } from "react";
import {
  Users,
  ShieldAlert,
  Search,
  Check,
  Download,
  UserCheck,
  UserX,
  Clock,
  ShieldCheck
} from "lucide-react";
import { AccountStatus, ExportFilters, ExportScope, User, UserRole } from "../types";
import {
  CANONICAL_ROLES,
  formatTimestampReadable,
  getRoleMeta,
  normalizeAccountStatus,
  REQUESTABLE_ROLES
} from "../utils/rbac";

interface UsersModuleProps {
  currentUser: User | null;
  users: User[];
  canManageUsers: boolean;
  onUpdateUserRoleOrStatus: (
    targetUser: User,
    payload: { role?: UserRole; status?: AccountStatus }
  ) => Promise<{ success?: boolean; error?: string }>;
  onOpenExport?: (opts: {
    scope?: ExportScope;
    filters?: ExportFilters;
    selectedIds?: string[];
  }) => void;
}

export default function UsersModule({
  currentUser,
  users,
  canManageUsers,
  onUpdateUserRoleOrStatus,
  onOpenExport
}: UsersModuleProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [actionMessage, setActionMessage] = useState("");
  const [actionError, setActionError] = useState("");
  const [busyUid, setBusyUid] = useState<string | null>(null);

  const q = searchQuery.toLowerCase();
  const filteredUsers = users.filter(
    (usr) =>
      (usr.name || "").toLowerCase().includes(q) ||
      (usr.email || "").toLowerCase().includes(q) ||
      (usr.role || usr.requestedRole || "unassigned").toLowerCase().includes(q) ||
      (usr.status || "").toLowerCase().includes(q)
  );

  const handleRoleChange = async (usr: User, nextRole: UserRole) => {
    if (!canManageUsers || nextRole === usr.role) return;
    setActionError("");
    setActionMessage("");
    setBusyUid(usr.uid || usr.id);
    const res = await onUpdateUserRoleOrStatus(usr, { role: nextRole });
    setBusyUid(null);
    if (res?.error) {
      setActionError(res.error);
    } else {
      setActionMessage(`Updated role for ${usr.name} (${usr.email}) to ${nextRole}.`);
      setTimeout(() => setActionMessage(""), 4500);
    }
  };

  const handleToggleStatus = async (usr: User) => {
    if (!canManageUsers) return;
    const isActive = normalizeAccountStatus(usr.status) === "active";
    const nextStatus: AccountStatus = isActive ? "disabled" : "active";
    setActionError("");
    setActionMessage("");
    setBusyUid(usr.uid || usr.id);
    const res = await onUpdateUserRoleOrStatus(usr, { status: nextStatus });
    setBusyUid(null);
    if (res?.error) {
      setActionError(res.error);
    } else {
      setActionMessage(
        `${nextStatus === "disabled" ? "Disabled" : "Enabled"} account for ${usr.name} (${usr.email}).`
      );
      setTimeout(() => setActionMessage(""), 4500);
    }
  };

  return (
    <div id="users-directory-desk" className="space-y-6">
      {/* Top control header */}
      <div className="erp-card p-6 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-[var(--erp-primary-soft)] text-erp-primary rounded-[12px] shrink-0">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-erp-ink">User Management &amp; Role Clearances</h2>
            <p className="text-xs text-erp-muted">
              Inspect registered accounts, assign RBAC roles, and enable or disable user access.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {onOpenExport && (
            <button
              type="button"
              onClick={() =>
                onOpenExport({
                  scope: selectedUserIds.length > 0 ? "selected" : searchQuery.trim() ? "filtered" : "all",
                  selectedIds: selectedUserIds,
                  filters: searchQuery.trim() ? { studentQuery: searchQuery.trim() } : {}
                })
              }
              className="erp-btn-secondary px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{selectedUserIds.length > 0 ? `Export (${selectedUserIds.length})` : "Export Users"}</span>
            </button>
          )}
        </div>
      </div>

      {!canManageUsers && (
        <div className="bg-[var(--erp-warning-soft)] border border-[var(--erp-warning-border)] text-[var(--erp-warning-ink)] px-4 py-2.5 rounded-[12px] text-xs font-medium">
          View-only directory: Only <span className="font-bold">SUPER_ADMIN</span> can change user roles or enable/disable accounts.
        </div>
      )}

      {actionError && (
        <div className="bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] text-[var(--erp-danger-ink)] px-4 py-2.5 rounded-[12px] text-xs font-semibold">
          {actionError}
        </div>
      )}

      {actionMessage && (
        <div className="bg-[var(--erp-success-soft)] border border-[var(--erp-success-border)] text-[var(--erp-success-ink)] px-4 py-2.5 rounded-[12px] text-xs font-semibold">
          {actionMessage}
        </div>
      )}

      {/* SEARCH AND DIRECTORY CARDS */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative text-xs w-full max-w-sm">
            <Search className="w-4 h-4 text-erp-muted absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search users by name, email, role, status..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="erp-input w-full pl-9 pr-3 py-2 text-xs"
            />
          </div>
          {onOpenExport && filteredUsers.length > 0 && (
            <label className="inline-flex items-center gap-1.5 text-xs text-erp-muted cursor-pointer">
              <input
                type="checkbox"
                checked={filteredUsers.every((u) => selectedUserIds.includes(u.id))}
                onChange={(e) =>
                  setSelectedUserIds(e.target.checked ? filteredUsers.map((u) => u.id) : [])
                }
                className="rounded border-erp-border accent-[var(--erp-primary)]"
              />
              <span className="tabular-nums">Select all visible ({filteredUsers.length})</span>
            </label>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredUsers.map((usr) => {
            const isMe =
              (usr.uid || usr.id) === (currentUser?.uid || currentUser?.id) ||
              usr.email.toLowerCase() === currentUser?.email?.toLowerCase();
            const isSelected = selectedUserIds.includes(usr.id);
            const roleMeta = getRoleMeta(usr.role);
            const normStatus = normalizeAccountStatus(usr.status);
            const requestedRoleLabel =
              REQUESTABLE_ROLES.find((r) => r.value === usr.requestedRole)?.label || usr.requestedRole;
            const isBusy = busyUid === (usr.uid || usr.id);

            return (
              <div
                key={usr.id}
                className={`erp-kpi-card p-5 relative space-y-4 flex flex-col justify-between ${
                  isSelected ? "border-[var(--erp-primary)] ring-2 ring-[var(--erp-primary-soft)]" : ""
                } ${normStatus === "disabled" ? "opacity-80" : ""}`}
              >
                <div className="space-y-3">
                  <div className="flex justify-between items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 mb-2">
                        {onOpenExport && (
                          <input
                            type="checkbox"
                            aria-label={`Select user ${usr.name}`}
                            checked={isSelected}
                            onChange={(e) =>
                              setSelectedUserIds((prev) =>
                                e.target.checked ? [...prev, usr.id] : prev.filter((id) => id !== usr.id)
                              )
                            }
                            className="rounded border-erp-border accent-[var(--erp-primary)]"
                          />
                        )}
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-md font-bold uppercase tracking-wider inline-block border ${roleMeta.badgeClasses}`}
                        >
                          {roleMeta.label}
                        </span>
                        {!usr.role && requestedRoleLabel && (
                          <span className="text-[10px] px-2 py-0.5 rounded-md font-semibold inline-block border bg-[var(--erp-primary-soft)] text-erp-primary border-[var(--erp-primary-soft-border)]">
                            Requested: {requestedRoleLabel}
                          </span>
                        )}
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-md font-bold uppercase tracking-wider inline-block border ${
                            normStatus === "active"
                              ? "bg-[var(--erp-success-soft)] text-[var(--erp-success-ink)] border-[var(--erp-success-border)]"
                              : normStatus === "pending"
                              ? "bg-[var(--erp-warning-soft)] text-[var(--erp-warning-ink)] border-[var(--erp-warning-border)]"
                              : "bg-[var(--erp-danger-soft)] text-[var(--erp-danger-ink)] border-[var(--erp-danger-border)]"
                          }`}
                        >
                          {usr.status}
                        </span>
                      </div>

                      <h4 className="text-sm font-bold text-erp-ink flex items-center gap-1.5 flex-wrap">
                        <span>{usr.name}</span>
                        {isMe && (
                          <span className="text-[9px] bg-[var(--erp-primary-soft)] text-erp-primary border border-[var(--erp-primary-soft-border)] font-semibold px-1.5 py-0.5 rounded-md">
                            You
                          </span>
                        )}
                      </h4>
                      <span className="text-xs text-erp-muted font-mono mt-0.5 block break-all">{usr.email}</span>
                    </div>
                  </div>

                  <div className="border-t border-erp-border pt-3 space-y-1.5 text-[11px] text-erp-muted">
                    <div className="flex justify-between items-center gap-2">
                      <span>Auth Provider:</span>
                      <span className="font-mono font-semibold text-erp-ink uppercase">
                        {usr.authProvider || "password"}
                      </span>
                    </div>
                    <div className="flex justify-between items-center gap-2">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" /> Last Login:
                      </span>
                      <span className="font-mono text-erp-ink tabular-nums text-[10px]">
                        {formatTimestampReadable(usr.lastLoginAt || usr.createdAt)}
                      </span>
                    </div>
                    <div className="flex justify-between items-center gap-2">
                      <span>Created:</span>
                      <span className="font-mono text-erp-ink tabular-nums text-[10px]">
                        {formatTimestampReadable(usr.createdAt)}
                      </span>
                    </div>
                  </div>
                </div>

                {canManageUsers && !isMe && (
                  <div className="space-y-3 pt-3 text-xs border-t border-erp-border">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-erp-muted font-semibold">Assign Role:</span>
                      <select
                        value={usr.role ?? ""}
                        disabled={isBusy}
                        onChange={(e) => {
                          if (!e.target.value) return;
                          handleRoleChange(usr, e.target.value as UserRole);
                        }}
                        aria-label={`Assign role for ${usr.name}`}
                        className="erp-input px-2.5 py-1.5 text-[11px] font-semibold disabled:opacity-50"
                      >
                        {!usr.role && (
                          <option value="" disabled>
                            -- Pending Approval --
                          </option>
                        )}
                        {CANONICAL_ROLES.map((roleOpt) => (
                          <option key={roleOpt} value={roleOpt}>
                            {roleOpt}
                          </option>
                        ))}
                      </select>
                    </div>

                    {normStatus === "pending" ? (
                      <div className="p-2 rounded-[8px] bg-[var(--erp-warning-soft)] border border-[var(--erp-warning-border)] text-[var(--erp-warning-ink)] text-[11px] font-medium text-center">
                        Pending Access Request &mdash; approve or reject in Courses/Batches &rarr; Faculty Management &rarr; Requests &amp; Access.
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleToggleStatus(usr)}
                        className={`w-full py-2 px-3 rounded-[10px] text-xs font-semibold inline-flex items-center justify-center gap-1.5 border transition-all cursor-pointer disabled:opacity-50 ${
                          normStatus === "active"
                            ? "bg-[var(--erp-danger-soft)] text-[var(--erp-danger-ink)] border-[var(--erp-danger-border)] hover:brightness-95"
                            : "bg-[var(--erp-success-soft)] text-[var(--erp-success-ink)] border-[var(--erp-success-border)] hover:brightness-95"
                        }`}
                      >
                        {normStatus === "active" ? (
                          <>
                            <UserX className="w-3.5 h-3.5" />
                            <span>{isBusy ? "Updating..." : "Disable User"}</span>
                          </>
                        ) : (
                          <>
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>{isBusy ? "Updating..." : "Enable User"}</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                )}

                {canManageUsers && isMe && (
                  <div className="pt-3 border-t border-erp-border text-[11px] text-erp-muted flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-erp-primary shrink-0" />
                    <span>Active SUPER_ADMIN session (role &amp; status protected from self-lockout).</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* RBAC PERMISSIONS MATRIX */}
      <div className="erp-card p-6 space-y-4">
        <div className="flex items-center gap-3 border-b border-erp-border pb-4">
          <div className="p-2 bg-[var(--erp-primary-soft)] text-erp-primary rounded-[10px] shrink-0">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-bold text-erp-ink text-sm">BugSpotter RBAC Authorization Matrix</h3>
            <p className="text-xs text-erp-muted">
              Enforced simultaneously by Cloud Firestore security rules and protected application routes.
            </p>
          </div>
        </div>

        <div className="erp-table-wrap overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="erp-table-head font-bold uppercase tracking-wider text-[10px]">
                <th className="p-3.5">Capability / Resource</th>
                <th className="p-3.5 text-center">SUPER_ADMIN</th>
                <th className="p-3.5 text-center">ADMIN</th>
                <th className="p-3.5 text-center">CONTRIBUTOR</th>
                <th className="p-3.5 text-center">READ_ONLY_MANAGEMENT</th>
                <th className="p-3.5 text-center">TEACHER</th>
              </tr>
            </thead>
            <tbody className="text-erp-muted">
              <tr className="erp-table-row">
                <td className="p-3.5 font-semibold text-erp-ink">Change User Roles &amp; Enable/Disable Accounts</td>
                <td className="p-3.5 text-center">
                  <Check className="w-4 h-4 text-[var(--erp-success)] mx-auto" />
                </td>
                <td className="p-3.5 text-center">—</td>
                <td className="p-3.5 text-center">—</td>
                <td className="p-3.5 text-center">—</td>
                <td className="p-3.5 text-center">—</td>
              </tr>
              <tr className="erp-table-row">
                <td className="p-3.5 font-semibold text-erp-ink">Global Institute Settings &amp; Factory Reset</td>
                <td className="p-3.5 text-center">
                  <Check className="w-4 h-4 text-[var(--erp-success)] mx-auto" />
                </td>
                <td className="p-3.5 text-center">—</td>
                <td className="p-3.5 text-center">—</td>
                <td className="p-3.5 text-center">—</td>
                <td className="p-3.5 text-center">—</td>
              </tr>
              <tr className="erp-table-row">
                <td className="p-3.5 font-semibold text-erp-ink">View Users Directory &amp; Full Audit Logs</td>
                <td className="p-3.5 text-center">
                  <Check className="w-4 h-4 text-[var(--erp-success)] mx-auto" />
                </td>
                <td className="p-3.5 text-center">
                  <Check className="w-4 h-4 text-[var(--erp-success)] mx-auto" />
                </td>
                <td className="p-3.5 text-center">—</td>
                <td className="p-3.5 text-center">—</td>
                <td className="p-3.5 text-center">—</td>
              </tr>
              <tr className="erp-table-row">
                <td className="p-3.5 font-semibold text-erp-ink">Create Records (Students, Courses, Fees, Expenses)</td>
                <td className="p-3.5 text-center">
                  <Check className="w-4 h-4 text-[var(--erp-success)] mx-auto" />
                </td>
                <td className="p-3.5 text-center">
                  <Check className="w-4 h-4 text-[var(--erp-success)] mx-auto" />
                </td>
                <td className="p-3.5 text-center">
                  <Check className="w-4 h-4 text-[var(--erp-success)] mx-auto" />
                </td>
                <td className="p-3.5 text-center">—</td>
                <td className="p-3.5 text-center">—</td>
              </tr>
              <tr className="erp-table-row">
                <td className="p-3.5 font-semibold text-erp-ink">Edit &amp; Delete Existing Records</td>
                <td className="p-3.5 text-center font-semibold text-erp-ink">Any Record</td>
                <td className="p-3.5 text-center font-semibold text-erp-ink">Any Record</td>
                <td className="p-3.5 text-center font-semibold text-[var(--erp-success-ink)]">Own Records Only</td>
                <td className="p-3.5 text-center">—</td>
                <td className="p-3.5 text-center font-semibold text-[var(--erp-warning-ink)]">Assigned Batches Only</td>
              </tr>
              <tr className="erp-table-row">
                <td className="p-3.5 font-semibold text-erp-ink">View Dashboards &amp; Financial Reports</td>
                <td className="p-3.5 text-center">
                  <Check className="w-4 h-4 text-[var(--erp-success)] mx-auto" />
                </td>
                <td className="p-3.5 text-center">
                  <Check className="w-4 h-4 text-[var(--erp-success)] mx-auto" />
                </td>
                <td className="p-3.5 text-center">
                  <Check className="w-4 h-4 text-[var(--erp-success)] mx-auto" />
                </td>
                <td className="p-3.5 text-center">
                  <Check className="w-4 h-4 text-[var(--erp-success)] mx-auto" />
                </td>
                <td className="p-3.5 text-center font-semibold text-[var(--erp-warning-ink)]">No Finance / Own Batches</td>
              </tr>
              <tr className="erp-table-row">
                <td className="p-3.5 font-semibold text-erp-ink">Recycle Bin Inspection &amp; Soft-Delete Restore</td>
                <td className="p-3.5 text-center">
                  <Check className="w-4 h-4 text-[var(--erp-success)] mx-auto" />
                </td>
                <td className="p-3.5 text-center">
                  <Check className="w-4 h-4 text-[var(--erp-success)] mx-auto" />
                </td>
                <td className="p-3.5 text-center">—</td>
                <td className="p-3.5 text-center">—</td>
                <td className="p-3.5 text-center">—</td>
              </tr>
              <tr className="erp-table-row">
                <td className="p-3.5 font-semibold text-erp-ink">Permanent Purge &amp; Full Cloud Backup / Restore</td>
                <td className="p-3.5 text-center">
                  <Check className="w-4 h-4 text-[var(--erp-success)] mx-auto" />
                </td>
                <td className="p-3.5 text-center">—</td>
                <td className="p-3.5 text-center">—</td>
                <td className="p-3.5 text-center">—</td>
                <td className="p-3.5 text-center">—</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
