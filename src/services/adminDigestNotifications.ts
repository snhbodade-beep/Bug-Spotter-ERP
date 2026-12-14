import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  where
} from "firebase/firestore";
import { db } from "../firebase";
import {
  AuditLog,
  Expense,
  FeePayment,
  InstituteSettings,
  NotificationLog,
  NotificationPreference,
  NotificationRule,
  NotificationTemplate,
  SoftDeleteFields,
  Student,
  StudentAttendanceSummary,
  TeacherProfile,
  TrainerPayroll,
  User
} from "../types";
import {
  AdminDailyDigestData,
  SuperAdminAnnualDigestData,
  SuperAdminMonthlyDigestData,
  buildAdminDailyDigestData,
  buildSuperAdminAnnualDigestData,
  buildSuperAdminMonthlyDigestData,
  getDigestTargetUsers,
  mergeNotificationPreferences,
  mergeNotificationRulesWithDefaults,
  mergeNotificationTemplatesWithDefaults,
  resolveEffectiveRuleAndTemplate
} from "../utils/notificationEngine";
import {
  appendAuditLogDoc,
  dispatchEngineNotificationDoc
} from "./erpFirestore";
import { StaffNotificationContext } from "./staffNotifications";

export interface AdminDigestContext extends StaffNotificationContext {
  payments?: FeePayment[];
  expenses?: Expense[];
  trainerPayrolls?: TrainerPayroll[];
  students?: Student[];
  attendanceSummaries?: StudentAttendanceSummary[];
  auditLogs?: AuditLog[];
}

export interface DigestDispatchResult<TData> {
  sentCount: number;
  dedupedCount: number;
  skippedCount: number;
  recipientsEvaluated: number;
  summary: TData;
}

async function fetchSettingsSafe(
  provided?: InstituteSettings | null
): Promise<InstituteSettings | null> {
  if (provided) return provided;
  try {
    const snap = await getDoc(doc(db, "settings", "default"));
    return snap.exists() ? (snap.data() as InstituteSettings) : null;
  } catch {
    return null;
  }
}

async function fetchRulesAndTemplatesSafe(
  providedRules?: NotificationRule[],
  providedTemplates?: NotificationTemplate[]
): Promise<{ rules: NotificationRule[]; templates: NotificationTemplate[] }> {
  let rawRules = providedRules || [];
  let rawTemplates = providedTemplates || [];

  if (!providedRules || providedRules.length === 0) {
    try {
      const snap = await getDocs(query(collection(db, "notificationRules"), limit(100)));
      if (!snap.empty) {
        rawRules = snap.docs.map((d) => d.data() as NotificationRule);
      }
    } catch {
      // keep defaults
    }
  }

  if (!providedTemplates || providedTemplates.length === 0) {
    try {
      const snap = await getDocs(query(collection(db, "notificationTemplates"), limit(100)));
      if (!snap.empty) {
        rawTemplates = snap.docs.map((d) => d.data() as NotificationTemplate);
      }
    } catch {
      // keep defaults
    }
  }

  return {
    rules: mergeNotificationRulesWithDefaults(rawRules),
    templates: mergeNotificationTemplatesWithDefaults(rawTemplates)
  };
}

function dedupeDigestRecipients(targets: User[], fallbackActor: User): User[] {
  const candidates = targets.length > 0 ? targets : [fallbackActor];
  const seenUids = new Set<string>();
  const seenEmails = new Set<string>();
  const unique: User[] = [];
  for (const r of candidates) {
    const uid = String(r.uid || r.id || "").trim();
    const email = String(r.email || "").trim().toLowerCase();
    if (uid && seenUids.has(uid)) continue;
    if (email && seenEmails.has(email)) continue;
    if (uid) seenUids.add(uid);
    if (email) seenEmails.add(email);
    unique.push(r);
  }
  return unique;
}

async function fetchUsersSafe(actor: User, providedUsers?: User[]): Promise<User[]> {
  if (providedUsers && providedUsers.length > 0) return providedUsers;
  try {
    const snap = await getDocs(query(collection(db, "users"), limit(200)));
    return snap.docs.map((d) => {
      const raw = d.data() as User;
      return { ...raw, id: d.id, uid: raw.uid || d.id };
    });
  } catch {
    return [actor];
  }
}

