import React, { useEffect, useMemo, useState } from "react";
import {
  Bell,
  Settings,
  Send,
  Mail,
  Phone,
  CheckCircle2,
  AlertTriangle,
  Info,
  Clock,
  Search,
  Sparkles,
  Download,
  Lock,
  ExternalLink,
  Sliders,
  ListChecks,
  Activity,
  ShieldCheck,
  Check
} from "lucide-react";
import {
  ExportFilters,
  ExportScope,
  InstituteSettings,
  Notification,
  NotificationCategory,
  NotificationChannel,
  NotificationLog,
  NotificationPreference,
  NotificationPriority,
  NotificationRule,
  NotificationTemplate,
  User
} from "../types";
import {
  CRITICAL_NOTIFICATION_CATEGORIES,
  DEFAULT_DAILY_SMS_CAP,
  DEFAULT_NOTIFICATION_RULES,
  DEFAULT_NOTIFICATION_TEMPLATES,
  DEFAULT_QUIET_HOURS_END,
  DEFAULT_QUIET_HOURS_START,
  NOTIFICATION_CATEGORIES,
  buildDefaultNotificationPreferences,
  formatActorAttribution,
  getSmsAllowanceStatus,
  isWithinQuietHours,
  mergeNotificationPreferences,
  renderTemplateString
} from "../utils/notificationEngine";
import { formatTimestampReadable, isAdminOrSuperRole, isSuperAdminRole } from "../utils/rbac";

const TEMPLATE_VARIABLES = ["name", "amount", "due_date", "batch", "course", "month"] as const;

export function getPriorityBadgeClass(priority?: NotificationPriority): string {
  switch (priority) {
    case "critical":
      return "bg-[var(--erp-danger-soft)] text-[var(--erp-danger-ink)] border-[var(--erp-danger-border)]";
    case "high":
      return "bg-[var(--erp-warning-soft)] text-[var(--erp-warning-ink)] border-[var(--erp-warning-border)]";
    case "low":
      return "bg-[var(--erp-bg-subtle)] text-erp-muted border-erp-border";
    case "normal":
    default:
      return "bg-[var(--erp-primary-soft)] text-erp-primary border-[var(--erp-primary-soft-border)]";
  }
}

export function getDeliveryStatusBadgeClass(status?: string): string {
  switch (status) {
    case "sent":
    case "read":
      return "bg-[var(--erp-success-soft)] text-[var(--erp-success-ink)] border-[var(--erp-success-border)]";
    case "queued":
      return "bg-[var(--erp-warning-soft)] text-[var(--erp-warning-ink)] border-[var(--erp-warning-border)]";
    case "failed":
      return "bg-[var(--erp-danger-soft)] text-[var(--erp-danger-ink)] border-[var(--erp-danger-border)]";
    default:
      return "bg-[var(--erp-bg-subtle)] text-erp-muted border-erp-border";
  }
}

export interface NotificationPreferencesPanelProps {
  uid: string;
  preferences?: NotificationPreference | null;
  onSavePreferences?: (prefs: NotificationPreference) => Promise<void>;
  compact?: boolean;
}

