import React, { useState, useEffect, useRef } from "react";
import {
  TrendingDown,
  Plus,
  Search,
  Trash2,
  Calendar,
  Tag,
  CreditCard,
  DollarSign,
  Download,
  AlertTriangle
} from "lucide-react";
import { Expense, ExportFilters, ExportScope, User } from "../types";
import { addPaise, formatINRFromPaise, toPaise } from "../utils/money";
import { clearFormDraft, loadFormDraft, saveFormDraft } from "../utils/authSecurity";
import { canDeleteRecord, canEditRecord } from "../utils/rbac";
import { FINANCIAL_DELETE_BLOCK_MESSAGE } from "../utils/softDelete";

interface ExpenseModuleProps {
  currentUser?: User | null;
  expenses: Expense[];
  onAddExpense: (payload: any) => void;
  onUpdateExpense: (id: string, payload: any) => void;
  onDeleteExpense: (id: string) => Promise<void> | void;
  canWrite?: boolean;
  draftUserEmail?: string | null;
  onOpenExport?: (opts: {
    scope?: ExportScope;
    filters?: ExportFilters;
    selectedIds?: string[];
  }) => void;
}

const CATEGORIES = [
  "Rent",
  "Salaries",
  "Trainer Salaries",
  "Marketing",
  "Electricity",
  "Internet",
  "Software Subscription",
  "Office Supplies",
  "Travel",
  "Miscellaneous"
] as const;

const DRAFT_KEY = "expense-form";

