import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { searchErpWorkspace } from "../src/utils/globalSearch.ts";
import {
  defaultBatches,
  defaultCourses,
  defaultExpenses,
  defaultLogs,
  defaultNotifications,
  defaultPayments,
  defaultStudents,
  defaultUsers
} from "../src/fallbackDb.ts";

const NAV_ITEMS = [
  { id: "dashboard", label: "Dashboard" },
  { id: "students", label: "Students" },
  { id: "courses", label: "Courses" },
  { id: "batches", label: "Batches" },
  { id: "fees", label: "Fees" },
  { id: "installments", label: "Installments" },
  { id: "expenses", label: "Expenses" },
  { id: "reports", label: "Reports" },
  { id: "exports", label: "Export Center" },
  { id: "settings", label: "Settings" }
];

describe("Global ERP Workspace Search", () => {
  it("returns empty results for blank queries", () => {
    const res = searchErpWorkspace("   ", {
      courses: defaultCourses,
      batches: defaultBatches,
      students: defaultStudents,
      payments: defaultPayments,
      expenses: defaultExpenses,
      notifications: defaultNotifications,
      users: defaultUsers,
      logs: defaultLogs,
      visibleNavItems: NAV_ITEMS,
      canViewUsers: true,
      canViewAuditLogs: true
    });
    assert.equal(res.totalCount, 0);
    assert.equal(res.items.length, 0);
  });

  it("finds multi-token student, receipt, course, and installment matches with formatted INR", () => {
    const res = searchErpWorkspace("Abhishek", {
      courses: defaultCourses,
      batches: defaultBatches,
      students: defaultStudents,
      payments: defaultPayments,
      expenses: defaultExpenses,
      notifications: defaultNotifications,
      users: defaultUsers,
      logs: defaultLogs,
      visibleNavItems: NAV_ITEMS,
      canViewUsers: true,
      canViewAuditLogs: true
    });

    assert.ok(res.countsByCategory.students >= 1);
    assert.ok(res.countsByCategory.payments >= 1);
    assert.ok(res.countsByCategory.installments >= 1);

    const paymentItem = res.items.find((i) => i.category === "payments");
    assert.ok(paymentItem);
    assert.equal(paymentItem.amountText, "₹20,000");

    const multiToken = searchErpWorkspace("Abhishek Pending", {
      courses: defaultCourses,
      batches: defaultBatches,
      students: defaultStudents,
      payments: defaultPayments,
      expenses: defaultExpenses,
      notifications: defaultNotifications,
      users: defaultUsers,
      logs: defaultLogs,
      visibleNavItems: NAV_ITEMS,
      canViewUsers: true,
      canViewAuditLogs: true
    });
    assert.equal(multiToken.countsByCategory.installments, 2);
  });

  it("respects user and audit log visibility permissions", () => {
    const restricted = searchErpWorkspace("superadmin", {
      courses: defaultCourses,
      batches: defaultBatches,
      students: defaultStudents,
      payments: defaultPayments,
      expenses: defaultExpenses,
      notifications: defaultNotifications,
      users: defaultUsers,
      logs: defaultLogs,
      visibleNavItems: NAV_ITEMS,
      canViewUsers: false,
      canViewAuditLogs: false
    });
    assert.equal(restricted.countsByCategory.users, 0);
    assert.equal(restricted.countsByCategory.audit_logs, 0);

    const allowed = searchErpWorkspace("superadmin", {
      courses: defaultCourses,
      batches: defaultBatches,
      students: defaultStudents,
      payments: defaultPayments,
      expenses: defaultExpenses,
      notifications: defaultNotifications,
      users: defaultUsers,
      logs: defaultLogs,
      visibleNavItems: NAV_ITEMS,
      canViewUsers: true,
      canViewAuditLogs: true
    });
    assert.equal(allowed.countsByCategory.users, 1);
    assert.equal(allowed.countsByCategory.audit_logs, 1);
  });
});
