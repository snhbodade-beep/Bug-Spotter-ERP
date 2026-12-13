import React, { useState, useEffect, useRef } from "react";
import {
  Plus,
  Layers,
  Clock,
  User,
  ChevronRight,
  BookOpen,
  Download,
  Briefcase,
  Trash2,
  AlertTriangle
} from "lucide-react";
import {
  Batch,
  BatchAssignment,
  Course,
  ExportFilters,
  ExportModuleId,
  ExportScope,
  FacultyProfile,
  InstituteSettings,
  SalaryType,
  TeacherInvite,
  TeacherProfile,
  TrainerBatchAssignment,
  TrainerPayroll,
  User as UserProfile,
  UserRole
} from "../types";
import { formatINRFromPaise, toPaise } from "../utils/money";
import { clearFormDraft, loadFormDraft, saveFormDraft } from "../utils/authSecurity";
import { canDeleteRecord, canEditRecord, isAdminOrSuperRole } from "../utils/rbac";
import FacultyManagementPanel from "./FacultyManagementPanel";

interface CourseBatchModuleProps {
  currentUser?: UserProfile | null;
  courses: Course[];
  batches: Batch[];
  facultyProfiles?: FacultyProfile[];
  trainerAssignments?: TrainerBatchAssignment[];
  trainerPayrolls?: TrainerPayroll[];
  teachers?: TeacherProfile[];
  teacherInvites?: TeacherInvite[];
  batchAssignments?: BatchAssignment[];
  users?: UserProfile[];
  initialSubTab?: "courses" | "batches" | "faculty";
  initialFacultyTab?: "profile" | "assignments" | "payroll" | "requests";
  settings?: InstituteSettings | null;
  onAddCourse: (payload: any) => void;
  onDeleteCourse?: (course: Course, reason?: string) => Promise<void>;
  onAddBatch: (payload: any) => void;
  onUpdateBatch: (id: string, payload: any) => void;
  onDeleteBatch?: (batch: Batch, reason?: string) => Promise<void>;
  onCreateFaculty?: (payload: any) => Promise<void>;
  onUpdateFaculty?: (id: string, payload: any) => Promise<void>;
  onDeleteFaculty?: (faculty: FacultyProfile, reason?: string) => Promise<void>;
  onCreateAssignment?: (payload: any) => Promise<void>;
  onUpdateAssignment?: (id: string, payload: any) => Promise<void>;
  onDeleteAssignment?: (id: string, label?: string) => Promise<void>;
  onGeneratePayroll?: (month: string) => Promise<{ createdCount: number; skippedCount: number }>;
  onUpdatePayroll?: (payroll: TrainerPayroll, patch: any) => Promise<void>;
  onMarkPayrollPaid?: (
    payroll: TrainerPayroll,
    facultyName: string,
    paymentInfo: {
      paymentDate: string;
      paymentMode: "UPI" | "Cash" | "Bank Transfer" | "Card" | "Cheque";
      transactionRef?: string;
      remarks?: string;
    }
  ) => Promise<{ linkedExpenseId: string; expenseCreated: boolean }>;
  onCreateTeacherInvite?: (payload: { name: string; email: string }) => Promise<TeacherInvite>;
  onRevokeTeacherInvite?: (invite: TeacherInvite) => Promise<void>;
  onApproveTeacher?: (
    teacher: TeacherProfile,
    options: {
      batchIds: string[];
      subjectRole?: string;
      hoursPerWeek?: number;
      salaryType?: SalaryType;
      baseSalary?: number;
      ratePerLecture?: number;
    }
  ) => Promise<void>;
  onRejectTeacher?: (teacher: TeacherProfile, rejectionReason: string) => Promise<void>;
  onApproveAccessRequest?: (targetUser: UserProfile) => Promise<void>;
  onRejectAccessRequest?: (targetUser: UserProfile, rejectionReason: string) => Promise<void>;
  onAssignTeacherBatches?: (
    teacher: TeacherProfile,
    batchIds: string[],
    options?: { subjectRole?: string; hoursPerWeek?: number }
  ) => Promise<void>;
  onToggleTeacherActive?: (teacher: TeacherProfile, activate: boolean) => Promise<void>;
  onResetTeacherRole?: (
    teacher: TeacherProfile,
    nextRole: Exclude<UserRole, "TEACHER">
  ) => Promise<void>;
  onDeleteTeacher?: (teacher: TeacherProfile, reason?: string) => Promise<void>;
  onDeleteTeacherDocument?: (payload: {
    entityType: "teacher";
    entityId: string;
    entityName: string;
    documentKind: "resume" | "teacherPhoto";
    documentLabel: string;
    fileUrl?: string;
    fileName?: string;
    reason?: string;
  }) => Promise<void>;
  viewMode?: "courses" | "batches";
  canWrite?: boolean;
  draftUserEmail?: string | null;
  onOpenExport?: (opts: {
    module: ExportModuleId;
    scope?: ExportScope;
    filters?: ExportFilters;
    selectedIds?: string[];
    title?: string;
  }) => void;
}

