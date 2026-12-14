import React, { useState } from "react";
import {
  Award,
  Clock,
  LogOut,
  RefreshCw,
  ShieldAlert,
  UserCheck,
  XCircle
} from "lucide-react";
import { TeacherProfile, User } from "../types";
import { getRoleMeta, normalizeAccountStatus, REQUESTABLE_ROLES } from "../utils/rbac";
import BugSpotterLogo from "./BugSpotterLogo";

interface PendingApprovalScreenProps {
  currentUser: User;
  teacherProfile?: TeacherProfile | null;
  statusNotice?: string;
  onRefreshStatus: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

export default function PendingApprovalScreen({
  currentUser,
  teacherProfile,
  statusNotice,
  onRefreshStatus,
  onSignOut
}: PendingApprovalScreenProps) {
  const [refreshing, setRefreshing] = useState(false);

  const normalizedStatus = normalizeAccountStatus(currentUser.status);
  const isRejected =
    normalizedStatus === "rejected" || teacherProfile?.approvalStatus === "Rejected";

  const requestedRoleLabel =
    REQUESTABLE_ROLES.find((r) => r.value === currentUser.requestedRole)?.label ||
    currentUser.requestedRole ||
    "Staff Member";
  const effectiveRoleLabel = currentUser.role
    ? getRoleMeta(currentUser.role).label
    : `Requested: ${requestedRoleLabel}`;

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefreshStatus();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="min-h-screen erp-network-bg font-sans flex flex-col justify-center items-center p-4 sm:p-6 antialiased relative overflow-hidden">
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-28 -right-24 w-96 h-96 rounded-full bg-[#22d3ee]/14 blur-3xl"></div>
        <div className="absolute -bottom-28 -left-24 w-96 h-96 rounded-full bg-[#0ea5e9]/12 blur-3xl"></div>
      </div>

      <div className="w-full max-w-lg erp-card p-6 sm:p-8 space-y-5 relative z-10">
        <div className="flex items-center justify-center gap-2.5 pb-2 border-b border-[var(--erp-border)]">
          <BugSpotterLogo size={28} />
          <span className="text-sm font-semibold text-erp-ink tracking-tight">Bug Spotter ERP</span>
        </div>

        <div className="text-center space-y-2.5">
          <div
            className={`mx-auto w-14 h-14 rounded-[16px] flex items-center justify-center border ${
              isRejected
                ? "bg-[var(--erp-danger-soft)] border-[var(--erp-danger-border)] text-[var(--erp-danger)]"
                : "bg-[var(--erp-warning-soft)] border-[var(--erp-warning-border)] text-[var(--erp-warning)]"
            }`}
          >
            {isRejected ? <XCircle className="w-7 h-7" /> : <Clock className="w-7 h-7" />}
          </div>

          <h1 className="text-xl font-semibold text-erp-ink tracking-tight">
            {isRejected
              ? "Access Request Declined"
              : "Your request is pending approval by the Super Admin."}
          </h1>

          <p className="text-xs text-erp-muted leading-relaxed">
            Signed in as{" "}
            <span className="font-mono text-erp-primary">{currentUser.email}</span> (
            <span className="font-semibold text-erp-ink">{effectiveRoleLabel}</span>)
          </p>
        </div>

        {statusNotice && (
          <div className="bg-[var(--erp-success-soft)] border border-[var(--erp-success-border)] text-[var(--erp-success-ink)] text-xs rounded-[10px] p-3 leading-relaxed">
            {statusNotice}
          </div>
        )}

        {isRejected ? (
          <div className="bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] rounded-[12px] p-4 space-y-2 text-xs text-[var(--erp-text-secondary)]">
            <div className="font-semibold flex items-center gap-1.5 text-[var(--erp-danger-ink)]">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>Account Status: Rejected</span>
            </div>
            <p className="text-[var(--erp-text-secondary)] leading-relaxed">
              {teacherProfile?.rejectionReason ||
                "Your access request was declined by the Super Admin. Contact your institute administrator if you believe this is an error."}
            </p>
          </div>
        ) : (
          <div className="erp-subcard p-4 space-y-2 text-xs text-[var(--erp-text-secondary)] leading-relaxed">
            <div className="font-semibold text-erp-ink flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-[var(--erp-success)]" />
              <span>Account Status: Pending Super Admin Approval</span>
            </div>
            <p className="text-erp-muted">
              Requested role:{" "}
              <strong className="text-erp-ink">{requestedRoleLabel}</strong>. ERP data and workspace modules remain locked until the Super Admin reviews and approves your account.
            </p>
          </div>
        )}

        {teacherProfile && (
          <div className="erp-subcard p-4 space-y-2.5 text-xs">
            <div className="flex items-center gap-2 text-erp-muted font-semibold uppercase text-[10px] tracking-wider">
              <Award className="w-3.5 h-3.5 text-erp-primary" />
              <span>Submitted Profile Summary</span>
            </div>
            <div className="grid grid-cols-2 gap-2.5 text-[11px]">
              <div>
                <span className="text-erp-muted block">Name</span>
                <span className="font-semibold text-erp-ink">{teacherProfile.name}</span>
              </div>
              <div>
                <span className="text-erp-muted block">Phone</span>
                <span className="font-mono text-erp-ink">{teacherProfile.phone || "—"}</span>
              </div>
              <div>
                <span className="text-erp-muted block">Qualification</span>
                <span className="text-erp-ink">{teacherProfile.qualification || "—"}</span>
              </div>
              <div>
                <span className="text-erp-muted block">Experience</span>
                <span className="font-mono text-erp-ink">
                  {teacherProfile.experienceYears ?? 0} yr(s)
                </span>
              </div>
            </div>
            {teacherProfile.skills && teacherProfile.skills.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {teacherProfile.skills.map((skill, idx) => (
                  <span
                    key={idx}
                    className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--erp-primary-soft)] border border-[var(--erp-primary-soft-border)] text-[var(--erp-text-secondary)]"
                  >
                    {skill}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          <button
            type="button"
            disabled={refreshing}
            onClick={handleRefresh}
            className="flex-1 erp-btn-primary disabled:opacity-50 font-semibold text-xs py-2.5 px-4 inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
            <span>{refreshing ? "Checking Status..." : "Refresh Approval Status"}</span>
          </button>

          <button
            type="button"
            onClick={() => onSignOut()}
            className="sm:w-auto erp-btn-secondary font-semibold text-xs py-2.5 px-4 inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    </div>
  );
}
