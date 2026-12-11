import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  Users,
  Search,
  Trash2,
  UserPlus,
  Eye,
  Check,
  Calendar,
  Coins,
  ChevronDown,
  Download,
  BarChart2,
  Pencil,
  RotateCcw,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  CheckCircle2
} from "lucide-react";
import {
  Batch,
  Course,
  ExportFilters,
  ExportScope,
  FeePayment,
  InstituteSettings,
  Student,
  StudentAttendanceSummary,
  User
} from "../types";
import {
  addPaise,
  formatINRFromPaise,
  paiseToInputRupees,
  safePaise,
  splitPaiseEqually,
  subPaise,
  toPaise
} from "../utils/money";
import { clearFormDraft, loadFormDraft, saveFormDraft } from "../utils/authSecurity";
import { canDeleteRecord, canEditRecord, isAdminOrSuperRole } from "../utils/rbac";
import {
  formatPhone,
  formatPhoneAsTyping,
  getComparablePhoneKey,
  validatePhone
} from "../utils/phone";
import {
  getStudentDisplayRegId,
  matchesStudentSearch,
  sortStudents,
  type SortDirection,
  type StudentSortField
} from "../utils/studentList";
import {
  BulkBatchAttendancePanel,
  StudentAttendanceTab,
  computeAttendanceBadge,
  computeStudentCumulativeAttendance,
  getAttendanceThresholds
} from "./StudentAttendancePanel";

interface StudentModuleProps {
  currentUser?: User | null;
  students: Student[];
  courses: Course[];
  batches: Batch[];
  payments?: FeePayment[];
  attendanceSummaries?: StudentAttendanceSummary[];
  settings?: InstituteSettings | null;
  onAddStudent: (payload: any) => void;
  onUpdateStudent: (id: string, payload: any) => Promise<void> | void;
  onDeleteStudent: (id: string, reason?: string) => Promise<void> | void;
  onBulkDeleteStudents?: (ids: string[], reason?: string) => Promise<number>;
  onDeleteDocumentRef?: (payload: {
    entityType: "student";
    entityId: string;
    entityName: string;
    documentKind: "photo" | "idProof" | "admissionForm";
    documentLabel: string;
    studentField: "documentPhotoStatus" | "documentIdProofStatus" | "documentAdmissionFormStatus";
    reason?: string;
  }) => Promise<void>;
  onSaveAttendanceSummary?: (payload: any) => Promise<void>;
  onBulkSaveAttendance?: (month: string, batchName: string, entries: any[]) => Promise<number>;
  onNotify?: (message: string) => void;
  canWrite?: boolean;
  canDelete?: boolean;
  draftUserEmail?: string | null;
  onOpenExport?: (opts: { scope?: ExportScope; filters?: ExportFilters; selectedIds?: string[] }) => void;
}

const DRAFT_KEY = "student-admission";

interface DraftInstallmentRow {
  dueDate: string;
  amount: number; // integer paise
  amountInput?: string;
}

interface DeleteWarningEntry {
  student: Student;
  regId: string;
  duePaise: number;
  linkedPaymentCount: number;
  paidInstallmentCount: number;
}

