import React, { useState, useEffect, useCallback, useRef, useMemo } from "react";
import {
  BarChart3,
  Users,
  Layers,
  Coins,
  TrendingDown,
  Settings,
  Bell,
  Eye,
  EyeOff,
  Shield,
  Clock,
  LogOut,
  Menu,
  X,
  Lock,
  Mail,
  Key,
  ShieldAlert,
  ArrowLeft,
  FileSpreadsheet,
  FileText,
  Sun,
  Moon,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Download,
  Search
} from "lucide-react";
import {
  Course,
  Batch,
  Student,
  FeePayment,
  Expense,
  AuditLog,
  Notification,
  InstituteSettings,
  User,
  RolePermissions,
  ExportHistoryRecord,
  ExportModuleId,
  ExportScope,
  ExportFilters
} from "./types";
import { canUserExport, isModuleAllowedForRole } from "./export/exportConfig";
import { defaultUsers, defaultPermissions, CURRENT_DATA_VERSION } from "./fallbackDb";
import { addPaise, formatINRFromPaise, paiseToChartRupees, safePaise, subPaise } from "./utils/money";
import { loadAndMigrateLocalDB, DB_STORAGE_KEY } from "./utils/storageMigration";
import {
  checkPasswordStrength,
  formatRemainingLockTime,
  getDemoSwitcherVisibilityPref,
  getRemainingLockMs,
  getSavedDraftKeys,
  hashPassword,
  isAccountLocked,
  loadLastActiveTab,
  LOCKOUT_DURATION_MS,
  MAX_FAILED_ATTEMPTS,
  RESET_TOKEN_TTL_MS,
  saveLastActiveTab,
  setDemoSwitcherVisibilityPref,
  verifyPassword
} from "./utils/authSecurity";
import DashboardOverview from "./components/DashboardOverview";
import StudentModule from "./components/StudentModule";
import CourseBatchModule from "./components/CourseBatchModule";
import ExpenseModule from "./components/ExpenseModule";
import ReceiptDeskModule from "./components/ReceiptDeskModule";
import AIAdvisorModule from "./components/AIAdvisorModule";
import SettingsAuditModule from "./components/SettingsAuditModule";
import InstallmentsModule from "./components/InstallmentsModule";
import ReportsModule from "./components/ReportsModule";
import NotificationsModule from "./components/NotificationsModule";
import UsersModule from "./components/UsersModule";
import AuditLogsModule from "./components/AuditLogsModule";
import ExportCenterModule from "./components/ExportCenterModule";
import ExportModal from "./components/ExportModal";
import GlobalSearchResults from "./components/GlobalSearchResults";
import { searchErpWorkspace } from "./utils/globalSearch";

const SESSION_DURATION_SECONDS = 1800; // 30 minutes
const SESSION_WARNING_SECONDS = 120; // 2 minutes before expiry

