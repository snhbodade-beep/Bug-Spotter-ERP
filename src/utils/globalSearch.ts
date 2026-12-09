import {
  AuditLog,
  Batch,
  Course,
  Expense,
  ExportModuleId,
  FeePayment,
  Notification,
  Student,
  User
} from "../types";
import { formatINRFromPaise, safePaise } from "./money";

export type GlobalSearchCategory =
  | "modules"
  | "students"
  | "courses"
  | "batches"
  | "payments"
  | "installments"
  | "expenses"
  | "notifications"
  | "users"
  | "audit_logs";

export interface GlobalSearchItem {
  id: string;
  category: GlobalSearchCategory;
  categoryLabel: string;
  title: string;
  subtitle: string;
  meta: string;
  amountText?: string;
  statusText?: string;
  targetTab: string;
  exportModule?: ExportModuleId;
  rawId?: string;
}

export interface GlobalSearchNavEntry {
  id: string;
  label: string;
  keywords: string;
}

export interface GlobalSearchResultBundle {
  query: string;
  totalCount: number;
  items: GlobalSearchItem[];
  countsByCategory: Record<GlobalSearchCategory, number>;
}

const DEFAULT_NAV_KEYWORDS: Record<string, string> = {
  dashboard: "overview kpi metrics revenue profit summary scan overdues analytics",
  students: "admissions enrollment learners fee balance phone email batch",
  courses: "curriculum syllabus duration standard fee modules",
  batches: "cohorts trainer timings seats schedule start date",
  fees: "receipt desk payment collect tuition invoice upi cash bank card",
  installments: "dues schedule pending overdue upcoming reminder",
  expenses: "outflow vendor rent salaries marketing bills payout",
  reports: "financial statement profit loss ledger gst summary analytics",
  exports: "download excel pdf csv zip report export history",
  notifications: "alerts activity history overdue warnings reminders",
  users: "operators staff roles permissions accounts password lock",
  "audit-logs": "security trail login logout mutations history",
  settings: "institute configuration gst tax grace period discount policy demo switcher"
};

function matchesAllTokens(haystackParts: Array<string | number | undefined | null>, tokens: string[]): boolean {
  if (tokens.length === 0) return false;
  const combined = haystackParts
    .filter((v) => v !== null && v !== undefined && v !== "")
    .map((v) => String(v).toLowerCase())
    .join(" ");
  return tokens.every((tok) => combined.includes(tok));
}

