import React, { useState, useEffect, useCallback, useRef, useMemo } from "react";
import {
  BarChart3,
  Users,
  Layers,
  Coins,
  TrendingDown,
  Settings,
  Bell,
  Clock,
  LogOut,
  Menu,
  X,
  ShieldAlert,
  FileSpreadsheet,
  FileText,
  CheckCircle2,
  AlertTriangle,
  Download,
  Search,
  Eye,
  EyeOff,
  Mail,
  Lock,
  User as UserIcon,
  ArrowLeft,
  ArrowRight,
  UserPlus,
  KeyRound,
  ShieldCheck,
  GraduationCap,
  BookOpen,
  CalendarCheck,
  ClipboardList,
  FileCheck,
  Sun,
  Moon
} from "lucide-react";
import { doc, getDoc } from "firebase/firestore";
import {
  AccountStatus,
  Course,
  Batch,
  BatchAssignment,
  CourseSyllabusItem,
  Student,
  FeePayment,
  Expense,
  AuditLog,
  Notification,
  NotificationLog,
  NotificationPreference,
  NotificationRule,
  NotificationTemplate,
  InstituteSettings,
  User,
  UserRole,
  RequestableRole,
  RolePermissions,
  ExportHistoryRecord,
  ExportModuleId,
  ExportScope,
  ExportFilters,
  StudentAttendanceSummary,
  StudentRosterItem,
  FacultyProfile,
  SalaryType,
  TeacherInvite,
  TeacherProfile,
  TeacherPublicPolicy,
  TrainerBatchAssignment,
  TrainerPayroll
} from "./types";
import { canUserExport, isModuleAllowedForRole } from "./export/exportConfig";
import { defaultPermissions } from "./fallbackDb";
import { addPaise, formatINRFromPaise, paiseToChartRupees, subPaise } from "./utils/money";
import {
  getSavedDraftKeys,
  loadLastActiveTab,
  saveLastActiveTab
} from "./utils/authSecurity";
import {
  ALLOWED_TABS_BY_ROLE,
  canAccessRecycleBin,
  canAccessTab,
  canCreateRecords,
  canDeleteRecord,
  canEditRecord,
  canManageBackups,
  formatTimestampReadable,
  getRequiredRolesLabelForTab,
  getRoleMeta,
  isAdminOrSuperRole,
  isRequestableRole,
  isSuperAdminRole,
  isTeacherRole,
  normalizeAccountStatus,
  REQUESTABLE_ROLES,
  TEACHER_ROUTE_TABS
} from "./utils/rbac";
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  type FirebaseUser,
  getAuthCustomClaims,
  logOutFirebase,
  mapFirebaseAuthError,
  onAuthStateChanged,
  sendPasswordReset,
  signInWithEmail,
  signInWithGoogle
} from "./firebase";
import {
  approveAccessRequestAction,
  bulkDeleteStudentsDocs,
  collectFeePaymentDoc,
  createBatchDoc,
  createCourseDoc,
  createExpenseDoc,
  createStudentDoc,
  deleteExpenseDoc,
  deleteOrDismissNotificationsDoc,
  deleteStudentDoc,
  isAuthSignupActive,
  loadErpWorkspace,
  logAuthAuditEvent,
  mapTeacherDocSnapshot,
  markAllNotificationsReadDocs,
  markNotificationReadDoc,
  markNotificationUnreadDoc,
  migrateStudentPhonesDoc,
  recordExportHistoryDoc,
  registerPendingAccount,
  rejectAccessRequestAction,
  resetWorkspaceDatabase,
  resolveOrCreateUserProfile,
  saveNotificationPreferencesDoc,
  saveNotificationRuleDoc,
  saveNotificationTemplateDoc,
  seedWorkspaceData,
  softDeleteBatchDoc,
  softDeleteCourseDoc,
  softDeleteDocumentRefDoc,
  softDeleteFacultyProfileDoc,
  softDeleteTeacherDoc,
  triggerInstallmentRemindersDocs,
  dispatchEngineNotificationDoc,
  updateBatchDoc,
  updateExpenseDoc,
  updateSettingsDoc,
  updateStudentDoc,
  updateUserRoleOrStatus,
  upsertStudentAttendanceSummaryDoc,
  bulkUpsertStudentAttendanceDocs,
  createFacultyProfileDoc,
  updateFacultyProfileDoc,
  createTrainerBatchAssignmentDoc,
  updateTrainerBatchAssignmentDoc,
  deleteTrainerBatchAssignmentDoc,
  generateTrainerPayrollForMonthDocs,
  updateTrainerPayrollDoc,
  markTrainerPayrollPaidDoc,
  retryNotificationLogDoc,
  flushQueuedNotificationLogs,
  appendAuditLogDoc
} from "./services/erpFirestore";
import {
  dispatchAdminDailyDigest,
  dispatchSuperAdminAnnualDigest,
  dispatchSuperAdminMonthlyDigest
} from "./services/adminDigestNotifications";
import {
  dispatchManualBroadcast,
  type ManualBroadcastInput
} from "./services/broadcastNotifications";
import { isRecordDeleted } from "./utils/softDelete";
import {
  approveTeacherApplicationAction,
  assignTeacherBatchesAction,
  createTeacherInviteDoc,
  isTrainerSignupActive,
  rejectTeacherApplicationAction,
  resetTeacherRoleAction,
  revokeTeacherInviteDoc,
  toggleTeacherActiveStatusAction
} from "./services/teacherService";
import DashboardOverview from "./components/DashboardOverview";
import StudentModule from "./components/StudentModule";
import CourseBatchModule from "./components/CourseBatchModule";
import ExpenseModule from "./components/ExpenseModule";
import ReceiptDeskModule from "./components/ReceiptDeskModule";
import AIAdvisorModule from "./components/AIAdvisorModule";
import SettingsAuditModule from "./components/SettingsAuditModule";
import InstallmentsModule from "./components/InstallmentsModule";
import ReportsModule from "./components/ReportsModule";
import NotificationsModule, { NotificationPreferencesPanel } from "./components/NotificationsModule";
import UsersModule from "./components/UsersModule";
import AuditLogsModule from "./components/AuditLogsModule";
import ExportCenterModule from "./components/ExportCenterModule";
import ExportModal from "./components/ExportModal";
import GlobalSearchResults from "./components/GlobalSearchResults";
import JoinTrainerPage, { type JoinTrainerInviteContext } from "./components/JoinTrainerPage";
import PendingApprovalScreen from "./components/PendingApprovalScreen";
import TeacherPortalView from "./components/TeacherPortalView";
import RecycleBinPanel from "./components/RecycleBinPanel";
import BackupRestorePanel from "./components/BackupRestorePanel";
import BugSpotterLogo from "./components/BugSpotterLogo";
import { searchErpWorkspace } from "./utils/globalSearch";
import {
  DEFAULT_NOTIFICATION_RULES,
  DEFAULT_NOTIFICATION_TEMPLATES,
  NOTIFICATION_CATEGORIES,
  formatActorAttribution,
  formatNotificationLinkLabel,
  mergeNotificationRulesWithDefaults,
  mergeNotificationTemplatesWithDefaults
} from "./utils/notificationEngine";

const SESSION_DURATION_SECONDS = 1800; // 30 minutes
const SESSION_WARNING_SECONDS = 120; // 2 minutes before expiry

const KNOWN_ROUTE_TABS = new Set<string>([
  "dashboard",
  "students",
  "courses",
  "batches",
  "fees",
  "installments",
  "expenses",
  "reports",
  "exports",
  "notifications",
  "users",
  "audit-logs",
  "settings",
  "recycle-bin",
  "backup",
  "ai",
  ...TEACHER_ROUTE_TABS
]);

