import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where
} from "firebase/firestore";
import { db } from "../firebase";
import {
  Batch,
  Course,
  InstituteSettings,
  NotificationLog,
  NotificationRule,
  NotificationTemplate,
  Student,
  StudentAttendanceSummary,
  User
} from "../types";
import { formatINRFromPaise } from "../utils/money";
import {
  DEFAULT_NOTIFICATION_RULES,
  DEFAULT_NOTIFICATION_TEMPLATES,
  classifyStudentInstallmentsForReminders,
  getIstDateString,
  getLowAttendanceAlertThreshold,
  isStudentEligibleForNotification,
  resolveEffectiveRuleAndTemplate
} from "../utils/notificationEngine";
import { isRecordDeleted } from "../utils/softDelete";
import {
  appendAuditLogDoc,
  dispatchEngineNotificationDoc
} from "./erpFirestore";
import {
  StaffNotificationContext,
  notifyContributorOnRecordActivity
} from "./staffNotifications";

export interface StudentNotificationContext extends StaffNotificationContext {
  students?: Student[];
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
  actor: User,
  providedRules?: NotificationRule[],
  providedTemplates?: NotificationTemplate[]
): Promise<{ rules: NotificationRule[]; templates: NotificationTemplate[] }> {
  const isAdmin = actor.role === "SUPER_ADMIN" || actor.role === "ADMIN";
  let rules =
    providedRules && providedRules.length > 0 ? providedRules : DEFAULT_NOTIFICATION_RULES;
  let templates =
    providedTemplates && providedTemplates.length > 0
      ? providedTemplates
      : DEFAULT_NOTIFICATION_TEMPLATES;

  if (isAdmin && (!providedRules || providedRules.length === 0)) {
    try {
      const snap = await getDocs(query(collection(db, "notificationRules"), limit(100)));
      if (!snap.empty) {
        rules = snap.docs.map((d) => d.data() as NotificationRule);
      }
    } catch {
      // keep defaults
    }
  }

  if (isAdmin && (!providedTemplates || providedTemplates.length === 0)) {
    try {
      const snap = await getDocs(query(collection(db, "notificationTemplates"), limit(100)));
      if (!snap.empty) {
        templates = snap.docs.map((d) => d.data() as NotificationTemplate);
      }
    } catch {
      // keep defaults
    }
  }

  return { rules, templates };
}

async function fetchRecentLogsForRulesSafe(
  actor: User,
  ruleIds: string[],
  providedLogs?: NotificationLog[]
): Promise<NotificationLog[]> {
  if (providedLogs && providedLogs.length > 0) return providedLogs;
  if (actor.role !== "SUPER_ADMIN" && actor.role !== "ADMIN") return [];
  try {
    const snap = await getDocs(
      query(collection(db, "notificationLogs"), where("ruleId", "in", ruleIds.slice(0, 10)), limit(250))
    );
    return snap.docs.map((d) => d.data() as NotificationLog);
  } catch {
    return [];
  }
}

async function resolveCourseAndBatchNames(
  courseId?: string,
  batchId?: string,
  courses?: Course[],
  batches?: Batch[]
): Promise<{ courseName: string; batchName: string }> {
  let courseName = courses?.find((c) => c.id === courseId)?.name || "";
  let batchName = batches?.find((b) => b.id === batchId)?.name || "";

  if (!courseName && courseId) {
    try {
      const snap = await getDoc(doc(db, "courses", courseId));
      if (snap.exists()) courseName = String(snap.data()?.name || "");
    } catch {
      // ignore
    }
  }
  if (!batchName && batchId) {
    try {
      const snap = await getDoc(doc(db, "batches", batchId));
      if (snap.exists()) batchName = String(snap.data()?.name || "");
    } catch {
      // ignore
    }
  }

  return {
    courseName: courseName || courseId || "Course",
    batchName: batchName || batchId || "Batch"
  };
}

/**
 * 1. Student Admission Welcome (`rule-student-welcome`)
 */