export default function ExpenseModule({
  currentUser,
  expenses,
  onAddExpense,
  onUpdateExpense,
  onDeleteExpense,
  canWrite = true,
  draftUserEmail,
  onOpenExport
}: ExpenseModuleProps) {
  const [showForm, setShowForm] = useState(false);
  const [selectedExpenseIds, setSelectedExpenseIds] = useState<string[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState("all");
  const [formError, setFormError] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [ledgerDeleteNotice, setLedgerDeleteNotice] = useState("");

  // Form states
  const [category, setCategory] = useState<Expense["category"]>("Rent");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState("");
  const [vendor, setVendor] = useState("");
  const [paidTo, setPaidTo] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<Expense["paymentMethod"]>("Bank Transfer");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [status, setStatus] = useState<Expense["status"]>("Paid");

  // Bill upload state
  const [uploadedBillName, setUploadedBillName] = useState("");
  const [, setUploadedBillData] = useState<string>("");
  const [isDragging, setIsDragging] = useState(false);

  const draftInitRef = useRef(false);

  // Restore saved expense draft
  useEffect(() => {
    if (!draftUserEmail) {
      draftInitRef.current = true;
      return;
    }
    const saved = loadFormDraft(draftUserEmail, DRAFT_KEY);
    if (saved) {
      if (saved.category !== undefined) setCategory(saved.category);
      if (saved.description !== undefined) setDescription(saved.description);
      if (saved.amount !== undefined) setAmount(String(saved.amount));
      if (saved.date !== undefined) setDate(saved.date);
      if (saved.vendor !== undefined) setVendor(saved.vendor);
      if (saved.paidTo !== undefined) setPaidTo(saved.paidTo);
      if (saved.paymentMethod !== undefined) setPaymentMethod(saved.paymentMethod);
      if (saved.referenceNumber !== undefined) setReferenceNumber(saved.referenceNumber);
      if (saved.status !== undefined) setStatus(saved.status);
      if (saved.uploadedBillName !== undefined) setUploadedBillName(saved.uploadedBillName);
      if (canWrite && saved.showForm) setShowForm(true);
    }
    draftInitRef.current = true;
  }, [draftUserEmail, canWrite]);

  const hasUnsavedExpenseDraft = Boolean(
    showForm &&
      (description.trim() ||
        amount.trim() ||
        date ||
        vendor.trim() ||
        paidTo.trim() ||
        referenceNumber.trim() ||
        uploadedBillName)
  );

  const buildDraftPayload = () => ({
    showForm,
    category,
    description,
    amount,
    date,
    vendor,
    paidTo,
    paymentMethod,
    referenceNumber,
    status,
    uploadedBillName
  });

  useEffect(() => {
    if (!draftInitRef.current || !draftUserEmail || !canWrite) return;
    if (hasUnsavedExpenseDraft) {
      saveFormDraft(draftUserEmail, DRAFT_KEY, buildDraftPayload());
    } else if (!showForm) {
      clearFormDraft(draftUserEmail, DRAFT_KEY);
    }
  });

  useEffect(() => {
    const handleFlush = () => {
      if (draftUserEmail && canWrite && hasUnsavedExpenseDraft) {
        saveFormDraft(draftUserEmail, DRAFT_KEY, buildDraftPayload());
      }
    };
    window.addEventListener("bugspotter:flush-drafts", handleFlush);
    return () => window.removeEventListener("bugspotter:flush-drafts", handleFlush);
  });

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      processFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      processFile(e.target.files[0]);
    }
  };

  const processFile = (file: File) => {
    setUploadedBillName(file.name);
    const reader = new FileReader();
    reader.onloadend = () => {
      setUploadedBillData((reader.result as string) || "file-uploaded-placeholder");
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    setFormError("");

    if (!description.trim() || !amount.trim() || !vendor.trim()) {
      setFormError("Please provide description, amount, and vendor.");
      return;
    }

    let amountPaise = 0;
    try {
      amountPaise = toPaise(amount);
    } catch {
      setFormError("Enter a valid rupee amount.");
      return;
    }
    if (amountPaise <= 0) {
      setFormError("Expense amount must be greater than ₹0.");
      return;
    }

    onAddExpense({
      category,
      description: description.trim(),
      amount: amountPaise,
      date: date || new Date().toISOString().split("T")[0],
      vendor: vendor.trim(),
      paidTo: (paidTo || vendor).trim(),
      paymentMethod,
      referenceNumber: referenceNumber.trim(),
      status,
      uploadedBill: uploadedBillName ? `Bill: ${uploadedBillName}` : undefined
    });

    clearFormDraft(draftUserEmail, DRAFT_KEY);
    setDescription("");
    setAmount("");
    setDate("");
    setVendor("");
    setPaidTo("");
    setReferenceNumber("");
    setStatus("Paid");
    setUploadedBillName("");
    setUploadedBillData("");
    setShowForm(false);
  };

  const filteredExpenses = expenses.filter((exp) => {
    const matchesSearch =
      exp.description.toLowerCase().includes(searchTerm.toLowerCase()) ||
      exp.paidTo.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (exp.referenceNumber && exp.referenceNumber.toLowerCase().includes(searchTerm.toLowerCase()));

    const matchesCategory = selectedCategoryFilter === "all" || exp.category === selectedCategoryFilter;

    return matchesSearch && matchesCategory;
  });

  const totalFilteredSumPaise = filteredExpenses.reduce((acc, curr) => addPaise(acc, curr.amount), 0);

  return (
    <div id="expense-module" className="erp-card p-6 space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-erp-border pb-5">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-[var(--erp-danger-soft)] text-[var(--erp-danger)] rounded-[12px] shrink-0">
            <TrendingDown className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-erp-ink">Institute Expense Ledger</h2>
            <p className="text-xs text-erp-muted">
              Track operational overheads, rent, and cloud training environments.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {onOpenExport && (
            <button
              type="button"
              onClick={() => {
                const hasFilters = Boolean(searchTerm.trim() || selectedCategoryFilter !== "all");
                onOpenExport({
                  scope:
                    selectedExpenseIds.length > 0
                      ? "selected"
                      : hasFilters
                      ? "filtered"
                      : "all",
                  selectedIds: selectedExpenseIds,
                  filters: {
                    studentQuery: searchTerm.trim() || undefined,
                    status: selectedCategoryFilter !== "all" ? selectedCategoryFilter : undefined
                  }
                });
              }}
              className="erp-btn-secondary px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{selectedExpenseIds.length > 0 ? `Export (${selectedExpenseIds.length})` : "Export Report"}</span>
            </button>
          )}
          {canWrite && (
            <button
              onClick={() => setShowForm(!showForm)}
              className="erp-btn-primary px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" /> Record Campus Expense
            </button>
          )}
        </div>
      </div>

      {/* FORM: RECORD NEW EXPENSE */}
      {showForm && canWrite && (
        <form onSubmit={handleSubmit} className="erp-subcard p-5 space-y-4">
          {formError && (
            <div className="bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] text-[var(--erp-danger-ink)] px-3.5 py-2.5 rounded-[10px] text-xs font-semibold">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">Expense Category *</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as any)}
                className="erp-input w-full text-sm px-3 py-2"
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">Amount (INR) *</label>
              <input
                type="number"
                required
                min="0"
                step="0.01"
                placeholder="e.g. 15000"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="erp-input w-full text-sm px-3 py-2 font-mono tabular-nums"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">Posting Date</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="erp-input w-full text-sm px-3 py-2"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">Vendor *</label>
              <input
                type="text"
                required
                placeholder="e.g. Pune Utilities Corp"
                value={vendor}
                onChange={(e) => {
                  setVendor(e.target.value);
                  if (!paidTo) setPaidTo(e.target.value);
                }}
                className="erp-input w-full text-sm px-3 py-2"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                Paid To / Recipient
              </label>
              <input
                type="text"
                placeholder="e.g. Accounts Dept Head"
                value={paidTo}
                onChange={(e) => setPaidTo(e.target.value)}
                className="erp-input w-full text-sm px-3 py-2"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                Payment Method / Mode
              </label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as any)}
                className="erp-input w-full text-sm px-3 py-2"
              >
                <option value="Bank Transfer">Bank Transfer (NEFT/IMPS)</option>
                <option value="UPI">UPI (GPay/BHIM)</option>
                <option value="Cash">Cash Voucher Handout</option>
                <option value="Card">Card Swipe Payment</option>
                <option value="Cheque">Standard Cheque</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                Txn Reference / Cheque No.
              </label>
              <input
                type="text"
                placeholder="e.g. TXN_EXP_599182"
                value={referenceNumber}
                onChange={(e) => setReferenceNumber(e.target.value)}
                className="erp-input w-full text-sm px-3 py-2 font-mono"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">Voucher Status</label>
              <div className="flex gap-4 pt-2">
                <label className="flex items-center gap-1.5 text-xs text-erp-ink cursor-pointer">
                  <input
                    type="radio"
                    name="expstatus"
                    checked={status === "Paid"}
                    onChange={() => setStatus("Paid")}
                    className="accent-[var(--erp-primary)]"
                  />
                  <span>Disbursed (Paid)</span>
                </label>
                <label className="flex items-center gap-1.5 text-xs text-erp-ink cursor-pointer">
                  <input
                    type="radio"
                    name="expstatus"
                    checked={status === "Pending"}
                    onChange={() => setStatus("Pending")}
                    className="accent-[var(--erp-primary)]"
                  />
                  <span>Accrued (Pending)</span>
                </label>
              </div>
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
              Debit Description / Detail voucher *
            </label>
            <input
              type="text"
              required
              placeholder="e.g. May Month rent for Pune main training campus"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="erp-input w-full text-sm px-3 py-2"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider block">
              Upload Supporting Receipt / Bill
            </label>
            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={`border-2 border-dashed rounded-[12px] p-6 text-center transition-all cursor-pointer ${
                isDragging
                  ? "border-[var(--erp-primary)] bg-[var(--erp-primary-soft)]"
                  : uploadedBillName
                  ? "border-[var(--erp-success-border)] bg-[var(--erp-success-soft)]"
                  : "border-erp-border bg-[var(--erp-bg-card)] hover:bg-[var(--erp-bg-hover)]"
              }`}
              onClick={() => document.getElementById("file-bill-selector")?.click()}
            >
              <input
                id="file-bill-selector"
                type="file"
                className="hidden"
                accept="image/*,.pdf,.doc,.docx"
                onChange={handleFileSelect}
              />
              <div className="space-y-1">
                {uploadedBillName ? (
                  <div className="text-sm">
                    <span className="text-[var(--erp-success-ink)] font-semibold block">✓ Supporting Document Staged</span>
                    <span className="text-erp-muted text-xs font-mono break-all">{uploadedBillName}</span>
                    <span className="text-[10px] text-erp-muted block mt-1">(Click or drag new to overwrite)</span>
                  </div>
                ) : (
                  <div className="text-sm text-erp-muted">
                    <span className="text-erp-primary font-semibold block hover:underline">Click to browse receipt</span>
                    <span>or drag &amp; drop physical payment voucher here</span>
                    <span className="text-[10px] text-erp-muted block mt-1">Supports PDF, PNG, JPG up to 10MB</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 text-xs">
            <button
              type="button"
              onClick={() => {
                clearFormDraft(draftUserEmail, DRAFT_KEY);
                setShowForm(false);
              }}
              className="erp-btn-secondary px-4 py-2 font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="erp-btn-primary px-5 py-2 font-semibold"
            >
              Post Expense Voucher
            </button>
          </div>
        </form>
      )}

      {ledgerDeleteNotice && (
        <div
          role="alert"
          className="bg-[var(--erp-warning-soft)] border border-[var(--erp-warning-border)] text-[var(--erp-warning-ink)] px-4 py-3 rounded-[12px] text-xs font-semibold flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{ledgerDeleteNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setLedgerDeleteNotice("")}
            className="text-xs font-bold underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Query Filters Bar */}
      <div className="erp-subcard grid grid-cols-1 md:grid-cols-3 gap-3 p-4">
        <div className="relative">
          <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-erp-muted">
            <Search className="w-4 h-4" />
          </span>
          <input
            type="text"
            placeholder="Search by payee, ref, notes..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="erp-input w-full pl-9 pr-3 py-2 text-sm"
          />
        </div>

        <select
          value={selectedCategoryFilter}
          onChange={(e) => setSelectedCategoryFilter(e.target.value)}
          className="erp-input pl-3 pr-4 py-2 text-sm"
        >
          <option value="all">📁 Filter by Category (All)</option>
          {CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>

        <div className="flex items-center justify-between sm:justify-end px-3.5 py-2 bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] rounded-[10px] text-[var(--erp-danger-ink)] text-sm gap-2 font-semibold tabular-nums">
          <DollarSign className="w-4 h-4 text-[var(--erp-danger)] shrink-0" />
          <span>Sum Outflow: {formatINRFromPaise(totalFilteredSumPaise)}</span>
        </div>
      </div>

      {/* Expense List Table */}
      <div className="erp-table-wrap overflow-x-auto">
        <table className="w-full text-left text-sm border-collapse">
          <thead>
            <tr className="erp-table-head font-bold uppercase tracking-wider text-[10px]">
              {onOpenExport && (
                <th className="p-3.5 w-10">
                  <input
                    type="checkbox"
                    aria-label="Select all visible expenses"
                    checked={
                      filteredExpenses.length > 0 &&
                      filteredExpenses.every((e) => selectedExpenseIds.includes(e.id))
                    }
                    onChange={(e) =>
                      setSelectedExpenseIds(
                        e.target.checked ? filteredExpenses.map((item) => item.id) : []
                      )
                    }
                    className="rounded border-erp-border accent-[var(--erp-primary)]"
                  />
                </th>
              )}
              <th className="p-3.5">Expense ID</th>
              <th className="p-3.5">Details</th>
              <th className="p-3.5">Category</th>
              <th className="p-3.5">Vendor &amp; Beneficiary</th>
              <th className="p-3.5 text-center">Receipt Bill / Ref</th>
              <th className="p-3.5 text-right">Debit amount</th>
              <th className="p-3.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filteredExpenses.length > 0 ? (
              filteredExpenses.map((exp) => {
                const canEditRow = currentUser ? canEditRecord(currentUser, exp) : canWrite;
                const canDeleteRow = currentUser ? canDeleteRecord(currentUser, exp) : canWrite;
                return (
                <tr key={exp.id} className="erp-table-row text-erp-ink text-xs">
                  {onOpenExport && (
                    <td className="p-3.5">
                      <input
                        type="checkbox"
                        aria-label={`Select expense ${exp.id}`}
                        checked={selectedExpenseIds.includes(exp.id)}
                        onChange={(e) =>
                          setSelectedExpenseIds((prev) =>
                            e.target.checked ? [...prev, exp.id] : prev.filter((id) => id !== exp.id)
                          )
                        }
                        className="rounded border-erp-border accent-[var(--erp-primary)]"
                      />
                    </td>
                  )}
                  <td className="p-3.5 font-mono text-erp-muted font-semibold whitespace-nowrap tabular-nums">
                    {exp.id.startsWith("exp-") ? exp.id.toUpperCase() : `EXP-${exp.id.substring(0, 6).toUpperCase()}`}
                  </td>

                  <td className="p-3.5 max-w-xs">
                    <div className="font-semibold text-erp-ink text-xs">{exp.description}</div>
                    <div className="text-erp-muted text-[10px] flex flex-wrap items-center gap-x-2 mt-1">
                      <span className="flex items-center gap-0.5 tabular-nums">
                        <Calendar className="w-3 h-3" /> {exp.date}
                      </span>
                      <span className="bg-[var(--erp-bg-subtle)] border border-erp-border px-1.5 py-0.5 rounded-md">
                        By: {exp.addedBy || "admin@bugspotter.in"}
                      </span>
                    </div>
                  </td>

                  <td className="p-3.5">
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-md bg-[var(--erp-bg-subtle)] border border-erp-border text-erp-ink">
                      <Tag className="w-2.5 h-2.5 text-erp-muted" /> {exp.category}
                    </span>
                    {exp.linkedPayrollId && (
                      <div className="mt-1">
                        <span className="inline-block text-[9px] font-semibold px-1.5 py-0.5 rounded bg-[var(--erp-primary-soft)] text-erp-primary border border-[var(--erp-primary-soft-border)] font-mono">
                          Payroll Linked
                        </span>
                      </div>
                    )}
                  </td>

                  <td className="p-3.5">
                    <div className="font-semibold text-erp-ink text-xs">
                      Vendor: {exp.vendor || exp.paidTo || "N/A"}
                    </div>
                    <div className="text-erp-muted text-[10px] flex items-center gap-1 mt-0.5">
                      <span>Paid To: {exp.paidTo || "N/A"}</span>
                      <span className="opacity-40">|</span>
                      <span className="flex items-center gap-0.5">
                        <CreditCard className="w-3 h-3 text-erp-primary" /> {exp.paymentMethod}
                      </span>
                    </div>
                  </td>

                  <td className="p-3.5 text-center font-mono text-xs text-erp-muted whitespace-nowrap">
                    <div className="text-[10px] text-erp-ink font-sans">{exp.referenceNumber || "— No Ref —"}</div>
                    {exp.uploadedBill ? (
                      <span
                        className="inline-block mt-1 text-[10px] font-sans font-semibold text-[var(--erp-success-ink)] bg-[var(--erp-success-soft)] px-2 py-0.5 rounded-md border border-[var(--erp-success-border)] cursor-pointer"
                        title={exp.uploadedBill}
                      >
                        📎 Bill Attached
                      </span>
                    ) : (
                      <span className="text-[9px] text-erp-muted font-sans block mt-1">No file doc</span>
                    )}
                  </td>

                  <td className="p-3.5 text-right font-bold text-erp-ink font-mono tabular-nums">
                    <div className="text-xs">{formatINRFromPaise(exp.amount)}</div>
                    <span
                      className={`inline-block text-[9px] px-1.5 py-0.5 rounded-md font-semibold tracking-wider mt-0.5 border ${
                        exp.status === "Paid"
                          ? "bg-[var(--erp-success-soft)] text-[var(--erp-success-ink)] border-[var(--erp-success-border)]"
                          : "bg-[var(--erp-warning-soft)] text-[var(--erp-warning-ink)] border-[var(--erp-warning-border)]"
                      }`}
                    >
                      {exp.status}
                    </span>
                  </td>

                  <td className="p-3.5 text-right whitespace-nowrap">
                    {canEditRow || canDeleteRow ? (
                      <>
                        {canEditRow && exp.status === "Pending" && (
                          <button
                            onClick={() => onUpdateExpense(exp.id, { status: "Paid" })}
                            className="px-2 py-1 text-[10px] font-semibold bg-[var(--erp-success-soft)] text-[var(--erp-success-ink)] border border-[var(--erp-success-border)] rounded-md hover:opacity-85 mr-2"
                          >
                            Clear pay
                          </button>
                        )}
                        {canDeleteRow && (confirmDeleteId === exp.id ? (
                          <span className="inline-flex items-center gap-1.5 text-[10px] bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] px-2 py-0.5 rounded-md">
                            <button
                              type="button"
                              onClick={async () => {
                                setConfirmDeleteId(null);
                                try {
                                  await onDeleteExpense(exp.id);
                                } catch (err: any) {
                                  setLedgerDeleteNotice(
                                    err?.message || FINANCIAL_DELETE_BLOCK_MESSAGE
                                  );
                                }
                              }}
                              className="text-[var(--erp-danger-ink)] font-bold underline"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="text-erp-muted underline"
                            >
                              No
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setLedgerDeleteNotice(FINANCIAL_DELETE_BLOCK_MESSAGE);
                              setConfirmDeleteId(exp.id);
                            }}
                            className="p-1.5 text-erp-muted hover:text-[var(--erp-danger)] hover:bg-[var(--erp-danger-soft)] rounded-[8px] transition-all inline-flex"
                            title="Financial records cannot be deleted — use cancel/refund"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        ))}
                      </>
                    ) : (
                      <span className="text-[10px] text-erp-muted">
                        {canWrite ? "Own edits only" : "Read-only"}
                      </span>
                    )}
                  </td>
                </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={onOpenExport ? 8 : 7} className="text-center p-12 text-erp-muted">
                  No registered expense vouchers found matching active filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