export function searchErpWorkspace(
  rawQuery: string,
  params: {
    courses: Course[];
    batches: Batch[];
    students: Student[];
    payments: FeePayment[];
    expenses: Expense[];
    notifications: Notification[];
    users: User[];
    logs: AuditLog[];
    visibleNavItems: Array<{ id: string; label: string }>;
    canViewUsers: boolean;
    canViewAuditLogs: boolean;
  }
): GlobalSearchResultBundle {
  const query = rawQuery.trim();
  const countsByCategory: Record<GlobalSearchCategory, number> = {
    modules: 0,
    students: 0,
    courses: 0,
    batches: 0,
    payments: 0,
    installments: 0,
    expenses: 0,
    notifications: 0,
    users: 0,
    audit_logs: 0
  };

  if (!query) {
    return { query: "", totalCount: 0, items: [], countsByCategory };
  }

  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  const items: GlobalSearchItem[] = [];

  const courseById = new Map(params.courses.map((c) => [c.id, c]));
  const batchById = new Map(params.batches.map((b) => [b.id, b]));

  // 1. Navigation Modules / Sections
  for (const nav of params.visibleNavItems) {
    const keywords = DEFAULT_NAV_KEYWORDS[nav.id] || "";
    if (matchesAllTokens([nav.id, nav.label, keywords], tokens)) {
      countsByCategory.modules++;
      items.push({
        id: `mod-${nav.id}`,
        category: "modules",
        categoryLabel: "ERP Modules",
        title: nav.label,
        subtitle: `Navigate directly to the ${nav.label} workspace`,
        meta: keywords.split(" ").slice(0, 5).join(" · "),
        targetTab: nav.id
      });
    }
  }

  // 2. Students
  for (const s of params.students) {
    const courseName = courseById.get(s.courseId)?.name || s.courseId;
    const batchName = batchById.get(s.batchId)?.name || s.batchId;
    const regCode = s.studentIdAuto || s.id;
    const paidPaise = (s.installments || [])
      .filter((i) => i.status === "Paid")
      .reduce((acc, cur) => acc + safePaise(cur.amount), 0);
    const duePaise = Math.max(0, safePaise(s.netPayable) - paidPaise);

    if (
      matchesAllTokens(
        [
          s.name,
          regCode,
          s.id,
          s.email,
          s.phone,
          s.city,
          s.college,
          s.qualification,
          s.status,
          s.paymentScheme,
          s.trainer,
          s.notes,
          courseName,
          batchName
        ],
        tokens
      )
    ) {
      countsByCategory.students++;
      items.push({
        id: `stu-${s.id}`,
        category: "students",
        categoryLabel: "Students",
        title: s.name,
        subtitle: `${courseName} · ${batchName}`,
        meta: `${regCode} · ${s.email} · ${s.phone}`,
        amountText: duePaise > 0 ? `Due ${formatINRFromPaise(duePaise)}` : `Paid ${formatINRFromPaise(paidPaise)}`,
        statusText: s.status || "Active",
        targetTab: "students",
        exportModule: "students",
        rawId: s.id
      });
    }
  }

  // 3. Courses & Syllabus
  for (const c of params.courses) {
    const syllabusJoined = Array.isArray(c.syllabus) ? c.syllabus.join(" · ") : "";
    if (matchesAllTokens([c.id, c.code, c.name, c.duration, c.status, syllabusJoined], tokens)) {
      countsByCategory.courses++;
      items.push({
        id: `crs-${c.id}`,
        category: "courses",
        categoryLabel: "Courses & Syllabus",
        title: `${c.code} — ${c.name}`,
        subtitle: syllabusJoined || "Standard curriculum pathway",
        meta: `Duration: ${c.duration}`,
        amountText: formatINRFromPaise(c.totalFee),
        statusText: c.status || (c.active ? "Active" : "Inactive"),
        targetTab: "courses",
        exportModule: "courses",
        rawId: c.id
      });
    }
  }

  // 4. Batches
  for (const b of params.batches) {
    const courseName = courseById.get(b.courseId)?.name || b.courseId;
    if (matchesAllTokens([b.id, b.name, b.trainer, b.timings, b.status, b.startDate, courseName], tokens)) {
      countsByCategory.batches++;
      items.push({
        id: `bat-${b.id}`,
        category: "batches",
        categoryLabel: "Batches",
        title: b.name,
        subtitle: `${courseName} · Trainer: ${b.trainer}`,
        meta: `Starts ${b.startDate} · ${b.timings} · Seats ${b.filledSeats}/${b.maxSeats}`,
        statusText: b.status,
        targetTab: "batches",
        exportModule: "batches",
        rawId: b.id
      });
    }
  }

  // 5. Fee Payments & Receipts
  for (const p of params.payments) {
    if (
      matchesAllTokens(
        [p.id, p.receiptNumber, p.studentName, p.studentId, p.courseName, p.paymentMethod, p.transactionId, p.paymentDate, p.notes],
        tokens
      )
    ) {
      countsByCategory.payments++;
      items.push({
        id: `pay-${p.id}`,
        category: "payments",
        categoryLabel: "Fee Payments",
        title: `${p.receiptNumber} — ${p.studentName}`,
        subtitle: `${p.courseName}${p.notes ? ` · ${p.notes}` : ""}`,
        meta: `${p.paymentDate} · ${p.paymentMethod}${p.transactionId ? ` · Ref ${p.transactionId}` : ""}`,
        amountText: formatINRFromPaise(p.amountPaid),
        statusText: "Paid",
        targetTab: "fees",
        exportModule: "payments",
        rawId: p.id
      });
    }
  }

  // 6. Installment Dues
  for (const s of params.students) {
    const courseName = courseById.get(s.courseId)?.name || s.courseId;
    for (const inst of s.installments || []) {
      if (
        matchesAllTokens(
          [
            inst.id,
            inst.status,
            inst.dueDate,
            inst.paidDate,
            inst.receiptNumber,
            inst.paymentMethod,
            inst.transactionId,
            s.name,
            s.studentIdAuto,
            courseName,
            "installment"
          ],
          tokens
        )
      ) {
        countsByCategory.installments++;
        items.push({
          id: `inst-${s.id}-${inst.id}`,
          category: "installments",
          categoryLabel: "Installments",
          title: `${s.name} — Installment #${inst.installmentNumber || 1}`,
          subtitle: `${courseName} · Due ${inst.dueDate}`,
          meta: `${s.studentIdAuto || s.id}${inst.receiptNumber ? ` · Receipt ${inst.receiptNumber}` : ""}`,
          amountText: formatINRFromPaise(inst.amount),
          statusText: inst.status,
          targetTab: "installments",
          rawId: inst.id
        });
      }
    }
  }

  // 7. Expenses
  for (const exp of params.expenses) {
    if (
      matchesAllTokens(
        [
          exp.id,
          exp.category,
          exp.vendor,
          exp.paidTo,
          exp.description,
          exp.referenceNumber,
          exp.paymentMethod,
          exp.status,
          exp.date
        ],
        tokens
      )
    ) {
      countsByCategory.expenses++;
      items.push({
        id: `exp-${exp.id}`,
        category: "expenses",
        categoryLabel: "Expenses",
        title: `${exp.category} — ${exp.vendor || exp.paidTo}`,
        subtitle: exp.description || `Paid to ${exp.paidTo}`,
        meta: `${exp.date} · ${exp.paymentMethod}${exp.referenceNumber ? ` · Ref ${exp.referenceNumber}` : ""}`,
        amountText: formatINRFromPaise(exp.amount),
        statusText: exp.status,
        targetTab: "expenses",
        exportModule: "reports",
        rawId: exp.id
      });
    }
  }

  // 8. Notifications & Activity Alerts
  for (const notif of params.notifications) {
    if (matchesAllTokens([notif.id, notif.title, notif.message, notif.type, notif.timestamp], tokens)) {
      countsByCategory.notifications++;
      items.push({
        id: `notif-${notif.id}`,
        category: "notifications",
        categoryLabel: "Activity & Alerts",
        title: notif.title,
        subtitle: notif.message,
        meta: `${notif.timestamp.slice(0, 10)} · ${notif.type.toUpperCase()}`,
        statusText: notif.read ? "Read" : "Unread",
        targetTab: "notifications",
        exportModule: "activity_logs",
        rawId: notif.id
      });
    }
  }

  // 9. Users (SUPER_ADMIN / ADMIN directory visibility)
  if (params.canViewUsers) {
    for (const u of params.users) {
      if (matchesAllTokens([u.id, u.name, u.email, u.mobile, u.role, u.status], tokens)) {
        countsByCategory.users++;
        const joinedLabel =
          u.createdDate || (typeof u.createdAt === "string" ? u.createdAt.slice(0, 10) : "Active");
        items.push({
          id: `usr-${u.id}`,
          category: "users",
          categoryLabel: "Operators & Users",
          title: u.name,
          subtitle: `${u.role} · ${u.email}`,
          meta: `${u.mobile || "No mobile"} · Joined ${joinedLabel}`,
          statusText: u.status,
          targetTab: "users",
          exportModule: "users",
          rawId: u.id
        });
      }
    }
  }

  // 10. Audit Logs
  if (params.canViewAuditLogs) {
    for (const log of params.logs) {
      const categoryLabel = log.category || "Auth";
      const emailLabel = log.userEmail || log.userId;
      const roleLabel = log.userRole || "USER";
      const descLabel = log.description || log.action;
      const tsStr = String(log.timestamp || "");
      if (matchesAllTokens([log.id, categoryLabel, log.action, descLabel, emailLabel, roleLabel, tsStr], tokens)) {
        countsByCategory.audit_logs++;
        items.push({
          id: `log-${log.id}`,
          category: "audit_logs",
          categoryLabel: "Audit Logs",
          title: `${categoryLabel} · ${log.action}`,
          subtitle: descLabel,
          meta: `${tsStr.replace("T", " ").slice(0, 19)} · ${emailLabel} (${roleLabel})`,
          targetTab: "audit-logs",
          exportModule: "audit_records",
          rawId: log.id
        });
      }
    }
  }

  return {
    query,
    totalCount: items.length,
    items,
    countsByCategory
  };
}
