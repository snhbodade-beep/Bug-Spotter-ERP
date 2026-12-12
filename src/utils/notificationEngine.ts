import {
  FacultyProfile,
  Installment,
  InstituteSettings,
  Notification,
  NotificationCategory,
  NotificationChannel,
  NotificationPreference,
  NotificationPriority,
  NotificationRule,
  NotificationTemplate,
  Student,
  TeacherProfile,
  UserRole
} from "../types";
import { validatePhone } from "./phone";

export const NOTIFICATION_CATEGORIES: NotificationCategory[] = [
  "Payroll",
  "Batches & Courses",
  "Fees",
  "Approvals",
  "Attendance",
  "Students",
  "System"
];

export const CRITICAL_NOTIFICATION_CATEGORIES: NotificationCategory[] = [
  "Payroll",
  "Fees",
  "Approvals"
];

export const DEFAULT_QUIET_HOURS_START = "21:00";
export const DEFAULT_QUIET_HOURS_END = "08:00";
export const DEFAULT_DAILY_SMS_CAP = 250;
export const DEFAULT_NOTIFICATION_SEND_HOUR_IST = 9;

export const DEFAULT_NOTIFICATION_TEMPLATES: NotificationTemplate[] = [
  {
    id: "tpl-payroll-generated",
    key: "payroll_generated",
    name: "Payroll Statement Ready",
    category: "Payroll",
    priority: "high",
    inAppTitle: "Payroll generated for {month}",
    inAppBody:
      "Your payroll statement for {month} ({amount}) is ready for review in your portal.",
    emailSubject: "Your payroll for {month} is ready",
    emailBody:
      "Hello {name}, your payroll for {month} is ready. Sign in to BugSpotter ERP to review your statement.",
    smsBody: "BugSpotter ERP: Your payroll for {month} is ready. Open portal to view details.",
    dltTemplateId: "DLT-BS-PAYROLL-READY",
    variables: ["name", "month", "amount"],
    active: true
  },
  {
    id: "tpl-payroll-paid",
    key: "payroll_paid",
    name: "Payroll Disbursed",
    category: "Payroll",
    priority: "critical",
    inAppTitle: "Salary disbursed for {month}",
    inAppBody:
      "Payroll payout of {amount} for {month} has been marked Paid. Ref: {batch}.",
    emailSubject: "Your payroll for {month} has been processed",
    emailBody:
      "Hello {name}, your payroll payout for {month} has been processed. Open BugSpotter ERP for receipt details.",
    smsBody: "BugSpotter ERP: Your payroll for {month} has been processed. Check portal for details.",
    dltTemplateId: "DLT-BS-PAYROLL-PAID",
    variables: ["name", "month", "amount", "batch"],
    active: true
  },
  {
    id: "tpl-payroll-updated",
    key: "payroll_updated",
    name: "Payroll Statement Adjusted",
    category: "Payroll",
    priority: "high",
    inAppTitle: "Payroll updated for {month}",
    inAppBody:
      "Your {month} payroll details were updated (Net: {amount}). {batch}",
    emailSubject: "Your payroll for {month} has been updated",
    emailBody:
      "Hello {name}, your payroll details for {month} have been updated. Sign in to BugSpotter ERP to review your statement.",
    smsBody: "BugSpotter ERP: Your payroll for {month} was updated. Open portal to view details.",
    dltTemplateId: "DLT-BS-PAYROLL-UPD",
    variables: ["name", "month", "amount", "batch"],
    active: true
  },
  {
    id: "tpl-teacher-application",
    key: "teacher_application_submitted",
    name: "New Trainer Application",
    category: "Approvals",
    priority: "high",
    inAppTitle: "New Trainer Request: {name}",
    inAppBody: "{name} submitted a trainer application for review and batch assignment.",
    emailSubject: "Trainer approval needed: {name}",
    emailBody:
      "A new trainer application from {name} is awaiting Admin approval in Faculty Management.",
    smsBody: "BugSpotter ERP: New trainer request from {name} awaiting approval.",
    dltTemplateId: "DLT-BS-TRAINER-REQ",
    variables: ["name"],
    active: true
  },
  {
    id: "tpl-teacher-decision",
    key: "teacher_application_decision",
    name: "Trainer Approval Decision",
    category: "Approvals",
    priority: "critical",
    inAppTitle: "Trainer Account Status Updated",
    inAppBody: "Hello {name}, your BugSpotter trainer account status was updated for {batch}.",
    emailSubject: "BugSpotter ERP trainer application update",
    emailBody: "Hello {name}, your trainer onboarding status has been updated. Sign in to view details.",
    smsBody: "BugSpotter ERP: Hello {name}, your trainer onboarding status is updated. Check portal.",
    dltTemplateId: "DLT-BS-TRAINER-DECISION",
    variables: ["name", "batch"],
    active: true
  },
  {
    id: "tpl-batch-assigned",
    key: "teacher_batch_assigned",
    name: "Batch Assigned to Trainer",
    category: "Batches & Courses",
    priority: "high",
    inAppTitle: "Assigned to Batch: {batch}",
    inAppBody: "You have been assigned to {batch} ({course}). Roster and attendance are now active.",
    emailSubject: "New batch assignment: {batch}",
    emailBody: "Hello {name}, you have been assigned to teach {batch} ({course}) in BugSpotter ERP.",
    smsBody: "BugSpotter ERP: Assigned to batch {batch} ({course}). Check your schedule.",
    dltTemplateId: "DLT-BS-BATCH-ASSIGN",
    variables: ["name", "batch", "course"],
    active: true
  },
  {
    id: "tpl-course-updated",
    key: "course_syllabus_updated",
    name: "Course / Syllabus Updated",
    category: "Batches & Courses",
    priority: "normal",
    inAppTitle: "Course Update: {course}",
    inAppBody: "Course {course} for batch {batch} was updated.",
    emailSubject: "Course update: {course}",
    emailBody: "Hello {name}, syllabus or schedule details for {course} ({batch}) have been updated.",
    smsBody: "BugSpotter ERP: Course {course} ({batch}) updated.",
    dltTemplateId: "DLT-BS-COURSE-UPD",
    variables: ["name", "course", "batch"],
    active: true
  },
  {
    id: "tpl-student-welcome",
    key: "student_admission_welcome",
    name: "Student Admission Confirmation",
    category: "Students",
    priority: "normal",
    inAppTitle: "Admission Confirmed: {name}",
    inAppBody: "{name} enrolled in {course} ({batch}).",
    emailSubject: "Welcome to BugSpotter: {course}",
    emailBody: "Hello {name}, your admission to {course} (Batch: {batch}) is confirmed.",
    smsBody: "Welcome {name} to BugSpotter! Admission confirmed for {course} ({batch}).",
    dltTemplateId: "DLT-BS-STU-WELCOME",
    variables: ["name", "course", "batch"],
    active: true
  },
  {
    id: "tpl-fee-receipt",
    key: "student_fee_receipt",
    name: "Fee Payment Receipt",
    category: "Fees",
    priority: "normal",
    inAppTitle: "Fee Receipt: {name} ({amount})",
    inAppBody: "Received {amount} from {name} for {course}.",
    emailSubject: "Fee payment receipt for {course}",
    emailBody: "Hello {name}, payment of {amount} for {course} has been recorded.",
    smsBody: "BugSpotter: Received {amount} fee payment for {course}. Thank you, {name}!",
    dltTemplateId: "DLT-BS-FEE-RECEIPT",
    variables: ["name", "amount", "course"],
    active: true
  },
  {
    id: "tpl-installment-upcoming",
    key: "student_installment_due_upcoming",
    name: "Upcoming Installment Reminder",
    category: "Fees",
    priority: "high",
    inAppTitle: "Upcoming Fee Due: {name}",
    inAppBody: "Installment of {amount} for {name} ({course}) is due on {due_date}.",
    emailSubject: "Fee installment reminder due {due_date}",
    emailBody: "Hello {name}, your installment of {amount} for {course} is due on {due_date}.",
    smsBody: "Reminder: {name}, fee installment of {amount} for {course} is due on {due_date}.",
    dltTemplateId: "DLT-BS-FEE-UPCOMING",
    variables: ["name", "amount", "course", "due_date"],
    active: true
  },
  {
    id: "tpl-installment-overdue",
    key: "student_installment_overdue",
    name: "Overdue Installment Alert",
    category: "Fees",
    priority: "critical",
    inAppTitle: "Overdue Fee Alert: {name}",
    inAppBody: "Installment of {amount} for {name} ({course}) was due on {due_date}.",
    emailSubject: "Action required: Overdue fee installment ({due_date})",
    emailBody: "Hello {name}, your installment of {amount} for {course} was due on {due_date}. Please settle soon.",
    smsBody: "Urgent: {name}, fee installment of {amount} for {course} is overdue since {due_date}.",
    dltTemplateId: "DLT-BS-FEE-OVERDUE",
    variables: ["name", "amount", "course", "due_date"],
    active: true
  },
  {
    id: "tpl-attendance-low",
    key: "student_low_attendance_warning",
    name: "Low Attendance Alert",
    category: "Attendance",
    priority: "high",
    inAppTitle: "Low Attendance Alert: {name}",
    inAppBody: "Attendance for {name} in {batch} for {month} is below threshold.",
    emailSubject: "Attendance alert for {month} ({batch})",
    emailBody: "Hello {name}, your {month} attendance in {batch} is below the institute requirement.",
    smsBody: "BugSpotter Alert: {name}, your {month} attendance in {batch} is low. Contact mentor.",
    dltTemplateId: "DLT-BS-ATT-LOW",
    variables: ["name", "batch", "month"],
    active: true
  },
  {
    id: "tpl-daily-digest",
    key: "admin_daily_operations_digest",
    name: "Admin Daily Operations Digest",
    category: "System",
    priority: "low",
    inAppTitle: "Daily Operations Summary",
    inAppBody: "Daily digest ready for {month}: collections, overdue alerts, and pending approvals.",
    emailSubject: "BugSpotter Daily Operations Digest",
    emailBody: "Hello {name}, your daily BugSpotter ERP summary is ready in the Notifications center.",
    smsBody: "BugSpotter ERP: Daily summary ready.",
    dltTemplateId: "DLT-BS-DAILY-DIGEST",
    variables: ["name", "month"],
    active: true
  },
  {
    id: "tpl-monthly-digest",
    key: "superadmin_monthly_finance_digest",
    name: "Super Admin Monthly Finance Digest",
    category: "System",
    priority: "normal",
    inAppTitle: "Monthly Financial Digest: {month}",
    inAppBody: "Monthly revenue, expenses, payroll, and SMS cost summary for {month} is ready.",
    emailSubject: "BugSpotter Monthly Digest ({month})",
    emailBody: "Hello {name}, the monthly financial & operations digest for {month} is available.",
    smsBody: "BugSpotter ERP: Monthly digest for {month} is ready.",
    dltTemplateId: "DLT-BS-MONTHLY-DIGEST",
    variables: ["name", "month"],
    active: true
  },
  {
    id: "tpl-yearly-digest",
    key: "superadmin_annual_archive_digest",
    name: "Annual System & Archive Digest",
    category: "System",
    priority: "low",
    inAppTitle: "Annual Audit & Retention Summary",
    inAppBody: "Annual workspace summary and retention audit notice.",
    emailSubject: "BugSpotter Annual Summary",
    emailBody: "Hello {name}, your annual BugSpotter ERP governance report is ready.",
    smsBody: "BugSpotter ERP: Annual governance summary ready.",
    dltTemplateId: "DLT-BS-YEARLY-DIGEST",
    variables: ["name"],
    active: true
  },
  {
    id: "tpl-contributor-update",
    key: "contributor_record_notice",
    name: "Record Status / Edit Notice",
    category: "System",
    priority: "normal",
    inAppTitle: "Record Updated: {name}",
    inAppBody: "Update recorded for {name} ({course}).",
    emailSubject: "BugSpotter record update: {name}",
    emailBody: "Hello, a record update was logged for {name} ({course}).",
    smsBody: "BugSpotter ERP: Update logged for {name}.",
    dltTemplateId: "DLT-BS-RECORD-UPD",
    variables: ["name", "course"],
    active: true
  }
];

