import React, { useState, useEffect, useRef } from "react";
import {
  Settings,
  Activity,
  Save,
  RotateCcw,
  ShieldCheck,
  Search,
  Database,
  CheckCircle2,
  Phone,
  AlertTriangle,
  Bell,
  ArchiveRestore,
  HardDriveDownload
} from "lucide-react";
import { AuditLog, Batch, InstituteSettings, User } from "../types";
import type { StudentPhoneMigrationResult } from "../services/erpFirestore";
import PrismaErModule from "./PrismaErModule";
import RecycleBinPanel from "./RecycleBinPanel";
import BackupRestorePanel from "./BackupRestorePanel";
import {
  clearFormDraft,
  loadFormDraft,
  saveFormDraft,
  setDemoSwitcherVisibilityPref
} from "../utils/authSecurity";
import {
  canAccessRecycleBin,
  canManageBackups,
  formatTimestampReadable
} from "../utils/rbac";

type SettingsSubTab = "settings" | "logs" | "recycle-bin" | "backup" | "schema";

interface SettingsAuditModuleProps {
  settings: InstituteSettings;
  logs: AuditLog[];
  onUpdateSettings: (payload: any) => void;
  onResetDatabase: () => void;
  onMigrateStudentPhones?: () => Promise<StudentPhoneMigrationResult>;
  onOpenNotificationsCenter?: () => void;
  canEditSettings?: boolean;
  draftUserEmail?: string | null;
  currentUser?: User | null;
  batches?: Batch[];
  onRefreshWorkspace?: () => Promise<void> | void;
  initialSubTab?: SettingsSubTab;
}

const DRAFT_KEY = "settings-form";