const COURSE_DRAFT_KEY = "course-create";
const BATCH_DRAFT_KEY = "batch-create";

export default function CourseBatchModule({
  currentUser,
  courses,
  batches,
  facultyProfiles = [],
  trainerAssignments = [],
  trainerPayrolls = [],
  teachers = [],
  teacherInvites = [],
  batchAssignments = [],
  users = [],
  initialSubTab,
  initialFacultyTab,
  settings,
  onAddCourse,
  onDeleteCourse,
  onAddBatch,
  onUpdateBatch,
  onDeleteBatch,
  onCreateFaculty,
  onUpdateFaculty,
  onDeleteFaculty,
  onCreateAssignment,
  onUpdateAssignment,
  onDeleteAssignment,
  onGeneratePayroll,
  onUpdatePayroll,
  onMarkPayrollPaid,
  onCreateTeacherInvite,
  onRevokeTeacherInvite,
  onApproveTeacher,
  onRejectTeacher,
  onApproveAccessRequest,
  onRejectAccessRequest,
  onAssignTeacherBatches,
  onToggleTeacherActive,
  onResetTeacherRole,
  onDeleteTeacher,
  onDeleteTeacherDocument,
  viewMode = "courses",
  canWrite = true,
  draftUserEmail,
  onOpenExport
}: CourseBatchModuleProps) {
  const canViewFaculty =
    isAdminOrSuperRole(currentUser?.role) || currentUser?.role === "READ_ONLY_MANAGEMENT";
  const canEditFaculty = isAdminOrSuperRole(currentUser?.role);

  const [activeTab, setActiveTab] = useState<"courses" | "batches" | "faculty">(
    initialSubTab || viewMode
  );
  const [selectedCourseIds, setSelectedCourseIds] = useState<string[]>([]);
  const [selectedBatchIds, setSelectedBatchIds] = useState<string[]>([]);

  useEffect(() => {
    setActiveTab(initialSubTab || viewMode);
  }, [initialSubTab, viewMode]);

  // Add course modal/form states
  const [showCourseForm, setShowCourseForm] = useState(false);
  const [cName, setCName] = useState("");
  const [cCode, setCCode] = useState("");
  const [cDuration, setCDuration] = useState("3 Months");
  const [cFeeRupees, setCFeeRupees] = useState("30000");
  const [cSyllabusText, setCSyllabusText] = useState("");
  const [courseFormError, setCourseFormError] = useState("");

  // Add batch modal/form states
  const [showBatchForm, setShowBatchForm] = useState(false);
  const [bName, setBName] = useState("");
  const [bCourseId, setBCourseId] = useState("");
  const [bTrainer, setBTrainer] = useState("");
  const [bStartDate, setBStartDate] = useState("");
  const [bTimings, setBTimings] = useState("");
  const [bMaxSeats, setBMaxSeats] = useState(30);
  const [batchFormError, setBatchFormError] = useState("");
  const [confirmCompleteBatchId, setConfirmCompleteBatchId] = useState<string | null>(null);
  const [softDeleteTarget, setSoftDeleteTarget] = useState<
    { kind: "course"; item: Course } | { kind: "batch"; item: Batch } | null
  >(null);
  const [softDeleteReason, setSoftDeleteReason] = useState("");
  const [softDeleting, setSoftDeleting] = useState(false);

  const draftInitRef = useRef(false);

  // Restore saved course/batch form drafts
  useEffect(() => {
    if (!draftUserEmail) {
      draftInitRef.current = true;
      return;
    }
    const savedCourse = loadFormDraft(draftUserEmail, COURSE_DRAFT_KEY);
    if (savedCourse) {
      if (savedCourse.cName !== undefined) setCName(savedCourse.cName);
      if (savedCourse.cCode !== undefined) setCCode(savedCourse.cCode);
      if (savedCourse.cDuration !== undefined) setCDuration(savedCourse.cDuration);
      if (savedCourse.cFeeRupees !== undefined) setCFeeRupees(String(savedCourse.cFeeRupees));
      if (savedCourse.cSyllabusText !== undefined) setCSyllabusText(savedCourse.cSyllabusText);
      if (canWrite && savedCourse.showCourseForm) setShowCourseForm(true);
    }

    const savedBatch = loadFormDraft(draftUserEmail, BATCH_DRAFT_KEY);
    if (savedBatch) {
      if (savedBatch.bName !== undefined) setBName(savedBatch.bName);
      if (savedBatch.bCourseId !== undefined) setBCourseId(savedBatch.bCourseId);
      if (savedBatch.bTrainer !== undefined) setBTrainer(savedBatch.bTrainer);
      if (savedBatch.bStartDate !== undefined) setBStartDate(savedBatch.bStartDate);
      if (savedBatch.bTimings !== undefined) setBTimings(savedBatch.bTimings);
      if (savedBatch.bMaxSeats !== undefined) setBMaxSeats(Number(savedBatch.bMaxSeats));
      if (canWrite && savedBatch.showBatchForm) setShowBatchForm(true);
    }
    draftInitRef.current = true;
  }, [draftUserEmail, canWrite]);

  const hasUnsavedCourse = Boolean(
    showCourseForm && (cName.trim() || cCode.trim() || cSyllabusText.trim() || cFeeRupees !== "30000")
  );
  const hasUnsavedBatch = Boolean(
    showBatchForm && (bName.trim() || bCourseId || bTrainer.trim() || bStartDate || bTimings.trim())
  );

  useEffect(() => {
    if (!draftInitRef.current || !draftUserEmail || !canWrite) return;
    if (hasUnsavedCourse) {
      saveFormDraft(draftUserEmail, COURSE_DRAFT_KEY, {
        showCourseForm,
        cName,
        cCode,
        cDuration,
        cFeeRupees,
        cSyllabusText
      });
    } else if (!showCourseForm) {
      clearFormDraft(draftUserEmail, COURSE_DRAFT_KEY);
    }

    if (hasUnsavedBatch) {
      saveFormDraft(draftUserEmail, BATCH_DRAFT_KEY, {
        showBatchForm,
        bName,
        bCourseId,
        bTrainer,
        bStartDate,
        bTimings,
        bMaxSeats
      });
    } else if (!showBatchForm) {
      clearFormDraft(draftUserEmail, BATCH_DRAFT_KEY);
    }
  });

  useEffect(() => {
    const handleFlush = () => {
      if (!draftUserEmail || !canWrite) return;
      if (hasUnsavedCourse) {
        saveFormDraft(draftUserEmail, COURSE_DRAFT_KEY, {
          showCourseForm,
          cName,
          cCode,
          cDuration,
          cFeeRupees,
          cSyllabusText
        });
      }
      if (hasUnsavedBatch) {
        saveFormDraft(draftUserEmail, BATCH_DRAFT_KEY, {
          showBatchForm,
          bName,
          bCourseId,
          bTrainer,
          bStartDate,
          bTimings,
          bMaxSeats
        });
      }
    };
    window.addEventListener("bugspotter:flush-drafts", handleFlush);
    return () => window.removeEventListener("bugspotter:flush-drafts", handleFlush);
  });

  const handleCreateCourse = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    setCourseFormError("");

    if (!cName.trim() || !cCode.trim()) {
      setCourseFormError("Please provide required course title and code.");
      return;
    }

    let feePaise = 0;
    try {
      feePaise = toPaise(cFeeRupees);
    } catch {
      setCourseFormError("Please enter a valid rupee tuition fee.");
      return;
    }
    if (feePaise < 100000) {
      setCourseFormError("Minimum course tuition fee is ₹1,000.");
      return;
    }

    const rawSyllabusList = cSyllabusText
      .split("\n")
      .map((t) => t.trim())
      .filter((t) => t.length > 0);

    onAddCourse({
      name: cName.trim(),
      code: cCode.trim(),
      duration: cDuration,
      totalFee: feePaise,
      syllabus:
        rawSyllabusList.length > 0 ? rawSyllabusList : ["Core fundamentals", "Advanced practical projects"]
    });

    clearFormDraft(draftUserEmail, COURSE_DRAFT_KEY);
    setCName("");
    setCCode("");
    setCDuration("3 Months");
    setCFeeRupees("30000");
    setCSyllabusText("");
    setShowCourseForm(false);
  };

  const handleCreateBatch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    setBatchFormError("");

    if (!bName.trim() || !bCourseId || !bTrainer.trim()) {
      setBatchFormError("Please fill all required batch fields.");
      return;
    }

    onAddBatch({
      name: bName.trim(),
      courseId: bCourseId,
      trainer: bTrainer.trim(),
      startDate: bStartDate || new Date().toISOString().split("T")[0],
      timings: bTimings.trim() || "09:00 AM - 11:00 AM",
      maxSeats: Number(bMaxSeats) || 30
    });

    clearFormDraft(draftUserEmail, BATCH_DRAFT_KEY);
    setBName("");
    setBCourseId("");
    setBTrainer("");
    setBStartDate("");
    setBTimings("");
    setBMaxSeats(30);
    setShowBatchForm(false);
  };

  return (
    <div id="course-batch-module" className="space-y-6">
      {/* Tab Selectors */}
      <div className="flex flex-wrap gap-4 border-b border-erp-border">
        <button
          onClick={() => setActiveTab("courses")}
          className={`pb-3 text-sm font-semibold transition-all relative whitespace-nowrap ${
            activeTab === "courses"
              ? "text-erp-primary border-b-2 border-[var(--erp-primary)]"
              : "text-erp-muted hover:text-erp-ink"
          }`}
        >
          <span className="flex items-center gap-1.5 px-1">
            <Layers className="w-4 h-4" /> Academic Courses ({courses.length})
          </span>
        </button>
        <button
          onClick={() => setActiveTab("batches")}
          className={`pb-3 text-sm font-semibold transition-all relative whitespace-nowrap ${
            activeTab === "batches"
              ? "text-erp-primary border-b-2 border-[var(--erp-primary)]"
              : "text-erp-muted hover:text-erp-ink"
          }`}
        >
          <span className="flex items-center gap-1.5 px-1">
            <Clock className="w-4 h-4" /> Batch Timetables ({batches.length})
          </span>
        </button>
        {canViewFaculty && (
          <button
            onClick={() => setActiveTab("faculty")}
            className={`pb-3 text-sm font-semibold transition-all relative whitespace-nowrap ${
              activeTab === "faculty"
                ? "text-erp-primary border-b-2 border-[var(--erp-primary)]"
                : "text-erp-muted hover:text-erp-ink"
            }`}
          >
            <span className="flex items-center gap-1.5 px-1">
              <Briefcase className="w-4 h-4" /> Faculty Management ({facultyProfiles.length})
            </span>
          </button>
        )}
      </div>

      {/* RENDER TAB: COURSES */}
      {activeTab === "courses" && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 erp-card p-5">
            <div>
              <h3 className="text-base font-bold text-erp-ink">Syllabus Classrooms</h3>
              <p className="text-xs text-erp-muted">
                Review certified course curriculum templates and tuition pricing schemes.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {onOpenExport && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenExport({
                      module: "courses",
                      scope: selectedCourseIds.length > 0 ? "selected" : "all",
                      selectedIds: selectedCourseIds,
                      title: "Export Courses & Syllabus"
                    })
                  }
                  className="erp-btn-secondary px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>{selectedCourseIds.length > 0 ? `Export (${selectedCourseIds.length})` : "Export Courses"}</span>
                </button>
              )}
              {canWrite && (
                <button
                  onClick={() => setShowCourseForm(!showCourseForm)}
                  className="erp-btn-primary px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4 shrink-0" /> Add Academic Course
                </button>
              )}
            </div>
          </div>

          {showCourseForm && canWrite && (
            <form onSubmit={handleCreateCourse} className="erp-card p-6 space-y-4">
              {courseFormError && (
                <div className="bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] text-[var(--erp-danger-ink)] px-3.5 py-2 rounded-[10px] text-xs font-semibold">
                  {courseFormError}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-erp-muted uppercase">Course Title *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Django Full-Stack Web"
                    value={cName}
                    onChange={(e) => setCName(e.target.value)}
                    className="erp-input w-full text-sm px-3 py-2"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-erp-muted uppercase">Course CODE *</label>
                  <input
                    type="text"
                    required
                    maxLength={10}
                    placeholder="e.g. PY-DJ"
                    value={cCode}
                    onChange={(e) => setCCode(e.target.value)}
                    className="erp-input w-full text-sm px-3 py-2"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-erp-muted uppercase">Duration</label>
                  <select
                    value={cDuration}
                    onChange={(e) => setCDuration(e.target.value)}
                    className="erp-input w-full text-sm px-3 py-2"
                  >
                    <option value="1 Month">1 Month (Bootcamp)</option>
                    <option value="3 Months">3 Months (Standard)</option>
                    <option value="4 Months">4 Months (Professional)</option>
                    <option value="6 Months">6 Months (Enterprise Master)</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-erp-muted uppercase">Tuition Fees (INR) *</label>
                  <input
                    type="number"
                    required
                    min={1000}
                    step="0.01"
                    value={cFeeRupees}
                    onChange={(e) => setCFeeRupees(e.target.value)}
                    className="erp-input w-full text-sm px-3 py-2 font-mono tabular-nums"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-erp-muted uppercase">
                  Syllabus Modules (one major module topic per line)
                </label>
                <textarea
                  placeholder="e.g. Django templates engine&#10;REST Framework Authentication&#10;Postgres deployment details"
                  value={cSyllabusText}
                  onChange={(e) => setCSyllabusText(e.target.value)}
                  className="erp-input w-full text-sm p-3 h-24"
                />
              </div>

              <div className="flex justify-end gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    clearFormDraft(draftUserEmail, COURSE_DRAFT_KEY);
                    setShowCourseForm(false);
                  }}
                  className="erp-btn-secondary px-4 py-2 font-semibold"
                >
                  Close
                </button>
                <button
                  type="submit"
                  className="erp-btn-primary px-4 py-2 font-semibold"
                >
                  Deploy Course Catalog
                </button>
              </div>
            </form>
          )}

          {/* Courses Grid Cards */}
          {onOpenExport && courses.length > 0 && (
            <div className="flex items-center justify-between text-xs text-erp-muted px-1">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={selectedCourseIds.length === courses.length && courses.length > 0}
                  onChange={(e) =>
                    setSelectedCourseIds(e.target.checked ? courses.map((c) => c.id) : [])
                  }
                  className="rounded border-erp-border accent-[var(--erp-primary)]"
                />
                <span>Select all {courses.length} courses for export</span>
              </label>
              {selectedCourseIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedCourseIds([])}
                  className="text-erp-primary hover:underline font-medium"
                >
                  Clear selection ({selectedCourseIds.length})
                </button>
              )}
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-2 gap-6">
            {courses.map((course) => {
              const isSelected = selectedCourseIds.includes(course.id);
              return (
              <div
                key={course.id}
                className={`erp-kpi-card p-5 flex flex-col justify-between space-y-4 ${
                  isSelected ? "border-[var(--erp-primary)] ring-2 ring-[var(--erp-primary-soft)]" : ""
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex justify-between items-start">
                    <div className="flex items-center gap-2">
                      {onOpenExport && (
                        <input
                          type="checkbox"
                          checked={isSelected}
                          aria-label={`Select course ${course.name}`}
                          onChange={(e) =>
                            setSelectedCourseIds((prev) =>
                              e.target.checked ? [...prev, course.id] : prev.filter((id) => id !== course.id)
                            )
                          }
                          className="rounded border-erp-border accent-[var(--erp-primary)]"
                        />
                      )}
                      <span className="text-[10px] font-bold font-mono tracking-wider text-erp-primary bg-[var(--erp-primary-soft)] border border-[var(--erp-primary-soft-border)] px-2.5 py-0.5 rounded-md uppercase">
                        CODE: {course.code}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-erp-ink font-extrabold font-mono tabular-nums text-sm">
                        {formatINRFromPaise(course.totalFee)}
                      </span>
                      {onDeleteCourse &&
                        (currentUser ? canDeleteRecord(currentUser, course) : canWrite) && (
                          <button
                            type="button"
                            onClick={() => {
                              setSoftDeleteReason("");
                              setSoftDeleteTarget({ kind: "course", item: course });
                            }}
                            title={`Move ${course.name} to Recycle Bin`}
                            className="p-1.5 text-erp-muted hover:text-[var(--erp-danger)] hover:bg-[var(--erp-danger-soft)] rounded-[8px] transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                    </div>
                  </div>
                  <h4 className="text-base font-bold text-erp-ink pt-1.5">{course.name}</h4>
                  <div className="flex items-center gap-1.5 text-erp-muted text-xs font-medium">
                    <Clock className="w-3.5 h-3.5 text-erp-muted shrink-0" />
                    <span>Duration Limit: {course.duration} Certification Pathway</span>
                  </div>
                </div>

                <div className="border-t border-erp-border pt-3">
                  <h5 className="text-[10px] uppercase font-bold text-erp-muted tracking-wider flex items-center gap-1 mb-2">
                    <BookOpen className="w-3 h-3 text-erp-primary" /> Module Syllabus Focus
                  </h5>
                  <div className="grid grid-cols-2 gap-1.5 text-xs text-erp-muted">
                    {course.syllabus.map((item, idx) => (
                      <div key={idx} className="flex items-center gap-1.5 truncate">
                        <ChevronRight className="w-3 h-3 text-erp-primary shrink-0" />
                        <span className="truncate text-erp-ink">{item}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              );
            })}
          </div>
        </div>
      )}

      {/* RENDER TAB: BATCHES */}
      {activeTab === "batches" && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 erp-card p-5">
            <div>
              <h3 className="text-base font-bold text-erp-ink">Trainee Lab Cohorts</h3>
              <p className="text-xs text-erp-muted">
                Timetable slots, assigned lecturers, and batch seat saturation.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {onOpenExport && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenExport({
                      module: "batches",
                      scope: selectedBatchIds.length > 0 ? "selected" : "all",
                      selectedIds: selectedBatchIds,
                      title: "Export Batches"
                    })
                  }
                  className="erp-btn-secondary px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>{selectedBatchIds.length > 0 ? `Export (${selectedBatchIds.length})` : "Export Batches"}</span>
                </button>
              )}
              {canWrite && (
                <button
                  onClick={() => setShowBatchForm(!showBatchForm)}
                  className="erp-btn-primary px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4 shrink-0" /> Start New Lab Cohort
                </button>
              )}
            </div>
          </div>

          {showBatchForm && canWrite && (
            <form onSubmit={handleCreateBatch} className="erp-card p-6 space-y-4">
              {batchFormError && (
                <div className="bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] text-[var(--erp-danger-ink)] px-3.5 py-2 rounded-[10px] text-xs font-semibold">
                  {batchFormError}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-erp-muted uppercase">Cohort Batch Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. MERN Ninja Weekend"
                    value={bName}
                    onChange={(e) => setBName(e.target.value)}
                    className="erp-input w-full text-sm px-3 py-2"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-erp-muted uppercase">Syllabus Program *</label>
                  <select
                    required
                    value={bCourseId}
                    onChange={(e) => setBCourseId(e.target.value)}
                    className="erp-input w-full text-sm px-3 py-2"
                  >
                    <option value="">-- Choose Academic Course --</option>
                    {courses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-erp-muted uppercase">Assigned Trainer *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Nisha Patel"
                    value={bTrainer}
                    onChange={(e) => setBTrainer(e.target.value)}
                    className="erp-input w-full text-sm px-3 py-2"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-erp-muted uppercase">
                    Timetable Duration Timings *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. 06:30 PM - 08:30 PM"
                    value={bTimings}
                    onChange={(e) => setBTimings(e.target.value)}
                    className="erp-input w-full text-sm px-3 py-2"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-erp-muted uppercase">Commencement Date *</label>
                  <input
                    type="date"
                    required
                    value={bStartDate}
                    onChange={(e) => setBStartDate(e.target.value)}
                    className="erp-input w-full text-sm px-3 py-2"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-erp-muted uppercase">Max Cohort Seats Limit</label>
                  <input
                    type="number"
                    min={5}
                    value={bMaxSeats}
                    onChange={(e) => setBMaxSeats(Number(e.target.value))}
                    className="erp-input w-full text-sm px-3 py-2 tabular-nums"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    clearFormDraft(draftUserEmail, BATCH_DRAFT_KEY);
                    setShowBatchForm(false);
                  }}
                  className="erp-btn-secondary px-4 py-2 font-semibold"
                >
                  Close Form
                </button>
                <button
                  type="submit"
                  className="erp-btn-primary px-4 py-2 font-semibold"
                >
                  Initialize Training Cohort
                </button>
              </div>
            </form>
          )}

          {/* Batches Table List */}
          <div className="erp-table-wrap overflow-x-auto">
            <table className="w-full text-left text-sm border-collapse">
              <thead>
                <tr className="erp-table-head text-xs uppercase tracking-wider font-semibold">
                  {onOpenExport && (
                    <th className="p-4 w-10">
                      <input
                        type="checkbox"
                        aria-label="Select all batches"
                        checked={batches.length > 0 && selectedBatchIds.length === batches.length}
                        onChange={(e) =>
                          setSelectedBatchIds(e.target.checked ? batches.map((b) => b.id) : [])
                        }
                        className="rounded border-erp-border accent-[var(--erp-primary)]"
                      />
                    </th>
                  )}
                  <th className="p-4">Batch Details</th>
                  <th className="p-4">Duration &amp; Timings</th>
                  <th className="p-4">Assigned Trainer</th>
                  <th className="p-4 text-center">Seat Saturation Ratio</th>
                  <th className="p-4">Course Track</th>
                  <th className="p-4 text-right">Cohort Status Actions</th>
                </tr>
              </thead>
              <tbody>
                {batches.length > 0 ? (
                  batches.map((batch) => {
                    const matchedCourse = courses.find((c) => c.id === batch.courseId);
                    const filledPercent = Math.min(
                      100,
                      Math.floor(((batch.filledSeats || 0) / Math.max(1, batch.maxSeats)) * 100)
                    );

                    const canEditBatchRow = currentUser ? canEditRecord(currentUser, batch) : canWrite;
                    return (
                      <tr key={batch.id} className="erp-table-row">
                        {onOpenExport && (
                          <td className="p-4">
                            <input
                              type="checkbox"
                              aria-label={`Select batch ${batch.name}`}
                              checked={selectedBatchIds.includes(batch.id)}
                              onChange={(e) =>
                                setSelectedBatchIds((prev) =>
                                  e.target.checked ? [...prev, batch.id] : prev.filter((id) => id !== batch.id)
                                )
                              }
                              className="rounded border-erp-border accent-[var(--erp-primary)]"
                            />
                          </td>
                        )}
                        <td className="p-4 font-semibold text-erp-ink">
                          <div>{batch.name}</div>
                          <div className="text-[10px] text-erp-muted font-mono">ID: {batch.id}</div>
                        </td>
                        <td className="p-4">
                          <div className="flex items-center gap-1.5 text-erp-ink font-medium text-xs">
                            <Clock className="w-3.5 h-3.5 text-erp-primary shrink-0" />
                            <span>{batch.timings}</span>
                          </div>
                          <div className="text-[10px] text-erp-muted mt-1 font-mono">Starts: {batch.startDate}</div>
                        </td>
                        <td className="p-4 text-xs font-medium text-erp-ink">
                          <div className="flex items-center gap-1.5">
                            <User className="w-3.5 h-3.5 text-erp-primary shrink-0" />
                            <span>{batch.trainer}</span>
                          </div>
                        </td>
                        <td className="p-4 text-center">
                          <div className="text-xs font-semibold font-mono tabular-nums text-erp-ink mb-1.5">
                            {batch.filledSeats || 0} / {batch.maxSeats} Seats Filled
                          </div>
                          <div className="w-24 bg-[var(--erp-border)] rounded-full h-1.5 mx-auto overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-500 ${
                                filledPercent >= 85
                                  ? "bg-[var(--erp-danger)]"
                                  : filledPercent >= 50
                                  ? "bg-[var(--erp-warning)]"
                                  : "bg-[var(--erp-success)]"
                              }`}
                              style={{ width: `${filledPercent}%` }}
                            ></div>
                          </div>
                        </td>
                        <td className="p-4 text-xs text-erp-ink">
                          <span className="border border-erp-border px-2 py-0.5 rounded-md bg-[var(--erp-bg-subtle)] font-semibold font-mono">
                            {matchedCourse ? matchedCourse.code : "N/A"}
                          </span>
                        </td>
                        <td className="p-4 text-right space-x-1 whitespace-nowrap">
                          {canEditBatchRow && batch.status === "Upcoming" && (
                            <button
                              onClick={() => onUpdateBatch(batch.id, { status: "Active" })}
                              className="erp-btn px-2.5 py-1 text-[11px] font-semibold text-erp-primary bg-[var(--erp-primary-soft)] hover:brightness-95 border border-[var(--erp-primary-soft-border)]"
                            >
                              Activate Cohort
                            </button>
                          )}
                          {canEditBatchRow &&
                            batch.status === "Active" &&
                            (confirmCompleteBatchId === batch.id ? (
                              <span className="inline-flex items-center gap-1 text-[10px] bg-[var(--erp-success-soft)] border border-[var(--erp-success-border)] px-2 py-1 rounded-md">
                                <button
                                  type="button"
                                  onClick={() => {
                                    onUpdateBatch(batch.id, { status: "Completed" });
                                    setConfirmCompleteBatchId(null);
                                  }}
                                  className="text-[var(--erp-success-ink)] font-bold underline"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmCompleteBatchId(null)}
                                  className="text-erp-muted underline"
                                >
                                  Cancel
                                </button>
                              </span>
                            ) : (
                              <button
                                onClick={() => setConfirmCompleteBatchId(batch.id)}
                                className="erp-btn px-2.5 py-1 text-[11px] font-semibold text-[var(--erp-success-ink)] bg-[var(--erp-success-soft)] hover:brightness-95 border border-[var(--erp-success-border)]"
                              >
                                Mark Completed
                              </button>
                            ))}
                          <span
                            className={`inline-block ml-2 px-2.5 py-1 text-[10px] uppercase font-bold tracking-wider rounded-md border ${
                              batch.status === "Active"
                                ? "bg-[var(--erp-primary-soft)] text-erp-primary border-[var(--erp-primary-soft-border)]"
                                : batch.status === "Upcoming"
                                ? "bg-[var(--erp-warning-soft)] text-[var(--erp-warning-ink)] border-[var(--erp-warning-border)]"
                                : "bg-[var(--erp-bg-subtle)] text-erp-muted border-erp-border"
                            }`}
                          >
                            {batch.status}
                          </span>
                          {onDeleteBatch &&
                            (currentUser ? canDeleteRecord(currentUser, batch) : canWrite) && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSoftDeleteReason("");
                                  setSoftDeleteTarget({ kind: "batch", item: batch });
                                }}
                                title={`Move ${batch.name} to Recycle Bin`}
                                className="p-1.5 text-erp-muted hover:text-[var(--erp-danger)] hover:bg-[var(--erp-danger-soft)] rounded-[8px] transition-colors inline-flex align-middle ml-1"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={onOpenExport ? 7 : 6} className="p-8 text-center text-erp-muted">
                      No active training cohorts configured on file.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* RENDER TAB: FACULTY MANAGEMENT */}
      {activeTab === "faculty" && canViewFaculty && (
        <FacultyManagementPanel
          facultyProfiles={facultyProfiles}
          trainerAssignments={trainerAssignments}
          trainerPayrolls={trainerPayrolls}
          batches={batches}
          courses={courses}
          settings={settings}
          canEdit={canEditFaculty}
          currentUserRole={currentUser?.role}
          initialTab={initialFacultyTab}
          users={users}
          teachers={teachers}
          teacherInvites={teacherInvites}
          batchAssignments={batchAssignments}
          onCreateFaculty={onCreateFaculty || (async () => {})}
          onUpdateFaculty={onUpdateFaculty || (async () => {})}
          onDeleteFaculty={onDeleteFaculty}
          onCreateAssignment={onCreateAssignment || (async () => {})}
          onUpdateAssignment={onUpdateAssignment || (async () => {})}
          onDeleteAssignment={onDeleteAssignment || (async () => {})}
          onGeneratePayroll={
            onGeneratePayroll || (async () => ({ createdCount: 0, skippedCount: 0 }))
          }
          onUpdatePayroll={onUpdatePayroll || (async () => {})}
          onMarkPayrollPaid={
            onMarkPayrollPaid ||
            (async () => ({ linkedExpenseId: "", expenseCreated: false }))
          }
          onCreateTeacherInvite={onCreateTeacherInvite}
          onRevokeTeacherInvite={onRevokeTeacherInvite}
          onApproveTeacher={onApproveTeacher}
          onRejectTeacher={onRejectTeacher}
          onApproveAccessRequest={onApproveAccessRequest}
          onRejectAccessRequest={onRejectAccessRequest}
          onAssignTeacherBatches={onAssignTeacherBatches}
          onToggleTeacherActive={onToggleTeacherActive}
          onResetTeacherRole={onResetTeacherRole}
          onDeleteTeacher={onDeleteTeacher}
          onDeleteTeacherDocument={onDeleteTeacherDocument}
        />
      )}

      {/* MODAL: SOFT DELETE COURSE OR BATCH */}
      {softDeleteTarget && (
        <div
          className="fixed inset-0 bg-[#040b14]/75 backdrop-blur-sm flex items-center justify-center p-4 z-50"
          role="dialog"
          aria-modal="true"
        >
          <div className="erp-card w-full max-w-md p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-[12px] bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] text-[var(--erp-danger)] shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h4 className="text-base font-bold text-erp-ink">
                  Move {softDeleteTarget.kind === "course" ? "Course" : "Batch"} to Recycle Bin?
                </h4>
                <p className="text-xs text-erp-muted leading-relaxed">
                  <strong>{softDeleteTarget.item.name}</strong> will be moved to the Recycle Bin and hidden from active lists and dropdowns. Existing student payment ledgers remain intact.
                </p>
              </div>
            </div>

            <div className="space-y-1.5 text-xs">
              <label className="font-semibold text-erp-ink block">
                Reason for Deletion (Optional)
              </label>
              <textarea
                rows={2}
                maxLength={500}
                value={softDeleteReason}
                onChange={(e) => setSoftDeleteReason(e.target.value)}
                placeholder="Optional note stored in Recycle Bin and Audit Log..."
                className="erp-input w-full px-3 py-2 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-erp-border">
              <button
                type="button"
                disabled={softDeleting}
                onClick={() => {
                  setSoftDeleteTarget(null);
                  setSoftDeleteReason("");
                }}
                className="erp-btn-secondary px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={softDeleting}
                onClick={async () => {
                  if (!softDeleteTarget || softDeleting) return;
                  setSoftDeleting(true);
                  try {
                    const reasonArg = softDeleteReason.trim() || undefined;
                    if (softDeleteTarget.kind === "course" && onDeleteCourse) {
                      await onDeleteCourse(softDeleteTarget.item, reasonArg);
                    } else if (softDeleteTarget.kind === "batch" && onDeleteBatch) {
                      await onDeleteBatch(softDeleteTarget.item, reasonArg);
                    }
                    setSoftDeleteTarget(null);
                    setSoftDeleteReason("");
                  } finally {
                    setSoftDeleting(false);
                  }
                }}
                className="px-4 py-2 rounded-[10px] bg-[var(--erp-danger)] text-white text-xs font-semibold hover:opacity-90 disabled:opacity-45 inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{softDeleting ? "Moving..." : "Move to Recycle Bin"}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
