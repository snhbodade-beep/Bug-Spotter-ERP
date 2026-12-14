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
  FolderCheck,
  Loader2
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
import { canCreateRecords, ROLE_META } from "../utils/rbac";
import { useIsDarkMode } from "../utils/useIsDarkMode";

interface DashboardOverviewProps {
  currentUser?: User | null;
  courses: Course[];
  batches: Batch[];
  students: Student[];
  expenses: Expense[];
  payments: FeePayment[];
  onTriggerReminders: () => void;
  isScanningOverdues?: boolean;
  reminderStatus: string;
}

function parseLocalYMD(dateStr: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr || "");
  if (m) {
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }
  return new Date(dateStr);
}

function wrapCourseLabelLines(label: string, maxCharsPerLine = 13, maxLines = 2): string[] {
  const clean = String(label || "").trim();
  if (!clean) return [""];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    if (!current) {
      current = word;
    } else if ((current + " " + word).length <= maxCharsPerLine) {
      current += " " + word;
    } else {
      lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) {
        break;
      }
    }
  }
  if (current && lines.length < maxLines) {
    const consumedWords = lines.join(" ").split(/\s+/).filter(Boolean).length;
    const remaining = words.slice(consumedWords).join(" ");
    lines.push(remaining || current);
  }

  return lines.slice(0, maxLines).map((line, idx) => {
    if (line.length > maxCharsPerLine) {
      return `${line.slice(0, maxCharsPerLine - 1)}…`;
    }
    if (idx === maxLines - 1 && words.length > lines.join(" ").split(/\s+/).length) {
      return line.length >= maxCharsPerLine ? `${line.slice(0, maxCharsPerLine - 1)}…` : `${line}…`;
    }
    return line;
  });
}

function WrappedCourseTick({
  x = 0,
  y = 0,
  payload,
  fill
}: {
  x?: number;
  y?: number;
  payload?: { value?: string };
  fill: string;
}) {
  const raw = String(payload?.value || "");
  const lines = wrapCourseLabelLines(raw, 13, 2);
  return (
    <g transform={`translate(${x},${y})`}>
      <title>{raw}</title>
      <text x={0} y={0} dy={11} textAnchor="middle" fill={fill} fontSize={10} fontWeight={500}>
        {lines.map((line, i) => (
          <tspan key={i} x={0} dy={i === 0 ? 0 : 12}>
            {line}
          </tspan>
        ))}
      </text>
    </g>
  );
}