export const DEFAULT_NOTIFICATION_RULES: NotificationRule[] = [
  {
    id: "rule-payroll-generated",
    eventKey: "payroll_generated",
    name: "Trainer Payroll Generated",
    description: "Notify trainer and admin when monthly payroll is calculated (no figures in SMS/email subject).",
    category: "Payroll",
    recipientRoles: ["TEACHER", "ADMIN", "SUPER_ADMIN"],
    triggerType: "event",
    priority: "high",
    enabled: true,
    channels: ["in_app", "email", "sms"],
    templateId: "tpl-payroll-generated",
    dedupePeriod: "monthly",
    respectQuietHours: true,
    isCritical: true
  },
  {
    id: "rule-payroll-paid",
    eventKey: "payroll_paid",
    name: "Trainer Payroll Disbursed",
    description: "Instant notice when salary status transitions to Paid.",
    category: "Payroll",
    recipientRoles: ["TEACHER", "ADMIN", "SUPER_ADMIN"],
    triggerType: "event",
    priority: "critical",
    enabled: true,
    channels: ["in_app", "email", "sms"],
    templateId: "tpl-payroll-paid",
    dedupePeriod: "monthly",
    respectQuietHours: false,
    isCritical: true
  },
  {
    id: "rule-payroll-updated",
    eventKey: "payroll_updated",
    name: "Trainer Payroll Adjusted / Updated",
    description: "Notify trainer when bonus, deductions, or lecture count are edited (no figures in SMS/email).",
    category: "Payroll",
    recipientRoles: ["TEACHER", "ADMIN", "SUPER_ADMIN"],
    triggerType: "event",
    priority: "high",
    enabled: true,
    channels: ["in_app", "email", "sms"],
    templateId: "tpl-payroll-updated",
    dedupePeriod: "per_event",
    respectQuietHours: true,
    isCritical: true
  },
  {
    id: "rule-teacher-application",
    eventKey: "teacher_application_submitted",
    name: "Trainer Onboarding Request",
    description: "Alert Admin & Super Admin when a new trainer registers via Join as Trainer.",
    category: "Approvals",
    recipientRoles: ["ADMIN", "SUPER_ADMIN"],
    triggerType: "event",
    priority: "high",
    enabled: true,
    channels: ["in_app", "email"],
    templateId: "tpl-teacher-application",
    dedupePeriod: "per_event",
    respectQuietHours: true,
    isCritical: true
  },
  {
    id: "rule-teacher-decision",
    eventKey: "teacher_application_decision",
    name: "Trainer Approval / Rejection",
    description: "Critical notice to trainer when approved or rejected.",
    category: "Approvals",
    recipientRoles: ["TEACHER"],
    triggerType: "event",
    priority: "critical",
    enabled: true,
    channels: ["in_app", "email", "sms"],
    templateId: "tpl-teacher-decision",
    dedupePeriod: "per_event",
    respectQuietHours: false,
    isCritical: true
  },
  {
    id: "rule-batch-assigned",
    eventKey: "teacher_batch_assigned",
    name: "Trainer Batch Assignment",
    description: "Notify trainer when assigned to or removed from a cohort.",
    category: "Batches & Courses",
    recipientRoles: ["TEACHER"],
    triggerType: "event",
    priority: "high",
    enabled: true,
    channels: ["in_app", "email"],
    templateId: "tpl-batch-assigned",
    dedupePeriod: "per_event",
    respectQuietHours: true
  },
  {
    id: "rule-course-updated",
    eventKey: "course_syllabus_updated",
    name: "Course Syllabus / Schedule Update",
    description: "Notify assigned trainers and contributors when course syllabus or batch timings change.",
    category: "Batches & Courses",
    recipientRoles: ["TEACHER", "CONTRIBUTOR"],
    triggerType: "event",
    priority: "normal",
    enabled: true,
    channels: ["in_app"],
    templateId: "tpl-course-updated",
    dedupePeriod: "daily",
    respectQuietHours: true
  },
  {
    id: "rule-student-welcome",
    eventKey: "student_admission_welcome",
    name: "Student Admission Welcome",
    description: "Send enrollment confirmation SMS/Email to newly admitted students.",
    category: "Students",
    recipientRoles: ["STUDENT"],
    triggerType: "event",
    priority: "normal",
    enabled: true,
    channels: ["email", "sms"],
    templateId: "tpl-student-welcome",
    dedupePeriod: "once",
    respectQuietHours: true
  },
  {
    id: "rule-fee-receipt",
    eventKey: "student_fee_receipt",
    name: "Fee Payment Receipt Dispatch",
    description: "Send instant fee receipt confirmation on payment collection.",
    category: "Fees",
    recipientRoles: ["STUDENT", "CONTRIBUTOR", "ADMIN"],
    triggerType: "event",
    priority: "normal",
    enabled: true,
    channels: ["in_app", "email", "sms"],
    templateId: "tpl-fee-receipt",
    dedupePeriod: "per_event",
    respectQuietHours: true,
    isCritical: true
  },
  {
    id: "rule-installment-upcoming",
    eventKey: "student_installment_due_upcoming",
    name: "Upcoming Fee Installment Reminder (T-3 Days)",
    description: "Daily scheduled job reminding active non-deleted students 3 days before due date.",
    category: "Fees",
    recipientRoles: ["STUDENT"],
    triggerType: "scheduled",
    scheduleCron: "0 9 * * *",
    priority: "high",
    enabled: true,
    channels: ["email", "sms"],
    templateId: "tpl-installment-upcoming",
    dedupePeriod: "daily",
    respectQuietHours: true,
    isCritical: true
  },
  {
    id: "rule-installment-overdue",
    eventKey: "student_installment_overdue",
    name: "Overdue Fee Installment Alert",
    description: "Daily scheduled scan flagging overdue installments and notifying student + admin.",
    category: "Fees",
    recipientRoles: ["STUDENT", "ADMIN", "CONTRIBUTOR"],
    triggerType: "scheduled",
    scheduleCron: "0 9 * * *",
    priority: "critical",
    enabled: true,
    channels: ["in_app", "email", "sms"],
    templateId: "tpl-installment-overdue",
    dedupePeriod: "daily",
    respectQuietHours: false,
    isCritical: true
  },
  {
    id: "rule-attendance-low",
    eventKey: "student_low_attendance_warning",
    name: "Low Attendance Monthly Alert",
    description: "Monthly check alerting students & admins below configured attendance threshold.",
    category: "Attendance",
    recipientRoles: ["STUDENT", "ADMIN"],
    triggerType: "scheduled",
    scheduleCron: "0 10 1 * *",
    priority: "high",
    enabled: true,
    channels: ["in_app", "email", "sms"],
    templateId: "tpl-attendance-low",
    dedupePeriod: "monthly",
    respectQuietHours: true
  },
  {
    id: "rule-admin-daily-digest",
    eventKey: "admin_daily_operations_digest",
    name: "Admin Daily Operations Digest",
    description: "Daily evening summary of collections, overdue dues, and pending approvals.",
    category: "System",
    recipientRoles: ["ADMIN", "SUPER_ADMIN"],
    triggerType: "scheduled",
    scheduleCron: "0 20 * * *",
    priority: "low",
    enabled: true,
    channels: ["in_app", "email"],
    templateId: "tpl-daily-digest",
    dedupePeriod: "daily",
    respectQuietHours: true
  },
  {
    id: "rule-superadmin-monthly-digest",
    eventKey: "superadmin_monthly_finance_digest",
    name: "Super Admin Monthly Finance & SMS Cost Digest",
    description: "Monthly digest on 1st of month summarizing P&L, payroll totals, and SMS usage.",
    category: "System",
    recipientRoles: ["SUPER_ADMIN"],
    triggerType: "scheduled",
    scheduleCron: "30 8 1 * *",
    priority: "normal",
    enabled: true,
    channels: ["in_app", "email"],
    templateId: "tpl-monthly-digest",
    dedupePeriod: "monthly",
    respectQuietHours: true
  },
  {
    id: "rule-superadmin-yearly-digest",
    eventKey: "superadmin_annual_archive_digest",
    name: "Annual Governance & Retention Summary",
    description: "Yearly summary on Jan 1 for Super Admin review.",
    category: "System",
    recipientRoles: ["SUPER_ADMIN"],
    triggerType: "scheduled",
    scheduleCron: "0 9 1 1 *",
    priority: "low",
    enabled: true,
    channels: ["in_app", "email"],
    templateId: "tpl-yearly-digest",
    dedupePeriod: "yearly",
    respectQuietHours: true
  },
  {
    id: "rule-contributor-record",
    eventKey: "contributor_record_notice",
    name: "Contributor Record Activity Notice",
    description: "Inform contributor when an admin modifies or verifies a record they created.",
    category: "System",
    recipientRoles: ["CONTRIBUTOR"],
    triggerType: "event",
    priority: "normal",
    enabled: true,
    channels: ["in_app"],
    templateId: "tpl-contributor-update",
    dedupePeriod: "per_event",
    respectQuietHours: true
  }
];