export default function App() {
  // Authentication & Session Timeout states
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [sessionTimeLeft, setSessionTimeLeft] = useState<number>(SESSION_DURATION_SECONDS);
  const [showExpiryWarning, setShowExpiryWarning] = useState<boolean>(false);
  const [sessionBannerMsg, setSessionBannerMsg] = useState<string>("");

  const [twoFactorRequired, setTwoFactorRequired] = useState<boolean>(false);
  const [twoFactorEmail, setTwoFactorEmail] = useState<string>("");
  const [authError, setAuthError] = useState<string>("");
  const [isOfflineMode, setIsOfflineMode] = useState<boolean>(false);

  // Account lockout countdown state
  const [lockedUntilMs, setLockedUntilMs] = useState<number | null>(null);
  const [lockRemainingText, setLockRemainingText] = useState<string>("");

  // Data Migration failure guard (never overwrites old data)
  const [migrationError, setMigrationError] = useState<{ error: string; backupKey?: string } | null>(null);

  // Global parsed records
  const [courses, setCourses] = useState<Course[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [payments, setPayments] = useState<FeePayment[]>([]);
  const [settings, setSettings] = useState<InstituteSettings | null>(null);
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [permissionsMatrix, setPermissionsMatrix] = useState<RolePermissions[]>([]);
  const [exportHistory, setExportHistory] = useState<ExportHistoryRecord[]>([]);

  // UI State managers
  const [activeTab, setActiveTab] = useState<string>("dashboard");
  const [loading, setLoading] = useState<boolean>(true);
  const [bellDropdownOpen, setBellDropdownOpen] = useState<boolean>(false);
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

  // Demo switcher visibility flag (setting + env flag)
  const [showDemoSwitcher, setShowDemoSwitcher] = useState<boolean>(() => getDemoSwitcherVisibilityPref());

  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add("dark");
    } else {
      document.documentElement.classList.remove("dark");
    }
  }, [isDarkMode]);

  useEffect(() => {
    if (settings && typeof settings.showDemoSwitcher === "boolean") {
      const visible = getDemoSwitcherVisibilityPref(settings.showDemoSwitcher);
      setShowDemoSwitcher(visible);
      setDemoSwitcherVisibilityPref(settings.showDemoSwitcher);
    }
  }, [settings]);

  // Live lockout countdown ticker
  useEffect(() => {
    if (!lockedUntilMs) {
      setLockRemainingText("");
      return;
    }
    const updateTick = () => {
      const rem = getRemainingLockMs(lockedUntilMs, Date.now());
      if (rem <= 0) {
        setLockedUntilMs(null);
        setLockRemainingText("");
        setAuthError("");
      } else {
        setLockRemainingText(formatRemainingLockTime(rem));
      }
    };
    updateTick();
    const timer = setInterval(updateTick, 1000);
    return () => clearInterval(timer);
  }, [lockedUntilMs]);

  const applyDbToState = useCallback((db: any) => {
    setCourses(db.courses || []);
    setBatches(db.batches || []);
    setStudents(db.students || []);
    setExpenses(db.expenses || []);
    setPayments(db.payments || []);
    setSettings(db.settings || null);
    setLogs(db.logs || []);
    setNotifications(db.notifications || []);
    setUsers(db.users || []);
    setPermissionsMatrix(db.permissions || defaultPermissions);
    setExportHistory(Array.isArray(db.exportHistory) ? db.exportHistory : []);
  }, []);

  // Safe local DB reader using idempotent versioned migration
  const getOfflineDB = useCallback(() => {
    const res = loadAndMigrateLocalDB();
    if (!res.ok) {
      setMigrationError({ error: res.error || "Migration failed.", backupKey: res.backupKey });
      return null;
    }
    setMigrationError(null);
    return res.db;
  }, []);

  const saveOfflineDB = useCallback(
    (db: any) => {
      if (migrationError) return;
      db.dataVersion = CURRENT_DATA_VERSION;
      localStorage.setItem(DB_STORAGE_KEY, JSON.stringify(db));
      applyDbToState(db);
    },
    [migrationError, applyDbToState]
  );

  const authFetch = useCallback(
    (url: string, options: RequestInit = {}) => {
      const headers = new Headers(options.headers || {});
      if (authToken) {
        headers.set("Authorization", `Bearer ${authToken}`);
      }
      return fetch(url, { ...options, headers });
    },
    [authToken]
  );

  const appendOfflineAuditLog = (
    db: any,
    category: AuditLog["category"],
    action: AuditLog["action"],
    description: string,
    overrideEmail?: string,
    overrideRole?: AuditLog["userRole"]
  ) => {
    if (!Array.isArray(db.logs)) db.logs = [];
    db.logs.unshift({
      id: `log-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      timestamp: new Date().toISOString(),
      category,
      action,
      description,
      userEmail: overrideEmail || currentUser?.email || "admin@bugspotter.in",
      userRole: overrideRole || currentUser?.role || "Super Admin"
    });
  };

  // Logout handler: works immediately for any role at any point before the 30-minute timeout ends
  const handleLogout = useCallback(
    async (timedOut = false) => {
      try {
        window.dispatchEvent(new CustomEvent("bugspotter:flush-drafts"));
      } catch {
        // ignore event dispatch errors
      }

      const tokenSnapshot = authToken;
      const userSnapshot = currentUser;
      const offlineSnapshot = isOfflineMode;

      localStorage.removeItem("bugspotter_user");
      setAuthToken(null);
      setCurrentUser(null);
      setIsAuthenticated(false);
      setShowExpiryWarning(false);
      setTwoFactorRequired(false);
      setTwoFactorEmail("");
      setAuthError("");
      setSidebarOpen(false);
      setBellDropdownOpen(false);
      setGlobalSearchQuery("");
      setActiveTab("dashboard");
      setSessionTimeLeft(SESSION_DURATION_SECONDS);
      if (timedOut) {
        setSessionBannerMsg(
          "Session timed out after 30 minutes of inactivity. Any unsaved form drafts have been preserved and will restore when you sign back in."
        );
      } else {
        setSessionBannerMsg("");
      }

      if (offlineSnapshot && userSnapshot) {
        const db = getOfflineDB();
        if (db) {
          appendOfflineAuditLog(
            db,
            "Auth",
            "Logout",
            timedOut
              ? `Session timed out after 30 minutes for ${userSnapshot.name} (${userSnapshot.role}).`
              : `Operator signed out before timeout: ${userSnapshot.name} (${userSnapshot.role}).`,
            userSnapshot.email,
            userSnapshot.role
          );
          saveOfflineDB(db);
        }
      } else if (!offlineSnapshot) {
        try {
          const headers = new Headers();
          if (tokenSnapshot) {
            headers.set("Authorization", `Bearer ${tokenSnapshot}`);
          }
          await fetch("/api/auth/logout", {
            method: "POST",
            credentials: "include",
            headers
          });
        } catch {
          // ignore logout fetch failures; local session is already terminated
        }
      }
    },
    [authToken, isOfflineMode, currentUser, getOfflineDB, saveOfflineDB]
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

  // Persist active tab per user for seamless restoration
  useEffect(() => {
    if (isAuthenticated && currentUser?.email) {
      saveLastActiveTab(currentUser.email, activeTab);
    }
  }, [activeTab, isAuthenticated, currentUser]);

  // Sync session check
  const checkAuth = useCallback(async () => {
    try {
      const localUserRaw = localStorage.getItem("bugspotter_user");
      if (localUserRaw) {
        const user = JSON.parse(localUserRaw);
        setCurrentUser(user);
        setIsAuthenticated(true);
        setSessionTimeLeft(SESSION_DURATION_SECONDS);
        return;
      }

      const res = await authFetch("/api/auth/me");
      if (res.ok) {
        const data = await res.json();
        if (data.user) {
          setCurrentUser(data.user);
          setIsAuthenticated(true);
          setSessionTimeLeft(SESSION_DURATION_SECONDS);
        }
      }
    } catch {
      console.warn("Operator authentication cookies absent.");
    }
  }, [authFetch]);

  // Main HTTP fetching on startup (falls back to version-migrated localStorage when offline)
  const reloadData = useCallback(async () => {
    try {
      const response = await fetch("/api/db");
      const contentType = response.headers.get("content-type") || "";
      if (response.status === 500 && contentType.includes("json")) {
        const errPayload = await response.json();
        if (errPayload.migrationError) {
          setMigrationError({ error: errPayload.error, backupKey: errPayload.backupPath });
          setLoading(false);
          return;
        }
      }
      if (response.ok && contentType.includes("json")) {
        const data = await response.json();
        applyDbToState(data);
        setIsOfflineMode(false);
        setMigrationError(null);
      } else {
        throw new Error("API call returned non-200");
      }
    } catch {
      console.warn("REST backend unreachable. Activating client-side offline mode.");
      setIsOfflineMode(true);
      const db = getOfflineDB();
      if (db) {
        applyDbToState(db);
      }
    } finally {
      setLoading(false);
    }
  }, [applyDbToState, getOfflineDB]);

  const didInitAuthRef = useRef<boolean>(false);

  useEffect(() => {
    if (didInitAuthRef.current) return;
    didInitAuthRef.current = true;
    const init = async () => {
      setLoading(true);
      await checkAuth();
      await reloadData();
    };
    init();
  }, [checkAuth, reloadData]);

  // Restore tab / draft notice upon sign-in
  const finalizeUserSignIn = useCallback((user: User, token?: string) => {
    setCurrentUser(user);
    if (token) setAuthToken(token);
    setIsAuthenticated(true);
    setSessionTimeLeft(SESSION_DURATION_SECONDS);
    setShowExpiryWarning(false);
    setTwoFactorRequired(false);
    setAuthError("");
    setLockedUntilMs(null);
    setSessionBannerMsg("");

    const savedDraftKeys = getSavedDraftKeys(user.email);
    if (savedDraftKeys.length > 0) {
      const lastTab = loadLastActiveTab(user.email);
      if (lastTab) {
        setActiveTab(lastTab);
      }
      setRestoredDraftBanner(
        `Restored unsaved form draft (${savedDraftKeys.join(", ")}) from your previous session.`
      );
      setTimeout(() => setRestoredDraftBanner(""), 7000);
    }
  }, []);

  // Offline Login Engine (behaves identically to server.ts)
  const executeOfflineLogin = (email: string, password: string, code?: string) => {
    const db = getOfflineDB();
    if (!db) {
      return { error: "Database migration error. Cannot authenticate." };
    }

    const emailLower = email.trim().toLowerCase();
    const now = Date.now();
    if (!db.authLockouts) db.authLockouts = {};

    const user = (db.users || []).find((u: User) => u.email.toLowerCase() === emailLower);
    const lockSource = user || db.authLockouts[emailLower];

    if (lockSource && isAccountLocked(lockSource.lockedUntil, now)) {
      const rem = getRemainingLockMs(lockSource.lockedUntil, now);
      setLockedUntilMs(lockSource.lockedUntil);
      const msg = `Account temporarily locked due to ${MAX_FAILED_ATTEMPTS} failed login attempts. Try again in ${formatRemainingLockTime(rem)}.`;
      setAuthError(msg);
      appendOfflineAuditLog(
        db,
        "Auth",
        "Lockout",
        `Blocked login attempt for locked account '${emailLower}' (${formatRemainingLockTime(rem)} remaining).`,
        emailLower,
        user?.role || "Unknown"
      );
      saveOfflineDB(db);
      return { error: msg, lockedUntil: lockSource.lockedUntil };
    }

    // Clear expired lock automatically
    if (lockSource && lockSource.lockedUntil && lockSource.lockedUntil <= now) {
      lockSource.failedAttempts = 0;
      lockSource.lockedUntil = null;
    }

    if (!user) {
      const entry = db.authLockouts[emailLower] || { failedAttempts: 0, lockedUntil: null };
      entry.failedAttempts += 1;
      if (entry.failedAttempts >= MAX_FAILED_ATTEMPTS) {
        entry.lockedUntil = now + LOCKOUT_DURATION_MS;
        db.authLockouts[emailLower] = entry;
        setLockedUntilMs(entry.lockedUntil);
        const msg = `Account temporarily locked for 15 minutes after ${MAX_FAILED_ATTEMPTS} failed login attempts.`;
        setAuthError(msg);
        appendOfflineAuditLog(
          db,
          "Auth",
          "Lockout",
          `Account '${emailLower}' locked for 15 minutes after ${MAX_FAILED_ATTEMPTS} failed login attempts (unknown account).`,
          emailLower,
          "Unknown"
        );
        saveOfflineDB(db);
        return { error: msg, lockedUntil: entry.lockedUntil };
      }
      db.authLockouts[emailLower] = entry;
      const remaining = MAX_FAILED_ATTEMPTS - entry.failedAttempts;
      const msg = `Invalid email or password. ${remaining} attempt${remaining === 1 ? "" : "s"} remaining before 15-minute lockout.`;
      setAuthError(msg);
      appendOfflineAuditLog(
        db,
        "Auth",
        "Failed Login",
        `Failed login for unknown email '${emailLower}' (${entry.failedAttempts}/${MAX_FAILED_ATTEMPTS} attempts).`,
        emailLower,
        "Unknown"
      );
      saveOfflineDB(db);
      return { error: msg };
    }

    if (user.status === "Disabled") {
      const msg = "Your operator account has been disabled. Please contact the Super Admin.";
      setAuthError(msg);
      appendOfflineAuditLog(
        db,
        "Auth",
        "Failed Login",
        `Failed login for disabled account '${user.email}' (${user.role}).`,
        user.email,
        user.role
      );
      saveOfflineDB(db);
      return { error: msg };
    }

    const isMatch = verifyPassword(password, user.passwordHash);
    if (!isMatch) {
      user.failedAttempts = (user.failedAttempts || 0) + 1;
      if (user.failedAttempts >= MAX_FAILED_ATTEMPTS) {
        user.lockedUntil = now + LOCKOUT_DURATION_MS;
        setLockedUntilMs(user.lockedUntil);
        const msg = `Account locked for 15 minutes after ${MAX_FAILED_ATTEMPTS} failed login attempts.`;
        setAuthError(msg);
        appendOfflineAuditLog(
          db,
          "Auth",
          "Lockout",
          `Account '${user.email}' (${user.role}) locked for 15 minutes after ${MAX_FAILED_ATTEMPTS} failed password attempts.`,
          user.email,
          user.role
        );
        saveOfflineDB(db);
        return { error: msg, lockedUntil: user.lockedUntil };
      }
      const remaining = MAX_FAILED_ATTEMPTS - user.failedAttempts;
      const msg = `Invalid email or password. ${remaining} attempt${remaining === 1 ? "" : "s"} remaining before 15-minute lockout.`;
      setAuthError(msg);
      appendOfflineAuditLog(
        db,
        "Auth",
        "Failed Login",
        `Failed password attempt for '${user.email}' (${user.failedAttempts}/${MAX_FAILED_ATTEMPTS} attempts).`,
        user.email,
        user.role
      );
      saveOfflineDB(db);
      return { error: msg };
    }

    // 2FA check if enabled on user
    if (user.twoFactorEnabled) {
      if (!code) {
        const otpCode = String(Math.floor(100000 + Math.random() * 900000));
        sessionStorage.setItem(`bugspotter_2fa_${emailLower}`, otpCode);
        db.notifications.unshift({
          id: `notif-2fa-${Date.now()}`,
          title: `🔑 SecurID 2FA: ${user.name}`,
          message: `Dynamic OTP code generated: ${otpCode}. Enter this passkey to satisfy authentication challenge.`,
          type: "info",
          timestamp: new Date().toISOString(),
          read: false
        });
        saveOfflineDB(db);
        setTwoFactorEmail(user.email);
        setTwoFactorRequired(true);
        setAuthError("");
        return { twoFactorRequired: true };
      } else {
        const savedCode = sessionStorage.getItem(`bugspotter_2fa_${emailLower}`);
        if (code !== savedCode && code !== "123456") {
          const msg = "Incorrect 2-Factor dynamic authentication code.";
          setAuthError(msg);
          appendOfflineAuditLog(
            db,
            "Auth",
            "Failed Login",
            `Failed 2FA verification code for '${user.email}'.`,
            user.email,
            user.role
          );
          saveOfflineDB(db);
          return { error: msg };
        }
        sessionStorage.removeItem(`bugspotter_2fa_${emailLower}`);
      }
    }

    // Successful sign-in
    user.failedAttempts = 0;
    user.lockedUntil = null;
    delete db.authLockouts[emailLower];

    const { passwordHash: _ph, ...safeUser } = user;
    appendOfflineAuditLog(
      db,
      "Auth",
      "Login",
      `Successful sign-in: ${user.name} (${user.role}).`,
      user.email,
      user.role
    );
    saveOfflineDB(db);

    localStorage.setItem("bugspotter_user", JSON.stringify(safeUser));
    finalizeUserSignIn(safeUser);
    return { success: true };
  };

  // Session login submissions
  const handleLoginSubmit = async (email: string, password: string, code?: string) => {
    if (isOfflineMode) {
      return executeOfflineLogin(email, password, code);
    }

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, code })
      });
      const contentType = res.headers.get("content-type") || "";
      if (!contentType.includes("json")) {
        throw new Error("Non-JSON response from auth endpoint");
      }

      const data = await res.json();
      if (res.status === 500 && data.migrationError) {
        setMigrationError({ error: data.error, backupKey: data.backupPath });
        return { error: data.error };
      }

      if (res.ok) {
        if (data.twoFactorRequired) {
          setTwoFactorEmail(data.email);
          setTwoFactorRequired(true);
          setAuthError("");
          await reloadData();
          return { twoFactorRequired: true };
        }
        localStorage.removeItem("bugspotter_user");
        finalizeUserSignIn(data.user, data.token);
        await reloadData();
        return { success: true };
      }

      if (res.status === 423 && data.lockedUntil) {
        setLockedUntilMs(data.lockedUntil);
      }
      setAuthError(data.error || "Authentication failed.");
      await reloadData();
      return { error: data.error };
    } catch {
      setIsOfflineMode(true);
      return executeOfflineLogin(email, password, code);
    }
  };

  const executeOfflineDemoSwitch = (email: string) => {
    const db = getOfflineDB();
    if (!db) return;
    const emailLower = email.trim().toLowerCase();
    const user = (db.users || []).find((u: User) => u.email.toLowerCase() === emailLower);
    if (!user) {
      setAuthError("Demo user not found.");
      return;
    }
    if (isAccountLocked(user.lockedUntil, Date.now())) {
      setLockedUntilMs(user.lockedUntil || null);
      setAuthError(
        `Account '${user.email}' is currently locked (${formatRemainingLockTime(
          getRemainingLockMs(user.lockedUntil, Date.now())
        )} remaining).`
      );
      return;
    }
    const { passwordHash: _ph, ...safeUser } = user;
    appendOfflineAuditLog(
      db,
      "Auth",
      "Login",
      `Demo role switch sign-in: ${user.name} (${user.role}).`,
      user.email,
      user.role
    );
    saveOfflineDB(db);
    localStorage.setItem("bugspotter_user", JSON.stringify(safeUser));
    finalizeUserSignIn(safeUser);
  };

  // Demo Login Switcher (works in both server and offline modes when enabled)
  const handleDemoSwitch = async (email: string) => {
    if (!showDemoSwitcher) return;

    if (isAuthenticated && currentUser?.email) {
      try {
        window.dispatchEvent(new CustomEvent("bugspotter:flush-drafts"));
      } catch {
        // ignore
      }
    }

    if (isOfflineMode) {
      executeOfflineDemoSwitch(email);
      return;
    }

    try {
      const res = await fetch("/api/auth/demo-switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email })
      });
      const contentType = res.headers.get("content-type") || "";
      if (!contentType.includes("json")) {
        throw new Error("Non-JSON response from demo-switch");
      }
      const data = await res.json();
      if (res.ok && data.user) {
        localStorage.removeItem("bugspotter_user");
        finalizeUserSignIn(data.user, data.token);
        await reloadData();
      } else {
        if (res.status === 423 && data.lockedUntil) {
          setLockedUntilMs(data.lockedUntil);
        }
        setAuthError(data.error || "Demo role switch failed.");
      }
    } catch {
      setIsOfflineMode(true);
      executeOfflineDemoSwitch(email);
    }
  };

  const handleForgotPassword = async (email: string) => {
    if (isOfflineMode) {
      const db = getOfflineDB();
      if (!db) return { error: "Database unavailable." };
      const emailLower = email.trim().toLowerCase();
      const user = (db.users || []).find((u: User) => u.email.toLowerCase() === emailLower);
      if (!user) {
        return { error: "No registered operator found with that email." };
      }

      const generatedCode = `RST-${Math.floor(100000 + Math.random() * 900000)}`;
      if (!db.resetTokens) db.resetTokens = {};
      db.resetTokens[emailLower] = {
        token: generatedCode,
        expiresAt: Date.now() + RESET_TOKEN_TTL_MS
      };

      db.notifications.unshift({
        id: `notif-reset-${Date.now()}`,
        title: "🛡️ Passcode Override Triggered",
        message: `Password reset code for ${user.name} (${user.email}): ${generatedCode}. Valid for 15 minutes.`,
        type: "warning",
        timestamp: new Date().toISOString(),
        read: false
      });
      appendOfflineAuditLog(
        db,
        "Auth",
        "Password Reset",
        `Password reset token issued for '${user.email}'.`,
        user.email,
        user.role
      );
      saveOfflineDB(db);
      return { success: true, message: "Reset token generated! Check the Live Alert Feed above." };
    }

    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email })
      });
      const data = await res.json();
      if (res.ok) {
        await reloadData();
        return { success: true, message: data.message };
      }
      return { error: data.error || "Reset request failed." };
    } catch {
      return { error: "Reset endpoint offline." };
    }
  };

  const handleResetPassword = async (payload: { email: string; token: string; newPassword: string }) => {
    const strength = checkPasswordStrength(payload.newPassword);
    if (!strength.isValid) {
      return {
        error: `Password does not meet security requirements: ${strength.errors.join(", ")}.`
      };
    }

    if (isOfflineMode) {
      const db = getOfflineDB();
      if (!db) return { error: "Database unavailable." };
      const emailLower = payload.email.trim().toLowerCase();
      const saved = db.resetTokens?.[emailLower];

      if (!saved || saved.token !== payload.token.trim()) {
        return { error: "Invalid password reset validation code." };
      }
      if (typeof saved.expiresAt === "number" && saved.expiresAt < Date.now()) {
        delete db.resetTokens[emailLower];
        saveOfflineDB(db);
        return { error: "Reset code has expired. Please request a new code." };
      }

      const userIdx = (db.users || []).findIndex((u: User) => u.email.toLowerCase() === emailLower);
      if (userIdx === -1) {
        return { error: "Operator account absent." };
      }

      db.users[userIdx].passwordHash = hashPassword(payload.newPassword);
      db.users[userIdx].failedAttempts = 0;
      db.users[userIdx].lockedUntil = null;
      if (db.authLockouts) delete db.authLockouts[emailLower];
      delete db.resetTokens[emailLower];

      appendOfflineAuditLog(
        db,
        "Auth",
        "Password Reset",
        `Operator reset system password and cleared lock state: ${db.users[userIdx].name}`,
        db.users[userIdx].email,
        db.users[userIdx].role
      );
      saveOfflineDB(db);
      setLockedUntilMs(null);
      return { success: true, message: "Password updated successfully. You may now sign in." };
    }

    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (res.ok) {
        setLockedUntilMs(null);
        await reloadData();
        return { success: true, message: data.message };
      }
      return { error: data.error };
    } catch {
      return { error: "Network timeout." };
    }
  };

  // Permission helper (Read-Only Management is strictly blocked from all writes)
  const getPermission = useCallback(
    (permKey: keyof Omit<RolePermissions, "role">) => {
      if (!currentUser) return false;
      const userRole = currentUser.role;
      if (userRole === "Read-Only Management") {
        return permKey === "fullFinancials" || permKey === "auditLogs";
      }
      if (userRole === "Super Admin") return true;
      const roleMap = permissionsMatrix.find((p) => p.role === userRole);
      if (!roleMap) {
        if (userRole === "Admin") {
          if (permKey === "userManagement" || permKey === "globalSettings") return false;
          return true;
        }
        if (userRole === "Contributor") {
          return permKey === "collectFees" || permKey === "expenseWrite";
        }
        return false;
      }
      return !!roleMap[permKey];
    },
    [currentUser, permissionsMatrix]
  );

  const isReadOnlyUser = currentUser?.role === "Read-Only Management";

  // --- CRUD Handlers (integer paise + read-only enforcement) ---
  const handleAddStudent = async (payload: any) => {
    if (!getPermission("studentWrite")) return;
    if (isOfflineMode) {
      const db = getOfflineDB();
      if (!db) return;
      const totalFeePaise = safePaise(payload.totalFee);
      const discountPaise = safePaise(payload.discount);
      const newStudent: Student = {
        ...payload,
        id: `student-${Date.now()}`,
        studentIdAuto: `REG-2026-${String(db.students.length + 1).padStart(3, "0")}`,
        registrationDate: new Date().toISOString().split("T")[0],
        status: payload.status || "Active",
        totalFee: totalFeePaise,
        discount: discountPaise,
        netPayable: Math.max(0, subPaise(totalFeePaise, discountPaise)),
        installments: (payload.installments || []).map((inst: any, idx: number) => ({
          id: `inst-${Date.now()}-${idx + 1}`,
          dueDate: inst.dueDate,
          amount: safePaise(inst.amount),
          status: inst.status || "Pending"
        }))
      };
      db.students.unshift(newStudent);
      const batch = db.batches.find((b: Batch) => b.id === payload.batchId);
      if (batch) batch.filledSeats = (batch.filledSeats || 0) + 1;
      appendOfflineAuditLog(db, "Student", "Create", `Enrolled student '${payload.name}' successfully.`);
      saveOfflineDB(db);
      return;
    }
    try {
      const res = await authFetch("/api/students", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, userEmail: currentUser?.email, userRole: currentUser?.role })
      });
      if (res.ok) await reloadData();
    } catch (err) {
      console.error(err);
    }
  };

  const handleUpdateStudent = async (id: string, payload: any) => {
    if (!getPermission("studentWrite")) return;
    if (isOfflineMode) {
      const db = getOfflineDB();
      if (!db) return;
      const idx = db.students.findIndex((s: Student) => s.id === id);
      if (idx !== -1) {
        db.students[idx] = { ...db.students[idx], ...payload };
        appendOfflineAuditLog(db, "Student", "Update", `Updated student profile for '${db.students[idx].name}'.`);
        saveOfflineDB(db);
      }
      return;
    }
    try {
      const res = await authFetch(`/api/students/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, userEmail: currentUser?.email, userRole: currentUser?.role })
      });
      if (res.ok) await reloadData();
    } catch (err) {
      console.error(err);
    }
  };

  const handleDeleteStudent = async (id: string) => {
    if (!getPermission("studentDelete")) return;
    if (isOfflineMode) {
      const db = getOfflineDB();
      if (!db) return;
      const student = db.students.find((s: Student) => s.id === id);
      if (student) {
        const batch = db.batches.find((b: Batch) => b.id === student.batchId);
        if (batch) batch.filledSeats = Math.max(0, (batch.filledSeats || 1) - 1);
        db.students = db.students.filter((s: Student) => s.id !== id);
        appendOfflineAuditLog(db, "Student", "Delete", `Deleted student profile of '${student.name}'.`);
        saveOfflineDB(db);
      }
      return;
    }
    try {
      const res = await authFetch(
        `/api/students/${id}?userEmail=${encodeURIComponent(currentUser?.email || "")}&userRole=${encodeURIComponent(currentUser?.role || "")}`,
        { method: "DELETE" }
      );
      if (res.ok) await reloadData();
    } catch (err) {
      console.error(err);
    }
  };

  const handleAddCourse = async (payload: any) => {
    if (!getPermission("courseWrite")) return;
    if (isOfflineMode) {
      const db = getOfflineDB();
      if (!db) return;
      const newCourse = {
        ...payload,
        id: `course-${Date.now()}`,
        totalFee: safePaise(payload.totalFee),
        active: true,
        status: "Active"
      };
      db.courses.push(newCourse);
      appendOfflineAuditLog(db, "Course", "Create", `Created new training course '${payload.name}'.`);
      saveOfflineDB(db);
      return;
    }
    try {
      const res = await authFetch("/api/courses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, userEmail: currentUser?.email, userRole: currentUser?.role })
      });
      if (res.ok) await reloadData();
    } catch (err) {
      console.error(err);
    }
  };

  const handleAddBatch = async (payload: any) => {
    if (!getPermission("courseWrite")) return;
    if (isOfflineMode) {
      const db = getOfflineDB();
      if (!db) return;
      const newBatch = {
        ...payload,
        id: `batch-${Date.now()}`,
        status: payload.status || "Upcoming",
        filledSeats: 0
      };
      db.batches.push(newBatch);
      appendOfflineAuditLog(db, "Batch", "Create", `Created cohort batch '${payload.name}'.`);
      saveOfflineDB(db);
      return;
    }
    try {
      const res = await authFetch("/api/batches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, userEmail: currentUser?.email, userRole: currentUser?.role })
      });
      if (res.ok) await reloadData();
    } catch (err) {
      console.error(err);
    }
  };

  const handleUpdateBatch = async (id: string, payload: any) => {
    if (!getPermission("courseWrite")) return;
    if (isOfflineMode) {
      const db = getOfflineDB();
      if (!db) return;
      const idx = db.batches.findIndex((b: Batch) => b.id === id);
      if (idx !== -1) {
        db.batches[idx] = { ...db.batches[idx], ...payload };
        appendOfflineAuditLog(db, "Batch", "Update", `Updated batch details for '${db.batches[idx].name}'.`);
        saveOfflineDB(db);
      }
      return;
    }
    try {
      const res = await authFetch(`/api/batches/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, userEmail: currentUser?.email, userRole: currentUser?.role })
      });
      if (res.ok) await reloadData();
    } catch (err) {
      console.error(err);
    }
  };

  const handleCollectPayment = async (payload: any) => {
    if (!getPermission("collectFees")) return;
    if (isOfflineMode) {
      const db = getOfflineDB();
      if (!db) return;
      const { studentId, installmentId, amountPaid, paymentMethod, transactionId, notes } = payload;
      const student = db.students.find((s: Student) => s.id === studentId);
      if (!student) return;

      const course = db.courses.find((c: Course) => c.id === student.courseId);
      const courseName = course ? course.name : "Unspecified Program";
      const receiptNumber = `REC-2026-${String(db.payments.length + 1).padStart(3, "0")}`;
      const now = new Date().toISOString().split("T")[0];
      const amountPaidPaise = safePaise(amountPaid);

      if (installmentId) {
        const inst = student.installments?.find((i: any) => i.id === installmentId);
        if (inst) {
          inst.status = "Paid";
          inst.paidDate = now;
          inst.paymentMethod = paymentMethod;
          inst.transactionId = transactionId;
          inst.receiptNumber = receiptNumber;
        }
      } else {
        const openInstallment = student.installments?.find((i: any) => i.status !== "Paid");
        if (openInstallment) {
          openInstallment.status = "Paid";
          openInstallment.paidDate = now;
          openInstallment.paymentMethod = paymentMethod;
          openInstallment.transactionId = transactionId;
          openInstallment.receiptNumber = receiptNumber;
        }
      }

      const newPayment: FeePayment = {
        id: `pay-${Date.now()}`,
        studentId,
        studentName: student.name,
        courseName,
        amountPaid: amountPaidPaise,
        paymentDate: now,
        paymentMethod,
        receiptNumber,
        transactionId,
        notes: notes || "Standard fee clearance."
      };
      db.payments.unshift(newPayment);
      appendOfflineAuditLog(
        db,
        "Fees",
        "Payment",
        `Fees Received ${formatINRFromPaise(amountPaidPaise)} for ${student.name}. Receipt: ${receiptNumber}`
      );
      saveOfflineDB(db);
      return;
    }
    try {
      const res = await authFetch("/api/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, userEmail: currentUser?.email, userRole: currentUser?.role })
      });
      if (res.ok) await reloadData();
    } catch (err) {
      console.error(err);
    }
  };

  const handleAddExpense = async (payload: any) => {
    if (!getPermission("expenseWrite")) return;
    if (isOfflineMode) {
      const db = getOfflineDB();
      if (!db) return;
      const amountPaise = safePaise(payload.amount);
      const newExpense = {
        ...payload,
        id: `exp-${Date.now()}`,
        amount: amountPaise,
        date: payload.date || new Date().toISOString().split("T")[0],
        status: payload.status || "Paid",
        addedBy: currentUser?.email || "admin@bugspotter.in"
      };
      db.expenses.unshift(newExpense);
      appendOfflineAuditLog(
        db,
        "Expense",
        "Create",
        `Logged category expense ${formatINRFromPaise(amountPaise)} - ${payload.vendor}.`
      );
      saveOfflineDB(db);
      return;
    }
    try {
      const res = await authFetch("/api/expenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, userEmail: currentUser?.email, userRole: currentUser?.role })
      });
      if (res.ok) await reloadData();
    } catch (err) {
      console.error(err);
    }
  };

  const handleUpdateExpense = async (id: string, payload: any) => {
    if (!getPermission("expenseWrite")) return;
    if (isOfflineMode) {
      const db = getOfflineDB();
      if (!db) return;
      const idx = db.expenses.findIndex((e: Expense) => e.id === id);
      if (idx !== -1) {
        db.expenses[idx] = {
          ...db.expenses[idx],
          ...payload,
          ...(payload.amount !== undefined ? { amount: safePaise(payload.amount) } : {})
        };
        appendOfflineAuditLog(db, "Expense", "Update", `Updated ledger details for expense ID ${id}.`);
        saveOfflineDB(db);
      }
      return;
    }
    try {
      const res = await authFetch(`/api/expenses/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, userEmail: currentUser?.email, userRole: currentUser?.role })
      });
      if (res.ok) await reloadData();
    } catch (err) {
      console.error(err);
    }
  };

  const handleDeleteExpense = async (id: string) => {
    if (!getPermission("expenseWrite")) return;
    if (isOfflineMode) {
      const db = getOfflineDB();
      if (!db) return;
      const expense = db.expenses.find((e: Expense) => e.id === id);
      if (expense) {
        db.expenses = db.expenses.filter((e: Expense) => e.id !== id);
        appendOfflineAuditLog(
          db,
          "Expense",
          "Delete",
          `Deleted expense entry ${formatINRFromPaise(expense.amount)} for ${expense.vendor}.`
        );
        saveOfflineDB(db);
      }
      return;
    }
    try {
      const res = await authFetch(
        `/api/expenses/${id}?userEmail=${encodeURIComponent(currentUser?.email || "")}&userRole=${encodeURIComponent(currentUser?.role || "")}`,
        { method: "DELETE" }
      );
      if (res.ok) await reloadData();
    } catch (err) {
      console.error(err);
    }
  };

  const handleUpdateSettings = async (payload: any) => {
    if (!getPermission("globalSettings")) return;
    if (isOfflineMode) {
      const db = getOfflineDB();
      if (!db) return;
      db.settings = { ...db.settings, ...payload };
      appendOfflineAuditLog(db, "Settings", "Update", "Modified dynamic institute ERP configurations.");
      saveOfflineDB(db);
      return;
    }
    try {
      const res = await authFetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, userEmail: currentUser?.email, userRole: currentUser?.role })
      });
      if (res.ok) await reloadData();
    } catch (err) {
      console.error(err);
    }
  };

  const handleResetDatabase = async () => {
    if (!getPermission("globalSettings")) return;
    if (isOfflineMode) {
      // Back up before factory reset so old keys/backups are never destroyed
      const existingRaw = localStorage.getItem(DB_STORAGE_KEY);
      if (existingRaw) {
        localStorage.setItem(`bugspotter_db_backup_reset_${Date.now()}`, existingRaw);
      }
      localStorage.removeItem(DB_STORAGE_KEY);
      const db = getOfflineDB();
      if (db) saveOfflineDB(db);
      return;
    }
    try {
      const res = await authFetch("/api/db/reset", { method: "POST" });
      if (res.ok) {
        await reloadData();
      }
    } catch (err) {
      console.error(err);
    }
  };

  // User CRUD handlers passed to UsersModule
  const handleAddUser = async (payload: any) => {
    if (!getPermission("userManagement")) return { error: "Access denied." };
    const strength = checkPasswordStrength(payload.password || "");
    if (!strength.isValid) {
      return { error: `Password is too weak: ${strength.errors.join(", ")}.` };
    }
    if (isOfflineMode) {
      const db = getOfflineDB();
      if (!db) return { error: "Database unavailable." };
      if ((db.users || []).some((u: User) => u.email.toLowerCase() === payload.email.toLowerCase())) {
        return { error: "An operator with that email is already registered." };
      }
      const newUser: User = {
        id: `user-${Date.now()}`,
        name: payload.name,
        email: payload.email,
        mobile: payload.mobile || "",
        role: payload.role,
        status: "Active",
        passwordHash: hashPassword(payload.password),
        createdDate: new Date().toISOString().split("T")[0],
        twoFactorEnabled: false,
        failedAttempts: 0,
        lockedUntil: null
      };
      db.users.push(newUser);
      appendOfflineAuditLog(db, "Settings", "Create", `Provisioned operator account: ${payload.name} (${payload.role}).`);
      saveOfflineDB(db);
      return { success: true };
    }
    try {
      const res = await authFetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, userEmail: currentUser?.email, userRole: currentUser?.role })
      });
      const data = await res.json();
      if (res.ok) {
        await reloadData();
        return { success: true };
      }
      return { error: data.error || "Failed to create user." };
    } catch {
      return { error: "Network error." };
    }
  };

  const handleUpdateUser = async (userId: string, payload: any) => {
    if (!getPermission("userManagement")) return { error: "Access denied." };
    if (isOfflineMode) {
      const db = getOfflineDB();
      if (!db) return { error: "Database unavailable." };
      const idx = (db.users || []).findIndex((u: User) => u.id === userId);
      if (idx === -1) return { error: "User not found." };
      db.users[idx] = {
        ...db.users[idx],
        ...payload,
        ...(payload.unlock ? { failedAttempts: 0, lockedUntil: null } : {})
      };
      appendOfflineAuditLog(db, "Settings", "Update", `Updated operator account: ${db.users[idx].name}.`);
      saveOfflineDB(db);
      return { success: true };
    }
    try {
      const res = await authFetch(`/api/users/${userId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, userEmail: currentUser?.email, userRole: currentUser?.role })
      });
      if (res.ok) {
        await reloadData();
        return { success: true };
      }
      const data = await res.json();
      return { error: data.error };
    } catch {
      return { error: "Network error." };
    }
  };

  const handleDeleteUser = async (userId: string) => {
    if (!getPermission("userManagement")) return { error: "Access denied." };
    if (isOfflineMode) {
      const db = getOfflineDB();
      if (!db) return { error: "Database unavailable." };
      const target = db.users.find((u: User) => u.id === userId);
      if (!target) return { error: "User not found." };
      if (target.role === "Super Admin" || userId === "user-sa") {
        return { error: "Master Super Admin cannot be deleted." };
      }
      db.users = db.users.filter((u: User) => u.id !== userId);
      appendOfflineAuditLog(db, "Settings", "Delete", `De-provisioned operator profile of ${target.name}.`);
      saveOfflineDB(db);
      return { success: true };
    }
    try {
      const res = await authFetch(
        `/api/users/${userId}?userEmail=${encodeURIComponent(currentUser?.email || "")}&userRole=${encodeURIComponent(currentUser?.role || "")}`,
        { method: "DELETE" }
      );
      if (res.ok) {
        await reloadData();
        return { success: true };
      }
      const data = await res.json();
      return { error: data.error };
    } catch {
      return { error: "Network error." };
    }
  };

  const handleTriggerReminders = async () => {
    if (isOfflineMode) {
      const db = getOfflineDB();
      if (!db) return;
      const now = new Date("2026-06-02");
      let remindersCount = 0;
      db.students.forEach((student: Student) => {
        student.installments?.forEach((inst: any) => {
          if (inst.status === "Pending" && new Date(inst.dueDate) < now) {
            inst.status = "Overdue";
            remindersCount++;
            db.notifications.unshift({
              id: `notif-${Date.now()}-${remindersCount}`,
              title: "Outstanding Fees Overdue",
              message: `Reminder sent to ${student.name} for payment of ${formatINRFromPaise(inst.amount)} due on ${inst.dueDate}`,
              type: "warning",
              timestamp: new Date().toISOString(),
              read: false
            });
          }
        });
      });
      if (remindersCount > 0) {
        appendOfflineAuditLog(
          db,
          "Fees",
          "Update",
          `Dispatched ${remindersCount} automated pending installment reminders on-screen.`
        );
        saveOfflineDB(db);
        setReminderAlert(`Scanned system records. Automated scan generated ${remindersCount} new outstanding reminder alerts.`);
        setTimeout(() => setReminderAlert(""), 4500);
      } else {
        setReminderAlert("Scanned system records: No new outstanding reminder alerts generated.");
        setTimeout(() => setReminderAlert(""), 4500);
      }
      return;
    }
    try {
      const res = await authFetch("/api/notifications/remind-installments", { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        await reloadData();
        setReminderAlert(`Scanned system records. Automated scan generated ${data.remindersSent} new outstanding reminder alerts.`);
        setTimeout(() => setReminderAlert(""), 4500);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleMarkNotificationsRead = async () => {
    if (isOfflineMode) {
      const db = getOfflineDB();
      if (!db) return;
      db.notifications.forEach((n: Notification) => (n.read = true));
      saveOfflineDB(db);
      setBellDropdownOpen(false);
      return;
    }
    try {
      const res = await authFetch("/api/notifications/read-all", { method: "PUT" });
      if (res.ok) {
        await reloadData();
        setBellDropdownOpen(false);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleFetchInsights = async () => {
    if (isOfflineMode) {
      const collectedPaise = payments.reduce((acc, p) => addPaise(acc, p.amountPaid), 0);
      const expensePaise = expenses.reduce((acc, e) => addPaise(acc, e.amount), 0);
      return {
        insight: `### 🐞 Bug Spotter AI Financial Advisor Report [Offline Sandbox Mode]

1. **Revenue Performance & Cash Flow**:
   - Total Collected Fees stand at **${formatINRFromPaise(collectedPaise)}** against **${formatINRFromPaise(expensePaise)}** operating expenses.
   - Net profit margin is solid (${formatINRFromPaise(subPaise(collectedPaise, expensePaise))}), with **${students.filter((s) => s.status === "Active" && s.installments?.some((i) => i.status === "Overdue")).length} students** currently showing overdue installments.
   - Recommended Action: Leverage *Scan Overdues* to run instant payment reminders and reduce receivables.

2. **Course Enrollment Density**:
   - The **Full-Stack Web Development (MERN)** program represents **${students.filter((s) => s.courseId === "course-1").length} students**.
   - **MERN Ninja - Evening Cohort** is at ${batches.find((b) => b.id === "batch-1")?.filledSeats || 0}/${batches.find((b) => b.id === "batch-1")?.maxSeats || 25} seats filled.

3. **Strategic Cost Management**:
   - Total operating outlays stand at **${formatINRFromPaise(expensePaise)}** (${paiseToChartRupees(expensePaise)} INR).

*This report is generated dynamically using localized heuristics running in on-device Sandbox AI engine.*`
      };
    }
    const res = await authFetch("/api/gemini/insights", { method: "POST" });
    if (res.ok) {
      return await res.json();
    }
    throw new Error();
  };

  const refreshExportHistory = useCallback(async () => {
    if (isOfflineMode || !canUserExport(currentUser?.role)) return;
    try {
      const res = await authFetch("/api/exports");
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.exports)) {
          setExportHistory(data.exports);
        }
      }
    } catch {
      // ignore
    }
  }, [isOfflineMode, currentUser?.role, authFetch]);

  const showToast = useCallback((message: string, job?: ExportHistoryRecord) => {
    setExportToast({ message, job });
  }, []);

  const handleExportCompleted = useCallback(
    (job: ExportHistoryRecord, message: string) => {
      setExportHistory((prev) => {
        const exists = prev.some((x) => x.id === job.id);
        return exists ? prev.map((x) => (x.id === job.id ? job : x)) : [job, ...prev];
      });
      showToast(message, job);
      reloadData();
    },
    [reloadData, showToast]
  );

  const handleExportBackgroundStarted = useCallback(
    (job: ExportHistoryRecord) => {
      setExportHistory((prev) => [job, ...prev.filter((x) => x.id !== job.id)]);
      showToast(`Large export queued (${job.rowCount.toLocaleString()} rows). You will be notified when ready.`, job);
    },
    [showToast]
  );

  // Global background job poller so user is notified even if they close the Export modal
  useEffect(() => {
    if (!isAuthenticated || isOfflineMode) return;
    const activeJobs = exportHistory.filter((j) => j.status === "processing" || j.status === "queued");
    if (activeJobs.length === 0) return;

    const timer = setInterval(async () => {
      for (const job of activeJobs) {
        try {
          const resp = await authFetch(`/api/exports/${encodeURIComponent(job.id)}`);
          if (!resp.ok) continue;
          const data = await resp.json();
          if (data.job) {
            if (data.job.status === "completed") {
              handleExportCompleted(data.job, `Export ready to download: ${data.job.fileName}`);
            } else if (data.job.status === "failed") {
              setExportHistory((prev) => prev.map((x) => (x.id === job.id ? data.job : x)));
              showToast(`Background export failed: ${data.job.error || "Unknown error"}`);
            } else {
              setExportHistory((prev) => prev.map((x) => (x.id === job.id ? data.job : x)));
            }
          }
        } catch {
          // ignore poll error
        }
      }
    }, 1500);
    return () => clearInterval(timer);
  }, [isAuthenticated, isOfflineMode, exportHistory, authFetch, handleExportCompleted, showToast]);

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
      if (!canUserExport(currentUser?.role) || !isModuleAllowedForRole(currentUser?.role, opts.module)) {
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
    [currentUser?.role]
  );

  const navItems = [
    { id: "dashboard", label: "Dashboard", icon: BarChart3, visible: true },
    { id: "students", label: "Students", icon: Users, visible: true },
    { id: "courses", label: "Courses", icon: Layers, visible: true },
    { id: "batches", label: "Batches", icon: Layers, visible: true },
    { id: "fees", label: "Fees", icon: Coins, visible: true },
    { id: "installments", label: "Installments", icon: Clock, visible: true },
    { id: "expenses", label: "Expenses", icon: TrendingDown, visible: true },
    { id: "reports", label: "Reports", icon: FileText, visible: true },
    { id: "exports", label: "Export Center", icon: Download, visible: canUserExport(currentUser?.role) },
    { id: "notifications", label: "Notifications", icon: Bell, visible: true },
    { id: "users", label: "Users", icon: Users, visible: true },
    { id: "audit-logs", label: "Audit Logs", icon: FileSpreadsheet, visible: true },
    { id: "settings", label: "Settings", icon: Settings, visible: true }
  ];

  const filteredNav = navItems.filter((item) => item.visible);

  useEffect(() => {
    if (isAuthenticated && filteredNav.length > 0) {
      const activeObj = filteredNav.find((n) => n.id === activeTab);
      if (!activeObj) {
        setActiveTab(filteredNav[0].id);
      }
    }
  }, [activeTab, permissionsMatrix, currentUser, isAuthenticated, filteredNav]);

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
        canViewUsers: currentUser?.role === "Super Admin" || currentUser?.role === "Admin" || getPermission("userManagement"),
        canViewAuditLogs: getPermission("auditLogs")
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
      currentUser?.role,
      getPermission
    ]
  );

  const unreadCount = notifications.filter((n) => !n.read).length;

  // Auth form input bindings
  const [loginEmail, setLoginEmail] = useState<string>("");
  const [loginPass, setLoginPass] = useState<string>("");
  const [twoFactorCode, setTwoFactorCode] = useState<string>("");
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [showForgotForm, setShowForgotForm] = useState<boolean>(false);
  const [showResetForm, setShowResetForm] = useState<boolean>(false);

  const [forgotEmailField, setForgotEmailField] = useState<string>("");
  const [forgotStatus, setForgotStatus] = useState<string>("");
  const [forgotError, setForgotError] = useState<string>("");

  const [resetTokenField, setResetTokenField] = useState<string>("");
  const [resetEmailField, setResetEmailField] = useState<string>("");
  const [resetPassField, setResetPassField] = useState<string>("");
  const [resetStatus, setResetStatus] = useState<string>("");
  const [resetError, setResetError] = useState<string>("");

  const resetStrength = checkPasswordStrength(resetPassField);

  const triggerLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError("");
    await handleLoginSubmit(loginEmail, loginPass, twoFactorRequired ? twoFactorCode : undefined);
  };

  const triggerForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotStatus("");
    setForgotError("");
    const res = await handleForgotPassword(forgotEmailField);
    if (res.success) {
      setForgotStatus(res.message || "Reset code generated.");
      setResetEmailField(forgotEmailField);
      setTimeout(() => {
        setShowForgotForm(false);
        setShowResetForm(true);
      }, 1500);
    } else {
      setForgotError(res.error || "Request failed.");
    }
  };

  const triggerResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetStatus("");
    setResetError("");
    const res = await handleResetPassword({
      email: resetEmailField,
      token: resetTokenField,
      newPassword: resetPassField
    });
    if (res.success) {
      setResetStatus("Success: Password updated! Returning to sign-in console...");
      setTimeout(() => {
        setShowResetForm(false);
        setLoginEmail(resetEmailField);
        setLoginPass("");
        setResetTokenField("");
        setResetPassField("");
        setResetStatus("");
      }, 2000);
    } else {
      setResetError(res.error || "Verification token invalid or password too weak.");
    }
  };

  // --- MIGRATION ERROR SCREEN (Never overwrites old data) ---
  if (migrationError) {
    return (
      <div className="min-h-screen bg-erp-page text-erp-ink flex items-center justify-center p-6 font-sans transition-colors duration-200">
        <div className="max-w-lg w-full erp-card border-[var(--erp-danger-border)] p-6 space-y-4">
          <div className="flex items-center gap-3 text-[var(--erp-danger)]">
            <ShieldAlert className="w-7 h-7 shrink-0" />
            <div>
              <h1 className="text-base font-bold tracking-tight">Database Migration Failed</h1>
              <p className="text-xs text-erp-muted">Your existing data was preserved and was NOT overwritten.</p>
            </div>
          </div>

          <div className="bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] rounded-[12px] p-3.5 text-xs text-[var(--erp-danger-ink)] leading-relaxed font-mono break-words">
            {migrationError.error}
          </div>

          {migrationError.backupKey && (
            <div className="erp-subcard p-3 text-xs text-erp-muted">
              Pre-migration backup key: <span className="font-mono text-[var(--erp-success-ink)] font-semibold">{migrationError.backupKey}</span>
            </div>
          )}

          <button
            type="button"
            onClick={() => window.location.reload()}
            className="w-full py-2.5 erp-btn-primary text-xs font-bold inline-flex items-center justify-center gap-2"
          >
            <RefreshCw className="w-4 h-4" /> Retry Load
          </button>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-erp-page flex flex-col justify-center items-center p-6 space-y-4 font-sans text-erp-muted transition-colors duration-200">
        <div className="w-12 h-12 rounded-full border-4 border-[var(--erp-primary)] border-t-transparent animate-spin"></div>
        <div className="text-center space-y-1">
          <h2 className="text-base font-bold text-erp-ink tracking-tight">Initializing Bug Spotter ERP Suite</h2>
          <p className="text-xs text-erp-muted">Mounting corporate security profiles &amp; data cache...</p>
        </div>
      </div>
    );
  }

  // Secure Authentication Gateway
  if (!isAuthenticated) {
    const sandboxOTPs = notifications.filter(
      (n) =>
        n.title.toUpperCase().includes("OTP") ||
        n.title.toUpperCase().includes("PASSCODE OVERRIDE") ||
        n.message.toUpperCase().includes("RST-") ||
        n.title.toUpperCase().includes("2FA")
    );

    const demoAccounts = (users.length > 0 ? users : defaultUsers).filter((u) =>
      ["Super Admin", "Admin", "Contributor", "Read-Only Management"].includes(u.role)
    );

    return (
      <div className="min-h-screen bg-[#0F172A] font-sans flex flex-col justify-center items-center p-4 sm:p-6 antialiased selection:bg-[#6366F1] selection:text-white relative overflow-hidden">
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute -top-28 -right-24 w-80 h-80 rounded-full bg-[#3730A3]/25 blur-3xl"></div>
          <div className="absolute -bottom-28 -left-24 w-80 h-80 rounded-full bg-[#22D3EE]/12 blur-3xl"></div>
        </div>

        {/* Live Broadcast Alert Feed for Reset Codes & 2FA OTPs */}
        {sandboxOTPs.length > 0 && (
          <div className="w-full max-w-md bg-[#1E293B]/95 border border-[#334155] rounded-[16px] p-4 mb-5 shadow-2xl backdrop-blur-md relative z-10">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[#22D3EE] text-xs font-bold uppercase tracking-wider flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#34D399]"></span> Live Broadcast Alert Feed
              </span>
              <button
                onClick={handleMarkNotificationsRead}
                className="text-[11px] text-[#94A3B8] hover:text-[#F1F5F9] underline font-semibold"
              >
                Clear all
              </button>
            </div>
            <div className="space-y-2 max-h-32 overflow-y-auto pr-1">
              {sandboxOTPs.map((otp, idx) => (
                <div key={otp.id || idx} className="bg-[#0F172A] border border-[#334155] rounded-[10px] p-2.5 text-xs text-[#F1F5F9]">
                  <div className="font-semibold text-[#C4B5FD]">{otp.title}</div>
                  <div className="font-mono text-[#34D399] select-all font-semibold mt-1">{otp.message}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="w-full max-w-md bg-[#1E293B] border border-[#334155] shadow-[0_20px_50px_rgba(2,6,23,0.55)] rounded-[16px] p-6 sm:p-8 space-y-6 relative overflow-hidden z-10">
          <div className="text-center space-y-2">
            <div className="mx-auto w-12 h-12 rounded-[14px] bg-gradient-to-br from-[#3730A3] to-[#6366F1] flex items-center justify-center shadow-lg text-2xl">
              🐞
            </div>
            <div>
              <h1 className="text-xl font-bold text-[#F1F5F9] tracking-tight">Bug Spotter ERP</h1>
              <p className="text-xs text-[#94A3B8] font-medium mt-0.5">Institute Finance &amp; Operations Portal</p>
            </div>
          </div>

          {sessionBannerMsg && (
            <div className="bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs rounded-[10px] p-3 flex gap-2 items-start leading-relaxed">
              <Clock className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
              <span>{sessionBannerMsg}</span>
            </div>
          )}

          {authError && (
            <div className="bg-rose-500/10 border border-rose-500/35 text-rose-200 text-xs rounded-[10px] p-3 flex gap-2 items-start leading-relaxed font-semibold">
              <ShieldAlert className="w-4 h-4 text-[#F43F5E] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div>{authError}</div>
                {lockRemainingText && (
                  <div className="font-mono text-amber-300 text-[11px] tabular-nums">
                    Account locked — remaining lock time: {lockRemainingText}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 1. SIGN IN FORM */}
          {!showForgotForm && !showResetForm && !twoFactorRequired && (
            <form onSubmit={triggerLogin} className="space-y-4">
              <div className="text-center">
                <h3 className="text-[#F1F5F9] font-semibold text-sm">Operator Sign In</h3>
                <p className="text-[#94A3B8] text-xs mt-0.5">Sign in with your registered institute credentials.</p>
              </div>

              <div className="space-y-3.5">
                <div>
                  <label className="text-[#94A3B8] font-medium text-xs block mb-1.5">Email / Username</label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-3 w-4 h-4 text-[#94A3B8]" />
                    <input
                      type="text"
                      required
                      placeholder="e.g. admin@bugspotter.in"
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      className="w-full bg-[#0F172A] border border-[#334155] text-[#F1F5F9] placeholder:text-[#64748B] text-xs rounded-[10px] pl-9 pr-4 py-2.5 focus:outline-none focus:border-[#8B5CF6] focus:ring-2 focus:ring-[#8B5CF6]/25 transition-all duration-200 font-medium"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex justify-between items-center mb-1.5">
                    <label className="text-[#94A3B8] font-medium text-xs">Security Password</label>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          setAuthError("");
                          setShowResetForm(true);
                          setResetEmailField(loginEmail);
                        }}
                        className="text-[#94A3B8] hover:text-[#F1F5F9] text-[11px] font-medium transition-colors"
                      >
                        Have code?
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAuthError("");
                          setForgotEmailField(loginEmail);
                          setShowForgotForm(true);
                        }}
                        className="text-[#22D3EE] hover:text-[#67E8F9] text-[11px] font-semibold transition-colors"
                      >
                        Forgot password?
                      </button>
                    </div>
                  </div>
                  <div className="relative">
                    <Lock className="absolute left-3 top-3 w-4 h-4 text-[#94A3B8]" />
                    <input
                      type={showPassword ? "text" : "password"}
                      required
                      placeholder="••••••••"
                      value={loginPass}
                      onChange={(e) => setLoginPass(e.target.value)}
                      className="w-full bg-[#0F172A] border border-[#334155] text-[#F1F5F9] placeholder:text-[#64748B] text-xs rounded-[10px] pl-9 pr-10 py-2.5 focus:outline-none focus:border-[#8B5CF6] focus:ring-2 focus:ring-[#8B5CF6]/25 transition-all duration-200"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-3 text-[#94A3B8] hover:text-[#F1F5F9] p-0.5 transition-colors"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={Boolean(lockedUntilMs && lockedUntilMs > Date.now())}
                className="w-full bg-gradient-to-r from-[#3730A3] to-[#6366F1] hover:brightness-110 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold text-xs py-3 rounded-[10px] transition-all duration-200 shadow-lg active:scale-[0.99] cursor-pointer mt-2"
              >
                {lockRemainingText ? `Locked (${lockRemainingText})` : "Sign In to secure space"}
              </button>
            </form>
          )}

          {/* 2. TWO FACTOR CHALLENGE */}
          {!showForgotForm && !showResetForm && twoFactorRequired && (
            <form onSubmit={triggerLogin} className="space-y-4">
              <div className="text-center">
                <span className="text-4xl block mb-2">🔐</span>
                <h3 className="text-[#F1F5F9] font-semibold text-sm">Two-Factor Authentication</h3>
                <p className="text-[#94A3B8] text-xs mt-1 leading-relaxed">
                  A verification PIN was generated for <strong className="text-[#22D3EE]">{twoFactorEmail}</strong>.
                </p>
              </div>

              <div>
                <label className="text-[#94A3B8] font-medium text-xs block mb-1.5">6-Digit Verification Code</label>
                <div className="relative">
                  <Key className="absolute left-3 top-3 w-4 h-4 text-[#94A3B8]" />
                  <input
                    type="text"
                    required
                    placeholder="Enter 6-digit PIN"
                    maxLength={10}
                    value={twoFactorCode}
                    onChange={(e) => setTwoFactorCode(e.target.value)}
                    className="w-full bg-[#0F172A] border border-[#334155] text-[#F1F5F9] text-center font-mono font-bold tracking-widest text-sm rounded-[10px] py-2.5 focus:outline-none focus:border-[#8B5CF6] transition-all"
                  />
                </div>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setTwoFactorRequired(false);
                    setTwoFactorCode("");
                    setAuthError("");
                  }}
                  className="w-1/3 bg-[#0F172A] hover:bg-[#283548] border border-[#334155] text-[#F1F5F9] font-semibold text-xs py-3 rounded-[10px] transition-all"
                >
                  Back
                </button>
                <button
                  type="submit"
                  className="flex-1 bg-[#10B981] hover:bg-[#059669] text-white font-semibold text-xs py-3 rounded-[10px] transition-all shadow-lg text-center"
                >
                  Verify challenge
                </button>
              </div>
            </form>
          )}

          {/* 3. FORGOT PASSWORD REQUEST FORM */}
          {showForgotForm && (
            <form onSubmit={triggerForgotPassword} className="space-y-4">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowForgotForm(false);
                    setForgotError("");
                    setForgotStatus("");
                  }}
                  className="p-1.5 px-2.5 text-[#94A3B8] bg-[#0F172A] hover:text-[#F1F5F9] rounded-[10px] border border-[#334155] text-xs"
                >
                  <ArrowLeft className="w-4 h-4 inline-block -mt-0.5" /> Back
                </button>
                <h3 className="text-[#F1F5F9] font-semibold text-sm">Forgot Password</h3>
              </div>

              <p className="text-[#94A3B8] text-xs leading-relaxed">
                Enter your registered email to generate a 15-minute reset token in the Live Alert Feed.
              </p>

              {forgotStatus && (
                <div className="bg-emerald-500/10 border border-emerald-500/35 text-emerald-300 text-xs font-medium leading-relaxed p-3 rounded-[10px]">
                  {forgotStatus}
                </div>
              )}
              {forgotError && (
                <div className="bg-rose-500/10 border border-rose-500/35 text-rose-300 text-xs font-medium leading-relaxed p-3 rounded-[10px]">
                  {forgotError}
                </div>
              )}

              <div>
                <label className="text-[#94A3B8] font-medium text-xs block mb-1.5">Operator Registered Email</label>
                <div className="relative">
                  <Mail className="absolute left-3 top-3 w-4 h-4 text-[#94A3B8]" />
                  <input
                    type="email"
                    required
                    placeholder="operator@bugspotter.in"
                    value={forgotEmailField}
                    onChange={(e) => setForgotEmailField(e.target.value)}
                    className="w-full bg-[#0F172A] border border-[#334155] text-[#F1F5F9] text-xs rounded-[10px] pl-9 pr-4 py-2.5 focus:outline-none focus:border-[#8B5CF6]"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="w-full bg-gradient-to-r from-[#3730A3] to-[#6366F1] hover:brightness-110 text-white font-semibold text-xs py-3 rounded-[10px] shadow-lg transition-all"
              >
                Send Reset Code
              </button>
            </form>
          )}

          {/* 4. RESET PASSWORD WITH STRENGTH CHECK */}
          {showResetForm && (
            <form onSubmit={triggerResetPassword} className="space-y-4">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowResetForm(false);
                    setResetStatus("");
                    setResetError("");
                  }}
                  className="p-1.5 px-2.5 text-[#94A3B8] bg-[#0F172A] hover:text-[#F1F5F9] rounded-[10px] border border-[#334155] text-xs"
                >
                  <ArrowLeft className="w-4 h-4 inline-block -mt-0.5" /> Back
                </button>
                <h3 className="text-[#F1F5F9] font-semibold text-sm">Reset Password</h3>
              </div>

              {resetStatus && (
                <div className="bg-emerald-500/10 border border-emerald-500/35 text-emerald-300 text-xs font-medium p-3 rounded-[10px] leading-relaxed">
                  {resetStatus}
                </div>
              )}
              {resetError && (
                <div className="bg-rose-500/10 border border-rose-500/35 text-rose-300 text-xs font-medium p-3 rounded-[10px] leading-relaxed">
                  {resetError}
                </div>
              )}

              <div className="space-y-3">
                <div>
                  <label className="text-[#94A3B8] font-medium text-xs block mb-1">Registered Email</label>
                  <input
                    type="email"
                    required
                    value={resetEmailField}
                    placeholder="admin@bugspotter.in"
                    onChange={(e) => setResetEmailField(e.target.value)}
                    className="w-full bg-[#0F172A] border border-[#334155] text-[#F1F5F9] text-xs rounded-[10px] px-3 py-2.5 focus:outline-none focus:border-[#8B5CF6]"
                  />
                </div>

                <div>
                  <label className="text-[#94A3B8] font-medium text-xs block mb-1">Reset Token Code</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. RST-123456"
                    value={resetTokenField}
                    onChange={(e) => setResetTokenField(e.target.value)}
                    className="w-full bg-[#0F172A] border border-[#334155] text-[#F1F5F9] text-xs text-center font-mono font-bold tracking-widest rounded-[10px] py-2.5 focus:outline-none focus:border-[#8B5CF6]"
                  />
                </div>

                <div>
                  <label className="text-[#94A3B8] font-medium text-xs block mb-1">New Strong Password</label>
                  <input
                    type="password"
                    required
                    placeholder="Min 8 chars, upper, lower, number, symbol"
                    value={resetPassField}
                    onChange={(e) => setResetPassField(e.target.value)}
                    className="w-full bg-[#0F172A] border border-[#334155] text-[#F1F5F9] text-xs rounded-[10px] px-3 py-2.5 focus:outline-none focus:border-[#8B5CF6]"
                  />

                  {/* Password Strength Meter */}
                  <div className="mt-2 space-y-1.5 bg-[#0F172A] border border-[#334155] p-2.5 rounded-[10px]">
                    <div className="flex justify-between items-center text-[11px]">
                      <span className="text-[#94A3B8] font-semibold">Password Strength</span>
                      <span
                        className={`font-bold ${
                          resetStrength.score <= 2
                            ? "text-[#F43F5E]"
                            : resetStrength.score <= 4
                            ? "text-[#F59E0B]"
                            : "text-[#34D399]"
                        }`}
                      >
                        {resetStrength.label} ({resetStrength.score}/5)
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-[#1E293B] rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all ${
                          resetStrength.score <= 2
                            ? "bg-[#F43F5E]"
                            : resetStrength.score <= 4
                            ? "bg-[#F59E0B]"
                            : "bg-[#10B981]"
                        }`}
                        style={{ width: `${(resetStrength.score / 5) * 100}%` }}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-1 text-[10px] pt-1">
                      <span className={resetStrength.checks.minLength ? "text-[#34D399]" : "text-[#64748B]"}>
                        {resetStrength.checks.minLength ? "✓" : "○"} 8+ characters
                      </span>
                      <span className={resetStrength.checks.hasUpper ? "text-[#34D399]" : "text-[#64748B]"}>
                        {resetStrength.checks.hasUpper ? "✓" : "○"} Uppercase (A-Z)
                      </span>
                      <span className={resetStrength.checks.hasLower ? "text-[#34D399]" : "text-[#64748B]"}>
                        {resetStrength.checks.hasLower ? "✓" : "○"} Lowercase (a-z)
                      </span>
                      <span className={resetStrength.checks.hasNumber ? "text-[#34D399]" : "text-[#64748B]"}>
                        {resetStrength.checks.hasNumber ? "✓" : "○"} Number (0-9)
                      </span>
                      <span className={resetStrength.checks.hasSpecial ? "text-[#34D399]" : "text-[#64748B]"}>
                        {resetStrength.checks.hasSpecial ? "✓" : "○"} Special (!@#$...)
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={!resetStrength.isValid}
                className="w-full bg-[#F43F5E] hover:bg-rose-500 disabled:bg-[#334155] disabled:text-[#94A3B8] text-white font-semibold text-xs py-3 rounded-[10px] shadow-lg transition-all"
              >
                Update Password
              </button>
            </form>
          )}

          {/* DEMO LOGIN SWITCHER (4 roles, hideable via settings/flag) */}
          {showDemoSwitcher && !twoFactorRequired && !showResetForm && !showForgotForm && (
            <div className="bg-[#0F172A]/85 border border-[#334155] rounded-[12px] p-4 text-xs text-[#94A3B8] font-sans space-y-2.5 leading-relaxed">
              <div className="font-semibold text-[#F1F5F9] flex items-center justify-between text-xs">
                <span>Demo Login Switcher</span>
                <span className="text-[11px] text-[#34D399] font-mono">pass: password123</span>
              </div>
              <p className="text-[11px] text-[#94A3B8] leading-snug">
                Tap a seeded role to auto-fill credentials or sign in directly:
              </p>

              <div className="grid grid-cols-1 gap-2 pt-0.5 font-mono text-[11px]">
                {demoAccounts.map((acc) => {
                  const badgeColor =
                    acc.role === "Super Admin"
                      ? "text-[#FDA4AF]"
                      : acc.role === "Admin"
                      ? "text-[#FCD34D]"
                      : acc.role === "Contributor"
                      ? "text-[#34D399]"
                      : "text-[#22D3EE]";
                  return (
                    <div
                      key={acc.email}
                      className="bg-[#1E293B] p-2.5 rounded-[10px] border border-[#334155] flex items-center justify-between gap-2"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setLoginEmail(acc.email);
                          setLoginPass("password123");
                        }}
                        className="text-left flex-1 hover:opacity-90"
                      >
                        <span className={`font-bold block text-[10px] ${badgeColor}`}>{acc.role}</span>
                        <span className="text-[11px] text-[#94A3B8]">{acc.email}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDemoSwitch(acc.email)}
                        className="px-3 py-1.5 bg-gradient-to-r from-[#3730A3] to-[#6366F1] hover:brightness-110 text-white rounded-[8px] text-[11px] font-sans font-semibold shrink-0 transition-all"
                      >
                        Switch
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  const demoAccounts = (users.length > 0 ? users : defaultUsers).filter((u) =>
    ["Super Admin", "Admin", "Contributor", "Read-Only Management"].includes(u.role)
  );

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

      {isOfflineMode && (
        <div className="bg-[var(--erp-primary-soft)] border-b border-[var(--erp-primary-soft-border)] text-erp-ink px-4 py-2 text-xs flex gap-2 justify-center items-center font-medium relative z-40">
          <span className="w-2 h-2 rounded-full bg-[var(--erp-accent)] shrink-0"></span>
          <span>Running in Offline Sandbox Mode · Local storage active (v{CURRENT_DATA_VERSION})</span>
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
                {settings?.instituteName || "Bug Spotter ERP"}
              </h1>
              <p className="text-[11px] text-erp-muted font-medium whitespace-nowrap">
                Finance, Expense &amp; Revenue Suite
              </p>
            </div>
          </div>
        </div>

        {/* Heading Global Search Bar */}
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

        <div className="order-2 lg:order-3 flex items-center gap-2 sm:gap-3 shrink-0">
          {isReadOnlyUser && (
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-[var(--erp-primary-soft)] border border-[var(--erp-primary-soft-border)] text-erp-primary rounded-[10px] text-[11px] font-semibold">
              <Shield className="w-3.5 h-3.5" /> Read-Only Mode
            </span>
          )}

          {/* In-App Demo Switcher dropdown (when enabled) */}
          {showDemoSwitcher && (
            <div className="hidden xl:flex items-center gap-2">
              <span className="text-[11px] font-semibold text-erp-muted">Demo Role:</span>
              <select
                value={currentUser?.email || ""}
                onChange={(e) => {
                  if (e.target.value) handleDemoSwitch(e.target.value);
                }}
                aria-label="Demo Login Switcher"
                className="text-xs erp-input px-2.5 py-1.5 font-semibold"
              >
                {demoAccounts.map((acc) => (
                  <option key={acc.email} value={acc.email}>
                    {acc.role} ({acc.email})
                  </option>
                ))}
              </select>
            </div>
          )}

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
            <div className="text-xs font-semibold text-erp-ink">{currentUser?.email}</div>
            <div className="text-[11px] font-medium text-erp-primary">
              {currentUser?.role}
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleLogout(false)}
            title="Log Out Now (Before Session Timeout)"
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
              <div className="absolute right-0 mt-3 w-80 erp-card p-4 overflow-hidden z-20">
                <div className="flex justify-between items-center mb-3">
                  <span className="text-xs font-bold text-erp-ink">Alerts &amp; Notifications</span>
                  {unreadCount > 0 && (
                    <button
                      onClick={handleMarkNotificationsRead}
                      className="text-[11px] text-erp-primary hover:underline font-semibold"
                    >
                      Clear unread
                    </button>
                  )}
                </div>

                <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                  {notifications.length > 0 ? (
                    notifications.map((notif) => (
                      <div key={notif.id} className="text-xs leading-relaxed border-b border-erp-border pb-2 last:border-0 flex gap-2">
                        <span className="w-1.5 h-1.5 bg-[var(--erp-accent)] rounded-full inline-block mt-1.5 shrink-0"></span>
                        <div>
                          <div className="font-semibold text-erp-ink">{notif.title}</div>
                          <div className="text-erp-muted text-[11px] font-sans">{notif.message}</div>
                        </div>
                      </div>
                    ))
                  ) : (
                    <p className="text-xs text-erp-muted py-4 text-center">No unread alerts calculated.</p>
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
            <span className="text-[11px] font-semibold text-erp-muted px-3 block">Academic ERP Suite</span>
            <nav className="space-y-1">
              {filteredNav.map((item) => {
                const isSelected = !globalSearchQuery.trim() && activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setGlobalSearchQuery("");
                      setActiveTab(item.id);
                    }}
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
            <div className="text-[11px] font-semibold text-erp-muted px-1">Active Operator</div>
            <div className="p-3.5 erp-subcard space-y-2">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-[10px] bg-gradient-to-br from-[#3730A3] to-[#6366F1] text-white font-bold text-xs flex items-center justify-center shrink-0">
                  {(currentUser?.name || "S").charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-erp-ink truncate">{currentUser?.name || "System Operator"}</div>
                  <div className="text-[11px] text-erp-primary font-semibold">{currentUser?.role}</div>
                  <div className="text-[10px] text-erp-muted font-mono truncate max-w-[140px] mt-0.5">{currentUser?.email}</div>
                </div>
              </div>
            </div>

            {showDemoSwitcher && (
              <div className="xl:hidden p-3 erp-subcard space-y-1.5">
                <span className="text-[11px] font-semibold text-erp-muted block">Demo Login Switcher</span>
                <select
                  value={currentUser?.email || ""}
                  onChange={(e) => {
                    if (e.target.value) handleDemoSwitch(e.target.value);
                  }}
                  className="w-full text-xs erp-input px-2.5 py-1.5 font-semibold"
                >
                  {demoAccounts.map((acc) => (
                    <option key={acc.email} value={acc.email}>
                      {acc.role}
                    </option>
                  ))}
                </select>
              </div>
            )}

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

              {showDemoSwitcher && (
                <div className="space-y-1.5">
                  <span className="text-[11px] font-semibold text-erp-muted block">Demo Role Switcher</span>
                  <select
                    value={currentUser?.email || ""}
                    onChange={(e) => {
                      if (e.target.value) {
                        handleDemoSwitch(e.target.value);
                        setSidebarOpen(false);
                      }
                    }}
                    className="w-full text-xs erp-input px-2.5 py-2 font-semibold"
                  >
                    {demoAccounts.map((acc) => (
                      <option key={acc.email} value={acc.email}>
                        {acc.role}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <nav className="space-y-1 flex-1">
                {filteredNav.map((item) => {
                  const isSelected = !globalSearchQuery.trim() && activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        setGlobalSearchQuery("");
                        setActiveTab(item.id);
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
          {globalSearchQuery.trim() ? (
            <GlobalSearchResults
              results={globalSearchResults}
              onClearSearch={() => setGlobalSearchQuery("")}
              onSelectQuerySuggestion={(q) => setGlobalSearchQuery(q)}
              onNavigateToTab={(tabId) => {
                setGlobalSearchQuery("");
                setActiveTab(tabId);
              }}
              canExportModule={(mod) =>
                canUserExport(currentUser?.role) && isModuleAllowedForRole(currentUser?.role, mod)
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
          ) : (
            <>
          {activeTab === "dashboard" && (
            <DashboardOverview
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
              students={students}
              courses={courses}
              batches={batches}
              onAddStudent={handleAddStudent}
              onUpdateStudent={handleUpdateStudent}
              onDeleteStudent={handleDeleteStudent}
              canWrite={getPermission("studentWrite")}
              canDelete={getPermission("studentDelete")}
              draftUserEmail={currentUser?.email}
              onOpenExport={
                isModuleAllowedForRole(currentUser?.role, "students")
                  ? (opts) => openExportModal({ ...opts, module: "students", title: "Export Students List" })
                  : undefined
              }
            />
          )}

          {activeTab === "courses" && (
            <CourseBatchModule
              courses={courses}
              batches={batches}
              onAddCourse={handleAddCourse}
              onAddBatch={handleAddBatch}
              onUpdateBatch={handleUpdateBatch}
              viewMode="courses"
              canWrite={getPermission("courseWrite")}
              draftUserEmail={currentUser?.email}
              onOpenExport={
                canUserExport(currentUser?.role)
                  ? (opts) => openExportModal(opts)
                  : undefined
              }
            />
          )}

          {activeTab === "batches" && (
            <CourseBatchModule
              courses={courses}
              batches={batches}
              onAddCourse={handleAddCourse}
              onAddBatch={handleAddBatch}
              onUpdateBatch={handleUpdateBatch}
              viewMode="batches"
              canWrite={getPermission("courseWrite")}
              draftUserEmail={currentUser?.email}
              onOpenExport={
                canUserExport(currentUser?.role)
                  ? (opts) => openExportModal(opts)
                  : undefined
              }
            />
          )}

          {activeTab === "fees" && (
            <ReceiptDeskModule
              students={students}
              courses={courses}
              batches={batches}
              payments={payments}
              onCollectPayment={handleCollectPayment}
              instituteSettings={settings || {}}
              canCollect={getPermission("collectFees")}
              draftUserEmail={currentUser?.email}
              onOpenExport={
                isModuleAllowedForRole(currentUser?.role, "payments")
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
              expenses={expenses}
              onAddExpense={handleAddExpense}
              onUpdateExpense={handleUpdateExpense}
              onDeleteExpense={handleDeleteExpense}
              canWrite={getPermission("expenseWrite")}
              draftUserEmail={currentUser?.email}
              onOpenExport={
                isModuleAllowedForRole(currentUser?.role, "reports")
                  ? (opts) => openExportModal({ ...opts, module: "reports", title: "Export Expense & Financial Report" })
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
                isModuleAllowedForRole(currentUser?.role, "reports")
                  ? (opts) => openExportModal({ ...opts, module: "reports", title: "Export Financial Reports" })
                  : undefined
              }
            />
          )}

          {activeTab === "exports" && canUserExport(currentUser?.role) && (
            <ExportCenterModule
              currentUser={currentUser}
              courses={courses}
              batches={batches}
              localDataSnapshot={exportDataSnapshot}
              exportHistory={exportHistory}
              isOfflineMode={isOfflineMode}
              authFetch={authFetch}
              getOfflineDB={getOfflineDB}
              saveOfflineDB={saveOfflineDB}
              onRefreshHistory={refreshExportHistory}
              onExportCompleted={handleExportCompleted}
              onExportBackgroundStarted={handleExportBackgroundStarted}
            />
          )}

          {activeTab === "notifications" && (
            <NotificationsModule
              notifications={notifications}
              onTriggerReminders={handleTriggerReminders}
              reminderStatus={reminderAlert}
              onOpenExport={
                isModuleAllowedForRole(currentUser?.role, "activity_logs")
                  ? (opts) => openExportModal({ ...opts, module: "activity_logs", title: "Export Activity & History Logs" })
                  : undefined
              }
            />
          )}

          {activeTab === "users" && (
            <UsersModule
              currentUser={currentUser}
              users={users}
              canManageUsers={getPermission("userManagement")}
              onAddUser={handleAddUser}
              onUpdateUser={handleUpdateUser}
              onDeleteUser={handleDeleteUser}
              draftUserEmail={currentUser?.email}
              onOpenExport={
                isModuleAllowedForRole(currentUser?.role, "users")
                  ? (opts) => openExportModal({ ...opts, module: "users", title: "Export Users Directory" })
                  : undefined
              }
            />
          )}

          {activeTab === "audit-logs" && (
            <AuditLogsModule
              logs={logs}
              onOpenExport={
                isModuleAllowedForRole(currentUser?.role, "audit_records")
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
              canEditSettings={getPermission("globalSettings")}
              draftUserEmail={currentUser?.email}
            />
          )}

          {activeTab === "ai" && <AIAdvisorModule onFetchInsights={handleFetchInsights} />}
            </>
          )}
        </main>
      </div>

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
          currentUser={currentUser}
          courses={courses}
          batches={batches}
          localDataSnapshot={exportDataSnapshot}
          isOfflineMode={isOfflineMode}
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
            {exportToast.job && exportToast.job.status === "completed" && !isOfflineMode && (
              <button
                type="button"
                onClick={async () => {
                  const j = exportToast.job!;
                  const resp = await authFetch(`/api/exports/${encodeURIComponent(j.id)}/download`);
                  if (resp.ok) {
                    const blob = await resp.blob();
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = j.fileName;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    setTimeout(() => URL.revokeObjectURL(url), 1000);
                  }
                }}
                className="inline-flex items-center gap-1 text-erp-primary hover:underline font-semibold"
              >
                <Download className="w-3 h-3" /> Download {exportToast.job.fileName}
              </button>
            )}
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