function parseHashRoute(): string | null {
  if (typeof window === "undefined") return null;
  const raw = window.location.hash.replace(/^#\/?/, "").split("?")[0].trim().toLowerCase();
  if (!raw) return null;
  return KNOWN_ROUTE_TABS.has(raw) ? raw : null;
}

function parseJoinTrainerHashParams(): JoinTrainerInviteContext | null {
  if (typeof window === "undefined") return null;
  const hash = window.location.hash || "";
  if (!hash.toLowerCase().startsWith("#/join-trainer")) return null;
  const queryPart = hash.includes("?") ? hash.slice(hash.indexOf("?") + 1) : "";
  const params = new URLSearchParams(queryPart);
  return {
    inviteId: params.get("invite") || undefined,
    inviteToken: params.get("token") || undefined,
    email: params.get("email") || undefined,
    name: params.get("name") || undefined
  };
}

export default function App() {
  // Firebase Auth Readiness & Operator Profile
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [signingIn, setSigningIn] = useState<boolean>(false);
  const [authMode, setAuthMode] = useState<"login" | "register" | "forgot" | "join-trainer">(() =>
    parseJoinTrainerHashParams() ? "join-trainer" : "login"
  );
  const [joinInviteContext, setJoinInviteContext] = useState<JoinTrainerInviteContext | null>(() =>
    parseJoinTrainerHashParams()
  );
  const [pendingStatusNotice, setPendingStatusNotice] = useState<string>("");
  const [authError, setAuthError] = useState<string>("");
  const [authNotice, setAuthNotice] = useState<string>("");
  const [asyncError, setAsyncError] = useState<Error | null>(null);

  // Email/Password Auth Form states
  const [rememberMe, setRememberMe] = useState<boolean>(() => {
    try {
      return Boolean(localStorage.getItem("bugspotter_remember_email"));
    } catch {
      return false;
    }
  });
  const [loginEmail, setLoginEmail] = useState(() => {
    try {
      return localStorage.getItem("bugspotter_remember_email") || "";
    } catch {
      return "";
    }
  });
  const [loginPassword, setLoginPassword] = useState("");
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  const [regName, setRegName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [regConfirmPassword, setRegConfirmPassword] = useState("");
  const [regRequestedRole, setRegRequestedRole] = useState<RequestableRole>("CONTRIBUTOR");
  const [showRegPassword, setShowRegPassword] = useState(false);

  const [forgotEmail, setForgotEmail] = useState("");

  // Session Timeout states
  const [sessionTimeLeft, setSessionTimeLeft] = useState<number>(SESSION_DURATION_SECONDS);
  const [showExpiryWarning, setShowExpiryWarning] = useState<boolean>(false);
  const [sessionBannerMsg, setSessionBannerMsg] = useState<string>("");

  // Workspace collections synced from Cloud Firestore
  const [courses, setCourses] = useState<Course[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [payments, setPayments] = useState<FeePayment[]>([]);
  const [settings, setSettings] = useState<InstituteSettings | null>(null);
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [notificationRules, setNotificationRules] = useState<NotificationRule[]>(DEFAULT_NOTIFICATION_RULES);
  const [notificationTemplates, setNotificationTemplates] = useState<NotificationTemplate[]>(
    DEFAULT_NOTIFICATION_TEMPLATES
  );
  const [notificationPreferences, setNotificationPreferences] = useState<NotificationPreference | null>(null);
  const [notificationLogs, setNotificationLogs] = useState<NotificationLog[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [permissionsMatrix, setPermissionsMatrix] = useState<RolePermissions[]>(defaultPermissions);
  const [exportHistory, setExportHistory] = useState<ExportHistoryRecord[]>([]);
  const [attendanceSummaries, setAttendanceSummaries] = useState<StudentAttendanceSummary[]>([]);
  const [facultyProfiles, setFacultyProfiles] = useState<FacultyProfile[]>([]);
  const [trainerAssignments, setTrainerAssignments] = useState<TrainerBatchAssignment[]>([]);
  const [trainerPayrolls, setTrainerPayrolls] = useState<TrainerPayroll[]>([]);
  const [teacherProfile, setTeacherProfile] = useState<TeacherProfile | null>(null);
  const [teachers, setTeachers] = useState<TeacherProfile[]>([]);
  const [teacherInvites, setTeacherInvites] = useState<TeacherInvite[]>([]);
  const [batchAssignments, setBatchAssignments] = useState<BatchAssignment[]>([]);
  const [studentRoster, setStudentRoster] = useState<StudentRosterItem[]>([]);
  const [courseSyllabi, setCourseSyllabi] = useState<CourseSyllabusItem[]>([]);
  const [teacherPublicPolicy, setTeacherPublicPolicy] = useState<TeacherPublicPolicy>({
    attendanceEditWindowDays: 7
  });

  // UI & Protected Routing State managers
  const [activeTab, setActiveTab] = useState<string>(() => parseHashRoute() || "dashboard");
  const [courseBatchInitialSubTab, setCourseBatchInitialSubTab] = useState<
    "courses" | "batches" | "faculty" | undefined
  >(undefined);
  const [courseBatchInitialFacultyTab, setCourseBatchInitialFacultyTab] = useState<
    "profile" | "assignments" | "payroll" | "requests" | undefined
  >(undefined);
  const [accessDeniedRoute, setAccessDeniedRoute] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [bellDropdownOpen, setBellDropdownOpen] = useState<boolean>(false);
  const [bellInboxModalOpen, setBellInboxModalOpen] = useState<boolean>(false);
  const [bellModalTab, setBellModalTab] = useState<"inbox" | "preferences">("inbox");
  const [bellCategoryFilter, setBellCategoryFilter] = useState<string>("All");
  const [reminderAlert, setReminderAlert] = useState<string>("");
  const [scanningOverdues, setScanningOverdues] = useState<boolean>(false);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(false);
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem("bugspotter_theme");
      if (saved === "dark") return true;
      if (saved === "light") return false;
      return typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-color-scheme: dark)").matches);
    } catch {
      return true;
    }
  });
  const [restoredDraftBanner, setRestoredDraftBanner] = useState<string>("");
  const [globalSearchQuery, setGlobalSearchQuery] = useState<string>("");
  const headerSearchInputRef = useRef<HTMLInputElement | null>(null);
  const bellDropdownRef = useRef<HTMLDivElement | null>(null);
  const [exportToast, setExportToast] = useState<{
    message: string;
    job?: ExportHistoryRecord;
    variant?: "success" | "error";
  } | null>(null);
  const [exportModalConfig, setExportModalConfig] = useState<{
    isOpen: boolean;
    modules: ExportModuleId[];
    scope: ExportScope;
    filters: ExportFilters;
    selectedIdsByModule: Partial<Record<ExportModuleId, string[]>>;
    title?: string;
  } | null>(null);

  const pendingAuthActionRef = useRef<"login" | "register" | null>(null);
  const pendingRegisterNameRef = useRef<string>("");

  if (asyncError) {
    throw asyncError;
  }

  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add("dark");
    } else {
      document.documentElement.classList.remove("dark");
    }
  }, [isDarkMode]);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const handleSystemThemeChange = (e: MediaQueryListEvent) => {
      try {
        const saved = localStorage.getItem("bugspotter_theme");
        if (saved !== "dark" && saved !== "light") {
          setIsDarkMode(e.matches);
        }
      } catch {
        setIsDarkMode(e.matches);
      }
    };
    media.addEventListener("change", handleSystemThemeChange);
    return () => media.removeEventListener("change", handleSystemThemeChange);
  }, []);

  const toggleTheme = useCallback(() => {
    setIsDarkMode((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("bugspotter_theme", next ? "dark" : "light");
      } catch {
        // ignore storage restrictions
      }
      return next;
    });
  }, []);

  const navigateToTab = useCallback(
    (tabId: string) => {
      setGlobalSearchQuery("");
      setCourseBatchInitialSubTab(undefined);
      setCourseBatchInitialFacultyTab(undefined);
      if (!currentUser) {
        setActiveTab(tabId);
        return;
      }
      if (!canAccessTab(currentUser.role, tabId)) {
        setAccessDeniedRoute(tabId);
        if (typeof window !== "undefined") {
          window.location.hash = `#/${tabId}`;
        }
        return;
      }
      setAccessDeniedRoute(null);
      setActiveTab(tabId);
      if (typeof window !== "undefined") {
        window.location.hash = `#/${tabId}`;
      }
    },
    [currentUser]
  );

  const applyWorkspace = useCallback((ws: Awaited<ReturnType<typeof loadErpWorkspace>>) => {
    setCourses(ws.courses);
    setBatches(ws.batches);
    setStudents(ws.students);
    setExpenses(ws.expenses);
    setPayments(ws.payments);
    setSettings(ws.settings);
    setLogs(ws.logs);
    setNotifications(ws.notifications);
    setNotificationRules(mergeNotificationRulesWithDefaults(ws.notificationRules));
    setNotificationTemplates(mergeNotificationTemplatesWithDefaults(ws.notificationTemplates));
    setNotificationPreferences(ws.notificationPreferences || null);
    setNotificationLogs(ws.notificationLogs || []);
    setUsers(ws.users);
    setPermissionsMatrix(ws.permissionsMatrix);
    setExportHistory(ws.exportHistory);
    setAttendanceSummaries(ws.attendanceSummaries);
    setFacultyProfiles(ws.facultyProfiles);
    setTrainerAssignments(ws.trainerAssignments);
    setTrainerPayrolls(ws.trainerPayrolls);
    setTeacherProfile(ws.teacherProfile || null);
    setTeachers(ws.teachers || []);
    setTeacherInvites(ws.teacherInvites || []);
    setBatchAssignments(ws.batchAssignments || []);
    setStudentRoster(ws.studentRoster || []);
    setCourseSyllabi(ws.courseSyllabi || []);
    setTeacherPublicPolicy(ws.teacherPublicPolicy || { attendanceEditWindowDays: 7 });
  }, []);

  const clearWorkspaceState = useCallback(() => {
    setCourses([]);
    setBatches([]);
    setStudents([]);
    setExpenses([]);
    setPayments([]);
    setSettings(null);
    setLogs([]);
    setNotifications([]);
    setNotificationRules(DEFAULT_NOTIFICATION_RULES);
    setNotificationTemplates(DEFAULT_NOTIFICATION_TEMPLATES);
    setNotificationPreferences(null);
    setNotificationLogs([]);
    setUsers([]);
    setPermissionsMatrix(defaultPermissions);
    setExportHistory([]);
    setAttendanceSummaries([]);
    setFacultyProfiles([]);
    setTrainerAssignments([]);
    setTrainerPayrolls([]);
    setTeacherProfile(null);
    setTeachers([]);
    setTeacherInvites([]);
    setBatchAssignments([]);
    setStudentRoster([]);
    setCourseSyllabi([]);
    setTeacherPublicPolicy({ attendanceEditWindowDays: 7 });
  }, []);

  const reloadDataForUser = useCallback(
    async (profile: User) => {
      if (normalizeAccountStatus(profile.status) !== "active" || !profile.role) return;
      try {
        if (isSuperAdminRole(profile.role)) {
          await seedWorkspaceData(profile.uid || profile.id, profile.email);
        }
        const ws = await loadErpWorkspace(profile);
        applyWorkspace(ws);
      } catch (err: any) {
        const msg = String(err?.message || "");
        if (msg.startsWith("ACCOUNT_DELETED:")) {
          await logOutFirebase().catch(() => {});
          setFirebaseUser(null);
          setCurrentUser(null);
          setTeacherProfile(null);
          clearWorkspaceState();
          setAuthError(msg.replace(/^ACCOUNT_DELETED:\s*/, ""));
          return;
        }
        setAsyncError(err instanceof Error ? err : new Error(String(err)));
      }
    },
    [applyWorkspace, clearWorkspaceState]
  );

  const reloadData = useCallback(async () => {
    if (!currentUser) return;
    await reloadDataForUser(currentUser);
  }, [currentUser, reloadDataForUser]);

  // Restore tab / draft notice and apply role-based route redirect upon sign-in
  const applySignInSessionSetup = useCallback((profile: User) => {
    setSessionTimeLeft(SESSION_DURATION_SECONDS);
    setShowExpiryWarning(false);
    setAuthError("");
    setAuthNotice("");
    setSessionBannerMsg("");
    setAccessDeniedRoute(null);

    const hashTab = parseHashRoute();
    const savedDraftKeys = getSavedDraftKeys(profile.email);
    const lastTab = savedDraftKeys.length > 0 ? loadLastActiveTab(profile.email) : null;
    const candidateTab = hashTab || lastTab || "dashboard";
    const resolvedTab = canAccessTab(profile.role, candidateTab) ? candidateTab : "dashboard";
    setActiveTab(resolvedTab);
    if (typeof window !== "undefined") {
      window.location.hash = `#/${resolvedTab}`;
    }

    if (savedDraftKeys.length > 0) {
      setRestoredDraftBanner(
        `Restored unsaved form draft (${savedDraftKeys.join(", ")}) from your previous session.`
      );
      setTimeout(() => setRestoredDraftBanner(""), 7000);
    }
  }, []);

  // Auth Readiness Gate (single canonical Firebase Auth listener)
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (isAuthSignupActive() || isTrainerSignupActive()) {
        return;
      }

      if (!fbUser) {
        setFirebaseUser(null);
        setCurrentUser(null);
        setTeacherProfile(null);
        setAccessDeniedRoute(null);
        clearWorkspaceState();
        setAuthReady(true);
        setLoading(false);
        return;
      }

      setFirebaseUser(fbUser);
      setLoading(true);
      const pendingAction = pendingAuthActionRef.current;
      const overrideName = pendingRegisterNameRef.current;
      pendingAuthActionRef.current = null;
      pendingRegisterNameRef.current = "";

      try {
        const isInteractiveAuth = pendingAction === "login" || pendingAction === "register";
        const { user: profile, created } = await resolveOrCreateUserProfile(fbUser, {
          isNewRegistration: pendingAction === "register",
          overrideName: pendingAction === "register" && overrideName ? overrideName : undefined,
          updateLastLogin: isInteractiveAuth
        });

        setCurrentUser(profile);
        const normStatus = normalizeAccountStatus(profile.status);

        if (
          normStatus === "pending" ||
          normStatus === "rejected" ||
          (normStatus === "active" && !profile.role)
        ) {
          try {
            const tSnap = await getDoc(doc(db, "teachers", profile.uid || profile.id));
            if (tSnap.exists() && isRecordDeleted(tSnap.data())) {
              throw new Error(
                "ACCOUNT_DELETED: Your trainer profile has been removed by an administrator and portal access is revoked."
              );
            }
            setTeacherProfile(tSnap.exists() ? mapTeacherDocSnapshot(tSnap.id, tSnap.data()) : null);
          } catch (innerErr: any) {
            if (String(innerErr?.message || "").startsWith("ACCOUNT_DELETED:")) {
              throw innerErr;
            }
            setTeacherProfile(null);
          }
          if (typeof window !== "undefined") {
            window.location.hash = "#/pending-approval";
          }
        } else if (normStatus === "active" && profile.role) {
          applySignInSessionSetup(profile);
          if (pendingAction === "register" || (created && isInteractiveAuth)) {
            await logAuthAuditEvent(profile, "register");
          }
          if (pendingAction === "login") {
            await logAuthAuditEvent(profile, "login");
          }
          await reloadDataForUser(profile);
        }
      } catch (err: any) {
        const msg = String(err?.message || "");
        if (msg.startsWith("ACCOUNT_DELETED:")) {
          await logOutFirebase().catch(() => {});
          setFirebaseUser(null);
          setCurrentUser(null);
          setTeacherProfile(null);
          clearWorkspaceState();
          setAuthError(msg.replace(/^ACCOUNT_DELETED:\s*/, ""));
        } else {
          setAsyncError(err instanceof Error ? err : new Error(String(err)));
        }
      } finally {
        setAuthReady(true);
        setLoading(false);
      }
    });

    return () => unsubscribe();
  }, [applySignInSessionSetup, clearWorkspaceState, reloadDataForUser]);

  // Listen for #/join-trainer invite links when logged out
  useEffect(() => {
    const handleHashForInvite = () => {
      if (!firebaseUser) {
        const invite = parseJoinTrainerHashParams();
        if (invite) {
          setJoinInviteContext(invite);
          setAuthMode("join-trainer");
        }
      }
    };
    window.addEventListener("hashchange", handleHashForInvite);
    return () => window.removeEventListener("hashchange", handleHashForInvite);
  }, [firebaseUser]);

  // Watch manual URL hash changes to enforce Protected Routes / Access Denied page
  useEffect(() => {
    if (
      !currentUser ||
      normalizeAccountStatus(currentUser.status) !== "active" ||
      !currentUser.role
    ) {
      return;
    }

    const handleHashChange = () => {
      const requested = parseHashRoute();
      if (!requested) {
        setAccessDeniedRoute(null);
        return;
      }
      if (!canAccessTab(currentUser.role, requested)) {
        setAccessDeniedRoute(requested);
      } else {
        setAccessDeniedRoute(null);
        setActiveTab(requested);
      }
    };

    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, [currentUser]);

  // Interactive Auth Handlers
  const handleEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError("");
    setAuthNotice("");
    if (!loginEmail.trim() || !loginPassword) {
      setAuthError("Please enter both your email address and password.");
      return;
    }

    setSigningIn(true);
    pendingAuthActionRef.current = "login";
    try {
      try {
        if (rememberMe) {
          localStorage.setItem("bugspotter_remember_email", loginEmail.trim());
        } else {
          localStorage.removeItem("bugspotter_remember_email");
        }
      } catch {
        // ignore storage restrictions
      }
      await signInWithEmail(loginEmail, loginPassword);
      setLoginPassword("");
    } catch (err) {
      pendingAuthActionRef.current = null;
      const mapped = mapFirebaseAuthError(err);
      if (mapped) setAuthError(mapped);
    } finally {
      setSigningIn(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError("");
    setAuthNotice("");

    const trimmedName = regName.trim();
    const trimmedEmail = regEmail.trim();
    if (!trimmedName || !trimmedEmail || !regPassword || !regConfirmPassword) {
      setAuthError("All registration fields are required.");
      return;
    }
    if (!isRequestableRole(regRequestedRole)) {
      setAuthError(
        "Invalid requested role. Only Contributor, Teacher, or Read-only Management can be requested at sign-up."
      );
      return;
    }
    if (regPassword.length < 6) {
      setAuthError("Weak password: please choose at least 6 characters.");
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setAuthError("Passwords do not match. Please re-enter and confirm your password.");
      return;
    }

    setSigningIn(true);
    pendingAuthActionRef.current = null;
    pendingRegisterNameRef.current = "";
    try {
      await registerPendingAccount({
        name: trimmedName,
        email: trimmedEmail,
        password: regPassword,
        requestedRole: regRequestedRole
      });
      setRegName("");
      setRegEmail("");
      setRegPassword("");
      setRegConfirmPassword("");
      setRegRequestedRole("CONTRIBUTOR");
      setAuthMode("login");
      setAuthNotice("Your request is pending approval by the Super Admin.");
    } catch (err: any) {
      const mapped = mapFirebaseAuthError(err);
      setAuthError(mapped || err?.message || "Failed to register account.");
    } finally {
      setSigningIn(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError("");
    setAuthNotice("");
    if (!forgotEmail.trim()) {
      setAuthError("Please enter the email address associated with your account.");
      return;
    }

    setSigningIn(true);
    try {
      await sendPasswordReset(forgotEmail);
      setAuthNotice(
        `Password reset email sent to ${forgotEmail.trim()}. Check your inbox and spam folder for instructions.`
      );
    } catch (err) {
      const mapped = mapFirebaseAuthError(err);
      if (mapped) setAuthError(mapped);
    } finally {
      setSigningIn(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthError("");
    setAuthNotice("");
    setSigningIn(true);
    pendingAuthActionRef.current = "login";
    try {
      await signInWithGoogle();
    } catch (err) {
      pendingAuthActionRef.current = null;
      const mapped = mapFirebaseAuthError(err);
      if (mapped) setAuthError(mapped);
    } finally {
      setSigningIn(false);
    }
  };

  const handleTrainerSubmitted = async (_uid: string, warnings: string[]) => {
    await logOutFirebase().catch(() => {});
    setFirebaseUser(null);
    setCurrentUser(null);
    setTeacherProfile(null);
    clearWorkspaceState();
    setJoinInviteContext(null);
    setAuthMode("login");
    setAuthError("");
    setAuthNotice(
      warnings.length > 0
        ? `Your request is pending approval by the Super Admin. (${warnings.join(" ")})`
        : "Your request is pending approval by the Super Admin."
    );
    if (typeof window !== "undefined") {
      window.location.hash = "";
    }
  };

  const handleRefreshPendingStatus = async () => {
    const fbUser = auth.currentUser;
    if (!fbUser) return;
    setPendingStatusNotice("");
    try {
      await getAuthCustomClaims(true);
      const { user: updatedProfile } = await resolveOrCreateUserProfile(fbUser, {
        updateLastLogin: false
      });
      const tSnap = await getDoc(doc(db, "teachers", updatedProfile.uid || updatedProfile.id)).catch(
        () => null
      );
      if (tSnap?.exists() && isRecordDeleted(tSnap.data())) {
        throw new Error(
          "ACCOUNT_DELETED: Your trainer profile has been removed by an administrator and portal access is revoked."
        );
      }
      const tDoc = tSnap?.exists() ? mapTeacherDocSnapshot(tSnap.id, tSnap.data()) : null;
      setTeacherProfile(tDoc);
      setCurrentUser(updatedProfile);

      const normStatus = normalizeAccountStatus(updatedProfile.status);
      if (normStatus === "active" && updatedProfile.role) {
        applySignInSessionSetup(updatedProfile);
        await logAuthAuditEvent(updatedProfile, "login");
        await reloadDataForUser(updatedProfile);
      } else if (normStatus === "pending" || !updatedProfile.role) {
        setPendingStatusNotice("Your request is pending approval by the Super Admin.");
      }
    } catch (err: any) {
      const msg = String(err?.message || "");
      if (msg.startsWith("ACCOUNT_DELETED:")) {
        await logOutFirebase().catch(() => {});
        setFirebaseUser(null);
        setCurrentUser(null);
        setTeacherProfile(null);
        clearWorkspaceState();
        setAuthError(msg.replace(/^ACCOUNT_DELETED:\s*/, ""));
      } else {
        setPendingStatusNotice(msg || "Unable to refresh status right now.");
      }
    }
  };

  // Logout handler
  const handleLogout = useCallback(
    async (timedOut = false) => {
      try {
        window.dispatchEvent(new CustomEvent("bugspotter:flush-drafts"));
      } catch {
        // ignore event dispatch errors
      }

      const userSnapshot = currentUser;
      setShowExpiryWarning(false);
      setAuthError("");
      setAuthNotice("");
      setAuthMode("login");
      setJoinInviteContext(null);
      setPendingStatusNotice("");
      setSidebarOpen(false);
      setBellDropdownOpen(false);
      setBellInboxModalOpen(false);
      setGlobalSearchQuery("");
      setAccessDeniedRoute(null);
      setActiveTab("dashboard");
      setSessionTimeLeft(SESSION_DURATION_SECONDS);

      if (typeof window !== "undefined") {
        window.location.hash = "";
      }

      if (timedOut) {
        setSessionBannerMsg(
          "Session timed out after 30 minutes of inactivity. Any unsaved form drafts have been preserved and will restore when you sign back in."
        );
      } else {
        setSessionBannerMsg("");
      }

      if (
        userSnapshot &&
        normalizeAccountStatus(userSnapshot.status) === "active" &&
        userSnapshot.role
      ) {
        try {
          await logAuthAuditEvent(
            userSnapshot,
            "logout",
            timedOut
              ? `Session timed out after 30 minutes for ${userSnapshot.email} (${userSnapshot.role}).`
              : `User logged out: ${userSnapshot.email} (${userSnapshot.role}).`
          );
        } catch {
          // ignore audit log failure on signout
        }
      }

      try {
        await logOutFirebase();
      } catch (err: any) {
        setAuthError(err?.message || "Failed to sign out cleanly.");
      }
    },
    [currentUser]
  );

  const isAuthenticated = Boolean(
    authReady &&
      firebaseUser &&
      currentUser &&
      normalizeAccountStatus(currentUser.status) === "active" &&
      currentUser.role !== null
  );

  // Auto session timeout ticking logic (30 minutes + 2-minute warning modal)
  useEffect(() => {
    if (!isAuthenticated) {
      setShowExpiryWarning(false);
      return;
    }
    const countdown = setInterval(() => {
      setSessionTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(countdown);
          handleLogout(true);
          return SESSION_DURATION_SECONDS;
        }
        const next = prev - 1;
        if (next <= SESSION_WARNING_SECONDS) {
          setShowExpiryWarning(true);
        }
        return next;
      });
    }, 1000);
    return () => clearInterval(countdown);
  }, [isAuthenticated, handleLogout]);

  const handleStaySignedIn = () => {
    setSessionTimeLeft(SESSION_DURATION_SECONDS);
    setShowExpiryWarning(false);
  };

  useEffect(() => {
    if (isAuthenticated && currentUser?.email && !accessDeniedRoute) {
      saveLastActiveTab(currentUser.email, activeTab);
    }
  }, [activeTab, isAuthenticated, currentUser, accessDeniedRoute]);

  const effectiveUser = currentUser;
  const isReadOnlyUser = effectiveUser?.role === "READ_ONLY_MANAGEMENT";

  const canCreate = canCreateRecords(effectiveUser?.role);
  const canViewUsers = isAdminOrSuperRole(effectiveUser?.role);
  const canManageUsers = isSuperAdminRole(effectiveUser?.role);
  const canManageSettings = isSuperAdminRole(effectiveUser?.role);
  const canViewAuditLogs = isAdminOrSuperRole(effectiveUser?.role);

  // Helper stubs kept compatible with ExportModal / ExportCenterModule props
  const authFetch = useCallback((url: string, options: RequestInit = {}) => {
    return fetch(url, options);
  }, []);
  const getOfflineDB = useCallback(() => null, []);
  const saveOfflineDB = useCallback(() => {}, []);

  const staffNotificationContext = useMemo(
    () => ({
      settings,
      rules: notificationRules,
      templates: notificationTemplates,
      existingLogs: notificationLogs,
      teachers,
      facultyProfiles,
      users,
      courses,
      batches,
      batchAssignments,
      students
    }),
    [
      settings,
      notificationRules,
      notificationTemplates,
      notificationLogs,
      teachers,
      facultyProfiles,
      users,
      courses,
      batches,
      batchAssignments,
      students
    ]
  );

  // --- Firestore CRUD Handlers ---
  const handleAddStudent = async (payload: any) => {
    if (!currentUser || !canCreate) return;
    try {
      await createStudentDoc(currentUser, payload, students.length, batches, {
        courses,
        notificationContext: staffNotificationContext
      });
      await reloadData();
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const handleUpdateStudent = async (id: string, payload: any) => {
    if (!currentUser) return;
    const target = students.find((s) => s.id === id);
    if (!canEditRecord(currentUser, target)) return;
    try {
      await updateStudentDoc(currentUser, id, payload, {
        existingStudent: target,
        currentBatches: batches,
        courses,
        notificationContext: staffNotificationContext
      });
      await reloadData();
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const handleDeleteStudent = async (id: string, reason?: string) => {
    if (!currentUser) return;
    const target = students.find((s) => s.id === id);
    if (!canDeleteRecord(currentUser, target)) return;
    try {
      await deleteStudentDoc(currentUser, id, target, batches, {
        reason,
        retentionDays: settings?.recycleBinRetentionDays
      });
      await reloadData();
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const handleBulkDeleteStudents = async (ids: string[], reason?: string): Promise<number> => {
    if (!currentUser) return 0;
    const targetStudents = students.filter(
      (s) => ids.includes(s.id) && canDeleteRecord(currentUser, s)
    );
    if (targetStudents.length === 0) return 0;
    try {
      const deletedCount = await bulkDeleteStudentsDocs(currentUser, targetStudents, batches, {
        reason,
        retentionDays: settings?.recycleBinRetentionDays
      });
      await reloadData();
      return deletedCount;
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
      return 0;
    }
  };

  const handleAddCourse = async (payload: any) => {
    if (!currentUser || !canCreate) return;
    try {
      await createCourseDoc(currentUser, payload);
      await reloadData();
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const handleDeleteCourse = async (course: Course, reason?: string) => {
    if (!currentUser || !canDeleteRecord(currentUser, course)) return;
    try {
      await softDeleteCourseDoc(currentUser, course, {
        reason,
        retentionDays: settings?.recycleBinRetentionDays
      });
      await reloadData();
      showToast(`Moved course '${course.name}' to Recycle Bin.`);
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const handleAddBatch = async (payload: any) => {
    if (!currentUser || !canCreate) return;
    try {
      await createBatchDoc(currentUser, payload);
      await reloadData();
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const handleUpdateBatch = async (id: string, payload: any) => {
    if (!currentUser) return;
    const target = batches.find((b) => b.id === id);
    if (!canEditRecord(currentUser, target)) return;
    try {
      await updateBatchDoc(currentUser, id, payload, staffNotificationContext);
      await reloadData();
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const handleDeleteBatch = async (batch: Batch, reason?: string) => {
    if (!currentUser || !canDeleteRecord(currentUser, batch)) return;
    try {
      await softDeleteBatchDoc(currentUser, batch, {
        reason,
        retentionDays: settings?.recycleBinRetentionDays
      });
      await reloadData();
      showToast(`Moved batch '${batch.name}' to Recycle Bin.`);
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const handleCollectPayment = async (payload: any) => {
    if (!currentUser || !canCreate) return;
    const targetStudent = students.find((s) => s.id === payload.studentId);
    if (targetStudent && !canEditRecord(currentUser, targetStudent)) return;
    try {
      await collectFeePaymentDoc(
        currentUser,
        payload,
        students,
        courses,
        payments.length,
        staffNotificationContext
      );
      await reloadData();
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const handleAddExpense = async (payload: any) => {
    if (!currentUser || !canCreate) return;
    try {
      await createExpenseDoc(currentUser, payload);
      await reloadData();
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const handleUpdateExpense = async (id: string, payload: any) => {
    if (!currentUser) return;
    const target = expenses.find((e) => e.id === id);
    if (!canEditRecord(currentUser, target)) return;
    try {
      await updateExpenseDoc(currentUser, id, payload, staffNotificationContext);
      await reloadData();
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const handleDeleteExpense = async (id: string) => {
    if (!currentUser) return;
    const target = expenses.find((e) => e.id === id);
    if (!canDeleteRecord(currentUser, target)) return;
    await deleteExpenseDoc(currentUser, id, target);
  };

  const handleSaveAttendanceSummary = async (payload: any) => {
    if (!currentUser || !isAdminOrSuperRole(currentUser.role)) {
      throw new Error("Only Admin or Super Admin can record student attendance summaries.");
    }
    await upsertStudentAttendanceSummaryDoc(currentUser, payload, staffNotificationContext);
    await reloadData();
  };

  const handleBulkSaveAttendance = async (month: string, batchName: string, entries: any[]) => {
    if (!currentUser || !isAdminOrSuperRole(currentUser.role)) {
      throw new Error("Only Admin or Super Admin can bulk update attendance.");
    }
    const count = await bulkUpsertStudentAttendanceDocs(
      currentUser,
      month,
      batchName,
      entries,
      staffNotificationContext
    );
    await reloadData();
    return count;
  };

  const handleCreateFaculty = async (payload: any) => {
    if (!currentUser || !isAdminOrSuperRole(currentUser.role)) {
      throw new Error("Only Admin or Super Admin can create faculty profiles.");
    }
    await createFacultyProfileDoc(currentUser, payload);
    await reloadData();
  };

  const handleUpdateFaculty = async (id: string, payload: any) => {
    if (!currentUser || !isAdminOrSuperRole(currentUser.role)) {
      throw new Error("Only Admin or Super Admin can update faculty profiles.");
    }
    await updateFacultyProfileDoc(currentUser, id, payload);
    await reloadData();
  };

  const handleDeleteFaculty = async (faculty: FacultyProfile, reason?: string) => {
    if (!currentUser || !isAdminOrSuperRole(currentUser.role)) {
      throw new Error("Only Admin or Super Admin can delete faculty profiles.");
    }
    await softDeleteFacultyProfileDoc(currentUser, faculty, {
      reason,
      retentionDays: settings?.recycleBinRetentionDays
    });
    await reloadData();
    showToast(`Moved faculty profile '${faculty.name}' to Recycle Bin.`);
  };

  const handleCreateAssignment = async (payload: any) => {
    if (!currentUser || !isAdminOrSuperRole(currentUser.role)) {
      throw new Error("Only Admin or Super Admin can assign trainers to batches.");
    }
    await createTrainerBatchAssignmentDoc(currentUser, payload, staffNotificationContext);
    await reloadData();
  };

  const handleUpdateAssignment = async (id: string, payload: any) => {
    if (!currentUser || !isAdminOrSuperRole(currentUser.role)) {
      throw new Error("Only Admin or Super Admin can update batch assignments.");
    }
    await updateTrainerBatchAssignmentDoc(currentUser, id, payload, staffNotificationContext);
    await reloadData();
  };

  const handleDeleteAssignment = async (id: string, label?: string) => {
    if (!currentUser || !isAdminOrSuperRole(currentUser.role)) {
      throw new Error("Only Admin or Super Admin can remove batch assignments.");
    }
    await deleteTrainerBatchAssignmentDoc(
      currentUser,
      id,
      label,
      {
        retentionDays: settings?.recycleBinRetentionDays
      },
      staffNotificationContext
    );
    await reloadData();
  };

  const handleGeneratePayroll = async (month: string) => {
    if (!currentUser || !isAdminOrSuperRole(currentUser.role)) {
      throw new Error("Only Admin or Super Admin can generate trainer payroll.");
    }
    const res = await generateTrainerPayrollForMonthDocs(
      currentUser,
      month,
      facultyProfiles,
      trainerAssignments,
      staffNotificationContext
    );
    await reloadData();
    return res;
  };

  const handleUpdatePayroll = async (payroll: TrainerPayroll, patch: any) => {
    if (!currentUser || !isAdminOrSuperRole(currentUser.role)) {
      throw new Error("Only Admin or Super Admin can edit payroll.");
    }
    await updateTrainerPayrollDoc(currentUser, payroll, patch, staffNotificationContext);
    await reloadData();
  };

  const handleMarkPayrollPaid = async (
    payroll: TrainerPayroll,
    facultyName: string,
    paymentInfo: {
      paymentDate: string;
      paymentMode: "UPI" | "Cash" | "Bank Transfer" | "Card" | "Cheque";
      transactionRef?: string;
      remarks?: string;
    }
  ) => {
    if (!currentUser || !isAdminOrSuperRole(currentUser.role)) {
      throw new Error("Only Admin or Super Admin can mark payroll as paid.");
    }
    const res = await markTrainerPayrollPaidDoc(
      currentUser,
      payroll,
      facultyName,
      paymentInfo,
      staffNotificationContext
    );
    await reloadData();
    return res;
  };

  const handleUpdateSettings = async (payload: any) => {
    if (!currentUser || !canManageSettings) return;
    try {
      await updateSettingsDoc(currentUser, payload, settings);
      await reloadData();
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const handleResetDatabase = async () => {
    if (!currentUser || !canManageSettings) return;
    try {
      await resetWorkspaceDatabase(currentUser);
      await reloadData();
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const handleMigrateStudentPhones = async () => {
    if (!currentUser || !canManageSettings) {
      throw new Error("Only Super Admin can run phone number normalization.");
    }
    const result = await migrateStudentPhonesDoc(currentUser, students);
    await reloadData();
    return result;
  };

  const handleUpdateUserRoleOrStatus = async (
    targetUser: User,
    payload: { role?: UserRole; status?: AccountStatus; name?: string; mobile?: string }
  ): Promise<{ success?: boolean; error?: string }> => {
    if (!currentUser || !canManageUsers) {
      return { error: "Access denied: Only SUPER_ADMIN can update user roles or status." };
    }
    try {
      const res = await updateUserRoleOrStatus(
        currentUser,
        targetUser,
        payload,
        staffNotificationContext
      );
      if (res.success) {
        await reloadData();
      }
      return res;
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
      return { error: "Failed to update user record." };
    }
  };

  const handleCreateTeacherInvite = async (payload: { name: string; email: string }) => {
    if (!currentUser || !isAdminOrSuperRole(currentUser.role)) {
      throw new Error("Only Admin or Super Admin can invite trainers.");
    }
    const created = await createTeacherInviteDoc(currentUser, payload);
    await reloadData();
    return created;
  };

  const handleRevokeTeacherInvite = async (invite: TeacherInvite) => {
    if (!currentUser || !isAdminOrSuperRole(currentUser.role)) {
      throw new Error("Only Admin or Super Admin can revoke trainer invites.");
    }
    await revokeTeacherInviteDoc(currentUser, invite);
    await reloadData();
  };

  const handleApproveTeacher = async (
    teacher: TeacherProfile,
    options: {
      batchIds: string[];
      subjectRole?: string;
      hoursPerWeek?: number;
      salaryType?: SalaryType;
      baseSalary?: number;
      ratePerLecture?: number;
    }
  ) => {
    if (!currentUser || !isSuperAdminRole(currentUser.role)) {
      throw new Error("Only SUPER_ADMIN can approve trainers.");
    }
    await approveTeacherApplicationAction(currentUser, teacher, {
      ...options,
      batches,
      notificationContext: staffNotificationContext
    });
    await reloadData();
  };

  const handleRejectTeacher = async (teacher: TeacherProfile, rejectionReason: string) => {
    if (!currentUser || !isSuperAdminRole(currentUser.role)) {
      throw new Error("Only SUPER_ADMIN can reject trainers.");
    }
    await rejectTeacherApplicationAction(
      currentUser,
      teacher,
      rejectionReason,
      staffNotificationContext
    );
    await reloadData();
  };

  const handleApproveAccessRequest = async (targetUser: User) => {
    if (!currentUser || !isSuperAdminRole(currentUser.role)) {
      throw new Error("Only SUPER_ADMIN can approve access requests.");
    }
    await approveAccessRequestAction(currentUser, targetUser);
    await reloadData();
  };

  const handleRejectAccessRequest = async (targetUser: User, rejectionReason: string) => {
    if (!currentUser || !isSuperAdminRole(currentUser.role)) {
      throw new Error("Only SUPER_ADMIN can reject access requests.");
    }
    await rejectAccessRequestAction(currentUser, targetUser, rejectionReason);
    await reloadData();
  };

  const handleAssignTeacherBatches = async (
    teacher: TeacherProfile,
    selectedBatchIds: string[],
    options?: { subjectRole?: string; hoursPerWeek?: number }
  ) => {
    if (!currentUser || !isAdminOrSuperRole(currentUser.role)) {
      throw new Error("Only Admin or Super Admin can update teacher batch assignments.");
    }
    await assignTeacherBatchesAction(
      currentUser,
      teacher,
      selectedBatchIds,
      batches,
      batchAssignments,
      {
        ...options,
        courses,
        notificationContext: staffNotificationContext
      }
    );
    await reloadData();
  };

  const handleToggleTeacherActive = async (teacher: TeacherProfile, activate: boolean) => {
    if (!currentUser || !isSuperAdminRole(currentUser.role)) {
      throw new Error("Only SUPER_ADMIN can activate or deactivate user accounts.");
    }
    await toggleTeacherActiveStatusAction(
      currentUser,
      teacher,
      activate,
      staffNotificationContext
    );
    await reloadData();
  };

  const handleResetTeacherRole = async (
    teacher: TeacherProfile,
    nextRole: Exclude<UserRole, "TEACHER">
  ) => {
    if (!currentUser || !isSuperAdminRole(currentUser.role)) {
      throw new Error("Only SUPER_ADMIN can reset a teacher's role.");
    }
    await resetTeacherRoleAction(currentUser, teacher, nextRole, staffNotificationContext);
    await reloadData();
  };

  const handleDeleteTeacher = async (teacher: TeacherProfile, reason?: string) => {
    if (!currentUser || !isAdminOrSuperRole(currentUser.role)) {
      throw new Error("Only Admin or Super Admin can delete trainer profiles.");
    }
    await softDeleteTeacherDoc(currentUser, teacher, {
      reason,
      retentionDays: settings?.recycleBinRetentionDays
    });
    await reloadData();
    showToast(`Moved trainer '${teacher.name}' to Recycle Bin.`);
  };

  const handleDeleteDocumentRef = async (payload: {
    entityType: "student" | "teacher";
    entityId: string;
    entityName: string;
    documentKind: "photo" | "idProof" | "admissionForm" | "resume" | "teacherPhoto";
    documentLabel: string;
    fileUrl?: string;
    fileName?: string;
    studentField?: "documentPhotoStatus" | "documentIdProofStatus" | "documentAdmissionFormStatus";
    reason?: string;
  }) => {
    if (!currentUser) return;
    if (payload.entityType === "teacher" && !isAdminOrSuperRole(currentUser.role)) {
      throw new Error("Only Admin or Super Admin can remove trainer documents.");
    }
    if (payload.entityType === "student") {
      const targetStudent = students.find((s) => s.id === payload.entityId);
      if (!canDeleteRecord(currentUser, targetStudent)) {
        throw new Error("You do not have permission to remove documents for this student.");
      }
    }
    await softDeleteDocumentRefDoc(currentUser, {
      ...payload,
      retentionDays: settings?.recycleBinRetentionDays
    });
    await reloadData();
    showToast(`Moved ${payload.documentLabel} for ${payload.entityName} to Recycle Bin.`);
  };

  const handleTriggerReminders = async () => {
    if (!currentUser || !canCreate || scanningOverdues) return;
    setScanningOverdues(true);
    try {
      const remindersCount = await triggerInstallmentRemindersDocs(
        currentUser,
        students,
        notifications,
        staffNotificationContext
      );
      await reloadData();
      const message =
        remindersCount > 0
          ? `Scanned active student schedules. Dispatched ${remindersCount} upcoming (T-3 days) / overdue fee reminder alert(s).`
          : "Scanned active student schedules: All upcoming and overdue reminders are already up to date.";
      setReminderAlert(message);
      showToast(message, undefined, "success");
      setTimeout(() => setReminderAlert(""), 4500);
    } catch (err: any) {
      const msg = err?.message || "Failed to scan overdue installments.";
      showToast(msg, undefined, "error");
    } finally {
      setScanningOverdues(false);
    }
  };

  const handleMarkNotificationsRead = async () => {
    if (!currentUser) return;
    try {
      await markAllNotificationsReadDocs(currentUser, notifications);
      await reloadData();
      setBellDropdownOpen(false);
    } catch (err: any) {
      showToast(err?.message || "Failed to mark notifications as read.", undefined, "error");
    }
  };

  const handleMarkSingleNotificationRead = async (notif: Notification) => {
    if (!currentUser) return;
    try {
      await markNotificationReadDoc(currentUser, notif);
      const nowIso = new Date().toISOString();
      setNotifications((prev) =>
        prev.map((item) =>
          item.id === notif.id ? { ...item, read: true, readAt: nowIso, status: "read" } : item
        )
      );
    } catch (err: any) {
      showToast(err?.message || "Failed to mark notification as read.", undefined, "error");
    }
  };

  const handleMarkSingleNotificationUnread = async (notif: Notification) => {
    if (!currentUser) return;
    try {
      await markNotificationUnreadDoc(currentUser, notif);
      setNotifications((prev) =>
        prev.map((item) =>
          item.id === notif.id ? { ...item, read: false, readAt: undefined, status: "sent" } : item
        )
      );
    } catch (err: any) {
      showToast(err?.message || "Failed to mark notification as unread.", undefined, "error");
    }
  };

  const handleDeleteNotifications = async (items: Notification[]) => {
    if (!currentUser || items.length === 0) return;
    try {
      const { deletedCount, dismissedCount } = await deleteOrDismissNotificationsDoc(
        currentUser,
        items
      );
      const removedIds = new Set(items.map((n) => n.id));
      setNotifications((prev) => prev.filter((item) => !removedIds.has(item.id)));
      const totalRemoved = deletedCount + dismissedCount;
      if (totalRemoved > 0) {
        showToast(
          totalRemoved === 1
            ? deletedCount === 1
              ? "Notification deleted."
              : "Notification dismissed."
            : `Removed ${totalRemoved} notifications.`,
          undefined,
          "success"
        );
      }
    } catch (err: any) {
      showToast(err?.message || "Failed to delete notifications.", undefined, "error");
      throw err;
    }
  };

  const handleNavigateNotificationLink = (link: NonNullable<Notification["link"]>) => {
    setBellDropdownOpen(false);
    setBellInboxModalOpen(false);
    if (link.tab) {
      navigateToTab(link.tab);
      const labelLower = (link.label || "").toLowerCase();
      if (
        link.tab === "courses" &&
        isSuperAdminRole(currentUser?.role) &&
        (labelLower.includes("request") || labelLower.includes("approval") || labelLower.includes("trainer"))
      ) {
        setCourseBatchInitialSubTab("faculty");
        setCourseBatchInitialFacultyTab("requests");
      }
    }
  };

  const handleSaveNotificationPreferences = async (prefs: NotificationPreference) => {
    if (!currentUser) return;
    try {
      const saved = await saveNotificationPreferencesDoc(currentUser, prefs);
      setNotificationPreferences(saved);
      showToast("Notification channel preferences saved.", undefined, "success");
    } catch (err: any) {
      showToast(err?.message || "Failed to save notification preferences.", undefined, "error");
      throw err;
    }
  };

  const handleSaveNotificationRule = async (rule: NotificationRule) => {
    if (!currentUser || !canManageSettings) {
      throw new Error("Only SUPER_ADMIN can update notification rules.");
    }
    await saveNotificationRuleDoc(currentUser, rule);
    await reloadData();
  };

  const handleSaveNotificationTemplate = async (template: NotificationTemplate) => {
    if (!currentUser || !canManageSettings) {
      throw new Error("Only SUPER_ADMIN can update notification templates.");
    }
    await saveNotificationTemplateDoc(currentUser, template);
    await reloadData();
  };

  const handleSendTestNotification = async (payload: {
    ruleId: string;
    recipientName: string;
    recipientEmail: string;
    recipientPhone: string;
    amountText: string;
    monthText: string;
    batchText: string;
    courseText: string;
  }) => {
    if (!currentUser || !isAdminOrSuperRole(currentUser.role)) {
      throw new Error("Only Admin or Super Admin can run notification engine diagnostics.");
    }
    const rule =
      notificationRules.find((r) => r.id === payload.ruleId) || DEFAULT_NOTIFICATION_RULES[0];
    const template =
      notificationTemplates.find((t) => t.id === rule.templateId) ||
      DEFAULT_NOTIFICATION_TEMPLATES.find((t) => t.id === rule.templateId) ||
      DEFAULT_NOTIFICATION_TEMPLATES[0];

    const res = await dispatchEngineNotificationDoc(currentUser, {
      rule,
      template,
      variables: {
        name: payload.recipientName,
        role: "Trainer",
        status: "Approved",
        amount: payload.amountText,
        due_date: new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10),
        batch: payload.batchText,
        course: payload.courseText,
        month: payload.monthText
      },
      recipientId: currentUser.uid || currentUser.id,
      recipientEmail: payload.recipientEmail,
      recipientPhone: payload.recipientPhone,
      recipientLabel: payload.recipientName,
      recipientRole: currentUser.role,
      eventUniqueId: `diag-${Date.now()}`,
      link: { tab: "notifications", label: "Notifications" },
      settings:
        settings ||
        ({
          emailAlertsEnabled: false,
          emailProvider: "disabled",
          smsAlertsEnabled: false,
          smsProvider: "disabled"
        } as InstituteSettings),
      recipientPreferences: notificationPreferences,
      existingLogs: notificationLogs,
      targetIsDeleted: false
    });
    await reloadData();
    return res;
  };

  const handleTriggerAdminDailyDigest = async (): Promise<string> => {
    if (!currentUser || !isAdminOrSuperRole(currentUser.role)) {
      throw new Error("Only Admin or Super Admin can dispatch the Daily Operations Digest.");
    }
    const res = await dispatchAdminDailyDigest(currentUser, {
      ...staffNotificationContext,
      payments,
      attendanceSummaries
    });
    await reloadData();
    if (res.sentCount > 0) {
      return `Sent Daily Operations Digest (${res.summary.dateYmd}) to ${res.sentCount} admin(s). ${res.summary.summaryLine}`;
    }
    if (res.dedupedCount > 0) {
      return `Daily Operations Digest for ${res.summary.dateYmd} was already sent today (deduplication active). Snapshot: ${res.summary.summaryLine}`;
    }
    return `Daily digest checked (${res.summary.dateYmd}) — rule disabled or no eligible channels.`;
  };

  const handleTriggerSuperAdminMonthlyDigest = async (): Promise<string> => {
    if (!currentUser || !isSuperAdminRole(currentUser.role)) {
      throw new Error("Only Super Admin can dispatch the Monthly Financial Digest.");
    }
    const res = await dispatchSuperAdminMonthlyDigest(currentUser, {
      ...staffNotificationContext,
      payments,
      expenses,
      trainerPayrolls
    });
    await reloadData();
    if (res.sentCount > 0) {
      return `Sent Monthly Finance Digest (${res.summary.targetMonth}) to ${res.sentCount} Super Admin(s). ${res.summary.summaryLine}`;
    }
    if (res.dedupedCount > 0) {
      return `Monthly Finance Digest for ${res.summary.targetMonth} was already dispatched this month. Snapshot: ${res.summary.summaryLine}`;
    }
    return `Monthly digest checked (${res.summary.targetMonth}) — rule disabled or no eligible channels.`;
  };

  const handleTriggerSuperAdminAnnualDigest = async (): Promise<string> => {
    if (!currentUser || !isSuperAdminRole(currentUser.role)) {
      throw new Error("Only Super Admin can dispatch the Annual Governance Digest.");
    }
    const res = await dispatchSuperAdminAnnualDigest(currentUser, {
      ...staffNotificationContext,
      payments,
      expenses,
      trainerPayrolls,
      auditLogs: logs
    });
    await reloadData();
    if (res.sentCount > 0) {
      return `Sent Annual Governance Digest (${res.summary.targetYear}) to ${res.sentCount} Super Admin(s). ${res.summary.summaryLine}`;
    }
    if (res.dedupedCount > 0) {
      return `Annual Governance Digest for ${res.summary.targetYear} was already dispatched this year. Snapshot: ${res.summary.summaryLine}`;
    }
    return `Annual digest checked (${res.summary.targetYear}) — rule disabled or no eligible channels.`;
  };

  const handleSendManualBroadcast = async (payload: ManualBroadcastInput) => {
    if (!currentUser || !isAdminOrSuperRole(currentUser.role)) {
      throw new Error("Only Admin or Super Admin can send manual broadcasts.");
    }
    const res = await dispatchManualBroadcast(currentUser, payload, {
      users,
      teachers,
      students,
      courses,
      batches,
      settings
    });
    await reloadData();
    return res;
  };

  const handleRetryNotificationLog = async (entry: NotificationLog) => {
    if (!currentUser || !isAdminOrSuperRole(currentUser.role)) {
      throw new Error("Only Admin or Super Admin can retry notification deliveries.");
    }
    const res = await retryNotificationLogDoc(currentUser, entry, settings);
    await reloadData();
    return res;
  };

  const handleFlushQueuedLogs = async () => {
    if (!currentUser || !isAdminOrSuperRole(currentUser.role)) {
      throw new Error("Only Admin or Super Admin can flush queued deliveries.");
    }
    const res = await flushQueuedNotificationLogs(currentUser, notificationLogs, settings);
    await reloadData();
    return res;
  };

  const handleExportDeliveryLogAudit = async (exportedCount: number) => {
    if (!currentUser || !isAdminOrSuperRole(currentUser.role)) return;
    await appendAuditLogDoc(
      currentUser,
      "Export",
      "Export",
      `Exported ${exportedCount} notification delivery log row(s) to CSV.`
    );
    await reloadData();
  };

  const handleFetchInsights = async () => {
    try {
      const res = await fetch("/api/gemini/insights", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ courses, batches, students, expenses, payments, settings })
      });
      if (res.ok) {
        return await res.json();
      }
    } catch {
      // fallback below if Express proxy is offline
    }

    const collectedPaise = payments.reduce((acc, p) => addPaise(acc, p.amountPaid), 0);
    const expensePaise = expenses.reduce((acc, e) => addPaise(acc, e.amount), 0);
    return {
      insight: `### Bug Spotter AI Financial Advisor Report

1. **Revenue Performance & Cash Flow**:
   - Total Collected Fees stand at **${formatINRFromPaise(collectedPaise)}** against **${formatINRFromPaise(expensePaise)}** operating expenses.
   - Net position stands at **${formatINRFromPaise(subPaise(collectedPaise, expensePaise))}**, with **${students.filter((s) => s.status === "Active" && s.installments?.some((i) => i.status === "Overdue")).length} students** showing overdue installments.

2. **Course Enrollment Density**:
   - Active courses tracked: **${courses.length}** across **${batches.length}** batches (${students.length} enrolled students).

3. **Strategic Cost Summary**:
   - Total operating outlays stand at **${formatINRFromPaise(expensePaise)}** (${paiseToChartRupees(expensePaise)} INR).`
    };
  };

  const showToast = useCallback(
    (
      message: string,
      job?: ExportHistoryRecord,
      variant: "success" | "error" = "success"
    ) => {
      setExportToast({ message, job, variant });
    },
    []
  );

  useEffect(() => {
    if (!exportToast) return;
    const timer = setTimeout(() => setExportToast(null), 5000);
    return () => clearTimeout(timer);
  }, [exportToast]);

  useEffect(() => {
    if (!bellDropdownOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (bellDropdownRef.current && !bellDropdownRef.current.contains(e.target as Node)) {
        setBellDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [bellDropdownOpen]);

  const handleExportCompleted = useCallback(
    async (job: ExportHistoryRecord, message: string) => {
      setExportHistory((prev) => {
        const exists = prev.some((x) => x.id === job.id);
        return exists ? prev.map((x) => (x.id === job.id ? job : x)) : [job, ...prev];
      });
      showToast(message, job);
      if (currentUser && canUserExport(effectiveUser?.role)) {
        try {
          await recordExportHistoryDoc(currentUser, job);
          await reloadData();
        } catch (err) {
          setAsyncError(err instanceof Error ? err : new Error(String(err)));
        }
      }
    },
    [currentUser, effectiveUser?.role, reloadData, showToast]
  );

  const handleExportBackgroundStarted = useCallback(
    (job: ExportHistoryRecord) => {
      setExportHistory((prev) => [job, ...prev.filter((x) => x.id !== job.id)]);
      showToast(`Large export queued (${job.rowCount.toLocaleString()} rows).`, job);
    },
    [showToast]
  );

  const exportDataSnapshot = useMemo(
    () => ({
      courses,
      batches,
      students,
      expenses,
      payments,
      logs,
      notifications,
      users,
      settings
    }),
    [courses, batches, students, expenses, payments, logs, notifications, users, settings]
  );

  const openExportModal = useCallback(
    (opts: {
      module: ExportModuleId;
      scope?: ExportScope;
      filters?: ExportFilters;
      selectedIds?: string[];
      title?: string;
    }) => {
      if (!canUserExport(effectiveUser?.role) || !isModuleAllowedForRole(effectiveUser?.role, opts.module)) {
        return;
      }
      setExportModalConfig({
        isOpen: true,
        modules: [opts.module],
        scope: opts.selectedIds && opts.selectedIds.length > 0 ? "selected" : opts.scope || "all",
        filters: opts.filters || {},
        selectedIdsByModule:
          opts.selectedIds && opts.selectedIds.length > 0 ? { [opts.module]: opts.selectedIds } : {},
        title: opts.title
      });
    },
    [effectiveUser?.role]
  );

  const navItems = useMemo(
    () => [
      { id: "dashboard", label: "Dashboard", icon: BarChart3 },
      { id: "students", label: "Students", icon: Users },
      { id: "courses", label: "Courses", icon: Layers },
      { id: "batches", label: "Batches", icon: Layers },
      { id: "fees", label: "Fees", icon: Coins },
      { id: "installments", label: "Installments", icon: Clock },
      { id: "expenses", label: "Expenses", icon: TrendingDown },
      { id: "reports", label: "Reports", icon: FileText },
      { id: "exports", label: "Export Center", icon: Download },
      { id: "notifications", label: "Notifications", icon: Bell },
      { id: "users", label: "Users", icon: Users },
      { id: "audit-logs", label: "Audit Logs", icon: FileSpreadsheet },
      { id: "settings", label: "Settings", icon: Settings }
    ],
    []
  );

  const teacherNavItems = useMemo(
    () => [
      { id: "dashboard", label: "Dashboard", icon: BarChart3 },
      { id: "teacher-students", label: "My Students", icon: Users },
      { id: "teacher-attendance", label: "Attendance", icon: CalendarCheck },
      { id: "teacher-courses", label: "Courses & Syllabus", icon: BookOpen },
      { id: "teacher-marks", label: "Marks & Performance", icon: ClipboardList },
      { id: "teacher-profile", label: "My Profile", icon: UserIcon }
    ],
    []
  );

  const filteredNav = useMemo(() => {
    if (!effectiveUser) return [];
    if (isTeacherRole(effectiveUser.role)) {
      return teacherNavItems;
    }
    return navItems.filter((item) => {
      if (item.id === "exports" && !canUserExport(effectiveUser.role)) return false;
      return canAccessTab(effectiveUser.role, item.id);
    });
  }, [effectiveUser, navItems, teacherNavItems]);

  useEffect(() => {
    if (isAuthenticated && effectiveUser && !accessDeniedRoute && filteredNav.length > 0 && effectiveUser.role) {
      if (!canAccessTab(effectiveUser.role, activeTab)) {
        const fallback = (ALLOWED_TABS_BY_ROLE[effectiveUser.role] || ["dashboard"])[0] || "dashboard";
        setActiveTab(fallback);
        if (typeof window !== "undefined") {
          window.location.hash = `#/${fallback}`;
        }
      }
    }
  }, [activeTab, effectiveUser, isAuthenticated, filteredNav, accessDeniedRoute]);

  // Global keyboard shortcut ('/') to focus header Search bar
  useEffect(() => {
    if (!isAuthenticated) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable) {
        return;
      }
      e.preventDefault();
      headerSearchInputRef.current?.focus();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isAuthenticated]);

  const globalSearchResults = useMemo(
    () =>
      searchErpWorkspace(globalSearchQuery, {
        courses,
        batches,
        students,
        payments,
        expenses,
        notifications,
        users,
        logs,
        visibleNavItems: filteredNav.map((n) => ({ id: n.id, label: n.label })),
        canViewUsers,
        canViewAuditLogs
      }),
    [
      globalSearchQuery,
      courses,
      batches,
      students,
      payments,
      expenses,
      notifications,
      users,
      logs,
      filteredNav,
      canViewUsers,
      canViewAuditLogs
    ]
  );

  const unreadCount = notifications.filter((n) => !n.read).length;

  // --- 1. INITIALIZING AUTH & WORKSPACE ---
  if (!authReady || loading) {
    return (
      <div className="min-h-screen erp-network-bg font-sans flex flex-col justify-center items-center p-6 text-[var(--erp-text-secondary)]">
        <div className="w-full max-w-4xl erp-card p-6 sm:p-8 space-y-6">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <BugSpotterLogo size={36} />
              <div>
                <h2 className="text-base font-semibold text-erp-ink tracking-tight">Initializing Bug Spotter ERP</h2>
                <p className="text-xs text-erp-muted">Verifying session &amp; role clearances...</p>
              </div>
            </div>
            <div className="w-7 h-7 rounded-full border-2 border-[var(--erp-primary)] border-t-transparent animate-spin shrink-0" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 animate-pulse">
            <div className="h-20 rounded-[14px] bg-[var(--erp-primary-soft)] border border-[var(--erp-primary-soft-border)]" />
            <div className="h-20 rounded-[14px] bg-[var(--erp-primary-soft)] border border-[var(--erp-primary-soft-border)]" />
            <div className="h-20 rounded-[14px] bg-[var(--erp-primary-soft)] border border-[var(--erp-primary-soft-border)]" />
            <div className="h-20 rounded-[14px] bg-[var(--erp-primary-soft)] border border-[var(--erp-primary-soft-border)]" />
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 animate-pulse">
            <div className="lg:col-span-8 h-40 rounded-[14px] bg-[var(--erp-bg-subtle)] border border-[var(--erp-border)]" />
            <div className="lg:col-span-4 h-40 rounded-[14px] bg-[var(--erp-bg-subtle)] border border-[var(--erp-border)]" />
          </div>
        </div>
      </div>
    );
  }

  // --- 2. FIREBASE AUTH GATEWAY (Join as Trainer / Sign In / Register / Forgot Password) ---
  if (!firebaseUser || !currentUser) {
    if (authMode === "join-trainer") {
      return (
        <JoinTrainerPage
          inviteContext={joinInviteContext}
          onBackToSignIn={() => {
            setJoinInviteContext(null);
            setAuthMode("login");
            setAuthError("");
            setAuthNotice("");
            if (typeof window !== "undefined") {
              window.location.hash = "";
            }
          }}
          onSubmitted={handleTrainerSubmitted}
        />
      );
    }

    return (
      <div className="min-h-screen lg:grid lg:grid-cols-2 font-sans antialiased selection:bg-[#22d3ee] selection:text-[#07121f]">
        {/* LEFT PANEL: Navy-to-teal brand & governance showcase (hidden below 1024px) */}
        <div className="hidden lg:flex flex-col justify-between erp-login-brand-panel p-10 xl:p-14 relative overflow-hidden border-r border-[rgba(34,211,238,0.16)]">
          {/* Decorative network nodes SVG */}
          <svg
            className="pointer-events-none absolute inset-0 w-full h-full opacity-35"
            viewBox="0 0 700 820"
            fill="none"
            aria-hidden="true"
          >
            <path d="M90 120L240 210L410 150L590 250" stroke="#22d3ee" strokeOpacity="0.22" strokeWidth="1" />
            <path d="M160 660L330 560L540 640L640 480" stroke="#0ea5e9" strokeOpacity="0.22" strokeWidth="1" />
            <path d="M240 210L330 560" stroke="#22d3ee" strokeOpacity="0.12" strokeWidth="1" strokeDasharray="4 4" />
            <circle cx="90" cy="120" r="3" fill="#22d3ee" fillOpacity="0.45" />
            <circle cx="240" cy="210" r="3.5" fill="#67e8f9" fillOpacity="0.55" />
            <circle cx="410" cy="150" r="3" fill="#22d3ee" fillOpacity="0.45" />
            <circle cx="590" cy="250" r="4" fill="#0ea5e9" fillOpacity="0.5" />
            <circle cx="330" cy="560" r="3.5" fill="#22d3ee" fillOpacity="0.4" />
            <circle cx="540" cy="640" r="3" fill="#2dd4bf" fillOpacity="0.45" />
          </svg>

          {/* Top-left brand */}
          <div className="relative z-10 flex items-center gap-3">
            <BugSpotterLogo size={38} />
            <span className="text-lg font-semibold text-white tracking-tight">Bug Spotter ERP</span>
          </div>

          {/* Center headline, subtext & decorative glass overview mockup */}
          <div className="relative z-10 max-w-lg space-y-7 my-auto py-8">
            <div className="space-y-4">
              <h1 className="text-4xl xl:text-[42px] font-semibold leading-[1.15] tracking-tight">
                <span className="text-white block">Unified institute governance,</span>
                <span className="text-[#22d3ee] block">admissions and fee intelligence</span>
              </h1>
              <p className="text-sm text-slate-300 leading-relaxed max-w-md">
                Streamline operations, automate collections, and unlock institution-wide insights on one integrated platform.
              </p>
            </div>

            {/* Decorative Glass OVERVIEW Preview Card (abstract shapes only, no placeholder numbers) */}
            <div className="rounded-[16px] bg-[rgba(12,28,46,0.74)] backdrop-blur-md border border-[rgba(34,211,238,0.22)] shadow-[0_20px_50px_rgba(2,8,18,0.5)] p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-[rgba(34,211,238,0.12)] pb-2.5">
                <span className="text-[10px] font-semibold uppercase tracking-widest text-slate-400">
                  Overview
                </span>
                <div className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#22d3ee]/50" />
                  <span className="w-2 h-2 rounded-full bg-[#2dd4bf]/50" />
                  <span className="w-2 h-2 rounded-full bg-[#0ea5e9]/50" />
                </div>
              </div>

              <div className="grid grid-cols-12 gap-3">
                {/* Mini abstract sidebar */}
                <div className="col-span-3 space-y-2 border-r border-[rgba(34,211,238,0.10)] pr-2.5">
                  <div className="h-5 rounded-md bg-gradient-to-r from-[#22d3ee] to-[#0ea5e9] opacity-90" />
                  <div className="h-3.5 rounded bg-slate-700/50 w-5/6" />
                  <div className="h-3.5 rounded bg-slate-700/40 w-4/5" />
                  <div className="h-3.5 rounded bg-slate-700/35 w-full" />
                  <div className="h-3.5 rounded bg-slate-700/30 w-3/4" />
                </div>

                {/* Mini KPI tiles & 2 abstract charts */}
                <div className="col-span-9 space-y-3">
                  <div className="grid grid-cols-3 gap-2">
                    {[0, 1, 2].map((tile) => (
                      <div
                        key={tile}
                        className="rounded-[10px] bg-[rgba(15,32,50,0.85)] border border-[rgba(34,211,238,0.14)] p-2.5 space-y-2"
                      >
                        <div className="w-5 h-5 rounded-md bg-cyan-400/15 border border-cyan-400/25" />
                        <div className="h-2.5 w-10 rounded bg-slate-200/25" />
                        <div className="h-1.5 w-12 rounded bg-cyan-400/25" />
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-[10px] bg-[rgba(15,32,50,0.85)] border border-[rgba(34,211,238,0.14)] p-2.5 space-y-1.5">
                      <span className="text-[9px] font-medium text-slate-300 block">Intelligence</span>
                      <svg viewBox="0 0 140 52" className="w-full h-12" aria-hidden="true">
                        <defs>
                          <linearGradient id="loginPreviewArea" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.35" />
                            <stop offset="100%" stopColor="#22d3ee" stopOpacity="0" />
                          </linearGradient>
                        </defs>
                        <path
                          d="M4 42 C24 38, 36 22, 54 26 C72 30, 88 14, 108 18 C122 20, 130 8, 136 6 L136 50 L4 50 Z"
                          fill="url(#loginPreviewArea)"
                        />
                        <path
                          d="M4 42 C24 38, 36 22, 54 26 C72 30, 88 14, 108 18 C122 20, 130 8, 136 6"
                          stroke="#22d3ee"
                          strokeWidth="2"
                          fill="none"
                          strokeLinecap="round"
                        />
                      </svg>
                    </div>

                    <div className="rounded-[10px] bg-[rgba(15,32,50,0.85)] border border-[rgba(34,211,238,0.14)] p-2.5 space-y-1.5">
                      <span className="text-[9px] font-medium text-slate-300 block">Fee Collection</span>
                      <svg viewBox="0 0 140 52" className="w-full h-12" aria-hidden="true">
                        {[
                          { x: 10, h: 16 },
                          { x: 28, h: 24 },
                          { x: 46, h: 20 },
                          { x: 64, h: 32 },
                          { x: 82, h: 26 },
                          { x: 100, h: 38 },
                          { x: 118, h: 42 }
                        ].map((bar) => (
                          <rect
                            key={bar.x}
                            x={bar.x}
                            y={48 - bar.h}
                            width="11"
                            height={bar.h}
                            rx="3"
                            fill="#0ea5e9"
                            fillOpacity="0.82"
                          />
                        ))}
                      </svg>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Bottom capability badges */}
          <div className="relative z-10 flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-[rgba(15,32,50,0.72)] border border-[rgba(34,211,238,0.18)] text-[11px] font-medium text-slate-300">
              <ShieldCheck className="w-3.5 h-3.5 text-[#22d3ee]" />
              Secure sign-in
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-[rgba(15,32,50,0.72)] border border-[rgba(34,211,238,0.18)] text-[11px] font-medium text-slate-300">
              <Users className="w-3.5 h-3.5 text-[#2dd4bf]" />
              Role-based access
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-[rgba(15,32,50,0.72)] border border-[rgba(34,211,238,0.18)] text-[11px] font-medium text-slate-300">
              <FileCheck className="w-3.5 h-3.5 text-[#0ea5e9]" />
              Audit-logged actions
            </span>
          </div>
        </div>

        {/* RIGHT PANEL: Clean light workspace with centered white Auth Card */}
        <div className="bg-[#f1f5f9] flex flex-col justify-center items-center p-5 sm:p-8 lg:p-12 min-h-screen">
          {/* Mobile-only compact brand header (< 1024px) */}
          <div className="lg:hidden mb-6 inline-flex items-center gap-2.5 px-4 py-2 rounded-full bg-[#07121f] border border-[rgba(34,211,238,0.28)] shadow-md">
            <BugSpotterLogo size={26} />
            <span className="text-sm font-semibold text-white tracking-tight">Bug Spotter ERP</span>
          </div>

          <div className="w-full max-w-[440px] bg-white border border-slate-200/90 shadow-[0_24px_60px_rgba(7,18,31,0.10)] rounded-[16px] p-7 sm:p-9 space-y-5 text-slate-900">
            <div className="text-center space-y-2">
              <span className="inline-flex items-center px-3 py-1 rounded-full bg-cyan-50 border border-cyan-200/80 text-[10px] font-bold uppercase tracking-widest text-sky-700">
                {authMode === "login"
                  ? "Welcome Back"
                  : authMode === "register"
                  ? "Request Access"
                  : "Reset Password"}
              </span>
              <h2 className="text-2xl font-semibold text-slate-900 tracking-tight">
                {authMode === "login"
                  ? "Sign in to Workspace"
                  : authMode === "register"
                  ? "Request Workspace Access"
                  : "Reset Your Password"}
              </h2>
              <p className="text-xs text-slate-500 leading-relaxed">
                {authMode === "login"
                  ? "Enter your credentials to access your institute dashboard"
                  : authMode === "register"
                  ? "Submit your details and requested role for Super Admin approval"
                  : "Enter your registered email to receive a password reset link"}
              </p>
            </div>

            {sessionBannerMsg && (
              <div className="bg-amber-50 border border-amber-200 text-amber-900 text-xs rounded-[10px] p-3 flex gap-2 items-start leading-relaxed">
                <Clock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>{sessionBannerMsg}</span>
              </div>
            )}

            {authNotice && (
              <div className="bg-teal-50 border border-teal-200 text-teal-900 text-xs rounded-[10px] p-3 flex gap-2 items-start leading-relaxed font-medium">
                <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0 mt-0.5" />
                <span>{authNotice}</span>
              </div>
            )}

            {authError && (
              <div className="bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-[10px] p-3 flex gap-2 items-start leading-relaxed font-semibold">
                <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div>{authError}</div>
              </div>
            )}

            {/* LOGIN FORM */}
            {authMode === "login" && (
              <div className="space-y-4">
                <form onSubmit={handleEmailSignIn} className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700 block">
                      Work Email
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        required
                        autoComplete="email"
                        placeholder="you@bugspotter.in"
                        value={loginEmail}
                        onChange={(e) => setLoginEmail(e.target.value)}
                        className="w-full bg-slate-50/70 border border-slate-200 focus:bg-white focus:border-[#0ea5e9] focus:ring-3 focus:ring-[#22d3ee]/20 text-slate-900 placeholder:text-slate-400 rounded-[10px] pl-10 pr-3.5 py-2.5 text-sm outline-none transition-all"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700 block">
                      Password
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type={showLoginPassword ? "text" : "password"}
                        required
                        autoComplete="current-password"
                        placeholder="Enter your password"
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        className="w-full bg-slate-50/70 border border-slate-200 focus:bg-white focus:border-[#0ea5e9] focus:ring-3 focus:ring-[#22d3ee]/20 text-slate-900 placeholder:text-slate-400 rounded-[10px] pl-10 pr-10 py-2.5 text-sm outline-none transition-all"
                      />
                      <button
                        type="button"
                        onClick={() => setShowLoginPassword((prev) => !prev)}
                        aria-label={showLoginPassword ? "Hide password" : "Show password"}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
                      >
                        {showLoginPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-xs">
                    <label className="inline-flex items-center gap-2 text-slate-600 font-medium cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        className="w-4 h-4 rounded border-slate-300 text-[#0ea5e9] focus:ring-[#22d3ee]/30"
                      />
                      <span>Remember me</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setForgotEmail(loginEmail);
                        setAuthMode("forgot");
                        setAuthError("");
                        setAuthNotice("");
                      }}
                      className="text-[#0284c7] hover:text-[#0ea5e9] hover:underline font-semibold cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  </div>

                  <button
                    type="submit"
                    disabled={signingIn}
                    className="w-full erp-btn-primary disabled:opacity-50 font-semibold text-sm py-2.5 px-4 cursor-pointer flex items-center justify-center gap-2"
                  >
                    <span>{signingIn ? "Signing In..." : "Sign in"}</span>
                    {!signingIn && <ArrowRight className="w-4 h-4" />}
                  </button>
                </form>

                <div className="relative flex items-center py-0.5">
                  <div className="flex-grow border-t border-slate-200"></div>
                  <span className="shrink mx-3 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Or continue with
                  </span>
                  <div className="flex-grow border-t border-slate-200"></div>
                </div>

                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={signingIn}
                    onClick={handleGoogleSignIn}
                    className="w-full bg-white hover:bg-slate-50 border border-slate-200 disabled:opacity-50 text-slate-700 font-semibold text-xs py-2.5 px-4 rounded-[10px] transition-all duration-200 cursor-pointer flex items-center justify-center gap-2.5 shadow-2xs"
                  >
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M21.35 11.1H12v3.2h5.35c-.25 1.45-1.15 2.7-2.45 3.5v2.9h3.95c2.3-2.15 3.65-5.3 3.65-9.05 0-.6-.05-1.2-.15-1.75z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 22c3.3 0 6.05-1.1 8.05-2.95l-3.95-2.9c-1.1.75-2.5 1.2-4.1 1.2-3.15 0-5.8-2.1-6.75-4.95H1.2v3.05C3.2 19.4 7.3 22 12 22z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.25 12.4c-.25-.75-.4-1.55-.4-2.4s.15-1.65.4-2.4V4.55H1.2C.45 6.1 0 7.85 0 10s.45 3.9 1.2 5.45l4.05-3.05z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.65c1.8 0 3.4.6 4.65 1.85l3.5-3.5C18.05 1.15 15.3 0 12 0 7.3 0 3.2 2.6 1.2 6.55l4.05 3.05C6.2 6.75 8.85 4.65 12 4.65z"
                      />
                    </svg>
                    <span>Sign in with Google</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setJoinInviteContext(null);
                      setAuthMode("join-trainer");
                      setAuthError("");
                      setAuthNotice("");
                      if (typeof window !== "undefined") {
                        window.location.hash = "#/join-trainer";
                      }
                    }}
                    className="w-full bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 font-semibold text-xs py-2.5 px-4 rounded-[10px] transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <GraduationCap className="w-4 h-4 text-[#0284c7]" />
                    <span>Join as Trainer / Instructor</span>
                  </button>
                </div>

                <p className="text-center text-xs text-slate-500 pt-1">
                  Don&apos;t have an account?{" "}
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode("register");
                      setAuthError("");
                      setAuthNotice("");
                    }}
                    className="text-[#0284c7] hover:text-[#0ea5e9] font-semibold hover:underline cursor-pointer"
                  >
                    Request access
                  </button>
                </p>
              </div>
            )}

            {/* REGISTER FORM (Creates Pending account with Requested Role only) */}
            {authMode === "register" && (
              <form onSubmit={handleRegister} className="space-y-3.5">
                <div className="bg-slate-50 border border-slate-200 rounded-[10px] p-3 text-[11px] text-slate-600 flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-teal-600 shrink-0 mt-0.5" />
                  <span>
                    New accounts remain <strong className="text-slate-900">Pending</strong> with no workspace access until approved by the Super Admin.
                  </span>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 block">
                    Full Name
                  </label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      placeholder="e.g. Priya Sharma"
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      className="w-full bg-slate-50/70 border border-slate-200 focus:bg-white focus:border-[#0ea5e9] focus:ring-3 focus:ring-[#22d3ee]/20 text-slate-900 placeholder:text-slate-400 rounded-[10px] pl-9 pr-3 py-2 text-xs outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 block">
                    Work Email
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      placeholder="priya@example.com"
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      className="w-full bg-slate-50/70 border border-slate-200 focus:bg-white focus:border-[#0ea5e9] focus:ring-3 focus:ring-[#22d3ee]/20 text-slate-900 placeholder:text-slate-400 rounded-[10px] pl-9 pr-3 py-2 text-xs outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 block">
                    Requested role
                  </label>
                  <select
                    required
                    value={regRequestedRole}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (isRequestableRole(val)) {
                        setRegRequestedRole(val);
                      }
                    }}
                    className="w-full bg-slate-50/70 border border-slate-200 focus:bg-white focus:border-[#0ea5e9] focus:ring-3 focus:ring-[#22d3ee]/20 text-slate-900 rounded-[10px] px-3 py-2 text-xs outline-none"
                  >
                    {REQUESTABLE_ROLES.map((opt) => (
                      <option key={opt.value} value={opt.value} className="bg-white text-slate-900">
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-700 block">
                      Password
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type={showRegPassword ? "text" : "password"}
                        required
                        minLength={6}
                        autoComplete="new-password"
                        placeholder="Min 6 chars"
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        className="w-full bg-slate-50/70 border border-slate-200 focus:bg-white focus:border-[#0ea5e9] focus:ring-3 focus:ring-[#22d3ee]/20 text-slate-900 placeholder:text-slate-400 rounded-[10px] pl-9 pr-8 py-2 text-xs outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowRegPassword((prev) => !prev)}
                        aria-label={showRegPassword ? "Hide password" : "Show password"}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
                      >
                        {showRegPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-700 block">
                      Confirm Password
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type={showRegPassword ? "text" : "password"}
                        required
                        minLength={6}
                        autoComplete="new-password"
                        placeholder="Re-enter password"
                        value={regConfirmPassword}
                        onChange={(e) => setRegConfirmPassword(e.target.value)}
                        className="w-full bg-slate-50/70 border border-slate-200 focus:bg-white focus:border-[#0ea5e9] focus:ring-3 focus:ring-[#22d3ee]/20 text-slate-900 placeholder:text-slate-400 rounded-[10px] pl-9 pr-3 py-2 text-xs outline-none"
                      />
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={signingIn}
                  className="w-full erp-btn-primary disabled:opacity-50 font-semibold text-xs py-2.5 px-4 cursor-pointer flex items-center justify-center gap-2"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>{signingIn ? "Submitting Request..." : "Request Access"}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setJoinInviteContext(null);
                    setAuthMode("join-trainer");
                    setAuthError("");
                    setAuthNotice("");
                    if (typeof window !== "undefined") {
                      window.location.hash = "#/join-trainer";
                    }
                  }}
                  className="w-full bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 font-semibold text-xs py-2 px-4 rounded-[10px] transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  <GraduationCap className="w-4 h-4 text-[#0284c7]" />
                  <span>Applying as Faculty? Join as Trainer</span>
                </button>

                <p className="text-center text-xs text-slate-500 pt-1">
                  Already have an account?{" "}
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode("login");
                      setAuthError("");
                      setAuthNotice("");
                    }}
                    className="text-[#0284c7] hover:text-[#0ea5e9] font-semibold hover:underline cursor-pointer"
                  >
                    Sign in
                  </button>
                </p>
              </form>
            )}

            {/* FORGOT PASSWORD FORM */}
            {authMode === "forgot" && (
              <form onSubmit={handleForgotPassword} className="space-y-4">
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                    <KeyRound className="w-4 h-4 text-[#0284c7]" /> Password Recovery
                  </div>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Firebase Authentication will send a secure password reset link to your inbox.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 block">
                    Work Email
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      placeholder="you@bugspotter.in"
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                      className="w-full bg-slate-50/70 border border-slate-200 focus:bg-white focus:border-[#0ea5e9] focus:ring-3 focus:ring-[#22d3ee]/20 text-slate-900 placeholder:text-slate-400 rounded-[10px] pl-10 pr-3.5 py-2.5 text-sm outline-none"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={signingIn}
                  className="w-full erp-btn-primary disabled:opacity-50 font-semibold text-sm py-2.5 px-4 cursor-pointer"
                >
                  {signingIn ? "Sending Reset Link..." : "Send Password Reset Email"}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setAuthMode("login");
                    setAuthError("");
                    setAuthNotice("");
                  }}
                  className="w-full text-xs text-slate-500 hover:text-slate-900 font-semibold flex items-center justify-center gap-1.5 py-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Back to Sign In
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    );
  }

  // --- 3. ACCOUNT DISABLED SCREEN ---
  if (normalizeAccountStatus(currentUser.status) === "disabled") {
    return (
      <div className="min-h-screen erp-network-bg font-sans flex flex-col justify-center items-center p-4 sm:p-6 antialiased">
        <div className="w-full max-w-md erp-card p-6 sm:p-8 space-y-5 text-center">
          <div className="flex items-center justify-center gap-2 pb-2 border-b border-[var(--erp-border)]">
            <BugSpotterLogo size={26} />
            <span className="text-sm font-semibold text-erp-ink">Bug Spotter ERP</span>
          </div>
          <div className="mx-auto w-12 h-12 rounded-[14px] bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] text-[var(--erp-danger)] flex items-center justify-center">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg font-semibold text-erp-ink">Account Disabled</h2>
            <p className="text-xs text-erp-muted leading-relaxed">
              Signed in as <span className="font-mono text-erp-primary">{currentUser.email}</span>.
            </p>
            <p className="text-xs text-erp-muted leading-relaxed pt-1">
              Your BugSpotter account has been disabled by an administrator. Contact your Super Admin (
              <span className="text-erp-ink font-medium">{BOOTSTRAPPED_ADMIN_EMAIL}</span>) to restore access.
            </p>
          </div>

          <button
            type="button"
            onClick={() => handleLogout(false)}
            className="w-full erp-btn-secondary font-semibold text-xs py-2.5 px-4 inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
        </div>
      </div>
    );
  }

  // --- 3B. PENDING / REJECTED / UNASSIGNED SCREEN ---
  if (
    normalizeAccountStatus(currentUser.status) === "pending" ||
    normalizeAccountStatus(currentUser.status) === "rejected" ||
    !currentUser.role
  ) {
    return (
      <PendingApprovalScreen
        currentUser={currentUser}
        teacherProfile={teacherProfile}
        statusNotice={pendingStatusNotice}
        onRefreshStatus={handleRefreshPendingStatus}
        onSignOut={() => handleLogout(false)}
      />
    );
  }

  const activeRoleMeta = getRoleMeta(currentUser.role);
  const isTeacherUser = isTeacherRole(currentUser.role);

  // --- 4. AUTHENTICATED ERP DASHBOARD ---
  return (
    <div className="min-h-screen text-[var(--erp-text-secondary)] font-sans flex antialiased">
      {/* 2-MINUTE SESSION EXPIRY WARNING MODAL */}
      {showExpiryWarning && (
        <div className="fixed inset-0 erp-modal-backdrop z-50 flex items-center justify-center p-4">
          <div className="erp-card border-[var(--erp-warning-border)] max-w-md w-full p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-[var(--erp-warning-soft)] text-[var(--erp-warning)] rounded-[12px]">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-erp-ink">Session Expiring Soon</h3>
                <p className="text-xs text-erp-muted">Inactivity timeout policy</p>
              </div>
            </div>

            <p className="text-xs text-[var(--erp-text-secondary)] leading-relaxed">
              Your session will expire in{" "}
              <span className="font-mono font-bold text-[var(--erp-danger)] tabular-nums">
                {Math.floor(sessionTimeLeft / 60)}:{(sessionTimeLeft % 60).toString().padStart(2, "0")}
              </span>
              . Any unsaved form drafts are auto-saved and will be restored if you sign back in.
            </p>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => handleLogout(false)}
                className="px-4 py-2 text-xs font-semibold erp-btn-secondary cursor-pointer"
              >
                Sign out now
              </button>
              <button
                type="button"
                onClick={handleStaySignedIn}
                className="px-4 py-2 text-xs font-semibold erp-btn-primary cursor-pointer"
              >
                Stay signed in
              </button>
            </div>
          </div>
        </div>
      )}

      {/* LEFT NAV SIDEBAR (Desktop >= 1024px) */}
      <aside className="hidden lg:flex lg:flex-col w-64 erp-glass-sidebar shrink-0 sticky top-0 h-screen">
        {/* Top Brand Area in Sidebar */}
        <div className="h-16 px-5 flex items-center gap-3 border-b border-[var(--erp-border)] shrink-0">
          <BugSpotterLogo size={34} />
          <div className="min-w-0">
            <h1 className="text-base font-semibold text-erp-ink tracking-tight truncate">
              {settings?.instituteName || "Bug Spotter ERP"}
            </h1>
            <p className="text-[11px] text-erp-muted truncate">
              {isTeacherUser ? "Teacher & Cohort Portal" : "Institute ERP Suite"}
            </p>
          </div>
        </div>

        {/* Navigation Links */}
        <div className="flex-1 overflow-y-auto px-3.5 py-5 space-y-1.5">
          <nav className="space-y-1">
            {filteredNav.map((item) => {
              const isSelected = !globalSearchQuery.trim() && !accessDeniedRoute && activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => navigateToTab(item.id)}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-[12px] text-[13px] font-medium transition-all duration-200 cursor-pointer whitespace-nowrap ${
                    isSelected
                      ? "erp-sidebar-active font-semibold"
                      : "text-[var(--erp-text-secondary)] hover:text-erp-ink hover:bg-[var(--erp-bg-hover)]"
                  }`}
                >
                  <item.icon className={`w-4 h-4 shrink-0 ${isSelected ? "text-white" : "text-erp-muted"}`} />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Subtle Sidebar Footer */}
        <div className="border-t border-[var(--erp-border)] p-4 space-y-2 shrink-0">
          <div className="flex items-center justify-between gap-2 px-1">
            <span
              title={activeRoleMeta.summary}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[10px] font-semibold uppercase tracking-wider whitespace-nowrap ${activeRoleMeta.badgeClasses}`}
            >
              <ShieldCheck className="w-3 h-3 shrink-0" />
              <span>{activeRoleMeta.shortLabel}</span>
            </span>
          </div>
        </div>
      </aside>

      {/* MOBILE SIDEBAR MODAL OVERLAY (< 1024px) */}
      {sidebarOpen && (
        <div className="lg:hidden fixed inset-0 z-40 flex">
          <div className="fixed inset-0 erp-modal-backdrop" onClick={() => setSidebarOpen(false)}></div>
          <aside className="relative flex flex-col w-64 erp-glass-sidebar p-4 h-full space-y-5 overflow-y-auto z-10">
            <div className="flex justify-between items-center pb-3 border-b border-[var(--erp-border)]">
              <div className="flex items-center gap-2.5 min-w-0">
                <BugSpotterLogo size={30} />
                <span className="text-sm font-semibold text-erp-ink truncate">
                  {settings?.instituteName || "Bug Spotter ERP"}
                </span>
              </div>
              <button
                onClick={() => setSidebarOpen(false)}
                className="p-1.5 text-erp-muted hover:text-erp-ink rounded-lg hover:bg-[var(--erp-bg-hover)]"
                aria-label="Close navigation menu"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1 erp-subcard p-3">
              <span className="text-[11px] block text-erp-muted font-medium">Session expires in</span>
              <div className="text-xs font-mono font-semibold text-erp-primary tabular-nums">
                {Math.floor(sessionTimeLeft / 60)}:{(sessionTimeLeft % 60).toString().padStart(2, "0")} left
              </div>
            </div>

            <nav className="space-y-1 flex-1">
              {filteredNav.map((item) => {
                const isSelected = !globalSearchQuery.trim() && !accessDeniedRoute && activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      navigateToTab(item.id);
                      setSidebarOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-[12px] text-xs font-medium transition-all duration-200 whitespace-nowrap ${
                      isSelected
                        ? "erp-sidebar-active font-semibold"
                        : "text-[var(--erp-text-secondary)] hover:text-erp-ink hover:bg-[var(--erp-bg-hover)]"
                    }`}
                  >
                    <item.icon className={`w-4 h-4 shrink-0 ${isSelected ? "text-white" : "text-erp-muted"}`} />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </nav>

            <button
              type="button"
              onClick={() => handleLogout(false)}
              className="w-full flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-semibold erp-btn-secondary"
            >
              <LogOut className="w-4 h-4" />
              <span>Logout</span>
            </button>
          </aside>
        </div>
      )}

      {/* RIGHT WORKSPACE COLUMN */}
      <div className="flex-1 flex flex-col min-w-0">
        {restoredDraftBanner && (
          <div className="bg-[var(--erp-success-soft)] border-b border-[var(--erp-success-border)] text-[var(--erp-success-ink)] px-4 py-2 text-xs flex justify-between items-center font-medium">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[var(--erp-success)] shrink-0" />
              <span>{restoredDraftBanner}</span>
            </div>
            <button onClick={() => setRestoredDraftBanner("")} className="font-bold text-xs px-2">
              &times;
            </button>
          </div>
        )}

        {/* TOP BAR: Search left; Session Timer + Theme Toggle + Notification Bell + User Avatar/Name/Role + Outlined Logout right */}
        <header className="erp-glass-header bg-[var(--erp-bg-header)] backdrop-blur-none isolate sticky top-0 z-30 px-4 sm:px-6 lg:px-8 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <button
              onClick={() => setSidebarOpen(!sidebarOpen)}
              className="lg:hidden p-2 text-[var(--erp-text-secondary)] hover:text-erp-ink hover:bg-[var(--erp-bg-hover)] rounded-[10px] border border-[var(--erp-border)] transition-colors shrink-0"
              aria-label="Toggle navigation menu"
            >
              {sidebarOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>

            <div className="flex lg:hidden items-center gap-2 shrink-0">
              <BugSpotterLogo size={26} />
              <span className="text-sm font-semibold text-erp-ink hidden sm:inline whitespace-nowrap">
                {settings?.instituteName || "Bug Spotter ERP"}
              </span>
            </div>

            {/* Global Search Bar on left (Hidden for TEACHER isolation) */}
            {!isTeacherUser ? (
              <div className="w-full max-w-md">
                <div className="relative">
                  <Search className="w-4 h-4 text-erp-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    ref={headerSearchInputRef}
                    type="search"
                    value={globalSearchQuery}
                    onChange={(e) => setGlobalSearchQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape" && globalSearchQuery) {
                        setGlobalSearchQuery("");
                      }
                    }}
                    placeholder="Search courses, students, invoices..."
                    aria-label="Search"
                    className="w-full pl-9 pr-9 py-2 text-xs erp-input"
                  />
                  {globalSearchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setGlobalSearchQuery("");
                        headerSearchInputRef.current?.focus();
                      }}
                      aria-label="Clear search"
                      title="Clear search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-erp-muted hover:text-erp-ink rounded cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="hidden lg:block text-xs text-erp-muted font-medium">
                Teacher &amp; Cohort Portal
              </div>
            )}
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3.5 shrink-0">
            {/* Session Timer Pill */}
            <div className="hidden xl:flex items-center gap-2 border border-[var(--erp-border)] bg-[var(--erp-bg-subtle)] rounded-[10px] px-3 py-1.5 text-xs text-[var(--erp-text-secondary)]">
              <Clock
                className={`w-3.5 h-3.5 ${
                  sessionTimeLeft <= SESSION_WARNING_SECONDS ? "text-[var(--erp-danger)] animate-pulse" : "text-erp-primary"
                }`}
              />
              <span className="whitespace-nowrap">
                Session:{" "}
                <span
                  className={`font-mono text-xs tabular-nums ${
                    sessionTimeLeft <= SESSION_WARNING_SECONDS ? "text-[var(--erp-danger)] font-bold" : "text-erp-primary font-semibold"
                  }`}
                >
                  {Math.floor(sessionTimeLeft / 60)}:{(sessionTimeLeft % 60).toString().padStart(2, "0")}
                </span>
              </span>
            </div>

            {/* Dark / Light Theme Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDarkMode ? "Switch to light theme" : "Switch to dark theme"}
              title={isDarkMode ? "Switch to light theme" : "Switch to dark theme"}
              className="p-2 text-[var(--erp-text-secondary)] hover:text-erp-ink hover:bg-[var(--erp-bg-hover)] rounded-[10px] border border-[var(--erp-border)] transition-all duration-200 shrink-0 cursor-pointer"
            >
              {isDarkMode ? (
                <Sun className="w-4 h-4 text-[#fbbf24]" />
              ) : (
                <Moon className="w-4 h-4 text-[var(--erp-primary)]" />
              )}
            </button>

            {/* Notification Bell */}
            <div className="relative" ref={bellDropdownRef}>
              <button
                type="button"
                onClick={() => setBellDropdownOpen(!bellDropdownOpen)}
                aria-label="Notifications"
                className="p-2 text-[var(--erp-text-secondary)] hover:text-erp-ink hover:bg-[var(--erp-bg-hover)] rounded-[10px] border border-[var(--erp-border)] transition-all duration-200 relative shrink-0 cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 bg-[var(--erp-danger)] text-white font-mono text-[10px] font-bold min-w-4 h-4 px-1 rounded-full flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>

              {bellDropdownOpen && (
                <div className="absolute right-0 mt-3 w-80 sm:w-96 erp-dropdown bg-[var(--erp-bg-dropdown)] overflow-hidden z-40">
                  <div className="flex justify-between items-center px-4 pt-3.5 pb-2.5 border-b border-[var(--erp-border)] bg-[var(--erp-bg-dropdown)]">
                    <div>
                      <span className="text-xs font-semibold text-erp-ink block">
                        Alerts &amp; Notifications
                      </span>
                      <span className="text-[10px] text-erp-muted">
                        {unreadCount > 0 ? `${unreadCount} unread` : "All caught up"}
                      </span>
                    </div>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={handleMarkNotificationsRead}
                        className="text-[11px] text-erp-primary hover:underline font-semibold cursor-pointer"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>

                  <div className="space-y-2 max-h-64 overflow-y-auto px-3 py-2.5 bg-[var(--erp-bg-dropdown)]">
                    {notifications.length > 0 ? (
                      notifications.slice(0, 12).map((notif) => {
                        const actorStr = formatActorAttribution(notif.actorName, notif.actorRole);
                        const showLink = Boolean(notif.link?.tab && notif.link.tab !== activeTab);
                        return (
                          <div
                            key={notif.id}
                            className={`text-xs leading-relaxed p-2.5 rounded-[10px] border flex gap-2 items-start ${
                              !notif.read
                                ? "bg-[var(--erp-primary-soft)] border-[var(--erp-primary-soft-border)]"
                                : "bg-[var(--erp-bg-subtle)] border-[var(--erp-border)]"
                            }`}
                          >
                            <span
                              className={`w-2 h-2 rounded-full inline-block mt-1.5 shrink-0 ${
                                !notif.read
                                  ? notif.priority === "critical" || notif.type === "warning"
                                    ? "bg-[var(--erp-danger)]"
                                    : "bg-[var(--erp-primary)]"
                                  : "bg-[var(--erp-border-strong)]"
                              }`}
                            ></span>
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-erp-ink truncate">{notif.title}</span>
                                {notif.category && (
                                  <span className="text-[9px] px-1.5 py-0.5 rounded-full border border-[var(--erp-border)] bg-[var(--erp-bg-card)] text-[var(--erp-text-secondary)] font-semibold shrink-0">
                                    {notif.category}
                                  </span>
                                )}
                              </div>
                              <div className="text-[var(--erp-text-secondary)] text-[11px] font-sans line-clamp-2">
                                {notif.message}
                              </div>
                              <div className="flex items-center justify-between gap-2 pt-1 text-[10px] text-erp-muted">
                                <span className="truncate">{actorStr || formatTimestampReadable(notif.timestamp)}</span>
                                <div className="flex items-center gap-2 shrink-0">
                                  {showLink && (
                                    <button
                                      type="button"
                                      onClick={() => handleNavigateNotificationLink(notif.link!)}
                                      className="text-erp-primary font-semibold hover:underline cursor-pointer"
                                    >
                                      {formatNotificationLinkLabel(notif.link)}
                                    </button>
                                  )}
                                  {!notif.read ? (
                                    <button
                                      type="button"
                                      onClick={() => handleMarkSingleNotificationRead(notif)}
                                      className="text-erp-ink font-semibold hover:underline cursor-pointer"
                                    >
                                      Mark read
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => handleMarkSingleNotificationUnread(notif)}
                                      className="text-erp-muted font-semibold hover:text-erp-ink hover:underline cursor-pointer"
                                    >
                                      Mark unread
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })
                    ) : (
                      <p className="text-xs text-erp-muted py-4 text-center">No notifications right now.</p>
                    )}
                  </div>

                  <div className="px-4 py-2.5 border-t border-[var(--erp-border)] bg-[var(--erp-bg-dropdown)] flex items-center justify-between gap-2">
                    {canAccessTab(currentUser.role, "notifications") ? (
                      <button
                        type="button"
                        onClick={() => {
                          setBellDropdownOpen(false);
                          navigateToTab("notifications");
                        }}
                        className="erp-btn-secondary w-full py-1.5 text-xs font-semibold cursor-pointer"
                      >
                        Open Notification Center
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setBellDropdownOpen(false);
                          setBellModalTab("inbox");
                          setBellInboxModalOpen(true);
                        }}
                        className="erp-btn-secondary w-full py-1.5 text-xs font-semibold cursor-pointer"
                      >
                        Inbox &amp; Notification Preferences
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* User Avatar + Name + Role */}
            <div className="flex items-center gap-2.5 pl-1">
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#22d3ee] to-[#0ea5e9] text-white font-semibold text-xs flex items-center justify-center shrink-0 shadow-[0_0_12px_rgba(34,211,238,0.28)]">
                {(currentUser.name || "U").charAt(0).toUpperCase()}
              </div>
              <div className="hidden md:block text-left leading-tight">
                <div className="text-xs font-semibold text-erp-ink truncate max-w-[140px]">
                  {currentUser.name}
                </div>
                <div className="text-[11px] text-erp-muted truncate max-w-[140px]">
                  {activeRoleMeta.shortLabel}
                </div>
              </div>
            </div>

            {/* Outlined Rounded Logout Button */}
            <button
              type="button"
              onClick={() => handleLogout(false)}
              title="Log Out Now"
              aria-label="Log Out"
              className="px-3.5 py-1.5 text-[var(--erp-text-secondary)] hover:text-erp-ink hover:bg-[var(--erp-bg-hover)] hover:border-[var(--erp-border-strong)] rounded-[10px] transition-all duration-200 shrink-0 flex items-center gap-1.5 border border-[var(--erp-border-strong)] text-xs font-semibold cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </header>

        {/* MAIN PANEL VIEW CONTENT */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 overflow-y-auto max-w-full">
          {!isTeacherUser && globalSearchQuery.trim() ? (
            <GlobalSearchResults
              results={globalSearchResults}
              onClearSearch={() => setGlobalSearchQuery("")}
              onSelectQuerySuggestion={(q) => setGlobalSearchQuery(q)}
              onNavigateToTab={(tabId) => navigateToTab(tabId)}
              canExportModule={(mod) =>
                canUserExport(effectiveUser?.role) && isModuleAllowedForRole(effectiveUser?.role, mod)
              }
              onExportMatches={(mod, ids, title) =>
                openExportModal({
                  module: mod,
                  scope: "selected",
                  selectedIds: ids,
                  title
                })
              }
            />
          ) : accessDeniedRoute || !canAccessTab(currentUser.role, activeTab) ? (
            <div className="erp-card p-8 sm:p-12 max-w-xl mx-auto text-center space-y-5 my-8">
              <div className="mx-auto w-14 h-14 rounded-[16px] bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] text-[var(--erp-danger)] flex items-center justify-center">
                <ShieldAlert className="w-7 h-7" />
              </div>
              <div className="space-y-2">
                <h2 className="text-xl font-bold text-erp-ink">Access Denied</h2>
                <p className="text-xs text-erp-muted leading-relaxed">
                  You do not have permission to view{" "}
                  <span className="font-mono font-semibold text-erp-ink">
                    #/{accessDeniedRoute || activeTab}
                  </span>
                  .
                </p>
              </div>
              <div className="erp-subcard p-4 text-xs text-erp-muted space-y-1.5">
                <div>
                  Your role:{" "}
                  <span
                    className={`inline-block font-bold uppercase px-2 py-0.5 rounded border text-[10px] ${activeRoleMeta.badgeClasses}`}
                  >
                    {activeRoleMeta.label}
                  </span>
                </div>
                <div>
                  Required role(s):{" "}
                  <span className="font-mono font-semibold text-erp-ink">
                    {getRequiredRolesLabelForTab(accessDeniedRoute || activeTab)}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => navigateToTab("dashboard")}
                className="erp-btn-primary px-5 py-2.5 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" /> Return to Allowed Dashboard
              </button>
            </div>
          ) : isTeacherUser ? (
            <TeacherPortalView
              activeTab={activeTab}
              currentUser={currentUser}
              teacherProfile={teacherProfile}
              batches={batches}
              batchAssignments={batchAssignments}
              studentRoster={studentRoster}
              courseSyllabi={courseSyllabi}
              teacherPublicPolicy={teacherPublicPolicy}
              onNavigate={(tabId) => navigateToTab(tabId)}
            />
          ) : (
            <>
              {activeTab === "dashboard" && (
                <DashboardOverview
                  currentUser={currentUser}
                  courses={courses}
                  batches={batches}
                  students={students}
                  expenses={expenses}
                  payments={payments}
                  onTriggerReminders={handleTriggerReminders}
                  isScanningOverdues={scanningOverdues}
                  reminderStatus={reminderAlert}
                />
              )}

              {activeTab === "students" && (
                <StudentModule
                  currentUser={currentUser}
                  students={students}
                  courses={courses}
                  batches={batches}
                  payments={payments}
                  attendanceSummaries={attendanceSummaries}
                  settings={settings}
                  onAddStudent={handleAddStudent}
                  onUpdateStudent={handleUpdateStudent}
                  onDeleteStudent={handleDeleteStudent}
                  onBulkDeleteStudents={handleBulkDeleteStudents}
                  onDeleteDocumentRef={handleDeleteDocumentRef}
                  onSaveAttendanceSummary={handleSaveAttendanceSummary}
                  onBulkSaveAttendance={handleBulkSaveAttendance}
                  onNotify={(msg) => showToast(msg)}
                  canWrite={canCreate}
                  canDelete={canCreate}
                  draftUserEmail={currentUser.email}
                  onOpenExport={
                    canUserExport(effectiveUser?.role) && isModuleAllowedForRole(effectiveUser?.role, "students")
                      ? (opts) => openExportModal({ ...opts, module: "students", title: "Export Students List" })
                      : undefined
                  }
                />
              )}

              {activeTab === "courses" && (
                <CourseBatchModule
                  currentUser={currentUser}
                  courses={courses}
                  batches={batches}
                  facultyProfiles={facultyProfiles}
                  trainerAssignments={trainerAssignments}
                  trainerPayrolls={trainerPayrolls}
                  teachers={teachers}
                  teacherInvites={teacherInvites}
                  batchAssignments={batchAssignments}
                  users={users}
                  initialSubTab={courseBatchInitialSubTab}
                  initialFacultyTab={courseBatchInitialFacultyTab}
                  settings={settings}
                  onAddCourse={handleAddCourse}
                  onDeleteCourse={handleDeleteCourse}
                  onAddBatch={handleAddBatch}
                  onUpdateBatch={handleUpdateBatch}
                  onDeleteBatch={handleDeleteBatch}
                  onCreateFaculty={handleCreateFaculty}
                  onUpdateFaculty={handleUpdateFaculty}
                  onDeleteFaculty={handleDeleteFaculty}
                  onCreateAssignment={handleCreateAssignment}
                  onUpdateAssignment={handleUpdateAssignment}
                  onDeleteAssignment={handleDeleteAssignment}
                  onGeneratePayroll={handleGeneratePayroll}
                  onUpdatePayroll={handleUpdatePayroll}
                  onMarkPayrollPaid={handleMarkPayrollPaid}
                  onCreateTeacherInvite={handleCreateTeacherInvite}
                  onRevokeTeacherInvite={handleRevokeTeacherInvite}
                  onApproveTeacher={handleApproveTeacher}
                  onRejectTeacher={handleRejectTeacher}
                  onApproveAccessRequest={handleApproveAccessRequest}
                  onRejectAccessRequest={handleRejectAccessRequest}
                  onAssignTeacherBatches={handleAssignTeacherBatches}
                  onToggleTeacherActive={handleToggleTeacherActive}
                  onResetTeacherRole={handleResetTeacherRole}
                  onDeleteTeacher={handleDeleteTeacher}
                  onDeleteTeacherDocument={handleDeleteDocumentRef}
                  viewMode="courses"
                  canWrite={canCreate}
                  draftUserEmail={currentUser.email}
                  onOpenExport={
                    canUserExport(effectiveUser?.role)
                      ? (opts) => openExportModal(opts)
                      : undefined
                  }
                />
              )}

              {activeTab === "batches" && (
                <CourseBatchModule
                  currentUser={currentUser}
                  courses={courses}
                  batches={batches}
                  facultyProfiles={facultyProfiles}
                  trainerAssignments={trainerAssignments}
                  trainerPayrolls={trainerPayrolls}
                  teachers={teachers}
                  teacherInvites={teacherInvites}
                  batchAssignments={batchAssignments}
                  users={users}
                  initialSubTab={courseBatchInitialSubTab}
                  initialFacultyTab={courseBatchInitialFacultyTab}
                  settings={settings}
                  onAddCourse={handleAddCourse}
                  onDeleteCourse={handleDeleteCourse}
                  onAddBatch={handleAddBatch}
                  onUpdateBatch={handleUpdateBatch}
                  onDeleteBatch={handleDeleteBatch}
                  onCreateFaculty={handleCreateFaculty}
                  onUpdateFaculty={handleUpdateFaculty}
                  onDeleteFaculty={handleDeleteFaculty}
                  onCreateAssignment={handleCreateAssignment}
                  onUpdateAssignment={handleUpdateAssignment}
                  onDeleteAssignment={handleDeleteAssignment}
                  onGeneratePayroll={handleGeneratePayroll}
                  onUpdatePayroll={handleUpdatePayroll}
                  onMarkPayrollPaid={handleMarkPayrollPaid}
                  onCreateTeacherInvite={handleCreateTeacherInvite}
                  onRevokeTeacherInvite={handleRevokeTeacherInvite}
                  onApproveTeacher={handleApproveTeacher}
                  onRejectTeacher={handleRejectTeacher}
                  onApproveAccessRequest={handleApproveAccessRequest}
                  onRejectAccessRequest={handleRejectAccessRequest}
                  onAssignTeacherBatches={handleAssignTeacherBatches}
                  onToggleTeacherActive={handleToggleTeacherActive}
                  onResetTeacherRole={handleResetTeacherRole}
                  onDeleteTeacher={handleDeleteTeacher}
                  onDeleteTeacherDocument={handleDeleteDocumentRef}
                  viewMode="batches"
                  canWrite={canCreate}
                  draftUserEmail={currentUser.email}
                  onOpenExport={
                    canUserExport(effectiveUser?.role)
                      ? (opts) => openExportModal(opts)
                      : undefined
                  }
                />
              )}

              {activeTab === "fees" && (
                <ReceiptDeskModule
                  currentUser={currentUser}
                  students={students}
                  courses={courses}
                  batches={batches}
                  payments={payments}
                  onCollectPayment={handleCollectPayment}
                  instituteSettings={settings || {}}
                  canCollect={canCreate}
                  draftUserEmail={currentUser.email}
                  onOpenExport={
                    canUserExport(effectiveUser?.role) && isModuleAllowedForRole(effectiveUser?.role, "payments")
                      ? (opts) => openExportModal({ ...opts, module: "payments", title: "Export Payment Records" })
                      : undefined
                  }
                />
              )}

              {activeTab === "installments" && (
                <InstallmentsModule
                  students={students}
                  courses={courses}
                  onUpdateStudent={handleUpdateStudent}
                />
              )}

              {activeTab === "expenses" && (
                <ExpenseModule
                  currentUser={currentUser}
                  expenses={expenses}
                  onAddExpense={handleAddExpense}
                  onUpdateExpense={handleUpdateExpense}
                  onDeleteExpense={handleDeleteExpense}
                  canWrite={canCreate}
                  draftUserEmail={currentUser.email}
                  onOpenExport={
                    canUserExport(effectiveUser?.role) && isModuleAllowedForRole(effectiveUser?.role, "reports")
                      ? (opts) =>
                          openExportModal({ ...opts, module: "reports", title: "Export Expense & Financial Report" })
                      : undefined
                  }
                />
              )}

              {activeTab === "reports" && (
                <ReportsModule
                  courses={courses}
                  batches={batches}
                  students={students}
                  expenses={expenses}
                  payments={payments}
                  onOpenExport={
                    canUserExport(effectiveUser?.role) && isModuleAllowedForRole(effectiveUser?.role, "reports")
                      ? (opts) => openExportModal({ ...opts, module: "reports", title: "Export Financial Reports" })
                      : undefined
                  }
                />
              )}

              {activeTab === "exports" && canUserExport(effectiveUser?.role) && (
                <ExportCenterModule
                  currentUser={effectiveUser}
                  courses={courses}
                  batches={batches}
                  localDataSnapshot={exportDataSnapshot}
                  exportHistory={exportHistory}
                  isOfflineMode={false}
                  useClientExport={true}
                  authFetch={authFetch}
                  getOfflineDB={getOfflineDB}
                  saveOfflineDB={saveOfflineDB}
                  onRefreshHistory={reloadData}
                  onExportCompleted={handleExportCompleted}
                  onExportBackgroundStarted={handleExportBackgroundStarted}
                  onExportRedownloaded={(job, msg) => showToast(msg, job)}
                />
              )}

              {activeTab === "notifications" && (
                <NotificationsModule
                  currentUser={effectiveUser}
                  notifications={notifications}
                  rules={notificationRules}
                  templates={notificationTemplates}
                  preferences={notificationPreferences}
                  notificationLogs={notificationLogs}
                  settings={settings}
                  onTriggerReminders={handleTriggerReminders}
                  isScanningOverdues={scanningOverdues}
                  reminderStatus={reminderAlert}
                  currentTab={activeTab}
                  onMarkRead={handleMarkSingleNotificationRead}
                  onMarkUnread={handleMarkSingleNotificationUnread}
                  onMarkAllRead={handleMarkNotificationsRead}
                  onDeleteNotifications={handleDeleteNotifications}
                  onNavigateLink={handleNavigateNotificationLink}
                  onSavePreferences={handleSaveNotificationPreferences}
                  onSaveRule={handleSaveNotificationRule}
                  onSaveTemplate={handleSaveNotificationTemplate}
                  onSendTestNotification={handleSendTestNotification}
                  onTriggerDailyDigest={
                    isAdminOrSuperRole(effectiveUser?.role) ? handleTriggerAdminDailyDigest : undefined
                  }
                  onTriggerMonthlyDigest={
                    isSuperAdminRole(effectiveUser?.role) ? handleTriggerSuperAdminMonthlyDigest : undefined
                  }
                  onTriggerAnnualDigest={
                    isSuperAdminRole(effectiveUser?.role) ? handleTriggerSuperAdminAnnualDigest : undefined
                  }
                  users={users}
                  teachers={teachers}
                  students={students}
                  courses={courses}
                  batches={batches}
                  onSendManualBroadcast={
                    isAdminOrSuperRole(effectiveUser?.role) ? handleSendManualBroadcast : undefined
                  }
                  onRetryNotificationLog={
                    isAdminOrSuperRole(effectiveUser?.role) ? handleRetryNotificationLog : undefined
                  }
                  onFlushQueuedLogs={
                    isAdminOrSuperRole(effectiveUser?.role) ? handleFlushQueuedLogs : undefined
                  }
                  onExportDeliveryLogAudit={
                    isAdminOrSuperRole(effectiveUser?.role) ? handleExportDeliveryLogAudit : undefined
                  }
                  onOpenSettings={
                    canManageSettings ? () => navigateToTab("settings") : undefined
                  }
                  canManageRules={canManageSettings}
                  canTriggerScan={canCreate}
                  onOpenExport={
                    canUserExport(effectiveUser?.role) && isModuleAllowedForRole(effectiveUser?.role, "activity_logs")
                      ? (opts) =>
                          openExportModal({ ...opts, module: "activity_logs", title: "Export Activity & History Logs" })
                      : undefined
                  }
                />
              )}

              {activeTab === "users" && (
                <UsersModule
                  currentUser={effectiveUser}
                  users={users}
                  canManageUsers={canManageUsers}
                  onUpdateUserRoleOrStatus={handleUpdateUserRoleOrStatus}
                  onOpenExport={
                    canUserExport(effectiveUser?.role) && isModuleAllowedForRole(effectiveUser?.role, "users")
                      ? (opts) => openExportModal({ ...opts, module: "users", title: "Export Users Directory" })
                      : undefined
                  }
                />
              )}

              {activeTab === "audit-logs" && (
                <AuditLogsModule
                  logs={logs}
                  currentUser={effectiveUser}
                  batches={batches}
                  onRefreshWorkspace={reloadData}
                  onOpenExport={
                    canUserExport(effectiveUser?.role) && isModuleAllowedForRole(effectiveUser?.role, "audit_records")
                      ? (opts) => openExportModal({ ...opts, module: "audit_records", title: "Export System Audit Trail" })
                      : undefined
                  }
                />
              )}

              {activeTab === "settings" && settings && (
                <SettingsAuditModule
                  settings={settings}
                  logs={logs}
                  onUpdateSettings={handleUpdateSettings}
                  onResetDatabase={handleResetDatabase}
                  onMigrateStudentPhones={handleMigrateStudentPhones}
                  onOpenNotificationsCenter={
                    canAccessTab(currentUser.role, "notifications")
                      ? () => navigateToTab("notifications")
                      : undefined
                  }
                  canEditSettings={canManageSettings}
                  draftUserEmail={currentUser.email}
                  currentUser={effectiveUser}
                  batches={batches}
                  onRefreshWorkspace={reloadData}
                />
              )}

              {activeTab === "recycle-bin" && effectiveUser && canAccessRecycleBin(effectiveUser.role) && (
                <RecycleBinPanel
                  currentUser={effectiveUser}
                  batches={batches}
                  onRefreshWorkspace={reloadData}
                />
              )}

              {activeTab === "backup" && effectiveUser && canManageBackups(effectiveUser.role) && (
                <BackupRestorePanel
                  currentUser={effectiveUser}
                  onWorkspaceRestored={reloadData}
                />
              )}

              {activeTab.startsWith("teacher-") && isSuperAdminRole(effectiveUser?.role) && effectiveUser && (
                <TeacherPortalView
                  activeTab={activeTab}
                  currentUser={effectiveUser}
                  teacherProfile={teacherProfile}
                  batches={batches}
                  batchAssignments={batchAssignments}
                  studentRoster={studentRoster}
                  courseSyllabi={courseSyllabi}
                  teacherPublicPolicy={teacherPublicPolicy}
                  onNavigate={(tabId) => navigateToTab(tabId)}
                />
              )}

              {activeTab === "ai" && <AIAdvisorModule onFetchInsights={handleFetchInsights} />}
            </>
          )}
        </main>
      </div>

      {/* Role-Scoped Notification Inbox & Preferences Modal (for Teacher / Read-Only roles without sidebar item) */}
      {bellInboxModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 erp-modal-backdrop">
          <div className="erp-card w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-erp-border flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-[10px] bg-[var(--erp-primary-soft)] text-erp-primary">
                  <Bell className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-erp-ink">My Notifications &amp; Preferences</h3>
                  <p className="text-[11px] text-erp-muted">
                    Private alerts and channel controls for {currentUser.name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBellInboxModalOpen(false)}
                className="p-1.5 text-erp-muted hover:text-erp-ink rounded-[8px] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 pt-3 flex gap-2 border-b border-erp-border pb-3">
              <button
                type="button"
                onClick={() => setBellModalTab("inbox")}
                className={`px-3 py-1.5 rounded-[8px] text-xs font-semibold cursor-pointer ${
                  bellModalTab === "inbox"
                    ? "erp-sidebar-active"
                    : "text-erp-muted hover:text-erp-ink hover:bg-[var(--erp-bg-subtle)]"
                }`}
              >
                My Inbox ({notifications.length})
              </button>
              <button
                type="button"
                onClick={() => setBellModalTab("preferences")}
                className={`px-3 py-1.5 rounded-[8px] text-xs font-semibold cursor-pointer ${
                  bellModalTab === "preferences"
                    ? "erp-sidebar-active"
                    : "text-erp-muted hover:text-erp-ink hover:bg-[var(--erp-bg-subtle)]"
                }`}
              >
                Channel Preferences
              </button>
            </div>

            <div className="p-5 overflow-y-auto flex-1 space-y-4">
              {bellModalTab === "inbox" ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-1.5 text-[11px]">
                      {(["All", "Unread", ...NOTIFICATION_CATEGORIES] as const).map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setBellCategoryFilter(cat)}
                          className={`px-2 py-1 rounded-[8px] border font-semibold cursor-pointer ${
                            bellCategoryFilter === cat
                              ? "bg-[var(--erp-primary-soft)] text-erp-primary border-[var(--erp-primary-soft-border)]"
                              : "bg-[var(--erp-bg-subtle)] text-erp-muted border-erp-border"
                          }`}
                        >
                          {cat}
                        </button>
                      ))}
                    </div>

                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={handleMarkNotificationsRead}
                        className="erp-btn-secondary px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                      >
                        Mark all read ({unreadCount})
                      </button>
                    )}
                  </div>

                  <div className="space-y-2.5">
                    {notifications
                      .filter((n) => {
                        if (bellCategoryFilter === "Unread") return !n.read;
                        if (bellCategoryFilter !== "All") return (n.category || "System") === bellCategoryFilter;
                        return true;
                      })
                      .map((notif) => (
                        <div
                          key={notif.id}
                          className={`p-3 rounded-[10px] border text-xs space-y-1 ${
                            !notif.read
                              ? "bg-[var(--erp-primary-soft)] border-[var(--erp-primary-soft-border)]"
                              : "bg-[var(--erp-bg-subtle)] border-erp-border"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-erp-ink">{notif.title}</span>
                            <span className="text-[10px] font-mono text-erp-muted">
                              {formatTimestampReadable(notif.timestamp)}
                            </span>
                          </div>
                          <p className="text-erp-muted">{notif.message}</p>
                          <div className="flex items-center justify-between gap-2 pt-1 text-[10px]">
                            <span className="text-erp-muted">
                              {notif.category || "System"}
                              {notif.actorName ? ` · Changed by ${notif.actorName}` : ""}
                            </span>
                            <div className="flex items-center gap-2.5">
                              {notif.link?.tab && notif.link.tab !== activeTab && (
                                <button
                                  type="button"
                                  onClick={() => handleNavigateNotificationLink(notif.link!)}
                                  className="text-erp-primary font-semibold hover:underline cursor-pointer"
                                >
                                  {formatNotificationLinkLabel(notif.link)}
                                </button>
                              )}
                              {!notif.read ? (
                                <button
                                  type="button"
                                  onClick={() => handleMarkSingleNotificationRead(notif)}
                                  className="text-erp-primary font-semibold hover:underline cursor-pointer"
                                >
                                  Mark read
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleMarkSingleNotificationUnread(notif)}
                                  className="text-erp-muted font-semibold hover:text-erp-ink hover:underline cursor-pointer"
                                >
                                  Mark unread
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDeleteNotifications([notif])}
                                className="text-[var(--erp-danger-ink)] font-semibold hover:underline cursor-pointer"
                              >
                                {notif.recipientId?.startsWith("__BROADCAST_") &&
                                !isSuperAdminRole(effectiveUser?.role)
                                  ? "Dismiss"
                                  : "Delete"}
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}

                    {notifications.length === 0 && (
                      <p className="text-center text-xs text-erp-muted py-8">No notifications in your inbox.</p>
                    )}
                  </div>
                </>
              ) : (
                <NotificationPreferencesPanel
                  uid={currentUser.uid || currentUser.id}
                  preferences={notificationPreferences}
                  onSavePreferences={handleSaveNotificationPreferences}
                  compact
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Reusable Export Modal triggered from any module list */}
      {exportModalConfig && (
        <ExportModal
          isOpen={exportModalConfig.isOpen}
          onClose={() => setExportModalConfig(null)}
          title={exportModalConfig.title}
          initialModules={exportModalConfig.modules}
          initialScope={exportModalConfig.scope}
          initialFilters={exportModalConfig.filters}
          selectedIdsByModule={exportModalConfig.selectedIdsByModule}
          currentUser={effectiveUser}
          courses={courses}
          batches={batches}
          localDataSnapshot={exportDataSnapshot}
          isOfflineMode={false}
          useClientExport={true}
          authFetch={authFetch}
          getOfflineDB={getOfflineDB}
          saveOfflineDB={saveOfflineDB}
          onExportCompleted={handleExportCompleted}
          onExportBackgroundStarted={handleExportBackgroundStarted}
        />
      )}

      {/* Toast Notification */}
      {exportToast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-50 max-w-sm erp-dropdown p-4 flex items-start gap-3 ${
            exportToast.variant === "error"
              ? "border-[var(--erp-danger-border)]"
              : "border-[var(--erp-success-border)]"
          }`}
        >
          {exportToast.variant === "error" ? (
            <AlertTriangle className="w-4 h-4 text-[var(--erp-danger)] shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-[var(--erp-success)] shrink-0 mt-0.5" />
          )}
          <div className="text-xs flex-1 space-y-1.5">
            <div className="font-semibold text-erp-ink">{exportToast.message}</div>
          </div>
          <button
            type="button"
            onClick={() => setExportToast(null)}
            aria-label="Dismiss notification"
            className="text-erp-muted hover:text-erp-ink text-xs font-bold cursor-pointer"
          >
            &times;
          </button>
        </div>
      )}
    </div>
  );
}
