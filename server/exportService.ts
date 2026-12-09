import crypto from "crypto";
import fs from "fs";
import path from "path";
import type { Express, Request, Response } from "express";
import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import { ZipArchive } from "archiver";
import {
  EXPORT_MODULES_REGISTRY,
  ExtractedExportModuleData,
  extractModuleDataset,
  formatCellForDisplay,
  getAllowedModulesForRole,
  sanitizeSpreadsheetCell,
  validateExportPayload
} from "../src/export/exportConfig";
import {
  ExportFormat,
  ExportHistoryRecord,
  ExportModuleId,
  ExportPreviewResult,
  ExportRequestPayload,
  InstituteSettings
} from "../src/types";
import { formatINRFromPaise, safePaise } from "../src/utils/money";

export function getAsyncThreshold(): number {
  const n = Number(process.env.EXPORT_ASYNC_THRESHOLD || 5000);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 5000;
}

export function getRateLimitMax(): number {
  const n = Number(process.env.EXPORT_RATE_LIMIT_MAX || 15);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 15;
}

export function getRateLimitWindowMs(): number {
  const n = Number(process.env.EXPORT_RATE_LIMIT_WINDOW_MS || 60000);
  return Number.isFinite(n) && n >= 1000 ? Math.trunc(n) : 60000;
}

export function getTempTtlMs(): number {
  const n = Number(process.env.EXPORT_TEMP_TTL_MS || 1800000);
  return Number.isFinite(n) && n >= 10000 ? Math.trunc(n) : 1800000;
}

export class ExportRateLimiter {
  private hits = new Map<string, number[]>();

  constructor(
    private readonly getMaxFn: () => number = getRateLimitMax,
    private readonly getWindowFn: () => number = getRateLimitWindowMs
  ) {}

  consume(userKey: string, now = Date.now()): { allowed: boolean; remaining: number; retryAfterSec: number } {
    const max = this.getMaxFn();
    const windowMs = this.getWindowFn();
    const cutoff = now - windowMs;
    const recent = (this.hits.get(userKey) || []).filter((ts) => ts > cutoff);

    if (recent.length >= max) {
      const oldest = recent[0];
      const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
      this.hits.set(userKey, recent);
      return { allowed: false, remaining: 0, retryAfterSec };
    }

    recent.push(now);
    this.hits.set(userKey, recent);
    return { allowed: true, remaining: Math.max(0, max - recent.length), retryAfterSec: 0 };
  }

  reset() {
    this.hits.clear();
  }
}

function yieldEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

function safeFileSlug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "export";
}

function formatGeneratedStamp(iso: string): string {
  return iso.replace("T", " ").slice(0, 19) + " UTC";
}

export function buildPreviewSummary(
  db: any,
  payload: ExportRequestPayload,
  operatorRole: string
): { preview: ExportPreviewResult; datasets: ExtractedExportModuleData[] } {
  const datasets = payload.modules.map((modId) =>
    extractModuleDataset(db, modId, {
      scope: payload.scope,
      filters: payload.filters,
      selectedIds: payload.selectedIdsByModule?.[modId],
      selectedColumnKeys: payload.selectedColumnsByModule?.[modId],
      includeSensitive: payload.includeSensitive,
      operatorRole
    })
  );

  const moduleCounts: Record<string, number> = {};
  let totalRows = 0;
  const maskedSet = new Set<string>();

  for (const ds of datasets) {
    moduleCounts[ds.moduleId] = ds.rows.length;
    totalRows += ds.rows.length;
    ds.maskedFields.forEach((label) => maskedSet.add(label));
  }

  const primary = datasets[0];
  const threshold = getAsyncThreshold();
  const isMulti = datasets.length > 1;
  const bundleType: ExportPreviewResult["bundleType"] = !isMulti
    ? "single"
    : payload.format === "xlsx"
    ? "workbook"
    : "zip";

  return {
    datasets,
    preview: {
      totalRows,
      moduleCounts,
      isBackground: totalRows > threshold,
      asyncThreshold: threshold,
      bundleType,
      sampleModule: primary.moduleId,
      sampleColumns: primary.columns.map((c) => ({
        key: c.key,
        label: c.label,
        sensitive: c.sensitive
      })),
      sampleRows: primary.rows.slice(0, 5).map((r) => {
        const clean: Record<string, any> = {};
        primary.columns.forEach((col) => {
          clean[col.key] = formatCellForDisplay(r[col.key], col, false);
        });
        return clean;
      }),
      maskedFieldsNotice: Array.from(maskedSet)
    }
  };
}

// ------------------------------
// Format Generator: Excel (.xlsx)
// ------------------------------

