import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  CreditCard,
  DollarSign,
  Download,
  Eye,
  FileText,
  Loader2,
  Paperclip,
  Pencil,
  Plus,
  Search,
  Tag,
  Trash2,
  TrendingDown,
  Upload,
  X
} from "lucide-react";
import { Expense, ExportFilters, ExportScope, User } from "../types";
import { addPaise, formatINRFromPaise, paiseToInputRupees, toPaise } from "../utils/money";
import { clearFormDraft, loadFormDraft, saveFormDraft } from "../utils/authSecurity";
import { canDeleteRecord, canEditRecord } from "../utils/rbac";
import { FINANCIAL_DELETE_BLOCK_MESSAGE } from "../utils/softDelete";
import { uploadExpenseReceipt, validateExpenseReceiptFile } from "../firebase";

interface ExpenseModuleProps {
  currentUser?: User | null;
  expenses: Expense[];
  onAddExpense: (payload: any) => Promise<void> | void;
  onUpdateExpense: (id: string, payload: any) => Promise<void> | void;
  onDeleteExpense: (id: string) => Promise<void> | void;
  onNotify?: (message: string, variant?: "success" | "error") => void;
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

function formatExpenseCode(id: string): string {
  return id.startsWith("exp-") ? id.toUpperCase() : `EXP-${id.substring(0, 6).toUpperCase()}`;
}

function isPdfBill(exp: Pick<Expense, "billMimeType" | "billFileName" | "billUrl" | "uploadedBill">): boolean {
  if (exp.billMimeType === "application/pdf") return true;
  const candidate = exp.billFileName || exp.uploadedBill || exp.billUrl || "";
  return /\.pdf($|\?)/i.test(candidate);
}

function extractReadableError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : String(err || "");
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.error === "string" && parsed.error.trim()) {
      return parsed.error;
    }
  } catch {
    // not JSON
  }
  return raw;
}

