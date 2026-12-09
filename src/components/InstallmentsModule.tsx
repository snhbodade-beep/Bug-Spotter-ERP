import React, { useState, useMemo } from "react";
import {
  Clock,
  Search,
  Calendar,
  AlertCircle,
  Inbox,
  Coins
} from "lucide-react";
import { Student, Installment, Course } from "../types";
import { addPaise, formatINRFromPaise, safePaise } from "../utils/money";

interface InstallmentsModuleProps {
  students: Student[];
  courses: Course[];
  onUpdateStudent: (id: string, payload: any) => void;
}

export default function InstallmentsModule({
  students,
  courses
}: InstallmentsModuleProps) {
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "Paid" | "Pending" | "Partial" | "Overdue">("all");
  const [timeFilter, setTimeFilter] = useState<"all" | "overdue" | "dueToday" | "dueThisMonth">("all");

  const CURRENT_DATE_STR = "2026-06-02";

  const flattenedInstallments = useMemo(() => {
    const list: Array<{
      studentId: string;
      studentName: string;
      studentEmail: string;
      studentPhone: string;
      courseCode: string;
      installmentIndex: number;
      installment: Installment;
    }> = [];

    students.forEach((student) => {
      const course = courses.find((c) => c.id === student.courseId);
      student.installments?.forEach((inst, index) => {
        list.push({
          studentId: student.id,
          studentName: student.name,
          studentEmail: student.email,
          studentPhone: student.phone,
          courseCode: course?.code || "N/A",
          installmentIndex: index + 1,
          installment: inst
        });
      });
    });

    return list;
  }, [students, courses]);

  const filteredInstallments = useMemo(() => {
    return flattenedInstallments.filter((item) => {
      const { studentName, installment } = item;

      const matchesSearch =
        studentName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (installment.receiptNumber && installment.receiptNumber.toLowerCase().includes(searchTerm.toLowerCase()));

      const matchesStatus = statusFilter === "all" || installment.status === statusFilter;

      let matchesTime = true;
      if (timeFilter === "overdue") {
        matchesTime =
          installment.status === "Overdue" || (installment.status !== "Paid" && installment.dueDate < CURRENT_DATE_STR);
      } else if (timeFilter === "dueToday") {
        matchesTime = installment.dueDate === CURRENT_DATE_STR;
      } else if (timeFilter === "dueThisMonth") {
        matchesTime = installment.dueDate.startsWith("2026-06");
      }

      return matchesSearch && matchesStatus && matchesTime;
    });
  }, [flattenedInstallments, searchTerm, statusFilter, timeFilter]);

  const aggregates = useMemo(() => {
    let overdueSumPaise = 0;
    let pendingSumPaise = 0;
    let paidSumPaise = 0;
    let dueTodayCount = 0;

    flattenedInstallments.forEach((item) => {
      const { installment } = item;
      const amtPaise = safePaise(installment.amount);
      if (installment.status === "Paid") {
        paidSumPaise = addPaise(paidSumPaise, amtPaise);
      } else if (installment.status === "Overdue" || installment.dueDate < CURRENT_DATE_STR) {
        overdueSumPaise = addPaise(overdueSumPaise, amtPaise);
      } else {
        pendingSumPaise = addPaise(pendingSumPaise, amtPaise);
      }

      if (installment.dueDate === CURRENT_DATE_STR && installment.status !== "Paid") {
        dueTodayCount++;
      }
    });

    return {
      overdueSumPaise,
      pendingSumPaise,
      paidSumPaise,
      dueTodayCount,
      totalCount: flattenedInstallments.length
    };
  }, [flattenedInstallments]);

  return (
    <div id="installments-desk" className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="erp-kpi-card p-5 flex items-center justify-between gap-3">
          <div>
            <span className="text-[10px] text-erp-muted uppercase font-bold tracking-wider block">
              Total Scheduled Tranches
            </span>
            <span className="text-xl font-extrabold text-erp-ink font-mono tabular-nums mt-1 block">
              {aggregates.totalCount} Tranches
            </span>
            <span className="text-[10px] text-erp-muted mt-0.5 block">Aggregate scheduled count</span>
          </div>
          <div className="p-2.5 bg-[var(--erp-primary-soft)] text-erp-primary rounded-[12px] shrink-0">
            <Coins className="w-5 h-5" />
          </div>
        </div>

        <div className="erp-kpi-card p-5 flex items-center justify-between gap-3">
          <div>
            <span className="text-[10px] text-erp-muted uppercase font-bold tracking-wider block">
              🚨 Total Overdue Sum
            </span>
            <span className="text-xl font-extrabold text-[var(--erp-danger-ink)] font-mono tabular-nums mt-1 block">
              {formatINRFromPaise(aggregates.overdueSumPaise)}
            </span>
            <span className="text-[10px] text-[var(--erp-danger-ink)] mt-0.5 block">Exceeded due milestones</span>
          </div>
          <div className="p-2.5 bg-[var(--erp-danger-soft)] text-[var(--erp-danger)] rounded-[12px] shrink-0">
            <AlertCircle className="w-5 h-5" />
          </div>
        </div>

        <div className="erp-kpi-card p-5 flex items-center justify-between gap-3">
          <div>
            <span className="text-[10px] text-erp-muted uppercase font-bold tracking-wider block">
              Due Today ({CURRENT_DATE_STR})
            </span>
            <span className="text-xl font-extrabold text-[var(--erp-warning-ink)] font-mono tabular-nums mt-1 block">
              {aggregates.dueTodayCount} Milestones
            </span>
            <span className="text-[10px] text-erp-muted mt-0.5 block">Requires instant cashier follow-up</span>
          </div>
          <div className="p-2.5 bg-[var(--erp-warning-soft)] text-[var(--erp-warning)] rounded-[12px] shrink-0">
            <Clock className="w-5 h-5" />
          </div>
        </div>

        <div className="erp-kpi-card p-5 flex items-center justify-between gap-3">
          <div>
            <span className="text-[10px] text-erp-muted uppercase font-bold tracking-wider block">
              Expected Future Inflows
            </span>
            <span className="text-xl font-extrabold text-erp-ink font-mono tabular-nums mt-1 block">
              {formatINRFromPaise(aggregates.pendingSumPaise)}
            </span>
            <span className="text-[10px] text-erp-muted mt-0.5 block">Staged on student payment plans</span>
          </div>
          <div className="p-2.5 bg-[var(--erp-accent-soft)] text-[var(--erp-accent-ink)] rounded-[12px] shrink-0">
            <Calendar className="w-5 h-5" />
          </div>
        </div>
      </div>

      <div className="erp-card p-5 space-y-3.5">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-2">
          <div>
            <h3 className="text-sm font-bold text-erp-ink">Milestone Tranches Ledger</h3>
            <p className="text-xs text-erp-muted">
              Review, search and isolate installment due dates across enrolled trainees.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
          <div className="relative">
            <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-erp-muted">
              <Search className="w-3.5 h-3.5" />
            </span>
            <input
              type="text"
              placeholder="Query student name, receipt..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="erp-input w-full pl-9 pr-3 py-2 text-xs"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="erp-input px-3 py-2 select-none text-xs"
          >
            <option value="all">📁 Filter status (All Scheduled)</option>
            <option value="Paid">🟢 Cleared / Paid</option>
            <option value="Pending">🟡 Pending tranches</option>
            <option value="Partial">🔵 Partial Paid</option>
            <option value="Overdue">🔴 Overdue tranches</option>
          </select>

          <select
            value={timeFilter}
            onChange={(e) => setTimeFilter(e.target.value as any)}
            className="erp-input px-3 py-2 select-none text-xs"
          >
            <option value="all">📅 Filter period (All time)</option>
            <option value="overdue">⌛ Overdue milestones</option>
            <option value="dueToday">📅 Due precisely today</option>
            <option value="dueThisMonth">🗓️ Due active month (Jun 2026)</option>
          </select>

          <button
            onClick={() => {
              setSearchTerm("");
              setStatusFilter("all");
              setTimeFilter("all");
            }}
            className="erp-btn-secondary px-3 py-2 text-xs font-semibold text-center"
          >
            Reset Filters
          </button>
        </div>
      </div>

      <div className="erp-table-wrap overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="erp-table-head font-bold uppercase tracking-wider text-[10px]">
                <th className="p-3.5">Candidate / Phone</th>
                <th className="p-3.5">Course Code</th>
                <th className="p-3.5">Installment Index</th>
                <th className="p-3.5">Due Date Milestone</th>
                <th className="p-3.5 text-right">Tranche Amount</th>
                <th className="p-3.5 text-center">Milestone Status</th>
              </tr>
            </thead>
            <tbody>
              {filteredInstallments.length > 0 ? (
                filteredInstallments.map((item, index) => {
                  const { studentName, studentPhone, courseCode, installmentIndex, installment } = item;
                  const isOverdue =
                    installment.status === "Overdue" ||
                    (installment.status !== "Paid" && installment.dueDate < CURRENT_DATE_STR);

                  return (
                    <tr key={installment.id || index} className="erp-table-row">
                      <td className="p-3.5">
                        <div className="font-bold text-erp-ink">{studentName}</div>
                        <div className="text-[10px] text-erp-muted font-mono tabular-nums">{studentPhone}</div>
                      </td>

                      <td className="p-3.5">
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-mono bg-[var(--erp-bg-subtle)] border border-erp-border text-erp-ink font-bold uppercase">
                          {courseCode}
                        </span>
                      </td>

                      <td className="p-3.5">
                        <span className="font-medium text-erp-ink">Tranche #{installmentIndex}</span>
                      </td>

                      <td className="p-3.5">
                        <div className="flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-erp-muted shrink-0" />
                          <span
                            className={`font-mono ${
                              isOverdue ? "text-[var(--erp-danger-ink)] font-bold" : "text-erp-ink"
                            }`}
                          >
                            {installment.dueDate}
                          </span>
                        </div>
                      </td>

                      <td className="p-3.5 text-right font-bold font-mono tabular-nums text-erp-ink">
                        {formatINRFromPaise(installment.amount)}
                      </td>

                      <td className="p-3.5 text-center">
                        <span
                          className={`px-2.5 py-0.5 rounded-md text-[10px] font-bold border ${
                            installment.status === "Paid"
                              ? "bg-[var(--erp-success-soft)] text-[var(--erp-success-ink)] border-[var(--erp-success-border)]"
                              : isOverdue
                              ? "bg-[var(--erp-danger-soft)] text-[var(--erp-danger-ink)] border-[var(--erp-danger-border)]"
                              : "bg-[var(--erp-warning-soft)] text-[var(--erp-warning-ink)] border-[var(--erp-warning-border)]"
                          }`}
                        >
                          {installment.status === "Paid" ? "✓ Cleared" : isOverdue ? "⚠️ Overdue" : "⏳ Pending"}
                        </span>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={6} className="text-center p-12 text-erp-muted">
                    <div className="flex flex-col items-center justify-center space-y-2">
                      <Inbox className="w-8 h-8 text-erp-muted opacity-60" />
                      <span>No matching scheduled tranches found.</span>
                    </div>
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
