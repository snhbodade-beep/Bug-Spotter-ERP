import React, { useState, useEffect, useRef } from "react";
import {
  Coins,
  Printer,
  FileCheck,
  Download
} from "lucide-react";
import { Course, Batch, Student, FeePayment, ExportFilters, ExportScope, User } from "../types";
import {
  addPaise,
  calcTaxBreakdownPaise,
  formatINRFromPaise,
  paiseToInputRupees,
  safePaise,
  subPaise,
  toPaise
} from "../utils/money";
import { clearFormDraft, loadFormDraft, saveFormDraft } from "../utils/authSecurity";
import { canEditRecord } from "../utils/rbac";

interface ReceiptDeskModuleProps {
  currentUser?: User | null;
  students: Student[];
  courses: Course[];
  batches: Batch[];
  payments: FeePayment[];
  onCollectPayment: (payload: any) => void;
  instituteSettings: any;
  canCollect?: boolean;
  draftUserEmail?: string | null;
  onOpenExport?: (opts: {
    scope?: ExportScope;
    filters?: ExportFilters;
    selectedIds?: string[];
  }) => void;
}

const DRAFT_KEY = "receipt-payment";

export default function ReceiptDeskModule({
  currentUser,
  students,
  courses,
  batches,
  payments,
  onCollectPayment,
  instituteSettings,
  canCollect = true,
  draftUserEmail,
  onOpenExport
}: ReceiptDeskModuleProps) {
  const [selectedStudentId, setSelectedStudentId] = useState("");
  const [selectedPaymentIds, setSelectedPaymentIds] = useState<string[]>([]);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [targetInstallment, setTargetInstallment] = useState<any>(null);
  const [selectedReceiptForInvoice, setSelectedReceiptForInvoice] = useState<FeePayment | null>(null);

  // Form payment variables (amount stored as string in rupees for input, converted to integer paise on submit)
  const [payAmountInput, setPayAmountInput] = useState("0");
  const [payMethod, setPayMethod] = useState<"UPI" | "Cash" | "Card" | "Bank Transfer">("UPI");
  const [payTxnId, setPayTxnId] = useState("");
  const [payNotes, setPayNotes] = useState("");
  const [paymentError, setPaymentError] = useState("");

  const draftInitRef = useRef(false);

  // Restore draft
  useEffect(() => {
    if (!draftUserEmail) {
      draftInitRef.current = true;
      return;
    }
    const saved = loadFormDraft(draftUserEmail, DRAFT_KEY);
    if (saved) {
      if (saved.selectedStudentId !== undefined) setSelectedStudentId(saved.selectedStudentId);
      if (saved.targetInstallment !== undefined) setTargetInstallment(saved.targetInstallment);
      if (saved.payAmountInput !== undefined) setPayAmountInput(String(saved.payAmountInput));
      if (saved.payMethod !== undefined) setPayMethod(saved.payMethod);
      if (saved.payTxnId !== undefined) setPayTxnId(saved.payTxnId);
      if (saved.payNotes !== undefined) setPayNotes(saved.payNotes);
      if (canCollect && saved.showPaymentModal) setShowPaymentModal(true);
    }
    draftInitRef.current = true;
  }, [draftUserEmail, canCollect]);

  const hasUnsavedPaymentDraft = Boolean(
    showPaymentModal && (payTxnId.trim() || payNotes.trim() || Number(payAmountInput) > 0)
  );

  useEffect(() => {
    if (!draftInitRef.current || !draftUserEmail || !canCollect) return;
    if (hasUnsavedPaymentDraft) {
      saveFormDraft(draftUserEmail, DRAFT_KEY, {
        selectedStudentId,
        showPaymentModal,
        targetInstallment,
        payAmountInput,
        payMethod,
        payTxnId,
        payNotes
      });
    } else if (!showPaymentModal) {
      clearFormDraft(draftUserEmail, DRAFT_KEY);
    }
  });

  useEffect(() => {
    const handleFlush = () => {
      if (draftUserEmail && canCollect && hasUnsavedPaymentDraft) {
        saveFormDraft(draftUserEmail, DRAFT_KEY, {
          selectedStudentId,
          showPaymentModal,
          targetInstallment,
          payAmountInput,
          payMethod,
          payTxnId,
          payNotes
        });
      }
    };
    window.addEventListener("bugspotter:flush-drafts", handleFlush);
    return () => window.removeEventListener("bugspotter:flush-drafts", handleFlush);
  });

  const student = students.find((s) => s.id === selectedStudentId);
  const canCollectForStudent = canCollect && (!currentUser || !student || canEditRecord(currentUser, student));
  const course = student ? courses.find((c) => c.id === student.courseId) : null;
  const batch = student ? batches.find((b) => b.id === student.batchId) : null;

  const studentPaymentsSumPaise = student
    ? student.installments?.filter((i) => i.status === "Paid")?.reduce((a, b) => addPaise(a, b.amount), 0) || 0
    : 0;
  const studentDueBalancePaise = student
    ? Math.max(0, subPaise(safePaise(student.netPayable), studentPaymentsSumPaise))
    : 0;

  const handleLaunchPayment = (inst: any) => {
    if (!canCollectForStudent) return;
    setPaymentError("");
    setTargetInstallment(inst);
    setPayAmountInput(paiseToInputRupees(inst.amount));
    setPayTxnId("");
    setPayNotes("");
    setShowPaymentModal(true);
  };

  const handleProcessCollectionSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!student || !canCollect) return;
    setPaymentError("");

    let amountPaise = 0;
    try {
      amountPaise = toPaise(payAmountInput);
    } catch {
      setPaymentError("Enter a valid rupee amount.");
      return;
    }
    if (amountPaise <= 0) {
      setPaymentError("Payment amount must be greater than ₹0.");
      return;
    }

    onCollectPayment({
      studentId: student.id,
      installmentId: targetInstallment?.id || null,
      amountPaid: amountPaise,
      paymentMethod: payMethod,
      transactionId: payTxnId,
      notes: payNotes || "Payment of installment tranche."
    });

    clearFormDraft(draftUserEmail, DRAFT_KEY);
    setShowPaymentModal(false);
    setTargetInstallment(null);
  };

  const triggerBrowserPrint = () => {
    window.print();
  };

  const invoiceTaxBreakdown = selectedReceiptForInvoice
    ? calcTaxBreakdownPaise(
        safePaise(selectedReceiptForInvoice.amountPaid),
        Number(instituteSettings?.taxRate ?? 18)
      )
    : null;

  return (
    <div id="receipt-desk-module" className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* LEFT COLUMN: Student Fee Desk Core */}
        <div className="lg:col-span-7 space-y-6">
          <div className="erp-card p-6 space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-[10px] bg-[var(--erp-primary-soft)] text-erp-primary">
                <Coins className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-erp-ink">Fee Accounts Desk</h3>
            </div>

            <p className="text-xs text-erp-muted">
              Select an enrolled student to review payment plans, clear overdue tranches, and generate automated vouchers.
            </p>

            <div className="relative">
              <label className="text-[10px] font-bold text-erp-muted uppercase tracking-wider block mb-1.5">
                Select Active Student Profile
              </label>
              <select
                value={selectedStudentId}
                onChange={(e) => setSelectedStudentId(e.target.value)}
                className="erp-input w-full px-3 py-2 text-sm"
              >
                <option value="">-- Choose student profile to investigate --</option>
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({courses.find((c) => c.id === s.courseId)?.code})
                  </option>
                ))}
              </select>
            </div>

            {student && (
              <div className="erp-subcard border-[var(--erp-primary-soft-border)] p-4 space-y-3.5">
                <div className="flex justify-between items-start">
                  <div>
                    <h4 className="text-sm font-bold text-erp-ink">{student.name}</h4>
                    <p className="text-[10px] text-erp-muted uppercase">
                      {course?.name} • Timings: {batch?.timings}
                    </p>
                  </div>
                  <span
                    className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-md border ${
                      student.status === "Active"
                        ? "bg-[var(--erp-success-soft)] text-[var(--erp-success-ink)] border-[var(--erp-success-border)]"
                        : "bg-[var(--erp-danger-soft)] text-[var(--erp-danger-ink)] border-[var(--erp-danger-border)]"
                    }`}
                  >
                    {student.status}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-3 border-t border-erp-border pt-3 text-center">
                  <div>
                    <span className="text-[10px] text-erp-muted block uppercase font-medium">Net Price</span>
                    <span className="text-xs font-bold text-erp-ink font-mono tabular-nums">
                      {formatINRFromPaise(student.netPayable)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-erp-muted block uppercase font-medium">Sum Cleared</span>
                    <span className="text-xs font-bold text-[var(--erp-success-ink)] font-mono tabular-nums">
                      {formatINRFromPaise(studentPaymentsSumPaise)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-erp-muted block uppercase font-bold">Outstanding</span>
                    <span className="text-xs font-bold text-erp-ink font-mono tabular-nums bg-erp-card border border-erp-border px-2 py-0.5 rounded inline-block">
                      {formatINRFromPaise(studentDueBalancePaise)}
                    </span>
                  </div>
                </div>

                <div className="pt-2">
                  <h5 className="text-[10px] font-bold text-erp-muted uppercase tracking-wider mb-2">
                    Dues Milestones:
                  </h5>
                  <div className="space-y-2">
                    {student.installments.map((inst, idx) => {
                      const isOverdue = inst.status === "Overdue";
                      return (
                        <div
                          key={inst.id || idx}
                          className="bg-erp-card p-3 border border-erp-border rounded-[12px] flex justify-between items-center text-xs"
                        >
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-erp-ink">Tranche #{idx + 1}</span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                                  inst.status === "Paid"
                                    ? "bg-[var(--erp-success-soft)] text-[var(--erp-success-ink)]"
                                    : isOverdue
                                    ? "bg-[var(--erp-danger-soft)] text-[var(--erp-danger-ink)]"
                                    : "bg-[var(--erp-warning-soft)] text-[var(--erp-warning-ink)]"
                                }`}
                              >
                                {inst.status}
                              </span>
                            </div>
                            <div className="text-[10px] text-erp-muted mt-0.5 font-mono">Due date: {inst.dueDate}</div>
                          </div>

                          <div className="flex items-center gap-3">
                            <span className="font-bold text-erp-ink font-mono tabular-nums">
                              {formatINRFromPaise(inst.amount)}
                            </span>
                            {inst.status !== "Paid" ? (
                              canCollectForStudent ? (
                                <button
                                  onClick={() => handleLaunchPayment(inst)}
                                  className="erp-btn-primary px-3 py-1.5 text-[11px] font-bold whitespace-nowrap"
                                >
                                  Record Pay
                                </button>
                              ) : (
                                <span className="text-[10px] text-erp-muted font-semibold">
                                  {canCollect ? "Own records only" : "View Only"}
                                </span>
                              )
                            ) : (
                              <span className="text-[var(--erp-success-ink)] font-bold text-xs">✓ Clear</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN: RECEIPT ACCOUNTANT HISTORY */}
        <div className="lg:col-span-5 space-y-6">
          <div className="erp-card p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-[10px] bg-[var(--erp-primary-soft)] text-erp-primary">
                  <FileCheck className="w-5 h-5" />
                </div>
                <h3 className="text-base font-bold text-erp-ink">Payment Receipts Cache</h3>
              </div>
              {onOpenExport && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenExport({
                      scope: selectedPaymentIds.length > 0 ? "selected" : selectedStudentId ? "filtered" : "all",
                      selectedIds: selectedPaymentIds,
                      filters: selectedStudentId ? { studentQuery: student?.name } : {}
                    })
                  }
                  className="erp-btn-secondary px-3 py-1.5 text-[11px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>{selectedPaymentIds.length > 0 ? `Export (${selectedPaymentIds.length})` : "Export Payments"}</span>
                </button>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 text-xs text-erp-muted">
              <span>
                Recent fee installments received from Bug Spotter trainees. Click invoice icon to launch tax invoice overlay.
              </span>
              {onOpenExport && payments.length > 0 && (
                <label className="inline-flex items-center gap-1.5 text-[11px] text-erp-muted cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={selectedPaymentIds.length === payments.length && payments.length > 0}
                    onChange={(e) =>
                      setSelectedPaymentIds(e.target.checked ? payments.map((p) => p.id) : [])
                    }
                    className="rounded border-erp-border accent-[var(--erp-primary)]"
                  />
                  <span>All</span>
                </label>
              )}
            </div>

            <div className="divide-y divide-erp-border max-h-[480px] overflow-y-auto pr-1">
              {payments.length > 0 ? (
                payments.map((pay) => (
                  <div
                    key={pay.id}
                    className="py-3 flex justify-between items-center text-xs gap-3 hover:bg-[var(--erp-bg-subtle)] px-2 rounded-[10px] transition-colors"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      {onOpenExport && (
                        <input
                          type="checkbox"
                          aria-label={`Select payment ${pay.receiptNumber}`}
                          checked={selectedPaymentIds.includes(pay.id)}
                          onChange={(e) =>
                            setSelectedPaymentIds((prev) =>
                              e.target.checked ? [...prev, pay.id] : prev.filter((id) => id !== pay.id)
                            )
                          }
                          className="mt-1 rounded border-erp-border accent-[var(--erp-primary)]"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="font-bold text-erp-ink truncate">{pay.studentName}</div>
                        <div className="text-erp-muted text-[10px] truncate max-w-[200px]">{pay.courseName}</div>
                        <div className="text-[10px] text-erp-muted mt-1">
                          Paid {pay.paymentDate} via {pay.paymentMethod}
                        </div>
                      </div>
                    </div>

                    <div className="text-right flex flex-col items-end shrink-0">
                      <span className="font-bold text-erp-ink font-mono tabular-nums">
                        {formatINRFromPaise(pay.amountPaid)}
                      </span>
                      <button
                        onClick={() => setSelectedReceiptForInvoice(pay)}
                        className="text-erp-primary hover:underline font-bold text-[10px] flex items-center gap-1 mt-1 shrink-0"
                      >
                        <Printer className="w-3.5 h-3.5" /> View Tax Invoice
                      </button>
                    </div>
                  </div>
                ))
              ) : (
                <p className="text-xs text-erp-muted py-6 text-center">No fee payments captured in the cash ledger.</p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* MODAL: COLLECT PAYMENT INPUT DIALOG */}
      {showPaymentModal && canCollect && (
        <div className="fixed inset-0 bg-[#040b14]/75 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="erp-card w-full max-w-md overflow-hidden">
            <div className="p-5 border-b border-erp-border bg-[var(--erp-bg-subtle)] flex justify-between items-center">
              <h4 className="font-bold text-erp-ink text-sm">Collect Student Payment</h4>
              <button
                onClick={() => setShowPaymentModal(false)}
                className="text-erp-muted hover:text-erp-ink font-bold text-lg"
              >
                &times;
              </button>
            </div>

            <form onSubmit={handleProcessCollectionSubmit} className="p-5 space-y-4">
              {paymentError && (
                <div className="bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] text-[var(--erp-danger-ink)] px-3 py-2 rounded-[10px] text-xs font-semibold">
                  {paymentError}
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-[10px] font-bold text-erp-muted uppercase">Payment Amount (INR) *</label>
                <input
                  type="number"
                  step="0.01"
                  min="1"
                  required
                  value={payAmountInput}
                  onChange={(e) => setPayAmountInput(e.target.value)}
                  className="erp-input w-full text-base px-3 py-2 font-mono tabular-nums text-erp-primary font-bold"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-bold text-erp-muted uppercase">Settlement Method *</label>
                <select
                  value={payMethod}
                  onChange={(e: any) => setPayMethod(e.target.value)}
                  className="erp-input w-full text-sm px-3 py-2"
                >
                  <option value="UPI">UPI Payment (GPay, PhonePe, Paytm)</option>
                  <option value="Cash">Cash (Over campus counter)</option>
                  <option value="Bank Transfer">Bank Transfer (NEFT, IMPS)</option>
                  <option value="Card">Terminal POS Card</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-bold text-erp-muted uppercase">
                  Transaction ID / Reference Number
                </label>
                <input
                  type="text"
                  placeholder="e.g. TXN48912882"
                  value={payTxnId}
                  onChange={(e) => setPayTxnId(e.target.value)}
                  className="erp-input w-full text-sm px-3 py-2 font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-bold text-erp-muted uppercase">Remarks notes</label>
                <input
                  type="text"
                  placeholder="e.g. Admission advance partial installment clear"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  className="erp-input w-full text-sm px-3 py-2"
                />
              </div>

              <div className="flex justify-end gap-2 text-xs pt-2">
                <button
                  type="button"
                  onClick={() => {
                    clearFormDraft(draftUserEmail, DRAFT_KEY);
                    setShowPaymentModal(false);
                  }}
                  className="erp-btn-secondary px-4 py-2 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="erp-btn-primary px-4 py-2 font-semibold"
                >
                  Disburse &amp; Record Voucher Clear
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* OVERLAY: TAX INVOICE PRINTABLE PREVIEW */}
      {selectedReceiptForInvoice && invoiceTaxBreakdown && (
        <div className="fixed inset-0 bg-[#040b14]/80 backdrop-blur-sm flex items-center justify-center p-4 z-50 overflow-y-auto">
          <div className="bg-white rounded-[16px] shadow-2xl w-full max-w-2xl border border-erp-border overflow-hidden my-4">
            <div
              className="p-4 text-white flex justify-between items-center print:hidden border-b border-cyan-400/20"
              style={{ background: "linear-gradient(135deg, #07121f 0%, #0b2233 100%)" }}
            >
              <span className="text-xs font-semibold">🐞 Bug Spotter Tax Invoice Voucher (Draft Model)</span>
              <div className="flex gap-2">
                <button
                  onClick={triggerBrowserPrint}
                  className="erp-btn px-3 py-1.5 bg-white/15 hover:bg-white/25 text-xs font-semibold inline-flex items-center gap-1.5 text-white"
                >
                  <Printer className="w-4 h-4" /> Print Tax Invoice
                </button>
                <button
                  onClick={() => setSelectedReceiptForInvoice(null)}
                  className="erp-btn px-3 py-1.5 bg-black/25 hover:bg-black/40 text-xs text-white/90"
                >
                  &times; Dismiss Preview
                </button>
              </div>
            </div>

            <div id="printable-tax-invoice" className="p-8 space-y-6 bg-white shrink text-slate-800">
              <div className="flex justify-between items-start border-b border-slate-200 pb-5">
                <div className="space-y-1 max-w-sm">
                  <div className="text-lg font-black tracking-tight text-slate-900 uppercase">
                    {instituteSettings.instituteName || "BUG SPOTTER SOFTWARE INSTITUTE"}
                  </div>
                  <div className="text-[10px] text-slate-500 leading-tight">
                    {instituteSettings.address} <br />
                    Phone: {instituteSettings.phone} • Support: {instituteSettings.email}
                  </div>
                </div>

                <div className="text-right space-y-1">
                  <div className="text-xs font-bold text-slate-400 block uppercase">Official Tax Receipt</div>
                  <div className="text-indigo-700 font-black font-mono text-sm">
                    {selectedReceiptForInvoice.receiptNumber}
                  </div>
                  <div className="text-[9px] text-slate-500 font-mono">
                    Date: {selectedReceiptForInvoice.paymentDate}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 text-[11px] bg-slate-50 p-4 rounded-lg">
                <div className="space-y-1">
                  <span className="text-slate-400 font-bold block uppercase tracking-wider">Candidate / Bill To:</span>
                  <span className="text-slate-800 text-xs font-bold block">{selectedReceiptForInvoice.studentName}</span>
                  <p className="text-slate-500">
                    Contact: {students.find((s) => s.id === selectedReceiptForInvoice.studentId)?.phone || "N/A"}
                  </p>
                </div>
                <div className="space-y-1">
                  <span className="text-slate-400 font-bold block uppercase tracking-wider">
                    Institution Accounts / Tax Detail:
                  </span>
                  <p className="text-slate-500 font-mono">GST Number: {instituteSettings.gstNumber}</p>
                  <p className="text-slate-500">Payment instrument: {selectedReceiptForInvoice.paymentMethod}</p>
                  {selectedReceiptForInvoice.transactionId && (
                    <p className="text-slate-500 font-mono">Txn ID: {selectedReceiptForInvoice.transactionId}</p>
                  )}
                </div>
              </div>

              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-300 text-slate-500 uppercase font-bold text-[10px] tracking-wider">
                    <th className="py-2">Curriculum / Tuition Item Description</th>
                    <th className="py-2 text-center">Tax Class</th>
                    <th className="py-2 text-right">Taxable rate</th>
                    <th className="py-2 text-right">Total sum (INR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <tr className="text-slate-700 font-medium">
                    <td className="py-3">
                      <span className="font-bold block text-slate-800">{selectedReceiptForInvoice.courseName}</span>
                      <span className="text-[10px] text-slate-400 block">
                        {selectedReceiptForInvoice.notes || "Professional classroom training tuition fees."}
                      </span>
                    </td>
                    <td className="py-3 text-center">CGST + SGST ({instituteSettings.taxRate}%)</td>
                    <td className="py-3 text-right font-mono tabular-nums">
                      {formatINRFromPaise(invoiceTaxBreakdown.taxablePaise)}
                    </td>
                    <td className="py-3 text-right font-bold font-mono tabular-nums">
                      {formatINRFromPaise(selectedReceiptForInvoice.amountPaid)}
                    </td>
                  </tr>
                </tbody>
              </table>

              <div className="border-t border-slate-200 pt-5 flex justify-end">
                <div className="w-64 space-y-2 text-[11px]">
                  <div className="flex justify-between text-slate-500">
                    <span>Taxable Base Value (Tax Exempt):</span>
                    <span className="font-mono tabular-nums">{formatINRFromPaise(invoiceTaxBreakdown.taxablePaise)}</span>
                  </div>
                  <div className="flex justify-between text-slate-500 pb-2 border-b border-slate-100">
                    <span>GST Proportion ({instituteSettings.taxRate}% Total):</span>
                    <span className="font-mono tabular-nums">{formatINRFromPaise(invoiceTaxBreakdown.taxPaise)}</span>
                  </div>
                  <div className="flex justify-between text-slate-800 font-bold text-sm">
                    <span>Aggregate Net Amount:</span>
                    <span className="text-emerald-700 font-mono tabular-nums">
                      {formatINRFromPaise(selectedReceiptForInvoice.amountPaid)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="pt-8 grid grid-cols-2 text-[10px] text-slate-400">
                <div>
                  <p className="font-semibold block mb-8 text-slate-500">Candidate Student Sign</p>
                  <div className="border-b border-dashed border-slate-200 w-32"></div>
                </div>
                <div className="text-right">
                  <p className="font-semibold block mb-8 text-slate-500">Authorized Spotter Signatory</p>
                  <div className="border-b border-dashed border-slate-200 w-32 ml-auto"></div>
                </div>
              </div>

              <div className="text-center text-[9px] text-slate-400 border-t border-slate-100 pt-3">
                This is a computer-generated tax transaction invoice. No physical signature required. Pun-Pimp IT zone headquarters.
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
