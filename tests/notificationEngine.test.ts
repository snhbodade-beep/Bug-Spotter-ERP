import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  BROADCAST_RECIPIENT_ADMIN,
  BROADCAST_RECIPIENT_ALL,
  BROADCAST_RECIPIENT_SUPER_ADMIN,
  DEFAULT_NOTIFICATION_RULES,
  DEFAULT_NOTIFICATION_TEMPLATES,
  buildAdminDailyDigestData,
  buildContributorChangeVariables,
  buildDedupeKey,
  buildDefaultNotificationPreferences,
  buildDeliveryLogsCsv,
  buildPayrollNotificationVariables,
  buildSuperAdminAnnualDigestData,
  buildSuperAdminMonthlyDigestData,
  canUserReadNotification,
  classifyStudentInstallmentsForReminders,
  countExpiringRecycleBinItems,
  diffDaysIsoDate,
  filterDeliveryLogs,
  findLinkedTeacherForFaculty,
  formatActorAttribution,
  formatDeliveryLogProvider,
  formatNotificationLinkLabel,
  getAllowedNotificationRecipientIds,
  getDigestTargetUsers,
  getIstDateString,
  getLowAttendanceAlertThreshold,
  getPeriodKeyForDedupe,
  getPreviousIstMonth,
  getPreviousIstYear,
  getSmsAllowanceStatus,
  isNotificationTargetEligible,
  isStudentEligibleForNotification,
  isWithinQuietHours,
  mergeNotificationPreferences,
  mergeNotificationRulesWithDefaults,
  mergeNotificationTemplatesWithDefaults,
  renderTemplateString,
  resolveBroadcastTargets,
  resolveChannelsForDispatch,
  resolveEffectiveRuleAndTemplate,
  sanitizePayrollChannelText,
  summarizeDeliveryLogs
} from "../src/utils/notificationEngine.ts";
import type {
  Batch,
  Course,
  Expense,
  FeePayment,
  Notification,
  NotificationLog,
  NotificationRule,
  NotificationTemplate,
  Student,
  StudentAttendanceSummary,
  TeacherProfile,
  TrainerPayroll,
  User
} from "../src/types.ts";