export async function notifyStudentAdmissionWelcome(
  actor: User,
  params: {
    student: Student;
    courseName?: string;
    batchName?: string;
  },
  ctx?: StudentNotificationContext
): Promise<void> {
  if (!isStudentEligibleForNotification(params.student)) return;
  try {
    const settings = await fetchSettingsSafe(ctx?.settings);
    const { rules, templates } = await fetchRulesAndTemplatesSafe(
      actor,
      ctx?.rules,
      ctx?.templates
    );
    const resolved = resolveEffectiveRuleAndTemplate("rule-student-welcome", rules, templates);
    if (!resolved || !resolved.rule.enabled || !resolved.template.active) return;

    const externalChannels = resolved.rule.channels.filter((ch) => ch !== "in_app");
    if (externalChannels.length === 0) return;

    const { courseName, batchName } =
      params.courseName && params.batchName
        ? { courseName: params.courseName, batchName: params.batchName }
        : await resolveCourseAndBatchNames(
            params.student.courseId,
            params.student.batchId,
            ctx?.courses,
            ctx?.batches
          );

    const existingLogs = await fetchRecentLogsForRulesSafe(
      actor,
      [resolved.rule.id],
      ctx?.existingLogs
    );

    await dispatchEngineNotificationDoc(actor, {
      rule: { ...resolved.rule, channels: externalChannels },
      template: resolved.template,
      variables: {
        name: params.student.name,
        course: courseName,
        batch: batchName
      },
      recipientEmail: params.student.email || undefined,
      recipientPhone: params.student.phone || undefined,
      recipientLabel: params.student.name,
      recipientRole: "STUDENT",
      eventUniqueId: params.student.id,
      settings,
      existingLogs,
      targetIsDeleted: isRecordDeleted(params.student)
    });
  } catch (err) {
    console.warn("notifyStudentAdmissionWelcome skipped:", err);
  }
}

/**
 * 2. Fee Payment Receipt Confirmation (`rule-fee-receipt`)
 * Dispatches Email/SMS receipt to the Student + In-App receipt alert to Staff/Admin.
 */
export async function notifyFeePaymentReceipt(
  actor: User,
  params: {
    student: Student;
    paymentId: string;
    receiptNumber: string;
    courseName: string;
    amountPaidPaise: number;
    paymentMethod: string;
  },
  ctx?: StudentNotificationContext
): Promise<void> {
  if (isRecordDeleted(params.student)) return;
  try {
    const settings = await fetchSettingsSafe(ctx?.settings);
    const { rules, templates } = await fetchRulesAndTemplatesSafe(
      actor,
      ctx?.rules,
      ctx?.templates
    );
    const resolved = resolveEffectiveRuleAndTemplate("rule-fee-receipt", rules, templates);
    if (!resolved || !resolved.rule.enabled || !resolved.template.active) return;

    const existingLogs = await fetchRecentLogsForRulesSafe(
      actor,
      [resolved.rule.id],
      ctx?.existingLogs
    );
    const amountFormatted = formatINRFromPaise(params.amountPaidPaise);
    const variables = {
      name: params.student.name,
      amount: amountFormatted,
      course: params.courseName,
      batch: `${params.receiptNumber} (${params.paymentMethod})`
    };

    const studentChannels = resolved.rule.channels.filter((ch) => ch !== "in_app");
    if (studentChannels.length > 0 && (params.student.email || params.student.phone)) {
      await dispatchEngineNotificationDoc(actor, {
        rule: { ...resolved.rule, channels: studentChannels },
        template: resolved.template,
        variables,
        recipientEmail: params.student.email || undefined,
        recipientPhone: params.student.phone || undefined,
        recipientLabel: params.student.name,
        recipientRole: "STUDENT",
        eventUniqueId: `${params.paymentId}_student`,
        settings,
        existingLogs,
        targetIsDeleted: false
      });
    }

    const actorUid = actor.uid || actor.id;
    if (resolved.rule.channels.includes("in_app")) {
      await dispatchEngineNotificationDoc(actor, {
        rule: { ...resolved.rule, channels: ["in_app"] },
        template: {
          ...resolved.template,
          inAppTitle: `Fees Collected: ${params.student.name} (${amountFormatted})`,
          inAppBody: `Receipt ${params.receiptNumber} recorded for ${params.student.name} (${params.courseName}) via ${params.paymentMethod}.`
        },
        variables,
        recipientId: actorUid,
        recipientLabel: actor.name || actor.email || actorUid,
        recipientRole: actor.role === "CONTRIBUTOR" ? "ADMIN" : actor.role,
        eventUniqueId: `${params.paymentId}_staff`,
        link: {
          tab: "payments",
          recordId: params.paymentId,
          label: "View Fee Receipt"
        },
        settings,
        existingLogs,
        targetIsDeleted: false
      });
    }

    if (params.student.createdByUid && params.student.createdByUid !== actorUid) {
      await notifyContributorOnRecordActivity(
        actor,
        {
          entityType: "Student",
          entityLabel: params.student.name,
          recordId: params.student.id,
          createdByUid: params.student.createdByUid,
          contextLabel: `Fee receipt ${params.receiptNumber} (${amountFormatted})`,
          linkTab: "payments"
        },
        ctx
      );
    }
  } catch (err) {
    console.warn("notifyFeePaymentReceipt skipped:", err);
  }
}