export default function SettingsAuditModule({
  settings,
  logs,
  onUpdateSettings,
  onResetDatabase,
  onMigrateStudentPhones,
  onOpenNotificationsCenter,
  canEditSettings = true,
  draftUserEmail,
  currentUser,
  batches = [],
  onRefreshWorkspace,
  initialSubTab
}: SettingsAuditModuleProps) {
  const canShowRecycleBin = Boolean(currentUser && canAccessRecycleBin(currentUser.role));
  const canShowBackups = Boolean(currentUser && canManageBackups(currentUser.role));
  const [activeSubTab, setActiveSubTab] = useState<SettingsSubTab>(initialSubTab || "settings");

  useEffect(() => {
    if (initialSubTab) {
      setActiveSubTab(initialSubTab);
    }
  }, [initialSubTab]);

  // Search for audit logs
  const [auditSearch, setAuditSearch] = useState("");
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState("all");

  // Form states
  const [instName, setInstName] = useState(settings.instituteName);
  const [instAddr, setInstAddr] = useState(settings.address);
  const [instPhone, setInstPhone] = useState(settings.phone);
  const [instEmail, setInstEmail] = useState(settings.email);
  const [instGst, setInstGst] = useState(settings.gstNumber);
  const [instPolicy, setInstPolicy] = useState(settings.discountPolicy);
  const [instGrace, setInstGrace] = useState(settings.gracePeriodDays);
  const [instTax, setInstTax] = useState(settings.taxRate);
  const [attGreenThreshold, setAttGreenThreshold] = useState(
    Number(settings.attendanceGreenThreshold ?? 85)
  );
  const [attAmberThreshold, setAttAmberThreshold] = useState(
    Number(settings.attendanceAmberThreshold ?? 75)
  );
  const [attEditWindowDays, setAttEditWindowDays] = useState(
    Number(settings.attendanceEditWindowDays ?? 7)
  );
  const [recycleBinRetentionDays, setRecycleBinRetentionDays] = useState(
    Number(settings.recycleBinRetentionDays ?? 90)
  );
  const [showDemoSwitcherFlag, setShowDemoSwitcherFlag] = useState<boolean>(
    settings.showDemoSwitcher !== undefined ? settings.showDemoSwitcher : true
  );
  const [notifEnabled, setNotifEnabled] = useState<boolean>(settings.notificationsEnabled ?? true);
  const [notifSendHourIst, setNotifSendHourIst] = useState<number>(
    Number(settings.notificationSendHourIst ?? 9)
  );
  const [quietHoursStart, setQuietHoursStart] = useState<string>(settings.quietHoursStart || "21:00");
  const [quietHoursEnd, setQuietHoursEnd] = useState<string>(settings.quietHoursEnd || "08:00");
  const [dailySmsCap, setDailySmsCap] = useState<number>(Number(settings.dailySmsCap ?? 250));
  const [emailAlertsEnabled, setEmailAlertsEnabled] = useState<boolean>(
    settings.emailAlertsEnabled ?? true
  );
  const [emailProvider, setEmailProvider] = useState<"disabled" | "resend" | "sendgrid" | "smtp">(
    settings.emailProvider || "disabled"
  );
  const [emailFromAddress, setEmailFromAddress] = useState<string>(
    settings.emailFromAddress || settings.email || "noreply@bugspotter.in"
  );
  const [smsAlertsEnabled, setSmsAlertsEnabled] = useState<boolean>(settings.smsAlertsEnabled ?? true);
  const [smsProvider, setSmsProvider] = useState<"disabled" | "msg91" | "twilio">(
    settings.smsProvider || "disabled"
  );
  const [smsSenderId, setSmsSenderId] = useState<string>(settings.smsSenderId || "BUGSPT");
  const [smsDltEntityId, setSmsDltEntityId] = useState<string>(settings.smsDltEntityId || "");
  const [whatsappAlertsEnabled, setWhatsappAlertsEnabled] = useState<boolean>(
    settings.whatsappAlertsEnabled ?? false
  );

  const [saveNotice, setSaveNotice] = useState("");
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [migratingPhones, setMigratingPhones] = useState(false);
  const [phoneMigrationResult, setPhoneMigrationResult] =
    useState<StudentPhoneMigrationResult | null>(null);
  const [phoneMigrationError, setPhoneMigrationError] = useState("");

  const draftInitializedRef = useRef(false);
  const hasRestoredDraftRef = useRef(false);

  // Restore unsaved draft first, otherwise sync with props
  useEffect(() => {
    if (!draftUserEmail) {
      draftInitializedRef.current = true;
      return;
    }
    const saved = loadFormDraft(draftUserEmail, DRAFT_KEY);
    if (saved) {
      hasRestoredDraftRef.current = true;
      if (saved.instName !== undefined) setInstName(saved.instName);
      if (saved.instAddr !== undefined) setInstAddr(saved.instAddr);
      if (saved.instPhone !== undefined) setInstPhone(saved.instPhone);
      if (saved.instEmail !== undefined) setInstEmail(saved.instEmail);
      if (saved.instGst !== undefined) setInstGst(saved.instGst);
      if (saved.instPolicy !== undefined) setInstPolicy(saved.instPolicy);
      if (saved.instGrace !== undefined) setInstGrace(saved.instGrace);
      if (saved.instTax !== undefined) setInstTax(saved.instTax);
      if (saved.attGreenThreshold !== undefined) setAttGreenThreshold(Number(saved.attGreenThreshold));
      if (saved.attAmberThreshold !== undefined) setAttAmberThreshold(Number(saved.attAmberThreshold));
      if (saved.attEditWindowDays !== undefined) setAttEditWindowDays(Number(saved.attEditWindowDays));
      if (saved.recycleBinRetentionDays !== undefined) {
        setRecycleBinRetentionDays(Number(saved.recycleBinRetentionDays));
      }
      if (saved.showDemoSwitcherFlag !== undefined) setShowDemoSwitcherFlag(saved.showDemoSwitcherFlag);
      if (saved.notifEnabled !== undefined) setNotifEnabled(Boolean(saved.notifEnabled));
      if (saved.notifSendHourIst !== undefined) setNotifSendHourIst(Number(saved.notifSendHourIst));
      if (saved.quietHoursStart !== undefined) setQuietHoursStart(String(saved.quietHoursStart));
      if (saved.quietHoursEnd !== undefined) setQuietHoursEnd(String(saved.quietHoursEnd));
      if (saved.dailySmsCap !== undefined) setDailySmsCap(Number(saved.dailySmsCap));
      if (saved.emailAlertsEnabled !== undefined) setEmailAlertsEnabled(Boolean(saved.emailAlertsEnabled));
      if (saved.emailProvider !== undefined) setEmailProvider(saved.emailProvider);
      if (saved.emailFromAddress !== undefined) setEmailFromAddress(String(saved.emailFromAddress));
      if (saved.smsAlertsEnabled !== undefined) setSmsAlertsEnabled(Boolean(saved.smsAlertsEnabled));
      if (saved.smsProvider !== undefined) setSmsProvider(saved.smsProvider);
      if (saved.smsSenderId !== undefined) setSmsSenderId(String(saved.smsSenderId));
      if (saved.smsDltEntityId !== undefined) setSmsDltEntityId(String(saved.smsDltEntityId));
      if (saved.whatsappAlertsEnabled !== undefined) setWhatsappAlertsEnabled(Boolean(saved.whatsappAlertsEnabled));
    }
    draftInitializedRef.current = true;
  }, [draftUserEmail]);

  useEffect(() => {
    if (hasRestoredDraftRef.current) return;
    setInstName(settings.instituteName);
    setInstAddr(settings.address);
    setInstPhone(settings.phone);
    setInstEmail(settings.email);
    setInstGst(settings.gstNumber);
    setInstPolicy(settings.discountPolicy);
    setInstGrace(settings.gracePeriodDays);
    setInstTax(settings.taxRate);
    setAttGreenThreshold(Number(settings.attendanceGreenThreshold ?? 85));
    setAttAmberThreshold(Number(settings.attendanceAmberThreshold ?? 75));
    setAttEditWindowDays(Number(settings.attendanceEditWindowDays ?? 7));
    setRecycleBinRetentionDays(Number(settings.recycleBinRetentionDays ?? 90));
    setShowDemoSwitcherFlag(settings.showDemoSwitcher !== undefined ? settings.showDemoSwitcher : true);
    setNotifEnabled(settings.notificationsEnabled ?? true);
    setNotifSendHourIst(Number(settings.notificationSendHourIst ?? 9));
    setQuietHoursStart(settings.quietHoursStart || "21:00");
    setQuietHoursEnd(settings.quietHoursEnd || "08:00");
    setDailySmsCap(Number(settings.dailySmsCap ?? 250));
    setEmailAlertsEnabled(settings.emailAlertsEnabled ?? true);
    setEmailProvider(settings.emailProvider || "disabled");
    setEmailFromAddress(settings.emailFromAddress || settings.email || "noreply@bugspotter.in");
    setSmsAlertsEnabled(settings.smsAlertsEnabled ?? true);
    setSmsProvider(settings.smsProvider || "disabled");
    setSmsSenderId(settings.smsSenderId || "BUGSPT");
    setSmsDltEntityId(settings.smsDltEntityId || "");
    setWhatsappAlertsEnabled(settings.whatsappAlertsEnabled ?? false);
  }, [settings]);

  // Auto-save unsaved changes when dirty
  const isDirty =
    instName !== settings.instituteName ||
    instAddr !== settings.address ||
    instPhone !== settings.phone ||
    instEmail !== settings.email ||
    instGst !== settings.gstNumber ||
    instPolicy !== settings.discountPolicy ||
    Number(instGrace) !== Number(settings.gracePeriodDays) ||
    Number(instTax) !== Number(settings.taxRate) ||
    Number(attGreenThreshold) !== Number(settings.attendanceGreenThreshold ?? 85) ||
    Number(attAmberThreshold) !== Number(settings.attendanceAmberThreshold ?? 75) ||
    Number(attEditWindowDays) !== Number(settings.attendanceEditWindowDays ?? 7) ||
    Number(recycleBinRetentionDays) !== Number(settings.recycleBinRetentionDays ?? 90) ||
    showDemoSwitcherFlag !== (settings.showDemoSwitcher !== undefined ? settings.showDemoSwitcher : true) ||
    notifEnabled !== (settings.notificationsEnabled ?? true) ||
    Number(notifSendHourIst) !== Number(settings.notificationSendHourIst ?? 9) ||
    quietHoursStart !== (settings.quietHoursStart || "21:00") ||
    quietHoursEnd !== (settings.quietHoursEnd || "08:00") ||
    Number(dailySmsCap) !== Number(settings.dailySmsCap ?? 250) ||
    emailAlertsEnabled !== (settings.emailAlertsEnabled ?? true) ||
    emailProvider !== (settings.emailProvider || "disabled") ||
    emailFromAddress !== (settings.emailFromAddress || settings.email || "noreply@bugspotter.in") ||
    smsAlertsEnabled !== (settings.smsAlertsEnabled ?? true) ||
    smsProvider !== (settings.smsProvider || "disabled") ||
    smsSenderId !== (settings.smsSenderId || "BUGSPT") ||
    smsDltEntityId !== (settings.smsDltEntityId || "") ||
    whatsappAlertsEnabled !== (settings.whatsappAlertsEnabled ?? false);

  useEffect(() => {
    if (!draftInitializedRef.current || !draftUserEmail || !canEditSettings) return;
    if (isDirty) {
      saveFormDraft(draftUserEmail, DRAFT_KEY, {
        instName,
        instAddr,
        instPhone,
        instEmail,
        instGst,
        instPolicy,
        instGrace,
        instTax,
        attGreenThreshold,
        attAmberThreshold,
        attEditWindowDays,
        recycleBinRetentionDays,
        showDemoSwitcherFlag,
        notifEnabled,
        notifSendHourIst,
        quietHoursStart,
        quietHoursEnd,
        dailySmsCap,
        emailAlertsEnabled,
        emailProvider,
        emailFromAddress,
        smsAlertsEnabled,
        smsProvider,
        smsSenderId,
        smsDltEntityId,
        whatsappAlertsEnabled
      });
    } else {
      clearFormDraft(draftUserEmail, DRAFT_KEY);
    }
  }, [
    draftUserEmail,
    canEditSettings,
    isDirty,
    instName,
    instAddr,
    instPhone,
    instEmail,
    instGst,
    instPolicy,
    instGrace,
    instTax,
    attGreenThreshold,
    attAmberThreshold,
    attEditWindowDays,
    recycleBinRetentionDays,
    showDemoSwitcherFlag,
    notifEnabled,
    notifSendHourIst,
    quietHoursStart,
    quietHoursEnd,
    dailySmsCap,
    emailAlertsEnabled,
    emailProvider,
    emailFromAddress,
    smsAlertsEnabled,
    smsProvider,
    smsSenderId,
    smsDltEntityId,
    whatsappAlertsEnabled
  ]);

  useEffect(() => {
    const handleFlush = () => {
      if (draftUserEmail && canEditSettings && isDirty) {
        saveFormDraft(draftUserEmail, DRAFT_KEY, {
          instName,
          instAddr,
          instPhone,
          instEmail,
          instGst,
          instPolicy,
          instGrace,
          instTax,
          attGreenThreshold,
          attAmberThreshold,
          attEditWindowDays,
          recycleBinRetentionDays,
          showDemoSwitcherFlag,
          notifEnabled,
          notifSendHourIst,
          quietHoursStart,
          quietHoursEnd,
          dailySmsCap,
          emailAlertsEnabled,
          emailProvider,
          emailFromAddress,
          smsAlertsEnabled,
          smsProvider,
          smsSenderId,
          smsDltEntityId,
          whatsappAlertsEnabled
        });
      }
    };
    window.addEventListener("bugspotter:flush-drafts", handleFlush);
    return () => window.removeEventListener("bugspotter:flush-drafts", handleFlush);
  }, [
    draftUserEmail,
    canEditSettings,
    isDirty,
    instName,
    instAddr,
    instPhone,
    instEmail,
    instGst,
    instPolicy,
    instGrace,
    instTax,
    attGreenThreshold,
    attAmberThreshold,
    attEditWindowDays,
    recycleBinRetentionDays,
    showDemoSwitcherFlag,
    notifEnabled,
    notifSendHourIst,
    quietHoursStart,
    quietHoursEnd,
    dailySmsCap,
    emailAlertsEnabled,
    emailProvider,
    emailFromAddress,
    smsAlertsEnabled,
    smsProvider,
    smsSenderId,
    smsDltEntityId,
    whatsappAlertsEnabled
  ]);

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditSettings) return;
    const cleanGreen = Math.min(100, Math.max(1, Math.round(Number(attGreenThreshold || 85))));
    const cleanAmber = Math.min(cleanGreen, Math.max(0, Math.round(Number(attAmberThreshold || 75))));
    const cleanWindowDays = Math.min(90, Math.max(1, Math.round(Number(attEditWindowDays || 7))));
    const cleanRetentionDays = Math.min(3650, Math.max(1, Math.round(Number(recycleBinRetentionDays || 90))));
    const cleanSendHour = Math.min(23, Math.max(0, Math.round(Number(notifSendHourIst || 9))));
    const cleanSmsCap = Math.min(10000, Math.max(0, Math.round(Number(dailySmsCap || 0))));
    setAttGreenThreshold(cleanGreen);
    setAttAmberThreshold(cleanAmber);
    setAttEditWindowDays(cleanWindowDays);
    setRecycleBinRetentionDays(cleanRetentionDays);
    setNotifSendHourIst(cleanSendHour);
    setDailySmsCap(cleanSmsCap);
    setDemoSwitcherVisibilityPref(showDemoSwitcherFlag);
    onUpdateSettings({
      instituteName: instName,
      address: instAddr,
      phone: instPhone,
      email: instEmail,
      gstNumber: instGst,
      discountPolicy: instPolicy,
      gracePeriodDays: Number(instGrace),
      taxRate: Number(instTax),
      attendanceGreenThreshold: cleanGreen,
      attendanceAmberThreshold: cleanAmber,
      attendanceEditWindowDays: cleanWindowDays,
      recycleBinRetentionDays: cleanRetentionDays,
      showDemoSwitcher: showDemoSwitcherFlag,
      notificationsEnabled: notifEnabled,
      notificationSendHourIst: cleanSendHour,
      quietHoursStart: quietHoursStart || "21:00",
      quietHoursEnd: quietHoursEnd || "08:00",
      dailySmsCap: cleanSmsCap,
      emailAlertsEnabled,
      emailProvider,
      emailFromAddress: emailFromAddress.trim() || instEmail,
      smsAlertsEnabled,
      smsProvider,
      smsSenderId: smsSenderId.trim().toUpperCase() || "BUGSPT",
      smsDltEntityId: smsDltEntityId.trim(),
      whatsappAlertsEnabled
    });
    hasRestoredDraftRef.current = false;
    clearFormDraft(draftUserEmail, DRAFT_KEY);
    setSaveNotice("Institute corporate & notification settings successfully updated.");
    setTimeout(() => setSaveNotice(""), 4500);
  };

  const handleConfirmReset = () => {
    if (!canEditSettings) return;
    setConfirmResetOpen(false);
    clearFormDraft(draftUserEmail, DRAFT_KEY);
    onResetDatabase();
    setSaveNotice("Factory sample dataset restored.");
    setTimeout(() => setSaveNotice(""), 4500);
  };

  const handleRunPhoneMigration = async () => {
    if (!canEditSettings || !onMigrateStudentPhones || migratingPhones) return;
    setMigratingPhones(true);
    setPhoneMigrationError("");
    try {
      const result = await onMigrateStudentPhones();
      setPhoneMigrationResult(result);
    } catch (err: any) {
      setPhoneMigrationError(err?.message || "Failed to normalize student phone numbers.");
    } finally {
      setMigratingPhones(false);
    }
  };

  const filteredLogs = logs.filter((log) => {
    const desc = (log.description || log.action || "").toLowerCase();
    const email = (log.userEmail || log.userId || "").toLowerCase();
    const q = auditSearch.toLowerCase();
    const matchesSearch = desc.includes(q) || email.includes(q);

    const matchesCategory =
      selectedCategoryFilter === "all" || (log.category || "Auth") === selectedCategoryFilter;

    return matchesSearch && matchesCategory;
  });

  return (
    <div id="settings-audit" className="space-y-6">
      {/* Tab Selectors */}
      <div className="flex flex-wrap gap-2 border-b border-erp-border pb-3">
        <button
          onClick={() => setActiveSubTab("settings")}
          className={`px-3.5 py-2 text-xs font-semibold transition-all rounded-[10px] ${
            activeSubTab === "settings"
              ? "erp-sidebar-active"
              : "text-erp-muted hover:text-erp-ink hover:bg-[var(--erp-bg-hover)]"
          }`}
        >
          <span className="flex items-center gap-1.5">
            <Settings className="w-4 h-4" /> Global Corporate Settings
          </span>
        </button>
        <button
          onClick={() => setActiveSubTab("logs")}
          className={`px-3.5 py-2 text-xs font-semibold transition-all rounded-[10px] tabular-nums ${
            activeSubTab === "logs"
              ? "erp-sidebar-active"
              : "text-erp-muted hover:text-erp-ink hover:bg-[var(--erp-bg-hover)]"
          }`}
        >
          <span className="flex items-center gap-1.5">
            <Activity className="w-4 h-4" /> Chronological Audit Logs ({logs.length})
          </span>
        </button>
        {canShowRecycleBin && (
          <button
            type="button"
            onClick={() => setActiveSubTab("recycle-bin")}
            className={`px-3.5 py-2 text-xs font-semibold transition-all rounded-[10px] cursor-pointer ${
              activeSubTab === "recycle-bin"
                ? "erp-sidebar-active"
                : "text-erp-muted hover:text-erp-ink hover:bg-[var(--erp-bg-hover)]"
            }`}
          >
            <span className="flex items-center gap-1.5">
              <ArchiveRestore className="w-4 h-4" /> Recycle Bin &amp; Recovery
            </span>
          </button>
        )}
        {canShowBackups && (
          <button
            type="button"
            onClick={() => setActiveSubTab("backup")}
            className={`px-3.5 py-2 text-xs font-semibold transition-all rounded-[10px] cursor-pointer ${
              activeSubTab === "backup"
                ? "erp-sidebar-active"
                : "text-erp-muted hover:text-erp-ink hover:bg-[var(--erp-bg-hover)]"
            }`}
          >
            <span className="flex items-center gap-1.5">
              <HardDriveDownload className="w-4 h-4" /> Backup &amp; Restore
            </span>
          </button>
        )}
        <button
          onClick={() => setActiveSubTab("schema")}
          className={`px-3.5 py-2 text-xs font-semibold transition-all rounded-[10px] ${
            activeSubTab === "schema"
              ? "erp-sidebar-active"
              : "text-erp-muted hover:text-erp-ink hover:bg-[var(--erp-bg-hover)]"
          }`}
        >
          <span className="flex items-center gap-1.5">
            <Database className="w-4 h-4" /> PostgreSQL Schema &amp; Prisma ER Map
          </span>
        </button>
      </div>

      {/* RENDER VIEW: SETTINGS */}
      {activeSubTab === "settings" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 erp-card p-6">
            {!canEditSettings && (
              <div className="mb-4 bg-[var(--erp-warning-soft)] border border-[var(--erp-warning-border)] text-[var(--erp-warning-ink)] px-3.5 py-2.5 rounded-[10px] text-xs font-medium">
                Read-only mode: Modifying institute settings or resetting data requires Super Admin clearance.
              </div>
            )}

            {saveNotice && (
              <div className="mb-4 bg-[var(--erp-success-soft)] border border-[var(--erp-success-border)] text-[var(--erp-success-ink)] px-3.5 py-2.5 rounded-[10px] text-xs font-semibold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[var(--erp-success)] shrink-0" />
                <span>{saveNotice}</span>
              </div>
            )}

            <form onSubmit={handleSaveSettings} className="space-y-5">
              <div className="border-b border-erp-border pb-3 mb-2">
                <h3 className="text-base font-bold text-erp-ink">Institute Billing &amp; Invoicing Config</h3>
                <p className="text-xs text-erp-muted">
                  Configure tax rates, discount guidelines, corporate address, GSTIN, and demo controls.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1 md:col-span-2">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                    Institute Corporate Name
                  </label>
                  <input
                    type="text"
                    required
                    disabled={!canEditSettings}
                    value={instName}
                    onChange={(e) => setInstName(e.target.value)}
                    className="erp-input w-full text-sm px-3 py-2 disabled:opacity-60"
                  />
                </div>

                <div className="space-y-1 md:col-span-2">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                    Campus Physical Address
                  </label>
                  <input
                    type="text"
                    required
                    disabled={!canEditSettings}
                    value={instAddr}
                    onChange={(e) => setInstAddr(e.target.value)}
                    className="erp-input w-full text-sm px-3 py-2 disabled:opacity-60"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                    Academic Billing Support Phone
                  </label>
                  <input
                    type="text"
                    required
                    disabled={!canEditSettings}
                    value={instPhone}
                    onChange={(e) => setInstPhone(e.target.value)}
                    className="erp-input w-full text-sm px-3 py-2 font-mono tabular-nums disabled:opacity-60"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                    Finances Support Email
                  </label>
                  <input
                    type="email"
                    required
                    disabled={!canEditSettings}
                    value={instEmail}
                    onChange={(e) => setInstEmail(e.target.value)}
                    className="erp-input w-full text-sm px-3 py-2 disabled:opacity-60"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                    GSTIN Number (Tax Registration)
                  </label>
                  <input
                    type="text"
                    required
                    disabled={!canEditSettings}
                    value={instGst}
                    onChange={(e) => setInstGst(e.target.value)}
                    className="erp-input w-full text-sm px-3 py-2 font-mono uppercase disabled:opacity-60"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                    Installments Grace Days
                  </label>
                  <input
                    type="number"
                    required
                    disabled={!canEditSettings}
                    value={instGrace}
                    onChange={(e) => setInstGrace(Number(e.target.value))}
                    className="erp-input w-full text-sm px-3 py-2 font-mono tabular-nums disabled:opacity-60"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                    CGST+SGST Tax Class (%)
                  </label>
                  <input
                    type="number"
                    required
                    disabled={!canEditSettings}
                    value={instTax}
                    onChange={(e) => setInstTax(Number(e.target.value))}
                    className="erp-input w-full text-sm px-3 py-2 font-mono tabular-nums disabled:opacity-60"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                    Attendance Green Threshold (%)
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={100}
                    disabled={!canEditSettings}
                    value={attGreenThreshold}
                    onChange={(e) => setAttGreenThreshold(Number(e.target.value))}
                    className="erp-input w-full text-sm px-3 py-2 font-mono tabular-nums disabled:opacity-60"
                  />
                  <span className="text-[10px] text-erp-muted block">
                    Good attendance badge (&ge; {attGreenThreshold}%)
                  </span>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                    Attendance Amber Threshold (%)
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    max={100}
                    disabled={!canEditSettings}
                    value={attAmberThreshold}
                    onChange={(e) => setAttAmberThreshold(Number(e.target.value))}
                    className="erp-input w-full text-sm px-3 py-2 font-mono tabular-nums disabled:opacity-60"
                  />
                  <span className="text-[10px] text-erp-muted block">
                    Low alert below {attAmberThreshold}% (Red badge)
                  </span>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                    Teacher Attendance Edit Window (Days)
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={90}
                    disabled={!canEditSettings}
                    value={attEditWindowDays}
                    onChange={(e) => setAttEditWindowDays(Number(e.target.value))}
                    className="erp-input w-full text-sm px-3 py-2 font-mono tabular-nums disabled:opacity-60"
                  />
                  <span className="text-[10px] text-erp-muted block">
                    Days teachers can edit daily attendance without admin override
                  </span>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                    Recycle Bin Retention Window (Days)
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={3650}
                    disabled={!canEditSettings}
                    value={recycleBinRetentionDays}
                    onChange={(e) => setRecycleBinRetentionDays(Number(e.target.value))}
                    className="erp-input w-full text-sm px-3 py-2 font-mono tabular-nums disabled:opacity-60"
                  />
                  <span className="text-[10px] text-erp-muted block">
                    Days soft-deleted records remain recoverable before automated purge (default 90)
                  </span>
                </div>

                {/* Demo Switcher visibility flag */}
                <div className="erp-subcard space-y-1 flex flex-col justify-center px-3.5 py-2.5 md:col-span-2">
                  <label className="flex items-center gap-2 text-xs font-semibold text-erp-ink cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canEditSettings}
                      checked={showDemoSwitcherFlag}
                      onChange={(e) => setShowDemoSwitcherFlag(e.target.checked)}
                      className="rounded border-erp-border accent-[var(--erp-primary)]"
                    />
                    <span>Show Role Preview Switcher</span>
                  </label>
                  <span className="text-[10px] text-erp-muted">
                    Allows Super Admin to preview UI permissions across roles in the header (or set VITE_SHOW_DEMO_SWITCHER=false).
                  </span>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                  Standard Corporate Discount Policy Memo
                </label>
                <textarea
                  disabled={!canEditSettings}
                  value={instPolicy}
                  onChange={(e) => setInstPolicy(e.target.value)}
                  className="erp-input w-full text-sm p-3 h-24 disabled:opacity-60"
                />
              </div>

              {/* NOTIFICATION ENGINE & PROVIDER CONFIG */}
              <div className="border-t border-erp-border pt-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Bell className="w-4 h-4 text-erp-primary" />
                    <div>
                      <h4 className="text-sm font-bold text-erp-ink">
                        Notification Engine &amp; Provider Config
                      </h4>
                      <p className="text-[11px] text-erp-muted">
                        Configure IST send window, quiet hours (21:00–08:00), daily SMS cap, and Email/SMS gateways.
                      </p>
                    </div>
                  </div>
                  {onOpenNotificationsCenter && (
                    <button
                      type="button"
                      onClick={onOpenNotificationsCenter}
                      className="erp-btn-secondary px-3 py-1.5 text-xs font-semibold cursor-pointer"
                    >
                      Open Rules &amp; Delivery Logs
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="erp-subcard px-3.5 py-2.5 flex items-center justify-between md:col-span-2">
                    <div>
                      <span className="text-xs font-semibold text-erp-ink block">
                        Master Notification Engine Enabled
                      </span>
                      <span className="text-[10px] text-erp-muted">
                        Pause all outbound/in-app engine dispatches during maintenance without losing rules.
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      aria-label="Master Notification Engine Enabled"
                      disabled={!canEditSettings}
                      checked={notifEnabled}
                      onChange={(e) => setNotifEnabled(e.target.checked)}
                      className="w-4 h-4 rounded border-erp-border accent-[var(--erp-primary)]"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                      Preferred Daily Send Hour (IST 0–23)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={23}
                      disabled={!canEditSettings}
                      value={notifSendHourIst}
                      onChange={(e) => setNotifSendHourIst(Number(e.target.value))}
                      className="erp-input w-full text-sm px-3 py-2 font-mono tabular-nums disabled:opacity-60"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                      Daily SMS Cap (Today: {Number(settings.dailySmsCount ?? 0)} · Month:{" "}
                      {Number(settings.monthlySmsCount ?? 0)})
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={10000}
                      disabled={!canEditSettings}
                      value={dailySmsCap}
                      onChange={(e) => setDailySmsCap(Number(e.target.value))}
                      className="erp-input w-full text-sm px-3 py-2 font-mono tabular-nums disabled:opacity-60"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                      Quiet Hours Start (IST HH:mm)
                    </label>
                    <input
                      type="time"
                      disabled={!canEditSettings}
                      value={quietHoursStart}
                      onChange={(e) => setQuietHoursStart(e.target.value)}
                      className="erp-input w-full text-sm px-3 py-2 font-mono disabled:opacity-60"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                      Quiet Hours End (IST HH:mm)
                    </label>
                    <input
                      type="time"
                      disabled={!canEditSettings}
                      value={quietHoursEnd}
                      onChange={(e) => setQuietHoursEnd(e.target.value)}
                      className="erp-input w-full text-sm px-3 py-2 font-mono disabled:opacity-60"
                    />
                  </div>

                  <div className="erp-subcard px-3.5 py-2.5 flex items-center justify-between">
                    <div>
                      <span className="text-xs font-semibold text-erp-ink block">Email Alerts</span>
                      <span className="text-[10px] text-erp-muted">Enable transactional emails</span>
                    </div>
                    <input
                      type="checkbox"
                      aria-label="Enable Email Alerts"
                      disabled={!canEditSettings}
                      checked={emailAlertsEnabled}
                      onChange={(e) => setEmailAlertsEnabled(e.target.checked)}
                      className="w-4 h-4 rounded border-erp-border accent-[var(--erp-primary)]"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                      Email Provider
                    </label>
                    <select
                      disabled={!canEditSettings}
                      value={emailProvider}
                      onChange={(e) => setEmailProvider(e.target.value as any)}
                      className="erp-input w-full text-sm px-3 py-2 disabled:opacity-60"
                    >
                      <option value="disabled">Disabled (Dry-Run / In-App Only)</option>
                      <option value="resend">Resend (Cloud Functions secret)</option>
                      <option value="sendgrid">SendGrid (Cloud Functions secret)</option>
                      <option value="smtp">SMTP Webhook Relay</option>
                    </select>
                  </div>

                  <div className="space-y-1 md:col-span-2">
                    <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                      Notification From Email Address
                    </label>
                    <input
                      type="email"
                      disabled={!canEditSettings}
                      value={emailFromAddress}
                      onChange={(e) => setEmailFromAddress(e.target.value)}
                      className="erp-input w-full text-sm px-3 py-2 disabled:opacity-60"
                    />
                  </div>

                  <div className="erp-subcard px-3.5 py-2.5 flex items-center justify-between">
                    <div>
                      <span className="text-xs font-semibold text-erp-ink block">SMS Alerts (Indian +91)</span>
                      <span className="text-[10px] text-erp-muted">Respects DLT &amp; Quiet Hours</span>
                    </div>
                    <input
                      type="checkbox"
                      aria-label="Enable SMS Alerts"
                      disabled={!canEditSettings}
                      checked={smsAlertsEnabled}
                      onChange={(e) => setSmsAlertsEnabled(e.target.checked)}
                      className="w-4 h-4 rounded border-erp-border accent-[var(--erp-primary)]"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                      SMS Gateway Provider
                    </label>
                    <select
                      disabled={!canEditSettings}
                      value={smsProvider}
                      onChange={(e) => setSmsProvider(e.target.value as any)}
                      className="erp-input w-full text-sm px-3 py-2 disabled:opacity-60"
                    >
                      <option value="disabled">Disabled (Dry-Run Logging)</option>
                      <option value="msg91">MSG91 (India DLT)</option>
                      <option value="twilio">Twilio Programmable SMS</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                      SMS Sender ID (6 chars)
                    </label>
                    <input
                      type="text"
                      maxLength={11}
                      disabled={!canEditSettings}
                      value={smsSenderId}
                      onChange={(e) => setSmsSenderId(e.target.value)}
                      className="erp-input w-full text-sm px-3 py-2 font-mono uppercase disabled:opacity-60"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                      DLT Principal Entity ID
                    </label>
                    <input
                      type="text"
                      disabled={!canEditSettings}
                      value={smsDltEntityId}
                      onChange={(e) => setSmsDltEntityId(e.target.value)}
                      placeholder="Optional until live SMS enabled"
                      className="erp-input w-full text-sm px-3 py-2 font-mono disabled:opacity-60"
                    />
                  </div>

                  <div className="erp-subcard px-3.5 py-2.5 flex items-center justify-between md:col-span-2">
                    <div>
                      <span className="text-xs font-semibold text-erp-ink block">
                        WhatsApp Alerts Feature Flag (Future)
                      </span>
                      <span className="text-[10px] text-erp-muted">
                        Pre-wired adapter flag for upcoming WhatsApp Business alerts.
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      aria-label="WhatsApp Alerts Feature Flag"
                      disabled={!canEditSettings}
                      checked={whatsappAlertsEnabled}
                      onChange={(e) => setWhatsappAlertsEnabled(e.target.checked)}
                      className="w-4 h-4 rounded border-erp-border accent-[var(--erp-primary)]"
                    />
                  </div>
                </div>
              </div>

              {canEditSettings && (
                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    className="erp-btn-primary px-5 py-2 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Save className="w-4 h-4" /> Commit Changes to Database
                  </button>
                </div>
              )}
            </form>
          </div>

          <div className="lg:col-span-4 space-y-6">
            <div className="erp-card p-5 space-y-4">
              <div className="flex items-center gap-2.5 text-erp-ink">
                <div className="p-2 bg-[var(--erp-success-soft)] text-[var(--erp-success)] rounded-[10px] shrink-0">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <h4 className="text-sm font-bold text-erp-ink">ERP System Integrity</h4>
              </div>

              <ul className="space-y-2.5 text-xs text-erp-muted">
                <li className="flex items-center gap-2">
                  <span className="w-2 h-2 bg-[var(--erp-success)] rounded-full inline-block shrink-0"></span>
                  <span>Money Engine: Exact integer paise</span>
                </li>
                <li className="flex items-center gap-2">
                  <span className="w-2 h-2 bg-[var(--erp-success)] rounded-full inline-block shrink-0"></span>
                  <span>Database link: Cloud Firestore active</span>
                </li>
                <li className="flex items-center gap-2">
                  <span className="w-2 h-2 bg-[var(--erp-success)] rounded-full inline-block shrink-0"></span>
                  <span>Auth Guard: Email/Password, Google &amp; Firestore RBAC</span>
                </li>
              </ul>
            </div>

            {onMigrateStudentPhones && (
              <div className="erp-card p-5 space-y-3.5">
                <div className="flex items-center gap-2.5 text-erp-ink">
                  <div className="p-2 bg-[var(--erp-primary-soft)] text-erp-primary rounded-[10px] shrink-0">
                    <Phone className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-erp-ink">Student Phone Normalization</h4>
                    <p className="text-[10px] text-erp-muted">One-time safe format migration</p>
                  </div>
                </div>

                <p className="text-xs text-erp-muted leading-relaxed">
                  Normalizes valid existing student phone numbers to{" "}
                  <code className="font-mono text-erp-ink">+91 XXXXX XXXXX</code>. Invalid records are never deleted
                  and are listed below for review.
                </p>

                <button
                  type="button"
                  disabled={!canEditSettings || migratingPhones}
                  onClick={handleRunPhoneMigration}
                  className="erp-btn-secondary w-full py-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span>{migratingPhones ? "Normalizing Phones..." : "Normalize Existing Student Phones"}</span>
                </button>

                {phoneMigrationError && (
                  <div className="bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] text-[var(--erp-danger-ink)] px-3 py-2 rounded-[10px] text-xs font-medium">
                    {phoneMigrationError}
                  </div>
                )}

                {phoneMigrationResult && (
                  <div className="erp-subcard p-3 space-y-2.5 text-xs">
                    <div className="font-semibold text-erp-ink flex flex-wrap gap-2">
                      <span className="text-[var(--erp-success-ink)]">
                        Updated: {phoneMigrationResult.updatedCount}
                      </span>
                      <span className="text-erp-muted">·</span>
                      <span className="text-erp-muted">
                        Already valid: {phoneMigrationResult.alreadyValidCount}
                      </span>
                      <span className="text-erp-muted">·</span>
                      <span
                        className={
                          phoneMigrationResult.failed.length > 0
                            ? "text-[var(--erp-danger-ink)]"
                            : "text-[var(--erp-success-ink)]"
                        }
                      >
                        Failed: {phoneMigrationResult.failed.length}
                      </span>
                    </div>

                    {phoneMigrationResult.failed.length > 0 && (
                      <div className="space-y-1.5 max-h-48 overflow-y-auto border-t border-erp-border pt-2">
                        <div className="text-[11px] font-bold text-[var(--erp-warning-ink)] flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>Records left unchanged (failed validation):</span>
                        </div>
                        {phoneMigrationResult.failed.map((item) => (
                          <div
                            key={item.id}
                            className="bg-erp-card border border-erp-border rounded-[8px] p-2 text-[11px] space-y-0.5"
                          >
                            <div className="font-semibold text-erp-ink flex justify-between gap-2">
                              <span>{item.name}</span>
                              <span className="font-mono text-erp-muted">{item.studentIdAuto}</span>
                            </div>
                            <div className="font-mono text-erp-muted">Current: {item.rawPhone || "(empty)"}</div>
                            <div className="text-[var(--erp-danger-ink)]">{item.reason}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="erp-card p-5 border-[var(--erp-danger-border)] space-y-4">
              <div className="flex items-center gap-2.5 text-erp-ink">
                <div className="p-2 bg-[var(--erp-danger-soft)] text-[var(--erp-danger)] rounded-[10px] shrink-0">
                  <Database className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-erp-ink">ERP Demo Reset</h4>
                  <p className="text-[10px] text-erp-muted">Restore factory sample files.</p>
                </div>
              </div>

              <p className="text-xs text-erp-muted leading-relaxed">
                Automatically saves a full cloud <span className="font-mono">pre_reset</span> backup snapshot before
                reloading the standard cohort demo dataset.
              </p>

              {!confirmResetOpen ? (
                <button
                  type="button"
                  disabled={!canEditSettings}
                  onClick={() => setConfirmResetOpen(true)}
                  className="erp-btn w-full py-2 bg-[var(--erp-danger-soft)] hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed border border-[var(--erp-danger-border)] text-[var(--erp-danger-ink)] text-xs font-bold transition-all inline-flex items-center justify-center gap-1.5"
                >
                  <RotateCcw className="w-4 h-4 text-[var(--erp-danger)]" />
                  <span>Factory Snapshot Reset</span>
                </button>
              ) : (
                <div className="p-3 bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] rounded-[10px] space-y-2.5 text-xs">
                  <p className="text-[var(--erp-danger-ink)] font-semibold">
                    Create a pre-reset cloud backup snapshot and restore the factory sample dataset?
                  </p>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmResetOpen(false)}
                      className="erp-btn-secondary px-3 py-1 text-xs font-semibold"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmReset}
                      className="px-3 py-1 bg-[var(--erp-danger)] text-white rounded-[8px] font-bold hover:opacity-90"
                    >
                      Confirm Reset
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* RENDER VIEW: AUDIT LOGS */}
      {activeSubTab === "logs" && (
        <div className="erp-card p-6 space-y-4">
          <div className="border-b border-erp-border pb-4 flex flex-col md:flex-row justify-between items-start md:items-center gap-2">
            <div>
              <h3 className="text-base font-bold text-erp-ink">Sequential System Registry</h3>
              <p className="text-xs text-erp-muted">
                Strict transactional tracking log of authentication, student registration, invoicing, settings updates,
                and expense logs.
              </p>
            </div>
          </div>

          <div className="erp-subcard grid grid-cols-1 md:grid-cols-2 gap-3 p-3.5 text-xs">
            <div className="relative">
              <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-erp-muted">
                <Search className="w-3.5 h-3.5" />
              </span>
              <input
                type="text"
                placeholder="Query description words or emails..."
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                className="erp-input w-full pl-9 pr-3 py-2 text-xs"
              />
            </div>

            <select
              value={selectedCategoryFilter}
              onChange={(e) => setSelectedCategoryFilter(e.target.value)}
              className="erp-input px-3 py-2 text-xs"
            >
              <option value="all">📁 Filter by Module Type (All)</option>
              <option value="Auth">Auth &amp; Security</option>
              <option value="Student">Student module</option>
              <option value="Attendance">Attendance module</option>
              <option value="Course">Course module</option>
              <option value="Batch">Batch module</option>
              <option value="Faculty">Faculty &amp; Assignments</option>
              <option value="Teacher">Teacher Onboarding &amp; Access</option>
              <option value="Syllabus">Syllabus Progress</option>
              <option value="Marks">Assessments &amp; Marks</option>
              <option value="Payroll">Trainer Payroll</option>
              <option value="Fees">Fees &amp; Billing</option>
              <option value="Expense">Expense book</option>
              <option value="Notifications">Notifications &amp; Delivery</option>
              <option value="RecycleBin">Recycle Bin &amp; Purge</option>
              <option value="Settings">System settings &amp; Backups</option>
            </select>
          </div>

          <div className="erp-table-wrap overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="erp-table-head font-bold uppercase tracking-wider text-[10px]">
                  <th className="p-3.5">Temporal Timestamp</th>
                  <th className="p-3.5 text-center">Entity / Action</th>
                  <th className="p-3.5">Audit Log Detail</th>
                  <th className="p-3.5 text-right">Executor Account</th>
                </tr>
              </thead>
              <tbody className="text-erp-ink font-mono">
                {filteredLogs.length > 0 ? (
                  filteredLogs.map((log) => (
                    <tr key={log.id} className="erp-table-row">
                      <td className="p-3.5 text-erp-muted whitespace-nowrap tabular-nums">
                        {formatTimestampReadable(log.timestamp)}
                      </td>
                      <td className="p-3.5 text-center">
                        <span className="px-2 py-0.5 rounded-md text-[9px] font-bold uppercase bg-[var(--erp-primary-soft)] text-erp-primary border border-[var(--erp-primary-soft-border)]">
                          {log.category || "Auth"}
                        </span>
                        <span className="block text-[9px] text-erp-muted uppercase mt-1 font-sans">{log.action}</span>
                      </td>
                      <td className="p-3.5 text-erp-ink font-sans break-words max-w-sm">
                        {log.description || log.action}
                      </td>
                      <td className="p-3.5 text-right text-erp-muted whitespace-nowrap">
                        <div className="font-semibold text-erp-ink">{log.userEmail || log.userId}</div>
                        <div className="text-[10px] text-erp-primary font-sans">{log.userRole || "User"}</div>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4} className="p-8 text-center text-erp-muted font-sans">
                      No matching audit records indexed.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeSubTab === "recycle-bin" && currentUser && canShowRecycleBin && (
        <RecycleBinPanel
          currentUser={currentUser}
          batches={batches}
          onRefreshWorkspace={onRefreshWorkspace}
        />
      )}

      {activeSubTab === "backup" && currentUser && canShowBackups && (
        <BackupRestorePanel
          currentUser={currentUser}
          onWorkspaceRestored={onRefreshWorkspace}
        />
      )}

      {activeSubTab === "schema" && <PrismaErModule />}
    </div>
  );
}
