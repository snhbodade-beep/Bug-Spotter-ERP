import React, { useState, useMemo } from "react";
import {
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  AreaChart,
  Area
} from "recharts";
import SafeChartContainer from "./SafeChartContainer";
import { BarChart3, Download, FileSpreadsheet } from "lucide-react";
import { Course, Batch, Student, Expense, FeePayment, ExportFilters, ExportScope } from "../types";
import {
  addPaise,
  formatINRFromPaise,
  formatPercentOneDecimal,
  paiseToChartRupees,
  safePaise,
  subPaise,
  toPaise
} from "../utils/money";
import { useIsDarkMode } from "../utils/useIsDarkMode";

interface ReportsModuleProps {
  courses: Course[];
  batches: Batch[];
  students: Student[];
  expenses: Expense[];
  payments: FeePayment[];
  onOpenExport?: (opts: {
    scope?: ExportScope;
    filters?: ExportFilters;
    selectedIds?: string[];
  }) => void;
}

export default function ReportsModule({
  courses,
  batches,
  students,
  expenses,
  payments,
  onOpenExport
}: ReportsModuleProps) {
  const isDark = useIsDarkMode();
  const [selectedReportView, setSelectedReportView] = useState<"finance" | "admission" | "expense">("finance");
  const [selectedCourseFilter, setSelectedCourseFilter] = useState("all");

  const COLORS = isDark
    ? ["#22d3ee", "#2dd4bf", "#fbbf24", "#0ea5e9", "#f87171", "#38bdf8"]
    : ["#0ea5e9", "#0d9488", "#d97706", "#0284c7", "#e11d48", "#06b6d4"];

  const chartPalette = isDark
    ? {
        primary: "#22d3ee",
        accent: "#2dd4bf",
        grid: "rgba(148, 163, 184, 0.14)",
        axis: "#94a3b8",
        tooltipBg: "#07121f",
        tooltipBorder: "rgba(34, 211, 238, 0.26)",
        tooltipText: "#ffffff"
      }
    : {
        primary: "#0ea5e9",
        accent: "#0d9488",
        grid: "rgba(100, 116, 139, 0.16)",
        axis: "#475569",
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
      ? "0 12px 30px rgba(2, 6, 23, 0.55)"
      : "0 10px 25px rgba(15, 23, 42, 0.12)",
    fontSize: "12px"
  };

  // 1. Finance aggregates (exact integer paise)
  const financeReport = useMemo(() => {
    let grossRevenue = 0;
    let netCollected = 0;
    let totalDiscountGranted = 0;
    let totalLiabilities = 0;

    students.forEach((student) => {
      if (selectedCourseFilter !== "all" && student.courseId !== selectedCourseFilter) return;
      grossRevenue = addPaise(grossRevenue, safePaise(student.totalFee));
      totalDiscountGranted = addPaise(totalDiscountGranted, safePaise(student.discount));

      const paid =
        student.installments
          ?.filter((i) => i.status === "Paid")
          ?.reduce((acc, curr) => addPaise(acc, curr.amount), 0) || 0;

      netCollected = addPaise(netCollected, paid);
      totalLiabilities = addPaise(totalLiabilities, Math.max(0, subPaise(safePaise(student.netPayable), paid)));
    });

    return { grossRevenue, netCollected, totalDiscountGranted, totalLiabilities };
  }, [students, selectedCourseFilter]);

  // 2. Monthly Collection graph data (chronologically sorted YYYY-MM)
  const monthlyRevenueData = useMemo(() => {
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const ymMap: Record<string, number> = {};

    payments.forEach((p) => {
      if (selectedCourseFilter !== "all") {
        const checkStudent = students.find((s) => s.id === p.studentId);
        if (!checkStudent || checkStudent.courseId !== selectedCourseFilter) return;
      }

      const match = /^(\d{4})-(\d{2})/.exec(p.paymentDate || "");
      if (match) {
        const mIdx = parseInt(match[2], 10) - 1;
        if (mIdx >= 0 && mIdx < 12) {
          const ymKey = `${match[1]}-${match[2]}`;
          ymMap[ymKey] = addPaise(ymMap[ymKey] || 0, safePaise(p.amountPaid));
        }
      }
    });

    if (Object.keys(ymMap).length === 0) {
      const now = new Date();
      for (let offset = 2; offset >= 0; offset--) {
        const d = new Date(now.getFullYear(), now.getMonth() - offset, 1);
        const ymKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
        ymMap[ymKey] = 0;
      }
    }

    return Object.keys(ymMap)
      .sort((a, b) => a.localeCompare(b))
      .map((ymKey) => {
        const [yrStr, moStr] = ymKey.split("-");
        const mIdx = parseInt(moStr, 10) - 1;
        return {
          month: `${months[mIdx] || moStr} ${yrStr}`,
          CollectedAmount: paiseToChartRupees(ymMap[ymKey])
        };
      });
  }, [payments, selectedCourseFilter, students]);

  // 3. Category Expenses
  const expenseCategoriesData = useMemo(() => {
    const map: Record<string, number> = {};
    expenses.forEach((e) => {
      map[e.category] = addPaise(map[e.category] || 0, safePaise(e.amount));
    });
    return Object.entries(map).map(([name, paiseVal]) => ({
      name,
      value: paiseToChartRupees(paiseVal),
      paise: paiseVal
    }));
  }, [expenses]);

  // 4. Batch Enrollment Fill rate
  const batchOccupancyData = useMemo(() => {
    return batches.map((b) => {
      const course = courses.find((c) => c.id === b.courseId);
      const enrolledCount = students.filter((s) => s.batchId === b.id).length;
      const fillRatio = Number(formatPercentOneDecimal(enrolledCount, b.maxSeats));
      return {
        batchName: `${b.name} (${course?.code || "N/A"})`,
        enrolled: enrolledCount,
        maxSeats: b.maxSeats,
        fillRatio
      };
    });
  }, [batches, courses, students]);

  // 5. Total Campus Outflow sum (exact integer paise)
  const grossExpensesSum = useMemo(() => {
    return expenses.reduce((acc, curr) => addPaise(acc, curr.amount), 0);
  }, [expenses]);

  const handlePrintReport = () => {
    window.print();
  };

  const formatChartTooltip = (val: any) => {
    try {
      return formatINRFromPaise(toPaise(Number(val || 0)));
    } catch {
      return `₹${Number(val || 0).toLocaleString()}`;
    }
  };

  return (
    <div id="institution-reports-hub" className="space-y-6">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b border-erp-border pb-5">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-[var(--erp-primary-soft)] text-erp-primary rounded-[12px]">
            <BarChart3 className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-erp-ink tracking-tight">Executive Consensus &amp; Auditing Reports</h2>
            <p className="text-xs text-erp-muted">
              Time-series analytics, course metrics collections, and cost centers distributions.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 text-xs items-center">
          <span className="text-erp-muted font-bold block uppercase tracking-wider">Isolate by Course:</span>
          <select
            value={selectedCourseFilter}
            onChange={(e) => setSelectedCourseFilter(e.target.value)}
            className="erp-input px-3 py-1.5 select-none font-semibold text-xs"
          >
            <option value="all">📂 [All Registered Curriculums]</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.code})
              </option>
            ))}
          </select>

          {onOpenExport && (
            <button
              type="button"
              onClick={() =>
                onOpenExport({
                  scope: selectedCourseFilter !== "all" ? "filtered" : "all",
                  filters: selectedCourseFilter !== "all" ? { courseId: selectedCourseFilter } : {}
                })
              }
              className="erp-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold text-xs whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" /> Export Excel / PDF
            </button>
          )}
          <button
            onClick={handlePrintReport}
            className="erp-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold text-xs whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 shrink-0" /> PDF Paper Print
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-4 border-b border-erp-border">
        <button
          onClick={() => setSelectedReportView("finance")}
          className={`pb-3 text-xs uppercase font-bold tracking-wider transition-all relative whitespace-nowrap ${
            selectedReportView === "finance"
              ? "text-erp-primary border-b-2 border-[var(--erp-primary)]"
              : "text-erp-muted hover:text-erp-ink"
          }`}
        >
          📈 Tuition &amp; Finance Statements
        </button>
        <button
          onClick={() => setSelectedReportView("admission")}
          className={`pb-3 text-xs uppercase font-bold tracking-wider transition-all relative whitespace-nowrap ${
            selectedReportView === "admission"
              ? "text-erp-primary border-b-2 border-[var(--erp-primary)]"
              : "text-erp-muted hover:text-erp-ink"
          }`}
        >
          🎓 Enrollment &amp; Batch Yield
        </button>
        <button
          onClick={() => setSelectedReportView("expense")}
          className={`pb-3 text-xs uppercase font-bold tracking-wider transition-all relative whitespace-nowrap ${
            selectedReportView === "expense"
              ? "text-erp-primary border-b-2 border-[var(--erp-primary)]"
              : "text-erp-muted hover:text-erp-ink"
          }`}
        >
          💸 Operational Outflows
        </button>
      </div>

      {selectedReportView === "finance" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="erp-kpi-card p-5">
              <span className="text-[10px] text-erp-muted font-bold block uppercase tracking-wider">
                Gross tuition Invoiced
              </span>
              <span className="text-xl font-extrabold font-mono tabular-nums text-erp-ink mt-1.5 block">
                {formatINRFromPaise(financeReport.grossRevenue)}
              </span>
              <span className="text-[10px] text-erp-muted mt-1 block">Before scholarships and grants</span>
            </div>

            <div className="erp-kpi-card p-5">
              <span className="text-[10px] text-erp-muted font-bold block uppercase tracking-wider">
                Scholarships &amp; Granted Deductions
              </span>
              <span className="text-xl font-extrabold font-mono tabular-nums text-erp-primary mt-1.5 block">
                {formatINRFromPaise(financeReport.totalDiscountGranted)}
              </span>
              <span className="text-[10px] text-erp-muted mt-1 block">Corporate discount policy impact</span>
            </div>

            <div className="erp-kpi-card p-5">
              <span className="text-[10px] font-bold block uppercase tracking-wider text-[var(--erp-success-ink)]">
                Tuition Recovered (Paid)
              </span>
              <span className="text-xl font-extrabold font-mono tabular-nums text-[var(--erp-success-ink)] mt-1.5 block">
                {formatINRFromPaise(financeReport.netCollected)}
              </span>
              <span className="text-[10px] text-[var(--erp-success-ink)] mt-1 block font-semibold">
                ✓ Cleared ledger balance
              </span>
            </div>

            <div className="erp-kpi-card p-5">
              <span className="text-[10px] font-bold block uppercase tracking-wider text-[var(--erp-danger-ink)]">
                Pending receivables
              </span>
              <span className="text-xl font-extrabold font-mono tabular-nums text-[var(--erp-danger-ink)] mt-1.5 block">
                {formatINRFromPaise(financeReport.totalLiabilities)}
              </span>
              <span className="text-[10px] text-[var(--erp-danger-ink)] mt-1 block font-medium">
                ⚠️ Milestones on installment plans
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 min-w-0 erp-card p-6 space-y-4">
              <div>
                <h3 className="font-bold text-erp-ink text-sm">Monthly Admissions Cash Harvest</h3>
                <p className="text-xs text-erp-muted">
                  Total gross collection cash points tracked over the billing timeline.
                </p>
              </div>
              <SafeChartContainer className="h-64" minHeight={256}>
                <AreaChart data={monthlyRevenueData}>
                  <defs>
                    <linearGradient id="reportsRevenueGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={chartPalette.primary} stopOpacity={0.26} />
                      <stop offset="95%" stopColor={chartPalette.primary} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke={chartPalette.grid} vertical={false} />
                  <XAxis dataKey="month" stroke={chartPalette.axis} fontSize={11} axisLine={false} tickLine={false} />
                  <YAxis stroke={chartPalette.axis} fontSize={11} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    itemStyle={{ color: chartPalette.tooltipText }}
                    labelStyle={{ color: chartPalette.axis, fontWeight: 600 }}
                    formatter={(value: any) => [formatChartTooltip(value), "Tuition Income"]}
                  />
                  <Area
                    type="monotone"
                    dataKey="CollectedAmount"
                    stroke={chartPalette.primary}
                    strokeWidth={2.5}
                    fillOpacity={1}
                    fill="url(#reportsRevenueGrad)"
                  />
                </AreaChart>
              </SafeChartContainer>
            </div>

            <div className="lg:col-span-4 erp-card p-6 space-y-3">
              <h3 className="font-bold text-erp-ink text-sm mb-1">Accounting Ledger Notes</h3>
              <div className="p-4 erp-subcard text-xs space-y-2 text-erp-muted leading-relaxed">
                <p>This statement presents consolidated revenue flows at Bug Spotter Institute.</p>
                <p className="text-erp-primary font-semibold">To protect cash liquidity:</p>
                <ul className="list-disc pl-4 space-y-1 text-[11px]">
                  <li>Verify all Overdue tranches.</li>
                  <li>Crosscheck UPI transaction reference hashes before issuing receipts.</li>
                  <li>Reconcile credit card POS balances with standard corporate accounts daily.</li>
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}

      {selectedReportView === "admission" && (
        <div className="space-y-6">
          <div className="erp-card p-6 space-y-4">
            <div>
              <h3 className="font-bold text-erp-ink text-sm">Batch Occupancy &amp; Seat Fill Ledger</h3>
              <p className="text-xs text-erp-muted">
                Compares current trainee seat registrations against the established physical batch capacity limits.
              </p>
            </div>

            <div className="space-y-3">
              {batchOccupancyData.map((item, index) => (
                <div key={index} className="erp-subcard p-4 space-y-2 text-xs">
                  <div className="flex justify-between items-center gap-2">
                    <span className="font-bold text-erp-ink block">{item.batchName}</span>
                    <span className="font-mono tabular-nums text-erp-muted font-semibold">
                      {item.enrolled} / {item.maxSeats} Seats Fill ({item.fillRatio}%)
                    </span>
                  </div>

                  <div className="w-full bg-[var(--erp-border)] rounded-full h-2 overflow-hidden">
                    <div
                      className={`h-2 rounded-full transition-all ${
                        item.fillRatio >= 90
                          ? "bg-[var(--erp-danger)]"
                          : item.fillRatio >= 60
                          ? "bg-[var(--erp-success)]"
                          : "bg-erp-primary"
                      }`}
                      style={{ width: `${Math.min(100, item.fillRatio)}%` }}
                    ></div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {selectedReportView === "expense" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 min-w-0 erp-card p-6 space-y-4">
            <div>
              <h3 className="font-bold text-erp-ink text-sm">
                Operational Disbursement Cost Centers
              </h3>
              <p className="text-xs text-erp-muted">
                Expense metrics grouped and rendered relative to the total outflow of{" "}
                <span className="font-mono tabular-nums font-semibold text-erp-ink">
                  {formatINRFromPaise(grossExpensesSum)}
                </span>
              </p>
            </div>

            {expenseCategoriesData.length > 0 ? (
              <SafeChartContainer className="h-64" minHeight={256}>
                <PieChart>
                  <Pie
                    data={expenseCategoriesData}
                    cx="50%"
                    cy="50%"
                    innerRadius={55}
                    outerRadius={80}
                    paddingAngle={4}
                    dataKey="value"
                  >
                    {expenseCategoriesData.map((_, index) => (
                      <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={tooltipStyle}
                    itemStyle={{ color: chartPalette.tooltipText }}
                    formatter={(value: any) => [formatChartTooltip(value), "Categorized outflow"]}
                  />
                </PieChart>
              </SafeChartContainer>
            ) : (
              <p className="text-center text-xs text-erp-muted py-10 erp-subcard">
                No disbursements captured to allocate parameters.
              </p>
            )}
          </div>

          <div className="lg:col-span-5 erp-card p-6 space-y-4">
            <h3 className="font-bold text-erp-ink text-sm">Disbursement Details</h3>
            <div className="divide-y divide-erp-border text-xs text-erp-muted">
              {expenseCategoriesData.map((item, index) => (
                <div key={item.name} className="py-2.5 flex justify-between items-center">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-full inline-block shrink-0"
                      style={{ backgroundColor: COLORS[index % COLORS.length] }}
                    ></span>
                    <span className="font-medium text-erp-ink">{item.name}</span>
                  </div>
                  <span className="font-bold text-erp-ink font-mono tabular-nums">{formatINRFromPaise(item.paise)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
