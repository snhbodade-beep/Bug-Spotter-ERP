import {
  AuditLog,
  Batch,
  Course,
  Expense,
  ExportFilters,
  ExportFormat,
  ExportModuleId,
  ExportRequestPayload,
  ExportScope,
  FeePayment,
  Notification,
  Student,
  User,
  UserRole
} from "../types";
import { addPaise, formatINRFromPaise, safePaise, subPaise } from "../utils/money";

export interface ExportColumnDef {
  key: string;
  label: string;
  type: "text" | "date" | "currency_paise" | "number";
  sensitive?: boolean;
  defaultSelected?: boolean;
  width?: number;
  align?: "left" | "right" | "center";
}

export interface ExportModuleDataset {
  id: ExportModuleId;
  label: string;
  sheetName: string;
  description: string;
  supportsTotals?: boolean;
  adminOnly?: boolean;
  columns: ExportColumnDef[];
}

export interface ExtractedExportModuleData {
  moduleId: ExportModuleId;
  label: string;
  sheetName: string;
  columns: ExportColumnDef[];
  rows: Array<Record<string, any> & { __rowId?: string }>;
  totalsRow?: Record<string, any> | null;
  maskedFields: string[];
}

export const ALL_EXPORT_MODULES: ExportModuleId[] = [
  "activity_logs",
  "audit_records",
  "payments",
  "students",
  "batches",
  "courses",
  "users",
  "reports"
];

export const ALL_EXPORT_FORMATS: ExportFormat[] = ["xlsx", "pdf", "csv"];
export const ALL_EXPORT_SCOPES: ExportScope[] = ["all", "filtered", "selected"];

// ------------------------------
// Role-Based Access Control (RBAC)
// ------------------------------

function normalizeExportRole(role?: UserRole | string | null): UserRole | null {
  if (!role) return null;
  const val = String(role).trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (val === "SUPER_ADMIN") return "SUPER_ADMIN";
  if (val === "ADMIN") return "ADMIN";
  if (val === "CONTRIBUTOR") return "CONTRIBUTOR";
  if (val === "READ_ONLY_MANAGEMENT") return "READ_ONLY_MANAGEMENT";
  return null;
}

export function canUserExport(role?: UserRole | string | null): boolean {
  const norm = normalizeExportRole(role);
  return norm === "SUPER_ADMIN" || norm === "ADMIN" || norm === "CONTRIBUTOR";
}

export function canUserUnmaskSensitive(role?: UserRole | string | null): boolean {
  const norm = normalizeExportRole(role);
  return norm === "SUPER_ADMIN" || norm === "ADMIN";
}

export function getAllowedModulesForRole(role?: UserRole | string | null): ExportModuleId[] {
  const norm = normalizeExportRole(role);
  if (!canUserExport(norm)) return [];
  if (norm === "SUPER_ADMIN" || norm === "ADMIN") {
    return [...ALL_EXPORT_MODULES];
  }
  // Contributor: operational data only (no Users List or Audit Records)
  return ["activity_logs", "payments", "students", "batches", "courses", "reports"];
}

export function isModuleAllowedForRole(role: UserRole | string | null | undefined, moduleId: ExportModuleId): boolean {
  return getAllowedModulesForRole(role).includes(moduleId);
}

// ------------------------------
// Sensitive Field Masking & Formula Injection Safety
// ------------------------------