describe("Notification Engine Core (notificationEngine.ts)", () => {
  it("interpolates template variables and leaves missing keys visible", () => {
    const out = renderTemplateString(
      "Hello {name}, fee {amount} for {course} ({batch}) is due {due_date} ({month}). {unknown}",
      {
        name: "Riya",
        amount: "₹12,000",
        course: "QA Automation",
        batch: "SDET-01",
        due_date: "2026-04-20",
        month: "2026-04"
      }
    );
    assert.equal(
      out,
      "Hello Riya, fee ₹12,000 for QA Automation (SDET-01) is due 2026-04-20 (2026-04). {unknown}"
    );
  });

  it("sanitizes salary figures in Payroll SMS and email while preserving in-app details", () => {
    const inApp = sanitizePayrollChannelText(
      "Payroll",
      "in_app",
      "Salary payout of ₹45,000 for 2026-04 processed.",
      "2026-04"
    );
    assert.ok(inApp.includes("₹45,000"));

    const sms = sanitizePayrollChannelText(
      "Payroll",
      "sms",
      "Salary payout of ₹45,000 for 2026-04 processed.",
      "2026-04"
    );
    assert.ok(!sms.includes("45,000"));
    assert.ok(sms.includes("Your payroll for 2026-04 is ready"));

    const email = sanitizePayrollChannelText(
      "Payroll",
      "email",
      "Net salary INR 62000 credited for 2026-04",
      "2026-04"
    );
    assert.ok(!email.includes("62000"));
    assert.equal(email, "Your payroll for 2026-04 is ready");
  });

  it("evaluates overnight quiet hours accurately in IST (21:00 to 08:00)", () => {
    // 22:15 IST = 16:45 UTC
    const nightIst = new Date("2026-04-10T16:45:00.000Z");
    assert.equal(isWithinQuietHours(nightIst, "21:00", "08:00", "Asia/Kolkata"), true);

    // 07:30 IST = 02:00 UTC
    const earlyMorningIst = new Date("2026-04-10T02:00:00.000Z");
    assert.equal(isWithinQuietHours(earlyMorningIst, "21:00", "08:00", "Asia/Kolkata"), true);

    // 10:30 IST = 05:00 UTC
    const daytimeIst = new Date("2026-04-10T05:00:00.000Z");
    assert.equal(isWithinQuietHours(daytimeIst, "21:00", "08:00", "Asia/Kolkata"), false);
  });

  it("builds deterministic dedupe keys per period type", () => {
    const sampleDate = new Date("2026-04-10T05:00:00.000Z");
    assert.equal(getPeriodKeyForDedupe("once", sampleDate), "once");
    assert.equal(getPeriodKeyForDedupe("daily", sampleDate), "2026-04-10");
    assert.equal(getPeriodKeyForDedupe("monthly", sampleDate), "2026-04");
    assert.equal(getPeriodKeyForDedupe("yearly", sampleDate), "2026");
    assert.equal(getPeriodKeyForDedupe("per_event", sampleDate, "evt-99"), "evt-99");

    const key = buildDedupeKey("rule-payroll-generated", "Teacher@BugSpotter.in", "2026-04");
    assert.equal(key, "rule-payroll-generated__teacher_bugspotter.in__2026-04");
  });

  it("validates Indian mobile numbers, defers normal SMS during quiet hours, and bypasses for critical", () => {
    const rule = DEFAULT_NOTIFICATION_RULES.find((r) => r.id === "rule-payroll-generated")!;
    const nightIst = new Date("2026-04-10T16:45:00.000Z"); // 22:15 IST
    const daytimeIst = new Date("2026-04-10T05:00:00.000Z"); // 10:30 IST

    // Invalid phone number skipped
    const invalidRes = resolveChannelsForDispatch({
      rule,
      priority: "high",
      recipientEmail: "teacher@bugspotter.in",
      recipientPhone: "12345",
      now: daytimeIst
    });
    assert.deepEqual(invalidRes.dispatchNow, ["in_app", "email"]);
    assert.equal(invalidRes.skipped.some((s) => s.channel === "sms" && s.reason.includes("Invalid SMS phone")), true);

    // Quiet hours defers non-critical SMS when respectQuietHours=true
    const deferredRes = resolveChannelsForDispatch({
      rule,
      priority: "high",
      recipientEmail: "teacher@bugspotter.in",
      recipientPhone: "09820411223",
      now: nightIst
    });
    assert.equal(deferredRes.normalizedPhone, "+91 98204 11223");
    assert.deepEqual(deferredRes.dispatchNow, ["in_app", "email"]);
    assert.deepEqual(deferredRes.deferredQuietHours, ["sms"]);

    // Critical priority bypasses quiet hours immediately
    const criticalRule: NotificationRule = {
      ...rule,
      priority: "critical",
      respectQuietHours: false
    };
    const criticalRes = resolveChannelsForDispatch({
      rule: criticalRule,
      priority: "critical",
      recipientEmail: "teacher@bugspotter.in",
      recipientPhone: "9820411223",
      now: nightIst
    });
    assert.deepEqual(criticalRes.dispatchNow, ["in_app", "email", "sms"]);
    assert.deepEqual(criticalRes.deferredQuietHours, []);
  });

  it("enforces daily SMS cap and merges critical preferences safely", () => {
    const todayKey = new Date("2026-04-10T05:00:00.000Z").toISOString().slice(0, 10);
    const smsStatus = getSmsAllowanceStatus(
      { dailySmsCap: 10, dailySmsDate: todayKey, dailySmsCount: 10 },
      new Date("2026-04-10T05:00:00.000Z")
    );
    assert.equal(smsStatus.capReached, true);

    const rule = DEFAULT_NOTIFICATION_RULES.find((r) => r.id === "rule-payroll-paid")!;
    const cappedRes = resolveChannelsForDispatch({
      rule,
      priority: "critical",
      recipientEmail: "teacher@bugspotter.in",
      recipientPhone: "9820411223",
      settings: { dailySmsCap: 10, dailySmsDate: todayKey, dailySmsCount: 10 },
      now: new Date("2026-04-10T05:00:00.000Z")
    });
    assert.equal(cappedRes.skipped.some((s) => s.channel === "sms" && s.reason.includes("Daily SMS cap reached")), true);

    // Critical categories (Payroll, Fees, Approvals) cannot disable In-App notifications
    const base = buildDefaultNotificationPreferences("u1");
    const tampered = mergeNotificationPreferences(
      {
        ...base,
        inAppEnabled: false,
        categories: {
          ...base.categories,
          Payroll: { inApp: false, email: false, sms: false },
          Fees: { inApp: false, email: true, sms: false },
          System: { inApp: false, email: false, sms: false }
        }
      },
      "u1"
    );
    assert.equal(tampered.inAppEnabled, true);
    assert.equal(tampered.categories.Payroll.inApp, true);
    assert.equal(tampered.categories.Fees.inApp, true);
    assert.equal(tampered.categories.Approvals.inApp, true);
    assert.equal(tampered.categories.System.inApp, false);
    assert.equal(tampered.categories.Payroll.email, false);
  });

  it("enforces recipient & payroll privacy isolation and soft-delete exclusion", () => {
    assert.ok(DEFAULT_NOTIFICATION_TEMPLATES.length >= 10);
    assert.equal(formatActorAttribution("Priya", "ADMIN"), "Changed by Priya (ADMIN)");

    const payrollNotif: Notification = {
      id: "n-1",
      title: "Salary ready",
      message: "₹50,000 ready",
      type: "info",
      category: "Payroll",
      recipientId: "teacher-1",
      createdByUid: "admin-1",
      timestamp: new Date().toISOString(),
      read: false
    };

    assert.equal(canUserReadNotification(payrollNotif, "teacher-1", "TEACHER"), true);
    assert.equal(canUserReadNotification(payrollNotif, "teacher-2", "TEACHER"), false);
    assert.equal(canUserReadNotification(payrollNotif, "contrib-1", "CONTRIBUTOR"), false);
    // Strict recipient isolation: neither ADMIN nor SUPER_ADMIN sees another user's private recipientId inbox alert
    assert.equal(canUserReadNotification(payrollNotif, "admin-1", "ADMIN"), false);
    assert.equal(canUserReadNotification(payrollNotif, "super-1", "SUPER_ADMIN"), false);

    assert.equal(
      canUserReadNotification({ ...payrollNotif, isDeleted: true }, "teacher-1", "TEACHER"),
      false
    );
  });

  it("supports payroll-updated rule/template and strips figures from SMS and email on payroll update & paid", () => {
    const updRule = DEFAULT_NOTIFICATION_RULES.find((r) => r.id === "rule-payroll-updated");
    const updTpl = DEFAULT_NOTIFICATION_TEMPLATES.find((t) => t.id === "tpl-payroll-updated");
    assert.ok(updRule && updRule.enabled && updRule.dedupePeriod === "per_event");
    assert.ok(updTpl && updTpl.active);

    const vars = buildPayrollNotificationVariables({
      recipientName: "Aarav",
      month: "2026-11",
      amountFormatted: "₹52,500",
      detailText: "Bonus added"
    });
    const inAppRendered = renderTemplateString(updTpl!.inAppBody, vars);
    assert.ok(inAppRendered.includes("₹52,500"));

    const smsSanitized = sanitizePayrollChannelText("Payroll", "sms", inAppRendered, "2026-11");
    assert.ok(!smsSanitized.includes("52,500"));
    assert.ok(!smsSanitized.includes("₹"));
    assert.ok(smsSanitized.includes("2026-11"));

    const emailSanitized = sanitizePayrollChannelText(
      "Payroll",
      "email",
      `Salary disbursed: ₹52,500 for 2026-11`,
      "2026-11"
    );
    assert.ok(!emailSanitized.includes("52,500"));
    assert.equal(emailSanitized, "Your payroll for 2026-11 is ready");
  });

  it("links faculty profiles to non-deleted teachers by facultyProfileId first then email", () => {
    const deletedMatch: TeacherProfile = {
      id: "t-del",
      uid: "t-del",
      name: "Deleted Trainer",
      email: "trainer@bugspotter.in",
      phone: "9820411223",
      qualification: "MCA",
      skills: [],
      experienceYears: 3,
      experienceSummary: "3 years QA instruction",
      approvalStatus: "Approved",
      active: true,
      assignedBatchIds: [],
      facultyProfileId: "fac-1",
      isDeleted: true
    };
    const emailMatch: TeacherProfile = {
      id: "t-email",
      uid: "t-email",
      name: "Active By Email",
      email: "Trainer@BugSpotter.in",
      phone: "9820411223",
      qualification: "B.Tech",
      skills: [],
      experienceYears: 4,
      experienceSummary: "4 years automation",
      approvalStatus: "Approved",
      active: true,
      assignedBatchIds: []
    };
    const idMatch: TeacherProfile = {
      ...emailMatch,
      id: "t-id",
      uid: "t-id",
      name: "Active By Profile ID",
      email: "other@bugspotter.in",
      facultyProfileId: "fac-1"
    };

    assert.equal(
      findLinkedTeacherForFaculty({ id: "fac-1", email: "trainer@bugspotter.in" }, [deletedMatch, emailMatch, idMatch])?.uid,
      "t-id"
    );
    assert.equal(
      findLinkedTeacherForFaculty({ id: "fac-2", email: "TRAINER@bugspotter.in" }, [deletedMatch, emailMatch])?.uid,
      "t-email"
    );
    assert.equal(
      findLinkedTeacherForFaculty({ id: "fac-1", email: "trainer@bugspotter.in" }, [deletedMatch]),
      undefined
    );
  });

  it("filters soft-deleted targets, resolves custom rules/templates, builds contributor attribution, and honors monthly eventUniqueId", () => {
    assert.equal(isNotificationTargetEligible(null), false);
    assert.equal(isNotificationTargetEligible({ isDeleted: true }), false);
    assert.equal(isNotificationTargetEligible({ isDeleted: false }), true);

    const customRule: NotificationRule = {
      ...DEFAULT_NOTIFICATION_RULES.find((r) => r.id === "rule-course-updated")!,
      priority: "high",
      channels: ["in_app", "email"]
    };
    const customTpl: NotificationTemplate = {
      ...DEFAULT_NOTIFICATION_TEMPLATES.find((t) => t.id === "tpl-course-updated")!,
      inAppTitle: "Custom Course Alert: {course}"
    };
    const resolved = resolveEffectiveRuleAndTemplate("rule-course-updated", [customRule], [customTpl]);
    assert.equal(resolved?.rule.priority, "high");
    assert.equal(resolved?.template.inAppTitle, "Custom Course Alert: {course}");

    const contrib = buildContributorChangeVariables({
      entityLabel: "Riya Sharma",
      contextLabel: "Student: batch updated",
      actorName: "Ananya",
      actorRole: "ADMIN"
    });
    assert.equal(contrib.attribution, "Changed by Ananya (ADMIN)");
    const contribBody = renderTemplateString(
      DEFAULT_NOTIFICATION_TEMPLATES.find((t) => t.id === "tpl-contributor-update")!.inAppBody,
      contrib.variables
    );
    assert.ok(contribBody.includes("Changed by Ananya (ADMIN)"));
    assert.ok(!contribBody.includes("{"));

    assert.equal(
      getPeriodKeyForDedupe("monthly", new Date("2026-04-10T05:00:00.000Z"), "2026-11"),
      "2026-11"
    );
    assert.equal(
      getPeriodKeyForDedupe("monthly", new Date("2026-04-10T05:00:00.000Z"), "2026-11_student-9"),
      "2026-11_student-9"
    );
  });

  it("classifies T-3 upcoming and overdue installments, skips Recycle Bin & inactive students, and computes IST dates & low-attendance thresholds", () => {
    // 2026-04-10T20:00:00Z is 2026-04-11 01:30 IST
    const istLateNight = new Date("2026-04-10T20:00:00.000Z");
    assert.equal(getIstDateString(istLateNight), "2026-04-11");
    assert.equal(diffDaysIsoDate("2026-04-11", "2026-04-14"), 3);
    assert.equal(diffDaysIsoDate("2026-04-11", "2026-04-09"), -2);

    assert.equal(isStudentEligibleForNotification({ status: "Active", isDeleted: false }), true);
    assert.equal(isStudentEligibleForNotification({ status: "Active", isDeleted: true }), false);
    assert.equal(isStudentEligibleForNotification({ status: "Dropped", isDeleted: false }), false);
    assert.equal(isStudentEligibleForNotification({ status: "Completed", isDeleted: false }), false);

    assert.equal(getLowAttendanceAlertThreshold(null), 75);
    assert.equal(getLowAttendanceAlertThreshold({ attendanceGreenThreshold: 80, attendanceAmberThreshold: 90 }), 80);
    assert.equal(getLowAttendanceAlertThreshold({ attendanceGreenThreshold: 85, attendanceAmberThreshold: 65 }), 65);

    const activeStudent: Pick<Student, "isDeleted" | "status" | "installments"> = {
      isDeleted: false,
      status: "Active",
      installments: [
        { id: "i-paid", dueDate: "2026-04-01", amount: 500000, status: "Paid" },
        { id: "i-past", dueDate: "2026-04-09", amount: 500000, status: "Pending" },
        { id: "i-partial-overdue", dueDate: "2026-04-08", amount: 500000, amountPaidSoFar: 200000, status: "Overdue" },
        { id: "i-t3", dueDate: "2026-04-14", amount: 400000, status: "Pending" },
        { id: "i-today", dueDate: "2026-04-11", amount: 300000, amountPaidSoFar: 100000, status: "Partial" },
        { id: "i-future", dueDate: "2026-04-20", amount: 400000, status: "Pending" }
      ]
    };

    const res = classifyStudentInstallmentsForReminders(activeStudent, {
      now: istLateNight,
      upcomingWindowDays: 3
    });
    assert.equal(res.isEligible, true);
    assert.equal(res.todayYmd, "2026-04-11");
    assert.equal(res.overdue.length, 2);
    assert.equal(res.overdue[0].installment.id, "i-past");
    assert.equal(res.overdue[0].shouldFlipToOverdue, true);
    assert.equal(res.overdue[0].daysOverdue, 2);
    assert.equal(res.overdue[1].installment.id, "i-partial-overdue");
    assert.equal(res.overdue[1].shouldFlipToOverdue, false);
    assert.equal(res.overdue[1].amountDuePaise, 300000);

    assert.equal(res.upcoming.length, 2);
    assert.equal(res.upcoming[0].installment.id, "i-t3");
    assert.equal(res.upcoming[0].daysUntilDue, 3);
    assert.equal(res.upcoming[1].installment.id, "i-today");
    assert.equal(res.upcoming[1].amountDuePaise, 200000);

    const deletedRes = classifyStudentInstallmentsForReminders(
      { ...activeStudent, isDeleted: true },
      { now: istLateNight }
    );
    assert.equal(deletedRes.isEligible, false);
    assert.equal(deletedRes.overdue.length, 0);
    assert.equal(deletedRes.upcoming.length, 0);
  });

  it("isolates Super Admin monthly & annual digests from Admin/staff and targets active non-deleted digest recipients", () => {
    const monthlyDigest: Notification = {
      id: "n-sa-month",
      ruleId: "rule-superadmin-monthly-digest",
      role: "SUPER_ADMIN",
      recipientId: "sa-1",
      createdByUid: "sa-1",
      category: "System",
      title: "Monthly Finance Digest",
      message: "Confidential P&L",
      type: "info",
      timestamp: new Date().toISOString(),
      read: false
    };
    const yearlyDigest: Notification = {
      id: "n-sa-year",
      ruleId: "rule-superadmin-yearly-digest",
      role: "SUPER_ADMIN",
      recipientId: "sa-1",
      createdByUid: "sa-2",
      category: "System",
      title: "Annual Governance Digest",
      message: "Retention summary",
      type: "info",
      timestamp: new Date().toISOString(),
      read: false
    };

    // ADMIN, TEACHER, CONTRIBUTOR, and other Super Admins must never read another recipientId's digest
    assert.equal(canUserReadNotification(monthlyDigest, "admin-1", "ADMIN"), false);
    assert.equal(canUserReadNotification(yearlyDigest, "admin-1", "ADMIN"), false);
    assert.equal(canUserReadNotification(monthlyDigest, "teacher-1", "TEACHER"), false);
    assert.equal(canUserReadNotification(monthlyDigest, "contrib-1", "CONTRIBUTOR"), false);
    assert.equal(canUserReadNotification(monthlyDigest, "sa-2", "SUPER_ADMIN"), false);
    assert.equal(canUserReadNotification(yearlyDigest, "sa-1", "SUPER_ADMIN"), true);

    const sampleUsers: User[] = [
      {
        id: "sa-1",
        uid: "sa-1",
        name: "Super Admin",
        email: "sa@bugspotter.in",
        role: "SUPER_ADMIN",
        status: "active",
        authProvider: "password"
      },
      {
        id: "admin-1",
        uid: "admin-1",
        name: "Operations Admin",
        email: "admin@bugspotter.in",
        role: "ADMIN",
        status: "active",
        authProvider: "password"
      },
      {
        id: "admin-deleted",
        uid: "admin-deleted",
        name: "Deleted Admin",
        email: "deladmin@bugspotter.in",
        role: "ADMIN",
        status: "active",
        isDeleted: true,
        authProvider: "password"
      },
      {
        id: "sa-disabled",
        uid: "sa-disabled",
        name: "Disabled SA",
        email: "dis@bugspotter.in",
        role: "SUPER_ADMIN",
        status: "disabled",
        authProvider: "password"
      },
      {
        id: "teacher-1",
        uid: "teacher-1",
        name: "Trainer",
        email: "t@bugspotter.in",
        role: "TEACHER",
        status: "active",
        authProvider: "password"
      }
    ];

    assert.deepEqual(
      getDigestTargetUsers(sampleUsers, "rule-admin-daily-digest").map((u) => u.uid),
      ["sa-1", "admin-1"]
    );
    assert.deepEqual(
      getDigestTargetUsers(sampleUsers, "rule-superadmin-monthly-digest").map((u) => u.uid),
      ["sa-1"]
    );
    assert.deepEqual(
      getDigestTargetUsers(sampleUsers, "rule-superadmin-yearly-digest").map((u) => u.uid),
      ["sa-1"]
    );
  });

  it("handles January IST rollover for previous month/year and builds Admin Daily Digest excluding Recycle Bin records", () => {
    // 2027-01-01 09:00 IST = 2027-01-01 03:30 UTC
    const janFirstIst = new Date("2027-01-01T03:30:00.000Z");
    assert.equal(getPreviousIstMonth(janFirstIst), "2026-12");
    assert.equal(getPreviousIstYear(janFirstIst), "2026");

    const now = new Date("2026-04-11T05:00:00.000Z"); // 2026-04-11 10:30 IST
    const payments: Array<FeePayment & { isDeleted?: boolean }> = [
      {
        id: "p1",
        studentId: "s1",
        studentName: "Riya",
        courseName: "QA",
        amountPaid: 1500000,
        paymentDate: "2026-04-11T09:15:00+05:30",
        paymentMethod: "UPI",
        receiptNumber: "RCPT-1"
      },
      {
        id: "p2-old",
        studentId: "s1",
        studentName: "Riya",
        courseName: "QA",
        amountPaid: 500000,
        paymentDate: "2026-04-10",
        paymentMethod: "Cash",
        receiptNumber: "RCPT-2"
      },
      {
        id: "p3-del",
        studentId: "s1",
        studentName: "Riya",
        courseName: "QA",
        amountPaid: 999900,
        paymentDate: "2026-04-11",
        paymentMethod: "Cash",
        receiptNumber: "RCPT-3",
        isDeleted: true
      }
    ];

    const students: Student[] = [
      {
        id: "s1",
        name: "Riya",
        email: "riya@example.com",
        phone: "9820411223",
        courseId: "c1",
        batchId: "b1",
        registrationDate: "2026-01-10",
        status: "Active",
        paymentScheme: "Installments",
        totalFee: 3000000,
        discount: 0,
        netPayable: 3000000,
        installments: [
          { id: "i1", dueDate: "2026-04-08", amount: 500000, status: "Overdue" },
          { id: "i2", dueDate: "2026-04-14", amount: 600000, status: "Pending" }
        ]
      },
      {
        id: "s-del",
        name: "Deleted Student",
        email: "del@example.com",
        phone: "9820411224",
        courseId: "c1",
        batchId: "b1",
        registrationDate: "2026-01-10",
        status: "Active",
        isDeleted: true,
        expiresAt: new Date("2026-04-14T00:00:00.000Z").toISOString(),
        paymentScheme: "Installments",
        totalFee: 3000000,
        discount: 0,
        netPayable: 3000000,
        installments: [{ id: "i-del", dueDate: "2026-04-01", amount: 900000, status: "Overdue" }]
      }
    ];

    const teachers: TeacherProfile[] = [
      {
        id: "t-pending",
        uid: "t-pending",
        name: "Pending Trainer",
        email: "pt@bugspotter.in",
        phone: "9820411225",
        qualification: "B.Tech",
        skills: [],
        experienceYears: 2,
        experienceSummary: "2 yrs",
        approvalStatus: "Pending",
        active: false,
        assignedBatchIds: []
      },
      {
        id: "t-pending-del",
        uid: "t-pending-del",
        name: "Deleted Pending",
        email: "ptdel@bugspotter.in",
        phone: "9820411226",
        qualification: "B.Tech",
        skills: [],
        experienceYears: 2,
        experienceSummary: "2 yrs",
        approvalStatus: "Pending",
        active: false,
        assignedBatchIds: [],
        isDeleted: true
      }
    ];

    const attendanceSummaries: StudentAttendanceSummary[] = [
      {
        id: "att1",
        studentId: "s1",
        batchId: "b1",
        courseId: "c1",
        month: "2026-04",
        totalClasses: 20,
        attendedClasses: 12,
        absentClasses: 8,
        leaves: 0,
        attendancePercentage: 60,
        updatedBy: "admin-1"
      },
      {
        id: "att-del-stu",
        studentId: "s-del",
        batchId: "b1",
        courseId: "c1",
        month: "2026-04",
        totalClasses: 20,
        attendedClasses: 5,
        absentClasses: 15,
        leaves: 0,
        attendancePercentage: 25,
        updatedBy: "admin-1"
      }
    ];

    const daily = buildAdminDailyDigestData({
      payments,
      students,
      teachers,
      attendanceSummaries,
      recycleBinItems: [
        { isDeleted: true, expiresAt: new Date("2026-04-16T00:00:00.000Z").toISOString() },
        { isDeleted: true, expiresAt: new Date("2026-06-01T00:00:00.000Z").toISOString() }
      ],
      settings: { attendanceGreenThreshold: 85, attendanceAmberThreshold: 75 },
      now
    });

    assert.equal(daily.dateYmd, "2026-04-11");
    assert.equal(daily.todayCollectionsCount, 1);
    assert.equal(daily.todayCollectionsPaise, 1500000);
    assert.equal(daily.overdueInstallmentsCount, 1);
    assert.equal(daily.overdueInstallmentsPaise, 500000);
    assert.equal(daily.upcomingInstallmentsCount, 1);
    assert.equal(daily.upcomingInstallmentsPaise, 600000);
    assert.equal(daily.pendingTrainerApprovalsCount, 1);
    assert.equal(daily.lowAttendanceFlagsCount, 1);
    // s-del expires 2026-04-14 (within 7d) + 1 extra recycleBinItem expires 2026-04-16 (within 7d) = 2
    assert.equal(daily.expiringRecycleBinCount, 2);
    assert.ok(daily.summaryLine.includes("Recycle Bin expiring in 7d: 2"));
  });

  it("builds Super Admin Monthly & Annual Digests with integer paise, no linked-payroll double counting, and retention metrics", () => {
    const payments: FeePayment[] = [
      {
        id: "p1",
        studentId: "s1",
        studentName: "Riya",
        courseName: "QA",
        amountPaid: 5000000, // ₹50,000
        paymentDate: "2026-03-15",
        paymentMethod: "UPI",
        receiptNumber: "R1"
      },
      {
        id: "p2",
        studentId: "s2",
        studentName: "Kabir",
        courseName: "SDET",
        amountPaid: 2000000, // ₹20,000
        paymentDate: "2026-04-02",
        paymentMethod: "Card",
        receiptNumber: "R2"
      }
    ];

    const expenses: Expense[] = [
      {
        id: "e1",
        date: "2026-03-10",
        category: "Office Rent",
        amount: 1000000, // ₹10,000 operating
        vendor: "Landlord",
        paidTo: "Landlord",
        description: "Rent",
        paymentMethod: "Bank Transfer",
        status: "Paid"
      },
      {
        id: "e2-linked",
        date: "2026-03-31",
        category: "Trainer Salaries",
        amount: 1500000, // ₹15,000 linked to payroll pay1
        vendor: "Trainer",
        paidTo: "Trainer",
        description: "Payroll",
        paymentMethod: "Bank Transfer",
        status: "Paid",
        linkedPayrollId: "pay1"
      }
    ];

    const payrolls: TrainerPayroll[] = [
      {
        id: "pay1",
        facultyId: "f1",
        facultyName: "Trainer A",
        month: "2026-03",
        salaryType: "Fixed Monthly",
        baseAmount: 1500000,
        lecturesTaken: 0,
        ratePerLecture: 0,
        bonus: 0,
        deductions: 0,
        advanceAdjusted: 0,
        netPayable: 1500000,
        status: "Paid",
        updatedBy: "admin-1"
      },
      {
        id: "pay2",
        facultyId: "f2",
        facultyName: "Trainer B",
        month: "2026-03",
        salaryType: "Fixed Monthly",
        baseAmount: 800000,
        lecturesTaken: 0,
        ratePerLecture: 0,
        bonus: 0,
        deductions: 0,
        advanceAdjusted: 0,
        netPayable: 800000,
        status: "Pending",
        updatedBy: "admin-1"
      }
    ];

    const monthly = buildSuperAdminMonthlyDigestData({
      targetMonth: "2026-03",
      payments,
      expenses,
      trainerPayrolls: payrolls,
      settings: { monthlySmsMonth: "2026-03", monthlySmsCount: 40, dailySmsCap: 250 }
    });

    assert.equal(monthly.revenuePaise, 5000000);
    assert.equal(monthly.operatingExpensesPaise, 1000000);
    assert.equal(monthly.payrollPaidPaise, 1500000);
    assert.equal(monthly.payrollPendingPaise, 800000);
    // Outflow = 10,000 operating + 15,000 paid payroll (linked expense not double counted) = 25,000 (2500000 paise)
    assert.equal(monthly.totalOutflowPaise, 2500000);
    assert.equal(monthly.netSurplusPaise, 2500000);
    assert.equal(monthly.monthlySmsUsed, 40);
    assert.equal(monthly.estimatedSmsCostPaise, 1000); // 40 * 25 paise = ₹10

    const annualNow = new Date("2026-04-11T05:00:00.000Z");
    const annual = buildSuperAdminAnnualDigestData({
      targetYear: "2026",
      payments,
      expenses,
      trainerPayrolls: payrolls,
      students: [
        {
          id: "s1",
          name: "A",
          email: "a@b.com",
          phone: "9820411223",
          courseId: "c1",
          batchId: "b1",
          registrationDate: "2026-01-01",
          status: "Active",
          paymentScheme: "One-Time",
          totalFee: 100000,
          discount: 0,
          netPayable: 100000,
          installments: []
        },
        {
          id: "s2",
          name: "B",
          email: "b@b.com",
          phone: "9820411224",
          courseId: "c1",
          batchId: "b1",
          registrationDate: "2026-01-01",
          status: "Completed",
          paymentScheme: "One-Time",
          totalFee: 100000,
          discount: 0,
          netPayable: 100000,
          installments: []
        },
        {
          id: "s3-del",
          name: "Deleted",
          email: "d@b.com",
          phone: "9820411225",
          courseId: "c1",
          batchId: "b1",
          registrationDate: "2026-01-01",
          status: "Active",
          isDeleted: true,
          expiresAt: new Date("2026-05-01T00:00:00.000Z").toISOString(),
          paymentScheme: "One-Time",
          totalFee: 100000,
          discount: 0,
          netPayable: 100000,
          installments: []
        }
      ],
      auditLogsCount: 142,
      settings: { recycleBinRetentionDays: 60 },
      now: annualNow
    });

    assert.equal(annual.revenuePaise, 7000000);
    assert.equal(annual.totalOutflowPaise, 2500000);
    assert.equal(annual.netSurplusPaise, 4500000);
    assert.equal(annual.activeStudentsCount, 1);
    assert.equal(annual.completedStudentsCount, 1);
    assert.equal(annual.softDeletedCount, 1);
    assert.equal(annual.expiringRecycleBinCount, 1);
    assert.equal(annual.retentionDays, 60);
    assert.equal(annual.auditLogsCount, 142);

    const binCheck = countExpiringRecycleBinItems(
      [
        { isDeleted: false, expiresAt: "2026-04-12T00:00:00.000Z" },
        { isDeleted: true, expiresAt: "2026-04-15T00:00:00.000Z" },
        { isDeleted: true, expiresAt: "2026-07-01T00:00:00.000Z" }
      ],
      annualNow,
      7
    );
    assert.equal(binCheck.totalSoftDeleted, 2);
    assert.equal(binCheck.expiringSoon, 1);
  });

  it("resolves manual broadcast audiences excluding Recycle Bin & inactive records and enriches trainer contacts", () => {
    const courses: Course[] = [
      {
        id: "c1",
        name: "QA Automation",
        code: "QA-1",
        duration: "3M",
        totalFee: 3000000,
        syllabus: [],
        active: true
      }
    ];
    const batches: Batch[] = [
      {
        id: "b1",
        name: "SDET-01",
        courseId: "c1",
        trainer: "Trainer A",
        startDate: "2026-03-01",
        timings: "10 AM",
        status: "Active",
        maxSeats: 30,
        filledSeats: 10
      }
    ];
    const users: User[] = [
      {
        id: "u-admin",
        uid: "u-admin",
        name: "Admin One",
        email: "admin@bugspotter.in",
        mobile: "9820411223",
        role: "ADMIN",
        status: "active",
        authProvider: "password"
      },
      {
        id: "u-teacher",
        uid: "u-teacher",
        name: "Trainer A",
        email: "trainer@bugspotter.in",
        role: "TEACHER",
        status: "active",
        authProvider: "password"
      },
      {
        id: "u-del",
        uid: "u-del",
        name: "Deleted User",
        email: "del@bugspotter.in",
        role: "CONTRIBUTOR",
        status: "active",
        isDeleted: true,
        authProvider: "password"
      },
      {
        id: "u-dis",
        uid: "u-dis",
        name: "Disabled User",
        email: "dis@bugspotter.in",
        role: "ADMIN",
        status: "disabled",
        authProvider: "password"
      }
    ];
    const teachers: TeacherProfile[] = [
      {
        id: "u-teacher",
        uid: "u-teacher",
        name: "Trainer A",
        email: "trainer@bugspotter.in",
        phone: "+91 98204 11229",
        qualification: "B.Tech",
        skills: [],
        experienceYears: 5,
        experienceSummary: "5 yrs",
        approvalStatus: "Approved",
        active: true,
        assignedBatchIds: ["b1"]
      }
    ];
    const students: Student[] = [
      {
        id: "s1",
        name: "Riya",
        email: "riya@example.com",
        phone: "9820411224",
        courseId: "c1",
        batchId: "b1",
        registrationDate: "2026-03-01",
        status: "Active",
        paymentScheme: "One-Time",
        totalFee: 3000000,
        discount: 0,
        netPayable: 3000000,
        installments: []
      },
      {
        id: "s2-del",
        name: "Deleted Stu",
        email: "sdel@example.com",
        phone: "9820411225",
        courseId: "c1",
        batchId: "b1",
        registrationDate: "2026-03-01",
        status: "Active",
        isDeleted: true,
        paymentScheme: "One-Time",
        totalFee: 3000000,
        discount: 0,
        netPayable: 3000000,
        installments: []
      },
      {
        id: "s3-drop",
        name: "Dropped Stu",
        email: "sdrop@example.com",
        phone: "9820411226",
        courseId: "c1",
        batchId: "b1",
        registrationDate: "2026-03-01",
        status: "Dropped",
        paymentScheme: "One-Time",
        totalFee: 3000000,
        discount: 0,
        netPayable: 3000000,
        installments: []
      }
    ];

    const staffRes = resolveBroadcastTargets({
      audienceType: "all_staff",
      users,
      teachers,
      students,
      courses,
      batches
    });
    assert.equal(staffRes.totalMatched, 2);
    assert.equal(staffRes.excludedDeletedCount, 1);
    assert.equal(staffRes.excludedInactiveCount, 1);
    assert.equal(staffRes.withValidPhoneCount, 2);
    assert.equal(staffRes.targets.find((t) => t.recipientId === "u-teacher")?.recipientPhone, "+91 98204 11229");

    const batchRes = resolveBroadcastTargets({
      audienceType: "batch_students",
      users,
      teachers,
      students,
      courses,
      batches,
      selectedBatchId: "b1"
    });
    assert.equal(batchRes.totalMatched, 1);
    assert.equal(batchRes.excludedDeletedCount, 1);
    assert.equal(batchRes.excludedInactiveCount, 1);
    assert.equal(batchRes.targets[0].courseName, "QA Automation");
    assert.equal(batchRes.targets[0].batchName, "SDET-01");
  });

  it("filters Delivery Logs with Super Admin privacy isolation, summarizes counts, and builds formula-safe CSV", () => {
    const now = new Date("2026-04-11T05:00:00.000Z"); // 2026-04-11 10:30 IST
    const logs: NotificationLog[] = [
      {
        id: "l1",
        ruleId: "rule-superadmin-monthly-digest",
        category: "System",
        priority: "normal",
        recipientLabel: "Super Admin",
        channel: "email",
        status: "sent",
        attempts: 1,
        subjectOrTitle: "Monthly P&L Digest",
        bodyPreview: "Net surplus ₹2,50,000",
        createdAt: "2026-04-11T04:00:00.000Z"
      },
      {
        id: "l2",
        ruleId: "rule-manual-broadcast",
        category: "Students",
        priority: "high",
        recipientLabel: "+91 98204 11224",
        channel: "sms",
        status: "queued",
        attempts: 0,
        quietHoursDeferred: true,
        subjectOrTitle: "=FORMULA_TEST Holiday",
        bodyPreview: "Classes resume Monday",
        createdAt: "2026-04-11T03:00:00.000Z"
      },
      {
        id: "l3",
        ruleId: "rule-fee-receipt",
        category: "Fees",
        priority: "normal",
        recipientLabel: "bad-phone",
        channel: "sms",
        status: "failed",
        attempts: 2,
        errorMessage: "Invalid mobile number",
        subjectOrTitle: "Fee Receipt",
        bodyPreview: "Received ₹10,000",
        createdAt: "2026-03-01T03:00:00.000Z"
      }
    ];

    const adminVisible = filterDeliveryLogs(logs, { viewerRole: "ADMIN", now });
    assert.equal(adminVisible.length, 2);
    assert.equal(adminVisible.some((l) => l.id === "l1"), false);

    const saToday = filterDeliveryLogs(logs, {
      viewerRole: "SUPER_ADMIN",
      dateWindow: "today",
      now
    });
    assert.equal(saToday.length, 2);

    const summary = summarizeDeliveryLogs(logs);
    assert.equal(summary.total, 3);
    assert.equal(summary.sent, 1);
    assert.equal(summary.queued, 1);
    assert.equal(summary.failed, 1);

    const csv = buildDeliveryLogsCsv(adminVisible);
    assert.ok(csv.startsWith("\uFEFF"));
    assert.ok(csv.includes("'=FORMULA_TEST Holiday"));
    assert.ok(csv.includes("Invalid mobile number"));
    // Failed SMS log without provider field must never fall back to "in_app"
    assert.ok(!csv.includes(",in_app,"));
    assert.ok(csv.includes("sms (disabled)"));
  });

  it("enforces broadcast sentinels, dismissal filtering, digest deduplication, dry-run skips, rule merge, trainer template, link & provider formatters", () => {
    // 1. Broadcast sentinels & dismissedBy exclusion
    assert.deepEqual(getAllowedNotificationRecipientIds("sa-1", "SUPER_ADMIN"), [
      "sa-1",
      BROADCAST_RECIPIENT_SUPER_ADMIN,
      BROADCAST_RECIPIENT_ADMIN,
      BROADCAST_RECIPIENT_ALL
    ]);
    assert.deepEqual(getAllowedNotificationRecipientIds("adm-1", "ADMIN"), [
      "adm-1",
      BROADCAST_RECIPIENT_ADMIN,
      BROADCAST_RECIPIENT_ALL
    ]);
    assert.deepEqual(getAllowedNotificationRecipientIds("t-1", "TEACHER"), [
      "t-1",
      BROADCAST_RECIPIENT_ALL
    ]);

    const saBroadcast: Notification = {
      id: "n-sa-b",
      title: "Approval Request",
      message: "Pending user",
      type: "warning",
      recipientId: BROADCAST_RECIPIENT_SUPER_ADMIN,
      role: "SUPER_ADMIN",
      timestamp: new Date().toISOString(),
      read: false
    };
    assert.equal(canUserReadNotification(saBroadcast, "sa-1", "SUPER_ADMIN"), true);
    assert.equal(canUserReadNotification(saBroadcast, "adm-1", "ADMIN"), false);
    assert.equal(
      canUserReadNotification({ ...saBroadcast, dismissedBy: ["sa-1"] }, "sa-1", "SUPER_ADMIN"),
      false
    );

    const allBroadcast: Notification = {
      id: "n-all",
      title: "Workspace Ready",
      message: "Hello",
      type: "info",
      recipientId: BROADCAST_RECIPIENT_ALL,
      role: "ALL",
      timestamp: new Date().toISOString(),
      read: false
    };
    assert.equal(canUserReadNotification(allBroadcast, "t-1", "TEACHER"), true);
    assert.equal(
      canUserReadNotification({ ...allBroadcast, dismissedBy: ["t-1"] }, "t-1", "TEACHER"),
      false
    );

    // 2. Daily digest deduplication (UID, email case-insensitive, and "Active" vs "active")
    const dupUsers: User[] = [
      {
        id: "legacy-email-doc",
        uid: "adm-1",
        name: "Admin Legacy",
        email: "Admin@BugSpotter.in",
        role: "ADMIN",
        status: "Active" as any,
        authProvider: "password"
      },
      {
        id: "adm-1",
        uid: "adm-1",
        name: "Admin Canonical",
        email: "admin@bugspotter.in",
        role: "ADMIN",
        status: "active",
        authProvider: "password"
      },
      {
        id: "sa-dup-email",
        uid: "sa-dup-email",
        name: "Super Admin Duplicate",
        email: "SA@bugspotter.in",
        role: "SUPER_ADMIN",
        status: "Active" as any,
        authProvider: "password"
      },
      {
        id: "sa-1",
        uid: "sa-1",
        name: "Super Admin Canonical",
        email: "sa@bugspotter.in",
        role: "SUPER_ADMIN",
        status: "active",
        authProvider: "password"
      }
    ];
    const digestTargets = getDigestTargetUsers(dupUsers, "rule-admin-daily-digest");
    assert.equal(digestTargets.length, 2);
    assert.deepEqual(
      digestTargets.map((u) => u.id),
      ["adm-1", "sa-dup-email"]
    );

    // 3. Trainer approval decision template uses {role} and {status} instead of {batch} for status
    const tplDecision = DEFAULT_NOTIFICATION_TEMPLATES.find((t) => t.id === "tpl-teacher-decision")!;
    assert.equal(tplDecision.variables.includes("status"), true);
    assert.equal(tplDecision.variables.includes("role"), true);
    const renderedBody = renderTemplateString(tplDecision.inAppBody, {
      name: "Neha",
      role: "Trainer",
      status: "Approved",
      batch: "SDET Batch A, Java Batch B"
    });
    assert.ok(renderedBody.includes("Trainer account status is now Approved"));
    assert.ok(renderedBody.includes("SDET Batch A, Java Batch B"));

    // 4. Merging rules preserves all defaults even when Firestore has only 1 persisted rule
    const mergedRules = mergeNotificationRulesWithDefaults([
      { ...DEFAULT_NOTIFICATION_RULES[0], enabled: false }
    ]);
    assert.equal(mergedRules.length, DEFAULT_NOTIFICATION_RULES.length);
    assert.equal(mergedRules[0].enabled, false);
    const mergedTemplates = mergeNotificationTemplatesWithDefaults([DEFAULT_NOTIFICATION_TEMPLATES[0]]);
    assert.equal(mergedTemplates.length, DEFAULT_NOTIFICATION_TEMPLATES.length);

    // 5. Test Dispatch marks disabled emailProvider / smsProvider as skipped (dry-run)
    const dryRunRes = resolveChannelsForDispatch({
      rule: DEFAULT_NOTIFICATION_RULES[0],
      priority: "high",
      recipientEmail: "trainer@bugspotter.in",
      recipientPhone: "9820411223",
      settings: {
        emailAlertsEnabled: true,
        emailProvider: "disabled",
        smsAlertsEnabled: true,
        smsProvider: "disabled"
      },
      now: new Date("2026-04-10T05:00:00.000Z")
    });
    assert.deepEqual(dryRunRes.dispatchNow, ["in_app"]);
    assert.equal(
      dryRunRes.skipped.some((s) => s.channel === "email" && s.reason.includes("skipped (dry-run)")),
      true
    );
    assert.equal(
      dryRunRes.skipped.some((s) => s.channel === "sms" && s.reason.includes("skipped (dry-run)")),
      true
    );

    // 6. Action link formatting prevents "Open Open"
    assert.equal(formatNotificationLinkLabel({ tab: "dashboard", label: "Open Portal" }), "Open Portal");
    assert.equal(formatNotificationLinkLabel({ tab: "students", label: "Students" }), "Open Students");

    // 7. Provider formatting never falls back failed SMS to "in_app"
    assert.equal(formatDeliveryLogProvider({ channel: "sms", provider: "" }, null), "sms (disabled)");
    assert.equal(
      formatDeliveryLogProvider({ channel: "sms", provider: "in_app" }, { smsProvider: "msg91" }),
      "msg91"
    );
  });
});