export function buildDefaultNotificationPreferences(uid: string): NotificationPreference {
  return {
    uid,
    inAppEnabled: true,
    emailEnabled: true,
    smsEnabled: true,
    categories: {
      Payroll: { inApp: true, email: true, sms: true },
      "Batches & Courses": { inApp: true, email: true, sms: false },
      Fees: { inApp: true, email: true, sms: true },
      Approvals: { inApp: true, email: true, sms: true },
      Attendance: { inApp: true, email: true, sms: false },
      Students: { inApp: true, email: true, sms: true },
      System: { inApp: true, email: true, sms: false }
    }
  };
}

/**
 * Merges stored user preferences with defaults and forces critical categories
 * (Payroll, Fees, Approvals) to keep In-App notifications locked ON.
 */
export function mergeNotificationPreferences(
  raw: Partial<NotificationPreference> | null | undefined,
  uid: string
): NotificationPreference {
  const base = buildDefaultNotificationPreferences(uid);
  if (!raw) return base;
  const mergedCats = { ...base.categories };
  for (const cat of NOTIFICATION_CATEGORIES) {
    const incoming = raw.categories?.[cat];
    const isCritical = CRITICAL_NOTIFICATION_CATEGORIES.includes(cat);
    mergedCats[cat] = {
      inApp: isCritical ? true : incoming?.inApp ?? base.categories[cat].inApp,
      email: incoming?.email ?? base.categories[cat].email,
      sms: incoming?.sms ?? base.categories[cat].sms
    };
  }
  return {
    uid,
    inAppEnabled: true, // critical categories always require in-app bell active
    emailEnabled: raw.emailEnabled ?? base.emailEnabled,
    smsEnabled: raw.smsEnabled ?? base.smsEnabled,
    categories: mergedCats,
    updatedAt: raw.updatedAt
  };
}