async function fetchRecentLogsForRuleSafe(
  ruleId: string,
  providedLogs?: NotificationLog[]
): Promise<NotificationLog[]> {
  if (providedLogs && providedLogs.length > 0) return providedLogs;
  try {
    const snap = await getDocs(
      query(collection(db, "notificationLogs"), where("ruleId", "==", ruleId), limit(100))
    );
    return snap.docs.map((d) => d.data() as NotificationLog);
  } catch {
    return [];
  }
}

async function fetchRecipientPrefSafe(uid: string): Promise<NotificationPreference | null> {
  try {
    const snap = await getDoc(doc(db, "notificationPreferences", uid));
    return mergeNotificationPreferences(
      snap.exists() ? (snap.data() as Partial<NotificationPreference>) : null,
      uid
    );
  } catch {
    return null;
  }
}

async function fetchSoftDeletedRecycleBinSnapshot(): Promise<SoftDeleteFields[]> {
  const results: SoftDeleteFields[] = [];
  const targets = ["students", "teachers", "courses", "batches", "facultyProfiles", "recycleBinDocuments"];
  await Promise.all(
    targets.map(async (colName) => {
      try {
        const snap = await getDocs(
          query(collection(db, colName), where("isDeleted", "==", true), limit(150))
        );
        snap.docs.forEach((d) => {
          results.push(d.data() as SoftDeleteFields);
        });
      } catch {
        // non-fatal if collection index/query unavailable
      }
    })
  );
  return results;
}

/**
 * 1. Admin Daily Operations Digest (`rule-admin-daily-digest`)
 * Sent to active ADMIN & SUPER_ADMIN accounts with daily collections, overdue installments,
 * pending trainer approvals, low-attendance counts, and expiring Recycle Bin notices.
 */
export async function dispatchAdminDailyDigest(
  actor: User,
  ctx?: AdminDigestContext,
  options?: { now?: Date }
): Promise<DigestDispatchResult<AdminDailyDigestData>> {
  if (actor.role !== "ADMIN" && actor.role !== "SUPER_ADMIN") {
    throw new Error("Only Admin or Super Admin can dispatch the Daily Operations Digest.");
  }

  const now = options?.now || new Date();
  const settings = await fetchSettingsSafe(ctx?.settings);
  const { rules, templates } = await fetchRulesAndTemplatesSafe(ctx?.rules, ctx?.templates);
  const resolved = resolveEffectiveRuleAndTemplate("rule-admin-daily-digest", rules, templates);

  const recycleBinItems = await fetchSoftDeletedRecycleBinSnapshot();
  const digest = buildAdminDailyDigestData({
    payments: ctx?.payments || [],
    students: ctx?.students || [],
    teachers: ctx?.teachers || [],
    attendanceSummaries: ctx?.attendanceSummaries || [],
    recycleBinItems,
    settings,
    now
  });

  if (!resolved || !resolved.rule.enabled || !resolved.template.active) {
    return {
      sentCount: 0,
      dedupedCount: 0,
      skippedCount: 1,
      recipientsEvaluated: 0,
      summary: digest
    };
  }

  const users = await fetchUsersSafe(actor, ctx?.users);
  const targets = getDigestTargetUsers(users, "rule-admin-daily-digest");
  const recipients = dedupeDigestRecipients(targets, actor);
  const existingLogs = await fetchRecentLogsForRuleSafe(resolved.rule.id, ctx?.existingLogs);

  let sentCount = 0;
  let dedupedCount = 0;
  let skippedCount = 0;

  for (const recipient of recipients) {
    const recipientUid = recipient.uid || recipient.id;
    const prefs = await fetchRecipientPrefSafe(recipientUid);
    const enrichedTemplate: NotificationTemplate = {
      ...resolved.template,
      inAppTitle: `Daily Operations Digest (${digest.dateYmd})`,
      inAppBody: digest.summaryLine,
      emailSubject: `BugSpotter Daily Operations Digest (${digest.dateYmd})`,
      emailBody: `Hello {name}, here is the BugSpotter ERP daily operations summary for ${digest.dateYmd}: ${digest.summaryLine}`
    };

    const res = await dispatchEngineNotificationDoc(actor, {
      rule: resolved.rule,
      template: enrichedTemplate,
      variables: {
        name: recipient.name || recipient.email || "Administrator",
        month: digest.dateYmd
      },
      recipientId: recipientUid,
      recipientEmail: recipient.email || undefined,
      recipientPhone: recipient.mobile || undefined,
      recipientLabel: recipient.name || recipient.email || recipientUid,
      recipientRole: recipient.role,
      eventUniqueId: digest.dateYmd,
      link: {
        tab: digest.pendingTrainerApprovalsCount > 0 ? "courses" : "notifications",
        label:
          digest.pendingTrainerApprovalsCount > 0
            ? "Review Faculty & Dues"
            : "Notifications Center"
      },
      settings,
      recipientPreferences: prefs,
      existingLogs,
      targetIsDeleted: false
    });

    if (res.deduped) dedupedCount++;
    else if (res.dispatchedChannels.length > 0 || res.deferredChannels.length > 0) sentCount++;
    else skippedCount++;
  }

  if (sentCount > 0) {
    await appendAuditLogDoc(
      actor,
      "Notifications",
      "Create",
      `Dispatched Admin Daily Operations Digest (${digest.dateYmd}) to ${sentCount} admin account(s): ${digest.summaryLine}`
    );
  }

  return {
    sentCount,
    dedupedCount,
    skippedCount,
    recipientsEvaluated: recipients.length,
    summary: digest
  };
}

