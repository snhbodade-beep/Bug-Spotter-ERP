import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Download,
  Edit3,
  FileSpreadsheet,
  Save,
  TrendingUp,
  Upload,
  Users
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import ExcelJS from "exceljs";
import { Batch, Course, InstituteSettings, Student, StudentAttendanceSummary } from "../types";
import SafeChartContainer from "./SafeChartContainer";
import { useIsDarkMode } from "../utils/useIsDarkMode";

export function getAttendanceThresholds(settings?: InstituteSettings | null): {
  green: number;
  amber: number;
} {
  const green = Math.min(100, Math.max(1, Number(settings?.attendanceGreenThreshold ?? 85)));
  const amber = Math.min(green, Math.max(0, Number(settings?.attendanceAmberThreshold ?? 75)));
  return { green, amber };
}

export function computeAttendanceBadge(
  percentage: number | null,
  settings?: InstituteSettings | null
): {
  label: string;
  tier: "green" | "amber" | "red" | "none";
  badgeClass: string;
  barColor: string;
} {
  if (percentage === null || Number.isNaN(percentage)) {
    return {
      label: "No Data",
      tier: "none",
      badgeClass: "bg-[var(--erp-bg-subtle)] text-erp-muted border-erp-border",
      barColor: "#94A3B8"
    };
  }
  const { green, amber } = getAttendanceThresholds(settings);
  if (percentage >= green) {
    return {
      label: "Good",
      tier: "green",
      badgeClass:
        "bg-[var(--erp-success-soft)] text-[var(--erp-success-ink)] border-[var(--erp-success-border)]",
      barColor: "#2dd4bf"
    };
  }
  if (percentage >= amber) {
    return {
      label: "Watch",
      tier: "amber",
      badgeClass:
        "bg-[var(--erp-warning-soft)] text-[var(--erp-warning-ink)] border-[var(--erp-warning-border)]",
      barColor: "#fbbf24"
    };
  }
  return {
    label: "Low",
    tier: "red",
    badgeClass:
      "bg-[var(--erp-danger-soft)] text-[var(--erp-danger-ink)] border-[var(--erp-danger-border)]",
    barColor: "#f87171"
  };
}

export function computeWeightedAttendance(records: StudentAttendanceSummary[]): {
  percentage: number | null;
  totalClasses: number;
  attendedClasses: number;
  absentClasses: number;
  leaves: number;
} {
  if (records.length === 0) {
    return { percentage: null, totalClasses: 0, attendedClasses: 0, absentClasses: 0, leaves: 0 };
  }
  const totals = records.reduce(
    (acc, r) => {
      acc.total += Number(r.totalClasses || 0);
      acc.attended += Number(r.attendedClasses || 0);
      acc.absent += Number(r.absentClasses || 0);
      acc.leaves += Number(r.leaves || 0);
      return acc;
    },
    { total: 0, attended: 0, absent: 0, leaves: 0 }
  );
  const percentage =
    totals.total > 0 ? Number(((totals.attended / totals.total) * 100).toFixed(2)) : null;
  return {
    percentage,
    totalClasses: totals.total,
    attendedClasses: totals.attended,
    absentClasses: totals.absent,
    leaves: totals.leaves
  };
}

export function computeStudentCumulativeAttendance(
  studentId: string,
  summaries: StudentAttendanceSummary[],
  selectedMonth?: string
): {
  activePercentage: number | null;
  last3Months: ReturnType<typeof computeWeightedAttendance>;
  last6Months: ReturnType<typeof computeWeightedAttendance>;
  fullCourse: ReturnType<typeof computeWeightedAttendance>;
  sortedRecords: StudentAttendanceSummary[];
} {
  const sortedDesc = summaries
    .filter((s) => s.studentId === studentId)
    .sort((a, b) => (a.month < b.month ? 1 : a.month > b.month ? -1 : 0));

  const last3Months = computeWeightedAttendance(sortedDesc.slice(0, 3));
  const last6Months = computeWeightedAttendance(sortedDesc.slice(0, 6));
  const fullCourse = computeWeightedAttendance(sortedDesc);

  let activePercentage = fullCourse.percentage;
  if (selectedMonth && selectedMonth !== "all") {
    const monthRec = sortedDesc.find((r) => r.month === selectedMonth);
    activePercentage = monthRec ? monthRec.attendancePercentage : null;
  }

  return {
    activePercentage,
    last3Months,
    last6Months,
    fullCourse,
    sortedRecords: sortedDesc
  };
}

