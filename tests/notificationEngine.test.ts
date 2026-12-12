import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_NOTIFICATION_RULES,
  DEFAULT_NOTIFICATION_TEMPLATES,
  buildContributorChangeVariables,
  buildDedupeKey,
  buildDefaultNotificationPreferences,
  buildPayrollNotificationVariables,
  canUserReadNotification,
  classifyStudentInstallmentsForReminders,
  diffDaysIsoDate,
  findLinkedTeacherForFaculty,
  formatActorAttribution,
  getIstDateString,
  getLowAttendanceAlertThreshold,
  getPeriodKeyForDedupe,
  getSmsAllowanceStatus,
  isNotificationTargetEligible,
  isStudentEligibleForNotification,
  isWithinQuietHours,
  mergeNotificationPreferences,
  renderTemplateString,
  resolveChannelsForDispatch,
  resolveEffectiveRuleAndTemplate,
  sanitizePayrollChannelText
} from "../src/utils/notificationEngine.ts";
import type {
  Notification,
  NotificationRule,
  NotificationTemplate,
  Student,
  TeacherProfile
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
    assert.equal(canUserReadNotification(payrollNotif, "admin-1", "ADMIN"), true);
    assert.equal(canUserReadNotification(payrollNotif, "super-1", "SUPER_ADMIN"), true);

    assert.equal(
      canUserReadNotification({ ...payrollNotif, isDeleted: true }, "super-1", "SUPER_ADMIN"),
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
});