/**
 * 2. Super Admin Monthly Financial & SMS Cost Digest (`rule-superadmin-monthly-digest`)
 * Strictly gated to SUPER_ADMIN only.
 */
export async function dispatchSuperAdminMonthlyDigest(
  actor: User,
  ctx?: AdminDigestContext,
  options?: { targetMonth?: string; now?: Date }
): Promise<DigestDispatchResult<SuperAdminMonthlyDigestData>> {
  if (actor.role !== "SUPER_ADMIN") {
    throw new Error("Only Super Admin can access or dispatch the Monthly Financial Digest.");
  }

  const now = options?.now || new Date();
  const settings = await fetchSettingsSafe(ctx?.settings);
  const { rules, templates } = await fetchRulesAndTemplatesSafe(ctx?.rules, ctx?.templates);
  const resolved = resolveEffectiveRuleAndTemplate(
    "rule-superadmin-monthly-digest",
    rules,
    templates
  );

  const digest = buildSuperAdminMonthlyDigestData({
    targetMonth: options?.targetMonth,
    payments: ctx?.payments || [],
    expenses: ctx?.expenses || [],
    trainerPayrolls: ctx?.trainerPayrolls || [],
    settings,
    now
  });

  if (!resolved || !resolved.rule.enabled || !resolved.template.active) {
    return {
      sentCount: 0,
      dedupedCount: 0,
      skippedCount: 1,
      recipientsEvaluated: 0,
      summary: digest
    };
  }

  const users = await fetchUsersSafe(actor, ctx?.users);
  const targets = getDigestTargetUsers(users, "rule-superadmin-monthly-digest");
  const recipients = dedupeDigestRecipients(targets, actor);
  const existingLogs = await fetchRecentLogsForRuleSafe(resolved.rule.id, ctx?.existingLogs);

  let sentCount = 0;
  let dedupedCount = 0;
  let skippedCount = 0;

  for (const recipient of recipients) {
    const recipientUid = recipient.uid || recipient.id;
    const prefs = await fetchRecipientPrefSafe(recipientUid);
    const enrichedTemplate: NotificationTemplate = {
      ...resolved.template,
      inAppTitle: `Monthly Finance & SMS Digest (${digest.targetMonth})`,
      inAppBody: digest.summaryLine,
      emailSubject: `BugSpotter Monthly Finance Digest (${digest.targetMonth})`,
      emailBody: `Hello {name}, monthly executive finance & SMS digest for ${digest.targetMonth}: ${digest.summaryLine}`
    };

    const res = await dispatchEngineNotificationDoc(actor, {
      rule: { ...resolved.rule, recipientRoles: ["SUPER_ADMIN"] },
      template: enrichedTemplate,
      variables: {
        name: recipient.name || recipient.email || "Super Admin",
        month: digest.targetMonth
      },
      recipientId: recipientUid,
      recipientEmail: recipient.email || undefined,
      recipientPhone: recipient.mobile || undefined,
      recipientLabel: recipient.name || recipient.email || recipientUid,
      recipientRole: "SUPER_ADMIN",
      eventUniqueId: digest.targetMonth,
      link: {
        tab: "reports",
        label: "Financial Reports"
      },
      settings,
      recipientPreferences: prefs,
      existingLogs,
      targetIsDeleted: false
    });

    if (res.deduped) dedupedCount++;
    else if (res.dispatchedChannels.length > 0 || res.deferredChannels.length > 0) sentCount++;
    else skippedCount++;
  }

  if (sentCount > 0) {
    await appendAuditLogDoc(
      actor,
      "Notifications",
      "Create",
      `Dispatched Super Admin Monthly Finance Digest (${digest.targetMonth}) to ${sentCount} Super Admin(s).`
    );
  }

  return {
    sentCount,
    dedupedCount,
    skippedCount,
    recipientsEvaluated: recipients.length,
    summary: digest
  };
}