export function renderTemplateString(
  template: string,
  variables: Record<string, string | number | undefined | null>
): string {
  return String(template || "").replace(/\{([a-zA-Z0-9_]+)\}/g, (_match, key) => {
    const val = variables[key];
    return val !== undefined && val !== null && String(val).trim() !== ""
      ? String(val)
      : `{${key}}`;
  });
}

/**
 * Privacy Guard: Never put full salary details/figures in SMS or email subject lines.
 */
export function sanitizePayrollChannelText(
  category: NotificationCategory,
  channel: NotificationChannel,
  text: string,
  monthLabel?: string
): string {
  if (category !== "Payroll" || channel === "in_app") {
    return String(text || "");
  }
  const monthText = monthLabel ? ` for ${monthLabel}` : "";
  const hasCurrencyOrAmount = /(₹|rs\.?|inr|\b\d{3,}\b)/i.test(text);
  if (!hasCurrencyOrAmount) {
    return String(text || "");
  }
  return channel === "sms"
    ? `BugSpotter ERP: Your payroll${monthText} is ready. Open portal to view details.`
    : `Your payroll${monthText} is ready`;
}

function parseHmToMinutes(hm: string, fallbackMinutes: number): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hm || "").trim());
  if (!m) return fallbackMinutes;
  const hh = Math.min(23, Math.max(0, Number(m[1])));
  const mm = Math.min(59, Math.max(0, Number(m[2])));
  return hh * 60 + mm;
}