export function NotificationPreferencesPanel({
  uid,
  preferences,
  onSavePreferences,
  compact = false
}: NotificationPreferencesPanelProps) {
  const [draft, setDraft] = useState<NotificationPreference>(() =>
    mergeNotificationPreferences(preferences || buildDefaultNotificationPreferences(uid), uid)
  );
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    setDraft(mergeNotificationPreferences(preferences || buildDefaultNotificationPreferences(uid), uid));
  }, [preferences, uid]);

  const handleToggleCategory = (
    cat: NotificationCategory,
    field: "inApp" | "email" | "sms",
    checked: boolean
  ) => {
    if (field === "inApp" && CRITICAL_NOTIFICATION_CATEGORIES.includes(cat)) {
      return;
    }
    setDraft((prev) => ({
      ...prev,
      categories: {
        ...prev.categories,
        [cat]: {
          ...prev.categories[cat],
          [field]: checked
        }
      }
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSavePreferences || saving) return;
    setSaving(true);
    setNotice("");
    setErrorMsg("");
    try {
      await onSavePreferences(mergeNotificationPreferences(draft, uid));
      setNotice("Personal notification preferences saved.");
      setTimeout(() => setNotice(""), 4000);
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to save notification preferences.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-4">
      {notice && (
        <div className="bg-[var(--erp-success-soft)] border border-[var(--erp-success-border)] text-[var(--erp-success-ink)] px-3 py-2 rounded-[10px] text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[var(--erp-success)] shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {errorMsg && (
        <div className="bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] text-[var(--erp-danger-ink)] px-3 py-2 rounded-[10px] text-xs font-semibold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-[var(--erp-danger)] shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className={`grid grid-cols-1 ${compact ? "sm:grid-cols-3" : "md:grid-cols-3"} gap-3`}>
        <div className="erp-subcard p-3 flex items-center justify-between gap-2 text-xs">
          <div>
            <div className="font-bold text-erp-ink flex items-center gap-1.5">
              <Bell className="w-3.5 h-3.5 text-erp-primary" />
              <span>In-App Bell</span>
            </div>
            <p className="text-[10px] text-erp-muted mt-0.5">Active for critical notices</p>
          </div>
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-bold bg-[var(--erp-primary-soft)] text-erp-primary border-[var(--erp-primary-soft-border)]">
            <Lock className="w-2.5 h-2.5" /> ON
          </span>
        </div>

        <label className="erp-subcard p-3 flex items-center justify-between gap-2 text-xs cursor-pointer">
          <div>
            <div className="font-bold text-erp-ink flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5 text-erp-primary" />
              <span>Email Channel</span>
            </div>
            <p className="text-[10px] text-erp-muted mt-0.5">Receive email alerts</p>
          </div>
          <input
            type="checkbox"
            checked={draft.emailEnabled}
            onChange={(e) => setDraft((prev) => ({ ...prev, emailEnabled: e.target.checked }))}
            className="w-4 h-4 rounded border-erp-border accent-[var(--erp-primary)]"
          />
        </label>

        <label className="erp-subcard p-3 flex items-center justify-between gap-2 text-xs cursor-pointer">
          <div>
            <div className="font-bold text-erp-ink flex items-center gap-1.5">
              <Phone className="w-3.5 h-3.5 text-erp-primary" />
              <span>SMS Channel</span>
            </div>
            <p className="text-[10px] text-erp-muted mt-0.5">Urgent &amp; reminder SMS</p>
          </div>
          <input
            type="checkbox"
            checked={draft.smsEnabled}
            onChange={(e) => setDraft((prev) => ({ ...prev, smsEnabled: e.target.checked }))}
            className="w-4 h-4 rounded border-erp-border accent-[var(--erp-primary)]"
          />
        </label>
      </div>

      <div className="erp-table-wrap overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="erp-table-head text-[10px] uppercase tracking-wider font-bold">
              <th className="p-3">Category</th>
              <th className="p-3 text-center">In-App</th>
              <th className="p-3 text-center">Email</th>
              <th className="p-3 text-center">SMS</th>
            </tr>
          </thead>
          <tbody>
            {NOTIFICATION_CATEGORIES.map((cat) => {
              const pref = draft.categories[cat];
              const isCritical = CRITICAL_NOTIFICATION_CATEGORIES.includes(cat);
              return (
                <tr key={cat} className="erp-table-row">
                  <td className="p-3">
                    <div className="font-semibold text-erp-ink flex items-center gap-2">
                      <span>{cat}</span>
                      {isCritical && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9px] font-bold bg-[var(--erp-warning-soft)] text-[var(--erp-warning-ink)] border-[var(--erp-warning-border)]">
                          <Lock className="w-2.5 h-2.5" /> Locked ON (Critical)
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="p-3 text-center">
                    <input
                      type="checkbox"
                      aria-label={`${cat} In-App`}
                      checked={isCritical ? true : pref.inApp}
                      disabled={isCritical}
                      onChange={(e) => handleToggleCategory(cat, "inApp", e.target.checked)}
                      className="w-4 h-4 rounded border-erp-border accent-[var(--erp-primary)] disabled:opacity-60"
                    />
                  </td>
                  <td className="p-3 text-center">
                    <input
                      type="checkbox"
                      aria-label={`${cat} Email`}
                      checked={pref.email}
                      disabled={!draft.emailEnabled}
                      onChange={(e) => handleToggleCategory(cat, "email", e.target.checked)}
                      className="w-4 h-4 rounded border-erp-border accent-[var(--erp-primary)] disabled:opacity-50"
                    />
                  </td>
                  <td className="p-3 text-center">
                    <input
                      type="checkbox"
                      aria-label={`${cat} SMS`}
                      checked={pref.sms}
                      disabled={!draft.smsEnabled}
                      onChange={(e) => handleToggleCategory(cat, "sms", e.target.checked)}
                      className="w-4 h-4 rounded border-erp-border accent-[var(--erp-primary)] disabled:opacity-50"
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {onSavePreferences && (
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="erp-btn-primary px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{saving ? "Saving..." : "Save Notification Preferences"}</span>
          </button>
        </div>
      )}
    </form>
  );
}

interface NotificationsModuleProps {
  currentUser?: User | null;
  notifications: Notification[];
  rules?: NotificationRule[];
  templates?: NotificationTemplate[];
  preferences?: NotificationPreference | null;
  notificationLogs?: NotificationLog[];
  settings?: InstituteSettings | null;
  onTriggerReminders: () => void;
  reminderStatus: string;
  onMarkRead?: (notification: Notification) => Promise<void>;
  onMarkAllRead?: () => Promise<void>;
  onNavigateLink?: (link: NonNullable<Notification["link"]>) => void;
  onSavePreferences?: (prefs: NotificationPreference) => Promise<void>;
  onSaveRule?: (rule: NotificationRule) => Promise<void>;
  onSaveTemplate?: (template: NotificationTemplate) => Promise<void>;
  onSendTestNotification?: (payload: {
    ruleId: string;
    recipientName: string;
    recipientEmail: string;
    recipientPhone: string;
    amountText: string;
    monthText: string;
    batchText: string;
    courseText: string;
  }) => Promise<{
    deduped: boolean;
    skippedDeleted: boolean;
    dispatchedChannels: NotificationChannel[];
    deferredChannels: NotificationChannel[];
    skipped: Array<{ channel: NotificationChannel; reason: string }>;
  }>;
  onOpenSettings?: () => void;
  canManageRules?: boolean;
  canTriggerScan?: boolean;
  onOpenExport?: (opts: {
    scope?: ExportScope;
    filters?: ExportFilters;
    selectedIds?: string[];
  }) => void;
}

type NotificationsSubTab = "inbox" | "preferences" | "rules" | "logs";

export default function NotificationsModule({
  currentUser,
  notifications,
  rules,
  templates,
  preferences,
  notificationLogs = [],
  settings,
  onTriggerReminders,
  reminderStatus,
  onMarkRead,
  onMarkAllRead,
  onNavigateLink,
  onSavePreferences,
  onSaveRule,
  onSaveTemplate,
  onSendTestNotification,
  onOpenSettings,
  canManageRules,
  canTriggerScan = true,
  onOpenExport
}: NotificationsModuleProps) {
  const isAdminViewer = currentUser ? isAdminOrSuperRole(currentUser.role) : true;
  const isSuperAdmin = canManageRules ?? (currentUser ? isSuperAdminRole(currentUser.role) : false);

  const activeRules = rules && rules.length > 0 ? rules : DEFAULT_NOTIFICATION_RULES;
  const activeTemplates = templates && templates.length > 0 ? templates : DEFAULT_NOTIFICATION_TEMPLATES;

  const [subTab, setSubTab] = useState<NotificationsSubTab>("inbox");
  const [categoryFilter, setCategoryFilter] = useState<"All" | "Unread" | NotificationCategory>("All");
  const [dateWindow, setDateWindow] = useState<"all" | "today" | "7d" | "30d">("all");
  const [notifSearch, setNotifSearch] = useState("");
  const [selectedNotifIds, setSelectedNotifIds] = useState<string[]>([]);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  // Rule & template editor state
  const [savingRuleId, setSavingRuleId] = useState<string | null>(null);
  const [ruleBanner, setRuleBanner] = useState("");
  const [ruleError, setRuleError] = useState("");
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(activeTemplates[0]?.id || "");
  const [templateDraft, setTemplateDraft] = useState<NotificationTemplate | null>(
    activeTemplates[0] || null
  );
  const [savingTemplate, setSavingTemplate] = useState(false);

  // Delivery log & test trigger state
  const [logStatusFilter, setLogStatusFilter] = useState<"all" | "queued" | "sent" | "failed" | "read">("all");
  const [logChannelFilter, setLogChannelFilter] = useState<"all" | NotificationChannel>("all");
  const [testRuleId, setTestRuleId] = useState<string>(activeRules[0]?.id || "rule-payroll-generated");
  const [testRecipientName, setTestRecipientName] = useState(currentUser?.name || "Aarav Sharma");
  const [testRecipientEmail, setTestRecipientEmail] = useState(currentUser?.email || "trainer@bugspotter.in");
  const [testRecipientPhone, setTestRecipientPhone] = useState("+91 98204 11223");
  const [testAmount, setTestAmount] = useState("₹45,000");
  const [testMonth, setTestMonth] = useState(new Date().toISOString().slice(0, 7));
  const [testBatch, setTestBatch] = useState("SDET-Morning-01");
  const [testCourse, setTestCourse] = useState("Full-Stack QA Automation");
  const [sendingTest, setSendingTest] = useState(false);
  const [testResultMsg, setTestResultMsg] = useState("");
  const [testErrorMsg, setTestErrorMsg] = useState("");

  useEffect(() => {
    const match = activeTemplates.find((t) => t.id === selectedTemplateId) || activeTemplates[0];
    if (match) {
      setSelectedTemplateId(match.id);
      setTemplateDraft({ ...match });
    }
  }, [selectedTemplateId, activeTemplates]);

  const unreadCount = useMemo(() => notifications.filter((n) => !n.read).length, [notifications]);

  const filteredNotifs = useMemo(() => {
    const q = notifSearch.trim().toLowerCase();
    const nowMs = Date.now();
    return notifications.filter((notif) => {
      if (categoryFilter === "Unread" && notif.read) return false;
      if (
        categoryFilter !== "All" &&
        categoryFilter !== "Unread" &&
        (notif.category || "System") !== categoryFilter
      ) {
        return false;
      }

      if (dateWindow !== "all") {
        const tsMs = new Date(notif.timestamp).getTime();
        if (!Number.isNaN(tsMs)) {
          if (dateWindow === "today") {
            const todayIso = new Date().toISOString().slice(0, 10);
            if (!String(notif.timestamp).startsWith(todayIso)) return false;
          } else if (dateWindow === "7d" && nowMs - tsMs > 7 * 86400000) {
            return false;
          } else if (dateWindow === "30d" && nowMs - tsMs > 30 * 86400000) {
            return false;
          }
        }
      }

      if (q) {
        const hay = `${notif.title} ${notif.message} ${notif.category || ""} ${notif.actorName || ""} ${
          notif.recipientEmail || ""
        }`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [notifications, categoryFilter, dateWindow, notifSearch]);

  const filteredLogs = useMemo(() => {
    return notificationLogs.filter((entry) => {
      if (logStatusFilter !== "all" && entry.status !== logStatusFilter) return false;
      if (logChannelFilter !== "all" && entry.channel !== logChannelFilter) return false;
      return true;
    });
  }, [notificationLogs, logStatusFilter, logChannelFilter]);

  const smsStats = useMemo(() => getSmsAllowanceStatus(settings), [settings]);
  const quietNow = useMemo(
    () =>
      isWithinQuietHours(
        new Date(),
        settings?.quietHoursStart || DEFAULT_QUIET_HOURS_START,
        settings?.quietHoursEnd || DEFAULT_QUIET_HOURS_END
      ),
    [settings]
  );

  const payrollPrivacyWarning = useMemo(() => {
    if (!templateDraft || templateDraft.category !== "Payroll") return "";
    const externalText = `${templateDraft.emailSubject} ${templateDraft.emailBody} ${templateDraft.smsBody}`;
    if (/(\{amount\}|₹|\brs\.?|\binr\b|\b\d{3,}\b)/i.test(externalText)) {
      return "Payroll privacy rule active: numbers/salary amounts detected in Email/SMS fields will be automatically sanitized at dispatch to protect compensation confidentiality.";
    }
    return "";
  }, [templateDraft]);

  const handleMarkSingleRead = async (notif: Notification) => {
    if (!onMarkRead || notif.read || markingId) return;
    setMarkingId(notif.id);
    try {
      await onMarkRead(notif);
    } finally {
      setMarkingId(null);
    }
  };

  const handleMarkAll = async () => {
    if (!onMarkAllRead || markingAll || unreadCount === 0) return;
    setMarkingAll(true);
    try {
      await onMarkAllRead();
    } finally {
      setMarkingAll(false);
    }
  };

  const handleToggleRuleEnabled = async (rule: NotificationRule) => {
    if (!isSuperAdmin || !onSaveRule || savingRuleId) return;
    setSavingRuleId(rule.id);
    setRuleBanner("");
    setRuleError("");
    try {
      await onSaveRule({ ...rule, enabled: !rule.enabled });
      setRuleBanner(`Rule "${rule.name}" ${!rule.enabled ? "enabled" : "disabled"}.`);
    } catch (err: any) {
      setRuleError(err?.message || "Failed to update notification rule.");
    } finally {
      setSavingRuleId(null);
    }
  };

  const handleToggleRuleChannel = async (rule: NotificationRule, channel: NotificationChannel) => {
    if (!isSuperAdmin || !onSaveRule || savingRuleId) return;
    const hasChannel = rule.channels.includes(channel);
    const nextChannels = hasChannel
      ? rule.channels.filter((c) => c !== channel)
      : [...rule.channels, channel];
    if (nextChannels.length === 0) {
      setRuleError("At least one delivery channel must stay selected on an active rule.");
      return;
    }
    setSavingRuleId(rule.id);
    setRuleBanner("");
    setRuleError("");
    try {
      await onSaveRule({ ...rule, channels: nextChannels });
      setRuleBanner(`Updated channels for "${rule.name}".`);
    } catch (err: any) {
      setRuleError(err?.message || "Failed to update rule channels.");
    } finally {
      setSavingRuleId(null);
    }
  };

  const handleToggleRuleQuietHours = async (rule: NotificationRule) => {
    if (!isSuperAdmin || !onSaveRule || savingRuleId) return;
    setSavingRuleId(rule.id);
    setRuleBanner("");
    setRuleError("");
    try {
      await onSaveRule({ ...rule, respectQuietHours: !rule.respectQuietHours });
      setRuleBanner(`Quiet hours preference updated for "${rule.name}".`);
    } catch (err: any) {
      setRuleError(err?.message || "Failed to update rule quiet hours setting.");
    } finally {
      setSavingRuleId(null);
    }
  };

  const handleSaveTemplateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin || !onSaveTemplate || !templateDraft || savingTemplate) return;
    setSavingTemplate(true);
    setRuleBanner("");
    setRuleError("");
    try {
      await onSaveTemplate(templateDraft);
      setRuleBanner(`Saved template "${templateDraft.name}".`);
    } catch (err: any) {
      setRuleError(err?.message || "Failed to save template.");
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleDispatchTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSendTestNotification || sendingTest) return;
    setSendingTest(true);
    setTestResultMsg("");
    setTestErrorMsg("");
    try {
      const res = await onSendTestNotification({
        ruleId: testRuleId,
        recipientName: testRecipientName.trim() || "Test Recipient",
        recipientEmail: testRecipientEmail.trim(),
        recipientPhone: testRecipientPhone.trim(),
        amountText: testAmount.trim() || "₹0",
        monthText: testMonth.trim() || new Date().toISOString().slice(0, 7),
        batchText: testBatch.trim() || "Default Batch",
        courseText: testCourse.trim() || "QA Program"
      });
      if (res.skippedDeleted) {
        setTestResultMsg("Skipped: Target record is marked isDeleted: true (Recycle Bin rule enforced).");
      } else if (res.deduped) {
        setTestResultMsg("Skipped: Deduplication guard blocked a duplicate within the rule's dedupe period.");
      } else {
        const parts: string[] = [];
        if (res.dispatchedChannels.length > 0) {
          parts.push(`Sent: ${res.dispatchedChannels.join(", ")}`);
        }
        if (res.deferredChannels.length > 0) {
          parts.push(`Queued for Quiet Hours: ${res.deferredChannels.join(", ")}`);
        }
        if (res.skipped.length > 0) {
          parts.push(
            `Skipped (${res.skipped.map((s) => `${s.channel}: ${s.reason}`).join("; ")})`
          );
        }
        setTestResultMsg(parts.join(" | ") || "Notification check finished.");
      }
    } catch (err: any) {
      setTestErrorMsg(err?.message || "Test notification dispatch failed.");
    } finally {
      setSendingTest(false);
    }
  };

  return (
    <div id="notifications-setup" className="space-y-6">
      {/* Sub-tab navigation inside existing Notifications page */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-erp-border pb-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSubTab("inbox")}
            className={`px-3.5 py-2 text-xs font-semibold transition-all rounded-[10px] inline-flex items-center gap-1.5 cursor-pointer ${
              subTab === "inbox"
                ? "erp-sidebar-active"
                : "text-erp-muted hover:text-erp-ink hover:bg-[var(--erp-bg-hover)]"
            }`}
          >
            <Bell className="w-4 h-4" />
            <span>Inbox &amp; Feed</span>
            {unreadCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[var(--erp-danger)] text-white">
                {unreadCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setSubTab("preferences")}
            className={`px-3.5 py-2 text-xs font-semibold transition-all rounded-[10px] inline-flex items-center gap-1.5 cursor-pointer ${
              subTab === "preferences"
                ? "erp-sidebar-active"
                : "text-erp-muted hover:text-erp-ink hover:bg-[var(--erp-bg-hover)]"
            }`}
          >
            <Sliders className="w-4 h-4" />
            <span>My Preferences</span>
          </button>

          {isAdminViewer && (
            <>
              <button
                type="button"
                onClick={() => setSubTab("rules")}
                className={`px-3.5 py-2 text-xs font-semibold transition-all rounded-[10px] inline-flex items-center gap-1.5 cursor-pointer ${
                  subTab === "rules"
                    ? "erp-sidebar-active"
                    : "text-erp-muted hover:text-erp-ink hover:bg-[var(--erp-bg-hover)]"
                }`}
              >
                <ListChecks className="w-4 h-4" />
                <span>Rules &amp; Templates</span>
              </button>

              <button
                type="button"
                onClick={() => setSubTab("logs")}
                className={`px-3.5 py-2 text-xs font-semibold transition-all rounded-[10px] inline-flex items-center gap-1.5 cursor-pointer ${
                  subTab === "logs"
                    ? "erp-sidebar-active"
                    : "text-erp-muted hover:text-erp-ink hover:bg-[var(--erp-bg-hover)]"
                }`}
              >
                <Activity className="w-4 h-4" />
                <span>Engine &amp; Delivery Log ({notificationLogs.length})</span>
              </button>
            </>
          )}
        </div>

        {onOpenSettings && isSuperAdmin && (
          <button
            type="button"
            onClick={onOpenSettings}
            className="erp-btn-secondary px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>Provider &amp; Cap Settings</span>
          </button>
        )}
      </div>

      {/* TAB 1: INBOX & FEED */}
      {subTab === "inbox" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 space-y-6">
            <div className="erp-card p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between border-b border-erp-border pb-4 gap-3">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 bg-[var(--erp-primary-soft)] text-erp-primary rounded-[12px] shrink-0">
                    <Bell className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-bold text-erp-ink text-base">Notification Inbox &amp; System Feed</h3>
                    <p className="text-xs text-erp-muted">
                      Role-scoped alerts across payroll, fee dues, approvals, batches, and operations.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {onMarkAllRead && unreadCount > 0 && (
                    <button
                      type="button"
                      disabled={markingAll}
                      onClick={handleMarkAll}
                      className="erp-btn-secondary px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-[var(--erp-success)]" />
                      <span>{markingAll ? "Marking..." : `Mark All Read (${unreadCount})`}</span>
                    </button>
                  )}

                  {onOpenExport && (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenExport({
                          scope:
                            selectedNotifIds.length > 0
                              ? "selected"
                              : notifSearch.trim()
                              ? "filtered"
                              : "all",
                          selectedIds: selectedNotifIds,
                          filters: notifSearch.trim() ? { studentQuery: notifSearch.trim() } : {}
                        })
                      }
                      className="erp-btn-secondary px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>
                        {selectedNotifIds.length > 0 ? `Export (${selectedNotifIds.length})` : "Export Logs"}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {/* Category filter tabs */}
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                {(["All", "Unread", ...NOTIFICATION_CATEGORIES] as const).map((cat) => {
                  const active = categoryFilter === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategoryFilter(cat)}
                      className={`px-2.5 py-1 rounded-[8px] border font-semibold transition-all cursor-pointer ${
                        active
                          ? "bg-[var(--erp-primary-soft)] text-erp-primary border-[var(--erp-primary-soft-border)]"
                          : "bg-[var(--erp-bg-subtle)] text-erp-muted border-erp-border hover:text-erp-ink"
                      }`}
                    >
                      {cat}
                      {cat === "Unread" && unreadCount > 0 ? ` (${unreadCount})` : ""}
                    </button>
                  );
                })}
              </div>

              {/* Search & Date filter */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 text-xs">
                <div className="relative sm:col-span-8">
                  <Search className="w-4 h-4 text-erp-muted absolute left-3 top-2.5" />
                  <input
                    type="text"
                    placeholder="Search notifications, categories, actor, or messages..."
                    value={notifSearch}
                    onChange={(e) => setNotifSearch(e.target.value)}
                    className="erp-input w-full pl-9 pr-3 py-2 text-xs"
                  />
                </div>
                <select
                  aria-label="Filter notifications by date window"
                  value={dateWindow}
                  onChange={(e) => setDateWindow(e.target.value as any)}
                  className="erp-input sm:col-span-4 px-3 py-2 text-xs"
                >
                  <option value="all">All Dates</option>
                  <option value="today">Today</option>
                  <option value="7d">Last 7 Days</option>
                  <option value="30d">Last 30 Days</option>
                </select>
              </div>

              {onOpenExport && filteredNotifs.length > 0 && (
                <div className="flex items-center justify-between text-[11px] text-erp-muted">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={filteredNotifs.every((n) => selectedNotifIds.includes(n.id))}
                      onChange={(e) =>
                        setSelectedNotifIds(e.target.checked ? filteredNotifs.map((n) => n.id) : [])
                      }
                      className="rounded border-erp-border accent-[var(--erp-primary)]"
                    />
                    <span className="tabular-nums">Select all visible ({filteredNotifs.length})</span>
                  </label>
                  {selectedNotifIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedNotifIds([])}
                      className="text-erp-primary font-semibold hover:underline tabular-nums"
                    >
                      Clear ({selectedNotifIds.length})
                    </button>
                  )}
                </div>
              )}

              <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
                {filteredNotifs.length > 0 ? (
                  filteredNotifs.map((notif, idx) => {
                    const isWarning =
                      notif.type === "warning" ||
                      notif.priority === "critical" ||
                      notif.priority === "high";
                    const isSuccess = notif.type === "success";
                    const actorLabel = formatActorAttribution(notif.actorName, notif.actorRole);

                    return (
                      <div
                        key={notif.id || idx}
                        className={`p-3.5 rounded-[12px] border transition-all text-xs flex gap-3 items-start ${
                          !notif.read
                            ? isWarning
                              ? "bg-[var(--erp-danger-soft)] border-[var(--erp-danger-border)] text-erp-ink"
                              : "bg-[var(--erp-primary-soft)] border-[var(--erp-primary-soft-border)] text-erp-ink"
                            : "bg-[var(--erp-bg-subtle)] border-erp-border text-erp-ink opacity-90"
                        }`}
                      >
                        {onOpenExport && (
                          <input
                            type="checkbox"
                            aria-label={`Select notification ${notif.title}`}
                            checked={selectedNotifIds.includes(notif.id)}
                            onChange={(e) =>
                              setSelectedNotifIds((prev) =>
                                e.target.checked
                                  ? [...prev, notif.id]
                                  : prev.filter((id) => id !== notif.id)
                              )
                            }
                            className="mt-1 rounded border-erp-border accent-[var(--erp-primary)] shrink-0"
                          />
                        )}

                        <div className="shrink-0 mt-0.5">
                          {isWarning ? (
                            <AlertTriangle className="w-4 h-4 text-[var(--erp-danger)]" />
                          ) : isSuccess ? (
                            <Sparkles className="w-4 h-4 text-erp-primary" />
                          ) : (
                            <Info className="w-4 h-4 text-erp-muted" />
                          )}
                        </div>

                        <div className="space-y-1.5 min-w-0 flex-1">
                          <div className="flex flex-wrap justify-between items-start gap-2">
                            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                              {!notif.read && (
                                <span
                                  title="Unread"
                                  className="w-2 h-2 rounded-full bg-erp-primary inline-block shrink-0"
                                ></span>
                              )}
                              <span className="font-bold text-erp-ink">{notif.title}</span>
                              {notif.category && (
                                <span className="px-1.5 py-0.5 rounded border border-erp-border bg-erp-card text-[10px] font-semibold text-erp-muted">
                                  {notif.category}
                                </span>
                              )}
                              {notif.priority && (
                                <span
                                  className={`px-1.5 py-0.5 rounded border text-[9px] font-bold uppercase ${getPriorityBadgeClass(
                                    notif.priority
                                  )}`}
                                >
                                  {notif.priority}
                                </span>
                              )}
                            </div>

                            <span className="text-[10px] text-erp-muted font-mono tabular-nums shrink-0">
                              {formatTimestampReadable(notif.timestamp)}
                            </span>
                          </div>

                          <p className="leading-relaxed text-erp-muted">{notif.message}</p>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <div className="flex flex-wrap items-center gap-2 text-[10px] text-erp-muted">
                              {actorLabel && <span className="font-medium">{actorLabel}</span>}
                              {notif.channels && notif.channels.length > 0 && (
                                <span className="font-mono uppercase">
                                  via {notif.channels.join(" · ")}
                                </span>
                              )}
                              {notif.read && notif.readAt && (
                                <span className="text-[var(--erp-success-ink)]">
                                  Read {formatTimestampReadable(notif.readAt)}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-2">
                              {notif.link?.tab && onNavigateLink && (
                                <button
                                  type="button"
                                  onClick={() => onNavigateLink(notif.link!)}
                                  className="text-[11px] font-semibold text-erp-primary hover:underline inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <span>Open {notif.link.label || notif.link.tab}</span>
                                  <ExternalLink className="w-3 h-3" />
                                </button>
                              )}
                              {!notif.read && onMarkRead && (
                                <button
                                  type="button"
                                  disabled={markingId === notif.id}
                                  onClick={() => handleMarkSingleRead(notif)}
                                  className="erp-btn-secondary px-2 py-1 text-[10px] font-semibold cursor-pointer disabled:opacity-50"
                                >
                                  {markingId === notif.id ? "Marking..." : "Mark Read"}
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <p className="text-center text-xs text-erp-muted py-10">
                    No notifications match your selected category or search filters.
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* RIGHT SIDEBAR */}
          <div className="lg:col-span-4 space-y-6">
            {canTriggerScan && (
              <div className="erp-card p-6 space-y-4">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 bg-[var(--erp-warning-soft)] text-[var(--erp-warning)] rounded-[10px] shrink-0">
                    <Clock className="w-4 h-4" />
                  </div>
                  <h4 className="text-sm font-bold text-erp-ink">Trigger Installment Checks</h4>
                </div>

                <p className="text-xs text-erp-muted leading-relaxed">
                  Scan active students (automatically excluding Recycle Bin records) for upcoming (T-3 days)
                  and overdue installments, dispatching Email/SMS receipts &amp; alerts safely within caps.
                </p>

                <button
                  type="button"
                  onClick={onTriggerReminders}
                  className="erp-btn-primary w-full py-2.5 text-xs font-semibold block text-center cursor-pointer"
                >
                  Run Fee Due &amp; Overdue Reminder Scan
                </button>

                {reminderStatus && (
                  <div className="bg-[var(--erp-primary-soft)] border border-[var(--erp-primary-soft-border)] p-3 rounded-[10px] text-xs font-semibold text-erp-ink leading-relaxed">
                    {reminderStatus}
                  </div>
                )}
              </div>
            )}

            <div className="erp-card p-6 space-y-4">
              <div className="flex items-center gap-2.5 border-b border-erp-border pb-3">
                <div className="p-2 bg-[var(--erp-primary-soft)] text-erp-primary rounded-[10px] shrink-0">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-erp-ink">Engine Status &amp; Guardrails</h4>
                  <p className="text-[10px] text-erp-muted">Live channel &amp; quiet-hours posture</p>
                </div>
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="erp-subcard p-3 flex justify-between items-center">
                  <span className="text-erp-muted font-medium">Master Engine</span>
                  <span
                    className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase ${
                      settings?.notificationsEnabled !== false
                        ? "bg-[var(--erp-success-soft)] text-[var(--erp-success-ink)] border-[var(--erp-success-border)]"
                        : "bg-[var(--erp-danger-soft)] text-[var(--erp-danger-ink)] border-[var(--erp-danger-border)]"
                    }`}
                  >
                    {settings?.notificationsEnabled !== false ? "Active" : "Paused"}
                  </span>
                </div>

                <div className="erp-subcard p-3 flex justify-between items-center">
                  <span className="text-erp-muted font-medium">Quiet Hours (IST)</span>
                  <span className="font-mono font-semibold text-erp-ink text-[11px]">
                    {settings?.quietHoursStart || DEFAULT_QUIET_HOURS_START}–
                    {settings?.quietHoursEnd || DEFAULT_QUIET_HOURS_END}{" "}
                    <span className="text-[10px] text-erp-muted">({quietNow ? "Quiet Now" : "Day"})</span>
                  </span>
                </div>

                <div className="erp-subcard p-3 flex justify-between items-center">
                  <span className="text-erp-muted font-medium">Email Provider</span>
                  <span className="font-mono font-semibold text-erp-ink uppercase text-[11px]">
                    {settings?.emailAlertsEnabled === false
                      ? "Disabled"
                      : settings?.emailProvider && settings.emailProvider !== "disabled"
                      ? settings.emailProvider
                      : "Dry-Run / In-App"}
                  </span>
                </div>

                <div className="erp-subcard p-3 flex justify-between items-center">
                  <span className="text-erp-muted font-medium">SMS Cap (Today)</span>
                  <span className="font-mono font-semibold text-erp-ink tabular-nums text-[11px]">
                    {smsStats.dailyUsed} / {smsStats.cap || DEFAULT_DAILY_SMS_CAP}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: PERSONAL PREFERENCES */}
      {subTab === "preferences" && (
        <div className="erp-card p-6 space-y-4">
          <div className="border-b border-erp-border pb-4">
            <h3 className="text-base font-bold text-erp-ink">My Notification Preferences</h3>
            <p className="text-xs text-erp-muted mt-0.5">
              Choose which channels you want for each alert category. Critical In-App categories (Payroll, Fees,
              Approvals) remain locked ON so urgent actions are never missed.
            </p>
          </div>

          <NotificationPreferencesPanel
            uid={currentUser?.uid || currentUser?.id || "current"}
            preferences={preferences}
            onSavePreferences={onSavePreferences}
          />
        </div>
      )}

      {/* TAB 3: RULES & TEMPLATES */}
      {subTab === "rules" && isAdminViewer && (
        <div className="space-y-6">
          {!isSuperAdmin && (
            <div className="bg-[var(--erp-warning-soft)] border border-[var(--erp-warning-border)] text-[var(--erp-warning-ink)] px-4 py-2.5 rounded-[10px] text-xs font-medium">
              View-only mode: Only Super Admin can enable/disable rules, modify channels, or edit message templates.
            </div>
          )}

          {ruleBanner && (
            <div className="bg-[var(--erp-success-soft)] border border-[var(--erp-success-border)] text-[var(--erp-success-ink)] px-4 py-2.5 rounded-[10px] text-xs font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[var(--erp-success)] shrink-0" />
              <span>{ruleBanner}</span>
            </div>
          )}

          {ruleError && (
            <div className="bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] text-[var(--erp-danger-ink)] px-4 py-2.5 rounded-[10px] text-xs font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-[var(--erp-danger)] shrink-0" />
              <span>{ruleError}</span>
            </div>
          )}

          <div className="erp-card p-6 space-y-4">
            <div className="border-b border-erp-border pb-3">
              <h3 className="text-base font-bold text-erp-ink">Trigger Matrix ({activeRules.length} Rules)</h3>
              <p className="text-xs text-erp-muted">
                Event-driven and scheduled notification rules with priority, deduplication window, and quiet hours.
              </p>
            </div>

            <div className="erp-table-wrap overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="erp-table-head text-[10px] uppercase tracking-wider font-bold">
                    <th className="p-3">Rule &amp; Category</th>
                    <th className="p-3">Recipients</th>
                    <th className="p-3">Trigger &amp; Dedupe</th>
                    <th className="p-3">Priority</th>
                    <th className="p-3">Channels</th>
                    <th className="p-3 text-center">Quiet Hours</th>
                    <th className="p-3 text-center">Enabled</th>
                  </tr>
                </thead>
                <tbody>
                  {activeRules.map((rule) => (
                    <tr key={rule.id} className="erp-table-row">
                      <td className="p-3 max-w-xs">
                        <div className="font-bold text-erp-ink">{rule.name}</div>
                        <div className="text-[11px] text-erp-muted mt-0.5">{rule.description}</div>
                        <span className="inline-block mt-1 px-1.5 py-0.5 rounded border border-erp-border bg-[var(--erp-bg-subtle)] text-[10px] font-semibold text-erp-ink">
                          {rule.category}
                        </span>
                      </td>
                      <td className="p-3 font-mono text-[10px] text-erp-muted">
                        {rule.recipientRoles.join(", ")}
                      </td>
                      <td className="p-3 text-[11px]">
                        <div className="font-semibold text-erp-ink capitalize">{rule.triggerType}</div>
                        {rule.scheduleCron && (
                          <div className="font-mono text-[10px] text-erp-muted">{rule.scheduleCron} IST</div>
                        )}
                        <div className="text-[10px] text-erp-muted">Dedupe: {rule.dedupePeriod}</div>
                      </td>
                      <td className="p-3">
                        <span
                          className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase ${getPriorityBadgeClass(
                            rule.priority
                          )}`}
                        >
                          {rule.priority}
                        </span>
                      </td>
                      <td className="p-3">
                        <div className="flex flex-wrap gap-1.5">
                          {(["in_app", "email", "sms"] as NotificationChannel[]).map((ch) => {
                            const active = rule.channels.includes(ch);
                            return (
                              <button
                                key={ch}
                                type="button"
                                disabled={!isSuperAdmin || savingRuleId === rule.id}
                                onClick={() => handleToggleRuleChannel(rule, ch)}
                                className={`px-2 py-0.5 rounded border text-[10px] font-semibold uppercase transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                                  active
                                    ? "bg-[var(--erp-primary-soft)] text-erp-primary border-[var(--erp-primary-soft-border)]"
                                    : "bg-[var(--erp-bg-subtle)] text-erp-muted border-erp-border"
                                }`}
                              >
                                {ch.replace("_", "-")}
                              </button>
                            );
                          })}
                        </div>
                      </td>
                      <td className="p-3 text-center">
                        <button
                          type="button"
                          disabled={!isSuperAdmin || savingRuleId === rule.id}
                          onClick={() => handleToggleRuleQuietHours(rule)}
                          className={`px-2 py-0.5 rounded border text-[10px] font-semibold cursor-pointer disabled:opacity-60 ${
                            rule.respectQuietHours
                              ? "bg-[var(--erp-primary-soft)] text-erp-primary border-[var(--erp-primary-soft-border)]"
                              : "bg-[var(--erp-bg-subtle)] text-erp-muted border-erp-border"
                          }`}
                        >
                          {rule.respectQuietHours ? "Respect" : "Bypass"}
                        </button>
                      </td>
                      <td className="p-3 text-center">
                        <input
                          type="checkbox"
                          aria-label={`Toggle rule ${rule.name}`}
                          disabled={!isSuperAdmin || savingRuleId === rule.id}
                          checked={rule.enabled}
                          onChange={() => handleToggleRuleEnabled(rule)}
                          className="w-4 h-4 rounded border-erp-border accent-[var(--erp-primary)] cursor-pointer disabled:opacity-60"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* TEMPLATE EDITOR */}
          <div className="erp-card p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-erp-border pb-3">
              <div>
                <h3 className="text-base font-bold text-erp-ink">Template Editor &amp; DLT Mapping</h3>
                <p className="text-xs text-erp-muted">
                  Customize in-app, email, and SMS copy using variables:{" "}
                  <span className="font-mono text-erp-ink">
                    {TEMPLATE_VARIABLES.map((v) => `{${v}}`).join(", ")}
                  </span>
                </p>
              </div>

              <select
                aria-label="Select notification template"
                value={selectedTemplateId}
                onChange={(e) => setSelectedTemplateId(e.target.value)}
                className="erp-input px-3 py-2 text-xs min-w-[240px]"
              >
                {activeTemplates.map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    {tpl.name} ({tpl.category})
                  </option>
                ))}
              </select>
            </div>

            {templateDraft && (
              <form onSubmit={handleSaveTemplateSubmit} className="space-y-4">
                {payrollPrivacyWarning && (
                  <div className="bg-[var(--erp-warning-soft)] border border-[var(--erp-warning-border)] text-[var(--erp-warning-ink)] px-3.5 py-2.5 rounded-[10px] text-xs font-medium flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{payrollPrivacyWarning}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-erp-muted uppercase">In-App Title</label>
                    <input
                      type="text"
                      disabled={!isSuperAdmin}
                      value={templateDraft.inAppTitle}
                      onChange={(e) =>
                        setTemplateDraft((prev) => (prev ? { ...prev, inAppTitle: e.target.value } : prev))
                      }
                      className="erp-input w-full px-3 py-2 text-xs disabled:opacity-60"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-erp-muted uppercase">
                      DLT Template ID (India SMS)
                    </label>
                    <input
                      type="text"
                      disabled={!isSuperAdmin}
                      value={templateDraft.dltTemplateId || ""}
                      onChange={(e) =>
                        setTemplateDraft((prev) => (prev ? { ...prev, dltTemplateId: e.target.value } : prev))
                      }
                      className="erp-input w-full px-3 py-2 text-xs font-mono disabled:opacity-60"
                    />
                  </div>

                  <div className="space-y-1 md:col-span-2">
                    <label className="text-[11px] font-semibold text-erp-muted uppercase">In-App Body</label>
                    <textarea
                      rows={2}
                      disabled={!isSuperAdmin}
                      value={templateDraft.inAppBody}
                      onChange={(e) =>
                        setTemplateDraft((prev) => (prev ? { ...prev, inAppBody: e.target.value } : prev))
                      }
                      className="erp-input w-full p-2.5 text-xs disabled:opacity-60"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-erp-muted uppercase">Email Subject</label>
                    <input
                      type="text"
                      disabled={!isSuperAdmin}
                      value={templateDraft.emailSubject}
                      onChange={(e) =>
                        setTemplateDraft((prev) => (prev ? { ...prev, emailSubject: e.target.value } : prev))
                      }
                      className="erp-input w-full px-3 py-2 text-xs disabled:opacity-60"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-erp-muted uppercase">SMS Copy</label>
                    <input
                      type="text"
                      disabled={!isSuperAdmin}
                      value={templateDraft.smsBody}
                      onChange={(e) =>
                        setTemplateDraft((prev) => (prev ? { ...prev, smsBody: e.target.value } : prev))
                      }
                      className="erp-input w-full px-3 py-2 text-xs disabled:opacity-60"
                    />
                  </div>

                  <div className="space-y-1 md:col-span-2">
                    <label className="text-[11px] font-semibold text-erp-muted uppercase">Email Body</label>
                    <textarea
                      rows={2}
                      disabled={!isSuperAdmin}
                      value={templateDraft.emailBody}
                      onChange={(e) =>
                        setTemplateDraft((prev) => (prev ? { ...prev, emailBody: e.target.value } : prev))
                      }
                      className="erp-input w-full p-2.5 text-xs disabled:opacity-60"
                    />
                  </div>
                </div>

                {/* Live Template Preview */}
                <div className="erp-subcard p-3.5 text-xs space-y-1">
                  <div className="text-[10px] font-bold uppercase text-erp-muted tracking-wider">
                    Live Sample Preview
                  </div>
                  <div className="font-bold text-erp-ink">
                    {renderTemplateString(templateDraft.inAppTitle, {
                      name: "Riya Verma",
                      amount: "₹12,500",
                      due_date: "2026-04-15",
                      batch: "SDET-Morning",
                      course: "QA Automation",
                      month: "2026-04"
                    })}
                  </div>
                  <div className="text-erp-muted">
                    {renderTemplateString(templateDraft.inAppBody, {
                      name: "Riya Verma",
                      amount: "₹12,500",
                      due_date: "2026-04-15",
                      batch: "SDET-Morning",
                      course: "QA Automation",
                      month: "2026-04"
                    })}
                  </div>
                </div>

                {isSuperAdmin && (
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={savingTemplate}
                      className="erp-btn-primary px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>{savingTemplate ? "Saving Template..." : "Save Template"}</span>
                    </button>
                  </div>
                )}
              </form>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: ENGINE & DELIVERY LOG */}
      {subTab === "logs" && isAdminViewer && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <div className="erp-card p-4 space-y-1">
              <div className="text-[11px] font-semibold text-erp-muted">Notification Engine</div>
              <div className="text-base font-bold text-erp-ink">
                {settings?.notificationsEnabled !== false ? "Active" : "Paused"}
              </div>
              <div className="text-[10px] text-erp-muted">
                Scheduled IST Hour: {String(settings?.notificationSendHourIst ?? 9).padStart(2, "0")}:00
              </div>
            </div>

            <div className="erp-card p-4 space-y-1">
              <div className="text-[11px] font-semibold text-erp-muted">Quiet Hours Window</div>
              <div className="text-base font-bold text-erp-ink font-mono">
                {settings?.quietHoursStart || DEFAULT_QUIET_HOURS_START} –{" "}
                {settings?.quietHoursEnd || DEFAULT_QUIET_HOURS_END}
              </div>
              <div className="text-[10px] text-erp-muted">
                {quietNow ? "Currently inside quiet hours (normal SMS deferred)" : "Outside quiet hours (immediate)"}
              </div>
            </div>

            <div className="erp-card p-4 space-y-1">
              <div className="text-[11px] font-semibold text-erp-muted">Daily SMS Cap</div>
              <div className="text-base font-bold text-erp-ink font-mono tabular-nums">
                {smsStats.dailyUsed} / {smsStats.cap}
              </div>
              <div className="text-[10px] text-erp-muted">Monthly total: {smsStats.monthlyUsed} SMS</div>
            </div>

            <div className="erp-card p-4 space-y-1">
              <div className="text-[11px] font-semibold text-erp-muted">Delivery Providers</div>
              <div className="text-sm font-bold text-erp-ink uppercase font-mono">
                Email: {settings?.emailProvider || "disabled"} · SMS: {settings?.smsProvider || "disabled"}
              </div>
              <div className="text-[10px] text-erp-muted">Dry-run &amp; in-app logs active when disabled</div>
            </div>
          </div>

          {/* TEST DISPATCH FORM */}
          {onSendTestNotification && (
            <div className="erp-card p-6 space-y-4">
              <div className="border-b border-erp-border pb-3">
                <h3 className="text-base font-bold text-erp-ink">Send Test Notification (Engine Diagnostic)</h3>
                <p className="text-xs text-erp-muted">
                  Verify template substitution, Payroll SMS sanitization, Indian mobile formatting, quiet hours deferral,
                  and deduplication logs.
                </p>
              </div>

              {testResultMsg && (
                <div className="bg-[var(--erp-success-soft)] border border-[var(--erp-success-border)] text-[var(--erp-success-ink)] px-3.5 py-2.5 rounded-[10px] text-xs font-semibold">
                  {testResultMsg}
                </div>
              )}
              {testErrorMsg && (
                <div className="bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] text-[var(--erp-danger-ink)] px-3.5 py-2.5 rounded-[10px] text-xs font-semibold">
                  {testErrorMsg}
                </div>
              )}

              <form onSubmit={handleDispatchTest} className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
                <div className="space-y-1 md:col-span-2">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase">Trigger Rule</label>
                  <select
                    value={testRuleId}
                    onChange={(e) => setTestRuleId(e.target.value)}
                    className="erp-input w-full px-3 py-2 text-xs"
                  >
                    {activeRules.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({r.category} · {r.priority})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase">Recipient Name</label>
                  <input
                    type="text"
                    value={testRecipientName}
                    onChange={(e) => setTestRecipientName(e.target.value)}
                    className="erp-input w-full px-3 py-2 text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase">Recipient Email</label>
                  <input
                    type="email"
                    value={testRecipientEmail}
                    onChange={(e) => setTestRecipientEmail(e.target.value)}
                    className="erp-input w-full px-3 py-2 text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase">Indian Mobile</label>
                  <input
                    type="text"
                    value={testRecipientPhone}
                    onChange={(e) => setTestRecipientPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    className="erp-input w-full px-3 py-2 text-xs font-mono"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase">{"{amount}"}</label>
                  <input
                    type="text"
                    value={testAmount}
                    onChange={(e) => setTestAmount(e.target.value)}
                    className="erp-input w-full px-3 py-2 text-xs font-mono"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase">{"{month}"}</label>
                  <input
                    type="text"
                    value={testMonth}
                    onChange={(e) => setTestMonth(e.target.value)}
                    className="erp-input w-full px-3 py-2 text-xs font-mono"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase">{"{batch} / {course}"}</label>
                  <input
                    type="text"
                    value={testBatch}
                    onChange={(e) => {
                      setTestBatch(e.target.value);
                      setTestCourse(e.target.value);
                    }}
                    className="erp-input w-full px-3 py-2 text-xs"
                  />
                </div>

                <div className="md:col-span-4 flex justify-end pt-1">
                  <button
                    type="submit"
                    disabled={sendingTest}
                    className="erp-btn-primary px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{sendingTest ? "Dispatching..." : "Run Test Dispatch"}</span>
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* DELIVERY LOG TABLE */}
          <div className="erp-card p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-erp-border pb-3">
              <div>
                <h3 className="text-base font-bold text-erp-ink">Delivery Log</h3>
                <p className="text-xs text-erp-muted">
                  Tracks every queued, sent, failed, and read dispatch attempt with provider and dedupe key.
                </p>
              </div>
              <div className="flex flex-wrap gap-2 text-xs">
                <select
                  aria-label="Filter log status"
                  value={logStatusFilter}
                  onChange={(e) => setLogStatusFilter(e.target.value as any)}
                  className="erp-input px-3 py-1.5 text-xs"
                >
                  <option value="all">All Statuses</option>
                  <option value="queued">Queued (Quiet Hours)</option>
                  <option value="sent">Sent</option>
                  <option value="failed">Failed</option>
                  <option value="read">Read</option>
                </select>
                <select
                  aria-label="Filter log channel"
                  value={logChannelFilter}
                  onChange={(e) => setLogChannelFilter(e.target.value as any)}
                  className="erp-input px-3 py-1.5 text-xs"
                >
                  <option value="all">All Channels</option>
                  <option value="in_app">In-App</option>
                  <option value="email">Email</option>
                  <option value="sms">SMS</option>
                  <option value="whatsapp">WhatsApp</option>
                </select>
              </div>
            </div>

            <div className="erp-table-wrap overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="erp-table-head text-[10px] uppercase tracking-wider font-bold">
                    <th className="p-3">Time</th>
                    <th className="p-3">Status</th>
                    <th className="p-3">Channel</th>
                    <th className="p-3">Recipient</th>
                    <th className="p-3">Subject / Preview</th>
                    <th className="p-3">Provider &amp; Attempts</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLogs.length > 0 ? (
                    filteredLogs.map((entry) => (
                      <tr key={entry.id} className="erp-table-row">
                        <td className="p-3 font-mono text-[11px] text-erp-muted whitespace-nowrap tabular-nums">
                          {entry.createdAt ? formatTimestampReadable(String(entry.createdAt)) : "—"}
                        </td>
                        <td className="p-3">
                          <span
                            className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase ${getDeliveryStatusBadgeClass(
                              entry.status
                            )}`}
                          >
                            {entry.status}
                          </span>
                          {entry.quietHoursDeferred && (
                            <span className="block text-[9px] text-[var(--erp-warning-ink)] mt-0.5">
                              Quiet Hours Deferred
                            </span>
                          )}
                        </td>
                        <td className="p-3 font-mono uppercase text-[11px] font-semibold text-erp-ink">
                          {entry.channel}
                        </td>
                        <td className="p-3 text-erp-ink">
                          <div>{entry.recipientLabel}</div>
                          <div className="text-[10px] text-erp-muted">{entry.category}</div>
                        </td>
                        <td className="p-3 max-w-xs">
                          <div className="font-semibold text-erp-ink truncate">{entry.subjectOrTitle}</div>
                          <div className="text-[11px] text-erp-muted line-clamp-2">{entry.bodyPreview}</div>
                          {entry.errorMessage && (
                            <div className="text-[10px] text-[var(--erp-danger-ink)] mt-0.5">
                              {entry.errorMessage}
                            </div>
                          )}
                        </td>
                        <td className="p-3 font-mono text-[10px] text-erp-muted">
                          <div>
                            {entry.provider || "in_app"} ({entry.attempts} try)
                          </div>
                          {entry.dedupeKey && <div className="truncate max-w-[160px]">{entry.dedupeKey}</div>}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-erp-muted">
                        No notification delivery logs recorded yet. Run a test dispatch or trigger an event.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
