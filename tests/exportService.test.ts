import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ExcelJS from "exceljs";
import {
  ALL_EXPORT_MODULES,
  canUserExport,
  canUserUnmaskSensitive,
  extractModuleDataset,
  getAllowedModulesForRole,
  sanitizeSpreadsheetCell,
  validateExportPayload
} from "../src/export/exportConfig.ts";
import {
  buildPreviewSummary,
  generateCsvToFile,
  generateExcelWorkbookToFile,
  generateExportArtifactToDir,
  generateSingleModulePdfToFile
} from "../server/exportService.ts";
import {
  clearClientExportArtifactCache,
  executeOfflineExport,
  hasCachedExportArtifact,
  redownloadClientExport
} from "../src/utils/clientExport.ts";
import {
  defaultBatches,
  defaultCourses,
  defaultExpenses,
  defaultLogs,
  defaultNotifications,
  defaultPayments,
  defaultSettings,
  defaultStudents,
  defaultUsers
} from "../src/fallbackDb.ts";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bugspotter-export-unit-"));
  tempDirs.push(dir);
  return dir;
}

function makeMockDb() {
  return {
    courses: structuredClone(defaultCourses),
    batches: structuredClone(defaultBatches),
    students: structuredClone(defaultStudents),
    payments: structuredClone(defaultPayments),
    expenses: structuredClone(defaultExpenses),
    logs: structuredClone(defaultLogs),
    notifications: structuredClone(defaultNotifications),
    users: structuredClone(defaultUsers),
    settings: structuredClone(defaultSettings),
    exportHistory: []
  };
}

