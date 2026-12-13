import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Briefcase,
  CheckCircle2,
  Copy,
  CreditCard,
  DollarSign,
  Download,
  Edit3,
  ExternalLink,
  FileText,
  History,
  Link2,
  Mail,
  Plus,
  Printer,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  XCircle
} from "lucide-react";
import {
  Batch,
  BatchAssignment,
  Course,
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
import {
  addPaise,
  formatINRFromPaise,
  paiseToInputRupees,
  safePaise,
  toPaise
} from "../utils/money";
import { computePayrollNetPayablePaise } from "../services/erpFirestore";
import { formatTimestampReadable, normalizeAccountStatus, REQUESTABLE_ROLES } from "../utils/rbac";

interface FacultyManagementPanelProps {
  facultyProfiles: FacultyProfile[];
  trainerAssignments: TrainerBatchAssignment[];
  trainerPayrolls: TrainerPayroll[];
  batches: Batch[];
  courses: Course[];
  settings?: InstituteSettings | null;
  canEdit: boolean;
  currentUserRole?: UserRole | null;
  initialTab?: "profile" | "assignments" | "payroll" | "requests";
  users?: UserProfile[];
  teachers?: TeacherProfile[];
  teacherInvites?: TeacherInvite[];
  batchAssignments?: BatchAssignment[];
  onCreateFaculty: (payload: any) => Promise<void>;
  onUpdateFaculty: (id: string, payload: any) => Promise<void>;
  onDeleteFaculty?: (faculty: FacultyProfile, reason?: string) => Promise<void>;
  onCreateAssignment: (payload: any) => Promise<void>;
  onUpdateAssignment: (id: string, payload: any) => Promise<void>;
  onDeleteAssignment: (id: string, label?: string) => Promise<void>;
  onGeneratePayroll: (month: string) => Promise<{ createdCount: number; skippedCount: number }>;
  onUpdatePayroll: (payroll: TrainerPayroll, patch: any) => Promise<void>;
  onMarkPayrollPaid: (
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
}

const SALARY_TYPES: SalaryType[] = ["Fixed Monthly", "Per Lecture", "Per Batch"];

export default function FacultyManagementPanel({
  facultyProfiles,
  trainerAssignments,
  trainerPayrolls,
  batches,
  courses,
  settings,
  canEdit,
  currentUserRole,
  initialTab,
  users = [],
  teachers = [],
  teacherInvites = [],
  batchAssignments = [],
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
  onDeleteTeacherDocument
}: FacultyManagementPanelProps) {
  const isSuperAdmin = currentUserRole === "SUPER_ADMIN";
  const [innerTab, setInnerTab] = useState<"profile" | "assignments" | "payroll" | "requests">(
    initialTab && (initialTab !== "requests" || isSuperAdmin) ? initialTab : "profile"
  );
  useEffect(() => {
    if (initialTab && (initialTab !== "requests" || isSuperAdmin)) {
      setInnerTab(initialTab);
    }
  }, [initialTab, isSuperAdmin]);
  const [bannerNotice, setBannerNotice] = useState("");
  const [bannerError, setBannerError] = useState("");

  // --- PROFILE STATE ---
  const [showFacultyForm, setShowFacultyForm] = useState(false);
  const [editingFacultyId, setEditingFacultyId] = useState<string | null>(null);
  const [fName, setFName] = useState("");
  const [fEmail, setFEmail] = useState("");
  const [fPhone, setFPhone] = useState("");
  const [fSpec, setFSpec] = useState("");
  const [fStatus, setFStatus] = useState<"Active" | "Inactive">("Active");
  const [fSalaryType, setFSalaryType] = useState<SalaryType>("Fixed Monthly");
  const [fBaseSalaryRupees, setFBaseSalaryRupees] = useState("40000");
  const [fRatePerLectureRupees, setFRatePerLectureRupees] = useState("1500");
  const [fJoiningDate, setFJoiningDate] = useState(new Date().toISOString().split("T")[0]);
  const [fBankUpi, setFBankUpi] = useState("");
  const [fNotes, setFNotes] = useState("");
  const [savingFaculty, setSavingFaculty] = useState(false);

  // --- BATCH ASSIGNMENTS STATE ---
  const [showAssignForm, setShowAssignForm] = useState(false);
  const [aFacultyId, setAFacultyId] = useState("");
  const [aBatchId, setABatchId] = useState("");
  const [aSubjectRole, setASubjectRole] = useState("Lead Instructor");
  const [aHoursPerWeek, setAHoursPerWeek] = useState("10");
  const [aStartDate, setAStartDate] = useState(new Date().toISOString().split("T")[0]);
  const [aEndDate, setAEndDate] = useState("");
  const [aStatus, setAStatus] = useState<"Active" | "Completed">("Active");
  const [savingAssignment, setSavingAssignment] = useState(false);
  const [filterAssignFaculty, setFilterAssignFaculty] = useState("all");
  const [filterAssignBatch, setFilterAssignBatch] = useState("all");
  const [filterAssignStatus, setFilterAssignStatus] = useState("all");
  const [confirmDeleteAssignId, setConfirmDeleteAssignId] = useState<string | null>(null);

  // --- PAYROLL STATE ---
  const latestPayrollMonth = useMemo(() => {
    const months = trainerPayrolls.map((p) => p.month).filter(Boolean).sort((a, b) => (a < b ? 1 : -1));
    return months[0] || new Date().toISOString().slice(0, 7);
  }, [trainerPayrolls]);

  const [generateMonth, setGenerateMonth] = useState<string>(latestPayrollMonth);
  const [filterPayrollMonth, setFilterPayrollMonth] = useState<string>("all");
  const [filterPayrollTrainer, setFilterPayrollTrainer] = useState<string>("all");
  const [filterPayrollStatus, setFilterPayrollStatus] = useState<string>("all");
  const [generatingPayroll, setGeneratingPayroll] = useState(false);

  // Edit Payroll Modal
  const [editingPayroll, setEditingPayroll] = useState<TrainerPayroll | null>(null);
  const [editBaseRupees, setEditBaseRupees] = useState("0");
  const [editLectures, setEditLectures] = useState("0");
  const [editRateRupees, setEditRateRupees] = useState("0");
  const [editBonusRupees, setEditBonusRupees] = useState("0");
  const [editDeductionsRupees, setEditDeductionsRupees] = useState("0");
  const [editAdvanceRupees, setEditAdvanceRupees] = useState("0");
  const [editRemarks, setEditRemarks] = useState("");
  const [savingPayrollEdit, setSavingPayrollEdit] = useState(false);

  // Mark Paid Modal
  const [markingPaidPayroll, setMarkingPaidPayroll] = useState<TrainerPayroll | null>(null);
  const [payDate, setPayDate] = useState(new Date().toISOString().split("T")[0]);
  const [payMode, setPayMode] = useState<"UPI" | "Cash" | "Bank Transfer" | "Card" | "Cheque">("Bank Transfer");
  const [payTxnRef, setPayTxnRef] = useState("");
  const [payRemarks, setPayRemarks] = useState("");
  const [savingMarkPaid, setSavingMarkPaid] = useState(false);

  // Salary Slip & Trainer History Modals
  const [slipPayroll, setSlipPayroll] = useState<TrainerPayroll | null>(null);
  const [historyFacultyId, setHistoryFacultyId] = useState<string | null>(null);

  // --- TEACHER REQUESTS, INVITES & ACCESS STATE ---
  const [inviteName, setInviteName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [copiedInviteId, setCopiedInviteId] = useState<string | null>(null);

  const [approvingTeacher, setApprovingTeacher] = useState<TeacherProfile | null>(null);
  const [approveBatchIds, setApproveBatchIds] = useState<string[]>([]);
  const [approveSubjectRole, setApproveSubjectRole] = useState("Lead Instructor");
  const [approveHoursPerWeek, setApproveHoursPerWeek] = useState("10");
  const [approveSalaryType, setApproveSalaryType] = useState<SalaryType>("Fixed Monthly");
  const [approveBaseRupees, setApproveBaseRupees] = useState("40000");
  const [approveRateRupees, setApproveRateRupees] = useState("1500");
  const [savingTeacherAction, setSavingTeacherAction] = useState(false);

  const [rejectingTeacher, setRejectingTeacher] = useState<TeacherProfile | null>(null);
  const [rejectingUser, setRejectingUser] = useState<UserProfile | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [busyAccessUid, setBusyAccessUid] = useState<string | null>(null);

  const [managingBatchesTeacher, setManagingBatchesTeacher] = useState<TeacherProfile | null>(null);
  const [managedBatchIds, setManagedBatchIds] = useState<string[]>([]);
  const [managedSubjectRole, setManagedSubjectRole] = useState("Lead Instructor");
  const [managedHoursPerWeek, setManagedHoursPerWeek] = useState("10");
  const [busyTeacherUid, setBusyTeacherUid] = useState<string | null>(null);
  const [resetRoleTargets, setResetRoleTargets] = useState<
    Record<string, Exclude<UserRole, "TEACHER">>
  >({});
  const [softDeleteModal, setSoftDeleteModal] = useState<{
    title: string;
    subtitle: string;
    detail: string;
    onConfirm: (reason?: string) => Promise<void>;
  } | null>(null);
  const [softDeleteReason, setSoftDeleteReason] = useState("");
  const [softDeleting, setSoftDeleting] = useState(false);

  const showNotice = (msg: string) => {
    setBannerError("");
    setBannerNotice(msg);
    setTimeout(() => setBannerNotice(""), 5000);
  };

  const showError = (msg: string) => {
    setBannerNotice("");
    setBannerError(msg);
  };

  // --- WORKLOAD MAP PER TRAINER ---
  const workloadByFaculty = useMemo(() => {
    const map = new Map<string, { activeBatches: number; completedBatches: number; hoursPerWeek: number }>();
    for (const f of facultyProfiles) {
      map.set(f.id, { activeBatches: 0, completedBatches: 0, hoursPerWeek: 0 });
    }
    for (const a of trainerAssignments) {
      const entry = map.get(a.facultyId) || { activeBatches: 0, completedBatches: 0, hoursPerWeek: 0 };
      if (a.status === "Active") {
        entry.activeBatches += 1;
        entry.hoursPerWeek += Number(a.hoursPerWeek || 0);
      } else {
        entry.completedBatches += 1;
      }
      map.set(a.facultyId, entry);
    }
    return map;
  }, [facultyProfiles, trainerAssignments]);

  // --- PROFILE HANDLERS ---
  const resetFacultyForm = () => {
    setEditingFacultyId(null);
    setFName("");
    setFEmail("");
    setFPhone("");
    setFSpec("");
    setFStatus("Active");
    setFSalaryType("Fixed Monthly");
    setFBaseSalaryRupees("40000");
    setFRatePerLectureRupees("1500");
    setFJoiningDate(new Date().toISOString().split("T")[0]);
    setFBankUpi("");
    setFNotes("");
  };

  const openEditFaculty = (fac: FacultyProfile) => {
    setEditingFacultyId(fac.id);
    setFName(fac.name);
    setFEmail(fac.email);
    setFPhone(fac.phone);
    setFSpec(fac.specialization);
    setFStatus(fac.status);
    setFSalaryType(fac.salaryType);
    setFBaseSalaryRupees(paiseToInputRupees(fac.baseSalary));
    setFRatePerLectureRupees(paiseToInputRupees(fac.ratePerLecture));
    setFJoiningDate(fac.joiningDate || new Date().toISOString().split("T")[0]);
    setFBankUpi(fac.bankAccountOrUpi || "");
    setFNotes(fac.notes || "");
    setShowFacultyForm(true);
  };

  const handleSubmitFaculty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setBannerError("");

    if (!fName.trim() || !fEmail.trim() || !fPhone.trim() || !fSpec.trim()) {
      showError("Name, email, phone, and specialization are required.");
      return;
    }

    let basePaise = 0;
    let ratePaise = 0;
    try {
      basePaise = fSalaryType === "Per Lecture" ? 0 : toPaise(fBaseSalaryRupees || "0");
      ratePaise = fSalaryType === "Per Lecture" ? toPaise(fRatePerLectureRupees || "0") : 0;
    } catch {
      showError("Enter valid INR salary/rate values.");
      return;
    }

    setSavingFaculty(true);
    try {
      const payload = {
        name: fName.trim(),
        email: fEmail.trim(),
        phone: fPhone.trim(),
        specialization: fSpec.trim(),
        status: fStatus,
        salaryType: fSalaryType,
        baseSalary: basePaise,
        ratePerLecture: ratePaise,
        joiningDate: fJoiningDate || new Date().toISOString().split("T")[0],
        bankAccountOrUpi: fBankUpi.trim(),
        notes: fNotes.trim()
      };

      if (editingFacultyId) {
        await onUpdateFaculty(editingFacultyId, payload);
        showNotice(`Updated trainer profile for ${payload.name}.`);
      } else {
        await onCreateFaculty(payload);
        showNotice(`Added trainer profile for ${payload.name}.`);
      }
      resetFacultyForm();
      setShowFacultyForm(false);
    } catch (err: any) {
      showError(err?.message || "Failed to save faculty profile.");
    } finally {
      setSavingFaculty(false);
    }
  };

  // --- ASSIGNMENT HANDLERS ---
  const filteredAssignments = useMemo(() => {
    return trainerAssignments.filter((a) => {
      if (filterAssignFaculty !== "all" && a.facultyId !== filterAssignFaculty) return false;
      if (filterAssignBatch !== "all" && a.batchId !== filterAssignBatch) return false;
      if (filterAssignStatus !== "all" && a.status !== filterAssignStatus) return false;
      return true;
    });
  }, [trainerAssignments, filterAssignFaculty, filterAssignBatch, filterAssignStatus]);

  const handleSubmitAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setBannerError("");

    if (!aFacultyId || !aBatchId || !aSubjectRole.trim()) {
      showError("Select a trainer, target batch, and subject role.");
      return;
    }
    const batch = batches.find((b) => b.id === aBatchId);
    const faculty = facultyProfiles.find((f) => f.id === aFacultyId);
    if (!batch || !faculty) {
      showError("Invalid trainer or batch selected.");
      return;
    }

    setSavingAssignment(true);
    try {
      await onCreateAssignment({
        facultyId: faculty.id,
        facultyName: faculty.name,
        batchId: batch.id,
        batchName: batch.name,
        courseId: batch.courseId,
        subjectRole: aSubjectRole.trim(),
        hoursPerWeek: aHoursPerWeek ? Math.max(0, Number(aHoursPerWeek)) : undefined,
        startDate: aStartDate || new Date().toISOString().split("T")[0],
        endDate: aEndDate || undefined,
        status: aStatus
      });
      showNotice(`Assigned ${faculty.name} to ${batch.name}.`);
      setShowAssignForm(false);
      setAFacultyId("");
      setABatchId("");
      setASubjectRole("Lead Instructor");
      setAHoursPerWeek("10");
      setAEndDate("");
    } catch (err: any) {
      showError(err?.message || "Failed to create batch assignment.");
    } finally {
      setSavingAssignment(false);
    }
  };

  // --- PAYROLL COMPUTATIONS & HANDLERS ---
  const availablePayrollMonths = useMemo(() => {
    return Array.from(
      new Set([
        ...trainerPayrolls.map((p) => p.month).filter(Boolean),
        generateMonth,
        new Date().toISOString().slice(0, 7)
      ])
    ).sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
  }, [trainerPayrolls, generateMonth]);

  const filteredPayrolls = useMemo(() => {
    return trainerPayrolls
      .filter((p) => {
        if (filterPayrollMonth !== "all" && p.month !== filterPayrollMonth) return false;
        if (filterPayrollTrainer !== "all" && p.facultyId !== filterPayrollTrainer) return false;
        if (filterPayrollStatus !== "all" && p.status !== filterPayrollStatus) return false;
        return true;
      })
      .sort((a, b) => (a.month < b.month ? 1 : a.month > b.month ? -1 : 0));
  }, [trainerPayrolls, filterPayrollMonth, filterPayrollTrainer, filterPayrollStatus]);

  const payrollSummaryKpis = useMemo(() => {
    let totalPayable = 0;
    let totalPaid = 0;
    let totalPending = 0;
    for (const p of filteredPayrolls) {
      totalPayable = addPaise(totalPayable, p.netPayable);
      if (p.status === "Paid") {
        totalPaid = addPaise(totalPaid, p.netPayable);
      } else {
        totalPending = addPaise(totalPending, p.netPayable);
      }
    }
    return { totalPayable, totalPaid, totalPending };
  }, [filteredPayrolls]);

  const handleGeneratePayrollClick = async () => {
    if (!canEdit) return;
    if (!/^\d{4}-\d{2}$/.test(generateMonth)) {
      showError("Select a valid payroll month (YYYY-MM).");
      return;
    }
    setGeneratingPayroll(true);
    try {
      const res = await onGeneratePayroll(generateMonth);
      setFilterPayrollMonth(generateMonth);
      if (res.createdCount > 0) {
        showNotice(
          `Generated ${res.createdCount} payroll item(s) for ${generateMonth}${
            res.skippedCount > 0 ? ` (${res.skippedCount} existing skipped)` : ""
          }.`
        );
      } else {
        showNotice(
          `All active trainers already have payroll records for ${generateMonth} (${res.skippedCount} checked).`
        );
      }
    } catch (err: any) {
      showError(err?.message || "Failed to generate payroll.");
    } finally {
      setGeneratingPayroll(false);
    }
  };

  const openEditPayroll = (p: TrainerPayroll) => {
    setEditingPayroll(p);
    setEditBaseRupees(paiseToInputRupees(p.baseAmount));
    setEditLectures(String(p.lecturesTaken || 0));
    setEditRateRupees(paiseToInputRupees(p.ratePerLecture));
    setEditBonusRupees(paiseToInputRupees(p.bonus));
    setEditDeductionsRupees(paiseToInputRupees(p.deductions));
    setEditAdvanceRupees(paiseToInputRupees(p.advanceAdjusted));
    setEditRemarks(p.remarks || "");
  };

  const editPreviewNetPaise = useMemo(() => {
    if (!editingPayroll) return 0;
    try {
      return computePayrollNetPayablePaise({
        salaryType: editingPayroll.salaryType,
        baseAmount: toPaise(editBaseRupees || "0"),
        lecturesTaken: Number(editLectures || 0),
        ratePerLecture: toPaise(editRateRupees || "0"),
        bonus: toPaise(editBonusRupees || "0"),
        deductions: toPaise(editDeductionsRupees || "0"),
        advanceAdjusted: toPaise(editAdvanceRupees || "0")
      });
    } catch {
      return 0;
    }
  }, [
    editingPayroll,
    editBaseRupees,
    editLectures,
    editRateRupees,
    editBonusRupees,
    editDeductionsRupees,
    editAdvanceRupees
  ]);

  const handleSavePayrollEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !editingPayroll) return;
    setSavingPayrollEdit(true);
    try {
      await onUpdatePayroll(editingPayroll, {
        baseAmount: toPaise(editBaseRupees || "0"),
        lecturesTaken: Math.max(0, Math.round(Number(editLectures || 0))),
        ratePerLecture: toPaise(editRateRupees || "0"),
        bonus: toPaise(editBonusRupees || "0"),
        deductions: toPaise(editDeductionsRupees || "0"),
        advanceAdjusted: toPaise(editAdvanceRupees || "0"),
        remarks: editRemarks.trim()
      });
      showNotice(`Updated ${editingPayroll.month} payroll calculations.`);
      setEditingPayroll(null);
    } catch (err: any) {
      showError(err?.message || "Failed to update payroll item.");
    } finally {
      setSavingPayrollEdit(false);
    }
  };

  const openMarkPaidModal = (p: TrainerPayroll) => {
    setMarkingPaidPayroll(p);
    setPayDate(p.paymentDate || new Date().toISOString().split("T")[0]);
    setPayMode(p.paymentMode || "Bank Transfer");
    setPayTxnRef(p.transactionRef || "");
    setPayRemarks(p.remarks || "");
  };

  const handleConfirmMarkPaid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !markingPaidPayroll) return;
    const fac = facultyProfiles.find((f) => f.id === markingPaidPayroll.facultyId);
    const resolvedName = fac?.name || markingPaidPayroll.facultyName || "Faculty Member";
    setSavingMarkPaid(true);
    try {
      const res = await onMarkPayrollPaid(markingPaidPayroll, resolvedName, {
        paymentDate: payDate,
        paymentMode: payMode,
        transactionRef: payTxnRef.trim(),
        remarks: payRemarks.trim()
      });
      showNotice(
        res.expenseCreated
          ? `Marked ${markingPaidPayroll.month} payroll Paid for ${resolvedName} and posted Expense under "Trainer Salaries".`
          : `Updated payment info for ${resolvedName} (linked Expense ${res.linkedExpenseId} preserved).`
      );
      setMarkingPaidPayroll(null);
    } catch (err: any) {
      showError(err?.message || "Failed to mark payroll as paid.");
    } finally {
      setSavingMarkPaid(false);
    }
  };

  const handleDownloadSlipHtml = (payroll: TrainerPayroll) => {
    const fac = facultyProfiles.find((f) => f.id === payroll.facultyId);
    const trainerName = fac?.name || payroll.facultyName || "Trainer";
    const grossBase =
      payroll.salaryType === "Per Lecture"
        ? Math.max(0, payroll.lecturesTaken) * safePaise(payroll.ratePerLecture)
        : safePaise(payroll.baseAmount);
    const instName = settings?.instituteName || "BugSpotter ERP";
    const html = `<!doctype html>
<html><head><meta charset="utf-8"><title>Salary Slip - ${trainerName} (${payroll.month})</title>
<style>
  body { font-family: Inter, Arial, sans-serif; color: #1E1B4B; margin: 32px; }
  .box { max-width: 720px; margin: 0 auto; border: 1px solid #E5E3F5; border-radius: 12px; padding: 28px; }
  .head { display: flex; justify-content: space-between; border-bottom: 1px solid #E5E3F5; padding-bottom: 16px; margin-bottom: 18px; }
  h1 { margin: 0; font-size: 20px; color: #3730A3; }
  .meta { font-size: 12px; color: #6B7280; margin-top: 4px; }
  table { width: 100%; border-collapse: collapse; margin-top: 14px; font-size: 13px; }
  th, td { border-bottom: 1px solid #E5E3F5; padding: 9px 6px; text-align: left; }
  .right { text-align: right; font-family: monospace; }
  .total { font-size: 16px; font-weight: 700; color: #3730A3; background: #F8F7FF; }
</style></head><body>
<div class="box">
  <div class="head">
    <div><h1>${instName}</h1><div class="meta">${settings?.address || ""}</div></div>
    <div style="text-align:right"><strong>TRAINER SALARY SLIP</strong><div class="meta">Period: ${payroll.month}<br/>Status: ${payroll.status}</div></div>
  </div>
  <p><strong>Trainer:</strong> ${trainerName} &nbsp;|&nbsp; <strong>Specialization:</strong> ${fac?.specialization || "Faculty"}<br/>
  <strong>Salary Structure:</strong> ${payroll.salaryType} &nbsp;|&nbsp; <strong>Bank / UPI:</strong> ${fac?.bankAccountOrUpi || "On File"}</p>
  <table>
    <tr><th>Earnings &amp; Adjustments</th><th class="right">Amount (INR)</th></tr>
    <tr><td>${payroll.salaryType === "Per Lecture" ? `Lecture Compensation (${payroll.lecturesTaken} lectures @ ${formatINRFromPaise(payroll.ratePerLecture)})` : `Base Compensation (${payroll.salaryType})`}</td><td class="right">${formatINRFromPaise(grossBase)}</td></tr>
    <tr><td>Performance / Cohort Bonus</td><td class="right">+ ${formatINRFromPaise(payroll.bonus)}</td></tr>
    <tr><td>Deductions</td><td class="right">- ${formatINRFromPaise(payroll.deductions)}</td></tr>
    <tr><td>Advance Adjusted</td><td class="right">- ${formatINRFromPaise(payroll.advanceAdjusted)}</td></tr>
    <tr class="total"><td>Net Payable</td><td class="right">${formatINRFromPaise(payroll.netPayable)}</td></tr>
  </table>
  <p class="meta" style="margin-top:18px;">Payment Date: ${payroll.paymentDate || "Pending"} &middot; Mode: ${payroll.paymentMode || "—"} &middot; Ref: ${payroll.transactionRef || "—"}<br/>Remarks: ${payroll.remarks || "Standard monthly faculty disbursement."}</p>
</div></body></html>`;
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `salary-slip-${trainerName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${payroll.month}.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const historyFaculty = facultyProfiles.find((f) => f.id === historyFacultyId) || null;
  const historyPayrolls = useMemo(
    () =>
      trainerPayrolls
        .filter((p) => p.facultyId === historyFacultyId)
        .sort((a, b) => (a.month < b.month ? 1 : a.month > b.month ? -1 : 0)),
    [trainerPayrolls, historyFacultyId]
  );

  const pendingTeachers = useMemo(
    () => teachers.filter((t) => t.approvalStatus === "Pending"),
    [teachers]
  );
  const reviewedTeachers = useMemo(
    () => teachers.filter((t) => t.approvalStatus !== "Pending"),
    [teachers]
  );

  // Unified pending approval queue: pending /users docs (any requestedRole) + any unmatched pending trainer apps
  const pendingAccessEntries = useMemo(() => {
    const entries: Array<{
      key: string;
      user: UserProfile | null;
      teacher: TeacherProfile | null;
      name: string;
      email: string;
      requestedRole: string;
      requestedRoleLabel: string;
      createdAt?: string;
      authProvider?: string;
    }> = [];
    const seenKeys = new Set<string>();

    const formatReqLabel = (roleVal?: string | null) =>
      REQUESTABLE_ROLES.find((r) => r.value === roleVal)?.label || roleVal || "Contributor";

    for (const u of users) {
      if (u.isDeleted) continue;
      if (normalizeAccountStatus(u.status) !== "pending") continue;
      const uidKey = u.uid || u.id;
      const emailLower = (u.email || "").toLowerCase();
      const matchedTeacher =
        pendingTeachers.find(
          (t) => t.uid === uidKey || t.email.toLowerCase() === emailLower
        ) ||
        teachers.find(
          (t) =>
            t.approvalStatus === "Pending" &&
            (t.uid === uidKey || t.email.toLowerCase() === emailLower)
        ) ||
        null;
      const reqRole = u.requestedRole || (matchedTeacher ? "TEACHER" : "CONTRIBUTOR");
      seenKeys.add(uidKey);
      if (emailLower) seenKeys.add(emailLower);
      entries.push({
        key: uidKey,
        user: u,
        teacher: matchedTeacher,
        name: u.name || matchedTeacher?.name || emailLower || "Applicant",
        email: u.email,
        requestedRole: reqRole,
        requestedRoleLabel: formatReqLabel(reqRole),
        createdAt: u.createdAt,
        authProvider: u.authProvider || "password"
      });
    }

    for (const t of pendingTeachers) {
      const emailLower = (t.email || "").toLowerCase();
      if (seenKeys.has(t.uid) || (emailLower && seenKeys.has(emailLower))) continue;
      entries.push({
        key: t.uid,
        user: null,
        teacher: t,
        name: t.name,
        email: t.email,
        requestedRole: "TEACHER",
        requestedRoleLabel: "Teacher",
        createdAt: t.createdAt,
        authProvider: "password"
      });
    }

    return entries;
  }, [users, pendingTeachers, teachers]);

  const buildInviteUrl = (inv: TeacherInvite) => {
    const origin =
      typeof window !== "undefined" ? `${window.location.origin}${window.location.pathname}` : "";
    const qs = new URLSearchParams({
      invite: inv.id,
      token: inv.inviteToken,
      email: inv.email,
      name: inv.name
    }).toString();
    return `${origin}#/join-trainer?${qs}`;
  };

  const handleCopyInviteLink = async (inv: TeacherInvite) => {
    const url = buildInviteUrl(inv);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedInviteId(inv.id);
      setTimeout(() => setCopiedInviteId(null), 2500);
    } catch {
      showNotice(`Invite link: ${url}`);
    }
  };

  const handleCreateInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin || !onCreateTeacherInvite) return;
    setBannerError("");
    if (!inviteName.trim() || !inviteEmail.trim()) {
      showError("Provide both trainer name and email address.");
      return;
    }
    setCreatingInvite(true);
    try {
      const created = await onCreateTeacherInvite({
        name: inviteName.trim(),
        email: inviteEmail.trim()
      });
      setInviteName("");
      setInviteEmail("");
      showNotice(`Created trainer invite link for ${created.name} (${created.email}).`);
    } catch (err: any) {
      showError(err?.message || "Failed to generate trainer invite.");
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleApproveGeneralUser = async (targetUser: UserProfile) => {
    if (!isSuperAdmin || !onApproveAccessRequest) return;
    const uid = targetUser.uid || targetUser.id;
    setBusyAccessUid(uid);
    setBannerError("");
    try {
      await onApproveAccessRequest(targetUser);
      const reqLabel =
        REQUESTABLE_ROLES.find((r) => r.value === targetUser.requestedRole)?.label ||
        targetUser.requestedRole ||
        "Contributor";
      showNotice(`Approved ${targetUser.name} (${targetUser.email}) as ${reqLabel}.`);
    } catch (err: any) {
      showError(err?.message || "Failed to approve access request.");
    } finally {
      setBusyAccessUid(null);
    }
  };

  const handleConfirmApprove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin || !approvingTeacher || !onApproveTeacher) return;
    setSavingTeacherAction(true);
    try {
      const basePaise =
        approveSalaryType === "Per Lecture" ? 0 : toPaise(approveBaseRupees || "0");
      const ratePaise =
        approveSalaryType === "Per Lecture" ? toPaise(approveRateRupees || "0") : 0;
      await onApproveTeacher(approvingTeacher, {
        batchIds: approveBatchIds,
        subjectRole: approveSubjectRole.trim() || "Lead Instructor",
        hoursPerWeek: Math.max(0, Number(approveHoursPerWeek || 10)),
        salaryType: approveSalaryType,
        baseSalary: basePaise,
        ratePerLecture: ratePaise
      });
      showNotice(
        `Approved ${approvingTeacher.name} (${approveBatchIds.length} batch(es) assigned).`
      );
      setApprovingTeacher(null);
    } catch (err: any) {
      showError(err?.message || "Failed to approve trainer application.");
    } finally {
      setSavingTeacherAction(false);
    }
  };

  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin) return;
    const reason = rejectReason.trim() || "Access request declined by Super Admin.";
    setSavingTeacherAction(true);
    try {
      if (rejectingTeacher && onRejectTeacher) {
        await onRejectTeacher(rejectingTeacher, reason);
        showNotice(`Declined trainer application for ${rejectingTeacher.name}.`);
        setRejectingTeacher(null);
        setRejectReason("");
      } else if (rejectingUser && onRejectAccessRequest) {
        await onRejectAccessRequest(rejectingUser, reason);
        showNotice(`Declined access request for ${rejectingUser.name} (${rejectingUser.email}).`);
        setRejectingUser(null);
        setRejectReason("");
      }
    } catch (err: any) {
      showError(err?.message || "Failed to reject request.");
    } finally {
      setSavingTeacherAction(false);
    }
  };

  const handleSaveManagedBatches = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !managingBatchesTeacher || !onAssignTeacherBatches) return;
    setSavingTeacherAction(true);
    try {
      await onAssignTeacherBatches(managingBatchesTeacher, managedBatchIds, {
        subjectRole: managedSubjectRole.trim() || "Lead Instructor",
        hoursPerWeek: Math.max(0, Number(managedHoursPerWeek || 10))
      });
      showNotice(
        `Updated batch assignments for ${managingBatchesTeacher.name} (${managedBatchIds.length} active batch(es)).`
      );
      setManagingBatchesTeacher(null);
    } catch (err: any) {
      showError(err?.message || "Failed to update batch assignments.");
    } finally {
      setSavingTeacherAction(false);
    }
  };

  return (
    <div id="faculty-management-panel" className="space-y-6">
      {/* Header + 4 Internal Tabs */}
      <div className="erp-card p-5 space-y-4">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-[var(--erp-primary-soft)] text-erp-primary rounded-[12px]">
              <Briefcase className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-erp-ink">
                Faculty Management, Batch Workload &amp; Payroll
              </h3>
              <p className="text-xs text-erp-muted">
                Manage trainer profiles, many-to-many batch assignments, monthly payroll, and teacher onboarding approvals.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap bg-[var(--erp-bg-subtle)] border border-erp-border p-1 rounded-[10px] shrink-0 gap-1">
            <button
              type="button"
              onClick={() => setInnerTab("profile")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-[8px] transition-all whitespace-nowrap ${
                innerTab === "profile"
                  ? "erp-sidebar-active"
                  : "text-erp-muted hover:text-erp-ink"
              }`}
            >
              Profile ({facultyProfiles.length})
            </button>
            <button
              type="button"
              onClick={() => setInnerTab("assignments")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-[8px] transition-all whitespace-nowrap ${
                innerTab === "assignments"
                  ? "erp-sidebar-active"
                  : "text-erp-muted hover:text-erp-ink"
              }`}
            >
              Batch Assignments ({trainerAssignments.length})
            </button>
            <button
              type="button"
              onClick={() => setInnerTab("payroll")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-[8px] transition-all whitespace-nowrap ${
                innerTab === "payroll"
                  ? "erp-sidebar-active"
                  : "text-erp-muted hover:text-erp-ink"
              }`}
            >
              Payroll ({trainerPayrolls.length})
            </button>
            {isSuperAdmin && (
              <button
                type="button"
                onClick={() => setInnerTab("requests")}
                className={`px-3 py-1.5 text-xs font-semibold rounded-[8px] transition-all whitespace-nowrap inline-flex items-center gap-1.5 ${
                  innerTab === "requests"
                    ? "erp-sidebar-active"
                    : "text-erp-muted hover:text-erp-ink"
                }`}
              >
                <span>Requests &amp; Access</span>
                {pendingAccessEntries.length > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-[var(--erp-warning)] text-white">
                    {pendingAccessEntries.length}
                  </span>
                )}
              </button>
            )}
          </div>
        </div>

        {bannerError && (
          <div className="bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] text-[var(--erp-danger-ink)] px-3.5 py-2.5 rounded-[10px] text-xs font-semibold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{bannerError}</span>
          </div>
        )}

        {bannerNotice && (
          <div className="bg-[var(--erp-success-soft)] border border-[var(--erp-success-border)] text-[var(--erp-success-ink)] px-3.5 py-2.5 rounded-[10px] text-xs font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{bannerNotice}</span>
          </div>
        )}
      </div>

      {/* ================= TAB 1: PROFILE ================= */}
      {innerTab === "profile" && (
        <div className="space-y-5">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 erp-card p-5">
            <div>
              <h4 className="text-sm font-bold text-erp-ink">Faculty Directory &amp; Compensation Models</h4>
              <p className="text-xs text-erp-muted">
                Active trainers, specialization tracks, salary types, and live batch workload.
              </p>
            </div>
            {canEdit && (
              <button
                type="button"
                onClick={() => {
                  if (showFacultyForm && !editingFacultyId) {
                    setShowFacultyForm(false);
                  } else {
                    resetFacultyForm();
                    setShowFacultyForm(true);
                  }
                }}
                className="erp-btn-primary px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" /> Add Trainer Profile
              </button>
            )}
          </div>

          {showFacultyForm && canEdit && (
            <form onSubmit={handleSubmitFaculty} className="erp-card p-6 space-y-4">
              <div className="flex justify-between items-center border-b border-erp-border pb-2.5">
                <h4 className="text-sm font-bold text-erp-primary">
                  {editingFacultyId ? "Edit Trainer Profile" : "Register New Faculty Trainer"}
                </h4>
                <button
                  type="button"
                  onClick={() => {
                    resetFacultyForm();
                    setShowFacultyForm(false);
                  }}
                  className="text-xs text-erp-muted hover:text-erp-ink font-semibold"
                >
                  Cancel
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase">Full Name *</label>
                  <input
                    type="text"
                    required
                    value={fName}
                    onChange={(e) => setFName(e.target.value)}
                    placeholder="e.g. Nisha Patel"
                    className="erp-input w-full px-3 py-2 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase">Email *</label>
                  <input
                    type="email"
                    required
                    value={fEmail}
                    onChange={(e) => setFEmail(e.target.value)}
                    placeholder="trainer@bugspotter.in"
                    className="erp-input w-full px-3 py-2 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase">Phone *</label>
                  <input
                    type="text"
                    required
                    value={fPhone}
                    onChange={(e) => setFPhone(e.target.value)}
                    placeholder="+91 98220 11223"
                    className="erp-input w-full px-3 py-2 text-sm font-mono"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase">Specialization *</label>
                  <input
                    type="text"
                    required
                    value={fSpec}
                    onChange={(e) => setFSpec(e.target.value)}
                    placeholder="e.g. MERN Stack & Cloud"
                    className="erp-input w-full px-3 py-2 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase">Joining Date</label>
                  <input
                    type="date"
                    value={fJoiningDate}
                    onChange={(e) => setFJoiningDate(e.target.value)}
                    className="erp-input w-full px-3 py-2 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase">Status</label>
                  <select
                    value={fStatus}
                    onChange={(e) => setFStatus(e.target.value as "Active" | "Inactive")}
                    className="erp-input w-full px-3 py-2 text-sm"
                  >
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase">Salary Type *</label>
                  <select
                    value={fSalaryType}
                    onChange={(e) => setFSalaryType(e.target.value as SalaryType)}
                    className="erp-input w-full px-3 py-2 text-sm"
                  >
                    {SALARY_TYPES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                {fSalaryType !== "Per Lecture" ? (
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-erp-muted uppercase">
                      {fSalaryType === "Per Batch" ? "Rate Per Batch (INR)" : "Fixed Monthly Salary (INR)"}
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={fBaseSalaryRupees}
                      onChange={(e) => setFBaseSalaryRupees(e.target.value)}
                      className="erp-input w-full px-3 py-2 text-sm font-mono tabular-nums"
                    />
                  </div>
                ) : (
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-erp-muted uppercase">
                      Rate Per Lecture (INR)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={fRatePerLectureRupees}
                      onChange={(e) => setFRatePerLectureRupees(e.target.value)}
                      className="erp-input w-full px-3 py-2 text-sm font-mono tabular-nums"
                    />
                  </div>
                )}

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase">Bank A/C or UPI ID</label>
                  <input
                    type="text"
                    value={fBankUpi}
                    onChange={(e) => setFBankUpi(e.target.value)}
                    placeholder="e.g. trainer@okicici"
                    className="erp-input w-full px-3 py-2 text-sm font-mono"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-erp-muted uppercase">Notes</label>
                <input
                  type="text"
                  maxLength={500}
                  value={fNotes}
                  onChange={(e) => setFNotes(e.target.value)}
                  placeholder="Optional mentor notes or contract details..."
                  className="erp-input w-full px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="submit"
                  disabled={savingFaculty}
                  className="erp-btn-primary px-5 py-2 text-xs font-semibold disabled:opacity-50"
                >
                  {savingFaculty
                    ? "Saving..."
                    : editingFacultyId
                    ? "Save Profile Changes"
                    : "Create Trainer Profile"}
                </button>
              </div>
            </form>
          )}

          <div className="erp-table-wrap overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="erp-table-head text-[10px] uppercase tracking-wider font-bold">
                  <th className="p-3.5">Trainer &amp; Contact</th>
                  <th className="p-3.5">Specialization</th>
                  <th className="p-3.5">Salary Model</th>
                  <th className="p-3.5 text-center">Active Workload</th>
                  <th className="p-3.5 text-center">Status</th>
                  <th className="p-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {facultyProfiles.length > 0 ? (
                  facultyProfiles.map((fac) => {
                    const wl = workloadByFaculty.get(fac.id) || {
                      activeBatches: 0,
                      completedBatches: 0,
                      hoursPerWeek: 0
                    };
                    return (
                      <tr key={fac.id} className="erp-table-row text-erp-ink">
                        <td className="p-3.5">
                          <div className="font-bold text-erp-ink text-sm">{fac.name}</div>
                          <div className="text-erp-muted text-[11px]">{fac.email}</div>
                          <div className="text-erp-muted text-[11px] font-mono tabular-nums">
                            {fac.phone} &middot; Joined {fac.joiningDate}
                          </div>
                        </td>
                        <td className="p-3.5">
                          <div className="font-semibold text-erp-ink">{fac.specialization}</div>
                          {fac.bankAccountOrUpi && (
                            <div className="text-[10px] font-mono text-erp-muted mt-0.5">
                              UPI/Bank: {fac.bankAccountOrUpi}
                            </div>
                          )}
                        </td>
                        <td className="p-3.5">
                          <span className="inline-block px-2 py-0.5 rounded-md text-[10px] font-bold bg-[var(--erp-primary-soft)] text-erp-primary border border-[var(--erp-primary-soft-border)]">
                            {fac.salaryType}
                          </span>
                          <div className="font-mono font-bold text-erp-ink mt-1 tabular-nums">
                            {fac.salaryType === "Per Lecture"
                              ? `${formatINRFromPaise(fac.ratePerLecture)} / lecture`
                              : fac.salaryType === "Per Batch"
                              ? `${formatINRFromPaise(fac.baseSalary)} / batch`
                              : `${formatINRFromPaise(fac.baseSalary)} / month`}
                          </div>
                        </td>
                        <td className="p-3.5 text-center">
                          <div className="font-mono font-bold text-erp-ink tabular-nums">
                            {wl.activeBatches} active batch{wl.activeBatches === 1 ? "" : "es"}
                          </div>
                          <div className="text-[10px] text-erp-muted font-mono tabular-nums">
                            {wl.hoursPerWeek} hrs/week
                          </div>
                        </td>
                        <td className="p-3.5 text-center">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border ${
                              fac.status === "Active"
                                ? "bg-[var(--erp-success-soft)] text-[var(--erp-success-ink)] border-[var(--erp-success-border)]"
                                : "bg-[var(--erp-bg-subtle)] text-erp-muted border-erp-border"
                            }`}
                          >
                            {fac.status}
                          </span>
                        </td>
                        <td className="p-3.5 text-right whitespace-nowrap space-x-1">
                          <button
                            type="button"
                            onClick={() => setHistoryFacultyId(fac.id)}
                            className="erp-btn px-2 py-1 text-erp-muted hover:text-erp-primary hover:bg-[var(--erp-bg-hover)] inline-flex items-center gap-1 text-xs font-medium"
                          >
                            <History className="w-3.5 h-3.5" /> Salary History
                          </button>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => openEditFaculty(fac)}
                              className="erp-btn px-2 py-1 text-erp-muted hover:text-erp-primary hover:bg-[var(--erp-bg-hover)] inline-flex items-center gap-1 text-xs font-medium"
                            >
                              <Edit3 className="w-3.5 h-3.5" /> Edit
                            </button>
                          )}
                          {canEdit && onDeleteFaculty && (
                            <button
                              type="button"
                              onClick={() => {
                                setSoftDeleteReason("");
                                setSoftDeleteModal({
                                  title: "Move Faculty Profile to Recycle Bin?",
                                  subtitle: `${fac.name} (${fac.email})`,
                                  detail:
                                    "The faculty profile and its active batch assignments will move to the Recycle Bin. Historical Trainer Payroll & Expense records remain untouched.",
                                  onConfirm: (reason) => onDeleteFaculty(fac, reason)
                                });
                              }}
                              title={`Move ${fac.name} to Recycle Bin`}
                              className="erp-btn px-2 py-1 text-erp-muted hover:text-[var(--erp-danger)] hover:bg-[var(--erp-danger-soft)] inline-flex items-center gap-1 text-xs font-medium"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-erp-muted">
                      No faculty profiles created yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= TAB 2: BATCH ASSIGNMENTS ================= */}
      {innerTab === "assignments" && (
        <div className="space-y-5">
          {/* Workload Overview Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="erp-kpi-card p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-erp-muted">
                Active Trainers Assigned
              </div>
              <div className="text-xl font-bold font-mono tabular-nums text-erp-ink mt-1">
                {new Set(trainerAssignments.filter((a) => a.status === "Active").map((a) => a.facultyId)).size} /{" "}
                {facultyProfiles.filter((f) => f.status === "Active").length}
              </div>
            </div>
            <div className="erp-kpi-card p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-erp-muted">
                Active Batch Assignments
              </div>
              <div className="text-xl font-bold font-mono tabular-nums text-erp-primary mt-1">
                {trainerAssignments.filter((a) => a.status === "Active").length}
              </div>
            </div>
            <div className="erp-kpi-card p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-erp-muted">
                Scheduled Weekly Teaching Hours
              </div>
              <div className="text-xl font-bold font-mono tabular-nums text-[var(--erp-success-ink)] mt-1">
                {trainerAssignments
                  .filter((a) => a.status === "Active")
                  .reduce((sum, a) => sum + Number(a.hoursPerWeek || 0), 0)}{" "}
                hrs/wk
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 erp-card p-5">
            <div>
              <h4 className="text-sm font-bold text-erp-ink">Trainer &harr; Batch Mapping (Many-to-Many)</h4>
              <p className="text-xs text-erp-muted">
                Assign multiple trainers per batch (Lead, Lab Mentor, Reviewer) or multiple batches to one trainer.
              </p>
            </div>
            {canEdit && (
              <button
                type="button"
                onClick={() => setShowAssignForm((prev) => !prev)}
                className="erp-btn-primary px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Link2 className="w-4 h-4" /> Assign Trainer to Batch
              </button>
            )}
          </div>

          {showAssignForm && canEdit && (
            <form onSubmit={handleSubmitAssignment} className="erp-card p-6 space-y-4">
              <h4 className="text-sm font-bold text-erp-primary border-b border-erp-border pb-2">
                New Trainer-Batch Assignment
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase">Trainer *</label>
                  <select
                    required
                    value={aFacultyId}
                    onChange={(e) => setAFacultyId(e.target.value)}
                    className="erp-input w-full px-3 py-2 text-sm"
                  >
                    <option value="">-- Choose Trainer --</option>
                    {facultyProfiles
                      .filter((f) => f.status === "Active")
                      .map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name} ({f.specialization})
                        </option>
                      ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase">Target Batch *</label>
                  <select
                    required
                    value={aBatchId}
                    onChange={(e) => setABatchId(e.target.value)}
                    className="erp-input w-full px-3 py-2 text-sm"
                  >
                    <option value="">-- Choose Batch --</option>
                    {batches.map((b) => {
                      const c = courses.find((cr) => cr.id === b.courseId);
                      return (
                        <option key={b.id} value={b.id}>
                          {b.name} ({c?.code || "Course"})
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase">Subject / Role *</label>
                  <input
                    type="text"
                    required
                    value={aSubjectRole}
                    onChange={(e) => setASubjectRole(e.target.value)}
                    placeholder="e.g. Lead Instructor / Lab Mentor"
                    className="erp-input w-full px-3 py-2 text-sm"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase">Hours / Week</label>
                  <input
                    type="number"
                    min={0}
                    max={168}
                    value={aHoursPerWeek}
                    onChange={(e) => setAHoursPerWeek(e.target.value)}
                    className="erp-input w-full px-3 py-2 text-sm font-mono tabular-nums"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase">Start Date *</label>
                  <input
                    type="date"
                    required
                    value={aStartDate}
                    onChange={(e) => setAStartDate(e.target.value)}
                    className="erp-input w-full px-3 py-2 text-sm"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase">End Date (Optional)</label>
                  <input
                    type="date"
                    value={aEndDate}
                    onChange={(e) => setAEndDate(e.target.value)}
                    className="erp-input w-full px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAssignForm(false)}
                  className="erp-btn-secondary px-4 py-2 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingAssignment}
                  className="erp-btn-primary px-5 py-2 text-xs font-semibold disabled:opacity-50"
                >
                  {savingAssignment ? "Assigning..." : "Save Batch Assignment"}
                </button>
              </div>
            </form>
          )}

          {/* Assignment Filters */}
          <div className="erp-subcard grid grid-cols-1 md:grid-cols-3 gap-3 p-3.5">
            <select
              value={filterAssignFaculty}
              onChange={(e) => setFilterAssignFaculty(e.target.value)}
              className="erp-input px-3 py-2 text-xs"
            >
              <option value="all">👤 All Trainers</option>
              {facultyProfiles.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
            <select
              value={filterAssignBatch}
              onChange={(e) => setFilterAssignBatch(e.target.value)}
              className="erp-input px-3 py-2 text-xs"
            >
              <option value="all">👥 All Batches</option>
              {batches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <select
              value={filterAssignStatus}
              onChange={(e) => setFilterAssignStatus(e.target.value)}
              className="erp-input px-3 py-2 text-xs"
            >
              <option value="all">🚦 All Assignment Statuses</option>
              <option value="Active">Active</option>
              <option value="Completed">Completed</option>
            </select>
          </div>

          <div className="erp-table-wrap overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="erp-table-head text-[10px] uppercase tracking-wider font-bold">
                  <th className="p-3.5">Trainer</th>
                  <th className="p-3.5">Batch &amp; Course</th>
                  <th className="p-3.5">Subject / Role</th>
                  <th className="p-3.5 text-center">Weekly Load</th>
                  <th className="p-3.5">Timeline</th>
                  <th className="p-3.5 text-center">Status</th>
                  {canEdit && <th className="p-3.5 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {filteredAssignments.length > 0 ? (
                  filteredAssignments.map((asg) => {
                    const fac = facultyProfiles.find((f) => f.id === asg.facultyId);
                    const batch = batches.find((b) => b.id === asg.batchId);
                    const course = courses.find((c) => c.id === asg.courseId);
                    return (
                      <tr key={asg.id} className="erp-table-row text-erp-ink">
                        <td className="p-3.5 font-bold text-erp-ink">{fac?.name || asg.facultyId}</td>
                        <td className="p-3.5">
                          <div className="font-semibold text-erp-ink">{batch?.name || asg.batchId}</div>
                          <div className="text-[10px] font-mono text-erp-primary">
                            {course ? `${course.code} · ${course.name}` : asg.courseId}
                          </div>
                        </td>
                        <td className="p-3.5">{asg.subjectRole}</td>
                        <td className="p-3.5 text-center font-mono tabular-nums">
                          {asg.hoursPerWeek !== undefined ? `${asg.hoursPerWeek} hrs/wk` : "—"}
                        </td>
                        <td className="p-3.5 font-mono text-[11px] text-erp-muted">
                          {asg.startDate} {asg.endDate ? `→ ${asg.endDate}` : "→ Ongoing"}
                        </td>
                        <td className="p-3.5 text-center">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border ${
                              asg.status === "Active"
                                ? "bg-[var(--erp-primary-soft)] text-erp-primary border-[var(--erp-primary-soft-border)]"
                                : "bg-[var(--erp-success-soft)] text-[var(--erp-success-ink)] border-[var(--erp-success-border)]"
                            }`}
                          >
                            {asg.status}
                          </span>
                        </td>
                        {canEdit && (
                          <td className="p-3.5 text-right whitespace-nowrap space-x-1.5">
                            <button
                              type="button"
                              onClick={async () => {
                                const nextStatus = asg.status === "Active" ? "Completed" : "Active";
                                await onUpdateAssignment(asg.id, { status: nextStatus });
                                showNotice(`Marked assignment as ${nextStatus}.`);
                              }}
                              className="erp-btn px-2 py-1 text-[11px] font-semibold bg-[var(--erp-bg-subtle)] hover:bg-[var(--erp-bg-hover)] border border-erp-border text-erp-ink"
                            >
                              {asg.status === "Active" ? "Mark Completed" : "Reactivate"}
                            </button>

                            {confirmDeleteAssignId === asg.id ? (
                              <span className="inline-flex items-center gap-1 text-[10px] bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] px-2 py-0.5 rounded-md">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await onDeleteAssignment(
                                      asg.id,
                                      `${fac?.name || asg.facultyId} @ ${batch?.name || asg.batchId}`
                                    );
                                    setConfirmDeleteAssignId(null);
                                  }}
                                  className="text-[var(--erp-danger-ink)] font-bold underline"
                                >
                                  Remove
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteAssignId(null)}
                                  className="text-erp-muted underline"
                                >
                                  No
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteAssignId(asg.id)}
                                className="erp-btn p-1.5 text-erp-muted hover:text-[var(--erp-danger-ink)] hover:bg-[var(--erp-danger-soft)] inline-flex"
                                title="Remove Assignment"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={canEdit ? 7 : 6} className="p-8 text-center text-erp-muted">
                      No batch assignments match your current filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= TAB 3: PAYROLL ================= */}
      {innerTab === "payroll" && (
        <div className="space-y-5">
          {/* KPI Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="erp-kpi-card p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-erp-muted">
                Total Net Payable (Filtered)
              </div>
              <div className="text-xl font-bold font-mono tabular-nums text-erp-ink mt-1">
                {formatINRFromPaise(payrollSummaryKpis.totalPayable)}
              </div>
            </div>
            <div className="erp-kpi-card p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-erp-muted">
                Disbursed / Paid
              </div>
              <div className="text-xl font-bold font-mono tabular-nums text-[var(--erp-success-ink)] mt-1">
                {formatINRFromPaise(payrollSummaryKpis.totalPaid)}
              </div>
            </div>
            <div className="erp-kpi-card p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-erp-muted">
                Pending Payout
              </div>
              <div className="text-xl font-bold font-mono tabular-nums text-[var(--erp-warning-ink)] mt-1">
                {formatINRFromPaise(payrollSummaryKpis.totalPending)}
              </div>
            </div>
          </div>

          {/* Generate Payroll & Filter Controls */}
          <div className="erp-card p-5 space-y-4">
            <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 border-b border-erp-border pb-4">
              <div>
                <h4 className="text-sm font-bold text-erp-ink">Monthly Faculty Payroll Desk</h4>
                <p className="text-xs text-erp-muted">
                  Generate monthly payroll for active trainers, adjust lectures/bonuses, mark paid, and sync to Expenses.
                </p>
              </div>

              {canEdit && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <input
                    type="month"
                    value={generateMonth}
                    onChange={(e) => setGenerateMonth(e.target.value)}
                    className="erp-input px-3 py-2 text-xs font-mono"
                  />
                  <button
                    type="button"
                    disabled={generatingPayroll}
                    onClick={handleGeneratePayrollClick}
                    className="erp-btn-primary px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    <DollarSign className="w-4 h-4" />
                    <span>{generatingPayroll ? "Generating..." : "Generate Payroll"}</span>
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <select
                value={filterPayrollMonth}
                onChange={(e) => setFilterPayrollMonth(e.target.value)}
                className="erp-input px-3 py-2 text-xs font-mono"
              >
                <option value="all">📅 All Payroll Months</option>
                {availablePayrollMonths.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>

              <select
                value={filterPayrollTrainer}
                onChange={(e) => setFilterPayrollTrainer(e.target.value)}
                className="erp-input px-3 py-2 text-xs"
              >
                <option value="all">👤 All Trainers</option>
                {facultyProfiles.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>

              <select
                value={filterPayrollStatus}
                onChange={(e) => setFilterPayrollStatus(e.target.value)}
                className="erp-input px-3 py-2 text-xs"
              >
                <option value="all">🚦 All Statuses</option>
                <option value="Pending">Pending</option>
                <option value="Paid">Paid</option>
              </select>
            </div>
          </div>

          {/* Payroll Table */}
          <div className="erp-table-wrap overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="erp-table-head text-[10px] uppercase tracking-wider font-bold">
                  <th className="p-3.5">Trainer &amp; Month</th>
                  <th className="p-3.5">Base / Lectures</th>
                  <th className="p-3.5 text-right">Bonus</th>
                  <th className="p-3.5 text-right">Deductions &amp; Adv</th>
                  <th className="p-3.5 text-right">Net Payable</th>
                  <th className="p-3.5 text-center">Status</th>
                  <th className="p-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredPayrolls.length > 0 ? (
                  filteredPayrolls.map((p) => {
                    const fac = facultyProfiles.find((f) => f.id === p.facultyId);
                    const trainerName = fac?.name || p.facultyName || p.facultyId;
                    const dedTotal = addPaise(p.deductions, p.advanceAdjusted);
                    return (
                      <tr key={p.id} className="erp-table-row text-erp-ink">
                        <td className="p-3.5">
                          <div className="font-bold text-erp-ink text-sm">{trainerName}</div>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <span className="font-mono text-[11px] font-bold text-erp-primary">{p.month}</span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--erp-bg-subtle)] border border-erp-border text-erp-muted">
                              {p.salaryType}
                            </span>
                          </div>
                        </td>
                        <td className="p-3.5 font-mono tabular-nums">
                          {p.salaryType === "Per Lecture" ? (
                            <div>
                              <div className="font-semibold">
                                {p.lecturesTaken} lec &times; {formatINRFromPaise(p.ratePerLecture)}
                              </div>
                              <div className="text-[10px] text-erp-muted">
                                = {formatINRFromPaise(p.lecturesTaken * safePaise(p.ratePerLecture))}
                              </div>
                            </div>
                          ) : (
                            <div className="font-semibold">{formatINRFromPaise(p.baseAmount)}</div>
                          )}
                        </td>
                        <td className="p-3.5 text-right font-mono tabular-nums text-[var(--erp-success-ink)]">
                          +{formatINRFromPaise(p.bonus)}
                        </td>
                        <td className="p-3.5 text-right font-mono tabular-nums text-[var(--erp-danger-ink)]">
                          -{formatINRFromPaise(dedTotal)}
                        </td>
                        <td className="p-3.5 text-right font-mono tabular-nums font-extrabold text-sm text-erp-ink">
                          {formatINRFromPaise(p.netPayable)}
                        </td>
                        <td className="p-3.5 text-center">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border ${
                              p.status === "Paid"
                                ? "bg-[var(--erp-success-soft)] text-[var(--erp-success-ink)] border-[var(--erp-success-border)]"
                                : "bg-[var(--erp-warning-soft)] text-[var(--erp-warning-ink)] border-[var(--erp-warning-border)]"
                            }`}
                          >
                            {p.status}
                          </span>
                          {p.status === "Paid" && p.paymentDate && (
                            <div className="text-[10px] font-mono text-erp-muted mt-0.5">
                              {p.paymentDate} &middot; {p.paymentMode}
                            </div>
                          )}
                        </td>
                        <td className="p-3.5 text-right whitespace-nowrap space-x-1">
                          {canEdit && p.status === "Pending" && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditPayroll(p)}
                                className="erp-btn px-2 py-1 text-erp-muted hover:text-erp-primary hover:bg-[var(--erp-bg-hover)] inline-flex items-center gap-1 text-xs font-medium"
                              >
                                <Edit3 className="w-3.5 h-3.5" /> Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => openMarkPaidModal(p)}
                                className="erp-btn px-2.5 py-1 bg-[var(--erp-success-soft)] text-[var(--erp-success-ink)] border border-[var(--erp-success-border)] rounded-[8px] text-[11px] font-bold hover:opacity-90 inline-flex items-center gap-1"
                              >
                                <CreditCard className="w-3.5 h-3.5" /> Mark Paid
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => setSlipPayroll(p)}
                            className="erp-btn px-2 py-1 text-erp-muted hover:text-erp-primary hover:bg-[var(--erp-bg-hover)] inline-flex items-center gap-1 text-xs font-medium"
                          >
                            <FileText className="w-3.5 h-3.5" /> Slip
                          </button>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-erp-muted">
                      No payroll records found. Choose a month and click Generate Payroll to begin.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= TAB 4: PENDING ACCESS REQUESTS, TRAINER APPLICATIONS & INVITES (SUPER_ADMIN ONLY) ================= */}
      {innerTab === "requests" && isSuperAdmin && (
        <div className="space-y-6">
          {/* Invite Generator */}
          <div className="erp-card p-5 space-y-4">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-erp-border pb-3">
              <div>
                <h4 className="text-sm font-bold text-erp-ink flex items-center gap-2">
                  <UserPlus className="w-4 h-4 text-erp-primary" />
                  <span>Invite a Trainer / Instructor</span>
                </h4>
                <p className="text-xs text-erp-muted">
                  Generate a direct Join-as-Trainer onboarding link. Invited trainers still wait in Pending status until approved by the Super Admin.
                </p>
              </div>
            </div>

            <form onSubmit={handleCreateInviteSubmit} className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-erp-muted uppercase">Trainer Name *</label>
                <input
                  type="text"
                  required
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                  placeholder="e.g. Ananya Kulkarni"
                  className="erp-input w-full px-3 py-2 text-xs"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-erp-muted uppercase">Trainer Email *</label>
                <div className="relative">
                  <Mail className="w-3.5 h-3.5 text-erp-muted absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="ananya@example.com"
                    className="erp-input w-full pl-8 pr-3 py-2 text-xs"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={creatingInvite}
                className="erp-btn-primary px-4 py-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>{creatingInvite ? "Creating Invite..." : "Generate Invite Link"}</span>
              </button>
            </form>

            {teacherInvites.length > 0 && (
              <div className="erp-table-wrap overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="erp-table-head text-[10px] uppercase tracking-wider font-bold">
                      <th className="p-3">Invited Trainer</th>
                      <th className="p-3 text-center">Status</th>
                      <th className="p-3">Issued By</th>
                      <th className="p-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {teacherInvites.map((inv) => (
                      <tr key={inv.id} className="erp-table-row text-erp-ink">
                        <td className="p-3">
                          <div className="font-bold">{inv.name}</div>
                          <div className="text-[11px] font-mono text-erp-muted">{inv.email}</div>
                        </td>
                        <td className="p-3 text-center">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${
                              inv.status === "Accepted"
                                ? "bg-[var(--erp-success-soft)] text-[var(--erp-success-ink)] border-[var(--erp-success-border)]"
                                : inv.status === "Revoked"
                                ? "bg-[var(--erp-danger-soft)] text-[var(--erp-danger-ink)] border-[var(--erp-danger-border)]"
                                : "bg-[var(--erp-warning-soft)] text-[var(--erp-warning-ink)] border-[var(--erp-warning-border)]"
                            }`}
                          >
                            {inv.status}
                          </span>
                        </td>
                        <td className="p-3 text-[11px] text-erp-muted">
                          {inv.invitedByName || inv.invitedByUid}
                        </td>
                        <td className="p-3 text-right whitespace-nowrap space-x-1.5">
                          {inv.status === "Pending" && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleCopyInviteLink(inv)}
                                className="erp-btn-secondary px-2.5 py-1 text-[11px] font-semibold inline-flex items-center gap-1"
                              >
                                <Copy className="w-3 h-3" />
                                <span>{copiedInviteId === inv.id ? "Copied" : "Copy Link"}</span>
                              </button>
                              {onRevokeTeacherInvite && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await onRevokeTeacherInvite(inv);
                                      showNotice(`Revoked invite for ${inv.email}.`);
                                    } catch (err: any) {
                                      showError(err?.message || "Failed to revoke invite.");
                                    }
                                  }}
                                  className="erp-btn px-2.5 py-1 text-[11px] font-semibold bg-[var(--erp-danger-soft)] text-[var(--erp-danger-ink)] border border-[var(--erp-danger-border)]"
                                >
                                  Revoke
                                </button>
                              )}
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Pending Access & Role Approval Queue (All Requestable Roles) */}
          <div className="erp-card p-5 space-y-4">
            <div className="flex justify-between items-center border-b border-erp-border pb-3">
              <div>
                <h4 className="text-sm font-bold text-erp-ink">
                  Pending Access &amp; Role Approval Requests ({pendingAccessEntries.length})
                </h4>
                <p className="text-xs text-erp-muted">
                  Review new user sign-ups and trainer applications. Only the Super Admin can approve, reject, or assign roles.
                </p>
              </div>
            </div>

            {pendingAccessEntries.length > 0 ? (
              <div className="erp-table-wrap overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="erp-table-head text-[10px] uppercase tracking-wider font-bold">
                      <th className="p-3.5">Applicant</th>
                      <th className="p-3.5">Requested Role</th>
                      <th className="p-3.5">Details / Credentials</th>
                      <th className="p-3.5 text-center">Status</th>
                      <th className="p-3.5 text-right">Super Admin Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pendingAccessEntries.map((entry) => {
                      const t = entry.teacher;
                      const u = entry.user;
                      const isEntryBusy = busyAccessUid === entry.key;

                      return (
                        <tr key={entry.key} className="erp-table-row text-erp-ink align-top">
                          <td className="p-3.5">
                            <div className="flex items-center gap-2.5">
                              {t?.photoUrl ? (
                                <img
                                  src={t.photoUrl}
                                  alt={entry.name}
                                  className="w-9 h-9 rounded-[8px] object-cover border border-erp-border shrink-0"
                                />
                              ) : (
                                <div className="w-9 h-9 rounded-[8px] bg-gradient-to-br from-[#22d3ee] to-[#0ea5e9] text-[#04111d] font-bold text-xs flex items-center justify-center shrink-0">
                                  {(entry.name || "U").charAt(0).toUpperCase()}
                                </div>
                              )}
                              <div>
                                <div className="font-bold text-erp-ink">{entry.name}</div>
                                <div className="text-[11px] font-mono text-erp-muted">{entry.email}</div>
                                {entry.createdAt && (
                                  <div className="text-[10px] text-erp-muted">
                                    Submitted: {formatTimestampReadable(entry.createdAt)}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="p-3.5">
                            <span className="inline-block px-2.5 py-1 rounded-md text-[11px] font-bold bg-[var(--erp-primary-soft)] text-erp-primary border border-[var(--erp-primary-soft-border)]">
                              {entry.requestedRoleLabel}
                            </span>
                            <div className="text-[10px] font-mono text-erp-muted mt-1">
                              {entry.requestedRole}
                            </div>
                          </td>
                          <td className="p-3.5 text-[11px] text-erp-muted space-y-1">
                            {t ? (
                              <>
                                <div>
                                  <strong className="text-erp-ink">{t.qualification || "Trainer"}</strong> &middot;{" "}
                                  {t.experienceYears} yr(s) &middot; {t.phone}
                                </div>
                                {t.skills && t.skills.length > 0 && (
                                  <div className="flex flex-wrap gap-1">
                                    {t.skills.slice(0, 4).map((skill, idx) => (
                                      <span
                                        key={idx}
                                        className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[var(--erp-bg-subtle)] border border-erp-border text-erp-ink"
                                      >
                                        {skill}
                                      </span>
                                    ))}
                                  </div>
                                )}
                                {(t.resumeUrl || t.resumeFileName) && (
                                  <div>
                                    {t.resumeUrl ? (
                                      <a
                                        href={t.resumeUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="text-erp-primary hover:underline font-semibold inline-flex items-center gap-1"
                                      >
                                        <span>{t.resumeFileName || "View Resume"}</span>
                                        <ExternalLink className="w-3 h-3" />
                                      </a>
                                    ) : (
                                      <span className="font-mono">{t.resumeFileName}</span>
                                    )}
                                  </div>
                                )}
                              </>
                            ) : (
                              <div>
                                Standard Sign-Up ({entry.authProvider || "password"}) &middot; Awaiting role activation
                              </div>
                            )}
                          </td>
                          <td className="p-3.5 text-center">
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-[var(--erp-warning-soft)] text-[var(--erp-warning-ink)] border border-[var(--erp-warning-border)]">
                              Pending
                            </span>
                          </td>
                          <td className="p-3.5 text-right whitespace-nowrap">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              {t ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={isEntryBusy}
                                    onClick={() => {
                                      setApprovingTeacher(t);
                                      setApproveBatchIds(t.assignedBatchIds || []);
                                      setApproveSubjectRole("Lead Instructor");
                                      setApproveHoursPerWeek("10");
                                      setApproveSalaryType("Fixed Monthly");
                                      setApproveBaseRupees("40000");
                                      setApproveRateRupees("1500");
                                    }}
                                    className="erp-btn-primary px-3 py-1.5 text-[11px] font-semibold inline-flex items-center gap-1"
                                  >
                                    <UserCheck className="w-3.5 h-3.5" /> Approve &amp; Assign Batches
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isEntryBusy}
                                    onClick={() => {
                                      setRejectingTeacher(t);
                                      setRejectingUser(null);
                                      setRejectReason("");
                                    }}
                                    className="erp-btn px-3 py-1.5 text-[11px] font-semibold bg-[var(--erp-danger-soft)] text-[var(--erp-danger-ink)] border border-[var(--erp-danger-border)] inline-flex items-center gap-1"
                                  >
                                    <XCircle className="w-3.5 h-3.5" /> Reject
                                  </button>
                                </>
                              ) : (
                                u && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={isEntryBusy || !onApproveAccessRequest}
                                      onClick={() => handleApproveGeneralUser(u)}
                                      className="erp-btn-primary px-3 py-1.5 text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                                    >
                                      <UserCheck className="w-3.5 h-3.5" />
                                      <span>{isEntryBusy ? "Approving..." : "Approve"}</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isEntryBusy || !onRejectAccessRequest}
                                      onClick={() => {
                                        setRejectingTeacher(null);
                                        setRejectingUser(u);
                                        setRejectReason("");
                                      }}
                                      className="erp-btn px-3 py-1.5 text-[11px] font-semibold bg-[var(--erp-danger-soft)] text-[var(--erp-danger-ink)] border border-[var(--erp-danger-border)] inline-flex items-center gap-1 disabled:opacity-50"
                                    >
                                      <XCircle className="w-3.5 h-3.5" /> Reject
                                    </button>
                                  </>
                                )
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="p-6 text-center text-xs text-erp-muted erp-subcard">
                No pending access requests or trainer applications right now.
              </div>
            )}
          </div>

          {/* Reviewed / Approved / Disabled Teachers Directory */}
          <div className="erp-card p-5 space-y-4">
            <div className="border-b border-erp-border pb-3">
              <h4 className="text-sm font-bold text-erp-ink">
                Teacher Accounts, Batch Scoping &amp; Access Controls ({reviewedTeachers.length})
              </h4>
              <p className="text-xs text-erp-muted">
                Manage batch assignments, activate or deactivate trainer access, or (Super Admin) reset role permissions.
              </p>
            </div>

            <div className="erp-table-wrap overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="erp-table-head text-[10px] uppercase tracking-wider font-bold">
                    <th className="p-3.5">Trainer</th>
                    <th className="p-3.5">Assigned Batches</th>
                    <th className="p-3.5 text-center">Approval / Status</th>
                    <th className="p-3.5 text-right">Access Controls</th>
                  </tr>
                </thead>
                <tbody>
                  {reviewedTeachers.length > 0 ? (
                    reviewedTeachers.map((t) => {
                      const tBatches = batches.filter((b) => (t.assignedBatchIds || []).includes(b.id));
                      const isBusy = busyTeacherUid === t.uid;
                      const resetChoice = resetRoleTargets[t.uid] || "CONTRIBUTOR";
                      return (
                        <tr key={t.uid} className="erp-table-row text-erp-ink">
                          <td className="p-3.5">
                            <div className="font-bold">{t.name}</div>
                            <div className="text-[11px] font-mono text-erp-muted">{t.email}</div>
                            <div className="text-[11px] text-erp-muted">
                              {t.qualification} &middot; {t.experienceYears} yr(s)
                            </div>
                            {(t.resumeUrl || t.resumeFileName || t.photoUrl) && (
                              <div className="flex flex-wrap items-center gap-2 mt-1 text-[10px] text-erp-muted">
                                {(t.resumeUrl || t.resumeFileName) && (
                                  <span className="inline-flex items-center gap-1">
                                    {t.resumeUrl ? (
                                      <a
                                        href={t.resumeUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="text-erp-primary hover:underline font-semibold inline-flex items-center gap-0.5"
                                      >
                                        <span>{t.resumeFileName || "Resume"}</span>
                                        <ExternalLink className="w-2.5 h-2.5" />
                                      </a>
                                    ) : (
                                      <span className="font-mono">{t.resumeFileName}</span>
                                    )}
                                    {canEdit && onDeleteTeacherDocument && (
                                      <button
                                        type="button"
                                        title="Move resume reference to Recycle Bin"
                                        onClick={() => {
                                          setSoftDeleteReason("");
                                          setSoftDeleteModal({
                                            title: "Move Resume Reference to Recycle Bin?",
                                            subtitle: `${t.name} · ${t.resumeFileName || "Resume"}`,
                                            detail:
                                              "Removes the resume reference from the trainer record while preserving the Storage file.",
                                            onConfirm: (reason) =>
                                              onDeleteTeacherDocument({
                                                entityType: "teacher",
                                                entityId: t.uid,
                                                entityName: t.name,
                                                documentKind: "resume",
                                                documentLabel: "Trainer Resume",
                                                fileUrl: t.resumeUrl,
                                                fileName: t.resumeFileName,
                                                reason
                                              })
                                          });
                                        }}
                                        className="p-0.5 text-erp-muted hover:text-[var(--erp-danger)] rounded"
                                      >
                                        <Trash2 className="w-3 h-3" />
                                      </button>
                                    )}
                                  </span>
                                )}
                                {t.photoUrl && canEdit && onDeleteTeacherDocument && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSoftDeleteReason("");
                                      setSoftDeleteModal({
                                        title: "Move Trainer Photo Reference to Recycle Bin?",
                                        subtitle: t.name,
                                        detail:
                                          "Clears the profile photo reference while preserving the Storage file.",
                                        onConfirm: (reason) =>
                                          onDeleteTeacherDocument({
                                            entityType: "teacher",
                                            entityId: t.uid,
                                            entityName: t.name,
                                            documentKind: "teacherPhoto",
                                            documentLabel: "Trainer Profile Photo",
                                            fileUrl: t.photoUrl,
                                            reason
                                          })
                                      });
                                    }}
                                    className="text-[10px] text-erp-muted hover:text-[var(--erp-danger)] inline-flex items-center gap-0.5 underline"
                                  >
                                    <Trash2 className="w-2.5 h-2.5" /> Photo
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="p-3.5">
                            {tBatches.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {tBatches.map((b) => (
                                  <span
                                    key={b.id}
                                    className="px-2 py-0.5 rounded text-[10px] font-semibold bg-[var(--erp-primary-soft)] text-erp-primary border border-[var(--erp-primary-soft-border)]"
                                  >
                                    {b.name}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <span className="text-erp-muted text-[11px]">No batches assigned</span>
                            )}
                          </td>
                          <td className="p-3.5 text-center space-y-1">
                            <span
                              className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${
                                t.approvalStatus === "Approved" && t.active
                                  ? "bg-[var(--erp-success-soft)] text-[var(--erp-success-ink)] border-[var(--erp-success-border)]"
                                  : t.approvalStatus === "Rejected"
                                  ? "bg-[var(--erp-danger-soft)] text-[var(--erp-danger-ink)] border-[var(--erp-danger-border)]"
                                  : "bg-[var(--erp-bg-subtle)] text-erp-muted border-erp-border"
                              }`}
                            >
                              {t.approvalStatus === "Approved"
                                ? t.active
                                  ? "Active"
                                  : "Inactive"
                                : t.approvalStatus}
                            </span>
                          </td>
                          <td className="p-3.5 text-right whitespace-nowrap">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              {t.approvalStatus === "Approved" && onAssignTeacherBatches && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => {
                                    const existing = batchAssignments.find((a) => a.teacherId === t.uid);
                                    setManagingBatchesTeacher(t);
                                    setManagedBatchIds(t.assignedBatchIds || []);
                                    setManagedSubjectRole(existing?.subjectRole || "Lead Instructor");
                                    setManagedHoursPerWeek(String(existing?.hoursPerWeek ?? 10));
                                  }}
                                  className="erp-btn-secondary px-2.5 py-1 text-[11px] font-semibold inline-flex items-center gap-1"
                                >
                                  <Link2 className="w-3 h-3" /> Batches
                                </button>
                              )}

                              {t.approvalStatus === "Approved" && onToggleTeacherActive && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={async () => {
                                    setBusyTeacherUid(t.uid);
                                    try {
                                      await onToggleTeacherActive(t, !t.active);
                                      showNotice(
                                        `${t.active ? "Deactivated" : "Activated"} trainer account for ${t.name}.`
                                      );
                                    } catch (err: any) {
                                      showError(err?.message || "Failed to update trainer status.");
                                    } finally {
                                      setBusyTeacherUid(null);
                                    }
                                  }}
                                  className={`erp-btn px-2.5 py-1 text-[11px] font-semibold inline-flex items-center gap-1 border ${
                                    t.active
                                      ? "bg-[var(--erp-danger-soft)] text-[var(--erp-danger-ink)] border-[var(--erp-danger-border)]"
                                      : "bg-[var(--erp-success-soft)] text-[var(--erp-success-ink)] border-[var(--erp-success-border)]"
                                  }`}
                                >
                                  {t.active ? (
                                    <>
                                      <UserX className="w-3 h-3" /> Deactivate
                                    </>
                                  ) : (
                                    <>
                                      <UserCheck className="w-3 h-3" /> Activate
                                    </>
                                  )}
                                </button>
                              )}

                              {currentUserRole === "SUPER_ADMIN" && onResetTeacherRole && (
                                <span className="inline-flex items-center gap-1 pl-1 border-l border-erp-border">
                                  <select
                                    value={resetChoice}
                                    onChange={(e) =>
                                      setResetRoleTargets((prev) => ({
                                        ...prev,
                                        [t.uid]: e.target.value as Exclude<UserRole, "TEACHER">
                                      }))
                                    }
                                    aria-label={`Target role for ${t.name}`}
                                    className="erp-input px-1.5 py-1 text-[10px] font-semibold"
                                  >
                                    <option value="CONTRIBUTOR">CONTRIBUTOR</option>
                                    <option value="ADMIN">ADMIN</option>
                                    <option value="READ_ONLY_MANAGEMENT">READ_ONLY_MANAGEMENT</option>
                                  </select>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={async () => {
                                      setBusyTeacherUid(t.uid);
                                      try {
                                        await onResetTeacherRole(t, resetChoice);
                                        showNotice(`Reset role for ${t.name} to ${resetChoice}.`);
                                      } catch (err: any) {
                                        showError(err?.message || "Failed to reset teacher role.");
                                      } finally {
                                        setBusyTeacherUid(null);
                                      }
                                    }}
                                    className="erp-btn-secondary px-2 py-1 text-[10px] font-semibold inline-flex items-center gap-1"
                                  >
                                    <ShieldCheck className="w-3 h-3 text-erp-primary" /> Reset Role
                                  </button>
                                </span>
                              )}

                              {canEdit && onDeleteTeacher && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => {
                                    setSoftDeleteReason("");
                                    setSoftDeleteModal({
                                      title: "Move Trainer Account to Recycle Bin?",
                                      subtitle: `${t.name} (${t.email})`,
                                      detail:
                                        "Soft-deletes this trainer profile, revokes portal access immediately, and hides linked batch assignments. Historical payroll & expense records remain preserved.",
                                      onConfirm: (reason) => onDeleteTeacher(t, reason)
                                    });
                                  }}
                                  title={`Move ${t.name} to Recycle Bin`}
                                  className="erp-btn px-2 py-1 text-erp-muted hover:text-[var(--erp-danger)] hover:bg-[var(--erp-danger-soft)] border border-erp-border inline-flex items-center"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={4} className="p-8 text-center text-erp-muted">
                        No approved or reviewed trainer records yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: EDIT PAYROLL */}
      {editingPayroll && (
        <div className="fixed inset-0 bg-[#040b14]/75 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <form onSubmit={handleSavePayrollEdit} className="erp-card w-full max-w-lg p-6 space-y-4">
            <div className="flex justify-between items-center border-b border-erp-border pb-3">
              <div>
                <h4 className="text-base font-bold text-erp-ink">
                  Edit Payroll &middot; {editingPayroll.facultyName || editingPayroll.facultyId}
                </h4>
                <p className="text-xs text-erp-muted font-mono">
                  Month: {editingPayroll.month} ({editingPayroll.salaryType})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingPayroll(null)}
                className="text-erp-muted hover:text-erp-ink text-xl font-mono"
              >
                &times;
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              {editingPayroll.salaryType === "Per Lecture" ? (
                <>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold uppercase text-erp-muted">Lectures Taken</label>
                    <input
                      type="number"
                      min={0}
                      value={editLectures}
                      onChange={(e) => setEditLectures(e.target.value)}
                      className="erp-input w-full px-3 py-2 font-mono tabular-nums"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold uppercase text-erp-muted">Rate / Lecture (INR)</label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={editRateRupees}
                      onChange={(e) => setEditRateRupees(e.target.value)}
                      className="erp-input w-full px-3 py-2 font-mono tabular-nums"
                    />
                  </div>
                </>
              ) : (
                <div className="col-span-2 space-y-1">
                  <label className="text-[10px] font-semibold uppercase text-erp-muted">Base Amount (INR)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={editBaseRupees}
                    onChange={(e) => setEditBaseRupees(e.target.value)}
                    className="erp-input w-full px-3 py-2 font-mono tabular-nums"
                  />
                </div>
              )}

              <div className="space-y-1">
                <label className="text-[10px] font-semibold uppercase text-erp-muted">Bonus (INR)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={editBonusRupees}
                  onChange={(e) => setEditBonusRupees(e.target.value)}
                  className="erp-input w-full px-3 py-2 font-mono tabular-nums"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-semibold uppercase text-erp-muted">Deductions (INR)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={editDeductionsRupees}
                  onChange={(e) => setEditDeductionsRupees(e.target.value)}
                  className="erp-input w-full px-3 py-2 font-mono tabular-nums"
                />
              </div>

              <div className="col-span-2 space-y-1">
                <label className="text-[10px] font-semibold uppercase text-erp-muted">Advance Adjusted (INR)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={editAdvanceRupees}
                  onChange={(e) => setEditAdvanceRupees(e.target.value)}
                  className="erp-input w-full px-3 py-2 font-mono tabular-nums"
                />
              </div>

              <div className="col-span-2 space-y-1">
                <label className="text-[10px] font-semibold uppercase text-erp-muted">Remarks</label>
                <input
                  type="text"
                  maxLength={500}
                  value={editRemarks}
                  onChange={(e) => setEditRemarks(e.target.value)}
                  className="erp-input w-full px-3 py-2"
                />
              </div>
            </div>

            <div className="erp-subcard p-3 flex justify-between items-center">
              <span className="text-xs font-semibold text-erp-muted">Calculated Net Payable:</span>
              <span className="text-base font-bold font-mono tabular-nums text-erp-primary">
                {formatINRFromPaise(editPreviewNetPaise)}
              </span>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingPayroll(null)}
                className="erp-btn-secondary px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingPayrollEdit}
                className="erp-btn-primary px-4 py-2 text-xs font-semibold disabled:opacity-50"
              >
                {savingPayrollEdit ? "Saving..." : "Save Payroll"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: MARK AS PAID (CREATES LINKED TRAINER SALARIES EXPENSE) */}
      {markingPaidPayroll && (
        <div className="fixed inset-0 bg-[#040b14]/75 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <form onSubmit={handleConfirmMarkPaid} className="erp-card w-full max-w-md p-6 space-y-4">
            <div className="flex justify-between items-center border-b border-erp-border pb-3">
              <div>
                <h4 className="text-base font-bold text-erp-ink">Disburse Trainer Payroll</h4>
                <p className="text-xs text-erp-muted">
                  {markingPaidPayroll.facultyName || markingPaidPayroll.facultyId} &middot;{" "}
                  {markingPaidPayroll.month}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMarkingPaidPayroll(null)}
                className="text-erp-muted hover:text-erp-ink text-xl font-mono"
              >
                &times;
              </button>
            </div>

            <div className="erp-subcard p-3.5 flex justify-between items-center">
              <span className="text-xs font-semibold text-erp-muted">Net Payout Amount:</span>
              <span className="text-lg font-extrabold font-mono tabular-nums text-[var(--erp-success-ink)]">
                {formatINRFromPaise(markingPaidPayroll.netPayable)}
              </span>
            </div>

            <div className="space-y-3 text-xs">
              <div className="space-y-1">
                <label className="text-[10px] font-semibold uppercase text-erp-muted">Payment Date *</label>
                <input
                  type="date"
                  required
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="erp-input w-full px-3 py-2"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-semibold uppercase text-erp-muted">Payment Mode *</label>
                <select
                  value={payMode}
                  onChange={(e) => setPayMode(e.target.value as any)}
                  className="erp-input w-full px-3 py-2"
                >
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="UPI">UPI</option>
                  <option value="Cash">Cash</option>
                  <option value="Card">Card</option>
                  <option value="Cheque">Cheque</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-semibold uppercase text-erp-muted">
                  Transaction Ref / UTR
                </label>
                <input
                  type="text"
                  value={payTxnRef}
                  onChange={(e) => setPayTxnRef(e.target.value)}
                  placeholder="e.g. NEFT-98234102"
                  className="erp-input w-full px-3 py-2 font-mono"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-semibold uppercase text-erp-muted">Remarks</label>
                <input
                  type="text"
                  maxLength={500}
                  value={payRemarks}
                  onChange={(e) => setPayRemarks(e.target.value)}
                  className="erp-input w-full px-3 py-2"
                />
              </div>
            </div>

            <div className="text-[11px] text-erp-muted bg-[var(--erp-primary-soft)] border border-[var(--erp-primary-soft-border)] rounded-[10px] p-2.5">
              Confirming payment automatically logs a linked Expense entry under{" "}
              <strong className="text-erp-ink">Trainer Salaries</strong>.
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setMarkingPaidPayroll(null)}
                className="erp-btn-secondary px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingMarkPaid}
                className="erp-btn-primary px-4 py-2 text-xs font-semibold disabled:opacity-50"
              >
                {savingMarkPaid ? "Processing..." : "Confirm Paid & Post Expense"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: SALARY SLIP */}
      {slipPayroll && (
        <div className="fixed inset-0 bg-[#040b14]/75 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="erp-card w-full max-w-xl p-6 space-y-5">
            {(() => {
              const fac = facultyProfiles.find((f) => f.id === slipPayroll.facultyId);
              const trainerName = fac?.name || slipPayroll.facultyName || "Trainer";
              const grossBase =
                slipPayroll.salaryType === "Per Lecture"
                  ? Math.max(0, slipPayroll.lecturesTaken) * safePaise(slipPayroll.ratePerLecture)
                  : safePaise(slipPayroll.baseAmount);
              return (
                <>
                  <div className="flex justify-between items-start border-b border-erp-border pb-4">
                    <div>
                      <div className="text-base font-bold text-erp-primary">
                        {settings?.instituteName || "BugSpotter ERP"}
                      </div>
                      <div className="text-[11px] text-erp-muted">
                        Faculty Salary Slip &middot; Period {slipPayroll.month}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSlipPayroll(null)}
                      className="text-erp-muted hover:text-erp-ink text-xl font-mono"
                    >
                      &times;
                    </button>
                  </div>

                  <div className="erp-subcard p-4 grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <span className="text-[10px] uppercase text-erp-muted block">Trainer</span>
                      <span className="font-bold text-erp-ink">{trainerName}</span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-erp-muted block">Salary Structure</span>
                      <span className="font-semibold text-erp-ink">{slipPayroll.salaryType}</span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-erp-muted block">Payment Status</span>
                      <span className="font-bold text-erp-ink">{slipPayroll.status}</span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-erp-muted block">Bank / UPI</span>
                      <span className="font-mono text-erp-ink">{fac?.bankAccountOrUpi || "On File"}</span>
                    </div>
                  </div>

                  <div className="erp-table-wrap overflow-hidden">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="erp-table-head text-[10px] uppercase font-bold">
                          <th className="p-3">Pay Component</th>
                          <th className="p-3 text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="text-erp-ink">
                        <tr className="erp-table-row">
                          <td className="p-3">
                            {slipPayroll.salaryType === "Per Lecture"
                              ? `Lectures (${slipPayroll.lecturesTaken} × ${formatINRFromPaise(
                                  slipPayroll.ratePerLecture
                                )})`
                              : `Base Pay (${slipPayroll.salaryType})`}
                          </td>
                          <td className="p-3 text-right font-mono tabular-nums">
                            {formatINRFromPaise(grossBase)}
                          </td>
                        </tr>
                        <tr className="erp-table-row">
                          <td className="p-3">Bonus / Incentives</td>
                          <td className="p-3 text-right font-mono tabular-nums text-[var(--erp-success-ink)]">
                            + {formatINRFromPaise(slipPayroll.bonus)}
                          </td>
                        </tr>
                        <tr className="erp-table-row">
                          <td className="p-3">Deductions</td>
                          <td className="p-3 text-right font-mono tabular-nums text-[var(--erp-danger-ink)]">
                            - {formatINRFromPaise(slipPayroll.deductions)}
                          </td>
                        </tr>
                        <tr className="erp-table-row">
                          <td className="p-3">Advance Adjusted</td>
                          <td className="p-3 text-right font-mono tabular-nums text-[var(--erp-danger-ink)]">
                            - {formatINRFromPaise(slipPayroll.advanceAdjusted)}
                          </td>
                        </tr>
                        <tr className="bg-[var(--erp-primary-soft)] font-bold">
                          <td className="p-3 text-erp-ink">Net Payable</td>
                          <td className="p-3 text-right font-mono tabular-nums text-sm text-erp-primary">
                            {formatINRFromPaise(slipPayroll.netPayable)}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  <div className="text-[11px] text-erp-muted flex flex-wrap justify-between gap-2">
                    <span>
                      Mode: {slipPayroll.paymentMode || "Pending"} &middot; Ref:{" "}
                      {slipPayroll.transactionRef || "—"}
                    </span>
                    {slipPayroll.linkedExpenseId && (
                      <span className="font-mono">Expense Ref: {slipPayroll.linkedExpenseId}</span>
                    )}
                  </div>

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => handleDownloadSlipHtml(slipPayroll)}
                      className="erp-btn-secondary px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" /> Download Slip
                    </button>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="erp-btn-primary px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Printer className="w-3.5 h-3.5" /> Print Slip
                    </button>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}

      {/* MODAL: PER-TRAINER SALARY HISTORY */}
      {historyFaculty && (
        <div className="fixed inset-0 bg-[#040b14]/75 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="erp-card w-full max-w-2xl p-6 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex justify-between items-center border-b border-erp-border pb-3">
              <div>
                <h4 className="text-base font-bold text-erp-ink">
                  Salary History &middot; {historyFaculty.name}
                </h4>
                <p className="text-xs text-erp-muted">
                  {historyFaculty.salaryType} &middot; {historyFaculty.specialization}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryFacultyId(null)}
                className="text-erp-muted hover:text-erp-ink text-xl font-mono"
              >
                &times;
              </button>
            </div>

            <div className="erp-table-wrap overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="erp-table-head text-[10px] uppercase font-bold">
                    <th className="p-3">Month</th>
                    <th className="p-3 text-right">Net Payable</th>
                    <th className="p-3 text-center">Status</th>
                    <th className="p-3">Payment Details</th>
                    <th className="p-3 text-right">Slip</th>
                  </tr>
                </thead>
                <tbody>
                  {historyPayrolls.length > 0 ? (
                    historyPayrolls.map((hp) => (
                      <tr key={hp.id} className="erp-table-row text-erp-ink">
                        <td className="p-3 font-mono font-bold">{hp.month}</td>
                        <td className="p-3 text-right font-mono tabular-nums font-bold">
                          {formatINRFromPaise(hp.netPayable)}
                        </td>
                        <td className="p-3 text-center">
                          <span
                            className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold border ${
                              hp.status === "Paid"
                                ? "bg-[var(--erp-success-soft)] text-[var(--erp-success-ink)] border-[var(--erp-success-border)]"
                                : "bg-[var(--erp-warning-soft)] text-[var(--erp-warning-ink)] border-[var(--erp-warning-border)]"
                            }`}
                          >
                            {hp.status}
                          </span>
                        </td>
                        <td className="p-3 text-erp-muted text-[11px] font-mono">
                          {hp.status === "Paid"
                            ? `${hp.paymentDate || ""} · ${hp.paymentMode || ""} · ${hp.transactionRef || "—"}`
                            : "Awaiting payout"}
                        </td>
                        <td className="p-3 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setHistoryFacultyId(null);
                              setSlipPayroll(hp);
                            }}
                            className="text-erp-primary hover:underline font-semibold"
                          >
                            View Slip
                          </button>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={5} className="p-6 text-center text-erp-muted">
                        No payroll history generated yet for {historyFaculty.name}.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
      {/* MODAL: APPROVE TEACHER & ASSIGN BATCHES */}
      {approvingTeacher && (
        <div className="fixed inset-0 bg-[#040b14]/75 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleConfirmApprove}
            className="erp-card w-full max-w-lg p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex justify-between items-center border-b border-erp-border pb-3">
              <div>
                <h4 className="text-base font-bold text-erp-ink">
                  Approve Trainer &amp; Assign Batches
                </h4>
                <p className="text-xs text-erp-muted">
                  {approvingTeacher.name} &middot; {approvingTeacher.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setApprovingTeacher(null)}
                className="text-erp-muted hover:text-erp-ink text-xl font-mono"
              >
                &times;
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <label className="text-[11px] font-semibold uppercase text-erp-muted block">
                Select Assigned Batches ({approveBatchIds.length} selected)
              </label>
              <div className="max-h-44 overflow-y-auto erp-subcard p-3 space-y-2">
                {batches.map((b) => {
                  const checked = approveBatchIds.includes(b.id);
                  const course = courses.find((c) => c.id === b.courseId);
                  return (
                    <label
                      key={b.id}
                      className="flex items-center justify-between gap-2 cursor-pointer p-1.5 rounded hover:bg-[var(--erp-bg-hover)]"
                    >
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setApproveBatchIds((prev) =>
                              e.target.checked
                                ? [...prev, b.id]
                                : prev.filter((id) => id !== b.id)
                            )
                          }
                          className="rounded border-erp-border accent-[var(--erp-primary)]"
                        />
                        <span className="font-semibold text-erp-ink">{b.name}</span>
                      </span>
                      <span className="text-[10px] font-mono text-erp-muted">
                        {course?.code || b.courseId} &middot; {b.timings}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="space-y-1">
                <label className="text-[10px] font-semibold uppercase text-erp-muted">
                  Subject / Role
                </label>
                <input
                  type="text"
                  value={approveSubjectRole}
                  onChange={(e) => setApproveSubjectRole(e.target.value)}
                  className="erp-input w-full px-3 py-2"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-semibold uppercase text-erp-muted">
                  Hours / Week
                </label>
                <input
                  type="number"
                  min={0}
                  max={168}
                  value={approveHoursPerWeek}
                  onChange={(e) => setApproveHoursPerWeek(e.target.value)}
                  className="erp-input w-full px-3 py-2 font-mono"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-semibold uppercase text-erp-muted">
                  Faculty Salary Model
                </label>
                <select
                  value={approveSalaryType}
                  onChange={(e) => setApproveSalaryType(e.target.value as SalaryType)}
                  className="erp-input w-full px-3 py-2"
                >
                  {SALARY_TYPES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
              {approveSalaryType === "Per Lecture" ? (
                <div className="space-y-1">
                  <label className="text-[10px] font-semibold uppercase text-erp-muted">
                    Rate / Lecture (INR)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={approveRateRupees}
                    onChange={(e) => setApproveRateRupees(e.target.value)}
                    className="erp-input w-full px-3 py-2 font-mono"
                  />
                </div>
              ) : (
                <div className="space-y-1">
                  <label className="text-[10px] font-semibold uppercase text-erp-muted">
                    Base Amount (INR)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={approveBaseRupees}
                    onChange={(e) => setApproveBaseRupees(e.target.value)}
                    className="erp-input w-full px-3 py-2 font-mono"
                  />
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setApprovingTeacher(null)}
                className="erp-btn-secondary px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingTeacherAction}
                className="erp-btn-primary px-4 py-2 text-xs font-semibold disabled:opacity-50"
              >
                {savingTeacherAction ? "Approving..." : "Approve & Activate Account"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: REJECT ACCESS REQUEST OR TRAINER APPLICATION */}
      {(rejectingTeacher || rejectingUser) && (
        <div className="fixed inset-0 bg-[#040b14]/75 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <form onSubmit={handleConfirmReject} className="erp-card w-full max-w-md p-6 space-y-4">
            <div className="flex justify-between items-center border-b border-erp-border pb-3">
              <div>
                <h4 className="text-base font-bold text-erp-ink">
                  {rejectingTeacher ? "Reject Trainer Application" : "Reject Access Request"}
                </h4>
                <p className="text-xs text-erp-muted">
                  {(rejectingTeacher || rejectingUser)?.name} &middot;{" "}
                  {(rejectingTeacher || rejectingUser)?.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setRejectingTeacher(null);
                  setRejectingUser(null);
                }}
                className="text-erp-muted hover:text-erp-ink text-xl font-mono"
              >
                &times;
              </button>
            </div>

            <div className="space-y-1.5 text-xs">
              <label className="text-[11px] font-semibold uppercase text-erp-muted block">
                Rejection Reason (visible to applicant)
              </label>
              <textarea
                rows={3}
                maxLength={500}
                required
                placeholder="Explain why the request is declined..."
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                className="erp-input w-full p-3 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setRejectingTeacher(null);
                  setRejectingUser(null);
                }}
                className="erp-btn-secondary px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingTeacherAction}
                className="px-4 py-2 text-xs font-semibold rounded-[10px] bg-[var(--erp-danger)] text-white disabled:opacity-50"
              >
                {savingTeacherAction ? "Rejecting..." : "Confirm Reject"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: MANAGE BATCH ASSIGNMENTS FOR APPROVED TEACHER */}
      {managingBatchesTeacher && (
        <div className="fixed inset-0 bg-[#040b14]/75 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleSaveManagedBatches}
            className="erp-card w-full max-w-lg p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex justify-between items-center border-b border-erp-border pb-3">
              <div>
                <h4 className="text-base font-bold text-erp-ink">
                  Manage Batches &middot; {managingBatchesTeacher.name}
                </h4>
                <p className="text-xs text-erp-muted">
                  Only checked batches will be accessible in this trainer&apos;s workspace and Firestore rules.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setManagingBatchesTeacher(null)}
                className="text-erp-muted hover:text-erp-ink text-xl font-mono"
              >
                &times;
              </button>
            </div>

            <div className="max-h-52 overflow-y-auto erp-subcard p-3 space-y-2 text-xs">
              {batches.map((b) => {
                const checked = managedBatchIds.includes(b.id);
                const course = courses.find((c) => c.id === b.courseId);
                return (
                  <label
                    key={b.id}
                    className="flex items-center justify-between gap-2 cursor-pointer p-1.5 rounded hover:bg-[var(--erp-bg-hover)]"
                  >
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setManagedBatchIds((prev) =>
                            e.target.checked
                              ? [...prev, b.id]
                              : prev.filter((id) => id !== b.id)
                          )
                        }
                        className="rounded border-erp-border accent-[var(--erp-primary)]"
                      />
                      <span className="font-semibold text-erp-ink">{b.name}</span>
                    </span>
                    <span className="text-[10px] font-mono text-erp-muted">
                      {course?.code || b.courseId} &middot; {b.timings}
                    </span>
                  </label>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="space-y-1">
                <label className="text-[10px] font-semibold uppercase text-erp-muted">
                  Default Subject Role
                </label>
                <input
                  type="text"
                  value={managedSubjectRole}
                  onChange={(e) => setManagedSubjectRole(e.target.value)}
                  className="erp-input w-full px-3 py-2"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-semibold uppercase text-erp-muted">
                  Hours / Week
                </label>
                <input
                  type="number"
                  min={0}
                  max={168}
                  value={managedHoursPerWeek}
                  onChange={(e) => setManagedHoursPerWeek(e.target.value)}
                  className="erp-input w-full px-3 py-2 font-mono"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setManagingBatchesTeacher(null)}
                className="erp-btn-secondary px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingTeacherAction}
                className="erp-btn-primary px-4 py-2 text-xs font-semibold disabled:opacity-50"
              >
                {savingTeacherAction ? "Updating..." : "Save Batch Assignments"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: SOFT DELETE FACULTY / TEACHER / DOCUMENT */}
      {softDeleteModal && (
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
                <h4 className="text-base font-bold text-erp-ink">{softDeleteModal.title}</h4>
                <p className="text-xs font-semibold text-erp-ink">{softDeleteModal.subtitle}</p>
                <p className="text-xs text-erp-muted leading-relaxed">{softDeleteModal.detail}</p>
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
                  setSoftDeleteModal(null);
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
                  if (!softDeleteModal || softDeleting) return;
                  setSoftDeleting(true);
                  try {
                    await softDeleteModal.onConfirm(softDeleteReason.trim() || undefined);
                    setSoftDeleteModal(null);
                    setSoftDeleteReason("");
                  } catch (err: any) {
                    showError(err?.message || "Failed to move item to Recycle Bin.");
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
