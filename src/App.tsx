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
  Sun,
  Moon,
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
  UserPlus,
  KeyRound,
  ArrowRightLeft,
  ShieldCheck,
  GraduationCap,
  BookOpen,
  CalendarCheck,
  ClipboardList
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
import { DEMO_ACCOUNTS, DEMO_MODE, DEMO_PASSWORD, type DemoAccountDescriptor } from "./config/demoConfig";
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
  isAdminOrSuperRole,
  isSuperAdminRole,
  isTeacherRole,
  ROLE_META,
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
  registerWithEmail,
  sendPasswordReset,
  signInWithEmail,
  signInWithGoogle
} from "./firebase";
import {
  bulkDeleteStudentsDocs,
  collectFeePaymentDoc,
  createBatchDoc,
  createCourseDoc,
  createExpenseDoc,
  createStudentDoc,
  deleteExpenseDoc,
  deleteStudentDoc,
  isDemoSeedingActive,
  loadErpWorkspace,
  logAuthAuditEvent,
  mapTeacherDocSnapshot,
  markAllNotificationsReadDocs,
  markNotificationReadDoc,
  migrateStudentPhonesDoc,
  recordExportHistoryDoc,
  resetWorkspaceDatabase,
  resolveOrCreateUserProfile,
  saveNotificationPreferencesDoc,
  saveNotificationRuleDoc,
  saveNotificationTemplateDoc,
  seedDemoAccountsIfNeeded,
  seedWorkspaceData,
  signInWithDemoAccount,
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
import { searchErpWorkspace } from "./utils/globalSearch";
import {
  DEFAULT_NOTIFICATION_RULES,
  DEFAULT_NOTIFICATION_TEMPLATES,
  NOTIFICATION_CATEGORIES,
  formatActorAttribution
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
  const [switchingDemoEmail, setSwitchingDemoEmail] = useState<string | null>(null);
  const [authMode, setAuthMode] = useState<"login" | "register" | "forgot" | "join-trainer">(() =>
    parseJoinTrainerHashParams() ? "join-trainer" : "login"
  );
  const [joinInviteContext, setJoinInviteContext] = useState<JoinTrainerInviteContext | null>(() =>
    parseJoinTrainerHashParams()
  );
  const [pendingStatusNotice, setPendingStatusNotice] = useState<string>("");
  const [authError, setAuthError] = useState<string>("");
  const [authNotice, setAuthNotice] = useState<string>("");
  const [demoSeedNotice, setDemoSeedNotice] = useState<string>("");
  const [asyncError, setAsyncError] = useState<Error | null>(null);

  // Email/Password Auth Form states
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  const [regName, setRegName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [regConfirmPassword, setRegConfirmPassword] = useState("");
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
  const [accessDeniedRoute, setAccessDeniedRoute] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [bellDropdownOpen, setBellDropdownOpen] = useState<boolean>(false);
  const [bellInboxModalOpen, setBellInboxModalOpen] = useState<boolean>(false);
  const [bellModalTab, setBellModalTab] = useState<"inbox" | "preferences">("inbox");
  const [bellCategoryFilter, setBellCategoryFilter] = useState<string>("All");
  const [reminderAlert, setReminderAlert] = useState<string>("");
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(false);
  const [isDarkMode, setIsDarkMode] = useState<boolean>(false);
  const [restoredDraftBanner, setRestoredDraftBanner] = useState<string>("");
  const [globalSearchQuery, setGlobalSearchQuery] = useState<string>("");
  const headerSearchInputRef = useRef<HTMLInputElement | null>(null);
  const [exportToast, setExportToast] = useState<{ message: string; job?: ExportHistoryRecord } | null>(null);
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
  const demoSeedAttemptedRef = useRef<boolean>(false);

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

  const navigateToTab = useCallback(
    (tabId: string) => {
      setGlobalSearchQuery("");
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
    setNotificationRules(ws.notificationRules?.length ? ws.notificationRules : DEFAULT_NOTIFICATION_RULES);
    setNotificationTemplates(
      ws.notificationTemplates?.length ? ws.notificationTemplates : DEFAULT_NOTIFICATION_TEMPLATES
    );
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
      if (profile.status !== "active") return;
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
      if (isDemoSeedingActive() || isTrainerSignupActive()) {
        return;
      }

      if (!fbUser) {
        if (DEMO_MODE && !demoSeedAttemptedRef.current) {
          demoSeedAttemptedRef.current = true;
          setLoading(true);
          try {
            const seedResult = await seedDemoAccountsIfNeeded();
            if (seedResult.emailPasswordDisabled) {
              setDemoSeedNotice(
                "Enable Email/Password in Firebase Console (Authentication -> Sign-in method) to use demo login accounts or email sign-in."
              );
            }
          } catch {
            // ignore seeding failures; login screen stays usable
          }
        }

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

        if (profile.status === "pending" || profile.status === "rejected") {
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
        } else if (profile.status === "active") {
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
    if (!currentUser || currentUser.status !== "active") return;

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
    if (regPassword.length < 6) {
      setAuthError("Weak password: please choose at least 6 characters.");
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setAuthError("Passwords do not match. Please re-enter and confirm your password.");
      return;
    }

    setSigningIn(true);
    pendingAuthActionRef.current = "register";
    pendingRegisterNameRef.current = trimmedName;
    try {
      await registerWithEmail(trimmedName, trimmedEmail, regPassword);
      setRegName("");
      setRegEmail("");
      setRegPassword("");
      setRegConfirmPassword("");
    } catch (err) {
      pendingAuthActionRef.current = null;
      pendingRegisterNameRef.current = "";
      const mapped = mapFirebaseAuthError(err);
      if (mapped) setAuthError(mapped);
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

  const handleTrainerSubmitted = async (uid: string, warnings: string[]) => {
    const fbUser = auth.currentUser;
    if (!fbUser) return;
    setLoading(true);
    try {
      const { user: profile } = await resolveOrCreateUserProfile(fbUser, {
        updateLastLogin: false
      });
      const tSnap = await getDoc(doc(db, "teachers", uid));
      setTeacherProfile(tSnap.exists() ? mapTeacherDocSnapshot(tSnap.id, tSnap.data()) : null);
      setFirebaseUser(fbUser);
      setCurrentUser(profile);
      setPendingStatusNotice(
        warnings.length > 0
          ? `Application submitted. Note: ${warnings.join(" ")}`
          : "Trainer application submitted successfully. An administrator will review and assign your batches."
      );
      if (typeof window !== "undefined") {
        window.location.hash = "#/pending-approval";
      }
    } finally {
      setLoading(false);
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

      if (updatedProfile.status === "active") {
        applySignInSessionSetup(updatedProfile);
        await logAuthAuditEvent(updatedProfile, "login");
        await reloadDataForUser(updatedProfile);
      } else if (updatedProfile.status === "pending") {
        setPendingStatusNotice("Status checked: Your trainer application is still pending administrator review.");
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

  const handleDemoSwitch = async (account: DemoAccountDescriptor) => {
    if (!DEMO_MODE) return;
    setAuthError("");
    setAuthNotice("");
    setSwitchingDemoEmail(account.email);
    pendingAuthActionRef.current = "login";
    try {
      await signInWithDemoAccount(account);
    } catch (err) {
      pendingAuthActionRef.current = null;
      const mapped = mapFirebaseAuthError(err);
      if (mapped) setAuthError(mapped);
    } finally {
      setSwitchingDemoEmail(null);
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

      if (userSnapshot && userSnapshot.status === "active") {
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
    authReady && firebaseUser && currentUser && currentUser.status === "active"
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
    if (!currentUser || !isAdminOrSuperRole(currentUser.role)) {
      throw new Error("Only Admin or Super Admin can approve trainers.");
    }
    await approveTeacherApplicationAction(currentUser, teacher, {
      ...options,
      batches,
      notificationContext: staffNotificationContext
    });
    await reloadData();
  };

  const handleRejectTeacher = async (teacher: TeacherProfile, rejectionReason: string) => {
    if (!currentUser || !isAdminOrSuperRole(currentUser.role)) {
      throw new Error("Only Admin or Super Admin can reject trainers.");
    }
    await rejectTeacherApplicationAction(
      currentUser,
      teacher,
      rejectionReason,
      staffNotificationContext
    );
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
    if (!currentUser || !isAdminOrSuperRole(currentUser.role)) {
      throw new Error("Only Admin or Super Admin can activate or deactivate trainers.");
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
    if (!currentUser || !canCreate) return;
    try {
      const remindersCount = await triggerInstallmentRemindersDocs(
        currentUser,
        students,
        notifications,
        staffNotificationContext
      );
      await reloadData();
      if (remindersCount > 0) {
        setReminderAlert(
          `Scanned active student schedules. Dispatched ${remindersCount} upcoming (T-3 days) / overdue fee reminder alert(s).`
        );
      } else {
        setReminderAlert("Scanned active student schedules: All upcoming and overdue reminders are already up to date.");
      }
      setTimeout(() => setReminderAlert(""), 4500);
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const handleMarkNotificationsRead = async () => {
    if (!currentUser) return;
    try {
      await markAllNotificationsReadDocs(currentUser, notifications);
      await reloadData();
      setBellDropdownOpen(false);
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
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
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const handleNavigateNotificationLink = (link: NonNullable<Notification["link"]>) => {
    setBellDropdownOpen(false);
    setBellInboxModalOpen(false);
    if (link.tab) {
      navigateToTab(link.tab);
    }
  };

  const handleSaveNotificationPreferences = async (prefs: NotificationPreference) => {
    if (!currentUser) return;
    const saved = await saveNotificationPreferencesDoc(currentUser, prefs);
    setNotificationPreferences(saved);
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
      settings,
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

  const showToast = useCallback((message: string, job?: ExportHistoryRecord) => {
    setExportToast({ message, job });
  }, []);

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
    if (isAuthenticated && effectiveUser && !accessDeniedRoute && filteredNav.length > 0) {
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
      <div className="min-h-screen bg-erp-page flex flex-col justify-center items-center p-6 space-y-4 font-sans text-erp-muted transition-colors duration-200">
        <div className="w-12 h-12 rounded-full border-4 border-[var(--erp-primary)] border-t-transparent animate-spin"></div>
        <div className="text-center space-y-1">
          <h2 className="text-base font-bold text-erp-ink tracking-tight">Initializing BugSpotter ERP</h2>
          <p className="text-xs text-erp-muted">Verifying cloud session &amp; role clearances...</p>
        </div>
      </div>
    );
  }

  // --- 2. FIREBASE AUTH GATEWAY (Join as Trainer / Sign In / Register / Forgot Password + Demo Switcher) ---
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
      <div className="min-h-screen bg-[#0F172A] font-sans flex flex-col justify-center items-center p-4 sm:p-6 antialiased selection:bg-[#6366F1] selection:text-white relative overflow-hidden">
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute -top-28 -right-24 w-96 h-96 rounded-full bg-[#3730A3]/25 blur-3xl"></div>
          <div className="absolute -bottom-28 -left-24 w-96 h-96 rounded-full bg-[#22D3EE]/12 blur-3xl"></div>
        </div>

        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 gap-5 relative z-10 items-start">
          {/* Primary Authentication Card */}
          <div
            className={`${
              DEMO_MODE ? "lg:col-span-6" : "lg:col-span-8 lg:col-start-3"
            } bg-[#1E293B] border border-[#334155] shadow-[0_20px_50px_rgba(2,6,23,0.55)] rounded-[16px] p-6 sm:p-8 space-y-5`}
          >
            <div className="text-center space-y-2">
              <div className="mx-auto w-12 h-12 rounded-[14px] bg-gradient-to-br from-[#3730A3] to-[#6366F1] flex items-center justify-center shadow-lg text-2xl">
                🐞
              </div>
              <div>
                <h1 className="text-xl font-bold text-[#F1F5F9] tracking-tight">BugSpotter ERP</h1>
                <p className="text-xs text-[#94A3B8] font-medium mt-0.5">
                  Role-Based Institute Finance &amp; Operations Portal
                </p>
              </div>
            </div>

            {/* Mode Switcher Tabs (Sign In / Register) */}
            {authMode !== "forgot" && (
              <div className="grid grid-cols-2 gap-1 bg-[#0F172A] p-1 rounded-[10px] border border-[#334155]">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode("login");
                    setAuthError("");
                    setAuthNotice("");
                  }}
                  className={`py-2 text-xs font-semibold rounded-[8px] transition-all cursor-pointer ${
                    authMode === "login"
                      ? "bg-gradient-to-r from-[#3730A3] to-[#6366F1] text-white shadow-sm"
                      : "text-[#94A3B8] hover:text-[#F1F5F9]"
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode("register");
                    setAuthError("");
                    setAuthNotice("");
                  }}
                  className={`py-2 text-xs font-semibold rounded-[8px] transition-all cursor-pointer ${
                    authMode === "register"
                      ? "bg-gradient-to-r from-[#3730A3] to-[#6366F1] text-white shadow-sm"
                      : "text-[#94A3B8] hover:text-[#F1F5F9]"
                  }`}
                >
                  Register
                </button>
              </div>
            )}

            {sessionBannerMsg && (
              <div className="bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs rounded-[10px] p-3 flex gap-2 items-start leading-relaxed">
                <Clock className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
                <span>{sessionBannerMsg}</span>
              </div>
            )}

            {demoSeedNotice && (
              <div className="bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs rounded-[10px] p-3 flex gap-2 items-start leading-relaxed">
                <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
                <span>{demoSeedNotice}</span>
              </div>
            )}

            {authNotice && (
              <div className="bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 text-xs rounded-[10px] p-3 flex gap-2 items-start leading-relaxed font-medium">
                <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5" />
                <span>{authNotice}</span>
              </div>
            )}

            {authError && (
              <div className="bg-rose-500/10 border border-rose-500/35 text-rose-200 text-xs rounded-[10px] p-3 flex gap-2 items-start leading-relaxed font-semibold">
                <ShieldAlert className="w-4 h-4 text-[#F43F5E] shrink-0 mt-0.5" />
                <div>{authError}</div>
              </div>
            )}

            {/* LOGIN FORM */}
            {authMode === "login" && (
              <div className="space-y-4">
                <form onSubmit={handleEmailSignIn} className="space-y-3.5">
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-semibold text-[#CBD5E1] uppercase tracking-wider block">
                      Email Address
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        required
                        autoComplete="email"
                        placeholder="you@bugspotter.in"
                        value={loginEmail}
                        onChange={(e) => setLoginEmail(e.target.value)}
                        className="w-full bg-[#0F172A] border border-[#334155] focus:border-[#8B5CF6] text-[#F1F5F9] placeholder:text-[#64748B] rounded-[10px] pl-9 pr-3 py-2.5 text-xs outline-none transition-colors"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex justify-between items-center">
                      <label className="text-[11px] font-semibold text-[#CBD5E1] uppercase tracking-wider">
                        Password
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setForgotEmail(loginEmail);
                          setAuthMode("forgot");
                          setAuthError("");
                          setAuthNotice("");
                        }}
                        className="text-[11px] text-[#22D3EE] hover:underline font-medium cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    </div>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type={showLoginPassword ? "text" : "password"}
                        required
                        autoComplete="current-password"
                        placeholder="Enter your password"
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        className="w-full bg-[#0F172A] border border-[#334155] focus:border-[#8B5CF6] text-[#F1F5F9] placeholder:text-[#64748B] rounded-[10px] pl-9 pr-9 py-2.5 text-xs outline-none transition-colors"
                      />
                      <button
                        type="button"
                        onClick={() => setShowLoginPassword((prev) => !prev)}
                        aria-label={showLoginPassword ? "Hide password" : "Show password"}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#CBD5E1] p-1"
                      >
                        {showLoginPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={signingIn || Boolean(switchingDemoEmail)}
                    className="w-full bg-gradient-to-r from-[#3730A3] to-[#6366F1] hover:brightness-110 disabled:opacity-50 text-white font-semibold text-xs py-2.5 px-4 rounded-[10px] transition-all duration-200 shadow-lg cursor-pointer"
                  >
                    {signingIn ? "Signing In..." : "Sign In with Email"}
                  </button>
                </form>

                <div className="relative flex items-center py-1">
                  <div className="flex-grow border-t border-[#334155]"></div>
                  <span className="shrink mx-3 text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                    Or continue with
                  </span>
                  <div className="flex-grow border-t border-[#334155]"></div>
                </div>

                <button
                  type="button"
                  disabled={signingIn || Boolean(switchingDemoEmail)}
                  onClick={handleGoogleSignIn}
                  className="w-full bg-[#0F172A] hover:bg-[#283548] border border-[#334155] disabled:opacity-50 text-[#F1F5F9] font-semibold text-xs py-2.5 px-4 rounded-[10px] transition-all duration-200 cursor-pointer flex items-center justify-center gap-2.5"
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
                  className="w-full bg-[#0F172A] hover:bg-[#1E293B] border border-[#334155] text-[#CBD5E1] hover:text-white font-semibold text-xs py-2.5 px-4 rounded-[10px] transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  <GraduationCap className="w-4 h-4 text-[#22D3EE]" />
                  <span>Join as Trainer / Instructor</span>
                </button>
              </div>
            )}

            {/* REGISTER FORM (Always assigns CONTRIBUTOR) */}
            {authMode === "register" && (
              <form onSubmit={handleRegister} className="space-y-3.5">
                <div className="bg-[#0F172A] border border-[#334155] rounded-[10px] p-3 text-[11px] text-[#94A3B8] flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#34D399] shrink-0 mt-0.5" />
                  <span>
                    New accounts automatically start with the <strong className="text-[#F1F5F9]">CONTRIBUTOR</strong> role. Only a Super Admin can change roles later.
                  </span>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-semibold text-[#CBD5E1] uppercase tracking-wider block">
                    Full Name
                  </label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      placeholder="e.g. Priya Sharma"
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      className="w-full bg-[#0F172A] border border-[#334155] focus:border-[#8B5CF6] text-[#F1F5F9] placeholder:text-[#64748B] rounded-[10px] pl-9 pr-3 py-2.5 text-xs outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-semibold text-[#CBD5E1] uppercase tracking-wider block">
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      placeholder="priya@example.com"
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      className="w-full bg-[#0F172A] border border-[#334155] focus:border-[#8B5CF6] text-[#F1F5F9] placeholder:text-[#64748B] rounded-[10px] pl-9 pr-3 py-2.5 text-xs outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-semibold text-[#CBD5E1] uppercase tracking-wider block">
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type={showRegPassword ? "text" : "password"}
                      required
                      minLength={6}
                      autoComplete="new-password"
                      placeholder="Minimum 6 characters"
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      className="w-full bg-[#0F172A] border border-[#334155] focus:border-[#8B5CF6] text-[#F1F5F9] placeholder:text-[#64748B] rounded-[10px] pl-9 pr-9 py-2.5 text-xs outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowRegPassword((prev) => !prev)}
                      aria-label={showRegPassword ? "Hide password" : "Show password"}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#CBD5E1] p-1"
                    >
                      {showRegPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-semibold text-[#CBD5E1] uppercase tracking-wider block">
                    Confirm Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type={showRegPassword ? "text" : "password"}
                      required
                      minLength={6}
                      autoComplete="new-password"
                      placeholder="Re-enter your password"
                      value={regConfirmPassword}
                      onChange={(e) => setRegConfirmPassword(e.target.value)}
                      className="w-full bg-[#0F172A] border border-[#334155] focus:border-[#8B5CF6] text-[#F1F5F9] placeholder:text-[#64748B] rounded-[10px] pl-9 pr-3 py-2.5 text-xs outline-none"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={signingIn || Boolean(switchingDemoEmail)}
                  className="w-full bg-gradient-to-r from-[#3730A3] to-[#6366F1] hover:brightness-110 disabled:opacity-50 text-white font-semibold text-xs py-2.5 px-4 rounded-[10px] transition-all duration-200 shadow-lg cursor-pointer flex items-center justify-center gap-2"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>{signingIn ? "Creating Account..." : "Create Account"}</span>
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
                  className="w-full bg-[#0F172A] hover:bg-[#1E293B] border border-[#334155] text-[#CBD5E1] hover:text-white font-semibold text-xs py-2 px-4 rounded-[10px] transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  <GraduationCap className="w-4 h-4 text-[#22D3EE]" />
                  <span>Applying as Faculty? Join as Trainer</span>
                </button>
              </form>
            )}

            {/* FORGOT PASSWORD FORM */}
            {authMode === "forgot" && (
              <form onSubmit={handleForgotPassword} className="space-y-4">
                <div className="space-y-1">
                  <h2 className="text-sm font-bold text-[#F1F5F9] flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-[#22D3EE]" /> Reset Your Password
                  </h2>
                  <p className="text-xs text-[#94A3B8] leading-relaxed">
                    Enter your registered email address and Firebase Authentication will send you a password reset link.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-semibold text-[#CBD5E1] uppercase tracking-wider block">
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      placeholder="you@bugspotter.in"
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                      className="w-full bg-[#0F172A] border border-[#334155] focus:border-[#8B5CF6] text-[#F1F5F9] placeholder:text-[#64748B] rounded-[10px] pl-9 pr-3 py-2.5 text-xs outline-none"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={signingIn}
                  className="w-full bg-gradient-to-r from-[#3730A3] to-[#6366F1] hover:brightness-110 disabled:opacity-50 text-white font-semibold text-xs py-2.5 px-4 rounded-[10px] transition-all cursor-pointer"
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
                  className="w-full text-xs text-[#94A3B8] hover:text-[#F1F5F9] font-medium flex items-center justify-center gap-1.5 py-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Back to Sign In
                </button>
              </form>
            )}
          </div>

          {/* DEMO-ONLY SAVED & ORGANIZATION ACCOUNTS SWITCHER */}
          {DEMO_MODE && (
            <div className="lg:col-span-6 bg-[#1E293B] border border-[#334155] shadow-[0_20px_50px_rgba(2,6,23,0.55)] rounded-[16px] p-6 space-y-4">
              <div className="flex items-start justify-between gap-3 border-b border-[#334155] pb-4">
                <div>
                  <h2 className="text-sm font-bold text-[#F1F5F9]">Saved &amp; organization accounts</h2>
                  <p className="text-xs text-[#94A3B8] mt-0.5">
                    Demo quick-switch using Firebase Auth (password:{" "}
                    <code className="font-mono text-[#22D3EE]">{DEMO_PASSWORD}</code>)
                  </p>
                </div>
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-1 rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/30 shrink-0">
                  DEMO_MODE
                </span>
              </div>

              <div className="space-y-3">
                {DEMO_ACCOUNTS.map((acc) => {
                  const meta = ROLE_META[acc.role];
                  const isBusy = switchingDemoEmail === acc.email;
                  return (
                    <div
                      key={acc.email}
                      className="bg-[#0F172A] border border-[#334155] rounded-[12px] p-3.5 flex items-center justify-between gap-3 hover:border-[#6366F1]/60 transition-colors"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold text-[#F1F5F9]">{acc.name}</span>
                          <span
                            className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border ${
                              acc.role === "SUPER_ADMIN"
                                ? "bg-rose-500/15 text-rose-300 border-rose-500/30"
                                : acc.role === "ADMIN"
                                ? "bg-indigo-500/15 text-indigo-300 border-indigo-500/30"
                                : acc.role === "CONTRIBUTOR"
                                ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                                : "bg-cyan-500/15 text-cyan-300 border-cyan-500/30"
                            }`}
                          >
                            {meta.label}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-[#94A3B8] truncate">{acc.email}</div>
                        <p className="text-[11px] text-[#64748B] leading-snug">{acc.description}</p>
                      </div>

                      <button
                        type="button"
                        disabled={signingIn || Boolean(switchingDemoEmail)}
                        onClick={() => handleDemoSwitch(acc)}
                        className="shrink-0 bg-[#3730A3] hover:bg-[#4F46E5] disabled:opacity-50 text-white text-xs font-semibold px-3 py-2 rounded-[10px] inline-flex items-center gap-1.5 transition-all cursor-pointer"
                      >
                        <ArrowRightLeft className="w-3.5 h-3.5" />
                        <span>{isBusy ? "Switching..." : "Switch"}</span>
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="text-[11px] text-[#64748B] border-t border-[#334155] pt-3 leading-relaxed">
                Toggle <code className="text-[#94A3B8]">DEMO_MODE = false</code> in{" "}
                <code className="text-[#94A3B8]">src/config/demoConfig.ts</code> and remove the demo seeding block in{" "}
                <code className="text-[#94A3B8]">firestore.rules</code> before production launch.
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // --- 3. ACCOUNT DISABLED SCREEN ---
  if (currentUser.status === "disabled") {
    return (
      <div className="min-h-screen bg-[#0F172A] font-sans flex flex-col justify-center items-center p-4 sm:p-6 antialiased">
        <div className="w-full max-w-md bg-[#1E293B] border border-[#334155] shadow-2xl rounded-[16px] p-6 sm:p-8 space-y-5 text-center">
          <div className="mx-auto w-12 h-12 rounded-[14px] bg-rose-500/15 border border-rose-500/30 text-[#F43F5E] flex items-center justify-center">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg font-bold text-[#F1F5F9]">Account Disabled</h2>
            <p className="text-xs text-[#94A3B8] leading-relaxed">
              Signed in as <span className="font-mono text-[#22D3EE]">{currentUser.email}</span>.
            </p>
            <p className="text-xs text-[#94A3B8] leading-relaxed pt-1">
              Your BugSpotter account has been disabled by an administrator. Contact your Super Admin (
              <span className="text-[#F1F5F9]">{BOOTSTRAPPED_ADMIN_EMAIL}</span>) to restore access.
            </p>
          </div>

          <button
            type="button"
            onClick={() => handleLogout(false)}
            className="w-full bg-[#0F172A] hover:bg-[#283548] border border-[#334155] text-[#F1F5F9] font-semibold text-xs py-2.5 px-4 rounded-[10px] inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
        </div>
      </div>
    );
  }

  // --- 3B. TEACHER PENDING / REJECTED SCREEN ---
  if (currentUser.status === "pending" || currentUser.status === "rejected") {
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

  const activeRoleMeta = ROLE_META[currentUser.role];
  const isTeacherUser = isTeacherRole(currentUser.role);

  // --- 4. AUTHENTICATED ERP DASHBOARD ---
  return (
    <div className="min-h-screen bg-erp-page text-erp-ink font-sans flex flex-col antialiased transition-colors duration-200">
      {/* 2-MINUTE SESSION EXPIRY WARNING MODAL */}
      {showExpiryWarning && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="erp-card border-[var(--erp-warning-border)] max-w-md w-full p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-[var(--erp-warning-soft)] text-[var(--erp-warning)] rounded-[12px]">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-erp-ink">Session Expiring Soon</h3>
                <p className="text-xs text-erp-muted">Inactivity timeout policy</p>
              </div>
            </div>

            <p className="text-xs text-erp-muted leading-relaxed">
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
                className="px-4 py-2 text-xs font-semibold erp-btn-secondary"
              >
                Sign out now
              </button>
              <button
                type="button"
                onClick={handleStaySignedIn}
                className="px-4 py-2 text-xs font-semibold erp-btn-primary"
              >
                Stay signed in
              </button>
            </div>
          </div>
        </div>
      )}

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

      {/* Dynamic Header */}
      <header className="bg-erp-card/95 backdrop-blur-md border-b border-erp-border sticky top-0 z-30 px-4 sm:px-6 py-3 flex flex-wrap lg:flex-nowrap justify-between items-center gap-3 transition-colors duration-200">
        <div className="flex items-center gap-3 shrink-0">
          <button
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="md:hidden p-2 text-erp-muted hover:text-erp-ink hover:bg-[var(--erp-bg-subtle)] rounded-[10px] transition-colors"
          >
            {sidebarOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>

          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-[10px] bg-gradient-to-br from-[#3730A3] to-[#6366F1] text-white flex items-center justify-center shadow-sm text-lg shrink-0">
              🐞
            </div>
            <div>
              <h1 className="text-base font-bold text-erp-ink tracking-tight flex items-center gap-1.5 whitespace-nowrap">
                {settings?.instituteName || "BugSpotter ERP"}
              </h1>
              <p className="text-[11px] text-erp-muted font-medium whitespace-nowrap">
                {isTeacherUser ? "Teacher & Cohort Portal" : "Finance, Expense & Revenue Suite"}
              </p>
            </div>
          </div>
        </div>

        {/* Heading Global Search Bar (Hidden for TEACHER isolation) */}
        {!isTeacherUser && (
        <div className="order-3 lg:order-2 w-full lg:w-auto lg:flex-1 lg:max-w-md lg:mx-4">
          <div className="relative">
            <Search className="w-4 h-4 text-erp-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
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
              placeholder="Search"
              aria-label="Search"
              className="w-full pl-9 pr-9 py-2 text-xs erp-input placeholder:text-erp-muted"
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
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-erp-muted hover:text-erp-ink rounded"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
        )}

        <div className="order-2 lg:order-3 flex items-center gap-2 sm:gap-3 shrink-0">
          {/* Canonical Role Badge in Header */}
          <span
            title={activeRoleMeta.summary}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[10px] font-bold uppercase tracking-wider whitespace-nowrap ${activeRoleMeta.badgeClasses}`}
          >
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span>{activeRoleMeta.label}</span>
          </span>

          {/* Dynamic Session Inactivity Countdown */}
          <div className="hidden md:flex items-center gap-2 border border-erp-border bg-[var(--erp-bg-subtle)] rounded-[10px] px-3 py-1.5 text-xs text-erp-muted">
            <Clock
              className={`w-4 h-4 ${
                sessionTimeLeft <= SESSION_WARNING_SECONDS ? "text-[var(--erp-danger)] animate-pulse" : "text-erp-primary"
              }`}
            />
            <span className="font-medium text-erp-ink whitespace-nowrap">
              Session expires in:{" "}
              <span
                className={`font-mono text-xs tabular-nums ${
                  sessionTimeLeft <= SESSION_WARNING_SECONDS ? "text-[var(--erp-danger)] font-bold" : "text-erp-primary font-semibold"
                }`}
              >
                {Math.floor(sessionTimeLeft / 60)}:{(sessionTimeLeft % 60).toString().padStart(2, "0")}
              </span>
            </span>
          </div>

          <div className="hidden lg:block text-right">
            <div className="text-xs font-semibold text-erp-ink">{currentUser.name}</div>
            <div className="text-[11px] font-mono text-erp-muted">{currentUser.email}</div>
          </div>

          <button
            type="button"
            onClick={() => handleLogout(false)}
            title="Log Out Now"
            aria-label="Log Out"
            className="px-3 py-2 text-erp-muted hover:text-[var(--erp-danger-ink)] hover:bg-[var(--erp-danger-soft)] hover:border-[var(--erp-danger-border)] rounded-[10px] transition-all duration-200 shrink-0 flex items-center gap-1.5 border border-erp-border text-xs font-semibold cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span className="hidden sm:inline">Log out</span>
          </button>

          <button
            onClick={() => setIsDarkMode(!isDarkMode)}
            title="Toggle Theme Display Mode"
            aria-label="Toggle Theme Display Mode"
            className="p-2 text-erp-muted hover:text-erp-ink hover:bg-[var(--erp-bg-subtle)] rounded-[10px] transition-all duration-200 shrink-0 border border-erp-border flex items-center justify-center cursor-pointer"
          >
            {isDarkMode ? <Sun className="w-4 h-4 text-[var(--erp-warning)]" /> : <Moon className="w-4 h-4 text-erp-primary" />}
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setBellDropdownOpen(!bellDropdownOpen)}
              aria-label="Notifications"
              className="p-2 text-erp-muted hover:text-erp-ink hover:bg-[var(--erp-bg-subtle)] rounded-[10px] border border-erp-border transition-all duration-200 relative shrink-0 cursor-pointer"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 bg-[var(--erp-danger)] text-white font-mono text-[10px] font-bold min-w-4 h-4 px-1 rounded-full flex items-center justify-center">
                  {unreadCount}
                </span>
              )}
            </button>

            {bellDropdownOpen && (
              <div className="absolute right-0 mt-3 w-80 sm:w-96 erp-card p-4 overflow-hidden z-40 shadow-xl">
                <div className="flex justify-between items-center mb-3 pb-2 border-b border-erp-border">
                  <div>
                    <span className="text-xs font-bold text-erp-ink block">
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

                <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                  {notifications.length > 0 ? (
                    notifications.slice(0, 12).map((notif) => {
                      const actorStr = formatActorAttribution(notif.actorName, notif.actorRole);
                      return (
                        <div
                          key={notif.id}
                          className={`text-xs leading-relaxed border-b border-erp-border pb-2.5 last:border-0 flex gap-2 items-start ${
                            !notif.read ? "bg-[var(--erp-primary-soft)]/40 -mx-1.5 px-1.5 py-1.5 rounded-[8px]" : ""
                          }`}
                        >
                          <span
                            className={`w-2 h-2 rounded-full inline-block mt-1.5 shrink-0 ${
                              !notif.read
                                ? notif.priority === "critical" || notif.type === "warning"
                                  ? "bg-[var(--erp-danger)]"
                                  : "bg-erp-primary"
                                : "bg-erp-border"
                            }`}
                          ></span>
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-erp-ink truncate">{notif.title}</span>
                              {notif.category && (
                                <span className="text-[9px] px-1.5 py-0.5 rounded border border-erp-border bg-[var(--erp-bg-subtle)] text-erp-muted font-semibold shrink-0">
                                  {notif.category}
                                </span>
                              )}
                            </div>
                            <div className="text-erp-muted text-[11px] font-sans line-clamp-2">
                              {notif.message}
                            </div>
                            <div className="flex items-center justify-between gap-2 pt-0.5 text-[10px] text-erp-muted">
                              <span>{actorStr || formatTimestampReadable(notif.timestamp)}</span>
                              <div className="flex items-center gap-2">
                                {notif.link?.tab && (
                                  <button
                                    type="button"
                                    onClick={() => handleNavigateNotificationLink(notif.link!)}
                                    className="text-erp-primary font-semibold hover:underline cursor-pointer"
                                  >
                                    Open
                                  </button>
                                )}
                                {!notif.read && (
                                  <button
                                    type="button"
                                    onClick={() => handleMarkSingleNotificationRead(notif)}
                                    className="text-erp-ink font-semibold hover:underline cursor-pointer"
                                  >
                                    Mark read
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

                <div className="mt-3 pt-2.5 border-t border-erp-border flex items-center justify-between gap-2">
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
        </div>
      </header>

      <div className="flex-1 flex relative">
        {/* LEFT NAV SIDEBAR (Desktop) */}
        <aside className="hidden md:flex md:flex-col w-64 bg-erp-card border-r border-erp-border p-4 sm:p-5 space-y-6 transition-colors duration-200 shrink-0">
          <div className="space-y-2 flex-1">
            <span className="text-[11px] font-semibold text-erp-muted px-3 block">
              {isTeacherUser ? "Teacher Workspace" : "Academic ERP Suite"}
            </span>
            <nav className="space-y-1">
              {filteredNav.map((item) => {
                const isSelected = !globalSearchQuery.trim() && !accessDeniedRoute && activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => navigateToTab(item.id)}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-[10px] text-xs font-semibold transition-all duration-200 cursor-pointer ${
                      isSelected
                        ? "erp-sidebar-active"
                        : "text-erp-muted hover:text-erp-ink hover:bg-[var(--erp-bg-subtle)]"
                    }`}
                  >
                    <item.icon className={`w-4 h-4 shrink-0 ${isSelected ? "text-[var(--erp-accent)]" : "text-erp-muted"}`} />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="border-t border-erp-border pt-5 space-y-3 shrink-0">
            <div className="text-[11px] font-semibold text-erp-muted px-1">Authenticated User</div>
            <div className="p-3.5 erp-subcard space-y-2">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-[10px] bg-gradient-to-br from-[#3730A3] to-[#6366F1] text-white font-bold text-xs flex items-center justify-center shrink-0">
                  {(currentUser.name || "U").charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-erp-ink truncate">{currentUser.name}</div>
                  <div className="mt-1">
                    <span
                      className={`inline-block text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border ${activeRoleMeta.badgeClasses}`}
                    >
                      {activeRoleMeta.label}
                    </span>
                  </div>
                  <div className="text-[10px] text-erp-muted font-mono truncate max-w-[140px] mt-1">
                    {currentUser.email}
                  </div>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => handleLogout(false)}
              className="w-full flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-semibold text-[var(--erp-danger-ink)] bg-[var(--erp-danger-soft)] hover:brightness-95 border border-[var(--erp-danger-border)] rounded-[10px] transition-all duration-200 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Log Out Session</span>
            </button>
          </div>
        </aside>

        {/* MOBILE SIDEBAR MODAL OVERLAY */}
        {sidebarOpen && (
          <div className="md:hidden fixed inset-0 z-30 flex">
            <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs" onClick={() => setSidebarOpen(false)}></div>
            <aside className="relative flex flex-col w-64 bg-erp-card p-5 h-full space-y-6 border-r border-erp-border overflow-y-auto">
              <div className="flex justify-between items-center mb-2">
                <span className="text-xs font-semibold text-erp-muted">ERP Suite Menu</span>
                <button
                  onClick={() => setSidebarOpen(false)}
                  className="p-1 text-erp-muted hover:text-erp-ink rounded font-bold"
                >
                  &times;
                </button>
              </div>

              <div className="space-y-1 erp-subcard p-3">
                <span className="text-[11px] block text-erp-muted font-semibold">Session countdown</span>
                <div className="text-xs font-mono font-bold text-erp-primary tabular-nums">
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
                      className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-[10px] text-xs font-semibold transition-all duration-200 ${
                        isSelected
                          ? "erp-sidebar-active"
                          : "text-erp-muted hover:text-erp-ink hover:bg-[var(--erp-bg-subtle)]"
                      }`}
                    >
                      <item.icon className={`w-4 h-4 shrink-0 ${isSelected ? "text-[var(--erp-accent)]" : ""}`} />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>

              <button
                type="button"
                onClick={() => handleLogout(false)}
                className="w-full flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-semibold text-[var(--erp-danger-ink)] bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] rounded-[10px] transition-all duration-200"
              >
                <LogOut className="w-4 h-4" />
                <span>Log Out</span>
              </button>
            </aside>
          </div>
        )}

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
                  reminderStatus={reminderAlert}
                  onMarkRead={handleMarkSingleNotificationRead}
                  onMarkAllRead={handleMarkNotificationsRead}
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
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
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
                            {!notif.read && (
                              <button
                                type="button"
                                onClick={() => handleMarkSingleNotificationRead(notif)}
                                className="text-erp-primary font-semibold hover:underline cursor-pointer"
                              >
                                Mark read
                              </button>
                            )}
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

      {/* Export Toast Notification */}
      {exportToast && (
        <div className="fixed bottom-5 right-5 z-50 max-w-sm erp-card p-4 flex items-start gap-3">
          <CheckCircle2 className="w-4 h-4 text-[var(--erp-success)] shrink-0 mt-0.5" />
          <div className="text-xs flex-1 space-y-1.5">
            <div className="font-semibold text-erp-ink">{exportToast.message}</div>
          </div>
          <button
            type="button"
            onClick={() => setExportToast(null)}
            className="text-erp-muted hover:text-erp-ink text-xs font-bold"
          >
            &times;
          </button>
        </div>
      )}
    </div>
  );
}
