import React from "react";
import {
  TrendingUp,
  Wallet,
  Users,
  AlertTriangle,
  CheckCircle,
  TrendingDown,
  ArrowUpRight,
  Activity,
  FileCheck,
  Clock,
  ShieldCheck,
  Eye,
  FolderCheck
} from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell
} from "recharts";
import SafeChartContainer from "./SafeChartContainer";
import { Course, Batch, Student, Expense, FeePayment, User } from "../types";
import {
  addPaise,
  formatINRFromPaise,
  paiseToChartRupees,
  safePaise,
  subPaise,
  toPaise
} from "../utils/money";
import { useIsDarkMode } from "../utils/useIsDarkMode";
import { canCreateRecords, ROLE_META } from "../utils/rbac";

interface DashboardOverviewProps {
  currentUser?: User | null;
  courses: Course[];
  batches: Batch[];
  students: Student[];
  expenses: Expense[];
  payments: FeePayment[];
  onTriggerReminders: () => void;
  reminderStatus: string;
}

export default function DashboardOverview({
  currentUser,
  courses,
  batches,
  students,
  expenses,
  payments,
  onTriggerReminders,
  reminderStatus
}: DashboardOverviewProps) {
  const isDark = useIsDarkMode();
  const canScanOverdues = canCreateRecords(currentUser?.role);
  const currentUid = currentUser?.uid || currentUser?.id || "";
  const ownCounts = React.useMemo(
    () => ({
      students: students.filter((s) => s.createdByUid === currentUid).length,
      expenses: expenses.filter((e) => e.createdByUid === currentUid).length,
      courses: courses.filter((c) => c.createdByUid === currentUid).length,
      batches: batches.filter((b) => b.createdByUid === currentUid).length
    }),
    [students, expenses, courses, batches, currentUid]
  );
  const roleMeta = currentUser ? ROLE_META[currentUser.role] : null;
  const CURRENT_DATE_STR = "2026-06-02";
  const currentDate = new Date(CURRENT_DATE_STR);

  const getDaysDiff = (d1: Date, d2: Date) => {
    return Math.floor((d1.getTime() - d2.getTime()) / (1000 * 60 * 60 * 24));
  };

  const [selectedPeriod, setSelectedPeriod] = React.useState<"today" | "week" | "month" | "year">("month");

  // Calculate dynamic aggregates per period boundaries in integer paise
  let revenueToday = 0;
  let revenueThisWeek = 0;
  let revenueThisMonth = 0;
  let revenueThisYear = 0;

  payments.forEach((p) => {
    const pDate = new Date(p.paymentDate);
    const diffDays = getDaysDiff(currentDate, pDate);
    const amtPaise = safePaise(p.amountPaid);

    if (p.paymentDate === CURRENT_DATE_STR) {
      revenueToday = addPaise(revenueToday, amtPaise);
    }
    if (diffDays >= 0 && diffDays < 7) {
      revenueThisWeek = addPaise(revenueThisWeek, amtPaise);
    }
    if (p.paymentDate.startsWith("2026-06")) {
      revenueThisMonth = addPaise(revenueThisMonth, amtPaise);
    }
    if (p.paymentDate.startsWith("2026")) {
      revenueThisYear = addPaise(revenueThisYear, amtPaise);
    }
  });

  let expensesToday = 0;
  let expensesThisWeek = 0;
  let expensesThisMonth = 0;
  let expensesThisYear = 0;

  expenses.forEach((e) => {
    const eDate = new Date(e.date);
    const diffDays = getDaysDiff(currentDate, eDate);
    const amtPaise = safePaise(e.amount);

    if (e.date === CURRENT_DATE_STR) {
      expensesToday = addPaise(expensesToday, amtPaise);
    }
    if (diffDays >= 0 && diffDays < 7) {
      expensesThisWeek = addPaise(expensesThisWeek, amtPaise);
    }
    if (e.date.startsWith("2026-06")) {
      expensesThisMonth = addPaise(expensesThisMonth, amtPaise);
    }
    if (e.date.startsWith("2026")) {
      expensesThisYear = addPaise(expensesThisYear, amtPaise);
    }
  });

  const activeRevenue =
    selectedPeriod === "today"
      ? revenueToday
      : selectedPeriod === "week"
      ? revenueThisWeek
      : selectedPeriod === "month"
      ? revenueThisMonth
      : revenueThisYear;

  const activeExpense =
    selectedPeriod === "today"
      ? expensesToday
      : selectedPeriod === "week"
      ? expensesThisWeek
      : selectedPeriod === "month"
      ? expensesThisMonth
      : expensesThisYear;

  const activeNetProfit = subPaise(activeRevenue, activeExpense);

  // Student metrics tracking fields
  const totalStudents = students.length;
  const activeStudents = students.filter((s) => s.status === "Active").length;
  const completedStudents = students.filter((s) => s.status === "Completed").length;
  const droppedStudents = students.filter((s) => s.status?.toLowerCase() === "dropout").length;

  let paidStudentsCount = 0;
  let pendingStudentsCount = 0;
  let overdueStudentsCount = 0;
  let installmentsDueTodayCount = 0;

  let aggregateOutstanding = 0;
  let overdueValue = 0;

  students.forEach((student) => {
    let hasOverdue = false;
    let hasPending = false;
    let totalPaid = 0;

    student.installments?.forEach((inst) => {
      const instPaise = safePaise(inst.amount);
      if (inst.status === "Paid") {
        totalPaid = addPaise(totalPaid, instPaise);
      } else {
        if (inst.status === "Overdue") {
          hasOverdue = true;
          overdueValue = addPaise(overdueValue, instPaise);
        } else if (inst.status === "Pending") {
          hasPending = true;
        }

        if (inst.dueDate === CURRENT_DATE_STR) {
          installmentsDueTodayCount++;
        }
      }
    });

    const studentNetPaise = safePaise(student.netPayable);
    aggregateOutstanding = addPaise(aggregateOutstanding, Math.max(0, subPaise(studentNetPaise, totalPaid)));

    const hasClearedAll = totalPaid >= studentNetPaise;
    if (hasClearedAll) {
      paidStudentsCount++;
    } else if (hasOverdue) {
      overdueStudentsCount++;
    } else if (hasPending) {
      pendingStudentsCount++;
    }
  });

  // Payment channel metrics (integer paise)
  const paymentMetrics = React.useMemo(() => {
    let cashSum = 0,
      cashCount = 0;
    let upiSum = 0,
      upiCount = 0;
    let bankSum = 0,
      bankCount = 0;
    let cardSum = 0,
      cardCount = 0;
    let chequeSum = 0,
      chequeCount = 0;

    payments.forEach((p) => {
      const method = (p.paymentMethod || "").trim().toLowerCase();
      const amtPaise = safePaise(p.amountPaid);
      if (method === "cash") {
        cashSum = addPaise(cashSum, amtPaise);
        cashCount++;
      } else if (method === "upi") {
        upiSum = addPaise(upiSum, amtPaise);
        upiCount++;
      } else if (method === "bank transfer" || method === "bank_transfer" || method === "bank") {
        bankSum = addPaise(bankSum, amtPaise);
        bankCount++;
      } else if (method === "card") {
        cardSum = addPaise(cardSum, amtPaise);
        cardCount++;
      } else if (method === "cheque") {
        chequeSum = addPaise(chequeSum, amtPaise);
        chequeCount++;
      }
    });

    return {
      totalTransactions: payments.length,
      cash: { sum: cashSum, count: cashCount },
      upi: { sum: upiSum, count: upiCount },
      bankTransfer: { sum: bankSum, count: bankCount },
      card: { sum: cardSum, count: cardCount },
      cheque: { sum: chequeSum, count: chequeCount }
    };
  }, [payments]);

  // Chart 1: Revenue Trend
  const revenueTrendData = React.useMemo(() => {
    const map: Record<string, number> = {};
    payments.forEach((p) => {
      map[p.paymentDate] = addPaise(map[p.paymentDate] || 0, safePaise(p.amountPaid));
    });

    const sortedDates = Object.keys(map).sort();
    if (sortedDates.length === 0) {
      return [{ name: "No Data", RevenueCollected: 0 }];
    }

    return sortedDates.map((date) => {
      const parts = date.split("-");
      const shortLabel = parts.length === 3 ? `${parts[1]}/${parts[2]}` : date;
      return {
        date,
        name: shortLabel,
        RevenueCollected: paiseToChartRupees(map[date])
      };
    });
  }, [payments]);

  // Chart 2: Monthly Revenue Graph
  const monthlyRevenueData = React.useMemo(() => {
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const map: Record<string, number> = {};

    payments.forEach((p) => {
      const parts = p.paymentDate.split("-");
      if (parts.length >= 2) {
        const mIdx = parseInt(parts[1], 10) - 1;
        const key = `${months[mIdx]} ${parts[0]}`;
        map[key] = addPaise(map[key] || 0, safePaise(p.amountPaid));
      }
    });

    const defaultKeys = ["Apr 2026", "May 2026", "Jun 2026"];
    defaultKeys.forEach((k) => {
      if (map[k] === undefined) map[k] = 0;
    });

    return Object.entries(map).map(([month, revPaise]) => ({
      month,
      MonthlyRevenue: paiseToChartRupees(revPaise)
    }));
  }, [payments]);

  // Chart 3: Expense Category Pie
  const expenseCategories = React.useMemo(() => {
    const map: Record<string, number> = {};
    expenses.forEach((e) => {
      map[e.category] = addPaise(map[e.category] || 0, safePaise(e.amount));
    });
    return Object.entries(map).map(([key, paiseVal]) => ({
      name: key,
      value: paiseToChartRupees(paiseVal),
      paise: paiseVal
    }));
  }, [expenses]);

  const totalExpensesBudgetPaise = React.useMemo(() => {
    return expenseCategories.reduce((acc, c) => addPaise(acc, c.paise), 0);
  }, [expenseCategories]);

  // Chart 4: Course Revenue Bar Chart
  const courseRevenueData = React.useMemo(() => {
    const map: Record<string, number> = {};
    courses.forEach((c) => {
      map[c.name] = 0;
    });
    payments.forEach((p) => {
      if (p.courseName) {
        map[p.courseName] = addPaise(map[p.courseName] || 0, safePaise(p.amountPaid));
      }
    });
    return Object.entries(map).map(([course, revPaise]) => ({
      courseName: course.length > 20 ? `${course.substring(0, 20)}...` : course,
      Revenue: paiseToChartRupees(revPaise)
    }));
  }, [payments, courses]);

  // Chart 5: Payment Method Breakdown
  const paymentMethodBreakdown = React.useMemo(() => {
    const map: Record<string, number> = {
      Cash: 0,
      UPI: 0,
      "Bank Transfer": 0,
      Card: 0,
      Cheque: 0
    };
    payments.forEach((p) => {
      const method = (p.paymentMethod || "Cash").trim();
      const amtPaise = safePaise(p.amountPaid);
      if (map[method] !== undefined) {
        map[method] = addPaise(map[method], amtPaise);
      } else {
        const lower = method.toLowerCase();
        if (lower.includes("cash")) map["Cash"] = addPaise(map["Cash"], amtPaise);
        else if (lower.includes("upi")) map["UPI"] = addPaise(map["UPI"], amtPaise);
        else if (lower.includes("bank") || lower.includes("transfer"))
          map["Bank Transfer"] = addPaise(map["Bank Transfer"], amtPaise);
        else if (lower.includes("card")) map["Card"] = addPaise(map["Card"], amtPaise);
        else if (lower.includes("cheque")) map["Cheque"] = addPaise(map["Cheque"], amtPaise);
      }
    });
    return Object.entries(map)
      .filter(([_, paiseVal]) => paiseVal > 0)
      .map(([name, paiseVal]) => ({
        name,
        value: paiseToChartRupees(paiseVal),
        paise: paiseVal
      }));
  }, [payments]);

  // Chart 6: Outstanding Dues Graph
  const courseOutstandingDuesData = React.useMemo(() => {
    const map: Record<string, number> = {};
    courses.forEach((c) => {
      map[c.name] = 0;
    });
    students.forEach((s) => {
      const matchedCourse = courses.find((c) => c.id === s.courseId);
      if (matchedCourse) {
        const paidSumPaise =
          s.installments
            ?.filter((inst) => inst.status === "Paid")
            ?.reduce((acc, inst) => addPaise(acc, inst.amount), 0) || 0;
        const outstandingPaise = Math.max(0, subPaise(safePaise(s.netPayable), paidSumPaise));
        map[matchedCourse.name] = addPaise(map[matchedCourse.name] || 0, outstandingPaise);
      }
    });
    return Object.entries(map).map(([course, outPaise]) => ({
      courseName: course.length > 20 ? `${course.substring(0, 20)}...` : course,
      Outstanding: paiseToChartRupees(outPaise)
    }));
  }, [students, courses]);

  // Palette colors aligned with theme tokens (indigo, mint/cyan, amber, rose)
  const COLORS = isDark
    ? ["#8B5CF6", "#22D3EE", "#F59E0B", "#F43F5E", "#6366F1", "#34D399"]
    : ["#3730A3", "#34D399", "#F59E0B", "#F43F5E", "#6366F1", "#10B981"];

  const chartPalette = isDark
    ? {
        primary: "#8B5CF6",
        indigo: "#6366F1",
        mint: "#22D3EE",
        amber: "#F59E0B",
        rose: "#F43F5E",
        grid: "#334155",
        axis: "#94A3B8",
        tooltipBg: "#1E293B",
        tooltipBorder: "#334155",
        tooltipText: "#F1F5F9"
      }
    : {
        primary: "#3730A3",
        indigo: "#6366F1",
        mint: "#34D399",
        amber: "#F59E0B",
        rose: "#F43F5E",
        grid: "#E5E3F5",
        axis: "#6B7280",
        tooltipBg: "#FFFFFF",
        tooltipBorder: "#E5E3F5",
        tooltipText: "#1E1B4B"
      };

  const tooltipStyle: React.CSSProperties = {
    backgroundColor: chartPalette.tooltipBg,
    borderColor: chartPalette.tooltipBorder,
    borderRadius: "12px",
    color: chartPalette.tooltipText,
    boxShadow: "0 10px 25px rgba(15, 23, 42, 0.14)",
    fontSize: "12px"
  };

  const formatChartTooltip = (val: any) => {
    try {
      return formatINRFromPaise(toPaise(Number(val || 0)));
    } catch {
      return `₹${Number(val || 0).toLocaleString()}`;
    }
  };

  return (
    <div id="dashboard-overview" className="space-y-8">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h2 className="text-2xl font-bold text-erp-ink tracking-tight">
            Enterprise Financial &amp; Admission Analytics
          </h2>
          <p className="text-erp-muted text-sm mt-0.5">Real-time institute operations with time-based filters.</p>
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <div className="bg-[var(--erp-bg-subtle)] p-1 rounded-[10px] flex items-center border border-erp-border">
            {(["today", "week", "month", "year"] as const).map((p) => (
              <button
                key={p}
                onClick={() => setSelectedPeriod(p)}
                className={`px-3 py-1.5 text-xs font-semibold capitalize rounded-[8px] transition-all whitespace-nowrap ${
                  selectedPeriod === p
                    ? "bg-erp-card text-erp-ink shadow-xs"
                    : "text-erp-muted hover:text-erp-ink"
                }`}
              >
                {p}
              </button>
            ))}
          </div>

          {canScanOverdues && (
            <button
              onClick={onTriggerReminders}
              className="erp-btn inline-flex items-center gap-1.5 px-3.5 py-2 border border-[var(--erp-warning-border)] bg-[var(--erp-warning-soft)] hover:brightness-95 text-[var(--erp-warning-ink)] text-xs font-semibold whitespace-nowrap shrink-0"
            >
              <AlertTriangle className="w-3.5 h-3.5 text-[var(--erp-warning)] shrink-0" />
              <span>Scan Overdues</span>
            </button>
          )}
          <div className="erp-subcard text-erp-muted px-3 py-2 text-xs font-mono flex items-center gap-2 whitespace-nowrap shrink-0">
            <span className="w-2 h-2 rounded-full bg-erp-accent shrink-0"></span>
            ACTIVE CONSOLIDATION • {CURRENT_DATE_STR}
          </div>
        </div>
      </div>

      {/* Role-Specific Dashboard Banner */}
      {currentUser && roleMeta && (
        <div className="erp-card p-5 flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 border-l-4 border-l-[var(--erp-primary)]">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase tracking-wider ${roleMeta.badgeClasses}`}
              >
                <ShieldCheck className="w-3 h-3" />
                {roleMeta.label}
              </span>
              <h3 className="text-sm font-bold text-erp-ink">
                {currentUser.role === "SUPER_ADMIN" && "System Governance & Full Institute Oversight"}
                {currentUser.role === "ADMIN" && "Campus Operations & Student Directory Oversight"}
                {currentUser.role === "CONTRIBUTOR" && "Contributor Workspace — My Submitted Records"}
                {currentUser.role === "READ_ONLY_MANAGEMENT" && "Executive Management Read-Only Briefing"}
              </h3>
            </div>
            <p className="text-xs text-erp-muted">{roleMeta.summary}</p>
          </div>

          {currentUser.role === "CONTRIBUTOR" && (
            <div className="flex flex-wrap gap-2 text-[11px] font-semibold">
              <span className="erp-subcard px-3 py-1.5 inline-flex items-center gap-1.5 text-erp-ink tabular-nums">
                <FolderCheck className="w-3.5 h-3.5 text-[var(--erp-success)]" />
                My Students: {ownCounts.students}
              </span>
              <span className="erp-subcard px-3 py-1.5 inline-flex items-center gap-1.5 text-erp-ink tabular-nums">
                <FolderCheck className="w-3.5 h-3.5 text-erp-primary" />
                My Expenses: {ownCounts.expenses}
              </span>
              <span className="erp-subcard px-3 py-1.5 inline-flex items-center gap-1.5 text-erp-ink tabular-nums">
                My Courses/Batches: {ownCounts.courses + ownCounts.batches}
              </span>
            </div>
          )}

          {currentUser.role === "READ_ONLY_MANAGEMENT" && (
            <div className="erp-subcard px-3.5 py-2 text-xs text-erp-muted inline-flex items-center gap-2 shrink-0">
              <Eye className="w-4 h-4 text-erp-accent" />
              <span>View-only executive mode (create, edit &amp; delete actions disabled)</span>
            </div>
          )}
        </div>
      )}

      {reminderStatus && (
        <div className="bg-[var(--erp-success-soft)] border border-[var(--erp-success-border)] text-[var(--erp-success-ink)] p-3.5 rounded-[12px] text-sm flex items-center gap-2 font-medium">
          <CheckCircle className="w-4 h-4 text-[var(--erp-success)] shrink-0" />
          <span>{reminderStatus}</span>
        </div>
      )}

      {/* KPI Stats Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="erp-kpi-card p-5 flex items-start justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <span className="text-xs text-erp-muted uppercase font-semibold tracking-wider block">
              Revenue ({selectedPeriod})
            </span>
            <div className="text-2xl font-extrabold text-erp-ink tabular-nums tracking-tight">
              {formatINRFromPaise(activeRevenue)}
            </div>
            <div className="inline-flex items-center gap-1 text-xs text-[var(--erp-success-ink)] font-semibold">
              <ArrowUpRight className="w-3.5 h-3.5 text-[var(--erp-success)] shrink-0" />
              <span>Real-time admissions yield</span>
            </div>
          </div>
          <div className="p-3 bg-[var(--erp-primary-soft)] text-erp-primary rounded-[12px] shrink-0">
            <Wallet className="w-5 h-5" />
          </div>
        </div>

        <div className="erp-kpi-card p-5 flex items-start justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <span className="text-xs text-erp-muted uppercase font-semibold tracking-wider block">
              Expenses ({selectedPeriod})
            </span>
            <div className="text-2xl font-extrabold text-erp-ink tabular-nums tracking-tight">
              {formatINRFromPaise(activeExpense)}
            </div>
            <div className="inline-flex items-center gap-1 text-xs text-[var(--erp-danger-ink)] font-semibold">
              <TrendingDown className="w-3.5 h-3.5 text-[var(--erp-danger)] shrink-0" />
              <span>Operational disbursements</span>
            </div>
          </div>
          <div className="p-3 bg-[var(--erp-danger-soft)] text-[var(--erp-danger)] rounded-[12px] shrink-0">
            <TrendingDown className="w-5 h-5" />
          </div>
        </div>

        <div className="erp-kpi-card p-5 flex items-start justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <span className="text-xs text-erp-muted uppercase font-semibold tracking-wider block">
              Net Profit ({selectedPeriod})
            </span>
            <div
              className={`text-2xl font-extrabold tabular-nums tracking-tight ${
                activeNetProfit >= 0 ? "text-[var(--erp-success-ink)]" : "text-[var(--erp-danger-ink)]"
              }`}
            >
              {formatINRFromPaise(activeNetProfit)}
            </div>
            <div className="inline-flex items-center gap-1 text-xs text-erp-muted font-medium">
              <Activity className="w-3.5 h-3.5 text-erp-primary shrink-0" />
              <span>Tax &amp; overheads margin</span>
            </div>
          </div>
          <div
            className={`p-3 rounded-[12px] shrink-0 ${
              activeNetProfit >= 0
                ? "bg-[var(--erp-accent-soft)] text-[var(--erp-accent-ink)]"
                : "bg-[var(--erp-danger-soft)] text-[var(--erp-danger)]"
            }`}
          >
            <TrendingUp className="w-5 h-5" />
          </div>
        </div>

        <div className="erp-kpi-card p-5 flex items-start justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <span className="text-xs text-erp-muted uppercase font-semibold tracking-wider block">
              Outstanding Accounts
            </span>
            <div className="text-2xl font-extrabold text-erp-ink tabular-nums tracking-tight">
              {formatINRFromPaise(aggregateOutstanding)}
            </div>
            <div className="inline-flex items-center gap-1.5 text-xs text-[var(--erp-warning-ink)] font-semibold">
              <span className="inline-block w-1.5 h-1.5 rounded-full bg-[var(--erp-warning)] shrink-0"></span>
              <span>{formatINRFromPaise(overdueValue)} defaults registered</span>
            </div>
          </div>
          <div className="p-3 bg-[var(--erp-warning-soft)] text-[var(--erp-warning)] rounded-[12px] shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* LIVE ENROLLMENT & FEE STATUS METRICS */}
      <div className="space-y-3">
        <h3 className="text-xs font-bold text-erp-muted uppercase tracking-wider">
          Live Enrollment &amp; Fee Status Metrics
        </h3>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="erp-kpi-card p-4 flex items-center gap-3.5">
            <div className="p-2.5 bg-[var(--erp-bg-subtle)] text-erp-ink rounded-[10px] shrink-0">
              <Users className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-erp-muted text-[10px] font-bold uppercase tracking-wider">Total Registered</div>
              <div className="text-base font-bold text-erp-ink tabular-nums">{totalStudents} Students</div>
            </div>
          </div>

          <div className="erp-kpi-card p-4 flex items-center gap-3.5">
            <div className="p-2.5 bg-[var(--erp-primary-soft)] text-erp-primary rounded-[10px] shrink-0">
              <Activity className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-erp-muted text-[10px] font-bold uppercase tracking-wider">Active Cohort</div>
              <div className="text-base font-bold text-erp-ink tabular-nums">{activeStudents} Trainees</div>
            </div>
          </div>

          <div className="erp-kpi-card p-4 flex items-center gap-3.5">
            <div className="p-2.5 bg-[var(--erp-success-soft)] text-[var(--erp-success)] rounded-[10px] shrink-0">
              <CheckCircle className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-erp-muted text-[10px] font-bold uppercase tracking-wider">Graduate Certs</div>
              <div className="text-base font-bold text-erp-ink tabular-nums">{completedStudents} Completed</div>
            </div>
          </div>

          <div className="erp-kpi-card p-4 flex items-center gap-3.5">
            <div className="p-2.5 bg-[var(--erp-danger-soft)] text-[var(--erp-danger)] rounded-[10px] shrink-0">
              <TrendingDown className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-erp-muted text-[10px] font-bold uppercase tracking-wider">Drop-Outs</div>
              <div className="text-base font-bold text-erp-ink tabular-nums">{droppedStudents} Session Drops</div>
            </div>
          </div>

          <div className="erp-kpi-card p-4 flex items-center gap-3.5">
            <div className="p-2.5 bg-[var(--erp-accent-soft)] text-[var(--erp-accent-ink)] rounded-[10px] shrink-0">
              <FileCheck className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-erp-muted text-[10px] font-bold uppercase tracking-wider">Fully Paid Users</div>
              <div className="text-base font-bold text-[var(--erp-success-ink)] tabular-nums">
                {paidStudentsCount} Active Cleared
              </div>
            </div>
          </div>

          <div className="erp-kpi-card p-4 flex items-center gap-3.5">
            <div className="p-2.5 bg-[var(--erp-primary-soft)] text-erp-primary rounded-[10px] shrink-0">
              <Wallet className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-erp-muted text-[10px] font-bold uppercase tracking-wider">Active Pending</div>
              <div className="text-base font-bold text-erp-ink tabular-nums">{pendingStudentsCount} On Milestone</div>
            </div>
          </div>

          <div className="erp-kpi-card p-4 flex items-center gap-3.5 relative">
            <div className="p-2.5 bg-[var(--erp-warning-soft)] text-[var(--erp-warning)] rounded-[10px] shrink-0">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-erp-muted text-[10px] font-bold uppercase tracking-wider">Overdue default</div>
              <div className="text-base font-bold text-[var(--erp-warning-ink)] tabular-nums">
                {overdueStudentsCount} Overdue
              </div>
            </div>
          </div>

          <div
            className={`erp-kpi-card p-4 flex items-center gap-3.5 ${
              installmentsDueTodayCount > 0
                ? "border-[var(--erp-danger-border)] bg-[var(--erp-danger-soft)] text-[var(--erp-danger-ink)]"
                : ""
            }`}
          >
            <div
              className={`p-2.5 rounded-[10px] shrink-0 ${
                installmentsDueTodayCount > 0
                  ? "bg-[var(--erp-danger-soft)] text-[var(--erp-danger)] border border-[var(--erp-danger-border)]"
                  : "bg-[var(--erp-bg-subtle)] text-erp-muted"
              }`}
            >
              <Clock className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-wider opacity-80">
                Due Today ({CURRENT_DATE_STR})
              </div>
              <div className="text-base font-bold tabular-nums">{installmentsDueTodayCount} Installments</div>
            </div>
          </div>
        </div>
      </div>

      {/* PAYMENT CHANNEL METRICS */}
      <div className="space-y-3">
        <h3 className="text-xs font-bold text-erp-muted uppercase tracking-wider">
          Payment Channel Metrics &amp; Transaction Volumes
        </h3>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
          <div className="erp-kpi-card p-4 flex flex-col justify-between">
            <span className="text-erp-muted text-[10px] font-bold uppercase tracking-wider">Total Actions</span>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="text-xl font-bold text-erp-ink tabular-nums">
                {paymentMetrics.totalTransactions} Txns
              </span>
            </div>
            <span className="text-[10px] text-erp-muted mt-1 block">Consolidated volume</span>
          </div>

          <div className="erp-kpi-card p-4 flex flex-col justify-between">
            <span className="text-erp-muted text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[var(--erp-success)]"></span> Cash
            </span>
            <div className="mt-2 flex flex-col">
              <span className="text-lg font-bold text-erp-ink tabular-nums">
                {formatINRFromPaise(paymentMetrics.cash.sum)}
              </span>
              <span className="text-[10px] text-erp-muted font-mono">{paymentMetrics.cash.count} payments</span>
            </div>
          </div>

          <div className="erp-kpi-card p-4 flex flex-col justify-between">
            <span className="text-erp-muted text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-erp-accent"></span> UPI
            </span>
            <div className="mt-2 flex flex-col">
              <span className="text-lg font-bold text-erp-ink tabular-nums">
                {formatINRFromPaise(paymentMetrics.upi.sum)}
              </span>
              <span className="text-[10px] text-erp-muted font-mono">{paymentMetrics.upi.count} payments</span>
            </div>
          </div>

          <div className="erp-kpi-card p-4 flex flex-col justify-between">
            <span className="text-erp-muted text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-erp-primary"></span> Bank Trf
            </span>
            <div className="mt-2 flex flex-col">
              <span className="text-lg font-bold text-erp-ink tabular-nums">
                {formatINRFromPaise(paymentMetrics.bankTransfer.sum)}
              </span>
              <span className="text-[10px] text-erp-muted font-mono">
                {paymentMetrics.bankTransfer.count} payments
              </span>
            </div>
          </div>

          <div className="erp-kpi-card p-4 flex flex-col justify-between">
            <span className="text-erp-muted text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[var(--erp-warning)]"></span> Card Swipe
            </span>
            <div className="mt-2 flex flex-col">
              <span className="text-lg font-bold text-erp-ink tabular-nums">
                {formatINRFromPaise(paymentMetrics.card.sum)}
              </span>
              <span className="text-[10px] text-erp-muted font-mono">{paymentMetrics.card.count} payments</span>
            </div>
          </div>

          <div className="erp-kpi-card p-4 flex flex-col justify-between">
            <span className="text-erp-muted text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[var(--erp-danger)]"></span> Cheques
            </span>
            <div className="mt-2 flex flex-col">
              <span className="text-lg font-bold text-erp-ink tabular-nums">
                {formatINRFromPaise(paymentMetrics.cheque.sum)}
              </span>
              <span className="text-[10px] text-erp-muted font-mono">{paymentMetrics.cheque.count} payments</span>
            </div>
          </div>
        </div>
      </div>

      {/* SIX INTERACTIVE ANALYTICS CHARTS GRID */}
      <div className="space-y-4">
        <h3 className="text-xs font-bold text-erp-muted uppercase tracking-wider">
          Dynamic Interactive Decision Support Systems
        </h3>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 min-w-0 erp-card p-6 flex flex-col justify-between">
            <div className="mb-4">
              <h3 className="font-bold text-erp-ink text-base">Revenue Collected Trend</h3>
              <p className="text-xs text-erp-muted">Chronological tuition income cash timeline patterns.</p>
            </div>
            <SafeChartContainer className="h-64" minHeight={256}>
              <AreaChart data={revenueTrendData} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                <defs>
                  <linearGradient id="revenueTrendGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={chartPalette.mint} stopOpacity={0.28} />
                    <stop offset="95%" stopColor={chartPalette.mint} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={chartPalette.grid} />
                <XAxis dataKey="name" stroke={chartPalette.axis} fontSize={11} tickLine={false} />
                <YAxis stroke={chartPalette.axis} fontSize={11} tickLine={false} />
                <Tooltip
                  contentStyle={tooltipStyle}
                  itemStyle={{ color: chartPalette.tooltipText }}
                  labelStyle={{ color: chartPalette.axis, fontWeight: 600 }}
                  formatter={(value: any) => [formatChartTooltip(value), "Revenue Collected"]}
                />
                <Area
                  type="monotone"
                  dataKey="RevenueCollected"
                  stroke={chartPalette.mint}
                  strokeWidth={2.5}
                  fillOpacity={1}
                  fill="url(#revenueTrendGrad)"
                />
              </AreaChart>
            </SafeChartContainer>
          </div>

          <div className="lg:col-span-4 min-w-0 erp-card p-6 flex flex-col justify-between">
            <div>
              <h3 className="font-bold text-erp-ink text-base">Payment Method Proportions</h3>
              <p className="text-xs text-erp-muted mb-2">Breakdown of gross collection share by pathway.</p>
            </div>
            {paymentMethodBreakdown.length > 0 ? (
              <div className="h-44 w-full min-w-0 flex items-center justify-center relative">
                <SafeChartContainer className="h-44" minHeight={176}>
                  <PieChart>
                    <Pie
                      data={paymentMethodBreakdown}
                      cx="50%"
                      cy="50%"
                      innerRadius={45}
                      outerRadius={65}
                      paddingAngle={4}
                      dataKey="value"
                    >
                      {paymentMethodBreakdown.map((_, index) => (
                        <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={tooltipStyle}
                      itemStyle={{ color: chartPalette.tooltipText }}
                      formatter={(value: any) => [formatChartTooltip(value)]}
                    />
                  </PieChart>
                </SafeChartContainer>
                <div className="absolute text-center bg-transparent pointer-events-none">
                  <span className="text-erp-muted text-[9px] block uppercase">Collected share</span>
                  <span className="text-erp-ink font-bold text-xs">By Method</span>
                </div>
              </div>
            ) : (
              <p className="text-center text-xs text-erp-muted py-10 erp-subcard">
                No payments recorded to partition.
              </p>
            )}
            <div className="max-h-24 overflow-y-auto pr-1 space-y-1.5 text-[11px] mt-2">
              {paymentMethodBreakdown.map((item, index) => (
                <div key={item.name} className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 font-medium text-erp-muted">
                    <span
                      className="w-2 h-2 rounded-full inline-block shrink-0"
                      style={{ backgroundColor: COLORS[index % COLORS.length] }}
                    ></span>
                    <span>{item.name}</span>
                  </div>
                  <span className="text-erp-ink font-semibold font-mono tabular-nums">
                    {formatINRFromPaise(item.paise)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-6 min-w-0 erp-card p-6 flex flex-col justify-between">
            <div>
              <h3 className="font-bold text-erp-ink text-base">Monthly Revenue comparison</h3>
              <p className="text-xs text-erp-muted mb-4">Total gross fee aggregates per calendar month.</p>
            </div>
            <SafeChartContainer className="h-56" minHeight={224}>
              <BarChart data={monthlyRevenueData} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={chartPalette.grid} />
                <XAxis dataKey="month" stroke={chartPalette.axis} fontSize={11} tickLine={false} />
                <YAxis stroke={chartPalette.axis} fontSize={11} tickLine={false} />
                <Tooltip
                  contentStyle={tooltipStyle}
                  itemStyle={{ color: chartPalette.tooltipText }}
                  labelStyle={{ color: chartPalette.axis, fontWeight: 600 }}
                  formatter={(value: any) => [formatChartTooltip(value), "Monthly Net"]}
                />
                <Bar dataKey="MonthlyRevenue" fill={chartPalette.primary} radius={[6, 6, 0, 0]} barSize={30} />
              </BarChart>
            </SafeChartContainer>
          </div>

          <div className="lg:col-span-6 min-w-0 erp-card p-6 flex flex-col justify-between">
            <div>
              <h3 className="font-bold text-erp-ink text-base">Revenue of Enrolled Courses</h3>
              <p className="text-xs text-erp-muted mb-4">Tuition gross cash generated grouped by pathway category.</p>
            </div>
            <SafeChartContainer className="h-56" minHeight={224}>
              <BarChart data={courseRevenueData} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={chartPalette.grid} />
                <XAxis dataKey="courseName" stroke={chartPalette.axis} fontSize={10} tickLine={false} />
                <YAxis stroke={chartPalette.axis} fontSize={11} tickLine={false} />
                <Tooltip
                  contentStyle={tooltipStyle}
                  itemStyle={{ color: chartPalette.tooltipText }}
                  labelStyle={{ color: chartPalette.axis, fontWeight: 600 }}
                  formatter={(value: any) => [formatChartTooltip(value), "Tuition Received"]}
                />
                <Bar dataKey="Revenue" fill={chartPalette.indigo} radius={[6, 6, 0, 0]} barSize={25} />
              </BarChart>
            </SafeChartContainer>
          </div>

          <div className="lg:col-span-4 min-w-0 erp-card p-6 flex flex-col justify-between">
            <div>
              <h3 className="font-bold text-erp-ink text-base">Expense Distribution</h3>
              <p className="text-xs text-erp-muted mb-4">Splits of operational disbursements type.</p>
            </div>
            {expenseCategories.length > 0 ? (
              <div className="h-44 w-full min-w-0 flex items-center justify-center relative">
                <SafeChartContainer className="h-44" minHeight={176}>
                  <PieChart>
                    <Pie
                      data={expenseCategories}
                      cx="50%"
                      cy="50%"
                      innerRadius={45}
                      outerRadius={65}
                      paddingAngle={3}
                      dataKey="value"
                    >
                      {expenseCategories.map((_, index) => (
                        <Cell key={`cell-${index}`} fill={COLORS[(index + 2) % COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={tooltipStyle}
                      itemStyle={{ color: chartPalette.tooltipText }}
                      formatter={(value: any) => [formatChartTooltip(value)]}
                    />
                  </PieChart>
                </SafeChartContainer>
                <div className="absolute text-center bg-transparent pointer-events-none">
                  <span className="text-erp-muted text-[10px] block font-medium uppercase">Budget Total</span>
                  <span className="text-erp-ink font-bold text-xs tabular-nums">
                    {formatINRFromPaise(totalExpensesBudgetPaise)}
                  </span>
                </div>
              </div>
            ) : (
              <p className="text-center text-xs text-erp-muted py-10 erp-subcard">No active expense registers found.</p>
            )}
            <div className="max-h-24 overflow-y-auto pr-1 space-y-1.5 mt-2 text-[11px]">
              {expenseCategories.map((item, index) => (
                <div key={item.name} className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 font-medium text-erp-muted">
                    <span
                      className="w-2 h-2 rounded-full inline-block shrink-0"
                      style={{ backgroundColor: COLORS[(index + 2) % COLORS.length] }}
                    ></span>
                    <span className="truncate max-w-[120px]">{item.name}</span>
                  </div>
                  <span className="text-erp-ink font-semibold font-mono tabular-nums">
                    {formatINRFromPaise(item.paise)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-8 min-w-0 erp-card p-6 flex flex-col justify-between">
            <div>
              <h3 className="font-bold text-erp-ink text-base">Course-wise Outstanding Dues</h3>
              <p className="text-xs mb-4 text-[var(--erp-danger-ink)] font-medium">
                ⚠️ Live uncollected tuition liabilities pending payment tranche schedules.
              </p>
            </div>
            <SafeChartContainer className="h-56" minHeight={224}>
              <BarChart data={courseOutstandingDuesData} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={chartPalette.grid} />
                <XAxis dataKey="courseName" stroke={chartPalette.axis} fontSize={10} tickLine={false} />
                <YAxis stroke={chartPalette.axis} fontSize={11} tickLine={false} />
                <Tooltip
                  contentStyle={tooltipStyle}
                  itemStyle={{ color: chartPalette.tooltipText }}
                  labelStyle={{ color: chartPalette.axis, fontWeight: 600 }}
                  formatter={(value: any) => [formatChartTooltip(value), "Outstanding Liability"]}
                />
                <Bar dataKey="Outstanding" fill={chartPalette.rose} radius={[6, 6, 0, 0]} barSize={25} />
              </BarChart>
            </SafeChartContainer>
          </div>
        </div>
      </div>
    </div>
  );
}
