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

  const isRejected =
    currentUser.status === "rejected" || teacherProfile?.approvalStatus === "Rejected";

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefreshStatus();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0F172A] font-sans flex flex-col justify-center items-center p-4 sm:p-6 antialiased relative overflow-hidden">
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-28 -right-24 w-96 h-96 rounded-full bg-[#3730A3]/25 blur-3xl"></div>
        <div className="absolute -bottom-28 -left-24 w-96 h-96 rounded-full bg-[#22D3EE]/12 blur-3xl"></div>
      </div>

      <div className="w-full max-w-lg bg-[#1E293B] border border-[#334155] shadow-[0_20px_50px_rgba(2,6,23,0.55)] rounded-[16px] p-6 sm:p-8 space-y-5 relative z-10">
        <div className="text-center space-y-2.5">
          <div
            className={`mx-auto w-14 h-14 rounded-[16px] flex items-center justify-center border ${
              isRejected
                ? "bg-rose-500/15 border-rose-500/30 text-[#F43F5E]"
                : "bg-amber-500/15 border-amber-500/30 text-[#F59E0B]"
            }`}
          >
            {isRejected ? <XCircle className="w-7 h-7" /> : <Clock className="w-7 h-7" />}
          </div>

          <h1 className="text-xl font-bold text-[#F1F5F9]">
            {isRejected ? "Trainer Application Declined" : "Waiting for Admin Approval"}
          </h1>

          <p className="text-xs text-[#94A3B8] leading-relaxed">
            Signed in as{" "}
            <span className="font-mono text-[#22D3EE]">{currentUser.email}</span> (
            <span className="font-semibold text-[#F1F5F9]">{currentUser.role}</span>)
          </p>
        </div>

        {statusNotice && (
          <div className="bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 text-xs rounded-[10px] p-3 leading-relaxed">
            {statusNotice}
          </div>
        )}

        {isRejected ? (
          <div className="bg-rose-500/10 border border-rose-500/30 rounded-[12px] p-4 space-y-2 text-xs text-rose-100">
            <div className="font-bold flex items-center gap-1.5 text-[#FDA4AF]">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>Application Status: Rejected</span>
            </div>
            <p className="text-rose-200/90 leading-relaxed">
              {teacherProfile?.rejectionReason ||
                "Your trainer onboarding application was not approved by the institute administrator."}
            </p>
          </div>
        ) : (
          <div className="bg-[#0F172A] border border-[#334155] rounded-[12px] p-4 space-y-2 text-xs text-[#CBD5E1] leading-relaxed">
            <div className="font-semibold text-[#F1F5F9] flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-[#34D399]" />
              <span>Account Status: Pending Verification</span>
            </div>
            <p className="text-[#94A3B8]">
              Your trainer registration has been received. Portal access to assigned batches, student rosters, attendance, and assessments unlocks automatically once an administrator approves your request and assigns your cohort(s).
            </p>
          </div>
        )}

        {teacherProfile && (
          <div className="bg-[#0F172A] border border-[#334155] rounded-[12px] p-4 space-y-2.5 text-xs">
            <div className="flex items-center gap-2 text-[#94A3B8] font-semibold uppercase text-[10px] tracking-wider">
              <Award className="w-3.5 h-3.5 text-[#8B5CF6]" />
              <span>Submitted Profile Summary</span>
            </div>
            <div className="grid grid-cols-2 gap-2.5 text-[11px]">
              <div>
                <span className="text-[#64748B] block">Name</span>
                <span className="font-semibold text-[#F1F5F9]">{teacherProfile.name}</span>
              </div>
              <div>
                <span className="text-[#64748B] block">Phone</span>
                <span className="font-mono text-[#F1F5F9]">{teacherProfile.phone || "—"}</span>
              </div>
              <div>
                <span className="text-[#64748B] block">Qualification</span>
                <span className="text-[#F1F5F9]">{teacherProfile.qualification || "—"}</span>
              </div>
              <div>
                <span className="text-[#64748B] block">Experience</span>
                <span className="font-mono text-[#F1F5F9]">
                  {teacherProfile.experienceYears ?? 0} yr(s)
                </span>
              </div>
            </div>
            {teacherProfile.skills && teacherProfile.skills.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {teacherProfile.skills.map((skill, idx) => (
                  <span
                    key={idx}
                    className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[#1E293B] border border-[#334155] text-[#CBD5E1]"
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
            className="flex-1 bg-gradient-to-r from-[#3730A3] to-[#6366F1] hover:brightness-110 disabled:opacity-50 text-white font-semibold text-xs py-2.5 px-4 rounded-[10px] inline-flex items-center justify-center gap-2 transition-all cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
            <span>{refreshing ? "Checking Status..." : "Refresh Approval Status"}</span>
          </button>

          <button
            type="button"
            onClick={() => onSignOut()}
            className="sm:w-auto bg-[#0F172A] hover:bg-[#283548] border border-[#334155] text-[#F1F5F9] font-semibold text-xs py-2.5 px-4 rounded-[10px] inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    </div>
  );
}
