import {
  Batch,
  Course,
  Expense,
  FacultyProfile,
  FeePayment,
  Installment,
  InstituteSettings,
  Notification,
  NotificationCategory,
  NotificationChannel,
  NotificationLog,
  NotificationPreference,
  NotificationPriority,
  NotificationRule,
  NotificationTemplate,
  SoftDeleteFields,
  Student,
  StudentAttendanceSummary,
  TeacherProfile,
  TrainerPayroll,
  User,
  UserRole
} from "../types";
import { formatINRFromPaise } from "./money";
import { validatePhone } from "./phone";
import { normalizeAccountStatus } from "./rbac";

export const BROADCAST_RECIPIENT_SUPER_ADMIN = "__BROADCAST_SUPER_ADMIN__";
export const BROADCAST_RECIPIENT_ADMIN = "__BROADCAST_ADMIN__";
export const BROADCAST_RECIPIENT_ALL = "__BROADCAST_ALL__";

export function getAllowedNotificationRecipientIds(uid: string, role: UserRole): string[] {
  if (role === "SUPER_ADMIN") {
    return [uid, BROADCAST_RECIPIENT_SUPER_ADMIN, BROADCAST_RECIPIENT_ADMIN, BROADCAST_RECIPIENT_ALL];
  }
  if (role === "ADMIN") {
    return [uid, BROADCAST_RECIPIENT_ADMIN, BROADCAST_RECIPIENT_ALL];
  }
  return [uid, BROADCAST_RECIPIENT_ALL];
}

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
    id: "tpl-access-request",
    key: "access_request_submitted",
    name: "New Role Access Request",
    category: "Approvals",
    priority: "high",
    inAppTitle: "New Access Request: {name} ({course})",
    inAppBody: "{name} requested {course} access and is awaiting Super Admin approval.",
    emailSubject: "New access approval requested: {name} ({course})",
    emailBody:
      "A new account from {name} is requesting {course} access and awaits Super Admin approval in Faculty Management -> Requests & Access.",
    smsBody: "BugSpotter ERP: New access request from {name} ({course}) awaiting approval.",
    dltTemplateId: "DLT-BS-ACCESS-REQ",
    variables: ["name", "course"],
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
      "A new trainer application from {name} is awaiting Super Admin approval in Faculty Management.",
    smsBody: "BugSpotter ERP: New trainer request from {name} awaiting approval.",
    dltTemplateId: "DLT-BS-TRAINER-REQ",
    variables: ["name"],
    active: true
  },
  {
    id: "tpl-teacher-decision",
    key: "teacher_application_decision",
    name: "Account & Trainer Approval Decision",
    category: "Approvals",
    priority: "critical",
    inAppTitle: "{role} Account Status: {status}",
    inAppBody:
      "Hello {name}, your {role} account status is now {status}. Assigned batch(es): {batch}.",
    emailSubject: "BugSpotter ERP {role} account update: {status}",
    emailBody:
      "Hello {name}, your {role} account status has been updated to {status}. Assigned batch(es): {batch}. Sign in to view details.",
    smsBody: "BugSpotter ERP: Hello {name}, your {role} account status is now {status}.",
    dltTemplateId: "DLT-BS-TRAINER-DECISION",
    variables: ["name", "role", "status", "batch"],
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
    id: "rule-access-request",
    eventKey: "access_request_submitted",
    name: "New Account Access Request",
    description: "Alert Super Admin when a new user registers requesting Contributor, Teacher, or Read-Only Management access.",
    category: "Approvals",
    recipientRoles: ["SUPER_ADMIN"],
    triggerType: "event",
    priority: "high",
    enabled: true,
    channels: ["in_app", "email"],
    templateId: "tpl-access-request",
    dedupePeriod: "per_event",
    respectQuietHours: true,
    isCritical: true
  },
  {
    id: "rule-teacher-application",
    eventKey: "teacher_application_submitted",
    name: "Trainer Onboarding Request",
    description: "Alert Super Admin when a new trainer registers via Join as Trainer.",
    category: "Approvals",
    recipientRoles: ["SUPER_ADMIN"],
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
      if (settings?.emailAlertsEnabled === false || settings?.emailProvider === "disabled") {
        skipped.push({
          channel,
          reason:
            settings?.emailAlertsEnabled === false
              ? "skipped (dry-run): email alerts disabled"
              : "skipped (dry-run): email provider disabled"
        });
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
      if (settings?.smsAlertsEnabled === false || settings?.smsProvider === "disabled") {
        skipped.push({
          channel,
          reason:
            settings?.smsAlertsEnabled === false
              ? "skipped (dry-run): SMS alerts disabled"
              : "skipped (dry-run): SMS provider disabled"
        });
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
  if (Array.isArray(notif.dismissedBy) && notif.dismissedBy.includes(viewerUid)) {
    return false;
  }
  if (!notif.recipientId) {
    // Legacy notifications created before broadcast sentinels: only allow broadcast-scoped alerts
    if (viewerRole === "SUPER_ADMIN") {
      return (
        !notif.role ||
        notif.role === "SUPER_ADMIN" ||
        notif.role === "ADMIN" ||
        notif.role === "ALL"
      );
    }
    if (viewerRole === "ADMIN") {
      return notif.role === "ADMIN" || notif.role === "ALL";
    }
    return notif.role === "ALL";
  }
  if (notif.recipientId === viewerUid) {
    return true;
  }
  if (notif.recipientId === BROADCAST_RECIPIENT_ALL) {
    return true;
  }
  if (notif.recipientId === BROADCAST_RECIPIENT_ADMIN) {
    return viewerRole === "ADMIN" || viewerRole === "SUPER_ADMIN";
  }
  if (notif.recipientId === BROADCAST_RECIPIENT_SUPER_ADMIN) {
    return viewerRole === "SUPER_ADMIN";
  }
  return false;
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

export function mergeNotificationRulesWithDefaults(
  stored?: NotificationRule[] | null
): NotificationRule[] {
  const map = new Map<string, NotificationRule>();
  for (const def of DEFAULT_NOTIFICATION_RULES) {
    map.set(def.id, def);
  }
  for (const item of stored || []) {
    if (item?.id) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values());
}

export function mergeNotificationTemplatesWithDefaults(
  stored?: NotificationTemplate[] | null
): NotificationTemplate[] {
  const map = new Map<string, NotificationTemplate>();
  for (const def of DEFAULT_NOTIFICATION_TEMPLATES) {
    map.set(def.id, def);
  }
  for (const item of stored || []) {
    if (item?.id) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values());
}

export function formatNotificationLinkLabel(
  link?: Notification["link"] | null
): string {
  const raw = String(link?.label || link?.tab || "Details").trim();
  const stripped = raw.replace(/^(open\s+)+/i, "").trim();
  return stripped ? `Open ${stripped}` : "Open Details";
}

export function resolveEffectiveRuleAndTemplate(
  ruleId: string,
  rules?: NotificationRule[] | null,
  templates?: NotificationTemplate[] | null
): { rule: NotificationRule; template: NotificationTemplate } | null {
  const mergedRules = mergeNotificationRulesWithDefaults(rules);
  const mergedTemplates = mergeNotificationTemplatesWithDefaults(templates);
  const activeRule = mergedRules.find((r) => r.id === ruleId);
  if (!activeRule) return null;

  const activeTpl =
    mergedTemplates.find((t) => t.id === activeRule.templateId) ||
    mergedTemplates[0];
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

export function getPreviousIstMonth(date: Date = new Date()): string {
  const todayIst = getIstDateString(date);
  const [yrStr, moStr] = todayIst.split("-");
  const yr = Number(yrStr);
  const mo = Number(moStr);
  const prev = new Date(Date.UTC(yr, mo - 2, 1));
  return `${prev.getUTCFullYear()}-${String(prev.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function getPreviousIstYear(date: Date = new Date()): string {
  const todayIst = getIstDateString(date);
  const yr = Number(todayIst.slice(0, 4));
  return String(Math.max(2000, yr - 1));
}

export function getDigestTargetUsers(
  users: User[],
  ruleId:
    | "rule-admin-daily-digest"
    | "rule-superadmin-monthly-digest"
    | "rule-superadmin-yearly-digest"
): User[] {
  const activeUsers = (users || []).filter(
    (u) => !isRecordSoftDeleted(u) && normalizeAccountStatus(u.status) === "active"
  );
  const roleFiltered =
    ruleId === "rule-admin-daily-digest"
      ? activeUsers.filter((u) => u.role === "ADMIN" || u.role === "SUPER_ADMIN")
      : activeUsers.filter((u) => u.role === "SUPER_ADMIN");

  const sorted = [...roleFiltered].sort((a, b) => {
    const aCanonical = a.uid && a.id === a.uid ? 0 : 1;
    const bCanonical = b.uid && b.id === b.uid ? 0 : 1;
    return aCanonical - bCanonical;
  });

  const seenUids = new Set<string>();
  const seenEmails = new Set<string>();
  const deduped: User[] = [];

  for (const user of sorted) {
    const uid = String(user.uid || user.id || "").trim();
    const email = String(user.email || "").trim().toLowerCase();
    if (uid && seenUids.has(uid)) continue;
    if (email && seenEmails.has(email)) continue;
    if (uid) seenUids.add(uid);
    if (email) seenEmails.add(email);
    deduped.push(user);
  }

  return deduped;
}

function parseTimestampMs(raw: any): number | null {
  if (!raw) return null;
  if (typeof raw?.toDate === "function") {
    const d = raw.toDate();
    return Number.isNaN(d.getTime()) ? null : d.getTime();
  }
  if (typeof raw === "object" && typeof raw.seconds === "number") {
    return raw.seconds * 1000;
  }
  const ms = new Date(String(raw)).getTime();
  return Number.isNaN(ms) ? null : ms;
}

export function countExpiringRecycleBinItems(
  records: Array<SoftDeleteFields | null | undefined>,
  now: Date = new Date(),
  withinDays = 7
): { totalSoftDeleted: number; expiringSoon: number } {
  const nowMs = now.getTime();
  const windowEndMs = nowMs + Math.max(1, withinDays) * 86400000;
  let totalSoftDeleted = 0;
  let expiringSoon = 0;

  for (const item of records || []) {
    if (!item || item.isDeleted !== true) continue;
    totalSoftDeleted++;
    const expMs = parseTimestampMs(item.expiresAt);
    if (expMs !== null && expMs <= windowEndMs) {
      expiringSoon++;
    }
  }
  return { totalSoftDeleted, expiringSoon };
}

export interface AdminDailyDigestData {
  dateYmd: string;
  monthKey: string;
  todayCollectionsCount: number;
  todayCollectionsPaise: number;
  overdueInstallmentsCount: number;
  overdueInstallmentsPaise: number;
  upcomingInstallmentsCount: number;
  upcomingInstallmentsPaise: number;
  pendingTrainerApprovalsCount: number;
  lowAttendanceFlagsCount: number;
  expiringRecycleBinCount: number;
  summaryLine: string;
}

export function buildAdminDailyDigestData(params: {
  payments: Array<FeePayment & SoftDeleteFields>;
  students: Student[];
  teachers: TeacherProfile[];
  attendanceSummaries: StudentAttendanceSummary[];
  recycleBinItems?: Array<SoftDeleteFields>;
  settings?: Partial<InstituteSettings> | null;
  now?: Date;
}): AdminDailyDigestData {
  const now = params.now || new Date();
  const dateYmd = getIstDateString(now);
  const monthKey = dateYmd.slice(0, 7);

  let todayCollectionsCount = 0;
  let todayCollectionsPaise = 0;
  for (const p of params.payments || []) {
    if (!p || isRecordSoftDeleted(p)) continue;
    if (String(p.paymentDate || "").startsWith(dateYmd)) {
      todayCollectionsCount++;
      todayCollectionsPaise += Math.max(0, Math.round(Number(p.amountPaid || 0)));
    }
  }

  let overdueInstallmentsCount = 0;
  let overdueInstallmentsPaise = 0;
  let upcomingInstallmentsCount = 0;
  let upcomingInstallmentsPaise = 0;
  const activeStudentIds = new Set<string>();

  for (const st of params.students || []) {
    if (!isStudentEligibleForNotification(st)) continue;
    activeStudentIds.add(st.id);
    const classified = classifyStudentInstallmentsForReminders(st, {
      now,
      upcomingWindowDays: 3
    });
    for (const item of classified.overdue) {
      overdueInstallmentsCount++;
      overdueInstallmentsPaise += item.amountDuePaise;
    }
    for (const item of classified.upcoming) {
      upcomingInstallmentsCount++;
      upcomingInstallmentsPaise += item.amountDuePaise;
    }
  }

  const pendingTrainerApprovalsCount = (params.teachers || []).filter(
    (t) => !isRecordSoftDeleted(t) && t.approvalStatus === "Pending"
  ).length;

  const threshold = getLowAttendanceAlertThreshold(params.settings);
  const lowAttendanceFlagsCount = (params.attendanceSummaries || []).filter(
    (att) =>
      !isRecordSoftDeleted(att) &&
      att.month === monthKey &&
      activeStudentIds.has(att.studentId) &&
      Number(att.attendancePercentage) < threshold
  ).length;

  const allRecycleSources: Array<SoftDeleteFields> = [
    ...(params.recycleBinItems || []),
    ...(params.students || []).filter((s) => isRecordSoftDeleted(s)),
    ...(params.teachers || []).filter((t) => isRecordSoftDeleted(t))
  ];
  const { expiringSoon: expiringRecycleBinCount } = countExpiringRecycleBinItems(
    allRecycleSources,
    now,
    7
  );

  const parts = [
    `Collections today: ${todayCollectionsCount} (${formatINRFromPaise(todayCollectionsPaise)})`,
    `Overdue fees: ${overdueInstallmentsCount} (${formatINRFromPaise(overdueInstallmentsPaise)})`,
    `Upcoming T-3 dues: ${upcomingInstallmentsCount}`,
    `Pending trainer approvals: ${pendingTrainerApprovalsCount}`,
    `Low attendance (${monthKey}): ${lowAttendanceFlagsCount}`
  ];
  if (expiringRecycleBinCount > 0) {
    parts.push(`Recycle Bin expiring in 7d: ${expiringRecycleBinCount}`);
  }

  return {
    dateYmd,
    monthKey,
    todayCollectionsCount,
    todayCollectionsPaise,
    overdueInstallmentsCount,
    overdueInstallmentsPaise,
    upcomingInstallmentsCount,
    upcomingInstallmentsPaise,
    pendingTrainerApprovalsCount,
    lowAttendanceFlagsCount,
    expiringRecycleBinCount,
    summaryLine: parts.join(" · ")
  };
}

export interface SuperAdminMonthlyDigestData {
  targetMonth: string;
  revenuePaise: number;
  revenueCount: number;
  operatingExpensesPaise: number;
  linkedPayrollExpensesPaise: number;
  payrollPaidPaise: number;
  payrollPaidCount: number;
  payrollPendingPaise: number;
  payrollPendingCount: number;
  totalOutflowPaise: number;
  netSurplusPaise: number;
  monthlySmsUsed: number;
  dailySmsCap: number;
  estimatedSmsCostPaise: number;
  summaryLine: string;
}

export function buildSuperAdminMonthlyDigestData(params: {
  targetMonth?: string;
  payments: Array<FeePayment & SoftDeleteFields>;
  expenses: Array<Expense & SoftDeleteFields>;
  trainerPayrolls: Array<TrainerPayroll & SoftDeleteFields>;
  settings?: Partial<InstituteSettings> | null;
  now?: Date;
}): SuperAdminMonthlyDigestData {
  const now = params.now || new Date();
  const targetMonth = params.targetMonth || getIstDateString(now).slice(0, 7);

  let revenuePaise = 0;
  let revenueCount = 0;
  for (const p of params.payments || []) {
    if (!p || isRecordSoftDeleted(p)) continue;
    if (String(p.paymentDate || "").startsWith(targetMonth)) {
      revenueCount++;
      revenuePaise += Math.max(0, Math.round(Number(p.amountPaid || 0)));
    }
  }

  let operatingExpensesPaise = 0;
  let linkedPayrollExpensesPaise = 0;
  for (const exp of params.expenses || []) {
    if (!exp || isRecordSoftDeleted(exp)) continue;
    if (String(exp.date || "").startsWith(targetMonth)) {
      const amt = Math.max(0, Math.round(Number(exp.amount || 0)));
      if (exp.linkedPayrollId) {
        linkedPayrollExpensesPaise += amt;
      } else {
        operatingExpensesPaise += amt;
      }
    }
  }

  let payrollPaidPaise = 0;
  let payrollPaidCount = 0;
  let payrollPendingPaise = 0;
  let payrollPendingCount = 0;
  for (const pay of params.trainerPayrolls || []) {
    if (!pay || isRecordSoftDeleted(pay)) continue;
    if (String(pay.month || "") === targetMonth) {
      const net = Math.max(0, Math.round(Number(pay.netPayable || 0)));
      if (pay.status === "Paid") {
        payrollPaidCount++;
        payrollPaidPaise += net;
      } else {
        payrollPendingCount++;
        payrollPendingPaise += net;
      }
    }
  }

  const totalOutflowPaise =
    operatingExpensesPaise + Math.max(linkedPayrollExpensesPaise, payrollPaidPaise);
  const netSurplusPaise = revenuePaise - totalOutflowPaise;

  const monthlySmsUsed =
    params.settings?.monthlySmsMonth === targetMonth
      ? Math.max(0, Math.round(Number(params.settings?.monthlySmsCount ?? 0)))
      : 0;
  const dailySmsCap = Math.max(0, Math.round(Number(params.settings?.dailySmsCap ?? DEFAULT_DAILY_SMS_CAP)));
  const estimatedSmsCostPaise = monthlySmsUsed * 25; // ₹0.25 est. DLT transactional SMS

  const surplusLabel =
    netSurplusPaise >= 0
      ? `Net surplus: ${formatINRFromPaise(netSurplusPaise)}`
      : `Net deficit: -${formatINRFromPaise(Math.abs(netSurplusPaise))}`;

  const summaryLine = [
    `Revenue: ${formatINRFromPaise(revenuePaise)} (${revenueCount} receipts)`,
    `Operating expenses: ${formatINRFromPaise(operatingExpensesPaise)}`,
    `Payroll paid: ${formatINRFromPaise(payrollPaidPaise)} (${payrollPaidCount}) / pending: ${formatINRFromPaise(payrollPendingPaise)} (${payrollPendingCount})`,
    surplusLabel,
    `SMS sent: ${monthlySmsUsed} (est. ${formatINRFromPaise(estimatedSmsCostPaise)}, cap ${dailySmsCap}/day)`
  ].join(" · ");

  return {
    targetMonth,
    revenuePaise,
    revenueCount,
    operatingExpensesPaise,
    linkedPayrollExpensesPaise,
    payrollPaidPaise,
    payrollPaidCount,
    payrollPendingPaise,
    payrollPendingCount,
    totalOutflowPaise,
    netSurplusPaise,
    monthlySmsUsed,
    dailySmsCap,
    estimatedSmsCostPaise,
    summaryLine
  };
}

export interface SuperAdminAnnualDigestData {
  targetYear: string;
  revenuePaise: number;
  operatingExpensesPaise: number;
  payrollPaidPaise: number;
  totalOutflowPaise: number;
  netSurplusPaise: number;
  activeStudentsCount: number;
  completedStudentsCount: number;
  inactiveStudentsCount: number;
  softDeletedCount: number;
  expiringRecycleBinCount: number;
  retentionDays: number;
  auditLogsCount: number;
  summaryLine: string;
}

export function buildSuperAdminAnnualDigestData(params: {
  targetYear?: string;
  payments: Array<FeePayment & SoftDeleteFields>;
  expenses: Array<Expense & SoftDeleteFields>;
  trainerPayrolls: Array<TrainerPayroll & SoftDeleteFields>;
  students: Student[];
  recycleBinItems?: Array<SoftDeleteFields>;
  auditLogsCount?: number;
  settings?: Partial<InstituteSettings> | null;
  now?: Date;
}): SuperAdminAnnualDigestData {
  const now = params.now || new Date();
  const targetYear = params.targetYear || getIstDateString(now).slice(0, 4);

  let revenuePaise = 0;
  for (const p of params.payments || []) {
    if (!p || isRecordSoftDeleted(p)) continue;
    if (String(p.paymentDate || "").startsWith(targetYear)) {
      revenuePaise += Math.max(0, Math.round(Number(p.amountPaid || 0)));
    }
  }

  let operatingExpensesPaise = 0;
  let linkedPayrollExpensesPaise = 0;
  for (const exp of params.expenses || []) {
    if (!exp || isRecordSoftDeleted(exp)) continue;
    if (String(exp.date || "").startsWith(targetYear)) {
      const amt = Math.max(0, Math.round(Number(exp.amount || 0)));
      if (exp.linkedPayrollId) {
        linkedPayrollExpensesPaise += amt;
      } else {
        operatingExpensesPaise += amt;
      }
    }
  }

  let payrollPaidPaise = 0;
  for (const pay of params.trainerPayrolls || []) {
    if (!pay || isRecordSoftDeleted(pay)) continue;
    if (String(pay.month || "").startsWith(targetYear) && pay.status === "Paid") {
      payrollPaidPaise += Math.max(0, Math.round(Number(pay.netPayable || 0)));
    }
  }

  const totalOutflowPaise =
    operatingExpensesPaise + Math.max(linkedPayrollExpensesPaise, payrollPaidPaise);
  const netSurplusPaise = revenuePaise - totalOutflowPaise;

  let activeStudentsCount = 0;
  let completedStudentsCount = 0;
  let inactiveStudentsCount = 0;
  const studentDeletedRecords: SoftDeleteFields[] = [];
  for (const st of params.students || []) {
    if (!st) continue;
    if (isRecordSoftDeleted(st)) {
      studentDeletedRecords.push(st);
      continue;
    }
    if (st.status === "Active") activeStudentsCount++;
    else if (st.status === "Completed") completedStudentsCount++;
    else inactiveStudentsCount++;
  }

  const binStats = countExpiringRecycleBinItems(
    [...(params.recycleBinItems || []), ...studentDeletedRecords],
    now,
    30
  );
  const retentionDays = Math.min(
    3650,
    Math.max(1, Math.round(Number(params.settings?.recycleBinRetentionDays ?? 90)))
  );
  const auditLogsCount = Math.max(0, Math.round(Number(params.auditLogsCount ?? 0)));

  const surplusText =
    netSurplusPaise >= 0
      ? `Net surplus: ${formatINRFromPaise(netSurplusPaise)}`
      : `Net deficit: -${formatINRFromPaise(Math.abs(netSurplusPaise))}`;

  const summaryLine = [
    `${targetYear} Revenue: ${formatINRFromPaise(revenuePaise)}`,
    `Outflow: ${formatINRFromPaise(totalOutflowPaise)} (${surplusText})`,
    `Students — Active: ${activeStudentsCount}, Completed: ${completedStudentsCount}, Other: ${inactiveStudentsCount}`,
    `Recycle Bin: ${binStats.totalSoftDeleted} item(s) (${binStats.expiringSoon} expiring in 30d, ${retentionDays}d retention)`,
    `Audit log events: ${auditLogsCount}`
  ].join(" · ");

  return {
    targetYear,
    revenuePaise,
    operatingExpensesPaise,
    payrollPaidPaise,
    totalOutflowPaise,
    netSurplusPaise,
    activeStudentsCount,
    completedStudentsCount,
    inactiveStudentsCount,
    softDeletedCount: binStats.totalSoftDeleted,
    expiringRecycleBinCount: binStats.expiringSoon,
    retentionDays,
    auditLogsCount,
    summaryLine
  };
}

export type BroadcastAudienceType =
  | "all_staff"
  | "teachers"
  | "admins"
  | "specific_users"
  | "all_students"
  | "batch_students"
  | "course_students"
  | "specific_students";

export interface BroadcastTarget {
  key: string;
  targetType: "user" | "student";
  label: string;
  recipientId?: string;
  recipientEmail?: string;
  recipientPhone?: string;
  recipientRole: Notification["role"];
  courseName?: string;
  batchName?: string;
}

export interface BroadcastResolutionSummary {
  audienceType: BroadcastAudienceType;
  targets: BroadcastTarget[];
  totalMatched: number;
  withEmailCount: number;
  withValidPhoneCount: number;
  excludedDeletedCount: number;
  excludedInactiveCount: number;
}

export function resolveBroadcastTargets(params: {
  audienceType: BroadcastAudienceType;
  users: User[];
  teachers: TeacherProfile[];
  students: Student[];
  courses?: Course[];
  batches?: Batch[];
  selectedIds?: string[];
  selectedBatchId?: string;
  selectedCourseId?: string;
}): BroadcastResolutionSummary {
  const courseMap = new Map<string, string>();
  for (const c of params.courses || []) {
    if (c && !isRecordSoftDeleted(c)) {
      courseMap.set(c.id, c.name || c.id);
    }
  }

  const batchMap = new Map<string, string>();
  for (const b of params.batches || []) {
    if (b && !isRecordSoftDeleted(b)) {
      batchMap.set(b.id, b.name || b.id);
    }
  }

  const teacherByUid = new Map<string, TeacherProfile>();
  for (const t of params.teachers || []) {
    if (t && !isRecordSoftDeleted(t)) {
      teacherByUid.set(t.uid || t.id, t);
    }
  }

  const selectedSet = new Set((params.selectedIds || []).map((id) => String(id).trim()).filter(Boolean));
  const targets: BroadcastTarget[] = [];
  let excludedDeletedCount = 0;
  let excludedInactiveCount = 0;

  const isStudentAudience =
    params.audienceType === "all_students" ||
    params.audienceType === "batch_students" ||
    params.audienceType === "course_students" ||
    params.audienceType === "specific_students";

  if (isStudentAudience) {
    const seenStudentIds = new Set<string>();
    for (const st of params.students || []) {
      if (!st) continue;
      if (isRecordSoftDeleted(st)) {
        excludedDeletedCount++;
        continue;
      }
      if (st.status !== "Active") {
        excludedInactiveCount++;
        continue;
      }
      if (params.audienceType === "batch_students" && st.batchId !== params.selectedBatchId) {
        continue;
      }
      if (params.audienceType === "course_students" && st.courseId !== params.selectedCourseId) {
        continue;
      }
      if (params.audienceType === "specific_students" && !selectedSet.has(st.id)) {
        continue;
      }
      if (seenStudentIds.has(st.id)) continue;
      seenStudentIds.add(st.id);

      targets.push({
        key: st.id,
        targetType: "student",
        label: st.name || st.email || st.id,
        recipientEmail: st.email || undefined,
        recipientPhone: st.phone || undefined,
        recipientRole: "STUDENT",
        courseName: courseMap.get(st.courseId) || st.courseId || "Course",
        batchName: batchMap.get(st.batchId) || st.batchId || "Batch"
      });
    }
  } else {
    const seenUids = new Set<string>();
    for (const u of params.users || []) {
      if (!u) continue;
      const uid = u.uid || u.id;
      if (isRecordSoftDeleted(u)) {
        excludedDeletedCount++;
        continue;
      }
      if (u.status !== "active") {
        excludedInactiveCount++;
        continue;
      }
      if (params.audienceType === "teachers" && u.role !== "TEACHER") {
        continue;
      }
      if (
        params.audienceType === "admins" &&
        u.role !== "ADMIN" &&
        u.role !== "SUPER_ADMIN"
      ) {
        continue;
      }
      if (params.audienceType === "specific_users" && !selectedSet.has(uid) && !selectedSet.has(u.id)) {
        continue;
      }
      const linkedTeacher = u.role === "TEACHER" ? teacherByUid.get(uid) : undefined;
      if (u.role === "TEACHER" && !linkedTeacher && (params.teachers || []).some((t) => (t.uid || t.id) === uid && isRecordSoftDeleted(t))) {
        excludedDeletedCount++;
        continue;
      }
      if (seenUids.has(uid)) continue;
      seenUids.add(uid);

      targets.push({
        key: uid,
        targetType: "user",
        label: u.name || linkedTeacher?.name || u.email || uid,
        recipientId: uid,
        recipientEmail: u.email || linkedTeacher?.email || undefined,
        recipientPhone: u.mobile || linkedTeacher?.phone || undefined,
        recipientRole: u.role,
        courseName: "BugSpotter ERP",
        batchName: u.role
      });
    }
  }

  let withEmailCount = 0;
  let withValidPhoneCount = 0;
  for (const t of targets) {
    if (t.recipientEmail && t.recipientEmail.includes("@")) {
      withEmailCount++;
    }
    if (t.recipientPhone && validatePhone(t.recipientPhone).valid) {
      withValidPhoneCount++;
    }
  }

  return {
    audienceType: params.audienceType,
    targets,
    totalMatched: targets.length,
    withEmailCount,
    withValidPhoneCount,
    excludedDeletedCount,
    excludedInactiveCount
  };
}

export interface DeliveryLogFilterOptions {
  status?: "all" | "queued" | "sent" | "failed" | "read";
  channel?: "all" | NotificationChannel;
  category?: "all" | NotificationCategory;
  dateWindow?: "all" | "today" | "7d" | "30d";
  search?: string;
  viewerRole?: UserRole;
  now?: Date;
}

export function filterDeliveryLogs(
  logs: NotificationLog[],
  options: DeliveryLogFilterOptions = {}
): NotificationLog[] {
  const now = options.now || new Date();
  const nowMs = now.getTime();
  const todayIst = getIstDateString(now);
  const q = String(options.search || "").trim().toLowerCase();

  return (logs || []).filter((entry) => {
    if (
      options.viewerRole &&
      options.viewerRole !== "SUPER_ADMIN" &&
      (entry.ruleId === "rule-superadmin-monthly-digest" ||
        entry.ruleId === "rule-superadmin-yearly-digest")
    ) {
      return false;
    }
    if (options.status && options.status !== "all" && entry.status !== options.status) {
      return false;
    }
    if (options.channel && options.channel !== "all" && entry.channel !== options.channel) {
      return false;
    }
    if (options.category && options.category !== "all" && entry.category !== options.category) {
      return false;
    }
    if (options.dateWindow && options.dateWindow !== "all") {
      const createdStr = entry.createdAt ? String(entry.createdAt) : "";
      if (options.dateWindow === "today") {
        if (!createdStr) return false;
        const parsed = new Date(createdStr);
        const entryDay = Number.isNaN(parsed.getTime())
          ? createdStr.slice(0, 10)
          : getIstDateString(parsed);
        if (entryDay !== todayIst) return false;
      } else {
        const tsMs = parseTimestampMs(entry.createdAt);
        if (tsMs !== null) {
          const maxAgeDays = options.dateWindow === "7d" ? 7 : 30;
          if (nowMs - tsMs > maxAgeDays * 86400000) return false;
        }
      }
    }
    if (q) {
      const hay = `${entry.recipientLabel || ""} ${entry.subjectOrTitle || ""} ${
        entry.bodyPreview || ""
      } ${entry.errorMessage || ""} ${entry.provider || ""} ${entry.dedupeKey || ""} ${
        entry.ruleId || ""
      } ${entry.category || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function summarizeDeliveryLogs(logs: NotificationLog[]): {
  total: number;
  sent: number;
  read: number;
  queued: number;
  failed: number;
  smsSentCount: number;
} {
  let sent = 0;
  let read = 0;
  let queued = 0;
  let failed = 0;
  let smsSentCount = 0;

  for (const entry of logs || []) {
    if (entry.status === "sent") sent++;
    else if (entry.status === "read") read++;
    else if (entry.status === "queued") queued++;
    else if (entry.status === "failed") failed++;

    if (entry.channel === "sms" && (entry.status === "sent" || entry.status === "read")) {
      smsSentCount++;
    }
  }

  return {
    total: (logs || []).length,
    sent,
    read,
    queued,
    failed,
    smsSentCount
  };
}

function escapeSafeCsvCell(raw: unknown): string {
  const str = String(raw ?? "");
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function formatDeliveryLogProvider(
  entry: Pick<NotificationLog, "channel" | "provider">,
  settings?: Partial<InstituteSettings> | null
): string {
  const raw = String(entry.provider || "").trim();
  if (raw && !(entry.channel !== "in_app" && raw === "in_app")) {
    return raw;
  }
  if (entry.channel === "sms") {
    const cfg = settings?.smsProvider;
    return cfg && cfg !== "disabled" ? cfg : "sms (disabled)";
  }
  if (entry.channel === "email") {
    const cfg = settings?.emailProvider;
    return cfg && cfg !== "disabled" ? cfg : "email (disabled)";
  }
  if (entry.channel === "whatsapp") {
    return "whatsapp";
  }
  return "in_app";
}

export function buildDeliveryLogsCsv(
  logs: NotificationLog[],
  settings?: Partial<InstituteSettings> | null
): string {
  const headers = [
    "Log ID",
    "Created At",
    "Status",
    "Channel",
    "Category",
    "Priority",
    "Recipient",
    "Subject / Title",
    "Message Preview",
    "Provider",
    "Attempts",
    "Quiet Hours Deferred",
    "Dedupe Key",
    "Error"
  ];
  const rows = (logs || []).map((l) => [
    l.id,
    l.createdAt || "",
    l.status,
    l.channel,
    l.category,
    l.priority,
    l.recipientLabel,
    l.subjectOrTitle,
    l.bodyPreview,
    formatDeliveryLogProvider(l, settings),
    l.attempts ?? 0,
    l.quietHoursDeferred ? "Yes" : "No",
    l.dedupeKey || "",
    l.errorMessage || ""
  ]);

  const lines = [headers, ...rows].map((row) => row.map(escapeSafeCsvCell).join(","));
  return `\uFEFF${lines.join("\r\n")}`;
}