export default function DashboardOverview({
  currentUser,
  courses,
  batches,
  students,
  expenses,
  payments,
  onTriggerReminders,
  isScanningOverdues = false,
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
  const roleMeta = currentUser?.role ? ROLE_META[currentUser.role] : null;

  const now = new Date();
  const CURRENT_DATE_STR = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
    now.getDate()
  ).padStart(2, "0")}`;
  const CURRENT_MONTH_PREFIX = CURRENT_DATE_STR.slice(0, 7);
  const CURRENT_YEAR_PREFIX = CURRENT_DATE_STR.slice(0, 4);
  const currentDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());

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
    const pDate = parseLocalYMD(p.paymentDate);
    const diffDays = getDaysDiff(currentDate, pDate);
    const amtPaise = safePaise(p.amountPaid);

    if (p.paymentDate === CURRENT_DATE_STR) {
      revenueToday = addPaise(revenueToday, amtPaise);
    }
    if (diffDays >= 0 && diffDays < 7) {
      revenueThisWeek = addPaise(revenueThisWeek, amtPaise);
    }
    if (p.paymentDate.startsWith(CURRENT_MONTH_PREFIX)) {
      revenueThisMonth = addPaise(revenueThisMonth, amtPaise);
    }
    if (p.paymentDate.startsWith(CURRENT_YEAR_PREFIX)) {
      revenueThisYear = addPaise(revenueThisYear, amtPaise);
    }
  });

  let expensesToday = 0;
  let expensesThisWeek = 0;
  let expensesThisMonth = 0;
  let expensesThisYear = 0;

  expenses.forEach((e) => {
    const eDate = parseLocalYMD(e.date);
    const diffDays = getDaysDiff(currentDate, eDate);
    const amtPaise = safePaise(e.amount);

    if (e.date === CURRENT_DATE_STR) {
      expensesToday = addPaise(expensesToday, amtPaise);
    }
    if (diffDays >= 0 && diffDays < 7) {
      expensesThisWeek = addPaise(expensesThisWeek, amtPaise);
    }
    if (e.date.startsWith(CURRENT_MONTH_PREFIX)) {
      expensesThisMonth = addPaise(expensesThisMonth, amtPaise);
    }
    if (e.date.startsWith(CURRENT_YEAR_PREFIX)) {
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

  // Chart 2: Monthly Revenue Graph (chronologically sorted by YYYY-MM)
  const monthlyRevenueData = React.useMemo(() => {
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const map: Record<string, number> = {};

    payments.forEach((p) => {
      const parts = (p.paymentDate || "").split("-");
      if (parts.length >= 2) {
        const yearNum = parseInt(parts[0], 10);
        const monthNum = parseInt(parts[1], 10);
        if (Number.isFinite(yearNum) && monthNum >= 1 && monthNum <= 12) {
          const sortKey = `${yearNum}-${String(monthNum).padStart(2, "0")}`;
          map[sortKey] = addPaise(map[sortKey] || 0, safePaise(p.amountPaid));
        }
      }
    });

    if (Object.keys(map).length === 0) {
      const refNow = new Date();
      for (let offset = 2; offset >= 0; offset--) {
        const d = new Date(refNow.getFullYear(), refNow.getMonth() - offset, 1);
        const sortKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
        map[sortKey] = 0;
      }
    }

    return Object.keys(map)
      .sort((a, b) => a.localeCompare(b))
      .map((sortKey) => {
        const [yr, mo] = sortKey.split("-");
        const mIdx = parseInt(mo, 10) - 1;
        return {
          sortKey,
          month: `${months[mIdx] || mo} ${yr}`,
          MonthlyRevenue: paiseToChartRupees(map[sortKey])
        };
      });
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

  // Chart 4: Course Revenue Bar Chart (preserve fullCourseName for tooltip)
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
      courseName: course,
      fullCourseName: course,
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

  // Chart 6: Outstanding Dues Graph (preserve fullCourseName for tooltip)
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
      courseName: course,
      fullCourseName: course,
      Outstanding: paiseToChartRupees(outPaise)
    }));
  }, [students, courses]);

  // Palette colors aligned with preserved dark theme and matching light theme
  const COLORS = isDark
    ? ["#22d3ee", "#fbbf24", "#2dd4bf", "#0ea5e9", "#f87171", "#38bdf8"]
    : ["#0ea5e9", "#d97706", "#0d9488", "#0284c7", "#e11d48", "#06b6d4"];

  const chartPalette = isDark
    ? {
        primary: "#22d3ee",
        indigo: "#0ea5e9",
        mint: "#2dd4bf",
        amber: "#fbbf24",
        rose: "#f87171",
        grid: "rgba(148, 163, 184, 0.12)",
        axis: "#94a3b8",
        ringTrack: "rgba(148, 163, 184, 0.22)",
        tooltipBg: "#07121f",
        tooltipBorder: "rgba(34, 211, 238, 0.26)",
        tooltipText: "#ffffff"
      }
    : {
        primary: "#0ea5e9",
        indigo: "#0284c7",
        mint: "#0d9488",
        amber: "#d97706",
        rose: "#e11d48",
        grid: "rgba(100, 116, 139, 0.16)",
        axis: "#475569",
        ringTrack: "rgba(148, 163, 184, 0.28)",
        tooltipBg: "#ffffff",
        tooltipBorder: "#cbd5e1",
        tooltipText: "#0f172a"
      };

  const tooltipStyle: React.CSSProperties = {
    backgroundColor: chartPalette.tooltipBg,
    borderColor: chartPalette.tooltipBorder,
    borderRadius: "12px",
    color: chartPalette.tooltipText,
    boxShadow: isDark
      ? "0 14px 32px rgba(2, 8, 18, 0.55)"
      : "0 10px 25px rgba(15, 23, 42, 0.12)",
    fontSize: "12px"
  };

  const formattedGreetingDate = React.useMemo(() => {
    try {
      return new Date().toLocaleDateString("en-US", {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric"
      });
    } catch {
      return CURRENT_DATE_STR;
    }
  }, [CURRENT_DATE_STR]);

  const revenueSparkPoints = React.useMemo(() => {
    const vals = revenueTrendData.map((d) => Number(d.RevenueCollected || 0));
    if (vals.length < 2) return null;
    const slice = vals.slice(-8);
    const min = Math.min(...slice);
    const max = Math.max(...slice);
    const span = Math.max(1, max - min);
    return slice
      .map((v, i) => {
        const x = Math.round((i / (slice.length - 1)) * 72);
        const y = Math.round(24 - ((v - min) / span) * 18);
        return `${x},${y}`;
      })
      .join(" ");
  }, [revenueTrendData]);

  const profitMarginPct = React.useMemo(() => {
    if (activeRevenue <= 0) return 0;
    return Math.max(0, Math.min(100, Math.round((activeNetProfit / activeRevenue) * 100)));
  }, [activeRevenue, activeNetProfit]);

  const collectionRatePct = React.useMemo(() => {
    const totalPayable = students.reduce((acc, s) => addPaise(acc, safePaise(s.netPayable)), 0);
    if (totalPayable <= 0) return 0;
    const collected = Math.max(0, subPaise(totalPayable, aggregateOutstanding));
    return Math.max(0, Math.min(100, Math.round((collected / totalPayable) * 100)));
  }, [students, aggregateOutstanding]);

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
          <h2 className="text-2xl font-semibold text-erp-ink tracking-tight">
            Welcome back, {currentUser?.name || "Operator"}
          </h2>
          <p className="text-erp-muted text-xs mt-1">{formattedGreetingDate}</p>
        </div>
        <div className="flex flex-wrap gap-2.5 items-center">
          <div className="bg-[var(--erp-bg-subtle)] p-1 rounded-[10px] flex items-center border border-[var(--erp-border)]">
            {(["today", "week", "month", "year"] as const).map((p) => (
              <button
                key={p}
                onClick={() => setSelectedPeriod(p)}
                className={`px-3 py-1.5 text-xs font-semibold capitalize rounded-[8px] transition-all whitespace-nowrap cursor-pointer ${
                  selectedPeriod === p
                    ? "erp-sidebar-active"
                    : "text-erp-muted hover:text-erp-ink"
                }`}
              >
                {p}
              </button>
            ))}
          </div>

          {canScanOverdues && (
            <button
              type="button"
              disabled={isScanningOverdues}
              onClick={onTriggerReminders}
              className="erp-btn inline-flex items-center gap-1.5 px-3.5 py-2 border border-[var(--erp-warning-border)] bg-[var(--erp-warning-soft)] hover:brightness-105 disabled:opacity-70 text-[var(--erp-warning-ink)] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isScanningOverdues ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--erp-warning)] shrink-0" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 text-[var(--erp-warning)] shrink-0" />
              )}
              <span>{isScanningOverdues ? "Scanning..." : "Scan Overdues"}</span>
            </button>
          )}
          <div className="erp-subcard text-[var(--erp-text-secondary)] px-3 py-2 text-xs font-mono flex items-center gap-2 whitespace-nowrap shrink-0">
            <span className="w-2 h-2 rounded-full bg-[var(--erp-success)] shrink-0"></span>
            CONSOLIDATION &middot; {CURRENT_DATE_STR}
          </div>
        </div>
      </div>

      {/* Role-Specific Dashboard Banner */}
      {currentUser && roleMeta && (
        <div className="erp-card p-5 flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[10px] font-bold uppercase tracking-wider ${roleMeta.badgeClasses}`}
              >
                <ShieldCheck className="w-3 h-3" />
                {roleMeta.label}
              </span>
              <h3 className="text-sm font-semibold text-erp-ink">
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
            <div className="erp-subcard px-3.5 py-2 text-xs text-[var(--erp-text-secondary)] inline-flex items-center gap-2 shrink-0">
              <Eye className="w-4 h-4 text-erp-primary" />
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
        <div className="erp-kpi-card p-5 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-3">
            <span className="text-xs text-erp-muted font-medium">Revenue ({selectedPeriod})</span>
            <div className="p-2.5 bg-[var(--erp-primary-soft)] border border-[var(--erp-primary-soft-border)] text-erp-primary rounded-[12px] shrink-0">
              <Wallet className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-end justify-between gap-2">
            <div className="space-y-1.5 min-w-0">
              <div className="text-2xl font-bold text-erp-ink tabular-nums tracking-tight">
                {formatINRFromPaise(activeRevenue)}
              </div>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--erp-success-soft)] border border-[var(--erp-success-border)] text-[11px] text-[var(--erp-success-ink)] font-semibold">
                <ArrowUpRight className="w-3 h-3 text-[var(--erp-success)] shrink-0" />
                Admissions yield
              </span>
            </div>
            {revenueSparkPoints && (
              <svg viewBox="0 0 72 28" className="w-16 h-7 shrink-0" aria-hidden="true">
                <polyline
                  fill="none"
                  stroke={chartPalette.primary}
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={revenueSparkPoints}
                />
              </svg>
            )}
          </div>
        </div>

        <div className="erp-kpi-card p-5 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-3">
            <span className="text-xs text-erp-muted font-medium">Expenses ({selectedPeriod})</span>
            <div className="p-2.5 bg-[var(--erp-primary-soft)] border border-[var(--erp-primary-soft-border)] text-erp-primary rounded-[12px] shrink-0">
              <TrendingDown className="w-4 h-4" />
            </div>
          </div>
          <div className="space-y-1.5 min-w-0">
            <div className="text-2xl font-bold text-erp-ink tabular-nums tracking-tight">
              {formatINRFromPaise(activeExpense)}
            </div>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] text-[11px] text-[var(--erp-danger-ink)] font-semibold">
              <TrendingDown className="w-3 h-3 text-[var(--erp-danger)] shrink-0" />
              Operational outflow
            </span>
          </div>
        </div>

        <div className="erp-kpi-card p-5 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-3">
            <span className="text-xs text-erp-muted font-medium">Net Profit ({selectedPeriod})</span>
            <div className="p-2.5 bg-[var(--erp-primary-soft)] border border-[var(--erp-primary-soft-border)] text-erp-primary rounded-[12px] shrink-0">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-end justify-between gap-2">
            <div className="space-y-1.5 min-w-0">
              <div
                className={`text-2xl font-bold tabular-nums tracking-tight ${
                  activeNetProfit >= 0 ? "text-erp-ink" : "text-[var(--erp-danger-ink)]"
                }`}
              >
                {formatINRFromPaise(activeNetProfit)}
              </div>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-semibold ${
                  activeNetProfit >= 0
                    ? "bg-[var(--erp-success-soft)] border-[var(--erp-success-border)] text-[var(--erp-success-ink)]"
                    : "bg-[var(--erp-danger-soft)] border-[var(--erp-danger-border)] text-[var(--erp-danger-ink)]"
                }`}
              >
                <Activity className="w-3 h-3 shrink-0" />
                {activeRevenue > 0 ? `${profitMarginPct}% margin` : "Margin"}
              </span>
            </div>
            {activeRevenue > 0 && (
              <svg viewBox="0 0 44 26" className="w-12 h-7 shrink-0" aria-hidden="true">
                <path
                  d="M6 22 A 16 16 0 0 1 38 22"
                  fill="none"
                  stroke={chartPalette.ringTrack}
                  strokeWidth="4"
                  strokeLinecap="round"
                />
                <path
                  d="M6 22 A 16 16 0 0 1 38 22"
                  fill="none"
                  stroke={activeNetProfit >= 0 ? chartPalette.mint : chartPalette.rose}
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeDasharray={`${Math.round((profitMarginPct / 100) * 50.2)} 60`}
                />
              </svg>
            )}
          </div>
        </div>

        <div className="erp-kpi-card p-5 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-3">
            <span className="text-xs text-erp-muted font-medium">Outstanding Accounts</span>
            <div className="p-2.5 bg-[var(--erp-primary-soft)] border border-[var(--erp-primary-soft-border)] text-erp-primary rounded-[12px] shrink-0">
              <AlertTriangle className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-end justify-between gap-2">
            <div className="space-y-1.5 min-w-0">
              <div className="text-2xl font-bold text-erp-ink tabular-nums tracking-tight">
                {formatINRFromPaise(aggregateOutstanding)}
              </div>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--erp-warning-soft)] border border-[var(--erp-warning-border)] text-[11px] text-[var(--erp-warning-ink)] font-semibold">
                {formatINRFromPaise(overdueValue)} overdue
              </span>
            </div>
            {students.length > 0 && (
              <div className="flex flex-col items-center shrink-0">
                <svg viewBox="0 0 44 26" className="w-12 h-7" aria-hidden="true">
                  <path
                    d="M6 22 A 16 16 0 0 1 38 22"
                    fill="none"
                    stroke={chartPalette.ringTrack}
                    strokeWidth="4"
                    strokeLinecap="round"
                  />
                  <path
                    d="M6 22 A 16 16 0 0 1 38 22"
                    fill="none"
                    stroke={chartPalette.primary}
                    strokeWidth="4"
                    strokeLinecap="round"
                    strokeDasharray={`${Math.round((collectionRatePct / 100) * 50.2)} 60`}
                  />
                </svg>
                <span className="text-[9px] font-mono text-erp-primary tabular-nums">{collectionRatePct}% paid</span>
              </div>
            )}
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
              <span className="text-[10px] text-erp-muted font-mono">
                {paymentMetrics.cash.count} {paymentMetrics.cash.count === 1 ? "payment" : "payments"}
              </span>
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
              <span className="text-[10px] text-erp-muted font-mono">
                {paymentMetrics.upi.count} {paymentMetrics.upi.count === 1 ? "payment" : "payments"}
              </span>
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
                {paymentMetrics.bankTransfer.count} {paymentMetrics.bankTransfer.count === 1 ? "payment" : "payments"}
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
              <span className="text-[10px] text-erp-muted font-mono">
                {paymentMetrics.card.count} {paymentMetrics.card.count === 1 ? "payment" : "payments"}
              </span>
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
              <span className="text-[10px] text-erp-muted font-mono">
                {paymentMetrics.cheque.count} {paymentMetrics.cheque.count === 1 ? "payment" : "payments"}
              </span>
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
                    <stop offset="5%" stopColor={chartPalette.mint} stopOpacity={0.34} />
                    <stop offset="95%" stopColor={chartPalette.mint} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={chartPalette.grid} vertical={false} />
                <XAxis dataKey="name" stroke={chartPalette.axis} fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke={chartPalette.axis} fontSize={11} tickLine={false} axisLine={false} />
                <Tooltip
                  contentStyle={tooltipStyle}
                  itemStyle={{ color: chartPalette.tooltipText }}
                  labelStyle={{ color: chartPalette.axis, fontWeight: 600 }}
                  formatter={(value: any) => [formatChartTooltip(value), "Revenue Collected"]}
                />
                <Area
                  type="monotone"
                  dataKey="RevenueCollected"
                  stroke={chartPalette.primary}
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
              <div className="h-52 w-full min-w-0 flex items-center justify-center relative my-1">
                <SafeChartContainer className="h-52" minHeight={208}>
                  <PieChart>
                    <Pie
                      data={paymentMethodBreakdown}
                      cx="50%"
                      cy="50%"
                      innerRadius={58}
                      outerRadius={78}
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
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-4">
                  <div className="max-w-[96px] px-1.5 leading-tight">
                    <span className="text-erp-muted text-[9px] block uppercase tracking-wide">Collected share</span>
                    <span className="text-erp-ink font-bold text-xs block mt-0.5">By Method</span>
                  </div>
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
              <h3 className="font-bold text-erp-ink text-base">Monthly Revenue Comparison</h3>
              <p className="text-xs text-erp-muted mb-4">Total gross fee aggregates per calendar month.</p>
            </div>
            <SafeChartContainer className="h-56" minHeight={224}>
              <BarChart data={monthlyRevenueData} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={chartPalette.grid} vertical={false} />
                <XAxis dataKey="month" stroke={chartPalette.axis} fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke={chartPalette.axis} fontSize={11} tickLine={false} axisLine={false} />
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
            <SafeChartContainer className="h-60" minHeight={240}>
              <BarChart data={courseRevenueData} margin={{ top: 10, right: 10, left: -10, bottom: 12 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={chartPalette.grid} vertical={false} />
                <XAxis
                  dataKey="courseName"
                  interval={0}
                  height={44}
                  tickLine={false}
                  axisLine={false}
                  tick={<WrappedCourseTick fill={chartPalette.axis} />}
                />
                <YAxis stroke={chartPalette.axis} fontSize={11} tickLine={false} axisLine={false} />
                <Tooltip
                  contentStyle={tooltipStyle}
                  itemStyle={{ color: chartPalette.tooltipText }}
                  labelStyle={{ color: chartPalette.axis, fontWeight: 600 }}
                  labelFormatter={(label: any, payload: any) =>
                    payload?.[0]?.payload?.fullCourseName || String(label || "")
                  }
                  formatter={(value: any) => [formatChartTooltip(value), "Tuition Received"]}
                />
                <Bar dataKey="Revenue" fill={chartPalette.indigo} radius={[6, 6, 0, 0]} barSize={25} />
              </BarChart>
            </SafeChartContainer>
          </div>

          <div className="lg:col-span-4 min-w-0 erp-card p-6 flex flex-col justify-between">
            <div>
              <h3 className="font-bold text-erp-ink text-base">Expense Distribution</h3>
              <p className="text-xs text-erp-muted mb-2">Splits of operational disbursements type.</p>
            </div>
            {expenseCategories.length > 0 ? (
              <div className="h-52 w-full min-w-0 flex items-center justify-center relative my-1">
                <SafeChartContainer className="h-52" minHeight={208}>
                  <PieChart>
                    <Pie
                      data={expenseCategories}
                      cx="50%"
                      cy="50%"
                      innerRadius={58}
                      outerRadius={78}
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
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-4">
                  <div className="max-w-[96px] px-1.5 leading-tight">
                    <span className="text-erp-muted text-[10px] block font-medium uppercase tracking-wide">
                      Budget Total
                    </span>
                    <span className="text-erp-ink font-bold text-xs tabular-nums block mt-0.5 break-words">
                      {formatINRFromPaise(totalExpensesBudgetPaise)}
                    </span>
                  </div>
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
                Live uncollected tuition liabilities pending payment tranche schedules.
              </p>
            </div>
            <SafeChartContainer className="h-60" minHeight={240}>
              <BarChart data={courseOutstandingDuesData} margin={{ top: 10, right: 10, left: -10, bottom: 12 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={chartPalette.grid} vertical={false} />
                <XAxis
                  dataKey="courseName"
                  interval={0}
                  height={44}
                  tickLine={false}
                  axisLine={false}
                  tick={<WrappedCourseTick fill={chartPalette.axis} />}
                />
                <YAxis stroke={chartPalette.axis} fontSize={11} tickLine={false} axisLine={false} />
                <Tooltip
                  contentStyle={tooltipStyle}
                  itemStyle={{ color: chartPalette.tooltipText }}
                  labelStyle={{ color: chartPalette.axis, fontWeight: 600 }}
                  labelFormatter={(label: any, payload: any) =>
                    payload?.[0]?.payload?.fullCourseName || String(label || "")
                  }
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