/**
 * 3. Super Admin Annual Governance, Finance & Archive Retention Digest (`rule-superadmin-yearly-digest`)
 * Strictly gated to SUPER_ADMIN only.
 */
export async function dispatchSuperAdminAnnualDigest(
  actor: User,
  ctx?: AdminDigestContext,
  options?: { targetYear?: string; now?: Date }
): Promise<DigestDispatchResult<SuperAdminAnnualDigestData>> {
  if (actor.role !== "SUPER_ADMIN") {
    throw new Error("Only Super Admin can access or dispatch the Annual Governance Digest.");
  }

  const now = options?.now || new Date();
  const settings = await fetchSettingsSafe(ctx?.settings);
  const { rules, templates } = await fetchRulesAndTemplatesSafe(ctx?.rules, ctx?.templates);
  const resolved = resolveEffectiveRuleAndTemplate(
    "rule-superadmin-yearly-digest",
    rules,
    templates
  );

  const recycleBinItems = await fetchSoftDeletedRecycleBinSnapshot();
  const digest = buildSuperAdminAnnualDigestData({
    targetYear: options?.targetYear,
    payments: ctx?.payments || [],
    expenses: ctx?.expenses || [],
    trainerPayrolls: ctx?.trainerPayrolls || [],
    students: ctx?.students || [],
    recycleBinItems,
    auditLogsCount: (ctx?.auditLogs || []).length,
    settings,
    now
  });

  if (!resolved || !resolved.rule.enabled || !resolved.template.active) {
    return {
      sentCount: 0,
      dedupedCount: 0,
      skippedCount: 1,
      recipientsEvaluated: 0,
      summary: digest
    };
  }

  const users = await fetchUsersSafe(actor, ctx?.users);
  const targets = getDigestTargetUsers(users, "rule-superadmin-yearly-digest");
  const recipients = dedupeDigestRecipients(targets, actor);
  const existingLogs = await fetchRecentLogsForRuleSafe(resolved.rule.id, ctx?.existingLogs);

  let sentCount = 0;
  let dedupedCount = 0;
  let skippedCount = 0;

  for (const recipient of recipients) {
    const recipientUid = recipient.uid || recipient.id;
    const prefs = await fetchRecipientPrefSafe(recipientUid);
    const enrichedTemplate: NotificationTemplate = {
      ...resolved.template,
      inAppTitle: `Annual Governance & Retention Digest (${digest.targetYear})`,
      inAppBody: digest.summaryLine,
      emailSubject: `BugSpotter Annual Governance Summary (${digest.targetYear})`,
      emailBody: `Hello {name}, annual executive governance & Recycle Bin retention digest for ${digest.targetYear}: ${digest.summaryLine}`
    };

    const res = await dispatchEngineNotificationDoc(actor, {
      rule: { ...resolved.rule, recipientRoles: ["SUPER_ADMIN"] },
      template: enrichedTemplate,
      variables: {
        name: recipient.name || recipient.email || "Super Admin",
        month: digest.targetYear
      },
      recipientId: recipientUid,
      recipientEmail: recipient.email || undefined,
      recipientPhone: recipient.mobile || undefined,
      recipientLabel: recipient.name || recipient.email || recipientUid,
      recipientRole: "SUPER_ADMIN",
      eventUniqueId: digest.targetYear,
      link: {
        tab: "settings",
        label: "Audit & Retention Settings"
      },
      settings,
      recipientPreferences: prefs,
      existingLogs,
      targetIsDeleted: false
    });

    if (res.deduped) dedupedCount++;
    else if (res.dispatchedChannels.length > 0 || res.deferredChannels.length > 0) sentCount++;
    else skippedCount++;
  }

  if (sentCount > 0) {
    await appendAuditLogDoc(
      actor,
      "Notifications",
      "Create",
      `Dispatched Super Admin Annual Governance Digest (${digest.targetYear}) to ${sentCount} Super Admin(s).`
    );
  }

  return {
    sentCount,
    dedupedCount,
    skippedCount,
    recipientsEvaluated: recipients.length,
    summary: digest
  };
}