after(() => {
  for (const dir of tempDirs) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("Export Service Unit Tests", () => {
  it("enforces RBAC rules across all roles", () => {
    assert.equal(canUserExport("Read-Only Management"), false);
    assert.equal(canUserExport("Contributor"), true);
    assert.equal(canUserExport("Admin"), true);
    assert.equal(canUserExport("Super Admin"), true);

    assert.equal(canUserUnmaskSensitive("Contributor"), false);
    assert.equal(canUserUnmaskSensitive("Admin"), true);
    assert.equal(canUserUnmaskSensitive("Super Admin"), true);

    assert.deepEqual(getAllowedModulesForRole("Read-Only Management"), []);
    const contribMods = getAllowedModulesForRole("Contributor");
    assert.equal(contribMods.includes("users"), false);
    assert.equal(contribMods.includes("audit_records"), false);
    assert.equal(contribMods.includes("students"), true);
    assert.equal(getAllowedModulesForRole("Super Admin").length, ALL_EXPORT_MODULES.length);

    assert.throws(
      () =>
        validateExportPayload(
          { modules: ["students"], format: "xlsx", scope: "all" },
          "Read-Only Management"
        ),
      /Access denied/
    );

    assert.throws(
      () =>
        validateExportPayload(
          { modules: ["users"], format: "xlsx", scope: "all" },
          "Contributor"
        ),
      /cannot export/
    );

    assert.throws(
      () =>
        validateExportPayload(
          { modules: ["students"], format: "xlsx", scope: "all", includeSensitive: true },
          "Contributor"
        ),
      /unmask sensitive/
    );
  });

  it("masks sensitive PII fields by default and reveals only when allowed + requested", () => {
    const db = makeMockDb();

    const maskedStudents = extractModuleDataset(db, "students", {
      scope: "all",
      includeSensitive: false,
      operatorRole: "Admin"
    });
    assert.equal(maskedStudents.rows[0].email, "ab***@example.com");
    assert.equal(maskedStudents.rows[0].phone, "+91 ••••• 3210");
    assert.ok(maskedStudents.maskedFields.includes("Email Address"));
    assert.ok(maskedStudents.maskedFields.includes("Phone Number"));

    const unmaskedAdmin = extractModuleDataset(db, "students", {
      scope: "all",
      includeSensitive: true,
      operatorRole: "Admin"
    });
    assert.equal(unmaskedAdmin.rows[0].email, "abhishek.sharma@example.com");
    assert.equal(unmaskedAdmin.rows[0].phone, "+91 98765 43210");
    assert.equal(unmaskedAdmin.maskedFields.length, 0);

    // Contributor cannot bypass masking even if option were passed directly
    const contributorForce = extractModuleDataset(db, "students", {
      scope: "all",
      includeSensitive: true,
      operatorRole: "Contributor"
    });
    assert.equal(contributorForce.rows[0].email, "ab***@example.com");
  });

  it("neutralizes spreadsheet formula injection payloads", () => {
    assert.equal(sanitizeSpreadsheetCell("=SUM(A1:A5)"), "'=SUM(A1:A5)");
    assert.equal(sanitizeSpreadsheetCell("+cmd|' /C calc'!A0"), "'+cmd|' /C calc'!A0");
    assert.equal(sanitizeSpreadsheetCell("-2+3"), "'-2+3");
    assert.equal(sanitizeSpreadsheetCell("@SUM(1,2)"), "'@SUM(1,2)");
    assert.equal(sanitizeSpreadsheetCell("\t=1+1"), "'\t=1+1");
    assert.equal(sanitizeSpreadsheetCell("  =HYPERLINK()"), "'  =HYPERLINK()");
    assert.equal(sanitizeSpreadsheetCell("Abhishek Sharma"), "Abhishek Sharma");
  });

  it("validates server-side date ranges and column selections", () => {
    assert.throws(
      () =>
        validateExportPayload(
          {
            modules: ["payments"],
            format: "xlsx",
            scope: "filtered",
            filters: { dateFrom: "2026-06-10", dateTo: "2026-05-01" }
          },
          "Admin"
        ),
      /dateFrom cannot be after dateTo/
    );

    assert.throws(
      () =>
        validateExportPayload(
          {
            modules: ["payments"],
            format: "xlsx",
            scope: "filtered",
            filters: { dateFrom: "05/01/2026" }
          },
          "Admin"
        ),
      /Expected YYYY-MM-DD/
    );

    assert.throws(
      () =>
        validateExportPayload(
          {
            modules: ["students"],
            format: "csv",
            scope: "all",
            selectedColumnsByModule: { students: ["passwordHash"] }
          },
          "Super Admin"
        ),
      /Unknown column/
    );
  });

  it("filters by selected rows, date range, and calculates integer-paise payment & report totals", () => {
    const db = makeMockDb();
    // Inject formula string inside a student note and verify CSV/Excel neutralizes it
    db.payments[0].notes = "=1+1";

    const selectedOnly = extractModuleDataset(db, "students", {
      scope: "selected",
      selectedIds: ["student-2"],
      operatorRole: "Admin"
    });
    assert.equal(selectedOnly.rows.length, 1);
    assert.equal(selectedOnly.rows[0].name, "Priya Nair");

    const paymentsData = extractModuleDataset(db, "payments", {
      scope: "all",
      operatorRole: "Admin",
      selectedColumnKeys: ["receiptNumber", "studentName", "amountPaid", "notes"]
    });
    assert.equal(paymentsData.rows.length, 2);
    // 2000000 + 3800000 = 5800000 paise (₹58,000.00)
    assert.equal(paymentsData.totalsRow?.amountPaid, 5800000);

    const reportsData = extractModuleDataset(db, "reports", {
      scope: "all",
      operatorRole: "Admin"
    });
    // Inflows 5800000 paise, Outflows 1800000 + 2500000 + 450000 = 4750000 paise
    assert.equal(reportsData.totalsRow?.inflowAmount, 5800000);
    assert.equal(reportsData.totalsRow?.outflowAmount, 4750000);
  });

  it("generates styled multi-sheet Excel (.xlsx) with frozen headers, INR formats, totals, and safe cells", async () => {
    const db = makeMockDb();
    db.payments[0].notes = "=CMD()";

    const validated = validateExportPayload(
      {
        modules: ["payments", "students", "courses"],
        format: "xlsx",
        scope: "all",
        selectedColumnsByModule: {
          payments: ["receiptNumber", "studentName", "amountPaid", "notes"],
          students: ["studentCode", "name", "email", "netPayable"],
          courses: ["code", "name", "totalFee", "syllabus"]
        }
      },
      "Admin"
    );

    const { preview, datasets } = buildPreviewSummary(db, validated, "Admin");
    assert.equal(preview.bundleType, "workbook");
    assert.equal(preview.totalRows, 7);

    const outDir = makeTempDir();
    const outPath = path.join(outDir, "multi.xlsx");
    await generateExcelWorkbookToFile(datasets, outPath, db.settings);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(outPath);
    assert.equal(wb.worksheets.length, 3);

    const paySheet = wb.getWorksheet("Payment Records");
    assert.ok(paySheet);
    assert.equal(paySheet.views[0]?.state, "frozen");
    assert.equal(paySheet.views[0]?.ySplit, 1);

    // Header dark styling & bold font
    const headerCell = paySheet.getRow(1).getCell(1);
    assert.equal(headerCell.font?.bold, true);

    // Formula neutralization in notes column (col 4)
    assert.equal(paySheet.getRow(2).getCell(4).value, "'=CMD()");

    // Numeric currency value (₹20,000 -> 20000) and ₹#,##0.00 format
    const amountCell = paySheet.getRow(2).getCell(3);
    assert.equal(amountCell.value, 20000);
    assert.equal(amountCell.numFmt, "₹#,##0.00");

    // Totals row on row 4 (1 header + 2 rows + 1 totals = 4)
    const totalsRow = paySheet.getRow(4);
    assert.match(String(totalsRow.getCell(1).value), /TOTAL \(2 receipts\)/);
    assert.equal(totalsRow.getCell(3).value, 58000);
  });

  it("generates valid PDF, CSV with UTF-8 BOM, and multi-module ZIP bundles", async () => {
    const db = makeMockDb();
    const outDir = makeTempDir();

    const paymentsDs = extractModuleDataset(db, "payments", {
      scope: "all",
      operatorRole: "Admin"
    });
    const pdfPath = path.join(outDir, "payments.pdf");
    await generateSingleModulePdfToFile(paymentsDs, pdfPath, {
      settings: db.settings,
      operatorEmail: "admin@bugspotter.in",
      operatorRole: "Admin",
      generatedAtIso: "2026-06-02T10:00:00.000Z",
      filterSummary: "Scope: all"
    });
    const pdfBytes = fs.readFileSync(pdfPath);
    assert.equal(pdfBytes.subarray(0, 5).toString("utf8"), "%PDF-");
    assert.ok(pdfBytes.length > 1000);

    db.payments[0].notes = "@DANGEROUS";
    const paymentsWithNotes = extractModuleDataset(db, "payments", {
      scope: "all",
      operatorRole: "Admin",
      selectedColumnKeys: ["receiptNumber", "amountPaid", "notes"]
    });
    const csvPath = path.join(outDir, "payments.csv");
    await generateCsvToFile(paymentsWithNotes, csvPath);
    const csvContent = fs.readFileSync(csvPath, "utf8");
    assert.ok(csvContent.startsWith("\uFEFF"));
    assert.ok(csvContent.includes("'@DANGEROUS"));
    assert.ok(csvContent.includes("TOTAL (2 receipts)"));

    const coursesDs = extractModuleDataset(db, "courses", {
      scope: "all",
      operatorRole: "Admin"
    });
    const zipArtifact = await generateExportArtifactToDir(
      [paymentsDs, coursesDs],
      "pdf",
      outDir,
      "exp-test-zip",
      {
        settings: db.settings,
        operatorEmail: "admin@bugspotter.in",
        operatorRole: "Admin",
        generatedAtIso: "2026-06-02T10:00:00.000Z",
        filterSummary: "Scope: all"
      }
    );
    assert.equal(zipArtifact.mimeType, "application/zip");
    assert.ok(zipArtifact.fileName.endsWith(".zip"));
    const zipHeader = fs.readFileSync(zipArtifact.filePath).subarray(0, 2).toString("utf8");
    assert.equal(zipHeader, "PK");
  });

  it("caches client exports and regenerates from saved settings when cache is empty", () => {
    clearClientExportArtifactCache();
    const db = makeMockDb();
    const adminUser = db.users.find((u: any) => u.role === "ADMIN") || db.users[0];
    const contribUser = db.users.find((u: any) => u.role === "CONTRIBUTOR");

    const { job } = executeOfflineExport(db, adminUser, {
      modules: ["students"],
      format: "csv",
      scope: "filtered",
      filters: { status: "Active" },
      selectedColumnsByModule: { students: ["studentCode", "name", "status"] },
      includeSensitive: false
    });

    assert.equal(job.status, "completed");
    assert.equal(hasCachedExportArtifact(job.id), true);

    const cachedRes = redownloadClientExport(db, adminUser, job);
    assert.equal(cachedRes.source, "cache");
    assert.equal(cachedRes.filesCount, 1);

    // Clear cache to simulate page reload; re-download regenerates from saved settings
    clearClientExportArtifactCache();
    assert.equal(hasCachedExportArtifact(job.id), false);

    const regenRes = redownloadClientExport(db, adminUser, job);
    assert.equal(regenRes.source, "regenerated");
    assert.equal(regenRes.fileName, job.fileName);
    assert.equal(hasCachedExportArtifact(job.id), true);

    // Selected-row exports preserve selectedIdsByModule and regenerate cleanly
    clearClientExportArtifactCache();
    const selectedRes = executeOfflineExport(db, adminUser, {
      modules: ["students"],
      format: "xlsx",
      scope: "selected",
      selectedIdsByModule: { students: [db.students[0].id] }
    });
    assert.deepEqual(selectedRes.job.selectedIdsByModule, { students: [db.students[0].id] });
    clearClientExportArtifactCache();
    const regenSelected = redownloadClientExport(db, adminUser, selectedRes.job);
    assert.equal(regenSelected.source, "regenerated");

    // RBAC: Contributor cannot re-download admin-only modules like users
    if (contribUser) {
      assert.throws(
        () =>
          redownloadClientExport(db, contribUser, {
            ...job,
            modules: ["users"]
          }),
        /cannot export/
      );
    }
  });
});