/**
 * Returns true if the instant falls within configured quiet hours (default 21:00–08:00 IST).
 */
export function isWithinQuietHours(
  date: Date = new Date(),
  quietStart: string = DEFAULT_QUIET_HOURS_START,
  quietEnd: string = DEFAULT_QUIET_HOURS_END,
  timeZone: string = "Asia/Kolkata"
): boolean {
  const startMin = parseHmToMinutes(quietStart, 21 * 60);
  const endMin = parseHmToMinutes(quietEnd, 8 * 60);
  if (startMin === endMin) return false;

  let hour = date.getHours();
  let minute = date.getMinutes();
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    }).formatToParts(date);
    const hPart = parts.find((p) => p.type === "hour")?.value;
    const mPart = parts.find((p) => p.type === "minute")?.value;
    if (hPart !== undefined && mPart !== undefined) {
      hour = Number(hPart) % 24;
      minute = Number(mPart) % 60;
    }
  } catch {
    // fallback to local time if Intl timezone fails
  }

  const nowMin = hour * 60 + minute;
  if (startMin > endMin) {
    // Overnight window, e.g. 21:00 -> 08:00
    return nowMin >= startMin || nowMin < endMin;
  }
  return nowMin >= startMin && nowMin < endMin;
}

export function buildDedupeKey(ruleId: string, recipientKey: string, periodKey: string): string {
  const clean = (s: string) =>
    String(s || "na")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, "_")
      .slice(0, 80);
  return `${clean(ruleId)}__${clean(recipientKey)}__${clean(periodKey)}`;
}

