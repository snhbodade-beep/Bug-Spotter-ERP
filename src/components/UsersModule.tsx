import React, { useState, useEffect, useRef } from "react";
import {
  Users,
  ShieldAlert,
  Search,
  Check,
  Trash2,
  UserPlus,
  Unlock,
  Eye,
  EyeOff,
  Download
} from "lucide-react";
import { ExportFilters, ExportScope, User, UserRole } from "../types";
import {
  checkPasswordStrength,
  clearFormDraft,
  formatRemainingLockTime,
  getRemainingLockMs,
  isAccountLocked,
  loadFormDraft,
  saveFormDraft
} from "../utils/authSecurity";

interface UsersModuleProps {
  currentUser: User | null;
  users: User[];
  canManageUsers: boolean;
  onAddUser: (payload: any) => Promise<{ success?: boolean; error?: string }> | any;
  onUpdateUser: (userId: string, payload: any) => Promise<{ success?: boolean; error?: string }> | any;
  onDeleteUser: (userId: string) => Promise<{ success?: boolean; error?: string }> | any;
  draftUserEmail?: string | null;
  onOpenExport?: (opts: {
    scope?: ExportScope;
    filters?: ExportFilters;
    selectedIds?: string[];
  }) => void;
}

const DRAFT_KEY = "users-provision";