/**
 * 3. Upcoming (T-3 Days) & Overdue Installment Reminders
 * (`rule-installment-upcoming` & `rule-installment-overdue`)
 */
export async function scanAndDispatchStudentInstallmentReminders(
  actor: User,
  students: Student[],
  ctx?: StudentNotificationContext
): Promise<{
  remindersCount: number;
  upcomingCount: number;
  overdueCount: number;
  updatedOverdueDocs: number;
}> {
  const actorUid = actor.uid || actor.id;
  const settings = await fetchSettingsSafe(ctx?.settings);
  const { rules, templates } = await fetchRulesAndTemplatesSafe(
    actor,
    ctx?.rules,
    ctx?.templates
  );

  const upcomingResolved = resolveEffectiveRuleAndTemplate(
    "rule-installment-upcoming",
    rules,
    templates
  );
  const overdueResolved = resolveEffectiveRuleAndTemplate(
    "rule-installment-overdue",
    rules,
    templates
  );

  const ruleIdsToCheck = [
    upcomingResolved?.rule.id || "rule-installment-upcoming",
    overdueResolved?.rule.id || "rule-installment-overdue"
  ];
  const existingLogs = await fetchRecentLogsForRulesSafe(
    actor,
    ruleIdsToCheck,
    ctx?.existingLogs
  );

  const now = new Date();
  const todayIst = getIstDateString(now);

  let upcomingCount = 0;
  let overdueCount = 0;
  let updatedOverdueDocs = 0;

  for (const student of students) {
    if (!isStudentEligibleForNotification(student)) continue;
    if (actor.role === "CONTRIBUTOR" && student.createdByUid !== actorUid) continue;

    const classification = classifyStudentInstallmentsForReminders(student, {
      now,
      upcomingWindowDays: 3
    });
    if (!classification.isEligible) continue;

    const overdueIdsToFlip = new Set(
      classification.overdue
        .filter((item) => item.shouldFlipToOverdue)
        .map((item) => item.installment.id)
    );

    if (overdueIdsToFlip.size > 0) {
      const updatedInstallments = (student.installments || []).map((inst) =>
        overdueIdsToFlip.has(inst.id)
          ? { ...inst, status: "Overdue" as const }
          : inst
      );
      try {
        await updateDoc(doc(db, "students", student.id), {
          installments: updatedInstallments,
          updatedAt: serverTimestamp()
        });
        updatedOverdueDocs++;
      } catch (err) {
        console.warn(`Failed updating overdue status on student ${student.id}:`, err);
      }
    }

    const courseName =
      ctx?.courses?.find((c) => c.id === student.courseId)?.name ||
      student.courseId ||
      "Course";
    const batchName =
      ctx?.batches?.find((b) => b.id === student.batchId)?.name ||
      student.batchId ||
      "Batch";

    // Upcoming T-3 Days reminders (Student external Email/SMS)
    if (upcomingResolved && upcomingResolved.rule.enabled && upcomingResolved.template.active) {
      const studentChannels = upcomingResolved.rule.channels.filter((ch) => ch !== "in_app");
      if (studentChannels.length > 0 && (student.email || student.phone)) {
        for (const item of classification.upcoming) {
          const amountText = formatINRFromPaise(item.amountDuePaise);
          const res = await dispatchEngineNotificationDoc(actor, {
            rule: { ...upcomingResolved.rule, channels: studentChannels },
            template: upcomingResolved.template,
            variables: {
              name: student.name,
              amount: amountText,
              course: courseName,
              batch: batchName,
              due_date: item.installment.dueDate
            },
            recipientEmail: student.email || undefined,
            recipientPhone: student.phone || undefined,
            recipientLabel: student.name,
            recipientRole: "STUDENT",
            eventUniqueId: `${todayIst}_${item.installment.id}`,
            settings,
            existingLogs,
            targetIsDeleted: false
          });
          if (res.dispatchedChannels.length > 0 || res.deferredChannels.length > 0) {
            upcomingCount++;
          }
        }
      }
    }

    // Overdue installment alerts (Student Email/SMS + Staff/Admin In-App)
    if (overdueResolved && overdueResolved.rule.enabled && overdueResolved.template.active) {
      const studentChannels = overdueResolved.rule.channels.filter((ch) => ch !== "in_app");
      const hasInApp = overdueResolved.rule.channels.includes("in_app");

      for (const item of classification.overdue) {
        const amountText = formatINRFromPaise(item.amountDuePaise);
        const vars = {
          name: student.name,
          amount: amountText,
          course: courseName,
          batch: batchName,
          due_date: item.installment.dueDate
        };
        let sentForInstallment = false;

        if (studentChannels.length > 0 && (student.email || student.phone)) {
          const studentRes = await dispatchEngineNotificationDoc(actor, {
            rule: { ...overdueResolved.rule, channels: studentChannels },
            template: overdueResolved.template,
            variables: vars,
            recipientEmail: student.email || undefined,
            recipientPhone: student.phone || undefined,
            recipientLabel: student.name,
            recipientRole: "STUDENT",
            eventUniqueId: `${todayIst}_${item.installment.id}`,
            settings,
            existingLogs,
            targetIsDeleted: false
          });
          if (studentRes.dispatchedChannels.length > 0 || studentRes.deferredChannels.length > 0) {
            sentForInstallment = true;
          }
        }

        if (hasInApp) {
          const staffRecipientUid = student.createdByUid || actorUid;
          const staffRes = await dispatchEngineNotificationDoc(actor, {
            rule: { ...overdueResolved.rule, channels: ["in_app"] },
            template: overdueResolved.template,
            variables: vars,
            recipientId: staffRecipientUid,
            recipientLabel: `${student.name} (Overdue)`,
            recipientRole: "ADMIN",
            eventUniqueId: `${todayIst}_${item.installment.id}_staff`,
            link: {
              tab: "installments",
              recordId: student.id,
              label: "View Installments"
            },
            settings,
            existingLogs,
            targetIsDeleted: false
          });
          if (staffRes.dispatchedChannels.length > 0) {
            sentForInstallment = true;
          }
        }

        if (sentForInstallment) {
          overdueCount++;
        }
      }
    }
  }

  const remindersCount = upcomingCount + overdueCount;
  if (remindersCount > 0 || updatedOverdueDocs > 0) {
    await appendAuditLogDoc(
      actor,
      "Fees",
      "Update",
      `Fee reminder scan (${todayIst}): ${upcomingCount} upcoming (T-3 days) and ${overdueCount} overdue alerts dispatched across active students (${updatedOverdueDocs} student schedules marked Overdue).`
    );
  }

  return {
    remindersCount,
    upcomingCount,
    overdueCount,
    updatedOverdueDocs
  };
}