export function getPeriodKeyForDedupe(
  period: NotificationRule["dedupePeriod"],
  now: Date = new Date(),
  eventUniqueId?: string
): string {
  const iso = now.toISOString();
  switch (period) {
    case "once":
      return eventUniqueId || "once";
    case "daily":
      return eventUniqueId && /^\d{4}-\d{2}-\d{2}/.test(eventUniqueId) ? eventUniqueId : iso.slice(0, 10);
    case "monthly":
      return eventUniqueId && /^\d{4}-\d{2}/.test(eventUniqueId) ? eventUniqueId : iso.slice(0, 7);
    case "yearly":
      return eventUniqueId && /^\d{4}/.test(eventUniqueId) ? eventUniqueId : iso.slice(0, 4);
    case "per_event":
    default:
      return eventUniqueId || String(now.getTime());
  }
}

export function getSmsAllowanceStatus(
  settings: Partial<InstituteSettings> | null | undefined,
  now: Date = new Date()
): {
  cap: number;
  dailyUsed: number;
  monthlyUsed: number;
  remainingToday: number;
  capReached: boolean;
  todayKey: string;
  monthKey: string;
} {
  const cap = Math.max(0, Number(settings?.dailySmsCap ?? DEFAULT_DAILY_SMS_CAP));
  const todayKey = now.toISOString().slice(0, 10);
  const monthKey = now.toISOString().slice(0, 7);
  const dailyUsed = settings?.dailySmsDate === todayKey ? Math.max(0, Number(settings?.dailySmsCount ?? 0)) : 0;
  const monthlyUsed =
    settings?.monthlySmsMonth === monthKey ? Math.max(0, Number(settings?.monthlySmsCount ?? 0)) : 0;
  const remainingToday = Math.max(0, cap - dailyUsed);
  return {
    cap,
    dailyUsed,
    monthlyUsed,
    remainingToday,
    capReached: cap > 0 && dailyUsed >= cap,
    todayKey,
    monthKey
  };
}

export interface ChannelResolutionInput {
  rule: NotificationRule;
  priority: NotificationPriority;
  preferences?: NotificationPreference | null;
  settings?: Partial<InstituteSettings> | null;
  recipientEmail?: string;
  recipientPhone?: string;
  now?: Date;
}

export interface ChannelResolutionResult {
  dispatchNow: NotificationChannel[];
  deferredQuietHours: NotificationChannel[];
  skipped: Array<{ channel: NotificationChannel; reason: string }>;
  normalizedPhone?: string;
}

