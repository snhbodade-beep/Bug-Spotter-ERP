import React from "react";
import {
  Award,
  BookOpen,
  CalendarCheck,
  CheckCircle2,
  ClipboardList,
  Clock,
  GraduationCap,
  Layers,
  ShieldCheck,
  User as UserIcon,
  Users
} from "lucide-react";
import {
  Batch,
  BatchAssignment,
  CourseSyllabusItem,
  StudentRosterItem,
  TeacherProfile,
  TeacherPublicPolicy,
  User
} from "../types";

interface TeacherPortalViewProps {
  activeTab: string;
  currentUser: User;
  teacherProfile: TeacherProfile | null;
  batches: Batch[];
  batchAssignments: BatchAssignment[];
  studentRoster: StudentRosterItem[];
  courseSyllabi: CourseSyllabusItem[];
  teacherPublicPolicy?: TeacherPublicPolicy;
  onNavigate: (tabId: string) => void;
}

export default function TeacherPortalView({
  activeTab,
  currentUser,
  teacherProfile,
  batches,
  batchAssignments,
  studentRoster,
  courseSyllabi,
  teacherPublicPolicy,
  onNavigate
}: TeacherPortalViewProps) {
  const assignedBatchIds = new Set(teacherProfile?.assignedBatchIds || []);
  const assignedBatches = batches.filter((b) => assignedBatchIds.has(b.id));
  const activeAssignments = batchAssignments.filter((a) => a.status === "Active");

  return (
    <div id="teacher-portal-shell" className="space-y-6">
      {/* Top Scoped Banner */}
      <div className="erp-card p-5 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-[12px] bg-gradient-to-br from-[#22d3ee] to-[#0ea5e9] text-[#04111d] flex items-center justify-center shadow-[0_6px_18px_rgba(34,211,238,0.25)] shrink-0">
            <GraduationCap className="w-6 h-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-erp-ink">
                Welcome, {teacherProfile?.name || currentUser.name}
              </h2>
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-[var(--erp-success-soft)] text-[var(--erp-success-ink)] border border-[var(--erp-success-border)] inline-flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3" /> Approved Trainer
              </span>
            </div>
            <p className="text-xs text-erp-muted mt-0.5">
              Role-isolated Teacher Portal &middot; Scoped strictly to your assigned cohorts ({assignedBatches.length} batch{assignedBatches.length === 1 ? "" : "es"}).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
          <span className="px-2.5 py-1 rounded-[8px] bg-[var(--erp-bg-subtle)] border border-erp-border text-erp-muted inline-flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-erp-primary" />
            Attendance Edit Window: {teacherPublicPolicy?.attendanceEditWindowDays ?? 7} days
          </span>
        </div>
      </div>

      {/* KPI Strip (Fee-free, Batch-Scoped) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="erp-kpi-card p-4">
          <div className="flex justify-between items-center text-erp-muted text-[11px] font-semibold uppercase tracking-wider">
            <span>Assigned Batches</span>
            <Layers className="w-4 h-4 text-erp-primary" />
          </div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-erp-ink mt-1.5">
            {assignedBatches.length}
          </div>
          <div className="text-[11px] text-erp-muted mt-1">
            {activeAssignments.length} active assignment record(s)
          </div>
        </div>

        <div className="erp-kpi-card p-4">
          <div className="flex justify-between items-center text-erp-muted text-[11px] font-semibold uppercase tracking-wider">
            <span>Cohort Students</span>
            <Users className="w-4 h-4 text-[var(--erp-success)]" />
          </div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-erp-ink mt-1.5">
            {studentRoster.length}
          </div>
          <div className="text-[11px] text-erp-muted mt-1">
            Fee-free roster for your batches
          </div>
        </div>

        <div className="erp-kpi-card p-4">
          <div className="flex justify-between items-center text-erp-muted text-[11px] font-semibold uppercase tracking-wider">
            <span>Assigned Courses</span>
            <BookOpen className="w-4 h-4 text-[var(--erp-accent)]" />
          </div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-erp-ink mt-1.5">
            {courseSyllabi.length}
          </div>
          <div className="text-[11px] text-erp-muted mt-1">
            Syllabus templates available
          </div>
        </div>

        <div className="erp-kpi-card p-4">
          <div className="flex justify-between items-center text-erp-muted text-[11px] font-semibold uppercase tracking-wider">
            <span>Weekly Schedule</span>
            <Clock className="w-4 h-4 text-[var(--erp-warning)]" />
          </div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-erp-ink mt-1.5">
            {activeAssignments.reduce((acc, a) => acc + Number(a.hoursPerWeek || 0), 0)} hrs/wk
          </div>
          <div className="text-[11px] text-erp-muted mt-1">
            Across active assigned cohorts
          </div>
        </div>
      </div>

      {/* Tab Content */}
      {activeTab === "dashboard" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 erp-card p-5 space-y-4">
            <div className="flex justify-between items-center border-b border-erp-border pb-3">
              <div>
                <h3 className="text-sm font-bold text-erp-ink">My Assigned Batches</h3>
                <p className="text-xs text-erp-muted">
                  Active training cohorts unlocked after administrator approval.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate("teacher-students")}
                className="erp-btn-secondary px-3 py-1.5 text-xs font-semibold"
              >
                View Roster
              </button>
            </div>

            {assignedBatches.length > 0 ? (
              <div className="space-y-3">
                {assignedBatches.map((batch) => {
                  const course = courseSyllabi.find((c) => c.id === batch.courseId);
                  const asg = batchAssignments.find((a) => a.batchId === batch.id);
                  const rosterCount = studentRoster.filter((s) => s.batchId === batch.id).length;
                  return (
                    <div
                      key={batch.id}
                      className="erp-subcard p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-erp-ink">{batch.name}</span>
                          <span className="text-[10px] font-bold font-mono px-2 py-0.5 rounded bg-[var(--erp-primary-soft)] text-erp-primary border border-[var(--erp-primary-soft-border)]">
                            {course?.code || batch.courseId}
                          </span>
                        </div>
                        <div className="text-xs text-erp-muted">
                          {course?.name || "Assigned Course"} &middot; {asg?.subjectRole || "Instructor"}
                        </div>
                        <div className="text-[11px] font-mono text-erp-muted flex flex-wrap gap-3">
                          <span>Timing: {batch.timings}</span>
                          <span>Students: {rosterCount}</span>
                        </div>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-md text-[10px] font-bold uppercase border self-start sm:self-center ${
                          batch.status === "Active"
                            ? "bg-[var(--erp-success-soft)] text-[var(--erp-success-ink)] border-[var(--erp-success-border)]"
                            : "bg-[var(--erp-bg-subtle)] text-erp-muted border-erp-border"
                        }`}
                      >
                        {batch.status}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="p-8 text-center text-xs text-erp-muted erp-subcard">
                No batches are currently assigned to your profile. Contact an administrator to assign your cohorts.
              </div>
            )}
          </div>

          <div className="lg:col-span-5 erp-card p-5 space-y-4">
            <div className="border-b border-erp-border pb-3">
              <h3 className="text-sm font-bold text-erp-ink">Step 1 Onboarding &amp; Access Verified</h3>
              <p className="text-xs text-erp-muted">
                Your TEACHER authentication, custom claims gate, and batch isolation are active.
              </p>
            </div>

            <div className="space-y-2.5 text-xs">
              <button
                type="button"
                onClick={() => onNavigate("teacher-profile")}
                className="w-full erp-subcard p-3 flex items-center justify-between hover:border-[var(--erp-primary)] transition-colors cursor-pointer text-left"
              >
                <span className="flex items-center gap-2 font-semibold text-erp-ink">
                  <UserIcon className="w-4 h-4 text-erp-primary" />
                  <span>Teacher Profile Preview</span>
                </span>
                <span className="text-[10px] font-semibold text-erp-primary">View</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate("teacher-students")}
                className="w-full erp-subcard p-3 flex items-center justify-between hover:border-[var(--erp-primary)] transition-colors cursor-pointer text-left"
              >
                <span className="flex items-center gap-2 font-semibold text-erp-ink">
                  <Users className="w-4 h-4 text-[var(--erp-success)]" />
                  <span>Assigned Batch Students ({studentRoster.length})</span>
                </span>
                <span className="text-[10px] font-semibold text-erp-primary">View</span>
              </button>

              <div className="erp-subcard p-3 space-y-1.5 text-[11px] text-erp-muted">
                <div className="font-semibold text-erp-ink">Upcoming Steps in Rollout</div>
                <div>&bull; Step 2: Interactive Teacher Dashboard &amp; Editable Profile</div>
                <div>&bull; Step 3: Date-wise Attendance Marking &amp; Edit Window</div>
                <div>&bull; Step 4: Syllabus Topic Tracking, Assessments &amp; Marks</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === "teacher-students" && (
        <div className="erp-card p-6 space-y-4">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 border-b border-erp-border pb-3">
            <div>
              <h3 className="text-base font-bold text-erp-ink">Assigned Batch Student Roster</h3>
              <p className="text-xs text-erp-muted">
                Fee-free directory showing only students enrolled in your assigned batches.
              </p>
            </div>
            <span className="text-[11px] font-mono font-semibold text-erp-primary bg-[var(--erp-primary-soft)] px-2.5 py-1 rounded-md border border-[var(--erp-primary-soft-border)]">
              {studentRoster.length} Student(s)
            </span>
          </div>

          <div className="erp-table-wrap overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="erp-table-head text-[10px] uppercase tracking-wider font-bold">
                  <th className="p-3.5">Student ID &amp; Name</th>
                  <th className="p-3.5">Contact</th>
                  <th className="p-3.5">Course</th>
                  <th className="p-3.5">Assigned Batch</th>
                  <th className="p-3.5 text-center">Status</th>
                </tr>
              </thead>
              <tbody>
                {studentRoster.length > 0 ? (
                  studentRoster.map((st) => {
                    const b = assignedBatches.find((x) => x.id === st.batchId);
                    const c = courseSyllabi.find((x) => x.id === st.courseId);
                    return (
                      <tr key={st.id} className="erp-table-row text-erp-ink">
                        <td className="p-3.5">
                          <div className="font-bold">{st.name}</div>
                          <div className="text-[10px] font-mono text-erp-muted">
                            {st.studentIdAuto || st.id}
                          </div>
                        </td>
                        <td className="p-3.5">
                          <div>{st.email}</div>
                          <div className="text-[11px] font-mono text-erp-muted">{st.phone}</div>
                        </td>
                        <td className="p-3.5 font-medium">{c?.name || st.courseId}</td>
                        <td className="p-3.5 font-medium">{b?.name || st.batchId}</td>
                        <td className="p-3.5 text-center">
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-[var(--erp-success-soft)] text-[var(--erp-success-ink)] border border-[var(--erp-success-border)]">
                            {st.status}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={5} className="p-8 text-center text-erp-muted">
                      No students found in your assigned batches.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === "teacher-profile" && (
        <div className="erp-card p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-erp-border pb-4">
            <div className="flex items-center gap-3.5">
              {teacherProfile?.photoUrl ? (
                <img
                  src={teacherProfile.photoUrl}
                  alt={teacherProfile.name}
                  className="w-14 h-14 rounded-[14px] object-cover border border-erp-border shrink-0"
                />
              ) : (
                <div className="w-14 h-14 rounded-[14px] bg-gradient-to-br from-[#22d3ee] to-[#0ea5e9] text-[#04111d] text-lg font-bold flex items-center justify-center shadow-[0_6px_18px_rgba(34,211,238,0.25)] shrink-0">
                  {(teacherProfile?.name || currentUser.name || "T").charAt(0).toUpperCase()}
                </div>
              )}
              <div>
                <h3 className="text-base font-bold text-erp-ink">
                  {teacherProfile?.name || currentUser.name}
                </h3>
                <p className="text-xs text-erp-muted font-mono">{currentUser.email}</p>
              </div>
            </div>
            <span className="text-[11px] font-semibold text-erp-muted bg-[var(--erp-bg-subtle)] border border-erp-border px-3 py-1.5 rounded-[8px]">
              Full Profile Editor unlocks in Step 2
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="erp-subcard p-4 space-y-1">
              <span className="text-[10px] uppercase font-semibold text-erp-muted">Phone</span>
              <div className="font-mono font-bold text-erp-ink">
                {teacherProfile?.phone || currentUser.mobile || "—"}
              </div>
            </div>
            <div className="erp-subcard p-4 space-y-1">
              <span className="text-[10px] uppercase font-semibold text-erp-muted">Qualification</span>
              <div className="font-semibold text-erp-ink flex items-center gap-1.5">
                <Award className="w-3.5 h-3.5 text-erp-primary shrink-0" />
                <span>{teacherProfile?.qualification || "—"}</span>
              </div>
            </div>
            <div className="erp-subcard p-4 space-y-1">
              <span className="text-[10px] uppercase font-semibold text-erp-muted">Experience</span>
              <div className="font-mono font-bold text-erp-ink">
                {teacherProfile?.experienceYears ?? 0} year(s)
              </div>
            </div>
          </div>

          {teacherProfile?.skills && teacherProfile.skills.length > 0 && (
            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase text-erp-muted">Skills</div>
              <div className="flex flex-wrap gap-2">
                {teacherProfile.skills.map((s, i) => (
                  <span
                    key={i}
                    className="px-2.5 py-1 rounded-md text-xs font-semibold bg-[var(--erp-primary-soft)] text-erp-primary border border-[var(--erp-primary-soft-border)]"
                  >
                    {s}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {(activeTab === "teacher-attendance" ||
        activeTab === "teacher-courses" ||
        activeTab === "teacher-marks") && (
        <div className="erp-card p-8 text-center space-y-3 max-w-2xl mx-auto">
          <div className="mx-auto w-12 h-12 rounded-[14px] bg-[var(--erp-primary-soft)] text-erp-primary flex items-center justify-center">
            {activeTab === "teacher-attendance" ? (
              <CalendarCheck className="w-6 h-6" />
            ) : activeTab === "teacher-courses" ? (
              <BookOpen className="w-6 h-6" />
            ) : (
              <ClipboardList className="w-6 h-6" />
            )}
          </div>
          <h3 className="text-base font-bold text-erp-ink">
            {activeTab === "teacher-attendance"
              ? "Date-Wise Attendance Module (Step 3)"
              : activeTab === "teacher-courses"
              ? "Courses & Syllabus Tracker (Step 4)"
              : "Assessments & Marks Entry (Step 4)"}
          </h3>
          <p className="text-xs text-erp-muted leading-relaxed">
            Step 1 (Role, Trainer Signup, Admin Invite &amp; Approval Workflow) is verified and active. Confirm Step 1 in chat to proceed with Steps 2–4.
          </p>
        </div>
      )}
    </div>
  );
}
