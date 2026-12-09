import {
  EXPORT_MODULES_REGISTRY,
  ExtractedExportModuleData,
  extractModuleDataset,
  formatCellForDisplay,
  sanitizeSpreadsheetCell,
  validateExportPayload
} from "../export/exportConfig";
import {
  ExportHistoryRecord,
  ExportModuleId,
  ExportPreviewResult,
  ExportRequestPayload,
  User
} from "../types";
import { safePaise } from "./money";

function escapeCsvCell(text: string): string {
  const safe = sanitizeSpreadsheetCell(text);
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function buildOfflinePreview(
  db: any,
  payload: ExportRequestPayload,
  operatorRole: string
): { preview: ExportPreviewResult; datasets: ExtractedExportModuleData[] } {
  const validated = validateExportPayload(payload, operatorRole);
  const datasets = validated.modules.map((modId) =>
    extractModuleDataset(db, modId, {
      scope: validated.scope,
      filters: validated.filters,
      selectedIds: validated.selectedIdsByModule?.[modId],
      selectedColumnKeys: validated.selectedColumnsByModule?.[modId],
      includeSensitive: validated.includeSensitive,
      operatorRole
    })
  );

  const moduleCounts: Record<string, number> = {};
  let totalRows = 0;
  const maskedSet = new Set<string>();
  datasets.forEach((ds) => {
    moduleCounts[ds.moduleId] = ds.rows.length;
    totalRows += ds.rows.length;
    ds.maskedFields.forEach((m) => maskedSet.add(m));
  });

  const primary = datasets[0];
  return {
    datasets,
    preview: {
      totalRows,
      moduleCounts,
      isBackground: totalRows > 5000,
      asyncThreshold: 5000,
      bundleType: datasets.length > 1 ? (validated.format === "xlsx" ? "workbook" : "zip") : "single",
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

function buildSpreadsheetMlWorkbook(datasets: ExtractedExportModuleData[]): string {
  const worksheets = datasets
    .map((ds) => {
      const sheetName = escapeXml(ds.sheetName.slice(0, 31));
      const headerCells = ds.columns
        .map(
          (col) =>
            `<Cell ss:StyleID="Header"><Data ss:Type="String">${escapeXml(col.label)}</Data></Cell>`
        )
        .join("");

      const bodyRows = ds.rows
        .map((row) => {
          const cells = ds.columns
            .map((col) => {
              if (col.type === "currency_paise") {
                const rupees = (safePaise(row[col.key]) / 100).toFixed(2);
                return `<Cell ss:StyleID="Currency"><Data ss:Type="Number">${rupees}</Data></Cell>`;
              }
              if (col.type === "number") {
                return `<Cell><Data ss:Type="Number">${Number(row[col.key]) || 0}</Data></Cell>`;
              }
              const txt = formatCellForDisplay(row[col.key], col, true);
              return `<Cell><Data ss:Type="String">${escapeXml(txt)}</Data></Cell>`;
            })
            .join("");
          return `<Row>${cells}</Row>`;
        })
        .join("");

      const totalsRowXml = ds.totalsRow
        ? `<Row>${ds.columns
            .map((col) => {
              if (col.type === "currency_paise") {
                const rupees = (safePaise(ds.totalsRow![col.key]) / 100).toFixed(2);
                return `<Cell ss:StyleID="TotalsCurrency"><Data ss:Type="Number">${rupees}</Data></Cell>`;
              }
              const txt = sanitizeSpreadsheetCell(ds.totalsRow![col.key] ?? "");
              return `<Cell ss:StyleID="Totals"><Data ss:Type="String">${escapeXml(txt)}</Data></Cell>`;
            })
            .join("")}</Row>`
        : "";

      return `<Worksheet ss:Name="${sheetName}"><Table><Row ss:Height="24">${headerCells}</Row>${bodyRows}${totalsRowXml}</Table><WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel"><FreezePanes/><FrozenNoSplit/><SplitHorizontal>1</SplitHorizontal><TopRowBottomPane>1</TopRowBottomPane></WorksheetOptions></Worksheet>`;
    })
    .join("");

  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Styles>
    <Style ss:ID="Header"><Font ss:Bold="1" ss:Color="#FFFFFF"/><Interior ss:Color="#0F172A" ss:Pattern="Solid"/></Style>
    <Style ss:ID="Currency"><NumberFormat ss:Format="₹#,##0.00"/></Style>
    <Style ss:ID="Totals"><Font ss:Bold="1"/><Interior ss:Color="#E0E7FF" ss:Pattern="Solid"/></Style>
    <Style ss:ID="TotalsCurrency"><Font ss:Bold="1"/><Interior ss:Color="#E0E7FF" ss:Pattern="Solid"/><NumberFormat ss:Format="₹#,##0.00"/></Style>
  </Styles>
  ${worksheets}
</Workbook>`;
}

function buildCsvString(ds: ExtractedExportModuleData): string {
  const lines: string[] = [];
  lines.push(ds.columns.map((c) => escapeCsvCell(c.label)).join(","));
  ds.rows.forEach((row) => {
    lines.push(ds.columns.map((col) => escapeCsvCell(formatCellForDisplay(row[col.key], col, true))).join(","));
  });
  if (ds.totalsRow) {
    lines.push(ds.columns.map((col) => escapeCsvCell(formatCellForDisplay(ds.totalsRow![col.key], col, true))).join(","));
  }
  return "\uFEFF" + lines.join("\r\n");
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function executeOfflineExport(
  db: any,
  user: User,
  payload: ExportRequestPayload
): { job: ExportHistoryRecord; datasets: ExtractedExportModuleData[] } {
  const validated = validateExportPayload(payload, user.role);
  const { preview, datasets } = buildOfflinePreview(db, validated, user.role);
  const stamp = new Date().toISOString().slice(0, 10);
  const id = `exp-offline-${Date.now()}`;
  const slug =
    datasets.length === 1 ? datasets[0].moduleId : `bugspotter-bundle-${datasets.length}modules`;

  let fileName = `${slug}-${stamp}.${validated.format}`;
  let mimeType = "text/csv;charset=utf-8";

  if (validated.format === "xlsx") {
    fileName = `${slug}-${stamp}.xls`;
    mimeType = "application/vnd.ms-excel";
    const xml = buildSpreadsheetMlWorkbook(datasets);
    triggerBlobDownload(new Blob([xml], { type: mimeType }), fileName);
  } else if (validated.format === "csv") {
    datasets.forEach((ds) => {
      const csv = buildCsvString(ds);
      const name = `${ds.moduleId}-${stamp}.csv`;
      triggerBlobDownload(new Blob([csv], { type: mimeType }), name);
      fileName = datasets.length === 1 ? name : `${slug}-csvs-${stamp}.csv`;
    });
  } else {
    // Offline PDF fallback: formatted printable document download
    fileName = `${slug}-${stamp}.html`;
    mimeType = "text/html;charset=utf-8";
    const instituteName = db.settings?.instituteName || "Bug Spotter Institute";
    const sections = datasets
      .map((ds) => {
        const ths = ds.columns.map((c) => `<th>${escapeXml(c.label)}</th>`).join("");
        const trs = ds.rows
          .map(
            (r) =>
              `<tr>${ds.columns
                .map((c) => `<td>${escapeXml(formatCellForDisplay(r[c.key], c, false) || "-")}</td>`)
                .join("")}</tr>`
          )
          .join("");
        const tot = ds.totalsRow
          ? `<tr class="totals">${ds.columns
              .map((c) => `<td><strong>${escapeXml(formatCellForDisplay(ds.totalsRow![c.key], c, false))}</strong></td>`)
              .join("")}</tr>`
          : "";
        return `<section><h2>${escapeXml(ds.label)} (${ds.rows.length} rows)</h2><table><thead><tr>${ths}</tr></thead><tbody>${trs}${tot}</tbody></table></section>`;
      })
      .join("");
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeXml(instituteName)} Export</title><style>body{font-family:sans-serif;padding:24px;color:#0f172a}h1{margin:0 0 4px}p.meta{color:#64748b;font-size:12px;margin:0 0 20px}table{width:100%;border-collapse:collapse;margin-bottom:28px;font-size:12px}th{background:#0f172a;color:#fff;text-align:left;padding:8px}td{border-bottom:1px solid #e2e8f0;padding:7px}tr.totals td{background:#e0e7ff}@media print{body{padding:0}}</style></head><body><h1>${escapeXml(instituteName)}</h1><p class="meta">Offline Printable Export · Generated ${new Date().toLocaleString()} · Operator: ${escapeXml(user.email)}</p>${sections}</body></html>`;
    triggerBlobDownload(new Blob([html], { type: mimeType }), fileName);
  }

  const job: ExportHistoryRecord = {
    id,
    requestedByEmail: user.email,
    requestedByName: user.name,
    requestedByRole: user.role,
    modules: validated.modules as ExportModuleId[],
    format: validated.format,
    scope: validated.scope,
    filters: validated.filters || {},
    selectedColumnsByModule: validated.selectedColumnsByModule || {},
    includeSensitive: Boolean(validated.includeSensitive),
    rowCount: preview.totalRows,
    status: "completed",
    progress: 100,
    isBackground: false,
    fileName,
    mimeType,
    createdAt: new Date().toISOString(),
    completedAt: new Date().toISOString()
  };

  return { job, datasets };
}

export function getModuleDefaultColumns(moduleId: ExportModuleId): string[] {
  return EXPORT_MODULES_REGISTRY[moduleId].columns
    .filter((c) => c.defaultSelected !== false)
    .map((c) => c.key);
}