export function resolveChannelsForDispatch(input: ChannelResolutionInput): ChannelResolutionResult {
  const now = input.now || new Date();
  const { rule, priority, preferences, settings } = input;
  const dispatchNow: NotificationChannel[] = [];
  const deferredQuietHours: NotificationChannel[] = [];
  const skipped: Array<{ channel: NotificationChannel; reason: string }> = [];
  let normalizedPhone: string | undefined;

  if (settings?.notificationsEnabled === false || !rule.enabled) {
    for (const ch of rule.channels) {
      skipped.push({
        channel: ch,
        reason: settings?.notificationsEnabled === false ? "Global notifications disabled" : "Rule disabled"
      });
    }
    return { dispatchNow, deferredQuietHours, skipped };
  }

  const isCriticalCat = CRITICAL_NOTIFICATION_CATEGORIES.includes(rule.category);
  const catPref = preferences?.categories?.[rule.category];
  const quiet = isWithinQuietHours(
    now,
    settings?.quietHoursStart || DEFAULT_QUIET_HOURS_START,
    settings?.quietHoursEnd || DEFAULT_QUIET_HOURS_END
  );
  const smsCap = getSmsAllowanceStatus(settings, now);

  for (const channel of rule.channels) {
    if (channel === "in_app") {
      const allowed = isCriticalCat ? true : (preferences?.inAppEnabled ?? true) && (catPref?.inApp ?? true);
      if (allowed) {
        dispatchNow.push("in_app");
      } else {
        skipped.push({ channel, reason: "Opted out of in-app notifications for category" });
      }
      continue;
    }

    if (channel === "email") {
      if (settings?.emailAlertsEnabled === false) {
        skipped.push({ channel, reason: "Email alerts disabled in global settings" });
        continue;
      }
      if (preferences && (!preferences.emailEnabled || catPref?.email === false)) {
        skipped.push({ channel, reason: "User opted out of email for category" });
        continue;
      }
      if (!input.recipientEmail || !input.recipientEmail.includes("@")) {
        skipped.push({ channel, reason: "Missing or invalid recipient email" });
        continue;
      }
      dispatchNow.push("email");
      continue;
    }

    if (channel === "sms") {
      if (settings?.smsAlertsEnabled === false) {
        skipped.push({ channel, reason: "SMS alerts disabled in global settings" });
        continue;
      }
      if (preferences && (!preferences.smsEnabled || catPref?.sms === false)) {
        skipped.push({ channel, reason: "User opted out of SMS for category" });
        continue;
      }
      const phoneCheck = validatePhone(input.recipientPhone || "");
      if (!phoneCheck.valid) {
        skipped.push({
          channel,
          reason: `Invalid SMS phone (${input.recipientPhone || "empty"}): ${phoneCheck.error || "invalid format"}`
        });
        continue;
      }
      normalizedPhone = phoneCheck.formatted;

      if (smsCap.capReached) {
        skipped.push({ channel, reason: `Daily SMS cap reached (${smsCap.dailyUsed}/${smsCap.cap})` });
        continue;
      }

      if (quiet && rule.respectQuietHours && priority !== "critical") {
        deferredQuietHours.push("sms");
      } else {
        dispatchNow.push("sms");
      }
      continue;
    }

    if (channel === "whatsapp") {
      if (!settings?.whatsappAlertsEnabled) {
        skipped.push({ channel, reason: "WhatsApp alerts feature flag is OFF" });
        continue;
      }
      dispatchNow.push("whatsapp");
    }
  }

  return { dispatchNow, deferredQuietHours, skipped, normalizedPhone };
}

export function canUserReadNotification(
  notif: Notification,
  viewerUid: string,
  viewerRole: UserRole
): boolean {
  if (isRecordSoftDeleted(notif)) return false;
  if (viewerRole === "SUPER_ADMIN" || viewerRole === "ADMIN") {
    return true;
  }
  if (notif.recipientId) {
    return notif.recipientId === viewerUid;
  }
  if (notif.category === "Payroll") {
    return false;
  }
  if (viewerRole === "TEACHER") {
    return false;
  }
  return notif.createdByUid === viewerUid;
}

function isRecordSoftDeleted(doc: { isDeleted?: boolean }): boolean {
  return doc?.isDeleted === true;
}

export function formatActorAttribution(
  actorName?: string,
  actorRole?: string
): string | undefined {
  if (!actorName) return undefined;
  return actorRole ? `Changed by ${actorName} (${actorRole})` : `Changed by ${actorName}`;
}

export function isNotificationTargetEligible(
  record?: { isDeleted?: boolean } | null
): boolean {
  if (!record) return false;
  return record.isDeleted !== true;
}

export function resolveEffectiveRuleAndTemplate(
  ruleId: string,
  rules?: NotificationRule[] | null,
  templates?: NotificationTemplate[] | null
): { rule: NotificationRule; template: NotificationTemplate } | null {
  const fallbackRule = DEFAULT_NOTIFICATION_RULES.find((r) => r.id === ruleId);
  const activeRule =
    (rules || []).find((r) => r.id === ruleId) || fallbackRule;
  if (!activeRule) return null;

  const fallbackTpl =
    DEFAULT_NOTIFICATION_TEMPLATES.find((t) => t.id === activeRule.templateId) ||
    DEFAULT_NOTIFICATION_TEMPLATES[0];
  const activeTpl =
    (templates || []).find((t) => t.id === activeRule.templateId) || fallbackTpl;
  if (!activeTpl) return null;

  return { rule: activeRule, template: activeTpl };
}

