import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where
} from "firebase/firestore";
import { db, sanitizeStr } from "../firebase";
import {
  Batch,
  BatchAssignment,
  Course,
  FacultyProfile,
  InstituteSettings,
  NotificationLog,
  NotificationPreference,
  NotificationRule,
  NotificationTemplate,
  TeacherProfile,
  TrainerPayroll,
  User,
  UserRole
} from "../types";
import { formatINRFromPaise } from "../utils/money";
import {
  BROADCAST_RECIPIENT_SUPER_ADMIN,
  DEFAULT_NOTIFICATION_RULES,
  DEFAULT_NOTIFICATION_TEMPLATES,
  buildContributorChangeVariables,
  buildDedupeKey,
  buildPayrollNotificationVariables,
  findLinkedTeacherForFaculty,
  isNotificationTargetEligible,
  mergeNotificationPreferences,
  mergeNotificationRulesWithDefaults,
  mergeNotificationTemplatesWithDefaults,
  renderTemplateString,
  resolveEffectiveRuleAndTemplate
} from "../utils/notificationEngine";
import { normalizeAccountStatus } from "../utils/rbac";
import { isRecordDeleted } from "../utils/softDelete";
import { dispatchEngineNotificationDoc } from "./erpFirestore";

export interface StaffNotificationContext {
  settings?: InstituteSettings | null;
  rules?: NotificationRule[];
  templates?: NotificationTemplate[];
  existingLogs?: NotificationLog[];
  teachers?: TeacherProfile[];
  facultyProfiles?: FacultyProfile[];
  users?: User[];
  courses?: Course[];
  batches?: Batch[];
  batchAssignments?: BatchAssignment[];
}

function makeLocalId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
}

async function fetchSettingsSafe(provided?: InstituteSettings | null): Promise<InstituteSettings | null> {
  if (provided) return provided;
  try {
    const snap = await getDoc(doc(db, "settings", "default"));
    return snap.exists() ? (snap.data() as InstituteSettings) : null;
  } catch {
    return null;
  }
}