/**
 * 4. Low Attendance Monthly Alert (`rule-attendance-low`)
 * Alerts Student (Email/SMS) and Admin (In-App) when monthly attendance falls below threshold.
 */
export async function notifyLowAttendanceForSummaries(
  actor: User,
  summaries: StudentAttendanceSummary[],
  ctx?: StudentNotificationContext
): Promise<number> {
  if (!summaries || summaries.length === 0) return 0;
  try {
    const settings = await fetchSettingsSafe(ctx?.settings);
    const threshold = getLowAttendanceAlertThreshold(settings);
    const lowSummaries = summaries.filter(
      (s) => !isRecordDeleted(s) && Number(s.attendancePercentage) < threshold
    );
    if (lowSummaries.length === 0) return 0;

    const { rules, templates } = await fetchRulesAndTemplatesSafe(
      actor,
      ctx?.rules,
      ctx?.templates
    );
    const resolved = resolveEffectiveRuleAndTemplate("rule-attendance-low", rules, templates);
    if (!resolved || !resolved.rule.enabled || !resolved.template.active) return 0;

    let studentList = ctx?.students || [];
    if (studentList.length === 0) {
      try {
        const snap = await getDocs(query(collection(db, "students"), limit(500)));
        studentList = snap.docs.map((d) => ({ ...(d.data() as Student), id: d.id }));
      } catch {
        studentList = [];
      }
    }

    const existingLogs = await fetchRecentLogsForRulesSafe(
      actor,
      [resolved.rule.id],
      ctx?.existingLogs
    );

    const actorUid = actor.uid || actor.id;
    let alertedCount = 0;

    for (const summary of lowSummaries) {
      const student = studentList.find((s) => s.id === summary.studentId);
      if (!isStudentEligibleForNotification(student)) continue;

      const { courseName, batchName } = await resolveCourseAndBatchNames(
        summary.courseId || student!.courseId,
        summary.batchId || student!.batchId,
        ctx?.courses,
        ctx?.batches
      );
      const batchWithPct = `${batchName} (${summary.attendancePercentage}%)`;
      const variables = {
        name: student!.name,
        batch: batchWithPct,
        course: courseName,
        month: summary.month
      };

      const studentChannels = resolved.rule.channels.filter((ch) => ch !== "in_app");
      let dispatchedForStudent = false;

      if (studentChannels.length > 0 && (student!.email || student!.phone)) {
        const res = await dispatchEngineNotificationDoc(actor, {
          rule: { ...resolved.rule, channels: studentChannels },
          template: resolved.template,
          variables,
          recipientEmail: student!.email || undefined,
          recipientPhone: student!.phone || undefined,
          recipientLabel: student!.name,
          recipientRole: "STUDENT",
          eventUniqueId: `${summary.month}_${student!.id}`,
          settings,
          existingLogs,
          targetIsDeleted: false
        });
        if (res.dispatchedChannels.length > 0 || res.deferredChannels.length > 0) {
          dispatchedForStudent = true;
        }
      }

      if (resolved.rule.channels.includes("in_app")) {
        const adminRes = await dispatchEngineNotificationDoc(actor, {
          rule: { ...resolved.rule, channels: ["in_app"] },
          template: resolved.template,
          variables,
          recipientId: actorUid,
          recipientLabel: `${student!.name} (${summary.attendancePercentage}%)`,
          recipientRole: "ADMIN",
          eventUniqueId: `${summary.month}_${student!.id}_admin`,
          link: {
            tab: "students",
            recordId: student!.id,
            label: "Student Attendance"
          },
          settings,
          existingLogs,
          targetIsDeleted: false
        });
        if (adminRes.dispatchedChannels.length > 0) {
          dispatchedForStudent = true;
        }
      }

      if (dispatchedForStudent) {
        alertedCount++;
      }
    }

    return alertedCount;
  } catch (err) {
    console.warn("notifyLowAttendanceForSummaries skipped:", err);
    return 0;
  }
}