export function findLinkedTeacherForFaculty(
  faculty: Pick<FacultyProfile, "id" | "email"> | null | undefined,
  teachers: TeacherProfile[]
): TeacherProfile | undefined {
  if (!faculty) return undefined;
  const activeTeachers = (teachers || []).filter((t) => !isRecordSoftDeleted(t));
  const byProfileId = activeTeachers.find((t) => t.facultyProfileId === faculty.id);
  if (byProfileId) return byProfileId;

  const facEmail = String(faculty.email || "").trim().toLowerCase();
  if (!facEmail) return undefined;
  return activeTeachers.find(
    (t) => String(t.email || "").trim().toLowerCase() === facEmail
  );
}

export function buildPayrollNotificationVariables(params: {
  recipientName: string;
  month: string;
  amountFormatted: string;
  detailText: string;
}): Record<string, string> {
  return {
    name: params.recipientName || "Trainer",
    month: params.month,
    amount: params.amountFormatted,
    batch: params.detailText || params.month
  };
}

export function buildContributorChangeVariables(params: {
  entityLabel: string;
  contextLabel: string;
  actorName?: string;
  actorRole?: string;
}): {
  variables: Record<string, string>;
  attribution?: string;
} {
  const attribution = formatActorAttribution(params.actorName, params.actorRole);
  const courseField = attribution
    ? `${params.contextLabel} · ${attribution}`
    : params.contextLabel;
  return {
    variables: {
      name: params.entityLabel,
      course: courseField
    },
    attribution
  };
}

export function getIstDateString(date: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).formatToParts(date);
    const y = parts.find((p) => p.type === "year")?.value;
    const m = parts.find((p) => p.type === "month")?.value;
    const d = parts.find((p) => p.type === "day")?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // fallback
  }
  return date.toISOString().slice(0, 10);
}

export function diffDaysIsoDate(fromYmd: string, toYmd: string): number | null {
  const m1 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(fromYmd || "").trim());
  const m2 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(toYmd || "").trim());
  if (!m1 || !m2) return null;
  const t1 = Date.UTC(Number(m1[1]), Number(m1[2]) - 1, Number(m1[3]));
  const t2 = Date.UTC(Number(m2[1]), Number(m2[2]) - 1, Number(m2[3]));
  return Math.round((t2 - t1) / 86400000);
}

export function isStudentEligibleForNotification(
  student?: Pick<Student, "isDeleted" | "status"> | null
): boolean {
  if (!student) return false;
  if (student.isDeleted === true) return false;
  return student.status === "Active";
}

export function getLowAttendanceAlertThreshold(settings?: Partial<InstituteSettings> | null): number {
  const green = Math.min(100, Math.max(1, Number(settings?.attendanceGreenThreshold ?? 85)));
  return Math.min(green, Math.max(0, Number(settings?.attendanceAmberThreshold ?? 75)));
}

export interface ClassifiedInstallmentReminders {
  isEligible: boolean;
  todayYmd: string;
  upcoming: Array<{
    installment: Installment;
    amountDuePaise: number;
    daysUntilDue: number;
  }>;
  overdue: Array<{
    installment: Installment;
    amountDuePaise: number;
    daysOverdue: number;
    shouldFlipToOverdue: boolean;
  }>;
}

export function classifyStudentInstallmentsForReminders(
  student: Pick<Student, "isDeleted" | "status" | "installments">,
  options?: {
    now?: Date;
    upcomingWindowDays?: number;
  }
): ClassifiedInstallmentReminders {
  const todayYmd = getIstDateString(options?.now || new Date());
  if (!isStudentEligibleForNotification(student)) {
    return { isEligible: false, todayYmd, upcoming: [], overdue: [] };
  }

  const upcomingWindowDays = Math.max(0, Number(options?.upcomingWindowDays ?? 3));
  const upcoming: ClassifiedInstallmentReminders["upcoming"] = [];
  const overdue: ClassifiedInstallmentReminders["overdue"] = [];

  for (const inst of student.installments || []) {
    if (!inst || inst.status === "Paid") continue;
    const amountDuePaise = Math.max(
      0,
      Math.round(Number(inst.amount || 0)) - Math.round(Number(inst.amountPaidSoFar || 0))
    );
    if (amountDuePaise <= 0) continue;

    const diff = diffDaysIsoDate(todayYmd, inst.dueDate);
    if (diff === null) {
      if (inst.status === "Overdue") {
        overdue.push({
          installment: inst,
          amountDuePaise,
          daysOverdue: 1,
          shouldFlipToOverdue: false
        });
      }
      continue;
    }

    if (inst.status === "Overdue" || diff < 0) {
      overdue.push({
        installment: inst,
        amountDuePaise,
        daysOverdue: Math.max(1, -diff),
        shouldFlipToOverdue: inst.status !== "Overdue"
      });
    } else if (diff >= 0 && diff <= upcomingWindowDays) {
      upcoming.push({
        installment: inst,
        amountDuePaise,
        daysUntilDue: diff
      });
    }
  }

  return { isEligible: true, todayYmd, upcoming, overdue };
}