export default function UsersModule({
  currentUser,
  users,
  canManageUsers,
  onAddUser,
  onUpdateUser,
  onDeleteUser,
  draftUserEmail,
  onOpenExport
}: UsersModuleProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [showAddUserModal, setShowAddUserModal] = useState(false);

  // Form states
  const [newUserName, setNewUserName] = useState("");
  const [newUserEmail, setNewUserEmail] = useState("");
  const [newUserPhone, setNewUserPhone] = useState("");
  const [newUserRole, setNewUserRole] = useState<UserRole>("Contributor");
  const [newUserPassword, setNewUserPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);

  const [formError, setFormError] = useState("");
  const [actionMessage, setActionMessage] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState<number>(Date.now());

  const draftInitializedRef = useRef(false);

  // Tick every 5s so lock remaining times stay current
  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 5000);
    return () => clearInterval(id);
  }, []);

  // Restore saved provision draft if any
  useEffect(() => {
    if (!draftUserEmail) return;
    const saved = loadFormDraft(draftUserEmail, DRAFT_KEY);
    if (saved) {
      if (saved.newUserName) setNewUserName(saved.newUserName);
      if (saved.newUserEmail) setNewUserEmail(saved.newUserEmail);
      if (saved.newUserPhone) setNewUserPhone(saved.newUserPhone);
      if (saved.newUserRole) setNewUserRole(saved.newUserRole);
      if (saved.showAddUserModal) setShowAddUserModal(true);
    }
    draftInitializedRef.current = true;
  }, [draftUserEmail]);

  // Auto-save provision draft (never store plaintext password in draft)
  useEffect(() => {
    if (!draftInitializedRef.current || !draftUserEmail) return;
    const hasUnsaved =
      showAddUserModal &&
      Boolean(newUserName.trim() || newUserEmail.trim() || newUserPhone.trim());
    if (hasUnsaved) {
      saveFormDraft(draftUserEmail, DRAFT_KEY, {
        showAddUserModal,
        newUserName,
        newUserEmail,
        newUserPhone,
        newUserRole
      });
    } else if (!showAddUserModal) {
      clearFormDraft(draftUserEmail, DRAFT_KEY);
    }
  }, [draftUserEmail, showAddUserModal, newUserName, newUserEmail, newUserPhone, newUserRole]);

  // Flush draft on timeout/switch event
  useEffect(() => {
    const handleFlush = () => {
      if (
        draftUserEmail &&
        showAddUserModal &&
        (newUserName.trim() || newUserEmail.trim() || newUserPhone.trim())
      ) {
        saveFormDraft(draftUserEmail, DRAFT_KEY, {
          showAddUserModal,
          newUserName,
          newUserEmail,
          newUserPhone,
          newUserRole
        });
      }
    };
    window.addEventListener("bugspotter:flush-drafts", handleFlush);
    return () => window.removeEventListener("bugspotter:flush-drafts", handleFlush);
  }, [draftUserEmail, showAddUserModal, newUserName, newUserEmail, newUserPhone, newUserRole]);

  const strength = checkPasswordStrength(newUserPassword);

  const filteredUsers = users.filter(
    (usr) =>
      usr.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      usr.email.toLowerCase().includes(searchQuery.toLowerCase()) ||
      usr.role.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    if (!canManageUsers) {
      setFormError("Only Super Admin can provision operator accounts.");
      return;
    }
    if (!newUserName.trim() || !newUserEmail.trim()) {
      setFormError("Operator full name and corporate email are required.");
      return;
    }
    if (!strength.isValid) {
      setFormError(`Password is too weak: ${strength.errors.join(", ")}.`);
      return;
    }

    const res = await onAddUser({
      name: newUserName.trim(),
      email: newUserEmail.trim(),
      mobile: newUserPhone.trim(),
      role: newUserRole,
      password: newUserPassword
    });

    if (res?.error) {
      setFormError(res.error);
      return;
    }

    clearFormDraft(draftUserEmail, DRAFT_KEY);
    setShowAddUserModal(false);
    setNewUserName("");
    setNewUserEmail("");
    setNewUserPhone("");
    setNewUserRole("Contributor");
    setNewUserPassword("");
    setActionMessage("Operator account provisioned successfully.");
    setTimeout(() => setActionMessage(""), 4000);
  };

  const handleUnlockUser = async (usr: User) => {
    if (!canManageUsers) return;
    const res = await onUpdateUser(usr.id, { unlock: true });
    if (res?.error) {
      setActionMessage(res.error);
    } else {
      setActionMessage(`Cleared lockout for ${usr.email}.`);
      setTimeout(() => setActionMessage(""), 4000);
    }
  };

  const handleConfirmDelete = async (usr: User) => {
    if (!canManageUsers) return;
    const res = await onDeleteUser(usr.id);
    setConfirmDeleteId(null);
    if (res?.error) {
      setActionMessage(res.error);
    } else {
      setActionMessage(`De-provisioned operator ${usr.name}.`);
      setTimeout(() => setActionMessage(""), 4000);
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
            <h2 className="text-xl font-bold text-erp-ink">Clearances &amp; User Directory</h2>
            <p className="text-xs text-erp-muted">
              Control dashboard operators, allocate credential role clearances, and manage lockouts.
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
          {canManageUsers && (
            <button
              onClick={() => {
                setFormError("");
                setShowAddUserModal(true);
              }}
              className="erp-btn-primary px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <UserPlus className="w-4 h-4" /> Provision Operator Account
            </button>
          )}
        </div>
      </div>

      {!canManageUsers && (
        <div className="bg-[var(--erp-warning-soft)] border border-[var(--erp-warning-border)] text-[var(--erp-warning-ink)] px-4 py-2.5 rounded-[12px] text-xs font-medium">
          Read-only view: Operator provisioning and role edits require Super Admin clearance.
        </div>
      )}

      {actionMessage && (
        <div className="bg-[var(--erp-primary-soft)] border border-[var(--erp-primary-soft-border)] text-erp-primary px-4 py-2.5 rounded-[12px] text-xs font-semibold">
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
              placeholder="Search operators name, email, credentials..."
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

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
          {filteredUsers.map((usr) => {
            const isMe = usr.email.toLowerCase() === currentUser?.email?.toLowerCase();
            const locked = isAccountLocked(usr.lockedUntil, nowTick);
            const lockRem = locked ? formatRemainingLockTime(getRemainingLockMs(usr.lockedUntil, nowTick)) : "";
            const isSelected = selectedUserIds.includes(usr.id);

            return (
              <div
                key={usr.id}
                className={`erp-kpi-card p-5 relative space-y-4 flex flex-col justify-between ${
                  isSelected ? "border-[var(--erp-primary)] ring-2 ring-[var(--erp-primary-soft)]" : ""
                }`}
              >
                <div className="space-y-3">
                  <div className="flex justify-between items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 mb-1.5">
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
                          className={`text-[10px] px-2 py-0.5 rounded-md font-bold uppercase tracking-wider inline-block border ${
                            usr.role === "Read-Only Management"
                              ? "bg-[var(--erp-accent-soft)] text-[var(--erp-accent-ink)] border-[var(--erp-accent-border)]"
                              : usr.role === "Super Admin"
                              ? "bg-[var(--erp-danger-soft)] text-[var(--erp-danger-ink)] border-[var(--erp-danger-border)]"
                              : "bg-[var(--erp-bg-subtle)] text-erp-muted border-erp-border"
                          }`}
                        >
                          {usr.role}
                        </span>
                      </div>
                      <h4 className="text-sm font-bold text-erp-ink flex items-center gap-1.5 flex-wrap">
                        <span>{usr.name}</span>
                        {isMe && (
                          <span className="text-[9px] bg-[var(--erp-primary-soft)] text-erp-primary border border-[var(--erp-primary-soft-border)] font-semibold px-1.5 py-0.5 rounded-md">
                            My Profile
                          </span>
                        )}
                      </h4>
                      <span className="text-xs text-erp-muted font-mono mt-0.5 block break-all">{usr.email}</span>
                    </div>
                  </div>

                  {locked && (
                    <div className="bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] text-[var(--erp-danger-ink)] text-[10px] font-semibold px-2.5 py-1.5 rounded-[10px] flex items-center justify-between gap-2 tabular-nums">
                      <span>Locked ({lockRem})</span>
                      {canManageUsers && (
                        <button
                          type="button"
                          onClick={() => handleUnlockUser(usr)}
                          className="inline-flex items-center gap-1 text-[var(--erp-danger-ink)] underline font-bold"
                        >
                          <Unlock className="w-3 h-3" /> Unlock
                        </button>
                      )}
                    </div>
                  )}

                  <div className="border-t border-erp-border pt-3 flex justify-between items-center text-[11px] text-erp-muted gap-2">
                    <div className="space-y-1">
                      <div>
                        Phone: <span className="font-mono tabular-nums text-erp-ink">{usr.mobile || "N/A"}</span>
                      </div>
                      <div>
                        Created: <span className="font-mono tabular-nums text-erp-ink">{usr.createdDate}</span>
                      </div>
                    </div>

                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-semibold shrink-0 border ${
                        usr.twoFactorEnabled
                          ? "bg-[var(--erp-success-soft)] text-[var(--erp-success-ink)] border-[var(--erp-success-border)]"
                          : "bg-[var(--erp-warning-soft)] text-[var(--erp-warning-ink)] border-[var(--erp-warning-border)]"
                      }`}
                    >
                      {usr.twoFactorEnabled ? "🔐 2FA On" : "🔓 2FA Off"}
                    </span>
                  </div>
                </div>

                {canManageUsers && !isMe && usr.role !== "Super Admin" && (
                  <div className="flex justify-end pt-3 text-xs border-t border-erp-border">
                    {confirmDeleteId === usr.id ? (
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] text-erp-muted">Confirm?</span>
                        <button
                          type="button"
                          onClick={() => handleConfirmDelete(usr)}
                          className="text-[var(--erp-danger-ink)] font-bold underline"
                        >
                          Yes
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="text-erp-muted underline"
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(usr.id)}
                        className="text-[var(--erp-danger-ink)] hover:underline font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> De-provision Operator
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* PRIVILEGES OVERRIDE MATRIX */}
      <div className="erp-card p-6 space-y-4">
        <div className="flex items-center gap-3 border-b border-erp-border pb-4">
          <div className="p-2 bg-[var(--erp-primary-soft)] text-erp-primary rounded-[10px] shrink-0">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-bold text-erp-ink text-sm">Clearances &amp; Dynamic Security Matrix</h3>
            <p className="text-xs text-erp-muted">
              Verifiable permissions mapped according to corporate authorization profiles.
            </p>
          </div>
        </div>

        <div className="erp-table-wrap overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="erp-table-head font-bold uppercase tracking-wider text-[10px]">
                <th className="p-3.5">Operations Permissions Context</th>
                <th className="p-3.5 text-center">Super Admin</th>
                <th className="p-3.5 text-center">Admin</th>
                <th className="p-3.5 text-center">Contributor (Staff)</th>
                <th className="p-3.5 text-center">Read-Only Management</th>
              </tr>
            </thead>
            <tbody className="text-erp-muted">
              <tr className="erp-table-row">
                <td className="p-3.5 font-semibold text-erp-ink">Users Clearances Management</td>
                <td className="p-3.5 text-center">
                  <Check className="w-4 h-4 text-[var(--erp-success)] mx-auto" />
                </td>
                <td className="p-3.5 text-center">—</td>
                <td className="p-3.5 text-center">—</td>
                <td className="p-3.5 text-center">—</td>
              </tr>
              <tr className="erp-table-row">
                <td className="p-3.5 font-semibold text-erp-ink">Institute Profile &amp; Settings Toggle</td>
                <td className="p-3.5 text-center">
                  <Check className="w-4 h-4 text-[var(--erp-success)] mx-auto" />
                </td>
                <td className="p-3.5 text-center">—</td>
                <td className="p-3.5 text-center">—</td>
                <td className="p-3.5 text-center">—</td>
              </tr>
              <tr className="erp-table-row">
                <td className="p-3.5 font-semibold text-erp-ink">Full Financials Access (Reports &amp; Audit Logs)</td>
                <td className="p-3.5 text-center">
                  <Check className="w-4 h-4 text-[var(--erp-success)] mx-auto" />
                </td>
                <td className="p-3.5 text-center">
                  <Check className="w-4 h-4 text-[var(--erp-success)] mx-auto" />
                </td>
                <td className="p-3.5 text-center">—</td>
                <td className="p-3.5 text-center">
                  <Check className="w-4 h-4 text-[var(--erp-success)] mx-auto" />
                </td>
              </tr>
              <tr className="erp-table-row">
                <td className="p-3.5 font-semibold text-erp-ink">Create / Edit Trainee Students &amp; Courses</td>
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
                <td className="p-3.5 font-semibold text-erp-ink">Purge / Delete Trainee Student Profile</td>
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
                <td className="p-3.5 font-semibold text-erp-ink">Collect Fee Receipts &amp; Record Expenses</td>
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
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* ADD USER MODAL DIALOG */}
      {showAddUserModal && canManageUsers && (
        <div className="fixed inset-0 bg-slate-950/65 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="erp-card max-w-md w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center border-b border-erp-border pb-3">
              <h4 className="text-sm font-bold text-erp-ink">Provision Operator Profile</h4>
              <button
                type="button"
                onClick={() => setShowAddUserModal(false)}
                className="text-erp-muted hover:text-erp-ink text-lg font-bold px-1.5 rounded-[8px] hover:bg-[var(--erp-bg-subtle)]"
              >
                &times;
              </button>
            </div>

            {formError && (
              <div className="bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] text-[var(--erp-danger-ink)] text-xs font-semibold px-3.5 py-2.5 rounded-[10px]">
                {formError}
              </div>
            )}

            <form onSubmit={handleCreateUser} className="space-y-4 text-xs">
              <div className="space-y-1">
                <label className="text-[11px] text-erp-muted font-semibold uppercase tracking-wider">
                  Operator Full Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Ramesh Patel"
                  value={newUserName}
                  onChange={(e) => setNewUserName(e.target.value)}
                  className="erp-input w-full p-2.5 text-xs"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-[11px] text-erp-muted font-semibold uppercase tracking-wider">
                    Corporate Email *
                  </label>
                  <input
                    type="email"
                    required
                    placeholder="e.g. ramesh@bugspotter.in"
                    value={newUserEmail}
                    onChange={(e) => setNewUserEmail(e.target.value)}
                    className="erp-input w-full p-2.5 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] text-erp-muted font-semibold uppercase tracking-wider">
                    Mobile Contact
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. +91 9988776655"
                    value={newUserPhone}
                    onChange={(e) => setNewUserPhone(e.target.value)}
                    className="erp-input w-full p-2.5 text-xs font-mono tabular-nums"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-erp-muted font-semibold uppercase tracking-wider">
                  Clearance Role Assignment
                </label>
                <select
                  value={newUserRole}
                  onChange={(e) => setNewUserRole(e.target.value as UserRole)}
                  className="erp-input w-full p-2.5 text-xs"
                >
                  <option value="Contributor">Contributor (Fees &amp; Expense Staff)</option>
                  <option value="Read-Only Management">Read-Only Management (View Only)</option>
                  <option value="Admin">Admin (Operations Manager)</option>
                  <option value="Counselor">Counselor (Enroller Access)</option>
                  <option value="Accountant">Accountant (Ledger Access)</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] text-erp-muted font-semibold uppercase tracking-wider">
                  Initial Strong Password *
                </label>
                <div className="relative">
                  <input
                    type={showNewPassword ? "text" : "password"}
                    required
                    placeholder="Min 8 chars, upper, lower, number, symbol"
                    value={newUserPassword}
                    onChange={(e) => setNewUserPassword(e.target.value)}
                    className="erp-input w-full p-2.5 pr-9 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword(!showNewPassword)}
                    className="absolute right-2.5 top-2.5 text-erp-muted hover:text-erp-ink"
                  >
                    {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                {/* Strength check indicator */}
                <div className="erp-subcard p-3 space-y-2">
                  <div className="flex justify-between text-[10px]">
                    <span className="font-bold text-erp-muted uppercase">Password Strength</span>
                    <span
                      className={`font-bold tabular-nums ${
                        strength.score <= 2
                          ? "text-[var(--erp-danger-ink)]"
                          : strength.score <= 4
                          ? "text-[var(--erp-warning-ink)]"
                          : "text-[var(--erp-success-ink)]"
                      }`}
                    >
                      {strength.label} ({strength.score}/5)
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-[var(--erp-border)] rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all ${
                        strength.score <= 2
                          ? "bg-[var(--erp-danger)]"
                          : strength.score <= 4
                          ? "bg-[var(--erp-warning)]"
                          : "bg-[var(--erp-success)]"
                      }`}
                      style={{ width: `${(strength.score / 5) * 100}%` }}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-1 text-[10px]">
                    <span className={strength.checks.minLength ? "text-[var(--erp-success-ink)]" : "text-erp-muted"}>
                      {strength.checks.minLength ? "✓" : "○"} 8+ chars
                    </span>
                    <span className={strength.checks.hasUpper ? "text-[var(--erp-success-ink)]" : "text-erp-muted"}>
                      {strength.checks.hasUpper ? "✓" : "○"} Uppercase
                    </span>
                    <span className={strength.checks.hasLower ? "text-[var(--erp-success-ink)]" : "text-erp-muted"}>
                      {strength.checks.hasLower ? "✓" : "○"} Lowercase
                    </span>
                    <span className={strength.checks.hasNumber ? "text-[var(--erp-success-ink)]" : "text-erp-muted"}>
                      {strength.checks.hasNumber ? "✓" : "○"} Number
                    </span>
                    <span className={strength.checks.hasSpecial ? "text-[var(--erp-success-ink)]" : "text-erp-muted"}>
                      {strength.checks.hasSpecial ? "✓" : "○"} Special char
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 text-xs pt-4 border-t border-erp-border">
                <button
                  type="button"
                  onClick={() => {
                    clearFormDraft(draftUserEmail, DRAFT_KEY);
                    setShowAddUserModal(false);
                  }}
                  className="erp-btn-secondary px-4 py-2 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!strength.isValid}
                  className="erp-btn-primary disabled:opacity-50 disabled:cursor-not-allowed px-5 py-2 font-semibold"
                >
                  Confirm Provisioning
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