interface StudentAttendanceTabProps {
  student: Student;
  courses: Course[];
  batches: Batch[];
  summaries: StudentAttendanceSummary[];
  settings?: InstituteSettings | null;
  canEdit: boolean;
  onSaveMonthlySummary: (payload: {
    studentId: string;
    studentName?: string;
    batchId: string;
    courseId: string;
    month: string;
    totalClasses: number;
    attendedClasses: number;
    leaves: number;
    remarks?: string;
  }) => Promise<void>;
}

export function StudentAttendanceTab({
  student,
  summaries,
  settings,
  canEdit,
  onSaveMonthlySummary
}: StudentAttendanceTabProps) {
  const isDark = useIsDarkMode();
  const defaultMonth = useMemo(() => {
    const existing = summaries
      .filter((s) => s.studentId === student.id)
      .sort((a, b) => (a.month < b.month ? 1 : -1));
    if (existing.length > 0) return existing[0].month;
    return new Date().toISOString().slice(0, 7);
  }, [student.id, summaries]);

  const [month, setMonth] = useState<string>(defaultMonth);
  const [totalClasses, setTotalClasses] = useState<string>("22");
  const [attendedClasses, setAttendedClasses] = useState<string>("20");
  const [leaves, setLeaves] = useState<string>("0");
  const [remarks, setRemarks] = useState<string>("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [formSuccess, setFormSuccess] = useState("");

  const metrics = useMemo(
    () => computeStudentCumulativeAttendance(student.id, summaries),
    [student.id, summaries]
  );
  const thresholds = getAttendanceThresholds(settings);

  // Sync form when picking a month that already has a recorded summary (prevent duplicates -> edit instead)
  const existingForSelectedMonth = useMemo(
    () => metrics.sortedRecords.find((r) => r.month === month),
    [metrics.sortedRecords, month]
  );

  useEffect(() => {
    if (existingForSelectedMonth) {
      setTotalClasses(String(existingForSelectedMonth.totalClasses));
      setAttendedClasses(String(existingForSelectedMonth.attendedClasses));
      setLeaves(String(existingForSelectedMonth.leaves || 0));
      setRemarks(existingForSelectedMonth.remarks || "");
    } else {
      setTotalClasses("22");
      setAttendedClasses("20");
      setLeaves("0");
      setRemarks("");
    }
    setFormError("");
  }, [existingForSelectedMonth, month]);

  const chartData = useMemo(() => {
    return [...metrics.sortedRecords]
      .sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0))
      .map((rec) => {
        const badge = computeAttendanceBadge(rec.attendancePercentage, settings);
        return {
          month: rec.month,
          percentage: rec.attendancePercentage,
          attended: rec.attendedClasses,
          total: rec.totalClasses,
          fill: badge.barColor
        };
      });
  }, [metrics.sortedRecords, settings]);

  const previewTotal = Math.max(0, Math.round(Number(totalClasses || 0)));
  const previewAttended = Math.max(0, Math.round(Number(attendedClasses || 0)));
  const previewAbsent = Math.max(0, previewTotal - previewAttended);
  const previewPct =
    previewTotal > 0 && previewAttended <= previewTotal
      ? Number(((previewAttended / previewTotal) * 100).toFixed(2))
      : null;
  const previewBadge = computeAttendanceBadge(previewPct, settings);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setFormError("");
    setFormSuccess("");

    if (!/^\d{4}-\d{2}$/.test(month)) {
      setFormError("Select a valid month (YYYY-MM).");
      return;
    }
    const totalNum = Math.round(Number(totalClasses));
    const attendedNum = Math.round(Number(attendedClasses));
    const leavesNum = Math.max(0, Math.round(Number(leaves || 0)));

    if (!Number.isFinite(totalNum) || totalNum < 1) {
      setFormError("Total classes must be at least 1.");
      return;
    }
    if (!Number.isFinite(attendedNum) || attendedNum < 0) {
      setFormError("Attended classes cannot be negative.");
      return;
    }
    if (attendedNum > totalNum) {
      setFormError("Attended classes cannot exceed total classes.");
      return;
    }
    if (leavesNum > totalNum) {
      setFormError("Leaves cannot exceed total classes.");
      return;
    }

    setSaving(true);
    try {
      await onSaveMonthlySummary({
        studentId: student.id,
        studentName: student.name,
        batchId: student.batchId,
        courseId: student.courseId,
        month,
        totalClasses: totalNum,
        attendedClasses: attendedNum,
        leaves: leavesNum,
        remarks: remarks.trim()
      });
      setFormSuccess(
        existingForSelectedMonth
          ? `Updated ${month} attendance summary.`
          : `Saved ${month} attendance summary.`
      );
      setTimeout(() => setFormSuccess(""), 4000);
    } catch (err: any) {
      setFormError(err?.message || "Failed to save attendance summary.");
    } finally {
      setSaving(false);
    }
  };

  const renderCumulativeCard = (
    title: string,
    summary: ReturnType<typeof computeWeightedAttendance>
  ) => {
    const badge = computeAttendanceBadge(summary.percentage, settings);
    return (
      <div className="erp-subcard p-4 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-erp-muted">
            {title}
          </span>
          <span
            className={`px-2 py-0.5 rounded-md text-[10px] font-bold border whitespace-nowrap ${badge.badgeClass}`}
          >
            {badge.label}
          </span>
        </div>
        <div className="text-xl font-bold font-mono tabular-nums text-erp-ink">
          {summary.percentage !== null ? `${summary.percentage.toFixed(1)}%` : "—"}
        </div>
        <div className="text-[11px] text-erp-muted font-mono tabular-nums">
          {summary.totalClasses > 0
            ? `${summary.attendedClasses} / ${summary.totalClasses} classes (${summary.leaves} leaves)`
            : "No monthly entries"}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Cumulative Summary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {renderCumulativeCard("Last 3 Months", metrics.last3Months)}
        {renderCumulativeCard("Last 6 Months", metrics.last6Months)}
        {renderCumulativeCard("Full Course", metrics.fullCourse)}
      </div>

      {/* Monthly Trend Chart */}
      <div className="erp-subcard p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-bold uppercase tracking-wider text-erp-ink flex items-center gap-1.5">
            <TrendingUp className="w-4 h-4 text-erp-primary" /> Monthly Attendance Trend (%)
          </h4>
          <span className="text-[10px] text-erp-muted font-mono">
            Thresholds: Green &ge;{thresholds.green}% &middot; Amber {thresholds.amber}&ndash;
            {Math.max(thresholds.amber, thresholds.green - 1)}% &middot; Red &lt;{thresholds.amber}%
          </span>
        </div>

        {chartData.length > 0 ? (
          <SafeChartContainer minHeight={190} className="h-48">
            <BarChart data={chartData} margin={{ top: 10, right: 14, left: -12, bottom: 0 }}>
              <CartesianGrid
                strokeDasharray="3 3"
                stroke={isDark ? "rgba(148, 163, 184, 0.14)" : "rgba(100, 116, 139, 0.16)"}
                vertical={false}
              />
              <XAxis
                dataKey="month"
                tick={{ fontSize: 11, fill: isDark ? "#94a3b8" : "#475569" }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                domain={[0, 100]}
                tick={{ fontSize: 11, fill: isDark ? "#94a3b8" : "#475569" }}
                axisLine={false}
                tickLine={false}
                unit="%"
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: isDark ? "#07121f" : "#ffffff",
                  borderColor: isDark ? "rgba(34, 211, 238, 0.26)" : "#cbd5e1",
                  borderRadius: "12px",
                  color: isDark ? "#ffffff" : "#0f172a",
                  boxShadow: isDark
                    ? "0 12px 30px rgba(2, 6, 23, 0.55)"
                    : "0 10px 25px rgba(15, 23, 42, 0.12)",
                  fontSize: "12px"
                }}
                formatter={(value: any, _name: any, item: any) => [
                  `${Number(value).toFixed(1)}% (${item?.payload?.attended}/${item?.payload?.total} classes)`,
                  "Attendance"
                ]}
              />
              <ReferenceLine
                y={thresholds.green}
                stroke={isDark ? "#2dd4bf" : "#0d9488"}
                strokeDasharray="4 4"
                strokeWidth={1.5}
              />
              <ReferenceLine
                y={thresholds.amber}
                stroke={isDark ? "#fbbf24" : "#d97706"}
                strokeDasharray="4 4"
                strokeWidth={1.5}
              />
              <Bar dataKey="percentage" radius={[6, 6, 0, 0]} maxBarSize={42}>
                {chartData.map((entry) => (
                  <Cell key={entry.month} fill={entry.fill} />
                ))}
              </Bar>
            </BarChart>
          </SafeChartContainer>
        ) : (
          <div className="py-8 text-center text-xs text-erp-muted">
            No monthly attendance records logged yet for trend visualization.
          </div>
        )}
      </div>

      {/* Monthly Summary Entry / Edit Form (Admin/Super Admin only) */}
      {canEdit && (
        <form onSubmit={handleSubmit} className="erp-subcard p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-erp-border pb-2.5">
            <h4 className="text-xs font-bold uppercase tracking-wider text-erp-primary flex items-center gap-1.5">
              <Calendar className="w-4 h-4" />
              {existingForSelectedMonth
                ? `Edit Monthly Summary (${month})`
                : `Add Monthly Summary (${month})`}
            </h4>
            {existingForSelectedMonth && (
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-[var(--erp-primary-soft)] text-erp-primary border border-[var(--erp-primary-soft-border)]">
                Updating existing month record (no duplicates)
              </span>
            )}
          </div>

          {formError && (
            <div className="bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] text-[var(--erp-danger-ink)] px-3 py-2 rounded-[10px] text-xs font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {formSuccess && (
            <div className="bg-[var(--erp-success-soft)] border border-[var(--erp-success-border)] text-[var(--erp-success-ink)] px-3 py-2 rounded-[10px] text-xs font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{formSuccess}</span>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="space-y-1">
              <label className="text-[10px] font-semibold text-erp-muted uppercase tracking-wider">
                Month (YYYY-MM) *
              </label>
              <input
                type="month"
                required
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                className="erp-input w-full px-2.5 py-2 text-xs font-mono"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-semibold text-erp-muted uppercase tracking-wider">
                Total Classes *
              </label>
              <input
                type="number"
                required
                min={1}
                value={totalClasses}
                onChange={(e) => setTotalClasses(e.target.value)}
                className="erp-input w-full px-2.5 py-2 text-xs font-mono tabular-nums"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-semibold text-erp-muted uppercase tracking-wider">
                Attended *
              </label>
              <input
                type="number"
                required
                min={0}
                max={Math.max(1, previewTotal)}
                value={attendedClasses}
                onChange={(e) => setAttendedClasses(e.target.value)}
                className="erp-input w-full px-2.5 py-2 text-xs font-mono tabular-nums"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-semibold text-erp-muted uppercase tracking-wider">
                Approved Leaves
              </label>
              <input
                type="number"
                min={0}
                max={Math.max(0, previewTotal)}
                value={leaves}
                onChange={(e) => setLeaves(e.target.value)}
                className="erp-input w-full px-2.5 py-2 text-xs font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-7 space-y-1">
              <label className="text-[10px] font-semibold text-erp-muted uppercase tracking-wider">
                Remarks (Optional)
              </label>
              <input
                type="text"
                maxLength={500}
                placeholder="e.g. Lab submissions & cohort assessment summary..."
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                className="erp-input w-full px-3 py-2 text-xs"
              />
            </div>

            <div className="sm:col-span-5 flex items-center justify-between sm:justify-end gap-3">
              <div className="text-right">
                <span className="block text-[10px] text-erp-muted font-mono tabular-nums">
                  Absent: {previewAbsent}
                </span>
                <span
                  className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold border tabular-nums ${previewBadge.badgeClass}`}
                >
                  {previewPct !== null ? `${previewPct.toFixed(1)}% · ${previewBadge.label}` : "Invalid"}
                </span>
              </div>
              <button
                type="submit"
                disabled={saving}
                className="erp-btn-primary px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? "Saving..." : existingForSelectedMonth ? "Update Month" : "Save Month"}</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Month-wise Summary Table */}
      <div className="space-y-2">
        <h4 className="text-xs font-bold uppercase tracking-wider text-erp-muted">
          Month-Wise Attendance Ledger ({metrics.sortedRecords.length})
        </h4>
        <div className="erp-table-wrap overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="erp-table-head text-[10px] uppercase tracking-wider font-bold">
                <th className="p-3">Month</th>
                <th className="p-3 text-center">Total</th>
                <th className="p-3 text-center">Attended</th>
                <th className="p-3 text-center">Absent</th>
                <th className="p-3 text-center">Leaves</th>
                <th className="p-3 text-center">Attendance %</th>
                <th className="p-3">Remarks</th>
                {canEdit && <th className="p-3 text-right">Edit</th>}
              </tr>
            </thead>
            <tbody>
              {metrics.sortedRecords.length > 0 ? (
                metrics.sortedRecords.map((rec) => {
                  const badge = computeAttendanceBadge(rec.attendancePercentage, settings);
                  return (
                    <tr key={rec.id} className="erp-table-row text-erp-ink">
                      <td className="p-3 font-mono font-bold whitespace-nowrap">{rec.month}</td>
                      <td className="p-3 text-center font-mono tabular-nums">{rec.totalClasses}</td>
                      <td className="p-3 text-center font-mono tabular-nums font-semibold">
                        {rec.attendedClasses}
                      </td>
                      <td className="p-3 text-center font-mono tabular-nums text-erp-muted">
                        {rec.absentClasses}
                      </td>
                      <td className="p-3 text-center font-mono tabular-nums text-erp-muted">
                        {rec.leaves}
                      </td>
                      <td className="p-3 text-center whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold border font-mono tabular-nums ${badge.badgeClass}`}
                        >
                          {rec.attendancePercentage.toFixed(1)}% &middot; {badge.label}
                        </span>
                      </td>
                      <td className="p-3 text-erp-muted max-w-[180px] truncate" title={rec.remarks || ""}>
                        {rec.remarks || "—"}
                      </td>
                      {canEdit && (
                        <td className="p-3 text-right">
                          <button
                            type="button"
                            onClick={() => setMonth(rec.month)}
                            className="erp-btn px-2 py-1 text-[11px] font-semibold text-erp-primary hover:bg-[var(--erp-primary-soft)] inline-flex items-center gap-1"
                          >
                            <Edit3 className="w-3 h-3" /> Edit
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={canEdit ? 8 : 7} className="p-6 text-center text-erp-muted">
                    No monthly attendance summaries recorded for this student yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

interface BulkBatchAttendancePanelProps {
  students: Student[];
  batches: Batch[];
  courses: Course[];
  summaries: StudentAttendanceSummary[];
  settings?: InstituteSettings | null;
  canEdit: boolean;
  initialBatchId?: string;
  onBulkSave: (
    month: string,
    batchName: string,
    entries: Array<{
      studentId: string;
      studentName?: string;
      batchId: string;
      courseId: string;
      totalClasses: number;
      attendedClasses: number;
      leaves: number;
      remarks?: string;
    }>
  ) => Promise<number>;
  onClose: () => void;
}

interface BulkRowDraft {
  studentId: string;
  studentName: string;
  studentCode: string;
  email: string;
  batchId: string;
  courseId: string;
  totalClasses: string;
  attendedClasses: string;
  leaves: string;
  remarks: string;
}

export function BulkBatchAttendancePanel({
  students,
  batches,
  courses,
  summaries,
  settings,
  canEdit,
  initialBatchId,
  onBulkSave,
  onClose
}: BulkBatchAttendancePanelProps) {
  const [selectedBatchId, setSelectedBatchId] = useState<string>(
    initialBatchId && initialBatchId !== "all" ? initialBatchId : batches[0]?.id || ""
  );
  const [month, setMonth] = useState<string>(new Date().toISOString().slice(0, 7));
  const [defaultTotalClasses, setDefaultTotalClasses] = useState<string>("22");
  const [rows, setRows] = useState<BulkRowDraft[]>([]);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [noticeMsg, setNoticeMsg] = useState("");

  const batchStudents = useMemo(
    () => students.filter((s) => s.batchId === selectedBatchId && s.status !== "Dropped"),
    [students, selectedBatchId]
  );

  useEffect(() => {
    const nextRows: BulkRowDraft[] = batchStudents.map((st) => {
      const existing = summaries.find((r) => r.studentId === st.id && r.month === month);
      return {
        studentId: st.id,
        studentName: st.name,
        studentCode: st.studentIdAuto || st.id,
        email: st.email,
        batchId: st.batchId,
        courseId: st.courseId,
        totalClasses: existing ? String(existing.totalClasses) : defaultTotalClasses || "22",
        attendedClasses: existing ? String(existing.attendedClasses) : "0",
        leaves: existing ? String(existing.leaves || 0) : "0",
        remarks: existing?.remarks || ""
      };
    });
    setRows(nextRows);
    setErrorMsg("");
  }, [batchStudents, month, summaries]);

  const updateRow = (idx: number, field: keyof BulkRowDraft, val: string) => {
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, [field]: val } : r)));
  };

  const handleApplyTotalToAll = () => {
    const num = Math.max(1, Math.round(Number(defaultTotalClasses || 22)));
    setRows((prev) => prev.map((r) => ({ ...r, totalClasses: String(num) })));
  };

  const handleDownloadTemplateCsv = () => {
    const header = ["studentCode", "studentName", "email", "totalClasses", "attendedClasses", "leaves", "remarks"];
    const lines = [header.join(",")];
    for (const r of rows) {
      const esc = (s: string) => `"${String(s || "").replace(/"/g, '""')}"`;
      lines.push(
        [
          esc(r.studentCode),
          esc(r.studentName),
          esc(r.email),
          r.totalClasses || "22",
          r.attendedClasses || "0",
          r.leaves || "0",
          esc(r.remarks)
        ].join(",")
      );
    }
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `attendance_${selectedBatchId || "batch"}_${month}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const parseCsvRows = (csvText: string): string[][] => {
    const out: string[][] = [];
    let currentRow: string[] = [];
    let currentField = "";
    let inQuotes = false;

    for (let i = 0; i < csvText.length; i++) {
      const ch = csvText[i];
      if (inQuotes) {
        if (ch === '"' && csvText[i + 1] === '"') {
          currentField += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          currentField += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        currentRow.push(currentField.trim());
        currentField = "";
      } else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && csvText[i + 1] === "\n") i++;
        currentRow.push(currentField.trim());
        if (currentRow.some((cell) => cell !== "")) {
          out.push(currentRow);
        }
        currentRow = [];
        currentField = "";
      } else {
        currentField += ch;
      }
    }
    if (currentField !== "" || currentRow.length > 0) {
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell !== "")) out.push(currentRow);
    }
    return out;
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setErrorMsg("");
    setNoticeMsg("");

    try {
      let matrix: string[][] = [];
      if (file.name.toLowerCase().endsWith(".xlsx")) {
        const buf = await file.arrayBuffer();
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(buf);
        const sheet = workbook.worksheets[0];
        if (!sheet) {
          setErrorMsg("Uploaded Excel workbook contains no worksheets.");
          return;
        }
        sheet.eachRow((row) => {
          const vals = (row.values as any[]).slice(1).map((v) => String(v ?? "").trim());
          if (vals.some((v) => v !== "")) matrix.push(vals);
        });
      } else {
        const text = await file.text();
        matrix = parseCsvRows(text);
      }

      if (matrix.length < 2) {
        setErrorMsg("Import file must include a header row and at least one student row.");
        return;
      }

      const headers = matrix[0].map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ""));
      const colIdx = {
        code: headers.findIndex((h) => ["studentcode", "studentidauto", "studentid", "regid", "id"].includes(h)),
        email: headers.findIndex((h) => ["email", "studentemail"].includes(h)),
        name: headers.findIndex((h) => ["studentname", "name"].includes(h)),
        total: headers.findIndex((h) => ["totalclasses", "total"].includes(h)),
        attended: headers.findIndex((h) => ["attendedclasses", "attended", "present"].includes(h)),
        leaves: headers.findIndex((h) => ["leaves", "leave"].includes(h)),
        remarks: headers.findIndex((h) => ["remarks", "notes", "comment"].includes(h))
      };

      if (colIdx.total === -1 || colIdx.attended === -1) {
        setErrorMsg("Import columns must include 'totalClasses' and 'attendedClasses'.");
        return;
      }

      let matchedCount = 0;
      let invalidCount = 0;
      const updatedRows = [...rows];

      for (let r = 1; r < matrix.length; r++) {
        const line = matrix[r];
        const codeVal = colIdx.code >= 0 ? (line[colIdx.code] || "").toLowerCase() : "";
        const emailVal = colIdx.email >= 0 ? (line[colIdx.email] || "").toLowerCase() : "";
        const nameVal = colIdx.name >= 0 ? (line[colIdx.name] || "").toLowerCase() : "";

        const rowIndex = updatedRows.findIndex(
          (target) =>
            (codeVal && (target.studentCode.toLowerCase() === codeVal || target.studentId.toLowerCase() === codeVal)) ||
            (emailVal && target.email.toLowerCase() === emailVal) ||
            (nameVal && target.studentName.toLowerCase() === nameVal)
        );
        if (rowIndex === -1) continue;

        const total = Math.round(Number(line[colIdx.total] || 0));
        const attended = Math.round(Number(line[colIdx.attended] || 0));
        const leavesVal = colIdx.leaves >= 0 ? Math.max(0, Math.round(Number(line[colIdx.leaves] || 0))) : 0;

        if (!Number.isFinite(total) || total < 1 || !Number.isFinite(attended) || attended < 0 || attended > total) {
          invalidCount++;
          continue;
        }

        updatedRows[rowIndex] = {
          ...updatedRows[rowIndex],
          totalClasses: String(total),
          attendedClasses: String(attended),
          leaves: String(Math.min(total, leavesVal)),
          remarks: colIdx.remarks >= 0 ? line[colIdx.remarks] || updatedRows[rowIndex].remarks : updatedRows[rowIndex].remarks
        };
        matchedCount++;
      }

      setRows(updatedRows);
      setNoticeMsg(
        `Imported ${matchedCount} student row(s) from ${file.name}${
          invalidCount > 0 ? ` (${invalidCount} skipped due to attended > total or invalid counts)` : ""
        }. Review and click Save Batch Attendance.`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to parse imported CSV/Excel file.");
    }
  };

  const handleSaveAll = async () => {
    if (!canEdit) return;
    setErrorMsg("");
    setNoticeMsg("");

    if (!/^\d{4}-\d{2}$/.test(month)) {
      setErrorMsg("Select a valid month (YYYY-MM).");
      return;
    }
    if (rows.length === 0) {
      setErrorMsg("No active students found in the selected batch.");
      return;
    }

    const validated: Array<{
      studentId: string;
      studentName: string;
      batchId: string;
      courseId: string;
      totalClasses: number;
      attendedClasses: number;
      leaves: number;
      remarks?: string;
    }> = [];

    for (const r of rows) {
      const total = Math.round(Number(r.totalClasses));
      const attended = Math.round(Number(r.attendedClasses));
      const leavesNum = Math.max(0, Math.round(Number(r.leaves || 0)));
      if (!Number.isFinite(total) || total < 1) {
        setErrorMsg(`${r.studentName}: Total classes must be at least 1.`);
        return;
      }
      if (!Number.isFinite(attended) || attended < 0 || attended > total) {
        setErrorMsg(`${r.studentName}: Attended classes (${attended}) cannot exceed total classes (${total}).`);
        return;
      }
      if (leavesNum > total) {
        setErrorMsg(`${r.studentName}: Leaves (${leavesNum}) cannot exceed total classes (${total}).`);
        return;
      }
      validated.push({
        studentId: r.studentId,
        studentName: r.studentName,
        batchId: r.batchId,
        courseId: r.courseId,
        totalClasses: total,
        attendedClasses: attended,
        leaves: leavesNum,
        remarks: r.remarks.trim()
      });
    }

    const batchObj = batches.find((b) => b.id === selectedBatchId);
    setSaving(true);
    try {
      const count = await onBulkSave(month, batchObj?.name || selectedBatchId, validated);
      setNoticeMsg(`Saved monthly attendance summaries for ${count} student(s) (${month}).`);
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to save batch attendance.");
    } finally {
      setSaving(false);
    }
  };

  const selectedBatch = batches.find((b) => b.id === selectedBatchId);
  const selectedCourse = courses.find((c) => c.id === selectedBatch?.courseId);

  return (
    <div className="erp-subcard p-5 space-y-4 border-[var(--erp-primary-soft-border)]">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-erp-border pb-3.5">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-[10px] bg-[var(--erp-primary-soft)] text-erp-primary">
            <Users className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-erp-ink">
              Batch Monthly Attendance Entry &amp; Import
            </h3>
            <p className="text-xs text-erp-muted">
              Enter or import monthly class totals per batch (no duplicate student-month entries).
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="erp-btn-secondary px-3 py-1.5 text-xs font-semibold"
        >
          Close Bulk View
        </button>
      </div>

      {/* Batch + Month + Import Controls */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
        <div className="md:col-span-4 space-y-1">
          <label className="text-[10px] font-semibold uppercase tracking-wider text-erp-muted">
            Select Batch
          </label>
          <select
            value={selectedBatchId}
            onChange={(e) => setSelectedBatchId(e.target.value)}
            className="erp-input w-full px-3 py-2 text-xs font-semibold"
          >
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.trainer})
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-2 space-y-1">
          <label className="text-[10px] font-semibold uppercase tracking-wider text-erp-muted">
            Month (YYYY-MM)
          </label>
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="erp-input w-full px-2.5 py-2 text-xs font-mono"
          />
        </div>

        {canEdit && (
          <div className="md:col-span-3 flex items-end gap-1.5">
            <div className="flex-1 space-y-1">
              <label className="text-[10px] font-semibold uppercase tracking-wider text-erp-muted">
                Default Classes
              </label>
              <input
                type="number"
                min={1}
                value={defaultTotalClasses}
                onChange={(e) => setDefaultTotalClasses(e.target.value)}
                className="erp-input w-full px-2.5 py-2 text-xs font-mono tabular-nums"
              />
            </div>
            <button
              type="button"
              onClick={handleApplyTotalToAll}
              className="erp-btn-secondary px-2.5 py-2 text-[11px] font-semibold whitespace-nowrap shrink-0"
            >
              Apply All
            </button>
          </div>
        )}

        <div className="md:col-span-3 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={handleDownloadTemplateCsv}
            disabled={rows.length === 0}
            className="erp-btn-secondary px-2.5 py-2 text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" /> CSV Template
          </button>

          {canEdit && (
            <label className="erp-btn-secondary px-2.5 py-2 text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer">
              <Upload className="w-3.5 h-3.5 text-erp-primary" />
              <span>Import CSV/XLSX</span>
              <input
                type="file"
                accept=".csv,.xlsx"
                className="hidden"
                onChange={handleImportFile}
              />
            </label>
          )}
        </div>
      </div>

      {selectedCourse && (
        <div className="text-[11px] text-erp-muted flex flex-wrap items-center gap-2">
          <span className="font-semibold text-erp-ink">{selectedCourse.name}</span>
          <span>&middot;</span>
          <span>Trainer: {selectedBatch?.trainer}</span>
          <span>&middot;</span>
          <span className="font-mono tabular-nums">{rows.length} active student(s)</span>
        </div>
      )}

      {errorMsg && (
        <div className="bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] text-[var(--erp-danger-ink)] px-3.5 py-2.5 rounded-[10px] text-xs font-semibold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {noticeMsg && (
        <div className="bg-[var(--erp-success-soft)] border border-[var(--erp-success-border)] text-[var(--erp-success-ink)] px-3.5 py-2.5 rounded-[10px] text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{noticeMsg}</span>
        </div>
      )}

      <div className="erp-table-wrap overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="erp-table-head text-[10px] uppercase tracking-wider font-bold">
              <th className="p-3">Student</th>
              <th className="p-3 w-24 text-center">Total Classes</th>
              <th className="p-3 w-24 text-center">Attended</th>
              <th className="p-3 w-20 text-center">Leaves</th>
              <th className="p-3 text-center">Absent</th>
              <th className="p-3 text-center">Attendance %</th>
              <th className="p-3">Remarks</th>
            </tr>
          </thead>
          <tbody>
            {rows.length > 0 ? (
              rows.map((row, idx) => {
                const t = Math.max(0, Math.round(Number(row.totalClasses || 0)));
                const a = Math.max(0, Math.round(Number(row.attendedClasses || 0)));
                const abs = Math.max(0, t - a);
                const pct = t > 0 && a <= t ? Number(((a / t) * 100).toFixed(2)) : null;
                const badge = computeAttendanceBadge(pct, settings);
                const invalidRow = t < 1 || a > t;

                return (
                  <tr key={row.studentId} className="erp-table-row text-erp-ink">
                    <td className="p-3">
                      <div className="font-semibold text-erp-ink">{row.studentName}</div>
                      <div className="text-[10px] font-mono text-erp-muted">{row.studentCode}</div>
                    </td>
                    <td className="p-2.5 text-center">
                      <input
                        type="number"
                        min={1}
                        disabled={!canEdit}
                        value={row.totalClasses}
                        onChange={(e) => updateRow(idx, "totalClasses", e.target.value)}
                        className="erp-input w-20 px-2 py-1 text-center font-mono tabular-nums text-xs disabled:opacity-60"
                      />
                    </td>
                    <td className="p-2.5 text-center">
                      <input
                        type="number"
                        min={0}
                        disabled={!canEdit}
                        value={row.attendedClasses}
                        onChange={(e) => updateRow(idx, "attendedClasses", e.target.value)}
                        className={`erp-input w-20 px-2 py-1 text-center font-mono tabular-nums text-xs disabled:opacity-60 ${
                          invalidRow ? "border-[var(--erp-danger)] text-[var(--erp-danger-ink)]" : ""
                        }`}
                      />
                    </td>
                    <td className="p-2.5 text-center">
                      <input
                        type="number"
                        min={0}
                        disabled={!canEdit}
                        value={row.leaves}
                        onChange={(e) => updateRow(idx, "leaves", e.target.value)}
                        className="erp-input w-16 px-2 py-1 text-center font-mono tabular-nums text-xs disabled:opacity-60"
                      />
                    </td>
                    <td className="p-3 text-center font-mono tabular-nums text-erp-muted">
                      {invalidRow ? "—" : abs}
                    </td>
                    <td className="p-3 text-center whitespace-nowrap">
                      {invalidRow ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[var(--erp-danger-soft)] text-[var(--erp-danger-ink)] border border-[var(--erp-danger-border)]">
                          Invalid (&gt; Total)
                        </span>
                      ) : (
                        <span
                          className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold border font-mono tabular-nums ${badge.badgeClass}`}
                        >
                          {pct !== null ? `${pct.toFixed(1)}% · ${badge.label}` : "No Data"}
                        </span>
                      )}
                    </td>
                    <td className="p-2.5">
                      <input
                        type="text"
                        disabled={!canEdit}
                        maxLength={500}
                        placeholder="Optional remarks..."
                        value={row.remarks}
                        onChange={(e) => updateRow(idx, "remarks", e.target.value)}
                        className="erp-input w-full min-w-[140px] px-2.5 py-1 text-xs disabled:opacity-60"
                      />
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={7} className="p-8 text-center text-erp-muted">
                  No active students enrolled in this batch.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {canEdit && rows.length > 0 && (
        <div className="flex justify-end pt-1">
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveAll}
            className="erp-btn-primary px-5 py-2 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>{saving ? "Saving Batch Summaries..." : `Save Batch Attendance (${rows.length})`}</span>
          </button>
        </div>
      )}
    </div>
  );
}