export async function generateExcelWorkbookToFile(
  datasets: ExtractedExportModuleData[],
  outFilePath: string,
  settings: Partial<InstituteSettings>,
  onProgress?: (pct: number) => void
): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = settings.instituteName || "Bug Spotter ERP";
  workbook.created = new Date();

  const totalRowsAll = Math.max(
    1,
    datasets.reduce((sum, ds) => sum + ds.rows.length, 0)
  );
  let processedRows = 0;

  const usedSheetNames = new Set<string>();

  for (const ds of datasets) {
    let sheetTitle = ds.sheetName.replace(/[\\/*?:[\]]/g, " ").trim().slice(0, 31) || "Sheet";
    if (usedSheetNames.has(sheetTitle)) {
      let idx = 2;
      while (usedSheetNames.has(`${sheetTitle.slice(0, 27)}_${idx}`)) idx++;
      sheetTitle = `${sheetTitle.slice(0, 27)}_${idx}`;
    }
    usedSheetNames.add(sheetTitle);

    const sheet = workbook.addWorksheet(sheetTitle, {
      views: [{ state: "frozen", ySplit: 1 }]
    });

    // Header row
    const headerLabels = ds.columns.map((c) => c.label);
    const headerRow = sheet.addRow(headerLabels);
    headerRow.height = 26;
    headerRow.eachCell((cell, colNumber) => {
      const col = ds.columns[colNumber - 1];
      cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF0F172A" }
      };
      cell.alignment = {
        vertical: "middle",
        horizontal: col?.align || (col?.type === "currency_paise" || col?.type === "number" ? "right" : "left"),
        wrapText: true
      };
      cell.border = {
        bottom: { style: "medium", color: { argb: "FF4F46E5" } }
      };
    });

    const maxWidths = ds.columns.map((c) => Math.max(12, c.label.length + 4));

    for (let i = 0; i < ds.rows.length; i++) {
      const rowData = ds.rows[i];
      const values = ds.columns.map((col, colIdx) => {
        const raw = rowData[col.key];
        if (col.type === "currency_paise") {
          const rupees = safePaise(raw) / 100;
          const formattedLen = formatINRFromPaise(safePaise(raw)).length + 3;
          maxWidths[colIdx] = Math.min(48, Math.max(maxWidths[colIdx], formattedLen));
          return rupees;
        }
        if (col.type === "number") {
          const num = Number(raw) || 0;
          maxWidths[colIdx] = Math.min(48, Math.max(maxWidths[colIdx], String(num).length + 4));
          return num;
        }
        const displayStr = formatCellForDisplay(raw, col, true);
        maxWidths[colIdx] = Math.min(48, Math.max(maxWidths[colIdx], Math.min(44, displayStr.length + 3)));
        return displayStr;
      });

      const excelRow = sheet.addRow(values);
      excelRow.eachCell((cell, colNumber) => {
        const col = ds.columns[colNumber - 1];
        if (col?.type === "currency_paise") {
          cell.numFmt = "₹#,##0.00";
          cell.alignment = { vertical: "middle", horizontal: "right" };
        } else if (col?.type === "number") {
          cell.alignment = { vertical: "middle", horizontal: "right" };
        } else {
          cell.alignment = { vertical: "middle", horizontal: col?.align || "left", wrapText: true };
        }
        if (i % 2 === 1) {
          cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FFF8FAFC" }
          };
        }
      });

      processedRows++;
      if (processedRows % 500 === 0) {
        onProgress?.(Math.min(92, Math.round((processedRows / totalRowsAll) * 80) + 10));
        await yieldEventLoop();
      }
    }

    // Totals row for Payments & Financial Reports
    if (ds.totalsRow) {
      const totalValues = ds.columns.map((col, colIdx) => {
        const raw = ds.totalsRow![col.key];
        if (col.type === "currency_paise") {
          const rupees = safePaise(raw) / 100;
          const len = formatINRFromPaise(safePaise(raw)).length + 4;
          maxWidths[colIdx] = Math.min(48, Math.max(maxWidths[colIdx], len));
          return rupees;
        }
        const txt = sanitizeSpreadsheetCell(raw ?? "");
        maxWidths[colIdx] = Math.min(48, Math.max(maxWidths[colIdx], Math.min(44, txt.length + 3)));
        return txt;
      });

      const totalExcelRow = sheet.addRow(totalValues);
      totalExcelRow.height = 24;
      totalExcelRow.eachCell((cell, colNumber) => {
        const col = ds.columns[colNumber - 1];
        cell.font = { bold: true, color: { argb: "FF0F172A" }, size: 11 };
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFE0E7FF" }
        };
        cell.border = {
          top: { style: "thin", color: { argb: "FF6366F1" } },
          bottom: { style: "double", color: { argb: "FF4F46E5" } }
        };
        if (col?.type === "currency_paise") {
          cell.numFmt = "₹#,##0.00";
          cell.alignment = { vertical: "middle", horizontal: "right" };
        } else {
          cell.alignment = { vertical: "middle", horizontal: col?.align || "left" };
        }
      });
    }

    // Apply computed column widths
    ds.columns.forEach((col, idx) => {
      sheet.getColumn(idx + 1).width = Math.min(50, Math.max(col.width || 14, maxWidths[idx]));
    });
  }

  onProgress?.(95);
  await workbook.xlsx.writeFile(outFilePath);
  onProgress?.(100);
}

// ------------------------------
// Format Generator: PDF (pdfkit)
// ------------------------------

export async function generateSingleModulePdfToFile(
  ds: ExtractedExportModuleData,
  outFilePath: string,
  context: {
    settings: Partial<InstituteSettings>;
    operatorEmail: string;
    operatorRole: string;
    generatedAtIso: string;
    filterSummary: string;
  },
  onProgress?: (pct: number) => void
): Promise<void> {
  const totalConfiguredWidth = ds.columns.reduce((sum, c) => sum + (c.width || 20), 0);
  const useLandscape = ds.columns.length >= 6 || totalConfiguredWidth > 125;

  const doc = new PDFDocument({
    size: "A4",
    layout: useLandscape ? "landscape" : "portrait",
    margin: 36,
    bufferPages: true
  });

  const stream = fs.createWriteStream(outFilePath);
  const donePromise = new Promise<void>((resolve, reject) => {
    stream.on("finish", () => resolve());
    stream.on("error", reject);
    doc.on("error", reject);
  });

  doc.pipe(stream);

  const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const pageLeft = doc.page.margins.left;
  const bottomLimit = doc.page.height - doc.page.margins.bottom - 26;

  // Compute proportional column pixel widths
  const weightSum = Math.max(1, ds.columns.reduce((s, c) => s + (c.width || 20), 0));
  const colWidths = ds.columns.map((c) => ((c.width || 20) / weightSum) * pageWidth);

  const drawReportHeader = (isFirstPage: boolean) => {
    const startY = doc.page.margins.top;
    if (isFirstPage) {
      // Vector institute logo emblem ("BS")
      doc.save();
      doc.roundedRect(pageLeft, startY, 32, 32, 6).fill("#0F172A");
      doc.fillColor("#38BDF8").font("Helvetica-Bold").fontSize(12).text("BS", pageLeft, startY + 10, {
        width: 32,
        align: "center"
      });
      doc.restore();

      const instName = context.settings.instituteName || "Bug Spotter Software Training Institute";
      doc.fillColor("#0F172A").font("Helvetica-Bold").fontSize(14).text(instName, pageLeft + 42, startY + 1);
      doc
        .fillColor("#475569")
        .font("Helvetica")
        .fontSize(8)
        .text(
          `${context.settings.address || "Maharashtra, India"}${context.settings.gstNumber ? ` · GSTIN: ${context.settings.gstNumber}` : ""}`,
          pageLeft + 42,
          startY + 18,
          { width: pageWidth - 42 }
        );

      doc.moveTo(pageLeft, startY + 38).lineTo(pageLeft + pageWidth, startY + 38).strokeColor("#CBD5E1").lineWidth(0.75).stroke();

      doc.fillColor("#0F172A").font("Helvetica-Bold").fontSize(12).text(`${ds.label} Export`, pageLeft, startY + 46);
      doc
        .fillColor("#64748B")
        .font("Helvetica")
        .fontSize(8)
        .text(
          `Generated: ${formatGeneratedStamp(context.generatedAtIso)}   ·   Operator: ${context.operatorEmail} (${context.operatorRole})   ·   Records: ${ds.rows.length}`,
          pageLeft,
          startY + 62
        );
      if (context.filterSummary) {
        doc
          .fillColor("#64748B")
          .font("Helvetica")
          .fontSize(7.5)
          .text(`Filters: ${context.filterSummary}`, pageLeft, startY + 73, { width: pageWidth });
        doc.y = startY + 88;
      } else {
        doc.y = startY + 78;
      }
    } else {
      doc.fillColor("#475569").font("Helvetica-Bold").fontSize(9).text(`${ds.label} (continued)`, pageLeft, startY);
      doc.y = startY + 16;
    }
  };

  const drawTableHeaderRow = () => {
    const headerY = doc.y;
    const headerFontSize = ds.columns.length >= 8 ? 7.5 : 8.5;
    doc.font("Helvetica-Bold").fontSize(headerFontSize);

    let maxHeaderH = 20;
    ds.columns.forEach((col, i) => {
      const h = doc.heightOfString(col.label, { width: Math.max(20, colWidths[i] - 8) });
      if (h + 10 > maxHeaderH) maxHeaderH = h + 10;
    });

    doc.save();
    doc.rect(pageLeft, headerY, pageWidth, maxHeaderH).fill("#0F172A");
    doc.restore();

    let x = pageLeft;
    ds.columns.forEach((col, i) => {
      const w = colWidths[i];
      const align = col.align || (col.type === "currency_paise" || col.type === "number" ? "right" : "left");
      doc.fillColor("#FFFFFF").font("Helvetica-Bold").fontSize(headerFontSize).text(col.label, x + 4, headerY + 5, {
        width: Math.max(16, w - 8),
        align
      });
      x += w;
    });

    doc.y = headerY + maxHeaderH;
  };

  drawReportHeader(true);
  drawTableHeaderRow();

  const bodyFontSize = ds.columns.length >= 8 ? 7.5 : 8;

  if (ds.rows.length === 0) {
    doc.y += 14;
    doc.fillColor("#64748B").font("Helvetica").fontSize(9).text("No records matched the selected scope and filters.", pageLeft, doc.y);
  }

  for (let rIdx = 0; rIdx < ds.rows.length; rIdx++) {
    const row = ds.rows[rIdx];
    const cellsText = ds.columns.map((col) => formatCellForDisplay(row[col.key], col, false) || "-");

    doc.font("Helvetica").fontSize(bodyFontSize);
    let rowHeight = 18;
    for (let i = 0; i < ds.columns.length; i++) {
      const h = doc.heightOfString(cellsText[i], { width: Math.max(16, colWidths[i] - 8) });
      if (h + 8 > rowHeight) rowHeight = h + 8;
    }

    if (doc.y + rowHeight > bottomLimit) {
      doc.addPage();
      drawReportHeader(false);
      drawTableHeaderRow();
    }

    const rowY = doc.y;
    if (rIdx % 2 === 1) {
      doc.save();
      doc.rect(pageLeft, rowY, pageWidth, rowHeight).fill("#F8FAFC");
      doc.restore();
    }

    let x = pageLeft;
    for (let i = 0; i < ds.columns.length; i++) {
      const col = ds.columns[i];
      const w = colWidths[i];
      const align = col.align || (col.type === "currency_paise" || col.type === "number" ? "right" : "left");
      doc.fillColor("#1E293B").font("Helvetica").fontSize(bodyFontSize).text(cellsText[i], x + 4, rowY + 4, {
        width: Math.max(16, w - 8),
        align
      });
      x += w;
    }

    doc.moveTo(pageLeft, rowY + rowHeight).lineTo(pageLeft + pageWidth, rowY + rowHeight).strokeColor("#E2E8F0").lineWidth(0.5).stroke();
    doc.y = rowY + rowHeight;

    if ((rIdx + 1) % 300 === 0) {
      onProgress?.(Math.min(92, Math.round(((rIdx + 1) / Math.max(1, ds.rows.length)) * 80) + 10));
      await yieldEventLoop();
    }
  }

  // Totals row for Payments & Financial Reports
  if (ds.totalsRow) {
    const totalsText = ds.columns.map((col) => formatCellForDisplay(ds.totalsRow![col.key], col, false));
    doc.font("Helvetica-Bold").fontSize(bodyFontSize);
    let totHeight = 22;
    for (let i = 0; i < ds.columns.length; i++) {
      const h = doc.heightOfString(totalsText[i] || "", { width: Math.max(16, colWidths[i] - 8) });
      if (h + 10 > totHeight) totHeight = h + 10;
    }
    if (doc.y + totHeight > bottomLimit) {
      doc.addPage();
      drawReportHeader(false);
      drawTableHeaderRow();
    }
    const totY = doc.y;
    doc.save();
    doc.rect(pageLeft, totY, pageWidth, totHeight).fill("#E0E7FF");
    doc.restore();

    let x = pageLeft;
    for (let i = 0; i < ds.columns.length; i++) {
      const col = ds.columns[i];
      const w = colWidths[i];
      const align = col.align || (col.type === "currency_paise" || col.type === "number" ? "right" : "left");
      doc.fillColor("#0F172A").font("Helvetica-Bold").fontSize(bodyFontSize).text(totalsText[i] || "", x + 4, totY + 5, {
        width: Math.max(16, w - 8),
        align
      });
      x += w;
    }
    doc.y = totY + totHeight;
  }

  // Stamp page numbers across all buffered pages
  const range = doc.bufferedPageRange();
  for (let p = 0; p < range.count; p++) {
    doc.switchToPage(range.start + p);
    const footerY = doc.page.height - doc.page.margins.bottom - 14;
    doc
      .fillColor("#64748B")
      .font("Helvetica")
      .fontSize(7.5)
      .text(
        `${context.settings.instituteName || "Bug Spotter ERP"} · Confidential Export`,
        pageLeft,
        footerY,
        { width: pageWidth / 2, align: "left" }
      );
    doc
      .fillColor("#475569")
      .font("Helvetica-Bold")
      .fontSize(7.5)
      .text(`Page ${p + 1} of ${range.count}`, pageLeft + pageWidth / 2, footerY, {
        width: pageWidth / 2,
        align: "right"
      });
  }

  doc.end();
  await donePromise;
  onProgress?.(100);
}

// ------------------------------
// Format Generator: CSV & ZIP Bundle
// ------------------------------

function escapeCsvCell(text: string): string {
  const safe = sanitizeSpreadsheetCell(text);
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export async function generateCsvToFile(
  ds: ExtractedExportModuleData,
  outFilePath: string,
  onProgress?: (pct: number) => void
): Promise<void> {
  const writeStream = fs.createWriteStream(outFilePath, { encoding: "utf8" });
  const donePromise = new Promise<void>((resolve, reject) => {
    writeStream.on("finish", () => resolve());
    writeStream.on("error", reject);
  });

  // UTF-8 BOM for Microsoft Excel compatibility
  writeStream.write("\uFEFF");
  writeStream.write(ds.columns.map((c) => escapeCsvCell(c.label)).join(",") + "\r\n");

  for (let i = 0; i < ds.rows.length; i++) {
    const row = ds.rows[i];
    const line = ds.columns
      .map((col) => {
        const display = formatCellForDisplay(row[col.key], col, true);
        return escapeCsvCell(display);
      })
      .join(",");
    writeStream.write(line + "\r\n");

    if ((i + 1) % 1000 === 0) {
      onProgress?.(Math.min(92, Math.round(((i + 1) / Math.max(1, ds.rows.length)) * 85) + 10));
      await yieldEventLoop();
    }
  }

  if (ds.totalsRow) {
    const totalLine = ds.columns
      .map((col) => escapeCsvCell(formatCellForDisplay(ds.totalsRow![col.key], col, true)))
      .join(",");
    writeStream.write(totalLine + "\r\n");
  }

  writeStream.end();
  await donePromise;
  onProgress?.(100);
}

export async function bundleFilesToZip(
  files: Array<{ diskPath: string; archiveName: string }>,
  zipOutPath: string
): Promise<void> {
  const output = fs.createWriteStream(zipOutPath);
  const archive = new ZipArchive({ zlib: { level: 9 } });

  const donePromise = new Promise<void>((resolve, reject) => {
    output.on("close", () => resolve());
    output.on("error", reject);
    archive.on("error", reject);
  });

  archive.pipe(output);
  for (const f of files) {
    archive.file(f.diskPath, { name: f.archiveName });
  }
  await archive.finalize();
  await donePromise;
}

export async function generateExportArtifactToDir(
  datasets: ExtractedExportModuleData[],
  format: ExportFormat,
  targetDir: string,
  jobId: string,
  context: {
    settings: Partial<InstituteSettings>;
    operatorEmail: string;
    operatorRole: string;
    generatedAtIso: string;
    filterSummary: string;
  },
  onProgress?: (pct: number) => void
): Promise<{ filePath: string; fileName: string; mimeType: string }> {
  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  const stamp = context.generatedAtIso.slice(0, 10);
  const baseSlug =
    datasets.length === 1 ? safeFileSlug(datasets[0].moduleId) : `bugspotter-bundle-${datasets.length}modules`;

  if (format === "xlsx") {
    const fileName = `${baseSlug}-${stamp}-${jobId.slice(-6)}.xlsx`;
    const filePath = path.join(targetDir, fileName);
    await generateExcelWorkbookToFile(datasets, filePath, context.settings, onProgress);
    return {
      filePath,
      fileName,
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    };
  }

  if (format === "pdf") {
    if (datasets.length === 1) {
      const fileName = `${baseSlug}-${stamp}-${jobId.slice(-6)}.pdf`;
      const filePath = path.join(targetDir, fileName);
      await generateSingleModulePdfToFile(datasets[0], filePath, context, onProgress);
      return { filePath, fileName, mimeType: "application/pdf" };
    }

    // Multi-module PDF export -> ZIP of PDFs
    const tempPdfs: Array<{ diskPath: string; archiveName: string }> = [];
    for (let i = 0; i < datasets.length; i++) {
      const ds = datasets[i];
      const modPdfPath = path.join(targetDir, `${jobId}-${ds.moduleId}.pdf`);
      await generateSingleModulePdfToFile(ds, modPdfPath, context, (subPct) => {
        const overall = Math.round(((i + subPct / 100) / datasets.length) * 90);
        onProgress?.(overall);
      });
      tempPdfs.push({
        diskPath: modPdfPath,
        archiveName: `${safeFileSlug(ds.moduleId)}-${stamp}.pdf`
      });
    }

    const zipName = `${baseSlug}-pdfs-${stamp}-${jobId.slice(-6)}.zip`;
    const zipPath = path.join(targetDir, zipName);
    await bundleFilesToZip(tempPdfs, zipPath);
    tempPdfs.forEach((f) => {
      try {
        if (fs.existsSync(f.diskPath)) fs.unlinkSync(f.diskPath);
      } catch {
        // ignore temp cleanup failure
      }
    });
    onProgress?.(100);
    return { filePath: zipPath, fileName: zipName, mimeType: "application/zip" };
  }

  // CSV
  if (datasets.length === 1) {
    const fileName = `${baseSlug}-${stamp}-${jobId.slice(-6)}.csv`;
    const filePath = path.join(targetDir, fileName);
    await generateCsvToFile(datasets[0], filePath, onProgress);
    return { filePath, fileName, mimeType: "text/csv; charset=utf-8" };
  }

  const tempCsvs: Array<{ diskPath: string; archiveName: string }> = [];
  for (let i = 0; i < datasets.length; i++) {
    const ds = datasets[i];
    const modCsvPath = path.join(targetDir, `${jobId}-${ds.moduleId}.csv`);
    await generateCsvToFile(ds, modCsvPath, (subPct) => {
      const overall = Math.round(((i + subPct / 100) / datasets.length) * 90);
      onProgress?.(overall);
    });
    tempCsvs.push({
      diskPath: modCsvPath,
      archiveName: `${safeFileSlug(ds.moduleId)}-${stamp}.csv`
    });
  }

  const zipName = `${baseSlug}-csvs-${stamp}-${jobId.slice(-6)}.zip`;
  const zipPath = path.join(targetDir, zipName);
  await bundleFilesToZip(tempCsvs, zipPath);
  tempCsvs.forEach((f) => {
    try {
      if (fs.existsSync(f.diskPath)) fs.unlinkSync(f.diskPath);
    } catch {
      // ignore temp cleanup failure
    }
  });
  onProgress?.(100);
  return { filePath: zipPath, fileName: zipName, mimeType: "application/zip" };
}

// ------------------------------
// Express Route Registration
// ------------------------------

export interface ExportRouterDeps {
  readDB: () => any;
  writeDB: (db: any) => void;
  getRequestUser: (req: Request, db: any) => any;
  appendAuditLog: (
    db: any,
    category: string,
    action: string,
    description: string,
    userEmail: string,
    userRole: string
  ) => void;
  exportsDir?: string;
  rateLimiter?: ExportRateLimiter;
}

function summarizeFilters(payload: ExportRequestPayload): string {
  const parts: string[] = [`Scope: ${payload.scope}`];
  const f = payload.filters || {};
  if (f.dateFrom || f.dateTo) parts.push(`Dates: ${f.dateFrom || "*"} to ${f.dateTo || "*"}`);
  if (f.status && f.status !== "all") parts.push(`Status: ${f.status}`);
  if (f.paymentStatus && f.paymentStatus !== "all") parts.push(`Payment: ${f.paymentStatus}`);
  if (f.courseId && f.courseId !== "all") parts.push(`Course: ${f.courseId}`);
  if (f.batchId && f.batchId !== "all") parts.push(`Batch: ${f.batchId}`);
  if (f.studentQuery) parts.push(`Search: "${f.studentQuery}"`);
  if (payload.includeSensitive) parts.push("Sensitive PII: Unmasked");
  return parts.join(" | ");
}

export function registerExportRoutes(app: Express, deps: ExportRouterDeps) {
  const exportsDir = deps.exportsDir || path.join(process.cwd(), "data", "exports-tmp");
  const rateLimiter = deps.rateLimiter || new ExportRateLimiter();
  const artifactPaths = new Map<string, string>(); // jobId -> diskPath

  const cleanupOldArtifacts = () => {
    try {
      if (!fs.existsSync(exportsDir)) return;
      const ttl = getTempTtlMs();
      const now = Date.now();
      for (const file of fs.readdirSync(exportsDir)) {
        const full = path.join(exportsDir, file);
        const stat = fs.statSync(full);
        if (now - stat.mtimeMs > ttl) {
          fs.unlinkSync(full);
        }
      }
    } catch {
      // ignore cleanup errors
    }
  };

  // Periodic cleanup
  const cleanupTimer = setInterval(cleanupOldArtifacts, 5 * 60 * 1000);
  if (typeof cleanupTimer.unref === "function") cleanupTimer.unref();

  const normalizeServerRole = (role?: string | null) =>
    String(role || "").trim().toUpperCase().replace(/[\s-]+/g, "_");

  // Helper to authenticate & check rate limit
  const authenticateAndGuard = (req: Request, res: Response, checkRate = false) => {
    const db = deps.readDB();
    const user = deps.getRequestUser(req, db);
    if (!user) {
      res.status(401).json({ error: "Authentication required." });
      return null;
    }
    if (normalizeServerRole(user.role) === "READ_ONLY_MANAGEMENT") {
      res.status(403).json({ error: "Access denied: Read-Only Management accounts cannot export data." });
      return null;
    }
    if (checkRate) {
      const rate = rateLimiter.consume(user.id || user.email);
      res.setHeader("X-RateLimit-Remaining", String(rate.remaining));
      if (!rate.allowed) {
        res.setHeader("Retry-After", String(rate.retryAfterSec));
        res.status(429).json({
          error: `Export rate limit exceeded. Please wait ${rate.retryAfterSec}s before starting another export.`
        });
        return null;
      }
    }
    return { db, user };
  };

  // GET /api/exports/config - available modules & columns for caller role
  app.get("/api/exports/config", (req, res) => {
    try {
      const ctx = authenticateAndGuard(req, res, false);
      if (!ctx) return;
      const allowedIds = getAllowedModulesForRole(ctx.user.role);
      const modules = allowedIds.map((id) => EXPORT_MODULES_REGISTRY[id]);
      return res.json({
        allowedModules: modules,
        asyncThreshold: getAsyncThreshold()
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || "Failed to load export config." });
    }
  });

  // POST /api/exports/preview - record count & 5-row preview before downloading
  app.post("/api/exports/preview", (req, res) => {
    try {
      const ctx = authenticateAndGuard(req, res, false);
      if (!ctx) return;
      const validated = validateExportPayload(req.body, ctx.user.role);
      const { preview } = buildPreviewSummary(ctx.db, validated, ctx.user.role);
      return res.json(preview);
    } catch (err: any) {
      const status = err?.statusCode || 400;
      return res.status(status).json({ error: err?.message || "Invalid export preview request." });
    }
  });

  // GET /api/exports - list export history
  app.get("/api/exports", (req, res) => {
    try {
      const ctx = authenticateAndGuard(req, res, false);
      if (!ctx) return;
      const history: ExportHistoryRecord[] = Array.isArray(ctx.db.exportHistory) ? ctx.db.exportHistory : [];
      const normRole = normalizeServerRole(ctx.user.role);
      const visible =
        normRole === "SUPER_ADMIN" || normRole === "ADMIN"
          ? history
          : history.filter((h) => h.requestedByEmail === ctx.user.email);
      return res.json({ exports: visible.slice(0, 100) });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || "Failed to load export history." });
    }
  });

  // POST /api/exports - create sync or background export job
  app.post("/api/exports", async (req, res) => {
    try {
      const ctx = authenticateAndGuard(req, res, true);
      if (!ctx) return;
      const { db, user } = ctx;
      const validated = validateExportPayload(req.body, user.role);
      const { preview, datasets } = buildPreviewSummary(db, validated, user.role);

      const jobId = `exp-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`;
      const createdAt = new Date().toISOString();
      const filterSummary = summarizeFilters(validated);

      const record: ExportHistoryRecord = {
        id: jobId,
        requestedByEmail: user.email,
        requestedByName: user.name,
        requestedByRole: user.role,
        modules: validated.modules,
        format: validated.format,
        scope: validated.scope,
        filters: validated.filters || {},
        selectedColumnsByModule: validated.selectedColumnsByModule || {},
        includeSensitive: Boolean(validated.includeSensitive),
        rowCount: preview.totalRows,
        status: preview.isBackground ? "processing" : "processing",
        progress: 5,
        isBackground: preview.isBackground,
        fileName: "",
        mimeType: "",
        createdAt
      };

      if (!Array.isArray(db.exportHistory)) db.exportHistory = [];
      db.exportHistory.unshift(record);

      // Write audit log immediately when export is initiated
      const moduleNames = validated.modules.map((m) => EXPORT_MODULES_REGISTRY[m].label).join(", ");
      deps.appendAuditLog(
        db,
        "Export",
        "Export",
        `Exported [${moduleNames}] in ${validated.format.toUpperCase()} (${preview.totalRows} rows; ${filterSummary}).`,
        user.email,
        user.role
      );
      deps.writeDB(db);

      const runGeneration = async () => {
        try {
          let lastSavedPct = 5;
          const artifact = await generateExportArtifactToDir(
            datasets,
            validated.format,
            exportsDir,
            jobId,
            {
              settings: db.settings || {},
              operatorEmail: user.email,
              operatorRole: user.role,
              generatedAtIso: createdAt,
              filterSummary
            },
            (pct) => {
              if (pct - lastSavedPct >= 15 && preview.isBackground) {
                lastSavedPct = pct;
                try {
                  const freshDb = deps.readDB();
                  const job = freshDb.exportHistory?.find((j: ExportHistoryRecord) => j.id === jobId);
                  if (job && job.status === "processing") {
                    job.progress = pct;
                    deps.writeDB(freshDb);
                  }
                } catch {
                  // ignore intermediate write error
                }
              }
            }
          );

          artifactPaths.set(jobId, artifact.filePath);

          const freshDb = deps.readDB();
          const job = freshDb.exportHistory?.find((j: ExportHistoryRecord) => j.id === jobId);
          if (job) {
            job.status = "completed";
            job.progress = 100;
            job.fileName = artifact.fileName;
            job.mimeType = artifact.mimeType;
            job.completedAt = new Date().toISOString();
          }

          if (preview.isBackground) {
            if (!Array.isArray(freshDb.notifications)) freshDb.notifications = [];
            freshDb.notifications.unshift({
              id: `notif-export-${Date.now()}`,
              title: `Export Ready: ${artifact.fileName}`,
              message: `Background ${validated.format.toUpperCase()} export (${preview.totalRows} rows) is ready to download in Export Center.`,
              type: "success",
              timestamp: new Date().toISOString(),
              read: false
            });
          }

          deps.writeDB(freshDb);
          return job || record;
        } catch (genErr: any) {
          try {
            const freshDb = deps.readDB();
            const job = freshDb.exportHistory?.find((j: ExportHistoryRecord) => j.id === jobId);
            if (job) {
              job.status = "failed";
              job.error = genErr?.message || "Export generation failed.";
              deps.writeDB(freshDb);
            }
          } catch {
            // ignore
          }
          throw genErr;
        }
      };

      if (preview.isBackground) {
        // Non-blocking background execution for >5,000 rows
        setImmediate(() => {
          runGeneration().catch((err) => {
            console.error(`Background export ${jobId} failed:`, err);
          });
        });
        return res.status(202).json({ job: record });
      }

      const completedJob = await runGeneration();
      return res.status(201).json({ job: completedJob });
    } catch (err: any) {
      const status = err?.statusCode || 400;
      return res.status(status).json({ error: err?.message || "Failed to create export job." });
    }
  });

  // GET /api/exports/:id - check export status & progress
  app.get("/api/exports/:id", (req, res) => {
    try {
      const ctx = authenticateAndGuard(req, res, false);
      if (!ctx) return;
      const jobId = String(req.params.id || "");
      const job: ExportHistoryRecord | undefined = ctx.db.exportHistory?.find((j: ExportHistoryRecord) => j.id === jobId);
      if (!job) {
        return res.status(404).json({ error: "Export job not found." });
      }
      const isAdmin =
        normalizeServerRole(ctx.user.role) === "SUPER_ADMIN" ||
        normalizeServerRole(ctx.user.role) === "ADMIN";
      if (!isAdmin && job.requestedByEmail !== ctx.user.email) {
        return res.status(403).json({ error: "Access denied for this export job." });
      }
      return res.json({ job });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || "Failed to fetch export status." });
    }
  });

  // GET /api/exports/:id/download - stream completed export file
  app.get("/api/exports/:id/download", (req, res) => {
    try {
      const ctx = authenticateAndGuard(req, res, false);
      if (!ctx) return;
      const jobId = String(req.params.id || "");
      if (!/^[a-zA-Z0-9_-]+$/.test(jobId)) {
        return res.status(400).json({ error: "Invalid export ID." });
      }

      const job: ExportHistoryRecord | undefined = ctx.db.exportHistory?.find((j: ExportHistoryRecord) => j.id === jobId);
      if (!job) {
        return res.status(404).json({ error: "Export job not found." });
      }

      const isAdmin =
        normalizeServerRole(ctx.user.role) === "SUPER_ADMIN" ||
        normalizeServerRole(ctx.user.role) === "ADMIN";
      if (!isAdmin && job.requestedByEmail !== ctx.user.email) {
        return res.status(403).json({ error: "Access denied for this export file." });
      }

      if (job.status !== "completed" || !job.fileName) {
        return res.status(409).json({ error: `Export is currently '${job.status}'. Please wait until completion.` });
      }

      const safeName = path.basename(job.fileName);
      const diskPath = artifactPaths.get(jobId) || path.join(exportsDir, safeName);
      if (!fs.existsSync(diskPath)) {
        return res.status(410).json({ error: "Export artifact has expired. Please run the export again." });
      }

      res.setHeader("Content-Type", job.mimeType || "application/octet-stream");
      res.setHeader("Content-Disposition", `attachment; filename="${safeName}"`);
      const readStream = fs.createReadStream(diskPath);
      readStream.on("error", () => {
        if (!res.headersSent) {
          res.status(500).json({ error: "Failed to stream export file." });
        }
      });
      readStream.pipe(res);
    } catch (err: any) {
      if (!res.headersSent) {
        return res.status(500).json({ error: err?.message || "Failed to download export." });
      }
    }
  });
}