export function maskEmail(value?: string | null): string {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const atIndex = raw.indexOf("@");
  if (atIndex <= 0) return "***";
  const local = raw.slice(0, atIndex);
  const domain = raw.slice(atIndex + 1);
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***@${domain}`;
}

export function maskPhone(value?: string | null): string {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const digits = raw.replace(/\D/g, "");
  if (digits.length <= 4) return "••••";
  const last4 = digits.slice(-4);
  if (raw.startsWith("+91")) {
    return `+91 ••••• ${last4}`;
  }
  return `••••••${last4}`;
}

export function maskReference(value?: string | null): string {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (raw.length <= 4) return "••••";
  const prefix = raw.slice(0, Math.min(3, raw.length));
  const suffix = raw.slice(-3);
  return `${prefix}•••••${suffix}`;
}

export function maskAddress(value?: string | null): string {
  const raw = String(value || "").trim();
  if (!raw) return "";
  return "••••• (Masked Address)";
}

/**
 * Protects Excel & CSV exports from formula injection (=, +, -, @, \t, \r).
 * Any string cell starting with a dangerous trigger character (or leading control char)
 * is prefixed with a single quote so spreadsheet engines treat it strictly as text.
 */
export function sanitizeSpreadsheetCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (str.length === 0) return "";
  if (/^[\t\r]/.test(str) || /^\s*[=+\-@]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

// ------------------------------
// Module Registry (Add new export modules here)
// ------------------------------

export const EXPORT_MODULES_REGISTRY: Record<ExportModuleId, ExportModuleDataset> = {
  activity_logs: {
    id: "activity_logs",
    label: "Activity & History Logs",
    sheetName: "Activity Logs",
    description: "System notifications, overdue payment alerts, and operational milestones.",
    columns: [
      { key: "id", label: "Event ID", type: "text", defaultSelected: true, width: 18 },
      { key: "timestamp", label: "Timestamp", type: "date", defaultSelected: true, width: 22 },
      { key: "type", label: "Severity", type: "text", defaultSelected: true, width: 14 },
      { key: "title", label: "Activity Title", type: "text", defaultSelected: true, width: 32 },
      { key: "message", label: "Details", type: "text", defaultSelected: true, width: 48 },
      { key: "readStatus", label: "Status", type: "text", defaultSelected: true, width: 14 }
    ]
  },
  audit_records: {
    id: "audit_records",
    label: "Audit Records",
    sheetName: "Audit Records",
    description: "Security-grade ledger of logins, lockouts, mutations, and export downloads.",
    adminOnly: true,
    columns: [
      { key: "id", label: "Audit ID", type: "text", defaultSelected: true, width: 18 },
      { key: "timestamp", label: "Timestamp", type: "date", defaultSelected: true, width: 22 },
      { key: "category", label: "Category", type: "text", defaultSelected: true, width: 14 },
      { key: "action", label: "Action", type: "text", defaultSelected: true, width: 16 },
      { key: "userEmail", label: "Operator Email", type: "text", sensitive: true, defaultSelected: true, width: 28 },
      { key: "userRole", label: "Operator Role", type: "text", defaultSelected: true, width: 20 },
      { key: "description", label: "Audit Description", type: "text", defaultSelected: true, width: 48 }
    ]
  },
  payments: {
    id: "payments",
    label: "Payment Records",
    sheetName: "Payment Records",
    description: "Collected student fee receipts, payment modes, transaction refs, and INR totals.",
    supportsTotals: true,
    columns: [
      { key: "receiptNumber", label: "Receipt No.", type: "text", defaultSelected: true, width: 18 },
      { key: "paymentDate", label: "Payment Date", type: "date", defaultSelected: true, width: 16 },
      { key: "studentId", label: "Student ID", type: "text", defaultSelected: true, width: 16 },
      { key: "studentName", label: "Student Name", type: "text", defaultSelected: true, width: 24 },
      { key: "courseName", label: "Course", type: "text", defaultSelected: true, width: 30 },
      { key: "paymentMethod", label: "Method", type: "text", defaultSelected: true, width: 16 },
      { key: "transactionId", label: "Transaction Ref", type: "text", sensitive: true, defaultSelected: true, width: 22 },
      { key: "amountPaid", label: "Amount Paid (INR)", type: "currency_paise", defaultSelected: true, width: 18, align: "right" },
      { key: "notes", label: "Notes", type: "text", defaultSelected: false, width: 34 }
    ]
  },
  students: {
    id: "students",
    label: "Students List",
    sheetName: "Students List",
    description: "Student enrollments, batch/course mapping, fee balances, and masked contact PII.",
    columns: [
      { key: "studentCode", label: "Reg. Code", type: "text", defaultSelected: true, width: 16 },
      { key: "name", label: "Student Name", type: "text", defaultSelected: true, width: 24 },
      { key: "email", label: "Email Address", type: "text", sensitive: true, defaultSelected: true, width: 28 },
      { key: "phone", label: "Phone Number", type: "text", sensitive: true, defaultSelected: true, width: 20 },
      { key: "courseName", label: "Course", type: "text", defaultSelected: true, width: 28 },
      { key: "batchName", label: "Batch", type: "text", defaultSelected: true, width: 26 },
      { key: "registrationDate", label: "Enrolled On", type: "date", defaultSelected: true, width: 15 },
      { key: "status", label: "Status", type: "text", defaultSelected: true, width: 14 },
      { key: "paymentScheme", label: "Fee Plan", type: "text", defaultSelected: false, width: 15 },
      { key: "totalFee", label: "Course Fee (INR)", type: "currency_paise", defaultSelected: true, width: 18, align: "right" },
      { key: "discount", label: "Discount (INR)", type: "currency_paise", defaultSelected: false, width: 16, align: "right" },
      { key: "netPayable", label: "Net Payable (INR)", type: "currency_paise", defaultSelected: true, width: 18, align: "right" },
      { key: "paidAmount", label: "Paid (INR)", type: "currency_paise", defaultSelected: true, width: 16, align: "right" },
      { key: "pendingAmount", label: "Due Balance (INR)", type: "currency_paise", defaultSelected: true, width: 18, align: "right" },
      { key: "address", label: "Address", type: "text", sensitive: true, defaultSelected: false, width: 32 }
    ]
  },
  batches: {
    id: "batches",
    label: "Batches",
    sheetName: "Batches",
    description: "Scheduled cohorts, assigned trainers, timings, and seat capacity metrics.",
    columns: [
      { key: "id", label: "Batch ID", type: "text", defaultSelected: true, width: 16 },
      { key: "name", label: "Batch Name", type: "text", defaultSelected: true, width: 30 },
      { key: "courseName", label: "Course", type: "text", defaultSelected: true, width: 30 },
      { key: "trainer", label: "Trainer", type: "text", defaultSelected: true, width: 20 },
      { key: "startDate", label: "Start Date", type: "date", defaultSelected: true, width: 16 },
      { key: "timings", label: "Timings", type: "text", defaultSelected: true, width: 22 },
      { key: "status", label: "Status", type: "text", defaultSelected: true, width: 14 },
      { key: "filledSeats", label: "Enrolled", type: "number", defaultSelected: true, width: 12, align: "right" },
      { key: "maxSeats", label: "Capacity", type: "number", defaultSelected: true, width: 12, align: "right" }
    ]
  },
  courses: {
    id: "courses",
    label: "Courses & Syllabus",
    sheetName: "Courses & Syllabus",
    description: "Institute curriculum catalog, durations, fee structures, and syllabus modules.",
    columns: [
      { key: "code", label: "Course Code", type: "text", defaultSelected: true, width: 14 },
      { key: "name", label: "Course Name", type: "text", defaultSelected: true, width: 32 },
      { key: "duration", label: "Duration", type: "text", defaultSelected: true, width: 14 },
      { key: "totalFee", label: "Standard Fee (INR)", type: "currency_paise", defaultSelected: true, width: 18, align: "right" },
      { key: "status", label: "Status", type: "text", defaultSelected: true, width: 14 },
      { key: "enrolledCount", label: "Enrolled Students", type: "number", defaultSelected: true, width: 18, align: "right" },
      { key: "syllabusCount", label: "Modules", type: "number", defaultSelected: true, width: 12, align: "right" },
      { key: "syllabus", label: "Syllabus Topics", type: "text", defaultSelected: true, width: 52 }
    ]
  },
  users: {
    id: "users",
    label: "Users List",
    sheetName: "Users List",
    description: "ERP operator directory, role assignments, 2FA state, and account lock state.",
    adminOnly: true,
    columns: [
      { key: "id", label: "User ID", type: "text", defaultSelected: true, width: 16 },
      { key: "name", label: "Full Name", type: "text", defaultSelected: true, width: 24 },
      { key: "email", label: "Email Address", type: "text", sensitive: true, defaultSelected: true, width: 28 },
      { key: "mobile", label: "Mobile Number", type: "text", sensitive: true, defaultSelected: true, width: 20 },
      { key: "role", label: "Assigned Role", type: "text", defaultSelected: true, width: 22 },
      { key: "status", label: "Account Status", type: "text", defaultSelected: true, width: 15 },
      { key: "twoFactor", label: "2FA Enabled", type: "text", defaultSelected: true, width: 14 },
      { key: "createdDate", label: "Created On", type: "date", defaultSelected: true, width: 15 }
    ]
  },
  reports: {
    id: "reports",
    label: "Financial & Expense Reports",
    sheetName: "Financial Reports",
    description: "Consolidated ledger of institute expenses & fee inflows with net surplus totals.",
    supportsTotals: true,
    columns: [
      { key: "entryType", label: "Entry Type", type: "text", defaultSelected: true, width: 14 },
      { key: "date", label: "Date", type: "date", defaultSelected: true, width: 15 },
      { key: "category", label: "Category", type: "text", defaultSelected: true, width: 22 },
      { key: "party", label: "Student / Vendor", type: "text", defaultSelected: true, width: 26 },
      { key: "paymentMethod", label: "Method", type: "text", defaultSelected: true, width: 16 },
      { key: "referenceNumber", label: "Reference / Receipt", type: "text", sensitive: true, defaultSelected: true, width: 22 },
      { key: "status", label: "Status", type: "text", defaultSelected: true, width: 13 },
      { key: "inflowAmount", label: "Inflow (INR)", type: "currency_paise", defaultSelected: true, width: 18, align: "right" },
      { key: "outflowAmount", label: "Outflow (INR)", type: "currency_paise", defaultSelected: true, width: 18, align: "right" },
      { key: "description", label: "Description", type: "text", defaultSelected: true, width: 40 }
    ]
  }
};

// ------------------------------
// Validation Utilities
// ------------------------------

const SAFE_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function sanitizeFilters(rawFilters: unknown): ExportFilters {
  if (!rawFilters || typeof rawFilters !== "object" || Array.isArray(rawFilters)) {
    return {};
  }
  const f = rawFilters as Record<string, unknown>;
  const cleanStr = (v: unknown, maxLen = 120): string | undefined => {
    if (typeof v !== "string") return undefined;
    const trimmed = v.trim();
    if (!trimmed) return undefined;
    return trimmed.slice(0, maxLen);
  };

  const dateFrom = cleanStr(f.dateFrom, 10);
  const dateTo = cleanStr(f.dateTo, 10);
  if (dateFrom && !SAFE_DATE_REGEX.test(dateFrom)) {
    throw new Error(`Invalid dateFrom filter "${dateFrom}". Expected YYYY-MM-DD.`);
  }
  if (dateTo && !SAFE_DATE_REGEX.test(dateTo)) {
    throw new Error(`Invalid dateTo filter "${dateTo}". Expected YYYY-MM-DD.`);
  }
  if (dateFrom && dateTo && dateFrom > dateTo) {
    throw new Error("Invalid date range: dateFrom cannot be after dateTo.");
  }

  return {
    dateFrom,
    dateTo,
    status: cleanStr(f.status, 40),
    batchId: cleanStr(f.batchId, 60),
    courseId: cleanStr(f.courseId, 60),
    paymentStatus: cleanStr(f.paymentStatus, 40),
    studentQuery: cleanStr(f.studentQuery, 100)
  };
}

export function validateExportPayload(
  rawPayload: unknown,
  operatorRole: UserRole | string | null | undefined
): ExportRequestPayload {
  if (!canUserExport(operatorRole)) {
    const err = new Error(`Access denied: Role '${operatorRole || "Guest"}' is not permitted to export data.`);
    (err as any).statusCode = 403;
    throw err;
  }

  if (!rawPayload || typeof rawPayload !== "object" || Array.isArray(rawPayload)) {
    const err = new Error("Invalid export payload.");
    (err as any).statusCode = 400;
    throw err;
  }

  const body = rawPayload as Record<string, unknown>;
  if (!Array.isArray(body.modules) || body.modules.length === 0) {
    const err = new Error("Select at least one module to export.");
    (err as any).statusCode = 400;
    throw err;
  }

  const dedupedModules: ExportModuleId[] = [];
  for (const mod of body.modules) {
    if (typeof mod !== "string" || !ALL_EXPORT_MODULES.includes(mod as ExportModuleId)) {
      const err = new Error(`Unsupported export module: "${String(mod)}".`);
      (err as any).statusCode = 400;
      throw err;
    }
    const modId = mod as ExportModuleId;
    if (!isModuleAllowedForRole(operatorRole, modId)) {
      const err = new Error(`Access denied: Role '${operatorRole}' cannot export '${EXPORT_MODULES_REGISTRY[modId].label}'.`);
      (err as any).statusCode = 403;
      throw err;
    }
    if (!dedupedModules.includes(modId)) {
      dedupedModules.push(modId);
    }
  }

  const format = body.format as ExportFormat;
  if (!ALL_EXPORT_FORMATS.includes(format)) {
    const err = new Error(`Unsupported export format: "${String(body.format)}".`);
    (err as any).statusCode = 400;
    throw err;
  }

  const scope = (body.scope || "all") as ExportScope;
  if (!ALL_EXPORT_SCOPES.includes(scope)) {
    const err = new Error(`Unsupported export scope: "${String(body.scope)}".`);
    (err as any).statusCode = 400;
    throw err;
  }

  const includeSensitive = Boolean(body.includeSensitive);
  if (includeSensitive && !canUserUnmaskSensitive(operatorRole)) {
    const err = new Error(`Access denied: Role '${operatorRole}' is not permitted to unmask sensitive fields.`);
    (err as any).statusCode = 403;
    throw err;
  }

  let filters: ExportFilters = {};
  try {
    filters = sanitizeFilters(body.filters);
  } catch (err: any) {
    err.statusCode = 400;
    throw err;
  }

  const selectedIdsByModule: Partial<Record<ExportModuleId, string[]>> = {};
  if (body.selectedIdsByModule && typeof body.selectedIdsByModule === "object" && !Array.isArray(body.selectedIdsByModule)) {
    for (const modId of dedupedModules) {
      const rawList = (body.selectedIdsByModule as Record<string, unknown>)[modId];
      if (rawList !== undefined) {
        if (!Array.isArray(rawList)) {
          const err = new Error(`selectedIdsByModule.${modId} must be an array of IDs.`);
          (err as any).statusCode = 400;
          throw err;
        }
        selectedIdsByModule[modId] = rawList
          .filter((id): id is string => typeof id === "string" && id.trim().length > 0)
          .slice(0, 50000);
      }
    }
  }

  const selectedColumnsByModule: Partial<Record<ExportModuleId, string[]>> = {};
  if (
    body.selectedColumnsByModule &&
    typeof body.selectedColumnsByModule === "object" &&
    !Array.isArray(body.selectedColumnsByModule)
  ) {
    for (const modId of dedupedModules) {
      const rawCols = (body.selectedColumnsByModule as Record<string, unknown>)[modId];
      if (rawCols !== undefined) {
        if (!Array.isArray(rawCols) || rawCols.length === 0) {
          const err = new Error(`Select at least one column for '${EXPORT_MODULES_REGISTRY[modId].label}'.`);
          (err as any).statusCode = 400;
          throw err;
        }
        const allowedKeys = new Set(EXPORT_MODULES_REGISTRY[modId].columns.map((c) => c.key));
        const validCols: string[] = [];
        for (const colKey of rawCols) {
          if (typeof colKey !== "string" || !allowedKeys.has(colKey)) {
            const err = new Error(`Unknown column "${String(colKey)}" for module "${modId}".`);
            (err as any).statusCode = 400;
            throw err;
          }
          if (!validCols.includes(colKey)) validCols.push(colKey);
        }
        selectedColumnsByModule[modId] = validCols;
      }
    }
  }

  return {
    modules: dedupedModules,
    format,
    scope,
    filters,
    selectedIdsByModule,
    selectedColumnsByModule,
    includeSensitive
  };
}

// ------------------------------
// Filtering & Data Extraction Engine
// ------------------------------

function toDateOnly(isoOrDate?: string | null): string {
  if (!isoOrDate) return "";
  const str = String(isoOrDate).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10);
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toISOString().slice(0, 10);
}

function matchesDateRange(dateValue: string | undefined | null, filters: ExportFilters): boolean {
  if (!filters.dateFrom && !filters.dateTo) return true;
  const d = toDateOnly(dateValue);
  if (!d) return false;
  if (filters.dateFrom && d < filters.dateFrom) return false;
  if (filters.dateTo && d > filters.dateTo) return false;
  return true;
}

function matchesQuery(fields: Array<string | undefined | null>, query?: string): boolean {
  if (!query) return true;
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return fields.some((f) => String(f || "").toLowerCase().includes(q));
}

function getStudentPaymentStatus(student: Student): "Paid" | "Overdue" | "Pending" | "Partial" {
  const insts = Array.isArray(student.installments) ? student.installments : [];
  if (insts.length === 0) {
    return safePaise(student.netPayable) === 0 ? "Paid" : "Pending";
  }
  const hasOverdue = insts.some((i) => i.status === "Overdue");
  if (hasOverdue) return "Overdue";
  const allPaid = insts.every((i) => i.status === "Paid");
  if (allPaid) return "Paid";
  const anyPaid = insts.some((i) => i.status === "Paid" || i.status === "Partial");
  return anyPaid ? "Partial" : "Pending";
}

export function extractModuleDataset(
  db: any,
  moduleId: ExportModuleId,
  options: {
    scope: ExportScope;
    filters?: ExportFilters;
    selectedIds?: string[];
    selectedColumnKeys?: string[];
    includeSensitive?: boolean;
    operatorRole?: UserRole | string | null;
  }
): ExtractedExportModuleData {
  const def = EXPORT_MODULES_REGISTRY[moduleId];
  const filters = options.scope === "all" ? {} : options.filters || {};
  const selectedIdSet =
    options.scope === "selected" ? new Set((options.selectedIds || []).map(String)) : null;

  const canUnmask = canUserUnmaskSensitive(options.operatorRole);
  const showSensitive = Boolean(options.includeSensitive && canUnmask);

  const chosenColumns =
    options.selectedColumnKeys && options.selectedColumnKeys.length > 0
      ? def.columns.filter((c) => options.selectedColumnKeys!.includes(c.key))
      : def.columns.filter((c) => c.defaultSelected !== false);

  const maskedFields = chosenColumns
    .filter((c) => c.sensitive && !showSensitive)
    .map((c) => c.label);

  const courses: Course[] = Array.isArray(db.courses) ? db.courses : [];
  const batches: Batch[] = Array.isArray(db.batches) ? db.batches : [];
  const students: Student[] = Array.isArray(db.students) ? db.students : [];
  const payments: FeePayment[] = Array.isArray(db.payments) ? db.payments : [];
  const expenses: Expense[] = Array.isArray(db.expenses) ? db.expenses : [];
  const logs: AuditLog[] = Array.isArray(db.logs) ? db.logs : [];
  const notifications: Notification[] = Array.isArray(db.notifications) ? db.notifications : [];
  const users: User[] = Array.isArray(db.users) ? db.users : [];

  const courseById = new Map(courses.map((c) => [c.id, c]));
  const batchById = new Map(batches.map((b) => [b.id, b]));
  const studentById = new Map(students.map((s) => [s.id, s]));

  let rows: Array<Record<string, any> & { __rowId?: string }> = [];
  let totalsRow: Record<string, any> | null = null;

  switch (moduleId) {
    case "activity_logs": {
      rows = notifications
        .filter((n) => {
          if (selectedIdSet && !selectedIdSet.has(n.id)) return false;
          if (!matchesDateRange(n.timestamp, filters)) return false;
          if (filters.status && filters.status !== "all") {
            const readFlag = n.read ? "Read" : "Unread";
            if (filters.status.toLowerCase() !== n.type.toLowerCase() && filters.status.toLowerCase() !== readFlag.toLowerCase()) {
              return false;
            }
          }
          if (!matchesQuery([n.id, n.title, n.message, n.type], filters.studentQuery)) return false;
          return true;
        })
        .map((n) => ({
          __rowId: n.id,
          id: n.id,
          timestamp: n.timestamp,
          type: n.type.toUpperCase(),
          title: n.title,
          message: n.message,
          readStatus: n.read ? "Read" : "Unread"
        }));
      break;
    }

    case "audit_records": {
      rows = logs
        .filter((l) => {
          const cat = l.category || "Auth";
          const email = l.userEmail || l.userId || "";
          const roleLabel = l.userRole || "";
          const desc = l.description || l.action;
          if (selectedIdSet && !selectedIdSet.has(l.id)) return false;
          if (!matchesDateRange(l.timestamp, filters)) return false;
          if (filters.status && filters.status !== "all") {
            if (
              l.action.toLowerCase() !== filters.status.toLowerCase() &&
              cat.toLowerCase() !== filters.status.toLowerCase()
            ) {
              return false;
            }
          }
          if (!matchesQuery([l.id, cat, l.action, email, roleLabel, desc], filters.studentQuery)) {
            return false;
          }
          return true;
        })
        .map((l) => ({
          __rowId: l.id,
          id: l.id,
          timestamp: l.timestamp,
          category: l.category || "Auth",
          action: l.action,
          userEmail: showSensitive ? l.userEmail || l.userId : maskEmail(l.userEmail || l.userId),
          userRole: l.userRole || "-",
          description: l.description || l.action
        }));
      break;
    }

    case "payments": {
      const filteredPayments = payments.filter((p) => {
        if (selectedIdSet && !selectedIdSet.has(p.id)) return false;
        if (!matchesDateRange(p.paymentDate, filters)) return false;
        const linkedStudent = studentById.get(p.studentId);
        if (filters.courseId && filters.courseId !== "all") {
          const courseObj = courseById.get(filters.courseId);
          if (linkedStudent?.courseId !== filters.courseId && p.courseName !== courseObj?.name) {
            return false;
          }
        }
        if (filters.batchId && filters.batchId !== "all" && linkedStudent?.batchId !== filters.batchId) {
          return false;
        }
        if (filters.status && filters.status !== "all" && p.paymentMethod.toLowerCase() !== filters.status.toLowerCase()) {
          return false;
        }
        if (filters.paymentStatus && filters.paymentStatus !== "all") {
          const stPayStatus = linkedStudent ? getStudentPaymentStatus(linkedStudent) : "Paid";
          if (stPayStatus.toLowerCase() !== filters.paymentStatus.toLowerCase()) return false;
        }
        if (
          !matchesQuery(
            [p.receiptNumber, p.studentId, linkedStudent?.studentIdAuto, p.studentName, p.courseName, p.transactionId],
            filters.studentQuery
          )
        ) {
          return false;
        }
        return true;
      });

      let totalPaidPaise = 0;
      rows = filteredPayments.map((p) => {
        const amt = safePaise(p.amountPaid);
        totalPaidPaise = addPaise(totalPaidPaise, amt);
        const linkedStudent = studentById.get(p.studentId);
        return {
          __rowId: p.id,
          receiptNumber: p.receiptNumber,
          paymentDate: p.paymentDate,
          studentId: linkedStudent?.studentIdAuto || p.studentId,
          studentName: p.studentName,
          courseName: p.courseName,
          paymentMethod: p.paymentMethod,
          transactionId: showSensitive ? p.transactionId || "-" : maskReference(p.transactionId) || "-",
          amountPaid: amt,
          notes: p.notes || ""
        };
      });

      totalsRow = {
        receiptNumber: `TOTAL (${rows.length} receipts)`,
        paymentDate: "",
        studentId: "",
        studentName: "",
        courseName: "",
        paymentMethod: "",
        transactionId: "",
        amountPaid: totalPaidPaise,
        notes: ""
      };
      break;
    }

    case "students": {
      rows = students
        .filter((s) => {
          if (selectedIdSet && !selectedIdSet.has(s.id)) return false;
          if (!matchesDateRange(s.registrationDate, filters)) return false;
          if (filters.courseId && filters.courseId !== "all" && s.courseId !== filters.courseId) return false;
          if (filters.batchId && filters.batchId !== "all" && s.batchId !== filters.batchId) return false;
          if (filters.status && filters.status !== "all" && s.status.toLowerCase() !== filters.status.toLowerCase()) {
            return false;
          }
          if (filters.paymentStatus && filters.paymentStatus !== "all") {
            if (getStudentPaymentStatus(s).toLowerCase() !== filters.paymentStatus.toLowerCase()) return false;
          }
          if (!matchesQuery([s.name, s.id, s.studentIdAuto, s.email, s.phone], filters.studentQuery)) {
            return false;
          }
          return true;
        })
        .map((s) => {
          const courseName = courseById.get(s.courseId)?.name || s.courseId;
          const batchName = batchById.get(s.batchId)?.name || s.batchId;
          const paidPaise = (s.installments || [])
            .filter((inst) => inst.status === "Paid")
            .reduce((acc, inst) => addPaise(acc, inst.amount), 0);
          const pendingPaise = Math.max(0, subPaise(safePaise(s.netPayable), paidPaise));
          return {
            __rowId: s.id,
            studentCode: s.studentIdAuto || s.id,
            name: s.name,
            email: showSensitive ? s.email : maskEmail(s.email),
            phone: showSensitive ? s.phone : maskPhone(s.phone),
            courseName,
            batchName,
            registrationDate: s.registrationDate,
            status: s.status,
            paymentScheme: s.paymentScheme,
            totalFee: safePaise(s.totalFee),
            discount: safePaise(s.discount),
            netPayable: safePaise(s.netPayable),
            paidAmount: paidPaise,
            pendingAmount: pendingPaise,
            address: showSensitive ? s.address || "-" : maskAddress(s.address) || "-"
          };
        });
      break;
    }

    case "batches": {
      rows = batches
        .filter((b) => {
          if (selectedIdSet && !selectedIdSet.has(b.id)) return false;
          if (!matchesDateRange(b.startDate, filters)) return false;
          if (filters.courseId && filters.courseId !== "all" && b.courseId !== filters.courseId) return false;
          if (filters.batchId && filters.batchId !== "all" && b.id !== filters.batchId) return false;
          if (filters.status && filters.status !== "all" && b.status.toLowerCase() !== filters.status.toLowerCase()) {
            return false;
          }
          const courseName = courseById.get(b.courseId)?.name || b.courseId;
          if (!matchesQuery([b.id, b.name, b.trainer, courseName], filters.studentQuery)) return false;
          return true;
        })
        .map((b) => ({
          __rowId: b.id,
          id: b.id,
          name: b.name,
          courseName: courseById.get(b.courseId)?.name || b.courseId,
          trainer: b.trainer,
          startDate: b.startDate,
          timings: b.timings,
          status: b.status,
          filledSeats: Number(b.filledSeats || 0),
          maxSeats: Number(b.maxSeats || 0)
        }));
      break;
    }

    case "courses": {
      rows = courses
        .filter((c) => {
          if (selectedIdSet && !selectedIdSet.has(c.id)) return false;
          if (filters.courseId && filters.courseId !== "all" && c.id !== filters.courseId) return false;
          const statusLabel = c.status || (c.active ? "Active" : "Inactive");
          if (filters.status && filters.status !== "all" && statusLabel.toLowerCase() !== filters.status.toLowerCase()) {
            return false;
          }
          if (!matchesQuery([c.id, c.code, c.name, ...(c.syllabus || [])], filters.studentQuery)) return false;
          return true;
        })
        .map((c) => ({
          __rowId: c.id,
          code: c.code,
          name: c.name,
          duration: c.duration,
          totalFee: safePaise(c.totalFee),
          status: c.status || (c.active ? "Active" : "Inactive"),
          enrolledCount: students.filter((s) => s.courseId === c.id).length,
          syllabusCount: Array.isArray(c.syllabus) ? c.syllabus.length : 0,
          syllabus: Array.isArray(c.syllabus) ? c.syllabus.join(" | ") : ""
        }));
      break;
    }

    case "users": {
      rows = users
        .filter((u) => {
          const created = u.createdDate || (typeof u.createdAt === "string" ? u.createdAt.slice(0, 10) : "");
          if (selectedIdSet && !selectedIdSet.has(u.id)) return false;
          if (!matchesDateRange(created, filters)) return false;
          if (filters.status && filters.status !== "all") {
            if (
              u.status.toLowerCase() !== filters.status.toLowerCase() &&
              u.role.toLowerCase() !== filters.status.toLowerCase()
            ) {
              return false;
            }
          }
          if (!matchesQuery([u.id, u.name, u.email, u.role], filters.studentQuery)) return false;
          return true;
        })
        .map((u) => ({
          __rowId: u.id,
          id: u.id,
          name: u.name,
          email: showSensitive ? u.email : maskEmail(u.email),
          mobile: showSensitive ? u.mobile : maskPhone(u.mobile),
          role: u.role,
          status: u.status,
          twoFactor: u.twoFactorEnabled ? "Enabled" : "Disabled",
          createdDate: u.createdDate || (typeof u.createdAt === "string" ? u.createdAt.slice(0, 10) : "")
        }));
      break;
    }

    case "reports": {
      // Unified financial ledger: Fee Inflows + Operational Expenses
      const combinedEntries: Array<Record<string, any> & { __rowId: string; __sortDate: string }> = [];

      payments.forEach((p) => {
        const linkedStudent = studentById.get(p.studentId);
        if (filters.courseId && filters.courseId !== "all" && linkedStudent?.courseId !== filters.courseId) return;
        if (filters.batchId && filters.batchId !== "all" && linkedStudent?.batchId !== filters.batchId) return;
        const id = p.id;
        if (selectedIdSet && !selectedIdSet.has(id)) return;
        if (!matchesDateRange(p.paymentDate, filters)) return;
        if (filters.status && filters.status !== "all" && filters.status.toLowerCase() !== "paid" && filters.status.toLowerCase() !== "inflow") {
          return;
        }
        if (!matchesQuery([p.studentName, p.courseName, p.receiptNumber, p.transactionId], filters.studentQuery)) return;
        combinedEntries.push({
          __rowId: id,
          __sortDate: toDateOnly(p.paymentDate),
          entryType: "Fee Inflow",
          date: p.paymentDate,
          category: p.courseName,
          party: p.studentName,
          paymentMethod: p.paymentMethod,
          referenceNumber: showSensitive ? p.receiptNumber : maskReference(p.receiptNumber),
          status: "Paid",
          inflowAmount: safePaise(p.amountPaid),
          outflowAmount: 0,
          description: p.notes || `Tuition receipt for ${p.studentName}`
        });
      });

      expenses.forEach((e) => {
        if (filters.courseId && filters.courseId !== "all") return;
        if (filters.batchId && filters.batchId !== "all") return;
        if (selectedIdSet && !selectedIdSet.has(e.id)) return;
        if (!matchesDateRange(e.date, filters)) return;
        if (filters.status && filters.status !== "all") {
          if (
            e.status.toLowerCase() !== filters.status.toLowerCase() &&
            filters.status.toLowerCase() !== "outflow" &&
            e.category.toLowerCase() !== filters.status.toLowerCase()
          ) {
            return;
          }
        }
        if (!matchesQuery([e.category, e.vendor, e.paidTo, e.description, e.referenceNumber], filters.studentQuery)) {
          return;
        }
        combinedEntries.push({
          __rowId: e.id,
          __sortDate: toDateOnly(e.date),
          entryType: "Expense",
          date: e.date,
          category: e.category,
          party: e.vendor || e.paidTo,
          paymentMethod: e.paymentMethod,
          referenceNumber: showSensitive ? e.referenceNumber || "-" : maskReference(e.referenceNumber) || "-",
          status: e.status,
          inflowAmount: 0,
          outflowAmount: safePaise(e.amount),
          description: e.description
        });
      });

      combinedEntries.sort((a, b) => (a.__sortDate < b.__sortDate ? 1 : a.__sortDate > b.__sortDate ? -1 : 0));

      let totalInflowPaise = 0;
      let totalOutflowPaise = 0;
      rows = combinedEntries.map(({ __sortDate, ...rest }) => {
        totalInflowPaise = addPaise(totalInflowPaise, rest.inflowAmount);
        totalOutflowPaise = addPaise(totalOutflowPaise, rest.outflowAmount);
        return rest;
      });

      const netPaise = subPaise(totalInflowPaise, totalOutflowPaise);
      totalsRow = {
        entryType: `NET BALANCE: ${formatINRFromPaise(netPaise)}`,
        date: "",
        category: "",
        party: "",
        paymentMethod: "",
        referenceNumber: "",
        status: `${rows.length} entries`,
        inflowAmount: totalInflowPaise,
        outflowAmount: totalOutflowPaise,
        description: `Total Inflow ${formatINRFromPaise(totalInflowPaise)} - Total Outflow ${formatINRFromPaise(totalOutflowPaise)}`
      };
      break;
    }
  }

  return {
    moduleId,
    label: def.label,
    sheetName: def.sheetName,
    columns: chosenColumns,
    rows,
    totalsRow,
    maskedFields
  };
}

export function formatCellForDisplay(value: unknown, col: ExportColumnDef, forSpreadsheetText = false): string {
  if (value === null || value === undefined || value === "") return "";
  if (col.type === "currency_paise") {
    const formatted = formatINRFromPaise(safePaise(value));
    return forSpreadsheetText ? sanitizeSpreadsheetCell(formatted) : formatted;
  }
  if (col.type === "date") {
    const raw = String(value);
    const formatted = raw.includes("T") ? raw.replace("T", " ").slice(0, 19) : raw;
    return forSpreadsheetText ? sanitizeSpreadsheetCell(formatted) : formatted;
  }
  if (col.type === "number") {
    return String(Number(value) || 0);
  }
  return forSpreadsheetText ? sanitizeSpreadsheetCell(value) : String(value);
}