export default function StudentModule({
  currentUser,
  students,
  courses,
  batches,
  payments = [],
  attendanceSummaries = [],
  settings,
  onAddStudent,
  onUpdateStudent,
  onDeleteStudent,
  onBulkDeleteStudents,
  onDeleteDocumentRef,
  onSaveAttendanceSummary,
  onBulkSaveAttendance,
  onNotify,
  canWrite = true,
  canDelete = true,
  draftUserEmail,
  onOpenExport
}: StudentModuleProps) {
  const [activeSubTab, setActiveSubTab] = useState<"list" | "register">("list");

  const canViewAttendance =
    isAdminOrSuperRole(currentUser?.role) || currentUser?.role === "READ_ONLY_MANAGEMENT";
  const canEditAttendance = isAdminOrSuperRole(currentUser?.role);
  const attendanceThresholds = getAttendanceThresholds(settings);

  // Search, Filter, Sort & Pagination state
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCourseFilter, setSelectedCourseFilter] = useState("all");
  const [selectedBatchFilter, setSelectedBatchFilter] = useState("all");
  const [selectedStatusFilter, setSelectedStatusFilter] = useState("all");
  const [selectedMonthFilter, setSelectedMonthFilter] = useState("all");
  const [lowAttendanceOnly, setLowAttendanceOnly] = useState(false);
  const [sortField, setSortField] = useState<StudentSortField>("admissionDate");
  const [sortDirection, setSortDirection] = useState<SortDirection>("desc");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [showBulkAttendance, setShowBulkAttendance] = useState(false);
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [localToast, setLocalToast] = useState("");

  // Selected student for details popup
  const [selectedStudentForDetails, setSelectedStudentForDetails] = useState<Student | null>(null);
  const [detailsModalTab, setDetailsModalTab] = useState<"profile" | "attendance">("profile");
  const [confirmGraduateId, setConfirmGraduateId] = useState<string | null>(null);
  const [formError, setFormError] = useState("");

  // Delete confirmation modal state (used for both single & bulk delete)
  const [deleteDialogIds, setDeleteDialogIds] = useState<string[] | null>(null);
  const [deleteConfirmTyped, setDeleteConfirmTyped] = useState("");
  const [deleteReason, setDeleteReason] = useState("");
  const [acknowledgeDuesWarning, setAcknowledgeDuesWarning] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [docDeletingField, setDocDeletingField] = useState<string | null>(null);

  // Edit Student modal state
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editPhoneTouched, setEditPhoneTouched] = useState(false);
  const [editCourseId, setEditCourseId] = useState("");
  const [editBatchId, setEditBatchId] = useState("");
  const [editAddress, setEditAddress] = useState("");
  const [editGuardianName, setEditGuardianName] = useState("");
  const [editGuardianPhone, setEditGuardianPhone] = useState("");
  const [editGuardianPhoneTouched, setEditGuardianPhoneTouched] = useState(false);
  const [editStatus, setEditStatus] = useState<Student["status"]>("Active");
  const [editConfirmCourseBatchChange, setEditConfirmCourseBatchChange] = useState(false);
  const [editError, setEditError] = useState("");
  const [editSaving, setEditSaving] = useState(false);

  // New Student form states
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [phoneTouched, setPhoneTouched] = useState(false);
  const [alternateNumber, setAlternateNumber] = useState("");
  const [guardianName, setGuardianName] = useState("");
  const [guardianPhone, setGuardianPhone] = useState("");
  const [guardianPhoneTouched, setGuardianPhoneTouched] = useState(false);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [dob, setDob] = useState("");
  const [gender, setGender] = useState("Male");

  // Academic fields
  const [qualification, setQualification] = useState("");
  const [college, setCollege] = useState("");
  const [academicStatus, setAcademicStatus] = useState("Pursuing");

  // Course metadata
  const [joiningDate, setJoiningDate] = useState("2026-06-02");
  const [trainer, setTrainer] = useState("");
  const [courseId, setCourseId] = useState("");
  const [batchId, setBatchId] = useState("");
  const [discountRupees, setDiscountRupees] = useState<string>("0");
  const [discountType, setDiscountType] = useState<"Manual" | "Scholarship" | "Referral">("Manual");
  const [paymentScheme, setPaymentScheme] = useState<"One-Time" | "Installments">("Installments");
  const [installmentCount, setInstallmentCount] = useState(2);
  const [notes, setNotes] = useState("");

  // Documents Checklist States
  const [documentPhotoStatus, setDocumentPhotoStatus] = useState<"Pending" | "Uploaded">("Pending");
  const [documentIdProofStatus, setDocumentIdProofStatus] = useState<"Pending" | "Uploaded">("Pending");
  const [documentAdmissionFormStatus, setDocumentAdmissionFormStatus] = useState<"Pending" | "Uploaded">("Pending");

  // Auto generated installments state (amounts in integer paise)
  const [installments, setInstallments] = useState<DraftInstallmentRow[]>([]);

  const draftInitializedRef = useRef(false);
  const skipNextRegenRef = useRef(false);

  // Enforce read-only guard if permission changes
  useEffect(() => {
    if (!canWrite && activeSubTab === "register") {
      setActiveSubTab("list");
    }
  }, [canWrite, activeSubTab]);

  // Restore saved admission draft on sign-in/mount
  useEffect(() => {
    if (!draftUserEmail) {
      draftInitializedRef.current = true;
      return;
    }
    const saved = loadFormDraft(draftUserEmail, DRAFT_KEY);
    if (saved) {
      if (saved.name !== undefined) setName(saved.name);
      if (saved.email !== undefined) setEmail(saved.email);
      if (saved.phone !== undefined) setPhone(formatPhoneAsTyping(saved.phone));
      if (saved.alternateNumber !== undefined) setAlternateNumber(saved.alternateNumber);
      if (saved.guardianName !== undefined) setGuardianName(saved.guardianName);
      if (saved.guardianPhone !== undefined) setGuardianPhone(formatPhoneAsTyping(saved.guardianPhone));
      if (saved.address !== undefined) setAddress(saved.address);
      if (saved.city !== undefined) setCity(saved.city);
      if (saved.dob !== undefined) setDob(saved.dob);
      if (saved.gender !== undefined) setGender(saved.gender);
      if (saved.qualification !== undefined) setQualification(saved.qualification);
      if (saved.college !== undefined) setCollege(saved.college);
      if (saved.academicStatus !== undefined) setAcademicStatus(saved.academicStatus);
      if (saved.joiningDate !== undefined) setJoiningDate(saved.joiningDate);
      if (saved.trainer !== undefined) setTrainer(saved.trainer);
      if (saved.courseId !== undefined) setCourseId(saved.courseId);
      if (saved.batchId !== undefined) setBatchId(saved.batchId);
      if (saved.discountRupees !== undefined) setDiscountRupees(String(saved.discountRupees));
      if (saved.discountType !== undefined) setDiscountType(saved.discountType);
      if (saved.paymentScheme !== undefined) setPaymentScheme(saved.paymentScheme);
      if (saved.installmentCount !== undefined) setInstallmentCount(Number(saved.installmentCount));
      if (saved.notes !== undefined) setNotes(saved.notes);
      if (saved.documentPhotoStatus !== undefined) setDocumentPhotoStatus(saved.documentPhotoStatus);
      if (saved.documentIdProofStatus !== undefined) setDocumentIdProofStatus(saved.documentIdProofStatus);
      if (saved.documentAdmissionFormStatus !== undefined) {
        setDocumentAdmissionFormStatus(saved.documentAdmissionFormStatus);
      }
      if (Array.isArray(saved.installments) && saved.installments.length > 0) {
        skipNextRegenRef.current = true;
        setInstallments(saved.installments);
      }
      if (canWrite && saved.activeSubTab === "register") {
        setActiveSubTab("register");
      }
    }
    draftInitializedRef.current = true;
  }, [draftUserEmail, canWrite]);

  const buildDraftPayload = () => ({
    activeSubTab,
    name,
    email,
    phone,
    alternateNumber,
    guardianName,
    guardianPhone,
    address,
    city,
    dob,
    gender,
    qualification,
    college,
    academicStatus,
    joiningDate,
    trainer,
    courseId,
    batchId,
    discountRupees,
    discountType,
    paymentScheme,
    installmentCount,
    notes,
    documentPhotoStatus,
    documentIdProofStatus,
    documentAdmissionFormStatus,
    installments
  });

  const hasUnsavedDraftData = Boolean(
    activeSubTab === "register" &&
      (name.trim() ||
        email.trim() ||
        phone.trim() ||
        alternateNumber.trim() ||
        guardianName.trim() ||
        guardianPhone.trim() ||
        address.trim() ||
        city.trim() ||
        dob ||
        qualification.trim() ||
        college.trim() ||
        courseId ||
        notes.trim() ||
        (discountRupees && discountRupees !== "0"))
  );

  useEffect(() => {
    if (!draftInitializedRef.current || !draftUserEmail || !canWrite) return;
    if (hasUnsavedDraftData) {
      saveFormDraft(draftUserEmail, DRAFT_KEY, buildDraftPayload());
    } else if (activeSubTab !== "register") {
      clearFormDraft(draftUserEmail, DRAFT_KEY);
    }
  });

  useEffect(() => {
    const handleFlush = () => {
      if (draftUserEmail && canWrite && hasUnsavedDraftData) {
        saveFormDraft(draftUserEmail, DRAFT_KEY, buildDraftPayload());
      }
    };
    window.addEventListener("bugspotter:flush-drafts", handleFlush);
    return () => window.removeEventListener("bugspotter:flush-drafts", handleFlush);
  });

  // Auto-set trainer default when batchId changes
  useEffect(() => {
    const selectedBatch = batches.find((b) => b.id === batchId);
    if (selectedBatch) {
      setTrainer(selectedBatch.trainer);
    }
  }, [batchId, batches]);

  // Find course details to compute total fee in integer paise
  const selectedCourse = courses.find((c) => c.id === courseId);
  const baseFeePaise = selectedCourse ? safePaise(selectedCourse.totalFee) : 0;

  let parsedDiscountPaise = 0;
  try {
    parsedDiscountPaise = Math.max(0, toPaise(discountRupees || "0"));
  } catch {
    parsedDiscountPaise = 0;
  }
  const discountPaise = Math.min(baseFeePaise, parsedDiscountPaise);
  const netPayablePaise = Math.max(0, subPaise(baseFeePaise, discountPaise));

  // Regenerate installments recommendation when netPayablePaise or scheme changes
  useEffect(() => {
    if (!courseId) return;
    if (skipNextRegenRef.current) {
      skipNextRegenRef.current = false;
      return;
    }

    const now = new Date();
    const result: DraftInstallmentRow[] = [];

    if (paymentScheme === "One-Time") {
      result.push({
        dueDate: now.toISOString().split("T")[0],
        amount: netPayablePaise,
        amountInput: paiseToInputRupees(netPayablePaise)
      });
    } else {
      const splits = splitPaiseEqually(netPayablePaise, installmentCount);
      for (let i = 0; i < splits.length; i++) {
        const duedate = new Date(now);
        duedate.setMonth(now.getMonth() + i);
        result.push({
          dueDate: duedate.toISOString().split("T")[0],
          amount: splits[i],
          amountInput: paiseToInputRupees(splits[i])
        });
      }
    }
    setInstallments(result);
  }, [courseId, discountPaise, paymentScheme, installmentCount, netPayablePaise]);

  const resetFormFields = () => {
    setName("");
    setEmail("");
    setPhone("");
    setPhoneTouched(false);
    setAlternateNumber("");
    setGuardianName("");
    setGuardianPhone("");
    setGuardianPhoneTouched(false);
    setSubmitAttempted(false);
    setAddress("");
    setCity("");
    setDob("");
    setGender("Male");
    setQualification("");
    setCollege("");
    setAcademicStatus("Pursuing");
    setJoiningDate("2026-06-02");
    setTrainer("");
    setCourseId("");
    setBatchId("");
    setDiscountRupees("0");
    setDiscountType("Manual");
    setPaymentScheme("Installments");
    setInstallmentCount(2);
    setDocumentPhotoStatus("Pending");
    setDocumentIdProofStatus("Pending");
    setDocumentAdmissionFormStatus("Pending");
    setNotes("");
    setInstallments([]);
    setFormError("");
    clearFormDraft(draftUserEmail, DRAFT_KEY);
  };

  const phoneValidation = validatePhone(phone);
  const guardianPhoneValidation = guardianPhone.trim()
    ? validatePhone(guardianPhone)
    : { valid: true, digits: "", formatted: "" };
  const isAdmissionPhoneInvalid = !phoneValidation.valid || (Boolean(guardianPhone.trim()) && !guardianPhoneValidation.valid);

  // Handle addition submission
  const handleRegister = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    setSubmitAttempted(true);
    setPhoneTouched(true);
    if (guardianPhone.trim()) setGuardianPhoneTouched(true);
    setFormError("");

    if (!name.trim() || !email.trim() || !phone.trim() || !courseId || !batchId) {
      setFormError("Please complete all mandatory registration fields (Name, Email, Phone, Course, Batch).");
      return;
    }

    if (!phoneValidation.valid) {
      setFormError(phoneValidation.error || "Please enter a valid 10-digit Indian mobile number.");
      return;
    }

    if (guardianPhone.trim() && !guardianPhoneValidation.valid) {
      setFormError(`Guardian phone: ${guardianPhoneValidation.error}`);
      return;
    }

    const sanitizedInstallments = installments.map((inst) => {
      let amtPaise = safePaise(inst.amount);
      if (inst.amountInput !== undefined) {
        try {
          amtPaise = toPaise(inst.amountInput || "0");
        } catch {
          amtPaise = safePaise(inst.amount);
        }
      }
      return {
        dueDate: inst.dueDate,
        amount: amtPaise
      };
    });

    onAddStudent({
      name: name.trim(),
      email: email.trim(),
      phone: formatPhone(phone),
      alternateNumber: alternateNumber.trim() ? formatPhone(alternateNumber) : "",
      guardianName: guardianName.trim(),
      guardianPhone: guardianPhone.trim() ? formatPhone(guardianPhone) : "",
      address,
      city,
      dob,
      gender,
      qualification,
      college,
      academicStatus,
      joiningDate,
      trainer,
      courseId,
      batchId,
      paymentScheme,
      totalFee: baseFeePaise,
      discount: discountPaise,
      discountType,
      notes,
      installments: sanitizedInstallments,
      documentPhotoStatus,
      documentIdProofStatus,
      documentAdmissionFormStatus
    });

    resetFormFields();
    setActiveSubTab("list");
  };

  // Modify installment value manually (rupee input -> integer paise)
  const updateInstallmentAmount = (idx: number, rupeeInput: string) => {
    const updated = [...installments];
    let paiseVal = updated[idx].amount;
    try {
      paiseVal = rupeeInput.trim() === "" ? 0 : toPaise(rupeeInput);
    } catch {
      // keep previous valid paise while user is typing intermediate state
    }
    updated[idx] = {
      ...updated[idx],
      amountInput: rupeeInput,
      amount: paiseVal
    };
    setInstallments(updated);
  };

  const updateInstallmentDate = (idx: number, dateStr: string) => {
    const updated = [...installments];
    updated[idx] = { ...updated[idx], dueDate: dateStr };
    setInstallments(updated);
  };

  const availableAttendanceMonths = Array.from(
    new Set([
      ...attendanceSummaries.map((s) => s.month).filter(Boolean),
      new Date().toISOString().slice(0, 7)
    ])
  ).sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));

  const activeFilterCount =
    (searchTerm.trim() ? 1 : 0) +
    (selectedCourseFilter !== "all" ? 1 : 0) +
    (selectedBatchFilter !== "all" ? 1 : 0) +
    (selectedStatusFilter !== "all" ? 1 : 0) +
    (canViewAttendance && selectedMonthFilter !== "all" ? 1 : 0) +
    (canViewAttendance && lowAttendanceOnly ? 1 : 0);

  const handleResetFilters = () => {
    setSearchTerm("");
    setSelectedCourseFilter("all");
    setSelectedBatchFilter("all");
    setSelectedStatusFilter("all");
    setSelectedMonthFilter("all");
    setLowAttendanceOnly(false);
    setSortField("admissionDate");
    setSortDirection("desc");
    setCurrentPage(1);
  };

  const handleToggleSort = (field: StudentSortField) => {
    setCurrentPage(1);
    if (sortField === field) {
      setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDirection(field === "name" ? "asc" : "desc");
    }
  };

  const filteredStudents = useMemo(() => {
    return students.filter((student) => {
      const matchesSearch = matchesStudentSearch(student, searchTerm);
      const matchesCourse = selectedCourseFilter === "all" || student.courseId === selectedCourseFilter;
      const matchesBatch = selectedBatchFilter === "all" || student.batchId === selectedBatchFilter;
      const matchesStatus = selectedStatusFilter === "all" || student.status === selectedStatusFilter;

      if (!matchesSearch || !matchesCourse || !matchesBatch || !matchesStatus) {
        return false;
      }

      if (canViewAttendance && lowAttendanceOnly) {
        const att = computeStudentCumulativeAttendance(
          student.id,
          attendanceSummaries,
          selectedMonthFilter
        );
        if (att.activePercentage === null || att.activePercentage >= attendanceThresholds.amber) {
          return false;
        }
      }

      return true;
    });
  }, [
    students,
    searchTerm,
    selectedCourseFilter,
    selectedBatchFilter,
    selectedStatusFilter,
    canViewAttendance,
    lowAttendanceOnly,
    attendanceSummaries,
    selectedMonthFilter,
    attendanceThresholds.amber
  ]);

  const sortedStudents = useMemo(
    () => sortStudents(filteredStudents, sortField, sortDirection),
    [filteredStudents, sortField, sortDirection]
  );

  // Reset pagination when filters/sort/pageSize change
  useEffect(() => {
    setCurrentPage(1);
  }, [
    searchTerm,
    selectedCourseFilter,
    selectedBatchFilter,
    selectedStatusFilter,
    selectedMonthFilter,
    lowAttendanceOnly,
    pageSize
  ]);

  // Keep selectedStudentIds pruned to existing students
  useEffect(() => {
    const existingIds = new Set(students.map((s) => s.id));
    setSelectedStudentIds((prev) => prev.filter((id) => existingIds.has(id)));
  }, [students]);

  const totalPages = Math.max(1, Math.ceil(sortedStudents.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedStudents = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return sortedStudents.slice(start, start + pageSize);
  }, [sortedStudents, safePage, pageSize]);

  const notifyUser = (msg: string) => {
    if (onNotify) {
      onNotify(msg);
    } else {
      setLocalToast(msg);
      setTimeout(() => setLocalToast(""), 4500);
    }
  };

  // Selection & Bulk Delete helpers
  const showSelectionColumn = canDelete || Boolean(onOpenExport);
  const visibleSelectedCount = paginatedStudents.filter((s) =>
    selectedStudentIds.includes(s.id)
  ).length;
  const allPageSelected =
    paginatedStudents.length > 0 && visibleSelectedCount === paginatedStudents.length;
  const allFilteredSelected =
    sortedStudents.length > 0 &&
    sortedStudents.every((s) => selectedStudentIds.includes(s.id));

  const deletableSelectedStudents = useMemo(
    () =>
      students.filter((s) => {
        if (!selectedStudentIds.includes(s.id)) return false;
        return currentUser ? canDeleteRecord(currentUser, s) : canDelete;
      }),
    [students, selectedStudentIds, currentUser, canDelete]
  );

  const openDeleteDialog = (ids: string[]) => {
    setDeleteDialogIds(ids);
    setDeleteConfirmTyped("");
    setDeleteReason("");
    setAcknowledgeDuesWarning(false);
  };

  const deleteTargets = useMemo(() => {
    if (!deleteDialogIds) return [];
    const targetSet = new Set(deleteDialogIds);
    return students.filter((s) => targetSet.has(s.id));
  }, [deleteDialogIds, students]);

  const deleteWarnings = useMemo<DeleteWarningEntry[]>(() => {
    const entries: DeleteWarningEntry[] = [];
    for (const st of deleteTargets) {
      const paidInstallments = (st.installments || []).filter(
        (i) => i.status === "Paid" || i.status === "Partial" || Number(i.amountPaidSoFar || 0) > 0
      );
      const paidSum = (st.installments || [])
        .filter((i) => i.status === "Paid")
        .reduce((acc, cur) => addPaise(acc, cur.amount), 0);
      const duePaise = Math.max(0, subPaise(safePaise(st.netPayable), paidSum));
      const linkedPaymentCount = payments.filter((p) => p.studentId === st.id).length;

      if (duePaise > 0 || linkedPaymentCount > 0 || paidInstallments.length > 0) {
        entries.push({
          student: st,
          regId: getStudentDisplayRegId(st),
          duePaise,
          linkedPaymentCount,
          paidInstallmentCount: paidInstallments.length
        });
      }
    }
    return entries;
  }, [deleteTargets, payments]);

  const hasPendingDues = useMemo(
    () => deleteWarnings.some((w) => w.duePaise > 0),
    [deleteWarnings]
  );
  const isAdminOrSuper = isAdminOrSuperRole(currentUser?.role);

  const handleConfirmDeleteDialog = async () => {
    if (!deleteDialogIds || deleteTargets.length === 0 || isDeleting) return;
    if (hasPendingDues && !isAdminOrSuper) return;
    const trimmedReason = deleteReason.trim();
    if (hasPendingDues && isAdminOrSuper && !trimmedReason) return;

    setIsDeleting(true);
    try {
      const reasonArg = trimmedReason || undefined;
      if (deleteTargets.length === 1) {
        await onDeleteStudent(deleteTargets[0].id, reasonArg);
        setSelectedStudentIds((prev) => prev.filter((id) => id !== deleteTargets[0].id));
        notifyUser(
          `Moved student '${deleteTargets[0].name}' (${getStudentDisplayRegId(deleteTargets[0])}) to Recycle Bin.`
        );
      } else if (onBulkDeleteStudents) {
        const count = await onBulkDeleteStudents(
          deleteTargets.map((s) => s.id),
          reasonArg
        );
        setSelectedStudentIds([]);
        notifyUser(`Moved ${count} student record(s) to Recycle Bin.`);
      } else {
        for (const st of deleteTargets) {
          await onDeleteStudent(st.id, reasonArg);
        }
        setSelectedStudentIds([]);
        notifyUser(`Moved ${deleteTargets.length} student record(s) to Recycle Bin.`);
      }
      setDeleteDialogIds(null);
      setDeleteConfirmTyped("");
      setDeleteReason("");
      setAcknowledgeDuesWarning(false);
    } finally {
      setIsDeleting(false);
    }
  };

  // Edit Modal handlers
  const openEditStudentModal = (student: Student) => {
    setEditingStudent(student);
    setEditName(student.name || "");
    setEditEmail(student.email || "");
    setEditPhone(formatPhoneAsTyping(student.phone || ""));
    setEditPhoneTouched(false);
    setEditCourseId(student.courseId || "");
    setEditBatchId(student.batchId || "");
    setEditAddress(student.address || "");
    setEditGuardianName(student.guardianName || "");
    setEditGuardianPhone(student.guardianPhone ? formatPhoneAsTyping(student.guardianPhone) : "");
    setEditGuardianPhoneTouched(false);
    setEditStatus(student.status || "Active");
    setEditConfirmCourseBatchChange(false);
    setEditError("");
  };

  const editPhoneValidation = validatePhone(editPhone);
  const editGuardianPhoneValidation = editGuardianPhone.trim()
    ? validatePhone(editGuardianPhone)
    : { valid: true, digits: "", formatted: "" };
  const editCourseOrBatchChanged = Boolean(
    editingStudent &&
      (editCourseId !== editingStudent.courseId || editBatchId !== editingStudent.batchId)
  );

  const handleSaveEditStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStudent || editSaving) return;
    setEditPhoneTouched(true);
    if (editGuardianPhone.trim()) setEditGuardianPhoneTouched(true);
    setEditError("");

    const trimmedName = editName.trim();
    const trimmedEmail = editEmail.trim();
    if (!trimmedName || !trimmedEmail || !editPhone.trim() || !editCourseId || !editBatchId) {
      setEditError("Name, Email, Mobile Number, Course, and Batch are required.");
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setEditError("Please enter a valid email address.");
      return;
    }

    if (!editPhoneValidation.valid) {
      setEditError(editPhoneValidation.error || "Please enter a valid 10-digit Indian mobile number.");
      return;
    }

    if (editGuardianPhone.trim() && !editGuardianPhoneValidation.valid) {
      setEditError(`Guardian phone: ${editGuardianPhoneValidation.error}`);
      return;
    }

    const emailKey = trimmedEmail.toLowerCase();
    const phoneKey = getComparablePhoneKey(editPhone);
    const duplicateEmail = students.find(
      (s) => s.id !== editingStudent.id && String(s.email || "").trim().toLowerCase() === emailKey
    );
    if (duplicateEmail) {
      setEditError(
        `Another student (${duplicateEmail.name} · ${getStudentDisplayRegId(duplicateEmail)}) already uses this email.`
      );
      return;
    }

    const duplicatePhone = students.find(
      (s) => s.id !== editingStudent.id && getComparablePhoneKey(s.phone) === phoneKey && phoneKey.length === 10
    );
    if (duplicatePhone) {
      setEditError(
        `Another student (${duplicatePhone.name} · ${getStudentDisplayRegId(duplicatePhone)}) already uses this mobile number.`
      );
      return;
    }

    if (editCourseOrBatchChanged && !editConfirmCourseBatchChange) {
      setEditError("Please confirm the course/batch change checkbox below before saving.");
      return;
    }

    setEditSaving(true);
    try {
      const selectedBatch = batches.find((b) => b.id === editBatchId);
      await onUpdateStudent(editingStudent.id, {
        name: trimmedName,
        email: trimmedEmail,
        phone: formatPhone(editPhone),
        courseId: editCourseId,
        batchId: editBatchId,
        trainer: selectedBatch?.trainer || editingStudent.trainer,
        address: editAddress.trim(),
        guardianName: editGuardianName.trim(),
        guardianPhone: editGuardianPhone.trim() ? formatPhone(editGuardianPhone) : "",
        status: editStatus
      });
      notifyUser(`Updated student profile for ${trimmedName}.`);
      setEditingStudent(null);
    } catch (err: any) {
      setEditError(err?.message || "Failed to update student record.");
    } finally {
      setEditSaving(false);
    }
  };

  return (
    <div id="student-module" className="erp-card p-6 space-y-6">
      {/* Header and Toggle Sub-Tabs */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-erp-border pb-5">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-[var(--erp-primary-soft)] text-erp-primary rounded-[12px]">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-erp-ink tracking-tight">Student Admissions Registry</h2>
            <p className="text-xs text-erp-muted">Add, view installments, and filter active cohort registrations.</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canViewAttendance && activeSubTab === "list" && onBulkSaveAttendance && (
            <button
              type="button"
              onClick={() => setShowBulkAttendance((prev) => !prev)}
              className={`px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-[10px] border transition-all ${
                showBulkAttendance
                  ? "erp-sidebar-active border-transparent"
                  : "erp-btn-secondary"
              }`}
            >
              <BarChart2 className="w-3.5 h-3.5 shrink-0" />
              <span>{showBulkAttendance ? "Hide Bulk Attendance" : "Bulk Batch Attendance"}</span>
            </button>
          )}
          {onOpenExport && (
            <button
              type="button"
              onClick={() => {
                const hasFilters = Boolean(
                  searchTerm.trim() ||
                    selectedCourseFilter !== "all" ||
                    selectedBatchFilter !== "all" ||
                    selectedStatusFilter !== "all"
                );
                const scope: ExportScope =
                  selectedStudentIds.length > 0 ? "selected" : hasFilters ? "filtered" : "all";
                onOpenExport({
                  scope,
                  selectedIds: selectedStudentIds,
                  filters: {
                    courseId: selectedCourseFilter !== "all" ? selectedCourseFilter : undefined,
                    batchId: selectedBatchFilter !== "all" ? selectedBatchFilter : undefined,
                    status: selectedStatusFilter !== "all" ? selectedStatusFilter : undefined,
                    studentQuery: searchTerm.trim() || undefined
                  }
                });
              }}
              className="erp-btn-secondary px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span>Export{selectedStudentIds.length > 0 ? ` (${selectedStudentIds.length})` : ""}</span>
            </button>
          )}
          <div className="flex bg-[var(--erp-bg-subtle)] border border-erp-border p-1 rounded-[10px] shrink-0">
            <button
              onClick={() => {
                setActiveSubTab("list");
                setSelectedStudentForDetails(null);
              }}
              className={`px-3 py-1.5 text-xs font-semibold rounded-[8px] transition-all whitespace-nowrap ${
                activeSubTab === "list"
                  ? "bg-erp-card text-erp-ink shadow-xs"
                  : "text-erp-muted hover:text-erp-ink"
              }`}
            >
              All Registered Students ({students.length})
            </button>
            {canWrite && (
              <button
                onClick={() => setActiveSubTab("register")}
                className={`px-3 py-1.5 text-xs font-semibold rounded-[8px] transition-all whitespace-nowrap ${
                  activeSubTab === "register"
                    ? "bg-erp-card text-erp-ink shadow-xs"
                    : "text-erp-muted hover:text-erp-ink"
                }`}
              >
                <span className="flex items-center gap-1">
                  <UserPlus className="w-3.5 h-3.5" /> Admission Form
                </span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* RENDER VIEW: LIST REGISTERED STUDENTS */}
      {activeSubTab === "list" && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-4 lg:grid-cols-6 gap-3 erp-subcard p-4">
            <div className={`relative ${canViewAttendance ? "lg:col-span-2" : "lg:col-span-2"}`}>
              <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-erp-muted">
                <Search className="w-4 h-4" />
              </span>
              <input
                type="text"
                placeholder="Search by name, Reg ID, email, phone..."
                aria-label="Search students by name, Reg ID, email, or phone"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="erp-input w-full pl-9 pr-3 py-2 text-sm"
              />
            </div>

            <div className="relative">
              <select
                value={selectedCourseFilter}
                onChange={(e) => setSelectedCourseFilter(e.target.value)}
                className="erp-input w-full pl-3 pr-8 py-2 text-sm appearance-none"
              >
                <option value="all">🔍 Filter by Course (All)</option>
                {courses.map((course) => (
                  <option key={course.id} value={course.id}>
                    {course.code} - {course.name}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-4 h-4 absolute right-2.5 top-3 text-erp-muted pointer-events-none" />
            </div>

            <div className="relative">
              <select
                value={selectedBatchFilter}
                onChange={(e) => setSelectedBatchFilter(e.target.value)}
                className="erp-input w-full pl-3 pr-8 py-2 text-sm appearance-none"
              >
                <option value="all">👥 Filter by Batch (All)</option>
                {batches.map((batch) => (
                  <option key={batch.id} value={batch.id}>
                    {batch.name}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-4 h-4 absolute right-2.5 top-3 text-erp-muted pointer-events-none" />
            </div>

            <div className="relative">
              <select
                value={selectedStatusFilter}
                onChange={(e) => setSelectedStatusFilter(e.target.value)}
                className="erp-input w-full pl-3 pr-8 py-2 text-sm appearance-none"
              >
                <option value="all">🚦 Filter by Status (All)</option>
                <option value="Active">Active</option>
                <option value="Completed">Completed</option>
                <option value="Dropped">Dropped / Discontinued</option>
                <option value="Hold">Hold / Temporary Pause</option>
              </select>
              <ChevronDown className="w-4 h-4 absolute right-2.5 top-3 text-erp-muted pointer-events-none" />
            </div>

            {canViewAttendance && (
              <div className="flex flex-wrap items-center gap-2 lg:col-span-1">
                <select
                  aria-label="Attendance Month Filter"
                  value={selectedMonthFilter}
                  onChange={(e) => setSelectedMonthFilter(e.target.value)}
                  className="erp-input w-full px-2.5 py-2 text-xs font-mono"
                >
                  <option value="all">📅 All Months (Overall)</option>
                  {availableAttendanceMonths.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {(canViewAttendance || activeFilterCount > 0) && (
              <div className="md:col-span-4 lg:col-span-6 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-erp-border">
                <div className="flex flex-wrap items-center gap-3">
                  {canViewAttendance && (
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-erp-ink cursor-pointer">
                      <input
                        type="checkbox"
                        checked={lowAttendanceOnly}
                        onChange={(e) => setLowAttendanceOnly(e.target.checked)}
                        className="rounded border-erp-border accent-[var(--erp-danger)]"
                      />
                      <span>
                        Show Low Attendance Only (&lt; {attendanceThresholds.amber}%)
                      </span>
                    </label>
                  )}

                  {activeFilterCount > 0 && (
                    <button
                      type="button"
                      onClick={handleResetFilters}
                      className="erp-btn-secondary px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--erp-primary)]"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reset Filters</span>
                      <span
                        aria-label={`${activeFilterCount} active filters`}
                        className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[var(--erp-primary-soft)] text-erp-primary font-mono tabular-nums"
                      >
                        {activeFilterCount}
                      </span>
                    </button>
                  )}
                </div>

                {canViewAttendance && (
                  <span className="text-[11px] text-erp-muted font-mono tabular-nums">
                    Attendance Thresholds: Good &ge;{attendanceThresholds.green}% &middot; Watch{" "}
                    {attendanceThresholds.amber}&ndash;{Math.max(attendanceThresholds.amber, attendanceThresholds.green - 1)}% &middot; Low &lt;{attendanceThresholds.amber}%
                  </span>
                )}
              </div>
            )}
          </div>

          {canViewAttendance && showBulkAttendance && onBulkSaveAttendance && (
            <BulkBatchAttendancePanel
              students={students}
              batches={batches}
              courses={courses}
              summaries={attendanceSummaries}
              settings={settings}
              canEdit={canEditAttendance}
              initialBatchId={selectedBatchFilter}
              onBulkSave={onBulkSaveAttendance}
              onClose={() => setShowBulkAttendance(false)}
            />
          )}

          {/* Bulk action & multi-page selection bar */}
          {(selectedStudentIds.length > 0 || (allPageSelected && sortedStudents.length > paginatedStudents.length)) && (
            <div className="erp-subcard px-4 py-3 flex flex-wrap items-center justify-between gap-3 border-[var(--erp-primary-soft-border)] bg-[var(--erp-primary-soft)]/50">
              <div className="flex flex-wrap items-center gap-2 text-xs text-erp-ink">
                <span className="font-bold font-mono tabular-nums">
                  {selectedStudentIds.length} selected
                </span>
                {allPageSelected && !allFilteredSelected && sortedStudents.length > paginatedStudents.length && (
                  <>
                    <span className="text-erp-muted">&middot;</span>
                    <button
                      type="button"
                      onClick={() => setSelectedStudentIds(sortedStudents.map((s) => s.id))}
                      className="font-semibold text-erp-primary hover:underline cursor-pointer"
                    >
                      Select all {sortedStudents.length} matching records
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedStudentIds([])}
                  className="text-erp-muted hover:text-erp-ink underline ml-1"
                >
                  Clear selection
                </button>
              </div>

              {canDelete && deletableSelectedStudents.length > 0 && (
                <button
                  type="button"
                  onClick={() => openDeleteDialog(deletableSelectedStudents.map((s) => s.id))}
                  className="px-3.5 py-1.5 rounded-[10px] bg-[var(--erp-danger)] text-white hover:opacity-90 text-xs font-semibold inline-flex items-center gap-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--erp-danger)] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>
                    {allFilteredSelected
                      ? "Delete All"
                      : `Delete Selected (${deletableSelectedStudents.length})`}
                  </span>
                </button>
              )}
            </div>
          )}

          <div className="erp-table-wrap overflow-x-auto">
            <table className="w-full text-left text-sm border-collapse">
              <thead>
                <tr className="erp-table-head font-semibold text-xs uppercase tracking-wider">
                  {showSelectionColumn && (
                    <th className="p-3.5 w-10">
                      <input
                        type="checkbox"
                        aria-label="Select all students on this page"
                        checked={allPageSelected}
                        onChange={(e) => {
                          const pageIds = paginatedStudents.map((s) => s.id);
                          if (e.target.checked) {
                            setSelectedStudentIds((prev) =>
                              Array.from(new Set([...prev, ...pageIds]))
                            );
                          } else {
                            const pageIdSet = new Set(pageIds);
                            setSelectedStudentIds((prev) => prev.filter((id) => !pageIdSet.has(id)));
                          }
                        }}
                        className="rounded border-erp-border accent-[var(--erp-primary)]"
                      />
                    </th>
                  )}
                  <th className="p-3.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span>Student</span>
                      <button
                        type="button"
                        onClick={() => handleToggleSort("regId")}
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--erp-primary)] ${
                          sortField === "regId"
                            ? "bg-[var(--erp-primary-soft)] text-erp-primary"
                            : "text-erp-muted hover:text-erp-ink"
                        }`}
                        title="Sort by Registration ID"
                      >
                        <span>Reg ID</span>
                        {sortField === "regId" ? (
                          sortDirection === "asc" ? (
                            <ArrowUp className="w-3 h-3" />
                          ) : (
                            <ArrowDown className="w-3 h-3" />
                          )
                        ) : (
                          <ArrowUpDown className="w-3 h-3 opacity-60" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleSort("name")}
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--erp-primary)] ${
                          sortField === "name"
                            ? "bg-[var(--erp-primary-soft)] text-erp-primary"
                            : "text-erp-muted hover:text-erp-ink"
                        }`}
                        title="Sort by Student Name"
                      >
                        <span>Name</span>
                        {sortField === "name" ? (
                          sortDirection === "asc" ? (
                            <ArrowUp className="w-3 h-3" />
                          ) : (
                            <ArrowDown className="w-3 h-3" />
                          )
                        ) : (
                          <ArrowUpDown className="w-3 h-3 opacity-60" />
                        )}
                      </button>
                    </div>
                  </th>
                  <th className="p-3.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span>Course Cohort</span>
                      <button
                        type="button"
                        onClick={() => handleToggleSort("admissionDate")}
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--erp-primary)] ${
                          sortField === "admissionDate"
                            ? "bg-[var(--erp-primary-soft)] text-erp-primary"
                            : "text-erp-muted hover:text-erp-ink"
                        }`}
                        title="Sort by Admission Date"
                      >
                        <span>Admission Date</span>
                        {sortField === "admissionDate" ? (
                          sortDirection === "asc" ? (
                            <ArrowUp className="w-3 h-3" />
                          ) : (
                            <ArrowDown className="w-3 h-3" />
                          )
                        ) : (
                          <ArrowUpDown className="w-3 h-3 opacity-60" />
                        )}
                      </button>
                    </div>
                  </th>
                  <th className="p-3.5">Fee Clearance</th>
                  {canViewAttendance && (
                    <th className="p-3.5 text-center">
                      Attendance % {selectedMonthFilter !== "all" ? `(${selectedMonthFilter})` : ""}
                    </th>
                  )}
                  <th className="p-3.5 text-center">Status</th>
                  <th className="p-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedStudents.length > 0 ? (
                  paginatedStudents.map((student) => {
                    const course = courses.find((c) => c.id === student.courseId);
                    const batch = batches.find((b) => b.id === student.batchId);

                    const paidSumPaise =
                      student.installments
                        ?.filter((i) => i.status === "Paid")
                        ?.reduce((acc, current) => addPaise(acc, current.amount), 0) || 0;

                    const dueSumPaise = Math.max(0, subPaise(safePaise(student.netPayable), paidSumPaise));
                    const overdueAmountPaise =
                      student.installments
                        ?.filter((i) => i.status === "Overdue")
                        ?.reduce((acc, current) => addPaise(acc, current.amount), 0) || 0;

                    const canEditRow = currentUser ? canEditRecord(currentUser, student) : canWrite;
                    const canDeleteRow = currentUser ? canDeleteRecord(currentUser, student) : canDelete;

                    const studentAttendance = canViewAttendance
                      ? computeStudentCumulativeAttendance(student.id, attendanceSummaries, selectedMonthFilter)
                      : null;
                    const attendanceBadge = canViewAttendance
                      ? computeAttendanceBadge(studentAttendance?.activePercentage ?? null, settings)
                      : null;

                    return (
                      <tr key={student.id} className="erp-table-row">
                        {showSelectionColumn && (
                          <td className="p-3.5 align-top">
                            <input
                              type="checkbox"
                              aria-label={`Select ${student.name}`}
                              checked={selectedStudentIds.includes(student.id)}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedStudentIds((prev) =>
                                    prev.includes(student.id) ? prev : [...prev, student.id]
                                  );
                                } else {
                                  setSelectedStudentIds((prev) => prev.filter((id) => id !== student.id));
                                }
                              }}
                              className="rounded border-erp-border accent-[var(--erp-primary)]"
                            />
                          </td>
                        )}
                        <td className="p-3.5">
                          <div>
                            <div className="font-semibold text-erp-ink">{student.name}</div>
                            <div className="flex flex-wrap items-center gap-1.5 my-1">
                              <span
                                className="bg-[var(--erp-bg-subtle)] text-erp-ink font-mono text-[10px] font-bold px-1.5 py-0.5 rounded border border-erp-border"
                                title="Auto Assigned ID"
                              >
                                {getStudentDisplayRegId(student)}
                              </span>
                              <span className="text-erp-muted text-xs">{student.email}</span>
                            </div>
                            <div className="text-erp-muted text-xs font-mono tabular-nums">{student.phone}</div>
                          </div>
                        </td>
                        <td className="p-3.5">
                          <div className="text-erp-ink font-medium text-xs">{course ? course.name : "N/A"}</div>
                          <div className="text-erp-primary text-xs font-semibold mt-0.5">
                            {batch ? batch.name : "N/A"}
                          </div>
                          <div className="text-erp-muted text-[10px] font-mono">Date: {student.registrationDate}</div>
                        </td>
                        <td className="p-3.5">
                          <div className="flex items-center gap-1.5 tabular-nums">
                            <span className="text-erp-ink font-bold font-mono text-xs">
                              {formatINRFromPaise(paidSumPaise)}
                            </span>
                            <span className="text-erp-muted text-xs font-mono">
                              / {formatINRFromPaise(student.netPayable)}
                            </span>
                          </div>
                          {dueSumPaise > 0 ? (
                            <div className="flex items-center gap-1.5 mt-1 tabular-nums">
                              <span className="text-erp-muted text-[11px] font-mono">
                                Due: {formatINRFromPaise(dueSumPaise)}
                              </span>
                              {overdueAmountPaise > 0 && (
                                <span className="text-[var(--erp-danger-ink)] bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] px-1.5 py-0.5 rounded text-[10px] font-semibold">
                                  {formatINRFromPaise(overdueAmountPaise)} Overdue
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-[var(--erp-success-ink)] text-[10px] bg-[var(--erp-success-soft)] border border-[var(--erp-success-border)] px-1.5 py-0.5 rounded font-semibold inline-block mt-1">
                              Paid • Clear
                            </span>
                          )}
                        </td>
                        {canViewAttendance && attendanceBadge && (
                          <td className="p-3.5 text-center whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                setDetailsModalTab("attendance");
                                setSelectedStudentForDetails(student);
                              }}
                              title="Open Attendance Summary"
                              className={`inline-block px-2.5 py-1 rounded-md text-[11px] font-bold border font-mono tabular-nums transition-opacity hover:opacity-85 ${attendanceBadge.badgeClass}`}
                            >
                              {studentAttendance?.activePercentage !== null &&
                              studentAttendance?.activePercentage !== undefined
                                ? `${studentAttendance.activePercentage.toFixed(1)}% · ${attendanceBadge.label}`
                                : "No Data"}
                            </button>
                          </td>
                        )}
                        <td className="p-3.5 text-center">
                          <span
                            className={`inline-block px-2.5 py-1 rounded-md text-[11px] font-semibold uppercase tracking-wide border ${
                              student.status === "Active"
                                ? "bg-[var(--erp-success-soft)] text-[var(--erp-success-ink)] border-[var(--erp-success-border)]"
                                : student.status === "Completed"
                                ? "bg-[var(--erp-primary-soft)] text-erp-primary border-[var(--erp-primary-soft-border)]"
                                : student.status === "Dropped" || student.status === "DropOut"
                                ? "bg-[var(--erp-danger-soft)] text-[var(--erp-danger-ink)] border-[var(--erp-danger-border)]"
                                : "bg-[var(--erp-warning-soft)] text-[var(--erp-warning-ink)] border-[var(--erp-warning-border)]"
                            }`}
                          >
                            {student.status || "Active"}
                          </span>
                        </td>
                        <td className="p-3.5 text-right space-x-1 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setDetailsModalTab("profile");
                              setSelectedStudentForDetails(student);
                            }}
                            className="erp-btn px-2 py-1 text-erp-muted hover:text-erp-primary hover:bg-[var(--erp-bg-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--erp-primary)] inline-flex items-center gap-1 text-xs font-medium"
                            title="View Profile & Dues Schedule"
                          >
                            <Eye className="w-4 h-4" /> Dues
                          </button>

                          {canViewAttendance && (
                            <button
                              type="button"
                              onClick={() => {
                                setDetailsModalTab("attendance");
                                setSelectedStudentForDetails(student);
                              }}
                              className="erp-btn px-2 py-1 text-erp-muted hover:text-erp-primary hover:bg-[var(--erp-bg-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--erp-primary)] inline-flex items-center gap-1 text-xs font-medium"
                              title="View Monthly Attendance Summary"
                            >
                              <BarChart2 className="w-3.5 h-3.5" /> Attendance
                            </button>
                          )}

                          {canEditRow && (
                            <button
                              type="button"
                              onClick={() => openEditStudentModal(student)}
                              className="erp-btn px-2 py-1 text-erp-muted hover:text-erp-primary hover:bg-[var(--erp-bg-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--erp-primary)] inline-flex items-center gap-1 text-xs font-medium"
                              aria-label={`Edit ${student.name}`}
                              title="Edit Student Profile"
                            >
                              <Pencil className="w-3.5 h-3.5" /> Edit
                            </button>
                          )}

                          {canWrite && !canEditRow && (
                            <span className="text-[10px] text-erp-muted px-1.5 py-0.5 rounded border border-erp-border bg-[var(--erp-bg-subtle)]">
                              Own edits only
                            </span>
                          )}

                          {canEditRow && student.status === "Active" && (
                            confirmGraduateId === student.id ? (
                              <span className="inline-flex items-center gap-1 text-[10px] bg-[var(--erp-success-soft)] border border-[var(--erp-success-border)] px-2 py-0.5 rounded-md">
                                <button
                                  type="button"
                                  onClick={() => {
                                    onUpdateStudent(student.id, { status: "Completed" });
                                    setConfirmGraduateId(null);
                                  }}
                                  className="text-[var(--erp-success-ink)] font-bold underline"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmGraduateId(null)}
                                  className="text-erp-muted underline"
                                >
                                  No
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmGraduateId(student.id)}
                                className="erp-btn px-2 py-1 text-erp-muted hover:text-[var(--erp-success-ink)] hover:bg-[var(--erp-success-soft)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--erp-success)] inline-flex items-center gap-1 text-xs font-medium"
                                title="Mark course complete"
                              >
                                <Check className="w-4 h-4" /> Graduate
                              </button>
                            )
                          )}

                          {canDeleteRow && (
                            <button
                              type="button"
                              onClick={() => openDeleteDialog([student.id])}
                              aria-label="Delete Student"
                              title="Delete Student"
                              className="erp-btn px-2 py-1 text-erp-muted hover:text-[var(--erp-danger-ink)] hover:bg-[var(--erp-danger-soft)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--erp-danger)] focus-visible:text-[var(--erp-danger-ink)] focus-visible:bg-[var(--erp-danger-soft)] inline-flex items-center gap-1 text-xs font-medium"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Delete</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td
                      colSpan={(showSelectionColumn ? 6 : 5) + (canViewAttendance ? 1 : 0)}
                      className="text-center p-12 text-erp-muted"
                    >
                      No student records found matching active query filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination footer */}
          {sortedStudents.length > 0 && (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-1 text-xs text-erp-muted">
              <div className="flex items-center gap-3">
                <span className="font-mono tabular-nums">
                  Showing {(safePage - 1) * pageSize + 1}&ndash;
                  {Math.min(safePage * pageSize, sortedStudents.length)} of {sortedStudents.length}
                </span>
                <label className="inline-flex items-center gap-1.5">
                  <span>Per page:</span>
                  <select
                    aria-label="Rows per page"
                    value={pageSize}
                    onChange={(e) => setPageSize(Number(e.target.value))}
                    className="erp-input px-2 py-1 text-xs font-mono"
                  >
                    <option value={10}>10</option>
                    <option value={25}>25</option>
                    <option value={50}>50</option>
                  </select>
                </label>
              </div>

              {totalPages > 1 && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className="erp-btn-secondary px-2.5 py-1 text-xs font-semibold disabled:opacity-40 inline-flex items-center gap-1"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" /> Prev
                  </button>
                  <span className="px-2 font-mono tabular-nums text-erp-ink font-semibold">
                    Page {safePage} of {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    className="erp-btn-secondary px-2.5 py-1 text-xs font-semibold disabled:opacity-40 inline-flex items-center gap-1"
                  >
                    Next <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* RENDER VIEW: ADMISSION FORM */}
      {activeSubTab === "register" && canWrite && (
        <form onSubmit={handleRegister} className="space-y-6">
          <div className="bg-[var(--erp-primary-soft)] p-4 rounded-[12px] border border-[var(--erp-primary-soft-border)] text-erp-ink text-xs flex gap-2.5">
            <Coins className="w-4 h-4 text-erp-primary shrink-0 mt-0.5" />
            <div>
              <span className="font-bold">Counselor Admission Desk:</span> Provide student details and select a course pathway. Unsaved form entries are automatically preserved as a draft.
            </div>
          </div>

          {formError && (
            <div className="bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] text-[var(--erp-danger-ink)] px-4 py-2.5 rounded-[10px] text-xs font-semibold">
              {formError}
            </div>
          )}

          {/* Section 1: Personal Details */}
          <div className="space-y-4 erp-subcard p-5">
            <h3 className="text-sm font-bold text-erp-primary uppercase tracking-wider border-b border-erp-border pb-2">
              Personal Information
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-erp-muted uppercase tracking-wider">
                  Student ID (Auto-Generated)
                </label>
                <input
                  type="text"
                  disabled
                  value="BS-2026-XXXX (Assigned on save)"
                  className="erp-input w-full px-3 py-2 text-sm opacity-70 cursor-not-allowed font-mono font-semibold"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-erp-muted uppercase tracking-wider">Full Name *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Abhishek Sharma"
                  className="erp-input w-full px-3 py-2 text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-erp-muted uppercase tracking-wider">Email Address *</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="e.g. candidate@domain.com"
                  className="erp-input w-full px-3 py-2 text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-erp-muted uppercase tracking-wider">Mobile Number *</label>
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => {
                    setPhone(formatPhoneAsTyping(e.target.value));
                    setPhoneTouched(true);
                  }}
                  onBlur={() => setPhoneTouched(true)}
                  placeholder="e.g. +91 99002 21100"
                  aria-invalid={(phoneTouched || submitAttempted) && !phoneValidation.valid}
                  className={`erp-input w-full px-3 py-2 text-sm font-mono tabular-nums ${
                    (phoneTouched || submitAttempted) && !phoneValidation.valid
                      ? "border-[var(--erp-danger)] focus:border-[var(--erp-danger)]"
                      : ""
                  }`}
                />
                {(phoneTouched || submitAttempted) && !phoneValidation.valid && (
                  <p className="text-[11px] text-[var(--erp-danger-ink)] font-medium">
                    {phoneValidation.error}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-erp-muted uppercase tracking-wider">Alternate Number</label>
                <input
                  type="tel"
                  value={alternateNumber}
                  onChange={(e) => setAlternateNumber(formatPhoneAsTyping(e.target.value))}
                  placeholder="e.g. +91 91100 22009"
                  className="erp-input w-full px-3 py-2 text-sm font-mono tabular-nums"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-erp-muted uppercase tracking-wider">Guardian Name</label>
                <input
                  type="text"
                  value={guardianName}
                  onChange={(e) => setGuardianName(e.target.value)}
                  placeholder="e.g. Rajesh Sharma"
                  className="erp-input w-full px-3 py-2 text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-erp-muted uppercase tracking-wider">Guardian Phone</label>
                <input
                  type="tel"
                  value={guardianPhone}
                  onChange={(e) => {
                    setGuardianPhone(formatPhoneAsTyping(e.target.value));
                    setGuardianPhoneTouched(true);
                  }}
                  onBlur={() => setGuardianPhoneTouched(true)}
                  placeholder="e.g. +91 98220 11223"
                  aria-invalid={
                    (guardianPhoneTouched || submitAttempted) &&
                    Boolean(guardianPhone.trim()) &&
                    !guardianPhoneValidation.valid
                  }
                  className={`erp-input w-full px-3 py-2 text-sm font-mono tabular-nums ${
                    (guardianPhoneTouched || submitAttempted) &&
                    Boolean(guardianPhone.trim()) &&
                    !guardianPhoneValidation.valid
                      ? "border-[var(--erp-danger)] focus:border-[var(--erp-danger)]"
                      : ""
                  }`}
                />
                {(guardianPhoneTouched || submitAttempted) &&
                  Boolean(guardianPhone.trim()) &&
                  !guardianPhoneValidation.valid && (
                    <p className="text-[11px] text-[var(--erp-danger-ink)] font-medium">
                      {guardianPhoneValidation.error}
                    </p>
                  )}
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-erp-muted uppercase tracking-wider">Date of Birth</label>
                <input
                  type="date"
                  value={dob}
                  onChange={(e) => setDob(e.target.value)}
                  className="erp-input w-full px-3 py-2 text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-erp-muted uppercase tracking-wider">Gender</label>
                <select
                  value={gender}
                  onChange={(e) => setGender(e.target.value)}
                  className="erp-input w-full px-3 py-2 text-sm"
                >
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                  <option value="Other">Other</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-erp-muted uppercase tracking-wider">City</label>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="e.g. Pune"
                  className="erp-input w-full px-3 py-2 text-sm"
                />
              </div>

              <div className="space-y-1.5 md:col-span-2">
                <label className="text-xs font-semibold text-erp-muted uppercase tracking-wider">Address</label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="e.g. Lane No. 3, DP Road"
                  className="erp-input w-full px-3 py-2 text-sm"
                />
              </div>
            </div>
          </div>

          {/* Section 2: Academic Details */}
          <div className="space-y-4 erp-subcard p-5">
            <h3 className="text-sm font-bold text-erp-primary uppercase tracking-wider border-b border-erp-border pb-2">
              Academic Profile
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-erp-muted uppercase tracking-wider">
                  Highest Qualification
                </label>
                <input
                  type="text"
                  value={qualification}
                  onChange={(e) => setQualification(e.target.value)}
                  placeholder="e.g. B.E. Computer Science"
                  className="erp-input w-full px-3 py-2 text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-erp-muted uppercase tracking-wider">
                  College / Institution
                </label>
                <input
                  type="text"
                  value={college}
                  onChange={(e) => setCollege(e.target.value)}
                  placeholder="e.g. Pune Institute of Computer Technology"
                  className="erp-input w-full px-3 py-2 text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-erp-muted uppercase tracking-wider">
                  Current Academic Status
                </label>
                <select
                  value={academicStatus}
                  onChange={(e) => setAcademicStatus(e.target.value)}
                  className="erp-input w-full px-3 py-2 text-sm"
                >
                  <option value="Pursuing">Pursuing / Final Year State</option>
                  <option value="Completed">Graduated / Alum</option>
                  <option value="Postgraduate">Postgraduate Degree</option>
                  <option value="Working Professional">Working Professional</option>
                </select>
              </div>
            </div>
          </div>

          {/* Section 3: Course & Batch Details */}
          <div className="space-y-4 erp-subcard p-5">
            <h3 className="text-sm font-bold text-erp-primary uppercase tracking-wider border-b border-erp-border pb-2">
              Course Pathway &amp; Financials
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-erp-muted uppercase tracking-wider">
                  Course curriculum enrolled *
                </label>
                <select
                  required
                  value={courseId}
                  onChange={(e) => setCourseId(e.target.value)}
                  className="erp-input w-full px-3 py-2 text-sm"
                >
                  <option value="">-- Choose Course Pathway --</option>
                  {courses
                    .filter((c) => c.active)
                    .map((course) => (
                      <option key={course.id} value={course.id}>
                        {course.name} (Base Fee: {formatINRFromPaise(course.totalFee)})
                      </option>
                    ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-erp-muted uppercase tracking-wider">Assign Batch *</label>
                <select
                  required
                  value={batchId}
                  onChange={(e) => setBatchId(e.target.value)}
                  className="erp-input w-full px-3 py-2 text-sm"
                >
                  <option value="">-- Choose Available Cohort --</option>
                  {batches
                    .filter((b) => b.courseId === courseId)
                    .map((batch) => (
                      <option key={batch.id} value={batch.id}>
                        {batch.name} (Trainer: {batch.trainer} • Seats: {batch.filledSeats}/{batch.maxSeats})
                      </option>
                    ))}
                </select>
                {courseId && batches.filter((b) => b.courseId === courseId).length === 0 && (
                  <p className="text-[11px] text-[var(--erp-warning-ink)] mt-1 font-medium">
                    ⚠️ No active cohorts configured for selected course pathway. Create a batch first.
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-erp-muted uppercase tracking-wider">Assigned Trainer</label>
                <input
                  type="text"
                  value={trainer}
                  onChange={(e) => setTrainer(e.target.value)}
                  placeholder="e.g. Nisha Patel"
                  className="erp-input w-full px-3 py-2 text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-erp-muted uppercase tracking-wider">Joining Date</label>
                <input
                  type="date"
                  value={joiningDate}
                  onChange={(e) => setJoiningDate(e.target.value)}
                  className="erp-input w-full px-3 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 md:col-span-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-erp-muted uppercase tracking-wider">
                    Counselor Approved Discount (INR)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    max={paiseToInputRupees(baseFeePaise)}
                    value={discountRupees}
                    onChange={(e) => setDiscountRupees(e.target.value)}
                    placeholder="0"
                    className="erp-input w-full px-3 py-2 text-sm font-mono tabular-nums"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-erp-muted uppercase tracking-wider">
                    Discount Classification Type
                  </label>
                  <select
                    value={discountType}
                    onChange={(e) => setDiscountType(e.target.value as any)}
                    className="erp-input w-full px-3 py-2 text-sm"
                  >
                    <option value="Manual">Manual Waive-off</option>
                    <option value="Scholarship">Scholarship / Merit Scheme</option>
                    <option value="Referral">Referral Program</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-erp-muted uppercase tracking-wider">
                  Payment Scheme Plan
                </label>
                <div className="flex flex-wrap gap-4 pt-2">
                  <label className="flex items-center gap-2 text-sm text-erp-ink cursor-pointer">
                    <input
                      type="radio"
                      name="paymentscheme"
                      checked={paymentScheme === "One-Time"}
                      onChange={() => setPaymentScheme("One-Time")}
                      className="accent-[var(--erp-primary)]"
                    />
                    <span>One-Time Fee clearance</span>
                  </label>
                  <label className="flex items-center gap-2 text-sm text-erp-ink cursor-pointer">
                    <input
                      type="radio"
                      name="paymentscheme"
                      checked={paymentScheme === "Installments"}
                      onChange={() => setPaymentScheme("Installments")}
                      className="accent-[var(--erp-primary)]"
                    />
                    <span>Monthly Installments Plan</span>
                  </label>
                </div>
              </div>

              {paymentScheme === "Installments" && (
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-erp-muted uppercase tracking-wider">
                    Installments Splits Track
                  </label>
                  <select
                    value={installmentCount}
                    onChange={(e) => setInstallmentCount(Number(e.target.value))}
                    className="erp-input w-full px-3 py-2 text-sm cursor-pointer"
                  >
                    <option value={2}>2 Installments splits</option>
                    <option value={3}>3 Installments splits</option>
                    <option value={4}>4 Installments splits</option>
                  </select>
                </div>
              )}
            </div>
          </div>

          {/* Section 4: Document Verification Checklist */}
          <div className="space-y-4 erp-subcard p-5">
            <h3 className="text-sm font-bold text-erp-primary uppercase tracking-wider border-b border-erp-border pb-2">
              Mandatory Admission Documents
            </h3>
            <p className="text-xs text-erp-muted">
              Verify and stage mandatory student document submissions during enrollment:
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-1.5 bg-erp-card p-3.5 rounded-[12px] border border-erp-border">
                <label className="text-xs font-semibold text-erp-muted uppercase tracking-wider block">
                  Passport Size Photo
                </label>
                <div className="flex gap-3 pt-1">
                  <label className="flex items-center gap-1.5 text-xs text-erp-ink cursor-pointer">
                    <input
                      type="radio"
                      name="photo_status"
                      checked={documentPhotoStatus === "Uploaded"}
                      onChange={() => setDocumentPhotoStatus("Uploaded")}
                      className="accent-[var(--erp-primary)]"
                    />
                    <span className="text-[var(--erp-success-ink)] font-semibold bg-[var(--erp-success-soft)] px-1.5 py-0.5 rounded">
                      ✓ Uploaded
                    </span>
                  </label>
                  <label className="flex items-center gap-1.5 text-xs text-erp-ink cursor-pointer">
                    <input
                      type="radio"
                      name="photo_status"
                      checked={documentPhotoStatus === "Pending"}
                      onChange={() => setDocumentPhotoStatus("Pending")}
                      className="accent-[var(--erp-primary)]"
                    />
                    <span className="text-erp-muted">Pending</span>
                  </label>
                </div>
              </div>

              <div className="space-y-1.5 bg-erp-card p-3.5 rounded-[12px] border border-erp-border">
                <label className="text-xs font-semibold text-erp-muted uppercase tracking-wider block">
                  National ID Proof (Adhaar/PAN)
                </label>
                <div className="flex gap-3 pt-1">
                  <label className="flex items-center gap-1.5 text-xs text-erp-ink cursor-pointer">
                    <input
                      type="radio"
                      name="idproof_status"
                      checked={documentIdProofStatus === "Uploaded"}
                      onChange={() => setDocumentIdProofStatus("Uploaded")}
                      className="accent-[var(--erp-primary)]"
                    />
                    <span className="text-[var(--erp-success-ink)] font-semibold bg-[var(--erp-success-soft)] px-1.5 py-0.5 rounded">
                      ✓ Uploaded
                    </span>
                  </label>
                  <label className="flex items-center gap-1.5 text-xs text-erp-ink cursor-pointer">
                    <input
                      type="radio"
                      name="idproof_status"
                      checked={documentIdProofStatus === "Pending"}
                      onChange={() => setDocumentIdProofStatus("Pending")}
                      className="accent-[var(--erp-primary)]"
                    />
                    <span className="text-erp-muted">Pending</span>
                  </label>
                </div>
              </div>

              <div className="space-y-1.5 bg-erp-card p-3.5 rounded-[12px] border border-erp-border">
                <label className="text-xs font-semibold text-erp-muted uppercase tracking-wider block">
                  Signed Admission Intake Form
                </label>
                <div className="flex gap-3 pt-1">
                  <label className="flex items-center gap-1.5 text-xs text-erp-ink cursor-pointer">
                    <input
                      type="radio"
                      name="form_status"
                      checked={documentAdmissionFormStatus === "Uploaded"}
                      onChange={() => setDocumentAdmissionFormStatus("Uploaded")}
                      className="accent-[var(--erp-primary)]"
                    />
                    <span className="text-[var(--erp-success-ink)] font-semibold bg-[var(--erp-success-soft)] px-1.5 py-0.5 rounded">
                      ✓ Uploaded
                    </span>
                  </label>
                  <label className="flex items-center gap-1.5 text-xs text-erp-ink cursor-pointer">
                    <input
                      type="radio"
                      name="form_status"
                      checked={documentAdmissionFormStatus === "Pending"}
                      onChange={() => setDocumentAdmissionFormStatus("Pending")}
                      className="accent-[var(--erp-primary)]"
                    />
                    <span className="text-erp-muted">Pending</span>
                  </label>
                </div>
              </div>
            </div>
          </div>

          {/* Dynamic calculated cost breakdown info card (exact integer paise) */}
          {courseId && (
            <div className="erp-subcard p-5 space-y-3">
              <div className="flex justify-between items-center text-sm">
                <span className="text-erp-muted font-medium">Standard Pathway Tuition Fee:</span>
                <span className="text-erp-ink font-mono tabular-nums font-bold">
                  {formatINRFromPaise(baseFeePaise)}
                </span>
              </div>
              <div className="flex justify-between items-center text-sm text-[var(--erp-danger-ink)] font-medium">
                <span>Applied Counselor Discount Allowance:</span>
                <span className="font-mono tabular-nums">- {formatINRFromPaise(discountPaise)}</span>
              </div>
              <div className="border-t border-erp-border pt-2.5 flex justify-between items-center text-base font-bold text-erp-ink">
                <span>Total Net Tuition Payable (Net):</span>
                <span className="text-[var(--erp-success-ink)] font-mono tabular-nums">
                  {formatINRFromPaise(netPayablePaise)}
                </span>
              </div>

              <div className="bg-erp-card p-4 rounded-[12px] border border-erp-border mt-3 space-y-3">
                <h4 className="text-xs uppercase font-bold text-erp-muted tracking-wider flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-erp-primary" /> Installment Scheduling Review
                </h4>
                <div className="text-[11px] text-erp-muted">
                  Review generated instalment amounts below. You can tune milestone target dates or fine-grain split levels manually.
                </div>

                <div className="space-y-2">
                  {installments.map((inst, idx) => (
                    <div
                      key={idx}
                      className="flex flex-col sm:flex-row gap-3 pt-2 border-t border-erp-border first:border-0 first:pt-0"
                    >
                      <div className="flex items-center gap-2 sm:w-1/4">
                        <span className="text-erp-ink text-xs font-semibold">Tranche #{idx + 1}</span>
                      </div>
                      <div className="flex-1 flex gap-2">
                        <div className="w-1/2">
                          <label className="text-[9px] text-erp-muted uppercase font-semibold">Target Due Date</label>
                          <input
                            type="date"
                            value={inst.dueDate}
                            onChange={(e) => updateInstallmentDate(idx, e.target.value)}
                            className="erp-input w-full px-2.5 py-1.5 text-xs"
                          />
                        </div>
                        <div className="w-1/2">
                          <label className="text-[9px] text-erp-muted uppercase font-semibold">Tranche Amount (₹)</label>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={inst.amountInput ?? paiseToInputRupees(inst.amount)}
                            onChange={(e) => updateInstallmentAmount(idx, e.target.value)}
                            className="erp-input w-full px-2.5 py-1.5 text-xs font-mono tabular-nums"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Admission notes */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-erp-muted uppercase tracking-wider">
              Admission counseling remarks &amp; special terms
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Record counseling notes here..."
              className="erp-input w-full p-3 text-sm h-20"
            />
          </div>

          <div className="flex gap-2 justify-end">
            <button
              type="button"
              onClick={() => {
                resetFormFields();
                setActiveSubTab("list");
              }}
              className="erp-btn-secondary px-4 py-2 text-sm font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={(phoneTouched || submitAttempted) && isAdmissionPhoneInvalid}
              className="erp-btn-primary px-5 py-2 text-sm font-semibold whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              Confirm Enrollment &amp; Generate Schedule
            </button>
          </div>
        </form>
      )}

      {/* MODAL: SINGLE STUDENT DETAILS & PAYMENT SCHEDULES / ATTENDANCE */}
      {selectedStudentForDetails && (
        <div className="fixed inset-0 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="erp-card w-full max-w-3xl max-h-[90vh] overflow-y-auto">
            <div className="p-5 border-b border-erp-border flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-[var(--erp-bg-subtle)] rounded-t-[16px]">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-[10px] bg-[var(--erp-primary-soft)] text-erp-primary">
                  <Coins className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-erp-ink text-lg">{selectedStudentForDetails.name}</h3>
                  <p className="text-xs text-erp-muted">
                    {detailsModalTab === "attendance"
                      ? "Monthly Attendance Summary & Trend Analytics"
                      : "Student Profile & Fee Payment Schedules"}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 self-end sm:self-center">
                {canViewAttendance && (
                  <div className="flex bg-erp-card border border-erp-border p-1 rounded-[10px]">
                    <button
                      type="button"
                      onClick={() => setDetailsModalTab("profile")}
                      className={`px-3 py-1 text-xs font-semibold rounded-[8px] transition-all whitespace-nowrap ${
                        detailsModalTab === "profile"
                          ? "erp-sidebar-active"
                          : "text-erp-muted hover:text-erp-ink"
                      }`}
                    >
                      Profile &amp; Dues
                    </button>
                    <button
                      type="button"
                      onClick={() => setDetailsModalTab("attendance")}
                      className={`px-3 py-1 text-xs font-semibold rounded-[8px] transition-all whitespace-nowrap ${
                        detailsModalTab === "attendance"
                          ? "erp-sidebar-active"
                          : "text-erp-muted hover:text-erp-ink"
                      }`}
                    >
                      Attendance
                    </button>
                  </div>
                )}
                <button
                  onClick={() => setSelectedStudentForDetails(null)}
                  className="text-erp-muted hover:text-erp-ink text-xl font-mono p-1 rounded-[8px] hover:bg-[var(--erp-bg-hover)]"
                >
                  &times;
                </button>
              </div>
            </div>

            <div className="p-6 space-y-6">
              {canViewAttendance && detailsModalTab === "attendance" ? (
                <StudentAttendanceTab
                  student={selectedStudentForDetails}
                  courses={courses}
                  batches={batches}
                  summaries={attendanceSummaries}
                  settings={settings}
                  canEdit={canEditAttendance}
                  onSaveMonthlySummary={async (payload) => {
                    if (onSaveAttendanceSummary) {
                      await onSaveAttendanceSummary(payload);
                    }
                  }}
                />
              ) : (
              <>
              <div className="space-y-4">
                <div className="erp-subcard p-4 space-y-3">
                  <h4 className="text-[11px] font-bold text-erp-primary uppercase tracking-widest border-b border-erp-border pb-1.5">
                    Personal Identity &amp; Contact
                  </h4>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                    <div>
                      <span className="text-erp-muted block text-[10px] uppercase font-semibold">Student ID</span>
                      <span className="text-erp-ink font-mono font-bold">
                        {selectedStudentForDetails.studentIdAuto ||
                          `BS-2026-${String(selectedStudentForDetails.id).slice(-4).toUpperCase()}`}
                      </span>
                    </div>
                    <div>
                      <span className="text-erp-muted block text-[10px] uppercase font-semibold">Full Name</span>
                      <span className="text-erp-ink font-semibold">{selectedStudentForDetails.name}</span>
                    </div>
                    <div>
                      <span className="text-erp-muted block text-[10px] uppercase font-semibold">Primary Mobile</span>
                      <span className="text-erp-ink font-medium font-mono">{selectedStudentForDetails.phone}</span>
                    </div>
                    <div>
                      <span className="text-erp-muted block text-[10px] uppercase font-semibold">Alternate Mobile</span>
                      <span className="text-erp-ink font-mono">
                        {selectedStudentForDetails.alternateNumber || "None Provided"}
                      </span>
                    </div>
                    <div>
                      <span className="text-erp-muted block text-[10px] uppercase font-semibold">Email Address</span>
                      <span className="text-erp-ink break-all">{selectedStudentForDetails.email}</span>
                    </div>
                    <div>
                      <span className="text-erp-muted block text-[10px] uppercase font-semibold">Date of Birth</span>
                      <span className="text-erp-ink">{selectedStudentForDetails.dob || "Not specified"}</span>
                    </div>
                    <div>
                      <span className="text-erp-muted block text-[10px] uppercase font-semibold">Gender</span>
                      <span className="text-erp-ink">{selectedStudentForDetails.gender || "Male"}</span>
                    </div>
                    <div>
                      <span className="text-erp-muted block text-[10px] uppercase font-semibold">City Location</span>
                      <span className="text-erp-ink">{selectedStudentForDetails.city || "Pune Office"}</span>
                    </div>
                    <div>
                      <span className="text-erp-muted block text-[10px] uppercase font-semibold">Guardian Name</span>
                      <span className="text-erp-ink">{selectedStudentForDetails.guardianName || "Not provided"}</span>
                    </div>
                    <div>
                      <span className="text-erp-muted block text-[10px] uppercase font-semibold">Guardian Phone</span>
                      <span className="text-erp-ink font-mono">
                        {selectedStudentForDetails.guardianPhone || "Not provided"}
                      </span>
                    </div>
                    <div className="sm:col-span-3">
                      <span className="text-erp-muted block text-[10px] uppercase font-semibold">
                        Permanent Address
                      </span>
                      <span className="text-erp-ink block mt-0.5">
                        {selectedStudentForDetails.address || "No custom address registered"}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="erp-subcard p-4 space-y-3">
                  <h4 className="text-[11px] font-bold text-erp-primary uppercase tracking-widest border-b border-erp-border pb-1.5">
                    Academic Profiling
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div>
                      <span className="text-erp-muted block text-[10px] uppercase font-semibold">
                        Highest Qualification
                      </span>
                      <span className="text-erp-ink font-semibold">
                        {selectedStudentForDetails.qualification || "B.E. Computer Science"}
                      </span>
                    </div>
                    <div>
                      <span className="text-erp-muted block text-[10px] uppercase font-semibold">
                        College / Institution
                      </span>
                      <span className="text-erp-ink font-semibold">
                        {selectedStudentForDetails.college || "Pune Engineering College"}
                      </span>
                    </div>
                    <div>
                      <span className="text-erp-muted block text-[10px] uppercase font-semibold">
                        Current Academic Status
                      </span>
                      <span className="text-erp-ink font-medium">
                        {selectedStudentForDetails.academicStatus || "Graduate"}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="erp-subcard p-4 space-y-3">
                  <h4 className="text-[11px] font-bold text-erp-primary uppercase tracking-widest border-b border-erp-border pb-1.5">
                    Course Pathway &amp; Assigned Cohort
                  </h4>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div>
                      <span className="text-erp-muted block text-[10px] uppercase font-semibold">Course Enrolled</span>
                      <span className="text-erp-ink font-semibold">
                        {courses.find((c) => c.id === selectedStudentForDetails.courseId)?.name || "Pathway absent"}
                      </span>
                    </div>
                    <div>
                      <span className="text-erp-muted block text-[10px] uppercase font-semibold">Batch Assigned</span>
                      <span className="text-erp-ink font-semibold">
                        {batches.find((b) => b.id === selectedStudentForDetails.batchId)?.name || "Cohort absent"}
                      </span>
                    </div>
                    <div>
                      <span className="text-erp-muted block text-[10px] uppercase font-semibold">Active Trainer</span>
                      <span className="text-erp-ink font-semibold">
                        {selectedStudentForDetails.trainer ||
                          batches.find((b) => b.id === selectedStudentForDetails.batchId)?.trainer ||
                          "Senior Faculty Staff"}
                      </span>
                    </div>
                    <div>
                      <span className="text-erp-muted block text-[10px] uppercase font-semibold">Joining Date</span>
                      <span className="text-erp-primary font-semibold">
                        {selectedStudentForDetails.joiningDate || selectedStudentForDetails.registrationDate}
                      </span>
                    </div>
                    <div>
                      <span className="text-erp-muted block text-[10px] uppercase font-semibold">Payment Scheme</span>
                      <span className="text-erp-ink font-medium">{selectedStudentForDetails.paymentScheme}</span>
                    </div>
                    <div>
                      <span className="text-erp-muted block text-[10px] uppercase font-semibold">Course Net Price</span>
                      <span className="text-[var(--erp-success-ink)] font-bold font-mono tabular-nums">
                        {formatINRFromPaise(selectedStudentForDetails.netPayable)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Counselor Status & Document Submission Controls */}
                <div className="border-t border-b border-dashed border-erp-border py-4 my-2 space-y-3">
                  <h4 className="text-xs uppercase font-bold text-erp-primary tracking-wider flex items-center gap-1.5">
                    🎛️ Counselor Operations Desk
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                    <div className="erp-subcard p-3.5 space-y-1.5">
                      <span className="text-erp-muted font-bold uppercase text-[9px] block">Set Enrollment Status</span>
                      <select
                        disabled={!canWrite}
                        value={selectedStudentForDetails.status || "Active"}
                        onChange={(e) => {
                          if (!canWrite) return;
                          const newStatus = e.target.value as "Active" | "Completed" | "Dropped" | "Hold";
                          onUpdateStudent(selectedStudentForDetails.id, { status: newStatus });
                          setSelectedStudentForDetails({ ...selectedStudentForDetails, status: newStatus });
                        }}
                        className="erp-input w-full p-2 text-xs font-semibold disabled:opacity-60"
                      >
                        <option value="Active">🟢 Active Enrolled</option>
                        <option value="Completed">🎓 Completed / Alum</option>
                        <option value="Hold">🟡 Hold / Temporary Pause</option>
                        <option value="Dropped">🔴 Dropped / Discontinued</option>
                      </select>
                    </div>

                    <div className="erp-subcard p-3.5 space-y-2">
                      <span className="text-erp-muted font-bold uppercase text-[9px] block">
                        Verified Documents Received
                      </span>
                      <div className="flex flex-col gap-1.5">
                        <div className="flex justify-between items-center bg-erp-card px-2.5 py-1.5 rounded-[8px] border border-erp-border text-[11px]">
                          <span className="font-medium text-erp-ink">Photo Checklist:</span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={!canWrite}
                              onClick={() => {
                                if (!canWrite) return;
                                const currentVal = selectedStudentForDetails.documentPhotoStatus || "Pending";
                                const newVal = currentVal === "Uploaded" ? "Pending" : "Uploaded";
                                onUpdateStudent(selectedStudentForDetails.id, { documentPhotoStatus: newVal });
                                setSelectedStudentForDetails({
                                  ...selectedStudentForDetails,
                                  documentPhotoStatus: newVal
                                });
                              }}
                              className={`px-2.5 py-0.5 rounded text-[10px] font-bold transition-all disabled:opacity-60 ${
                                selectedStudentForDetails.documentPhotoStatus === "Uploaded"
                                  ? "bg-[var(--erp-success-soft)] text-[var(--erp-success-ink)]"
                                  : "bg-[var(--erp-warning-soft)] text-[var(--erp-warning-ink)]"
                              }`}
                            >
                              {selectedStudentForDetails.documentPhotoStatus === "Uploaded"
                                ? "✓ Submitted"
                                : "⏳ Pending"}
                            </button>
                            {selectedStudentForDetails.documentPhotoStatus === "Uploaded" &&
                              onDeleteDocumentRef &&
                              (currentUser ? canDeleteRecord(currentUser, selectedStudentForDetails) : canDelete) && (
                                <button
                                  type="button"
                                  disabled={docDeletingField === "documentPhotoStatus"}
                                  title="Move photo document reference to Recycle Bin"
                                  onClick={async () => {
                                    setDocDeletingField("documentPhotoStatus");
                                    try {
                                      await onDeleteDocumentRef({
                                        entityType: "student",
                                        entityId: selectedStudentForDetails.id,
                                        entityName: selectedStudentForDetails.name,
                                        documentKind: "photo",
                                        documentLabel: "Student Photo",
                                        studentField: "documentPhotoStatus"
                                      });
                                      setSelectedStudentForDetails({
                                        ...selectedStudentForDetails,
                                        documentPhotoStatus: "Pending"
                                      });
                                    } finally {
                                      setDocDeletingField(null);
                                    }
                                  }}
                                  className="p-1 text-erp-muted hover:text-[var(--erp-danger)] hover:bg-[var(--erp-danger-soft)] rounded transition-colors disabled:opacity-50"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                          </div>
                        </div>

                        <div className="flex justify-between items-center bg-erp-card px-2.5 py-1.5 rounded-[8px] border border-erp-border text-[11px]">
                          <span className="font-medium text-erp-ink">National ID Proof:</span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={!canWrite}
                              onClick={() => {
                                if (!canWrite) return;
                                const currentVal = selectedStudentForDetails.documentIdProofStatus || "Pending";
                                const newVal = currentVal === "Uploaded" ? "Pending" : "Uploaded";
                                onUpdateStudent(selectedStudentForDetails.id, { documentIdProofStatus: newVal });
                                setSelectedStudentForDetails({
                                  ...selectedStudentForDetails,
                                  documentIdProofStatus: newVal
                                });
                              }}
                              className={`px-2.5 py-0.5 rounded text-[10px] font-bold transition-all disabled:opacity-60 ${
                                selectedStudentForDetails.documentIdProofStatus === "Uploaded"
                                  ? "bg-[var(--erp-success-soft)] text-[var(--erp-success-ink)]"
                                  : "bg-[var(--erp-warning-soft)] text-[var(--erp-warning-ink)]"
                              }`}
                            >
                              {selectedStudentForDetails.documentIdProofStatus === "Uploaded"
                                ? "✓ Submitted"
                                : "⏳ Pending"}
                            </button>
                            {selectedStudentForDetails.documentIdProofStatus === "Uploaded" &&
                              onDeleteDocumentRef &&
                              (currentUser ? canDeleteRecord(currentUser, selectedStudentForDetails) : canDelete) && (
                                <button
                                  type="button"
                                  disabled={docDeletingField === "documentIdProofStatus"}
                                  title="Move ID proof document reference to Recycle Bin"
                                  onClick={async () => {
                                    setDocDeletingField("documentIdProofStatus");
                                    try {
                                      await onDeleteDocumentRef({
                                        entityType: "student",
                                        entityId: selectedStudentForDetails.id,
                                        entityName: selectedStudentForDetails.name,
                                        documentKind: "idProof",
                                        documentLabel: "National ID Proof",
                                        studentField: "documentIdProofStatus"
                                      });
                                      setSelectedStudentForDetails({
                                        ...selectedStudentForDetails,
                                        documentIdProofStatus: "Pending"
                                      });
                                    } finally {
                                      setDocDeletingField(null);
                                    }
                                  }}
                                  className="p-1 text-erp-muted hover:text-[var(--erp-danger)] hover:bg-[var(--erp-danger-soft)] rounded transition-colors disabled:opacity-50"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                          </div>
                        </div>

                        <div className="flex justify-between items-center bg-erp-card px-2.5 py-1.5 rounded-[8px] border border-erp-border text-[11px]">
                          <span className="font-medium text-erp-ink">Intake Signed Form:</span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={!canWrite}
                              onClick={() => {
                                if (!canWrite) return;
                                const currentVal = selectedStudentForDetails.documentAdmissionFormStatus || "Pending";
                                const newVal = currentVal === "Uploaded" ? "Pending" : "Uploaded";
                                onUpdateStudent(selectedStudentForDetails.id, { documentAdmissionFormStatus: newVal });
                                setSelectedStudentForDetails({
                                  ...selectedStudentForDetails,
                                  documentAdmissionFormStatus: newVal
                                });
                              }}
                              className={`px-2.5 py-0.5 rounded text-[10px] font-bold transition-all disabled:opacity-60 ${
                                selectedStudentForDetails.documentAdmissionFormStatus === "Uploaded"
                                  ? "bg-[var(--erp-success-soft)] text-[var(--erp-success-ink)]"
                                  : "bg-[var(--erp-warning-soft)] text-[var(--erp-warning-ink)]"
                              }`}
                            >
                              {selectedStudentForDetails.documentAdmissionFormStatus === "Uploaded"
                                ? "✓ Submitted"
                                : "⏳ Pending"}
                            </button>
                            {selectedStudentForDetails.documentAdmissionFormStatus === "Uploaded" &&
                              onDeleteDocumentRef &&
                              (currentUser ? canDeleteRecord(currentUser, selectedStudentForDetails) : canDelete) && (
                                <button
                                  type="button"
                                  disabled={docDeletingField === "documentAdmissionFormStatus"}
                                  title="Move admission form document reference to Recycle Bin"
                                  onClick={async () => {
                                    setDocDeletingField("documentAdmissionFormStatus");
                                    try {
                                      await onDeleteDocumentRef({
                                        entityType: "student",
                                        entityId: selectedStudentForDetails.id,
                                        entityName: selectedStudentForDetails.name,
                                        documentKind: "admissionForm",
                                        documentLabel: "Intake Signed Form",
                                        studentField: "documentAdmissionFormStatus"
                                      });
                                      setSelectedStudentForDetails({
                                        ...selectedStudentForDetails,
                                        documentAdmissionFormStatus: "Pending"
                                      });
                                    } finally {
                                      setDocDeletingField(null);
                                    }
                                  }}
                                  className="p-1 text-erp-muted hover:text-[var(--erp-danger)] hover:bg-[var(--erp-danger-soft)] rounded transition-colors disabled:opacity-50"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Installment schedule progress */}
              <div className="space-y-3">
                <h4 className="text-xs uppercase font-bold text-erp-muted tracking-wider flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-[var(--erp-success)]" /> Payments Milestone Logs
                </h4>

                <div className="space-y-3">
                  {selectedStudentForDetails.installments && selectedStudentForDetails.installments.length > 0 ? (
                    selectedStudentForDetails.installments.map((inst, idx) => (
                      <div
                        key={inst.id || idx}
                        className="erp-subcard p-3.5 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-erp-ink">Tranche #{idx + 1}</span>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                inst.status === "Paid"
                                  ? "bg-[var(--erp-success-soft)] text-[var(--erp-success-ink)]"
                                  : inst.status === "Overdue"
                                  ? "bg-[var(--erp-danger-soft)] text-[var(--erp-danger-ink)]"
                                  : "bg-[var(--erp-warning-soft)] text-[var(--erp-warning-ink)]"
                              }`}
                            >
                              {inst.status}
                            </span>
                          </div>
                          <div className="text-erp-muted text-xs font-semibold mt-1 font-mono">
                            Due Date: {inst.dueDate}
                          </div>
                        </div>

                        <div className="text-right flex flex-col items-end">
                          <span className="text-erp-ink font-bold font-mono tabular-nums text-sm">
                            {formatINRFromPaise(inst.amount)}
                          </span>
                          {inst.status === "Paid" ? (
                            <div className="text-[10px] text-erp-muted text-right">
                              <div>Paid on: {inst.paidDate}</div>
                              <div>Method: {inst.paymentMethod}</div>
                              <div className="text-erp-primary font-semibold">Rcpt: {inst.receiptNumber}</div>
                            </div>
                          ) : (
                            <div className="text-[10px] text-[var(--erp-danger-ink)] select-none">
                              Waiting complete clearance
                            </div>
                          )}
                        </div>
                      </div>
                    ))
                  ) : (
                    <p className="text-xs text-erp-muted text-center py-6">
                      No scheduled installment plans found on file.
                    </p>
                  )}
                </div>
              </div>

              {selectedStudentForDetails.notes && (
                <div className="bg-[var(--erp-warning-soft)] p-3.5 rounded-[12px] border border-[var(--erp-warning-border)] text-[11px] text-[var(--erp-warning-ink)]">
                  <span className="font-semibold block">Counselor remarks:</span>
                  {selectedStudentForDetails.notes}
                </div>
              )}
              </>
              )}
            </div>

            <div className="p-4 border-t border-erp-border text-right bg-[var(--erp-bg-subtle)] rounded-b-[16px]">
              <button
                type="button"
                onClick={() => setSelectedStudentForDetails(null)}
                className="erp-btn-secondary px-4 py-2 text-xs font-semibold"
              >
                Close Schedule Viewer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: EDIT STUDENT PROFILE */}
      {editingStudent && (
        <div
          className="fixed inset-0 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4 z-50"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-student-modal-title"
        >
          <div className="erp-card w-full max-w-2xl max-h-[92vh] overflow-y-auto">
            <div className="p-5 border-b border-erp-border flex justify-between items-center bg-[var(--erp-bg-subtle)] rounded-t-[16px]">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-[10px] bg-[var(--erp-primary-soft)] text-erp-primary">
                  <Pencil className="w-4 h-4" />
                </div>
                <div>
                  <h3 id="edit-student-modal-title" className="font-bold text-erp-ink text-base">
                    Edit Student Profile
                  </h3>
                  <p className="text-xs text-erp-muted">
                    Update profile details cleanly without altering payment or installment history.
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close edit student modal"
                onClick={() => setEditingStudent(null)}
                className="text-erp-muted hover:text-erp-ink text-xl font-mono p-1 rounded-[8px] hover:bg-[var(--erp-bg-hover)]"
              >
                &times;
              </button>
            </div>

            <form onSubmit={handleSaveEditStudent} className="p-6 space-y-5">
              {editError && (
                <div className="bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] text-[var(--erp-danger-ink)] px-3.5 py-2.5 rounded-[10px] text-xs font-semibold">
                  {editError}
                </div>
              )}

              {/* Read-only identity metadata */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 erp-subcard p-3.5">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-erp-muted uppercase tracking-wider block">
                    Registration ID (Read-Only)
                  </label>
                  <input
                    type="text"
                    readOnly
                    disabled
                    value={getStudentDisplayRegId(editingStudent)}
                    className="erp-input w-full px-3 py-1.5 text-xs font-mono font-bold opacity-75 cursor-not-allowed"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-erp-muted uppercase tracking-wider block">
                    Admission Date (Read-Only)
                  </label>
                  <input
                    type="text"
                    readOnly
                    disabled
                    value={editingStudent.registrationDate || "N/A"}
                    className="erp-input w-full px-3 py-1.5 text-xs font-mono opacity-75 cursor-not-allowed"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-erp-muted uppercase tracking-wider">
                    Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="erp-input w-full px-3 py-2 text-sm"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-erp-muted uppercase tracking-wider">
                    Email Address *
                  </label>
                  <input
                    type="email"
                    required
                    value={editEmail}
                    onChange={(e) => setEditEmail(e.target.value)}
                    className="erp-input w-full px-3 py-2 text-sm"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-erp-muted uppercase tracking-wider">
                    Mobile Number *
                  </label>
                  <input
                    type="tel"
                    required
                    value={editPhone}
                    onChange={(e) => {
                      setEditPhone(formatPhoneAsTyping(e.target.value));
                      setEditPhoneTouched(true);
                    }}
                    onBlur={() => setEditPhoneTouched(true)}
                    aria-invalid={editPhoneTouched && !editPhoneValidation.valid}
                    className={`erp-input w-full px-3 py-2 text-sm font-mono tabular-nums ${
                      editPhoneTouched && !editPhoneValidation.valid
                        ? "border-[var(--erp-danger)] focus:border-[var(--erp-danger)]"
                        : ""
                    }`}
                  />
                  {editPhoneTouched && !editPhoneValidation.valid && (
                    <p className="text-[11px] text-[var(--erp-danger-ink)] font-medium">
                      {editPhoneValidation.error}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-erp-muted uppercase tracking-wider">
                    Enrollment Status *
                  </label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as Student["status"])}
                    className="erp-input w-full px-3 py-2 text-sm"
                  >
                    <option value="Active">Active</option>
                    <option value="Completed">Completed</option>
                    <option value="Hold">Hold</option>
                    <option value="Dropped">Dropped</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-erp-muted uppercase tracking-wider">
                    Course *
                  </label>
                  <select
                    required
                    value={editCourseId}
                    onChange={(e) => {
                      const nextCourse = e.target.value;
                      setEditCourseId(nextCourse);
                      const matchingBatches = batches.filter((b) => b.courseId === nextCourse);
                      if (!matchingBatches.some((b) => b.id === editBatchId)) {
                        setEditBatchId(matchingBatches[0]?.id || "");
                      }
                      setEditConfirmCourseBatchChange(false);
                    }}
                    className="erp-input w-full px-3 py-2 text-sm"
                  >
                    {courses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-erp-muted uppercase tracking-wider">
                    Batch *
                  </label>
                  <select
                    required
                    value={editBatchId}
                    onChange={(e) => {
                      setEditBatchId(e.target.value);
                      setEditConfirmCourseBatchChange(false);
                    }}
                    className="erp-input w-full px-3 py-2 text-sm"
                  >
                    <option value="">-- Select Batch --</option>
                    {batches
                      .filter((b) => b.courseId === editCourseId)
                      .map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name} ({b.filledSeats}/{b.maxSeats})
                        </option>
                      ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-erp-muted uppercase tracking-wider">
                    Guardian Name
                  </label>
                  <input
                    type="text"
                    value={editGuardianName}
                    onChange={(e) => setEditGuardianName(e.target.value)}
                    placeholder="Optional"
                    className="erp-input w-full px-3 py-2 text-sm"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-erp-muted uppercase tracking-wider">
                    Guardian Phone
                  </label>
                  <input
                    type="tel"
                    value={editGuardianPhone}
                    onChange={(e) => {
                      setEditGuardianPhone(formatPhoneAsTyping(e.target.value));
                      setEditGuardianPhoneTouched(true);
                    }}
                    onBlur={() => setEditGuardianPhoneTouched(true)}
                    placeholder="Optional (+91 XXXXX XXXXX)"
                    className={`erp-input w-full px-3 py-2 text-sm font-mono tabular-nums ${
                      editGuardianPhoneTouched &&
                      Boolean(editGuardianPhone.trim()) &&
                      !editGuardianPhoneValidation.valid
                        ? "border-[var(--erp-danger)] focus:border-[var(--erp-danger)]"
                        : ""
                    }`}
                  />
                  {editGuardianPhoneTouched &&
                    Boolean(editGuardianPhone.trim()) &&
                    !editGuardianPhoneValidation.valid && (
                      <p className="text-[11px] text-[var(--erp-danger-ink)] font-medium">
                        {editGuardianPhoneValidation.error}
                      </p>
                    )}
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <label className="text-xs font-semibold text-erp-muted uppercase tracking-wider">
                    Address
                  </label>
                  <input
                    type="text"
                    value={editAddress}
                    onChange={(e) => setEditAddress(e.target.value)}
                    placeholder="Residential address"
                    className="erp-input w-full px-3 py-2 text-sm"
                  />
                </div>
              </div>

              {editCourseOrBatchChanged && (
                <div className="bg-[var(--erp-warning-soft)] border border-[var(--erp-warning-border)] text-[var(--erp-warning-ink)] p-3.5 rounded-[12px] text-xs space-y-2">
                  <div className="font-bold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>Course or Batch Change Confirmation</span>
                  </div>
                  <p className="leading-relaxed">
                    Existing fee receipts, net payable amount, and installment history will remain intact and will NOT
                    be modified or deleted.
                  </p>
                  <label className="flex items-center gap-2 font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editConfirmCourseBatchChange}
                      onChange={(e) => setEditConfirmCourseBatchChange(e.target.checked)}
                      className="rounded border-erp-border accent-[var(--erp-primary)]"
                    />
                    <span>Confirm course/batch change (preserve payment &amp; installment history)</span>
                  </label>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-erp-border">
                <button
                  type="button"
                  onClick={() => setEditingStudent(null)}
                  className="erp-btn-secondary px-4 py-2 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    editSaving ||
                    !editPhoneValidation.valid ||
                    (Boolean(editGuardianPhone.trim()) && !editGuardianPhoneValidation.valid) ||
                    (editCourseOrBatchChanged && !editConfirmCourseBatchChange)
                  }
                  className="erp-btn-primary px-5 py-2 text-xs font-semibold disabled:opacity-50"
                >
                  {editSaving ? "Saving..." : "Save Student Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: SINGLE / BULK SOFT DELETE CONFIRMATION WITH DUES & REASON CHECK */}
      {deleteDialogIds && deleteTargets.length > 0 && (
        <div
          className="fixed inset-0 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4 z-50"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-students-modal-title"
        >
          <div className="erp-card w-full max-w-lg p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-[12px] bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] text-[var(--erp-danger)] shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 id="delete-students-modal-title" className="text-base font-bold text-erp-ink">
                  {deleteTargets.length === 1
                    ? "Move Student Record to Recycle Bin?"
                    : `Move ${deleteTargets.length} Student Records to Recycle Bin?`}
                </h3>
                <p className="text-xs text-erp-muted leading-relaxed">
                  {deleteTargets.length === 1
                    ? `'${deleteTargets[0].name}' (${getStudentDisplayRegId(deleteTargets[0])}) will be soft-deleted and recoverable from the Recycle Bin. Recorded fee payments and uploaded files remain preserved.`
                    : `${deleteTargets.length} selected student records will be soft-deleted and recoverable from the Recycle Bin. Recorded fee payments and uploaded files remain preserved.`}
                </p>
              </div>
            </div>

            {deleteWarnings.length > 0 && (
              <div className="bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] text-[var(--erp-danger-ink)] rounded-[12px] p-3.5 space-y-2.5 text-xs">
                <div className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    Warning: {deleteWarnings.length} student(s) have pending dues or recorded payments/installments
                  </span>
                </div>
                <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                  {deleteWarnings.map((w) => (
                    <div
                      key={w.student.id}
                      className="bg-erp-card/90 border border-[var(--erp-danger-border)] rounded-[8px] px-2.5 py-1.5 text-[11px] flex flex-wrap justify-between gap-2"
                    >
                      <div>
                        <span className="font-semibold text-erp-ink">{w.student.name}</span>{" "}
                        <span className="font-mono text-erp-muted">({w.regId})</span>
                      </div>
                      <div className="font-mono text-[var(--erp-danger-ink)] font-semibold">
                        {w.duePaise > 0 ? `Due ${formatINRFromPaise(w.duePaise)}` : "No dues"}
                        {(w.linkedPaymentCount > 0 || w.paidInstallmentCount > 0) &&
                          ` · ${Math.max(w.linkedPaymentCount, w.paidInstallmentCount)} payment(s)`}
                      </div>
                    </div>
                  ))}
                </div>
                {hasPendingDues && !isAdminOrSuper ? (
                  <div className="bg-erp-card/90 border border-[var(--erp-danger-border)] rounded-[8px] px-3 py-2 text-[11px] font-bold">
                    Deletion blocked: Student(s) have pending fee dues. Only Admin or Super Admin can override with a mandatory reason.
                  </div>
                ) : (
                  <label className="flex items-start gap-2 font-semibold cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={acknowledgeDuesWarning}
                      onChange={(e) => setAcknowledgeDuesWarning(e.target.checked)}
                      className="mt-0.5 rounded border-erp-border accent-[var(--erp-danger)]"
                    />
                    <span>
                      {hasPendingDues
                        ? "Admin override: I have reviewed these pending dues and confirm moving the selected record(s) to Recycle Bin."
                        : "I have reviewed these payment records and confirm moving the selected student record(s) to Recycle Bin."}
                    </span>
                  </label>
                )}
              </div>
            )}

            {(!hasPendingDues || isAdminOrSuper) && (
              <div className="space-y-1.5 text-xs">
                <label className="font-semibold text-erp-ink block">
                  {hasPendingDues
                    ? "Reason for Override Deletion *"
                    : "Reason for Deletion (Optional)"}
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={deleteReason}
                  onChange={(e) => setDeleteReason(e.target.value)}
                  placeholder={
                    hasPendingDues
                      ? "Required: explain why student(s) with pending fee dues are being deleted..."
                      : "Optional note stored in Recycle Bin and Audit Log..."
                  }
                  className="erp-input w-full px-3 py-2 text-xs"
                />
              </div>
            )}

            {deleteTargets.length > 5 && (!hasPendingDues || isAdminOrSuper) && (
              <div className="erp-subcard p-3.5 space-y-2 text-xs">
                <label className="font-semibold text-erp-ink block">
                  Safety check: Type <code className="font-mono text-[var(--erp-danger-ink)] font-bold">DELETE</code> to
                  confirm moving {deleteTargets.length} records to Recycle Bin
                </label>
                <input
                  type="text"
                  value={deleteConfirmTyped}
                  onChange={(e) => setDeleteConfirmTyped(e.target.value)}
                  placeholder="Type DELETE"
                  className="erp-input w-full px-3 py-2 text-xs font-mono"
                />
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-erp-border">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => {
                  setDeleteDialogIds(null);
                  setDeleteConfirmTyped("");
                  setDeleteReason("");
                  setAcknowledgeDuesWarning(false);
                }}
                className="erp-btn-secondary px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  isDeleting ||
                  (hasPendingDues && !isAdminOrSuper) ||
                  (hasPendingDues && isAdminOrSuper && !deleteReason.trim()) ||
                  (deleteTargets.length > 5 && deleteConfirmTyped.trim() !== "DELETE") ||
                  (deleteWarnings.length > 0 && !acknowledgeDuesWarning)
                }
                onClick={handleConfirmDeleteDialog}
                className="px-4 py-2 rounded-[10px] bg-[var(--erp-danger)] text-white text-xs font-semibold hover:opacity-90 disabled:opacity-45 inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>
                  {isDeleting
                    ? "Moving..."
                    : deleteTargets.length === 1
                    ? "Move to Recycle Bin"
                    : `Move to Recycle Bin (${deleteTargets.length})`}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Local toast fallback when no global onNotify callback is supplied */}
      {localToast && (
        <div className="fixed bottom-5 right-5 z-50 max-w-sm erp-card p-4 flex items-center gap-2.5 text-xs font-semibold text-erp-ink">
          <CheckCircle2 className="w-4 h-4 text-[var(--erp-success)] shrink-0" />
          <span>{localToast}</span>
        </div>
      )}
    </div>
  );
}