async function fetchRulesAndTemplatesSafe(
  actor: User,
  providedRules?: NotificationRule[],
  providedTemplates?: NotificationTemplate[]
): Promise<{ rules: NotificationRule[]; templates: NotificationTemplate[] }> {
  const isAdmin = actor.role === "SUPER_ADMIN" || actor.role === "ADMIN";
  let rawRules = providedRules || [];
  let rawTemplates = providedTemplates || [];

  if (isAdmin && (!providedRules || providedRules.length === 0)) {
    try {
      const snap = await getDocs(query(collection(db, "notificationRules"), limit(100)));
      if (!snap.empty) {
        rawRules = snap.docs.map((d) => d.data() as NotificationRule);
      }
    } catch {
      // keep defaults
    }
  }

  if (isAdmin && (!providedTemplates || providedTemplates.length === 0)) {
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

async function fetchTeachersSafe(
  actor: User,
  providedTeachers?: TeacherProfile[]
): Promise<TeacherProfile[]> {
  if (providedTeachers) return providedTeachers.filter((t) => !isRecordDeleted(t));
  if (actor.role !== "SUPER_ADMIN" && actor.role !== "ADMIN") return [];
  try {
    const snap = await getDocs(query(collection(db, "teachers"), limit(300)));
    return snap.docs
      .map((d) => ({ ...(d.data() as TeacherProfile), id: d.id }))
      .filter((t) => !isRecordDeleted(t));
  } catch {
    return [];
  }
}

async function fetchRecentLogsForRuleSafe(
  actor: User,
  ruleId: string,
  providedLogs?: NotificationLog[]
): Promise<NotificationLog[]> {
  if (providedLogs && providedLogs.length > 0) return providedLogs;
  if (actor.role !== "SUPER_ADMIN" && actor.role !== "ADMIN") return [];
  try {
    const snap = await getDocs(
      query(collection(db, "notificationLogs"), where("ruleId", "==", ruleId), limit(100))
    );
    return snap.docs.map((d) => d.data() as NotificationLog);
  } catch {
    return [];
  }
}

async function fetchRecipientPrefSafe(uid?: string): Promise<NotificationPreference | null> {
  if (!uid) return null;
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

async function fetchUserDocSafe(uid?: string): Promise<User | null> {
  if (!uid) return null;
  try {
    const snap = await getDoc(doc(db, "users", uid));
    if (!snap.exists()) return null;
    const data = snap.data() as User;
    return { ...data, id: snap.id, uid: data.uid || snap.id };
  } catch {
    return null;
  }
}

async function fetchTeacherDocSafe(uid?: string): Promise<TeacherProfile | null> {
  if (!uid) return null;
  try {
    const snap = await getDoc(doc(db, "teachers", uid));
    if (!snap.exists()) return null;
    const data = snap.data() as TeacherProfile;
    return { ...data, id: snap.id, uid: data.uid || snap.id };
  } catch {
    return null;
  }
}

async function fetchFacultyDocSafe(facultyId?: string): Promise<FacultyProfile | null> {
  if (!facultyId) return null;
  try {
    const snap = await getDoc(doc(db, "facultyProfiles", facultyId));
    if (!snap.exists()) return null;
    const data = snap.data() as FacultyProfile;
    return { ...data, id: snap.id };
  } catch {
    return null;
  }
}

/**
 * 1. Payroll Generated (`rule-payroll-generated`)
 */
export async function notifyPayrollGeneratedBatch(
  actor: User,
  payrolls: TrainerPayroll[],
  facultyProfiles: FacultyProfile[],
  ctx?: StaffNotificationContext
): Promise<void> {
  if (!payrolls || payrolls.length === 0) return;
  try {
    const settings = await fetchSettingsSafe(ctx?.settings);
    const { rules, templates } = await fetchRulesAndTemplatesSafe(actor, ctx?.rules, ctx?.templates);
    const resolved = resolveEffectiveRuleAndTemplate("rule-payroll-generated", rules, templates);
    if (!resolved || !resolved.rule.enabled || !resolved.template.active) return;

    const teachers = await fetchTeachersSafe(actor, ctx?.teachers);
    const existingLogs = await fetchRecentLogsForRuleSafe(
      actor,
      resolved.rule.id,
      ctx?.existingLogs
    );

    for (const p of payrolls) {
      const fac = facultyProfiles.find((f) => f.id === p.facultyId);
      if (fac && !isNotificationTargetEligible(fac)) continue;

      const linkedTeacher = findLinkedTeacherForFaculty(
        fac || { id: p.facultyId, email: "" },
        teachers
      );
      if (linkedTeacher && !isNotificationTargetEligible(linkedTeacher)) continue;

      const recipientId = linkedTeacher?.uid;
      const recipientEmail = linkedTeacher?.email || fac?.email || "";
      const recipientPhone = linkedTeacher?.phone || fac?.phone || "";
      const recipientName = linkedTeacher?.name || fac?.name || p.facultyName || "Trainer";

      if (!recipientId && !recipientEmail && !recipientPhone) continue;

      const effectiveRule: NotificationRule = recipientId
        ? resolved.rule
        : {
            ...resolved.rule,
            channels: resolved.rule.channels.filter((ch) => ch !== "in_app")
          };
      if (effectiveRule.channels.length === 0) continue;

      const recipientPreferences = await fetchRecipientPrefSafe(recipientId);
      const variables = buildPayrollNotificationVariables({
        recipientName,
        month: p.month,
        amountFormatted: formatINRFromPaise(p.netPayable),
        detailText: p.remarks || p.salaryType
      });

      await dispatchEngineNotificationDoc(actor, {
        rule: effectiveRule,
        template: resolved.template,
        variables,
        recipientId,
        recipientEmail: recipientEmail || undefined,
        recipientPhone: recipientPhone || undefined,
        recipientLabel: recipientName,
        recipientRole: recipientId ? "TEACHER" : undefined,
        eventUniqueId: p.month,
        link: recipientId
          ? { tab: "dashboard", recordId: p.id, label: "Trainer Portal" }
          : undefined,
        settings,
        recipientPreferences,
        existingLogs,
        targetIsDeleted: false
      });
    }
  } catch (err) {
    console.warn("notifyPayrollGeneratedBatch skipped:", err);
  }
}

/**
 * 2. Payroll Updated / Bonus / Deductions Edited (`rule-payroll-updated`)
 */
export async function notifyPayrollUpdated(
  actor: User,
  payroll: TrainerPayroll,
  ctx?: StaffNotificationContext
): Promise<void> {
  try {
    const settings = await fetchSettingsSafe(ctx?.settings);
    const { rules, templates } = await fetchRulesAndTemplatesSafe(actor, ctx?.rules, ctx?.templates);
    const resolved = resolveEffectiveRuleAndTemplate("rule-payroll-updated", rules, templates);
    if (!resolved || !resolved.rule.enabled || !resolved.template.active) return;

    const teachers = await fetchTeachersSafe(actor, ctx?.teachers);
    const fac =
      ctx?.facultyProfiles?.find((f) => f.id === payroll.facultyId) ||
      (await fetchFacultyDocSafe(payroll.facultyId));
    if (fac && !isNotificationTargetEligible(fac)) return;

    const linkedTeacher = findLinkedTeacherForFaculty(
      fac || { id: payroll.facultyId, email: "" },
      teachers
    );
    if (linkedTeacher && !isNotificationTargetEligible(linkedTeacher)) return;

    const recipientId = linkedTeacher?.uid;
    const recipientEmail = linkedTeacher?.email || fac?.email || "";
    const recipientPhone = linkedTeacher?.phone || fac?.phone || "";
    const recipientName = linkedTeacher?.name || fac?.name || payroll.facultyName || "Trainer";
    if (!recipientId && !recipientEmail && !recipientPhone) return;

    const effectiveRule: NotificationRule = recipientId
      ? resolved.rule
      : {
          ...resolved.rule,
          channels: resolved.rule.channels.filter((ch) => ch !== "in_app")
        };
    if (effectiveRule.channels.length === 0) return;

    const existingLogs = await fetchRecentLogsForRuleSafe(
      actor,
      resolved.rule.id,
      ctx?.existingLogs
    );
    const recipientPreferences = await fetchRecipientPrefSafe(recipientId);

    const revisionKey = `${payroll.id}_${payroll.netPayable}_${payroll.bonus}_${payroll.deductions}_${payroll.advanceAdjusted}_${payroll.lecturesTaken}`;
    const variables = buildPayrollNotificationVariables({
      recipientName,
      month: payroll.month,
      amountFormatted: formatINRFromPaise(payroll.netPayable),
      detailText: payroll.remarks || "Adjustment recorded by admin."
    });

    await dispatchEngineNotificationDoc(actor, {
      rule: effectiveRule,
      template: resolved.template,
      variables,
      recipientId,
      recipientEmail: recipientEmail || undefined,
      recipientPhone: recipientPhone || undefined,
      recipientLabel: recipientName,
      recipientRole: recipientId ? "TEACHER" : undefined,
      eventUniqueId: revisionKey,
      link: recipientId
        ? { tab: "dashboard", recordId: payroll.id, label: "Trainer Portal" }
        : undefined,
      settings,
      recipientPreferences,
      existingLogs,
      targetIsDeleted: false
    });
  } catch (err) {
    console.warn("notifyPayrollUpdated skipped:", err);
  }
}

/**
 * 3. Payroll Marked Paid (`rule-payroll-paid`)
 */
export async function notifyPayrollPaid(
  actor: User,
  payroll: TrainerPayroll,
  facultyName: string,
  paymentRef?: string,
  ctx?: StaffNotificationContext
): Promise<void> {
  try {
    const settings = await fetchSettingsSafe(ctx?.settings);
    const { rules, templates } = await fetchRulesAndTemplatesSafe(actor, ctx?.rules, ctx?.templates);
    const resolved = resolveEffectiveRuleAndTemplate("rule-payroll-paid", rules, templates);
    if (!resolved || !resolved.rule.enabled || !resolved.template.active) return;

    const teachers = await fetchTeachersSafe(actor, ctx?.teachers);
    const fac =
      ctx?.facultyProfiles?.find((f) => f.id === payroll.facultyId) ||
      (await fetchFacultyDocSafe(payroll.facultyId));
    if (fac && !isNotificationTargetEligible(fac)) return;

    const linkedTeacher = findLinkedTeacherForFaculty(
      fac || { id: payroll.facultyId, email: "" },
      teachers
    );
    if (linkedTeacher && !isNotificationTargetEligible(linkedTeacher)) return;

    const recipientId = linkedTeacher?.uid;
    const recipientEmail = linkedTeacher?.email || fac?.email || "";
    const recipientPhone = linkedTeacher?.phone || fac?.phone || "";
    const recipientName =
      linkedTeacher?.name || fac?.name || facultyName || payroll.facultyName || "Trainer";
    if (!recipientId && !recipientEmail && !recipientPhone) return;

    const effectiveRule: NotificationRule = recipientId
      ? resolved.rule
      : {
          ...resolved.rule,
          channels: resolved.rule.channels.filter((ch) => ch !== "in_app")
        };
    if (effectiveRule.channels.length === 0) return;

    const existingLogs = await fetchRecentLogsForRuleSafe(
      actor,
      resolved.rule.id,
      ctx?.existingLogs
    );
    const recipientPreferences = await fetchRecipientPrefSafe(recipientId);

    const variables = buildPayrollNotificationVariables({
      recipientName,
      month: payroll.month,
      amountFormatted: formatINRFromPaise(payroll.netPayable),
      detailText: paymentRef || payroll.paymentMode || "Paid"
    });

    await dispatchEngineNotificationDoc(actor, {
      rule: effectiveRule,
      template: resolved.template,
      variables,
      recipientId,
      recipientEmail: recipientEmail || undefined,
      recipientPhone: recipientPhone || undefined,
      recipientLabel: recipientName,
      recipientRole: recipientId ? "TEACHER" : undefined,
      eventUniqueId: payroll.month,
      link: recipientId
        ? { tab: "dashboard", recordId: payroll.id, label: "Trainer Portal" }
        : undefined,
      settings,
      recipientPreferences,
      existingLogs,
      targetIsDeleted: false
    });
  } catch (err) {
    console.warn("notifyPayrollPaid skipped:", err);
  }
}

/**
 * 4. New Trainer Application Submitted (`rule-teacher-application`)
 * Safe for pending TEACHER users who cannot read /users or /settings.
 */
export async function notifyAdminsNewTeacherApplication(
  pendingUser: User,
  qualification: string
): Promise<void> {
  try {
    const uid = pendingUser.uid || pendingUser.id;
    const rule =
      DEFAULT_NOTIFICATION_RULES.find((r) => r.id === "rule-teacher-application") ||
      DEFAULT_NOTIFICATION_RULES[2];
    const tpl =
      DEFAULT_NOTIFICATION_TEMPLATES.find((t) => t.id === rule.templateId) ||
      DEFAULT_NOTIFICATION_TEMPLATES[2];

    const dedupeKey = buildDedupeKey(rule.id, "super-admin", uid);
    const title = renderTemplateString(tpl.inAppTitle, { name: pendingUser.name });
    const message = `${renderTemplateString(tpl.inAppBody, {
      name: pendingUser.name
    })} (${sanitizeStr(qualification, 80)})`;

    const notifId = makeLocalId("notif");
    const logId = makeLocalId("nlog");

    await setDoc(doc(db, "notifications", notifId), {
      id: notifId,
      title: sanitizeStr(title, 180),
      message: sanitizeStr(message, 600),
      type: "warning",
      category: "Approvals",
      priority: "high",
      recipientId: BROADCAST_RECIPIENT_SUPER_ADMIN,
      role: "SUPER_ADMIN",
      link: {
        tab: "courses",
        recordId: uid,
        subTab: "faculty",
        label: "Faculty Management"
      },
      channels: ["in_app"],
      status: "sent",
      timestamp: new Date().toISOString(),
      read: false,
      dedupeKey: sanitizeStr(dedupeKey, 180),
      ruleId: rule.id,
      actorUid: uid,
      actorName: sanitizeStr(pendingUser.name || pendingUser.email, 120),
      actorRole: pendingUser.requestedRole || pendingUser.role || "TEACHER",
      createdByUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    await setDoc(doc(db, "notificationLogs", logId), {
      id: logId,
      notificationId: notifId,
      ruleId: rule.id,
      templateId: tpl.id,
      category: "Approvals",
      priority: "high",
      recipientLabel: "Super Admin",
      channel: "in_app",
      status: "sent",
      attempts: 1,
      dedupeKey: sanitizeStr(`${dedupeKey}:in_app`, 180),
      provider: "in_app",
      subjectOrTitle: sanitizeStr(title, 180),
      bodyPreview: sanitizeStr(message, 600),
      triggeredByUid: uid,
      triggeredByRole: pendingUser.requestedRole || pendingUser.role || "TEACHER",
      createdAt: serverTimestamp(),
      sentAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
  } catch (err) {
    console.warn("notifyAdminsNewTeacherApplication skipped:", err);
  }
}

/**
 * 4b. New Access Request Submitted (`rule-access-request`)
 * Alerts Super Admin when a new user signs up requesting CONTRIBUTOR, TEACHER, or READ_ONLY_MANAGEMENT.
 */
export async function notifySuperAdminNewAccessRequest(
  pendingUser: User,
  requestedRoleLabel: string
): Promise<void> {
  try {
    const uid = pendingUser.uid || pendingUser.id;
    const rule =
      DEFAULT_NOTIFICATION_RULES.find((r) => r.id === "rule-access-request") ||
      DEFAULT_NOTIFICATION_RULES[3];
    const tpl =
      DEFAULT_NOTIFICATION_TEMPLATES.find((t) => t.id === rule.templateId) ||
      DEFAULT_NOTIFICATION_TEMPLATES[3];

    const dedupeKey = buildDedupeKey(rule.id, "super-admin", uid);
    const title = renderTemplateString(tpl.inAppTitle, {
      name: pendingUser.name,
      course: requestedRoleLabel
    });
    const message = renderTemplateString(tpl.inAppBody, {
      name: `${pendingUser.name} (${pendingUser.email})`,
      course: requestedRoleLabel
    });

    const notifId = makeLocalId("notif");
    const logId = makeLocalId("nlog");

    await setDoc(doc(db, "notifications", notifId), {
      id: notifId,
      title: sanitizeStr(title, 180),
      message: sanitizeStr(message, 600),
      type: "warning",
      category: "Approvals",
      priority: "high",
      recipientId: BROADCAST_RECIPIENT_SUPER_ADMIN,
      role: "SUPER_ADMIN",
      link: {
        tab: "courses",
        recordId: uid,
        subTab: "faculty",
        label: "Approvals"
      },
      channels: ["in_app"],
      status: "sent",
      timestamp: new Date().toISOString(),
      read: false,
      dedupeKey: sanitizeStr(dedupeKey, 180),
      ruleId: rule.id,
      actorUid: uid,
      actorName: sanitizeStr(pendingUser.name || pendingUser.email, 120),
      actorRole: pendingUser.requestedRole || "PENDING",
      createdByUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    await setDoc(doc(db, "notificationLogs", logId), {
      id: logId,
      notificationId: notifId,
      ruleId: rule.id,
      templateId: tpl.id,
      category: "Approvals",
      priority: "high",
      recipientLabel: "Super Admin",
      channel: "in_app",
      status: "sent",
      attempts: 1,
      dedupeKey: sanitizeStr(`${dedupeKey}:in_app`, 180),
      provider: "in_app",
      subjectOrTitle: sanitizeStr(title, 180),
      bodyPreview: sanitizeStr(message, 600),
      triggeredByUid: uid,
      triggeredByRole: pendingUser.requestedRole || "PENDING",
      createdAt: serverTimestamp(),
      sentAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
  } catch (err) {
    console.warn("notifySuperAdminNewAccessRequest skipped:", err);
  }
}

/**
 * 5. Trainer Approved / Rejected / Activated / Deactivated / Role Changed (`rule-teacher-decision`)
 */
export async function notifyTeacherAccountDecision(
  actor: User,
  params: {
    teacherUid: string;
    name: string;
    email?: string;
    phone?: string;
    decision: "approved" | "rejected" | "activated" | "deactivated" | "role_changed";
    detailText: string;
    assignedBatchNames?: string[];
    recipientRole?: UserRole;
    targetIsDeleted?: boolean;
    eventUniqueId?: string;
  },
  ctx?: StaffNotificationContext
): Promise<void> {
  if (params.targetIsDeleted) return;
  try {
    const settings = await fetchSettingsSafe(ctx?.settings);
    const { rules, templates } = await fetchRulesAndTemplatesSafe(actor, ctx?.rules, ctx?.templates);
    const resolved = resolveEffectiveRuleAndTemplate("rule-teacher-decision", rules, templates);
    if (!resolved || !resolved.rule.enabled || !resolved.template.active) return;

    let recipientEmail = params.email;
    let recipientPhone = params.phone;
    if (!recipientEmail || !recipientPhone) {
      const [uDoc, tDoc] = await Promise.all([
        fetchUserDocSafe(params.teacherUid),
        fetchTeacherDocSafe(params.teacherUid)
      ]);
      if (uDoc?.isDeleted || tDoc?.isDeleted) return;
      recipientEmail = recipientEmail || tDoc?.email || uDoc?.email;
      recipientPhone = recipientPhone || tDoc?.phone || uDoc?.mobile;
    }

    const existingLogs = await fetchRecentLogsForRuleSafe(
      actor,
      resolved.rule.id,
      ctx?.existingLogs
    );
    const recipientPreferences = await fetchRecipientPrefSafe(params.teacherUid);

    const targetRole = params.recipientRole || "TEACHER";
    const roleLabel =
      targetRole === "TEACHER"
        ? "Trainer"
        : targetRole === "READ_ONLY_MANAGEMENT"
        ? "Read-Only Management"
        : targetRole === "SUPER_ADMIN"
        ? "Super Admin"
        : targetRole.charAt(0) + targetRole.slice(1).toLowerCase();

    const statusLabel =
      params.decision === "approved"
        ? "Approved"
        : params.decision === "rejected"
        ? "Rejected"
        : params.decision === "activated"
        ? "Activated"
        : params.decision === "deactivated"
        ? "Deactivated"
        : `Role Changed (${params.detailText})`;

    const cleanBatches = (params.assignedBatchNames || []).map((b) => String(b || "").trim()).filter(Boolean);
    const batchText =
      cleanBatches.length > 0
        ? cleanBatches.join(", ")
        : params.decision === "approved" && params.detailText && !/^role:/i.test(params.detailText)
        ? params.detailText
        : "None assigned";

    await dispatchEngineNotificationDoc(actor, {
      rule: resolved.rule,
      template: resolved.template,
      variables: {
        name: params.name,
        role: roleLabel,
        status: statusLabel,
        batch: batchText
      },
      recipientId: params.teacherUid,
      recipientEmail,
      recipientPhone,
      recipientLabel: params.name,
      recipientRole: targetRole,
      eventUniqueId:
        params.eventUniqueId || `${params.teacherUid}_${params.decision}_${Date.now()}`,
      link: {
        tab: "dashboard",
        recordId: params.teacherUid,
        label: "Portal"
      },
      settings,
      recipientPreferences,
      existingLogs,
      targetIsDeleted: false
    });
  } catch (err) {
    console.warn("notifyTeacherAccountDecision skipped:", err);
  }
}

/**
 * 6. Trainer Batch Assigned / Unassigned (`rule-batch-assigned`)
 */
export async function notifyTeacherBatchAssignmentChange(
  actor: User,
  params: {
    teacher: Pick<TeacherProfile, "uid" | "name" | "email" | "phone" | "isDeleted">;
    assignedBatches?: Batch[];
    unassignedBatches?: Batch[];
    courses?: Course[];
  },
  ctx?: StaffNotificationContext
): Promise<void> {
  if (!isNotificationTargetEligible(params.teacher)) return;
  try {
    const settings = await fetchSettingsSafe(ctx?.settings);
    const { rules, templates } = await fetchRulesAndTemplatesSafe(actor, ctx?.rules, ctx?.templates);
    const resolved = resolveEffectiveRuleAndTemplate("rule-batch-assigned", rules, templates);
    if (!resolved || !resolved.rule.enabled || !resolved.template.active) return;

    const existingLogs = await fetchRecentLogsForRuleSafe(
      actor,
      resolved.rule.id,
      ctx?.existingLogs
    );
    const recipientPreferences = await fetchRecipientPrefSafe(params.teacher.uid);
    const courseList = params.courses || ctx?.courses || [];

    for (const batch of params.assignedBatches || []) {
      if (!isNotificationTargetEligible(batch)) continue;
      const courseName =
        courseList.find((c) => c.id === batch.courseId)?.name || batch.courseId || "Course";
      await dispatchEngineNotificationDoc(actor, {
        rule: resolved.rule,
        template: resolved.template,
        variables: {
          name: params.teacher.name,
          batch: batch.name,
          course: courseName
        },
        recipientId: params.teacher.uid,
        recipientEmail: params.teacher.email,
        recipientPhone: params.teacher.phone,
        recipientLabel: params.teacher.name,
        recipientRole: "TEACHER",
        eventUniqueId: `assign_${params.teacher.uid}_${batch.id}_${new Date()
          .toISOString()
          .slice(0, 10)}`,
        link: { tab: "dashboard", recordId: batch.id, label: "Trainer Batches" },
        settings,
        recipientPreferences,
        existingLogs,
        targetIsDeleted: false
      });
    }

    for (const batch of params.unassignedBatches || []) {
      const courseName =
        courseList.find((c) => c.id === batch.courseId)?.name || batch.courseId || "Course";
      const unassignTemplate: NotificationTemplate = {
        ...resolved.template,
        inAppTitle: `Unassigned from Batch: {batch}`,
        inAppBody: `You have been unassigned from {batch} ({course}).`,
        emailSubject: `Batch assignment removed: {batch}`,
        emailBody: `Hello {name}, you have been unassigned from {batch} ({course}) in BugSpotter ERP.`,
        smsBody: `BugSpotter ERP: Unassigned from batch {batch} ({course}).`
      };
      await dispatchEngineNotificationDoc(actor, {
        rule: resolved.rule,
        template: unassignTemplate,
        variables: {
          name: params.teacher.name,
          batch: batch.name,
          course: courseName
        },
        recipientId: params.teacher.uid,
        recipientEmail: params.teacher.email,
        recipientPhone: params.teacher.phone,
        recipientLabel: params.teacher.name,
        recipientRole: "TEACHER",
        eventUniqueId: `unassign_${params.teacher.uid}_${batch.id}_${Date.now()}`,
        link: { tab: "dashboard", recordId: batch.id, label: "Trainer Batches" },
        settings,
        recipientPreferences,
        existingLogs,
        targetIsDeleted: false
      });
    }
  } catch (err) {
    console.warn("notifyTeacherBatchAssignmentChange skipped:", err);
  }
}

/**
 * Helper for Faculty-level trainerBatchAssignments create/update/delete
 */
export async function notifyFacultyBatchAssignmentEvent(
  actor: User,
  params: {
    facultyId: string;
    batchId: string;
    batchName?: string;
    courseId?: string;
    action: "assigned" | "updated" | "unassigned";
  },
  ctx?: StaffNotificationContext
): Promise<void> {
  try {
    const teachers = await fetchTeachersSafe(actor, ctx?.teachers);
    const fac =
      ctx?.facultyProfiles?.find((f) => f.id === params.facultyId) ||
      (await fetchFacultyDocSafe(params.facultyId));
    if (fac && !isNotificationTargetEligible(fac)) return;

    const linkedTeacher = findLinkedTeacherForFaculty(
      fac || { id: params.facultyId, email: "" },
      teachers
    );
    if (!linkedTeacher || !isNotificationTargetEligible(linkedTeacher)) return;

    const batchObj: Batch =
      ctx?.batches?.find((b) => b.id === params.batchId) ||
      ({
        id: params.batchId,
        name: params.batchName || params.batchId,
        courseId: params.courseId || "",
        trainer: linkedTeacher.name,
        startDate: "",
        timings: "",
        status: "Active",
        maxSeats: 30,
        filledSeats: 0
      } as Batch);

    if (params.action === "unassigned") {
      await notifyTeacherBatchAssignmentChange(
        actor,
        {
          teacher: linkedTeacher,
          unassignedBatches: [batchObj],
          courses: ctx?.courses
        },
        ctx
      );
    } else if (params.action === "assigned") {
      await notifyTeacherBatchAssignmentChange(
        actor,
        {
          teacher: linkedTeacher,
          assignedBatches: [batchObj],
          courses: ctx?.courses
        },
        ctx
      );
    } else {
      await notifyCourseOrBatchUpdated(
        actor,
        {
          batch: batchObj,
          changeSummary: "Trainer schedule/assignment updated"
        },
        ctx
      );
    }
  } catch (err) {
    console.warn("notifyFacultyBatchAssignmentEvent skipped:", err);
  }
}

/**
 * 7. Course Syllabus / Batch Timings Updated (`rule-course-updated`)
 */
export async function notifyCourseOrBatchUpdated(
  actor: User,
  params: {
    batch?: Batch | null;
    course?: Course | null;
    changeSummary?: string;
  },
  ctx?: StaffNotificationContext
): Promise<void> {
  try {
    const settings = await fetchSettingsSafe(ctx?.settings);
    const { rules, templates } = await fetchRulesAndTemplatesSafe(actor, ctx?.rules, ctx?.templates);
    const resolved = resolveEffectiveRuleAndTemplate("rule-course-updated", rules, templates);
    if (!resolved || !resolved.rule.enabled || !resolved.template.active) return;

    const teachers = await fetchTeachersSafe(actor, ctx?.teachers);
    const existingLogs = await fetchRecentLogsForRuleSafe(
      actor,
      resolved.rule.id,
      ctx?.existingLogs
    );

    const targetBatch = params.batch;
    const targetCourse =
      params.course ||
      (targetBatch && ctx?.courses?.find((c) => c.id === targetBatch.courseId)) ||
      null;

    if (targetBatch && !isNotificationTargetEligible(targetBatch)) return;
    if (targetCourse && !isNotificationTargetEligible(targetCourse)) return;

    const assignedTeachers = teachers.filter((t) => {
      if (!isNotificationTargetEligible(t) || !t.active) return false;
      if (targetBatch) {
        return (t.assignedBatchIds || []).includes(targetBatch.id);
      }
      if (targetCourse && ctx?.batches) {
        const courseBatchIds = new Set(
          ctx.batches
            .filter((b) => !isRecordDeleted(b) && b.courseId === targetCourse.id)
            .map((b) => b.id)
        );
        return (t.assignedBatchIds || []).some((bId) => courseBatchIds.has(bId));
      }
      return false;
    });

    const batchLabel = targetBatch
      ? `${targetBatch.name}${params.changeSummary ? ` (${params.changeSummary})` : ""}`
      : params.changeSummary || "Schedule";
    const courseLabel = targetCourse?.name || targetBatch?.courseId || "Course";

    for (const teacher of assignedTeachers) {
      const prefs = await fetchRecipientPrefSafe(teacher.uid);
      await dispatchEngineNotificationDoc(actor, {
        rule: resolved.rule,
        template: resolved.template,
        variables: {
          name: teacher.name,
          course: courseLabel,
          batch: batchLabel
        },
        recipientId: teacher.uid,
        recipientEmail: teacher.email,
        recipientPhone: teacher.phone,
        recipientLabel: teacher.name,
        recipientRole: "TEACHER",
        link: {
          tab: "teacher-courses",
          recordId: targetCourse?.id || targetBatch?.id,
          label: "View Courses"
        },
        settings,
        recipientPreferences: prefs,
        existingLogs,
        targetIsDeleted: false
      });
    }
  } catch (err) {
    console.warn("notifyCourseOrBatchUpdated skipped:", err);
  }
}

/**
 * 8. Contributor Record Activity (`rule-contributor-record`)
 * Notifies a Contributor when an Admin/Super Admin edits or verifies a record they created.
 */
export async function notifyContributorOnRecordActivity(
  actor: User,
  params: {
    entityType: "Student" | "Batch" | "Expense" | "Course";
    entityLabel: string;
    recordId: string;
    createdByUid?: string;
    contextLabel: string;
    linkTab: string;
  },
  ctx?: StaffNotificationContext
): Promise<void> {
  const actorUid = actor.uid || actor.id;
  if (
    !params.createdByUid ||
    params.createdByUid === actorUid ||
    (actor.role !== "SUPER_ADMIN" && actor.role !== "ADMIN")
  ) {
    return;
  }

  try {
    const creatorUser =
      ctx?.users?.find((u) => (u.uid || u.id) === params.createdByUid) ||
      (await fetchUserDocSafe(params.createdByUid));
    if (!creatorUser || !isNotificationTargetEligible(creatorUser) || normalizeAccountStatus(creatorUser.status) !== "active") {
      return;
    }
    if (creatorUser.role !== "CONTRIBUTOR") {
      return;
    }

    const settings = await fetchSettingsSafe(ctx?.settings);
    const { rules, templates } = await fetchRulesAndTemplatesSafe(actor, ctx?.rules, ctx?.templates);
    const resolved = resolveEffectiveRuleAndTemplate("rule-contributor-record", rules, templates);
    if (!resolved || !resolved.rule.enabled || !resolved.template.active) return;

    const existingLogs = await fetchRecentLogsForRuleSafe(
      actor,
      resolved.rule.id,
      ctx?.existingLogs
    );
    const recipientPreferences = await fetchRecipientPrefSafe(params.createdByUid);
    const { variables } = buildContributorChangeVariables({
      entityLabel: params.entityLabel,
      contextLabel: `${params.entityType}: ${params.contextLabel}`,
      actorName: actor.name || actor.email,
      actorRole: actor.role
    });

    await dispatchEngineNotificationDoc(actor, {
      rule: resolved.rule,
      template: resolved.template,
      variables,
      recipientId: params.createdByUid,
      recipientEmail: creatorUser.email,
      recipientPhone: creatorUser.mobile,
      recipientLabel: creatorUser.name || creatorUser.email,
      recipientRole: "CONTRIBUTOR",
      eventUniqueId: `${params.entityType.toLowerCase()}_${params.recordId}_${Date.now()}`,
      link: {
        tab: params.linkTab,
        recordId: params.recordId,
        label: params.entityType
      },
      settings,
      recipientPreferences,
      existingLogs,
      targetIsDeleted: false
    });
  } catch (err) {
    console.warn("notifyContributorOnRecordActivity skipped:", err);
  }
}