export default function ExpenseModule({
  currentUser,
  expenses,
  onAddExpense,
  onUpdateExpense,
  onDeleteExpense,
  onNotify,
  canWrite = true,
  draftUserEmail,
  onOpenExport
}: ExpenseModuleProps) {
  const [showForm, setShowForm] = useState(false);
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);
  const [selectedExpenseIds, setSelectedExpenseIds] = useState<string[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState("all");
  const [formError, setFormError] = useState("");
  const [savingForm, setSavingForm] = useState(false);
  const [ledgerDeleteNotice, setLedgerDeleteNotice] = useState("");
  const [localToast, setLocalToast] = useState<{ message: string; variant: "success" | "error" } | null>(
    null
  );

  // Modals & row action states
  const [viewingExpense, setViewingExpense] = useState<Expense | null>(null);
  const [previewExpense, setPreviewExpense] = useState<Expense | null>(null);
  const [previewImageError, setPreviewImageError] = useState(false);
  const [downloadingBill, setDownloadingBill] = useState(false);

  const [confirmDeleteState, setConfirmDeleteState] = useState<{
    mode: "single" | "bulk";
    targets: Expense[];
  } | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  // Row-level receipt upload state
  const [attachingExpenseId, setAttachingExpenseId] = useState<string | null>(null);
  const [uploadingRowId, setUploadingRowId] = useState<string | null>(null);
  const rowFileInputRef = useRef<HTMLInputElement | null>(null);

  // Form states (shared for Create & Edit)
  const [category, setCategory] = useState<Expense["category"]>("Rent");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState("");
  const [vendor, setVendor] = useState("");
  const [paidTo, setPaidTo] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<Expense["paymentMethod"]>("Bank Transfer");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [status, setStatus] = useState<Expense["status"]>("Paid");

  // Form bill upload state
  const [uploadedBillName, setUploadedBillName] = useState("");
  const [stagedFile, setStagedFile] = useState<File | null>(null);
  const [existingBillUrl, setExistingBillUrl] = useState("");
  const [isDragging, setIsDragging] = useState(false);

  const draftInitRef = useRef(false);
  const formRef = useRef<HTMLFormElement | null>(null);
  const headerCheckboxRef = useRef<HTMLInputElement | null>(null);

  const notify = (message: string, variant: "success" | "error" = "success") => {
    if (onNotify) {
      onNotify(message, variant);
    } else {
      setLocalToast({ message, variant });
    }
  };

  useEffect(() => {
    if (!localToast) return;
    const t = setTimeout(() => setLocalToast(null), 4500);
    return () => clearTimeout(t);
  }, [localToast]);

  // Keep selected IDs synced if expenses list changes
  useEffect(() => {
    const validIds = new Set(expenses.map((e) => e.id));
    setSelectedExpenseIds((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [expenses]);

  // Restore saved create-mode expense draft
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
      !editingExpenseId &&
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
    if (!draftInitRef.current || !draftUserEmail || !canWrite || editingExpenseId) return;
    if (hasUnsavedExpenseDraft) {
      saveFormDraft(draftUserEmail, DRAFT_KEY, buildDraftPayload());
    } else if (!showForm) {
      clearFormDraft(draftUserEmail, DRAFT_KEY);
    }
  });

  useEffect(() => {
    const handleFlush = () => {
      if (draftUserEmail && canWrite && !editingExpenseId && hasUnsavedExpenseDraft) {
        saveFormDraft(draftUserEmail, DRAFT_KEY, buildDraftPayload());
      }
    };
    window.addEventListener("bugspotter:flush-drafts", handleFlush);
    return () => window.removeEventListener("bugspotter:flush-drafts", handleFlush);
  });

  const resetFormFields = () => {
    setEditingExpenseId(null);
    setFormError("");
    setCategory("Rent");
    setDescription("");
    setAmount("");
    setDate("");
    setVendor("");
    setPaidTo("");
    setPaymentMethod("Bank Transfer");
    setReferenceNumber("");
    setStatus("Paid");
    setUploadedBillName("");
    setStagedFile(null);
    setExistingBillUrl("");
  };

  const openCreateForm = () => {
    if (showForm && !editingExpenseId) {
      clearFormDraft(draftUserEmail, DRAFT_KEY);
      resetFormFields();
      setShowForm(false);
      return;
    }
    resetFormFields();
    setShowForm(true);
    setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, 50);
  };

  const openEditForm = (exp: Expense) => {
    setFormError("");
    setEditingExpenseId(exp.id);
    setCategory(exp.category);
    setAmount(paiseToInputRupees(exp.amount));
    setDate(exp.date || "");
    setVendor(exp.vendor || exp.paidTo || "");
    setPaidTo(exp.paidTo || exp.vendor || "");
    setPaymentMethod(exp.paymentMethod || "Bank Transfer");
    setReferenceNumber(exp.referenceNumber || "");
    setStatus(exp.status || "Paid");
    setDescription(exp.description || "");
    setUploadedBillName(exp.billFileName || exp.uploadedBill || "");
    setExistingBillUrl(exp.billUrl || "");
    setStagedFile(null);
    setShowForm(true);
    setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, 50);
  };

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
      processFormFile(e.dataTransfer.files[0]);
    }
  };

  const handleFormFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      processFormFile(e.target.files[0]);
    }
    e.target.value = "";
  };

  const processFormFile = (file: File) => {
    setFormError("");
    try {
      const { safeName } = validateExpenseReceiptFile(file);
      setStagedFile(file);
      setUploadedBillName(safeName);
    } catch (err: any) {
      setFormError(err?.message || "Invalid receipt file.");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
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

    const cleanVendor = vendor.trim();
    const cleanPaidTo = (paidTo || cleanVendor).trim();
    const cleanDate = date || new Date().toISOString().split("T")[0];
    const cleanRef = referenceNumber.trim();
    const cleanDesc = description.trim();

    setSavingForm(true);
    try {
      if (editingExpenseId) {
        const updatePayload: Record<string, any> = {
          category,
          description: cleanDesc,
          amount: amountPaise,
          date: cleanDate,
          vendor: cleanVendor,
          paidTo: cleanPaidTo,
          paymentMethod,
          referenceNumber: cleanRef,
          status
        };

        if (stagedFile) {
          const uploaded = await uploadExpenseReceipt(editingExpenseId, stagedFile);
          updatePayload.billUrl = uploaded.url;
          updatePayload.billFileName = uploaded.fileName;
          updatePayload.billMimeType = uploaded.mimeType;
          updatePayload.uploadedBill = `Bill: ${uploaded.fileName}`;
        }

        await onUpdateExpense(editingExpenseId, updatePayload);
        notify("Expense changes saved to Firestore.", "success");
        resetFormFields();
        setShowForm(false);
      } else {
        if (!canWrite) return;
        const newId = `exp-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
        const createPayload: Record<string, any> = {
          id: newId,
          category,
          description: cleanDesc,
          amount: amountPaise,
          date: cleanDate,
          vendor: cleanVendor,
          paidTo: cleanPaidTo,
          paymentMethod,
          referenceNumber: cleanRef,
          status
        };

        if (stagedFile) {
          const uploaded = await uploadExpenseReceipt(newId, stagedFile);
          createPayload.billUrl = uploaded.url;
          createPayload.billFileName = uploaded.fileName;
          createPayload.billMimeType = uploaded.mimeType;
          createPayload.uploadedBill = `Bill: ${uploaded.fileName}`;
        } else if (uploadedBillName) {
          createPayload.uploadedBill = `Bill: ${uploadedBillName}`;
        }

        await onAddExpense(createPayload);
        clearFormDraft(draftUserEmail, DRAFT_KEY);
        notify("Expense voucher recorded.", "success");
        resetFormFields();
        setShowForm(false);
      }
    } catch (err) {
      const msg = extractReadableError(err, "Failed to save expense voucher.");
      setFormError(msg);
      notify(msg, "error");
    } finally {
      setSavingForm(false);
    }
  };

  const triggerRowReceiptAttach = (expenseId: string) => {
    setAttachingExpenseId(expenseId);
    if (rowFileInputRef.current) {
      rowFileInputRef.current.value = "";
      rowFileInputRef.current.click();
    }
  };

  const handleRowReceiptFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetId = attachingExpenseId;
    e.target.value = "";
    if (!file || !targetId) {
      setAttachingExpenseId(null);
      return;
    }

    try {
      validateExpenseReceiptFile(file);
    } catch (err: any) {
      notify(err?.message || "Receipt must be a PDF or image (max 5 MB).", "error");
      setAttachingExpenseId(null);
      return;
    }

    setUploadingRowId(targetId);
    try {
      const uploaded = await uploadExpenseReceipt(targetId, file);
      await onUpdateExpense(targetId, {
        billUrl: uploaded.url,
        billFileName: uploaded.fileName,
        billMimeType: uploaded.mimeType,
        uploadedBill: `Bill: ${uploaded.fileName}`
      });

      // Keep open details or preview modal fresh if inspecting the same expense
      setViewingExpense((prev) =>
        prev && prev.id === targetId
          ? {
              ...prev,
              billUrl: uploaded.url,
              billFileName: uploaded.fileName,
              billMimeType: uploaded.mimeType,
              uploadedBill: `Bill: ${uploaded.fileName}`
            }
          : prev
      );
      setPreviewExpense((prev) =>
        prev && prev.id === targetId
          ? {
              ...prev,
              billUrl: uploaded.url,
              billFileName: uploaded.fileName,
              billMimeType: uploaded.mimeType,
              uploadedBill: `Bill: ${uploaded.fileName}`
            }
          : prev
      );
      setPreviewImageError(false);
      notify("Receipt uploaded and attached to expense.", "success");
    } catch (err) {
      const msg = extractReadableError(err, "Failed to upload receipt.");
      notify(msg, "error");
    } finally {
      setUploadingRowId(null);
      setAttachingExpenseId(null);
    }
  };

  const handleDownloadBill = async (exp: Expense) => {
    if (!exp.billUrl) return;
    const downloadName =
      exp.billFileName || `${formatExpenseCode(exp.id)}-receipt.${isPdfBill(exp) ? "pdf" : "png"}`;
    setDownloadingBill(true);
    try {
      const resp = await fetch(exp.billUrl);
      if (!resp.ok) throw new Error("Fetch failed");
      const blob = await resp.blob();
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objectUrl;
      a.download = downloadName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(objectUrl);
    } catch {
      const a = document.createElement("a");
      a.href = exp.billUrl;
      a.download = downloadName;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } finally {
      setDownloadingBill(false);
    }
  };

  const filteredExpenses = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return expenses.filter((exp) => {
      const matchesSearch =
        !q ||
        exp.description.toLowerCase().includes(q) ||
        (exp.vendor && exp.vendor.toLowerCase().includes(q)) ||
        exp.paidTo.toLowerCase().includes(q) ||
        exp.category.toLowerCase().includes(q) ||
        exp.id.toLowerCase().includes(q) ||
        (exp.referenceNumber && exp.referenceNumber.toLowerCase().includes(q));

      const matchesCategory =
        selectedCategoryFilter === "all" || exp.category === selectedCategoryFilter;

      return matchesSearch && matchesCategory;
    });
  }, [expenses, searchTerm, selectedCategoryFilter]);

  const totalFilteredSumPaise = filteredExpenses.reduce((acc, curr) => addPaise(acc, curr.amount), 0);

  const canSelectAnyRow = Boolean(onOpenExport || canWrite);
  const visibleIds = useMemo(() => filteredExpenses.map((e) => e.id), [filteredExpenses]);
  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedExpenseIds.includes(id));
  const someVisibleSelected = visibleIds.some((id) => selectedExpenseIds.includes(id));

  useEffect(() => {
    if (headerCheckboxRef.current) {
      headerCheckboxRef.current.indeterminate = someVisibleSelected && !allVisibleSelected;
    }
  }, [someVisibleSelected, allVisibleSelected]);

  const selectedExpenses = useMemo(() => {
    const idSet = new Set(selectedExpenseIds);
    return expenses.filter((e) => idSet.has(e.id));
  }, [expenses, selectedExpenseIds]);

  const deletableSelectedExpenses = useMemo(() => {
    return selectedExpenses.filter((exp) =>
      currentUser ? canDeleteRecord(currentUser, exp) : canWrite
    );
  }, [selectedExpenses, currentUser, canWrite]);

  const categoryOptions = useMemo(() => {
    const list: string[] = [...CATEGORIES];
    if (category && !list.includes(category)) {
      list.push(category);
    }
    return list;
  }, [category]);

  const handleConfirmDelete = async () => {
    if (!confirmDeleteState) return;
    const targets = confirmDeleteState.targets;
    setDeletingBusy(true);
    try {
      const deletedIds: string[] = [];
      for (const exp of targets) {
        await onDeleteExpense(exp.id);
        deletedIds.push(exp.id);
      }
      setSelectedExpenseIds((prev) => prev.filter((id) => !deletedIds.includes(id)));
      setConfirmDeleteState(null);
      notify(
        deletedIds.length === 1
          ? "Expense voucher deleted."
          : `${deletedIds.length} expense vouchers deleted.`,
        "success"
      );
    } catch (err: any) {
      const msg = extractReadableError(err, FINANCIAL_DELETE_BLOCK_MESSAGE);
      setLedgerDeleteNotice(msg);
      setConfirmDeleteState(null);
      notify(msg, "error");
    } finally {
      setDeletingBusy(false);
    }
  };

  return (
    <div id="expense-module" className="erp-card p-6 space-y-6">
      {/* Shared hidden file input for row-level Attach Receipt / Replace Receipt */}
      <input
        ref={rowFileInputRef}
        type="file"
        accept="image/*,application/pdf,.pdf"
        className="hidden"
        onChange={handleRowReceiptFileChange}
      />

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
              className="erp-btn-secondary px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{selectedExpenseIds.length > 0 ? `Export (${selectedExpenseIds.length})` : "Export Report"}</span>
            </button>
          )}
          {canWrite && (
            <button
              type="button"
              onClick={openCreateForm}
              className="erp-btn-primary px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Record Campus Expense
            </button>
          )}
        </div>
      </div>

      {/* FORM: RECORD NEW OR EDIT EXISTING EXPENSE */}
      {showForm && (canWrite || editingExpenseId) && (
        <form ref={formRef} onSubmit={handleSubmit} className="erp-subcard p-5 space-y-4">
          <div className="flex items-center justify-between gap-3 border-b border-erp-border pb-3">
            <div>
              <h3 className="text-sm font-bold text-erp-ink">
                {editingExpenseId
                  ? `Edit Expense Voucher (${formatExpenseCode(editingExpenseId)})`
                  : "Record Campus Expense"}
              </h3>
              <p className="text-[11px] text-erp-muted">
                {editingExpenseId
                  ? "Update vendor, receipt reference, payment mode, amount, date, or supporting bill."
                  : "Log a new institute operational expense voucher."}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                if (!editingExpenseId) clearFormDraft(draftUserEmail, DRAFT_KEY);
                resetFormFields();
                setShowForm(false);
              }}
              aria-label="Close expense form"
              className="p-1.5 text-erp-muted hover:text-erp-ink rounded-[8px] hover:bg-[var(--erp-bg-hover)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {formError && (
            <div className="bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] text-[var(--erp-danger-ink)] px-3.5 py-2.5 rounded-[10px] text-xs font-semibold">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                Expense Category *
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as Expense["category"])}
                className="erp-input w-full text-sm px-3 py-2"
              >
                {categoryOptions.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                Amount (INR) *
              </label>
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
              <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                Posting Date
              </label>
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
                  const nextVal = e.target.value;
                  setVendor(nextVal);
                  if (!paidTo) setPaidTo(nextVal);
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
                onChange={(e) => setPaymentMethod(e.target.value as Expense["paymentMethod"])}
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
              <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                Voucher Status
              </label>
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
              Upload Supporting Receipt / Bill (PDF or Image, max 5 MB)
            </label>
            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={`border-2 border-dashed rounded-[12px] p-6 text-center transition-all cursor-pointer ${
                isDragging
                  ? "border-[var(--erp-primary)] bg-[var(--erp-primary-soft)]"
                  : uploadedBillName || existingBillUrl
                  ? "border-[var(--erp-success-border)] bg-[var(--erp-success-soft)]"
                  : "border-erp-border bg-[var(--erp-bg-card)] hover:bg-[var(--erp-bg-hover)]"
              }`}
              onClick={() => document.getElementById("file-bill-selector")?.click()}
            >
              <input
                id="file-bill-selector"
                type="file"
                className="hidden"
                accept="image/*,application/pdf,.pdf"
                onChange={handleFormFileSelect}
              />
              <div className="space-y-1">
                {stagedFile ? (
                  <div className="text-sm">
                    <span className="text-[var(--erp-success-ink)] font-semibold block">
                      ✓ Receipt Ready for Upload
                    </span>
                    <span className="text-erp-muted text-xs font-mono break-all">{uploadedBillName}</span>
                    <span className="text-[10px] text-erp-muted block mt-1">
                      (Click or drag new PDF/image to replace)
                    </span>
                  </div>
                ) : existingBillUrl ? (
                  <div className="text-sm">
                    <span className="text-[var(--erp-success-ink)] font-semibold block">
                      ✓ Current Receipt Attached
                    </span>
                    <span className="text-erp-muted text-xs font-mono break-all">
                      {uploadedBillName || "Supporting Bill"}
                    </span>
                    <span className="text-[10px] text-erp-muted block mt-1">
                      (Click or drag a new PDF/image up to 5 MB to replace)
                    </span>
                  </div>
                ) : uploadedBillName ? (
                  <div className="text-sm">
                    <span className="text-[var(--erp-success-ink)] font-semibold block">
                      ✓ Supporting Document Reference
                    </span>
                    <span className="text-erp-muted text-xs font-mono break-all">{uploadedBillName}</span>
                    <span className="text-[10px] text-erp-muted block mt-1">
                      (Click or drag PDF/image up to 5 MB to upload file)
                    </span>
                  </div>
                ) : (
                  <div className="text-sm text-erp-muted">
                    <span className="text-erp-primary font-semibold block hover:underline">
                      Click to browse receipt
                    </span>
                    <span>or drag &amp; drop payment voucher here</span>
                    <span className="text-[10px] text-erp-muted block mt-1">
                      Supports PDF, PNG, JPG, WEBP up to 5 MB
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 text-xs">
            <button
              type="button"
              disabled={savingForm}
              onClick={() => {
                if (!editingExpenseId) clearFormDraft(draftUserEmail, DRAFT_KEY);
                resetFormFields();
                setShowForm(false);
              }}
              className="erp-btn-secondary px-4 py-2 font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingForm}
              className="erp-btn-primary px-5 py-2 font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
            >
              {savingForm && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>
                {savingForm
                  ? "Saving..."
                  : editingExpenseId
                  ? "Save Expense Changes"
                  : "Post Expense Voucher"}
              </span>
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
            className="text-xs font-bold underline shrink-0 cursor-pointer"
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
            placeholder="Search by vendor, payee, ref, notes..."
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
          <option value="all">Filter by Category (All)</option>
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

      {/* Bulk Action Bar (visible only when >= 1 row selected) */}
      {selectedExpenseIds.length > 0 && (
        <div className="erp-subcard px-4 py-3 flex flex-wrap items-center justify-between gap-3 border-[var(--erp-primary-soft-border)] bg-[var(--erp-primary-soft)]">
          <div className="flex flex-wrap items-center gap-2.5 text-xs text-erp-ink">
            <span className="font-bold font-mono tabular-nums">
              {selectedExpenseIds.length} selected
            </span>
            <span className="text-erp-muted">&middot;</span>
            <button
              type="button"
              onClick={() => setSelectedExpenseIds([])}
              className="text-erp-muted hover:text-erp-ink underline font-medium cursor-pointer"
            >
              Clear selection
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenExport && (
              <button
                type="button"
                onClick={() =>
                  onOpenExport({
                    scope: "selected",
                    selectedIds: selectedExpenseIds,
                    filters: {
                      studentQuery: searchTerm.trim() || undefined,
                      status: selectedCategoryFilter !== "all" ? selectedCategoryFilter : undefined
                    }
                  })
                }
                className="erp-btn-secondary px-3.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Selected</span>
              </button>
            )}

            {deletableSelectedExpenses.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  setConfirmDeleteState({
                    mode: "bulk",
                    targets: deletableSelectedExpenses
                  })
                }
                className="px-3.5 py-1.5 rounded-[10px] bg-[var(--erp-danger)] text-white hover:opacity-90 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Selected</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Expense List Table */}
      <div className="erp-table-wrap overflow-x-auto">
        <table className="w-full text-left text-sm border-collapse">
          <thead>
            <tr className="erp-table-head font-bold uppercase tracking-wider text-[10px]">
              {canSelectAnyRow && (
                <th className="p-3.5 w-10">
                  <input
                    ref={headerCheckboxRef}
                    type="checkbox"
                    aria-label="Select all visible expenses"
                    checked={allVisibleSelected}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedExpenseIds(visibleIds);
                      } else {
                        setSelectedExpenseIds([]);
                      }
                    }}
                    className="rounded border-erp-border accent-[var(--erp-primary)] cursor-pointer"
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
                const isUploadingThisRow = uploadingRowId === exp.id;
                const isChecked = selectedExpenseIds.includes(exp.id);

                return (
                  <tr
                    key={exp.id}
                    className={`erp-table-row text-erp-ink text-xs ${
                      isChecked ? "bg-[var(--erp-primary-soft)]/40" : ""
                    }`}
                  >
                    {canSelectAnyRow && (
                      <td className="p-3.5">
                        <input
                          type="checkbox"
                          aria-label={`Select expense ${exp.id}`}
                          checked={isChecked}
                          onChange={(e) =>
                            setSelectedExpenseIds((prev) =>
                              e.target.checked
                                ? prev.includes(exp.id)
                                  ? prev
                                  : [...prev, exp.id]
                                : prev.filter((id) => id !== exp.id)
                            )
                          }
                          className="rounded border-erp-border accent-[var(--erp-primary)] cursor-pointer"
                        />
                      </td>
                    )}
                    <td className="p-3.5 font-mono text-erp-muted font-semibold whitespace-nowrap tabular-nums">
                      {formatExpenseCode(exp.id)}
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
                      <div className="text-[10px] text-erp-ink font-sans">
                        {exp.referenceNumber || "— No Ref —"}
                      </div>
                      {exp.billUrl ? (
                        <div className="mt-1 flex items-center justify-center gap-1.5 font-sans">
                          <button
                            type="button"
                            onClick={() => {
                              setPreviewImageError(false);
                              setPreviewExpense(exp);
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-erp-primary hover:underline cursor-pointer"
                            title={exp.billFileName || exp.uploadedBill || "Preview attached bill"}
                          >
                            <FileText className="w-3 h-3" />
                            <span>View Bill</span>
                          </button>
                        </div>
                      ) : canEditRow ? (
                        <div className="mt-1 font-sans">
                          <button
                            type="button"
                            disabled={isUploadingThisRow}
                            onClick={() => triggerRowReceiptAttach(exp.id)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[var(--erp-bg-subtle)] hover:bg-[var(--erp-bg-hover)] text-erp-primary border border-erp-border transition-colors disabled:opacity-60 cursor-pointer"
                            title="Upload PDF or image receipt (max 5 MB)"
                          >
                            {isUploadingThisRow ? (
                              <>
                                <Loader2 className="w-3 h-3 animate-spin" />
                                <span>Uploading...</span>
                              </>
                            ) : (
                              <>
                                <Paperclip className="w-3 h-3" />
                                <span>Attach Receipt</span>
                              </>
                            )}
                          </button>
                        </div>
                      ) : (
                        <span className="text-[10px] text-erp-muted font-sans block mt-1">
                          {exp.uploadedBill || "No attachment"}
                        </span>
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
                      <div className="inline-flex items-center justify-end gap-1">
                        {canEditRow && exp.status === "Pending" && (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await onUpdateExpense(exp.id, { status: "Paid" });
                                notify("Expense marked as Paid.", "success");
                              } catch (err) {
                                notify(
                                  extractReadableError(err, "Failed to update expense status."),
                                  "error"
                                );
                              }
                            }}
                            className="px-2 py-1 text-[10px] font-semibold bg-[var(--erp-success-soft)] text-[var(--erp-success-ink)] border border-[var(--erp-success-border)] rounded-md hover:opacity-85 mr-1 cursor-pointer"
                          >
                            Clear pay
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => setViewingExpense(exp)}
                          aria-label={`View details for ${exp.vendor || exp.id}`}
                          title="View Details"
                          className="p-1.5 text-erp-muted hover:text-erp-primary hover:bg-[var(--erp-bg-hover)] rounded-[8px] transition-all inline-flex cursor-pointer"
                        >
                          <Eye className="w-4 h-4" />
                        </button>

                        {canEditRow && (
                          <button
                            type="button"
                            onClick={() => openEditForm(exp)}
                            aria-label={`Edit expense ${exp.vendor || exp.id}`}
                            title="Edit Expense"
                            className="p-1.5 text-erp-muted hover:text-erp-primary hover:bg-[var(--erp-bg-hover)] rounded-[8px] transition-all inline-flex cursor-pointer"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                        )}

                        {canDeleteRow && (
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmDeleteState({
                                mode: "single",
                                targets: [exp]
                              })
                            }
                            aria-label={`Delete expense ${exp.vendor || exp.id}`}
                            title="Delete Expense"
                            className="p-1.5 text-erp-muted hover:text-[var(--erp-danger)] hover:bg-[var(--erp-danger-soft)] rounded-[8px] transition-all inline-flex cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={canSelectAnyRow ? 8 : 7} className="text-center p-12 text-erp-muted">
                  No registered expense vouchers found matching active filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* MODAL: VIEW EXPENSE DETAILS */}
      {viewingExpense && (
        <div
          className="fixed inset-0 erp-modal-backdrop flex items-center justify-center p-4 z-50"
          role="dialog"
          aria-modal="true"
          aria-labelledby="expense-details-modal-title"
        >
          <div className="bg-[var(--erp-bg-card-solid)] border border-erp-border rounded-[16px] shadow-2xl w-full max-w-xl max-h-[90vh] overflow-y-auto">
            <div className="px-6 py-4 border-b border-erp-border flex items-center justify-between sticky top-0 bg-[var(--erp-bg-header)] z-10">
              <div>
                <h3 id="expense-details-modal-title" className="text-base font-bold text-erp-ink">
                  Expense Voucher Details
                </h3>
                <p className="text-xs font-mono text-erp-muted tabular-nums">
                  {formatExpenseCode(viewingExpense.id)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewingExpense(null)}
                aria-label="Close expense details"
                className="p-1.5 text-erp-muted hover:text-erp-ink rounded-[8px] hover:bg-[var(--erp-bg-subtle)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-5 text-xs">
              <div className="erp-subcard p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-erp-muted font-semibold">
                    Debit Amount
                  </div>
                  <div className="text-2xl font-bold text-erp-ink font-mono tabular-nums mt-0.5">
                    {formatINRFromPaise(viewingExpense.amount)}
                  </div>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold border ${
                    viewingExpense.status === "Paid"
                      ? "bg-[var(--erp-success-soft)] text-[var(--erp-success-ink)] border-[var(--erp-success-border)]"
                      : "bg-[var(--erp-warning-soft)] text-[var(--erp-warning-ink)] border-[var(--erp-warning-border)]"
                  }`}
                >
                  {viewingExpense.status}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-erp-muted font-semibold">
                    Posting Date
                  </div>
                  <div className="text-sm font-medium text-erp-ink mt-0.5 tabular-nums">
                    {viewingExpense.date || "—"}
                  </div>
                </div>

                <div>
                  <div className="text-[11px] uppercase tracking-wider text-erp-muted font-semibold">
                    Category
                  </div>
                  <div className="text-sm font-medium text-erp-ink mt-0.5">
                    {viewingExpense.category}
                  </div>
                </div>

                <div>
                  <div className="text-[11px] uppercase tracking-wider text-erp-muted font-semibold">
                    Vendor
                  </div>
                  <div className="text-sm font-medium text-erp-ink mt-0.5">
                    {viewingExpense.vendor || "N/A"}
                  </div>
                </div>

                <div>
                  <div className="text-[11px] uppercase tracking-wider text-erp-muted font-semibold">
                    Paid To / Beneficiary
                  </div>
                  <div className="text-sm font-medium text-erp-ink mt-0.5">
                    {viewingExpense.paidTo || "N/A"}
                  </div>
                </div>

                <div>
                  <div className="text-[11px] uppercase tracking-wider text-erp-muted font-semibold">
                    Payment Mode
                  </div>
                  <div className="text-sm font-medium text-erp-ink mt-0.5">
                    {viewingExpense.paymentMethod}
                  </div>
                </div>

                <div>
                  <div className="text-[11px] uppercase tracking-wider text-erp-muted font-semibold">
                    Receipt / Txn Ref
                  </div>
                  <div className="text-sm font-mono text-erp-ink mt-0.5 break-all">
                    {viewingExpense.referenceNumber || "—"}
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <div className="text-[11px] uppercase tracking-wider text-erp-muted font-semibold">
                    Description
                  </div>
                  <div className="text-sm text-erp-ink mt-0.5 leading-relaxed">
                    {viewingExpense.description}
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <div className="text-[11px] uppercase tracking-wider text-erp-muted font-semibold">
                    Recorded By
                  </div>
                  <div className="text-xs text-erp-muted mt-0.5">
                    {viewingExpense.addedBy || "admin@bugspotter.in"}
                  </div>
                </div>
              </div>

              <div className="erp-subcard p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-erp-muted font-semibold">
                    Supporting Bill / Receipt
                  </div>
                  <div className="text-xs text-erp-ink font-medium mt-0.5">
                    {viewingExpense.billFileName ||
                      viewingExpense.uploadedBill ||
                      (viewingExpense.billUrl ? "Receipt attached" : "No receipt uploaded")}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {viewingExpense.billUrl ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setPreviewImageError(false);
                          setPreviewExpense(viewingExpense);
                        }}
                        className="erp-btn-secondary px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5 text-erp-primary" />
                        <span>View Bill</span>
                      </button>
                      <button
                        type="button"
                        disabled={downloadingBill}
                        onClick={() => handleDownloadBill(viewingExpense)}
                        className="erp-btn-primary px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download</span>
                      </button>
                    </>
                  ) : (
                    (currentUser ? canEditRecord(currentUser, viewingExpense) : canWrite) && (
                      <button
                        type="button"
                        disabled={uploadingRowId === viewingExpense.id}
                        onClick={() => triggerRowReceiptAttach(viewingExpense.id)}
                        className="erp-btn-secondary px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {uploadingRowId === viewingExpense.id ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Uploading...</span>
                          </>
                        ) : (
                          <>
                            <Upload className="w-3.5 h-3.5 text-erp-primary" />
                            <span>Attach Receipt</span>
                          </>
                        )}
                      </button>
                    )
                  )}
                </div>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-erp-border flex justify-end gap-2">
              {(currentUser ? canEditRecord(currentUser, viewingExpense) : canWrite) && (
                <button
                  type="button"
                  onClick={() => {
                    const target = viewingExpense;
                    setViewingExpense(null);
                    openEditForm(target);
                  }}
                  className="erp-btn-secondary px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Edit Expense</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setViewingExpense(null)}
                className="erp-btn-primary px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: BILL PREVIEW (IMAGE OR PDF + DOWNLOAD) */}
      {previewExpense && previewExpense.billUrl && (
        <div
          className="fixed inset-0 erp-modal-backdrop flex items-center justify-center p-4 z-50"
          role="dialog"
          aria-modal="true"
          aria-labelledby="bill-preview-modal-title"
        >
          <div className="bg-[var(--erp-bg-card-solid)] border border-erp-border rounded-[16px] shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-erp-border flex items-center justify-between gap-3 bg-[var(--erp-bg-header)]">
              <div className="min-w-0">
                <h3 id="bill-preview-modal-title" className="text-base font-bold text-erp-ink truncate">
                  {previewExpense.billFileName ||
                    previewExpense.uploadedBill ||
                    `Expense Receipt (${formatExpenseCode(previewExpense.id)})`}
                </h3>
                <p className="text-xs text-erp-muted truncate">
                  {formatExpenseCode(previewExpense.id)} &middot; {previewExpense.vendor} &middot;{" "}
                  <span className="font-mono tabular-nums">{formatINRFromPaise(previewExpense.amount)}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewExpense(null)}
                aria-label="Close bill preview"
                className="p-1.5 text-erp-muted hover:text-erp-ink rounded-[8px] hover:bg-[var(--erp-bg-subtle)] shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-auto flex-1 bg-[var(--erp-bg-subtle)] flex items-center justify-center">
              {isPdfBill(previewExpense) ? (
                <iframe
                  src={previewExpense.billUrl}
                  title={previewExpense.billFileName || "Expense Bill PDF Preview"}
                  className="w-full h-[65vh] rounded-[10px] border border-erp-border bg-white"
                />
              ) : !previewImageError ? (
                <img
                  src={previewExpense.billUrl}
                  alt={previewExpense.billFileName || "Expense Bill Receipt"}
                  referrerPolicy="no-referrer"
                  onError={() => setPreviewImageError(true)}
                  className="max-h-[65vh] max-w-full mx-auto rounded-[10px] object-contain border border-erp-border"
                />
              ) : (
                <div className="text-center space-y-3 p-8">
                  <FileText className="w-10 h-10 text-erp-muted mx-auto" />
                  <div className="text-sm font-semibold text-erp-ink">
                    Unable to render inline image preview
                  </div>
                  <p className="text-xs text-erp-muted max-w-md">
                    Use the Download button below to save and view the attached receipt file.
                  </p>
                </div>
              )}
            </div>

            <div className="px-6 py-4 border-t border-erp-border flex flex-wrap items-center justify-between gap-3 bg-[var(--erp-bg-header)]">
              <div>
                {(currentUser ? canEditRecord(currentUser, previewExpense) : canWrite) && (
                  <button
                    type="button"
                    disabled={uploadingRowId === previewExpense.id}
                    onClick={() => triggerRowReceiptAttach(previewExpense.id)}
                    className="erp-btn-secondary px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {uploadingRowId === previewExpense.id ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Uploading...</span>
                      </>
                    ) : (
                      <>
                        <Upload className="w-3.5 h-3.5" />
                        <span>Replace Receipt</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={() => setPreviewExpense(null)}
                  className="erp-btn-secondary px-4 py-2 text-xs font-semibold cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={downloadingBill}
                  onClick={() => handleDownloadBill(previewExpense)}
                  className="erp-btn-primary px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
                >
                  {downloadingBill ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>Download</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CONFIRM DELETE (SINGLE OR BULK) */}
      {confirmDeleteState && confirmDeleteState.targets.length > 0 && (
        <div
          className="fixed inset-0 erp-modal-backdrop flex items-center justify-center p-4 z-50"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-delete-expense-title"
        >
          <div className="bg-[var(--erp-bg-card-solid)] border border-erp-border rounded-[16px] shadow-2xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-[12px] bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] text-[var(--erp-danger)] shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 id="confirm-delete-expense-title" className="text-base font-bold text-erp-ink">
                  {confirmDeleteState.mode === "single"
                    ? "Delete Expense Voucher?"
                    : `Delete ${confirmDeleteState.targets.length} Selected Expenses?`}
                </h3>
                <p className="text-xs text-erp-muted leading-relaxed">
                  {confirmDeleteState.mode === "single"
                    ? `Confirm deletion request for ${formatExpenseCode(confirmDeleteState.targets[0].id)} (${
                        confirmDeleteState.targets[0].vendor || confirmDeleteState.targets[0].paidTo
                      } · ${formatINRFromPaise(confirmDeleteState.targets[0].amount)}).`
                    : `Confirm deletion request for ${confirmDeleteState.targets.length} selected expense records totaling ${formatINRFromPaise(
                        confirmDeleteState.targets.reduce((sum, item) => addPaise(sum, item.amount), 0)
                      )}.`}
                </p>
              </div>
            </div>

            <div className="max-h-36 overflow-y-auto space-y-1.5">
              {confirmDeleteState.targets.slice(0, 6).map((item) => (
                <div
                  key={item.id}
                  className="erp-subcard px-3 py-2 text-xs flex items-center justify-between gap-2"
                >
                  <div className="min-w-0 truncate">
                    <span className="font-mono text-erp-muted mr-1.5">{formatExpenseCode(item.id)}</span>
                    <span className="font-semibold text-erp-ink">{item.vendor || item.description}</span>
                  </div>
                  <span className="font-mono font-bold text-erp-ink tabular-nums shrink-0">
                    {formatINRFromPaise(item.amount)}
                  </span>
                </div>
              ))}
              {confirmDeleteState.targets.length > 6 && (
                <div className="text-[11px] text-erp-muted text-center">
                  +{confirmDeleteState.targets.length - 6} more selected
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-erp-border">
              <button
                type="button"
                disabled={deletingBusy}
                onClick={() => setConfirmDeleteState(null)}
                className="erp-btn-secondary px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingBusy}
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-[10px] bg-[var(--erp-danger)] text-white hover:opacity-90 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
              >
                {deletingBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{deletingBusy ? "Deleting..." : "Confirm Delete"}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Local toast fallback if ExpenseModule is rendered without App onNotify */}
      {!onNotify && localToast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-50 max-w-sm erp-dropdown p-4 flex items-start gap-3 ${
            localToast.variant === "error"
              ? "border-[var(--erp-danger-border)]"
              : "border-[var(--erp-success-border)]"
          }`}
        >
          {localToast.variant === "error" ? (
            <AlertTriangle className="w-4 h-4 text-[var(--erp-danger)] shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-[var(--erp-success)] shrink-0 mt-0.5" />
          )}
          <div className="text-xs font-semibold text-erp-ink flex-1">{localToast.message}</div>
          <button
            type="button"
            onClick={() => setLocalToast(null)}
            aria-label="Dismiss notification"
            className="text-erp-muted hover:text-erp-ink text-xs font-bold cursor-pointer"
          >
            &times;
          </button>
        </div>
      )}
    </div>
  );
}
