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

interface CachedExportArtifact {
  blob: Blob;
  fileName: string;
  includeSensitive: boolean;
}

const MAX_CACHED_EXPORT_ARTIFACTS = 25;
const clientExportArtifactCache = new Map<string, CachedExportArtifact[]>();

function cacheExportArtifacts(jobId: string, artifacts: CachedExportArtifact[]) {
  if (clientExportArtifactCache.has(jobId)) {
    clientExportArtifactCache.delete(jobId);
  }
  clientExportArtifactCache.set(jobId, artifacts);
  while (clientExportArtifactCache.size > MAX_CACHED_EXPORT_ARTIFACTS) {
    const oldestKey = clientExportArtifactCache.keys().next().value;
    if (!oldestKey) break;
    clientExportArtifactCache.delete(oldestKey);
  }
}

export function clearClientExportArtifactCache(): void {
  clientExportArtifactCache.clear();
}

export function hasCachedExportArtifact(jobId: string): boolean {
  return clientExportArtifactCache.has(jobId);
}

function triggerBlobDownload(blob: Blob, filename: string) {
  if (typeof document === "undefined" || typeof URL === "undefined" || typeof URL.createObjectURL !== "function") {
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function buildExportArtifacts(
  db: any,
  user: User,
  datasets: ExtractedExportModuleData[],
  format: ExportRequestPayload["format"],
  options: {
    stamp: string;
    preferredFileName?: string;
    includeSensitive: boolean;
  }
): { files: CachedExportArtifact[]; fileName: string; mimeType: string } {
  const slug =
    datasets.length === 1 ? datasets[0].moduleId : `bugspotter-bundle-${datasets.length}modules`;
  const { stamp, preferredFileName, includeSensitive } = options;

  let fileName = preferredFileName || `${slug}-${stamp}.${format}`;
  let mimeType = "text/csv;charset=utf-8";
  const files: CachedExportArtifact[] = [];

  if (format === "xlsx") {
    fileName =
      preferredFileName && (preferredFileName.endsWith(".xls") || preferredFileName.endsWith(".xlsx"))
        ? preferredFileName
        : `${slug}-${stamp}.xls`;
    mimeType = "application/vnd.ms-excel";
    const xml = buildSpreadsheetMlWorkbook(datasets);
    files.push({
      blob: new Blob([xml], { type: mimeType }),
      fileName,
      includeSensitive
    });
  } else if (format === "csv") {
    datasets.forEach((ds) => {
      const csv = buildCsvString(ds);
      const name =
        datasets.length === 1 && preferredFileName && preferredFileName.endsWith(".csv")
          ? preferredFileName
          : `${ds.moduleId}-${stamp}.csv`;
      files.push({
        blob: new Blob([csv], { type: mimeType }),
        fileName: name,
        includeSensitive
      });
    });
    fileName = datasets.length === 1 ? files[0].fileName : `${slug}-csvs-${stamp}.csv`;
  } else {
    fileName =
      preferredFileName && (preferredFileName.endsWith(".html") || preferredFileName.endsWith(".htm"))
        ? preferredFileName
        : `${slug}-${stamp}.html`;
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
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeXml(instituteName)} Export</title><style>body{font-family:sans-serif;padding:24px;color:#0f172a}h1{margin:0 0 4px}p.meta{color:#64748b;font-size:12px;margin:0 0 20px}table{width:100%;border-collapse:collapse;margin-bottom:28px;font-size:12px}th{background:#0f172a;color:#fff;text-align:left;padding:8px}td{border-bottom:1px solid #e2e8f0;padding:7px}tr.totals td{background:#e0e7ff}@media print{body{padding:0}}</style></head><body><h1>${escapeXml(instituteName)}</h1><p class="meta">Printable Export · Generated ${new Date().toLocaleString()} · Operator: ${escapeXml(user.email)}</p>${sections}</body></html>`;
    files.push({
      blob: new Blob([html], { type: mimeType }),
      fileName,
      includeSensitive
    });
  }

  return { files, fileName, mimeType };
}

export function executeOfflineExport(
  db: any,
  user: User,
  payload: ExportRequestPayload
): { job: ExportHistoryRecord; datasets: ExtractedExportModuleData[] } {
  const validated = validateExportPayload(payload, user.role);
  const { preview, datasets } = buildOfflinePreview(db, validated, user.role);
  const nowIso = new Date().toISOString();
  const stamp = nowIso.slice(0, 10);
  const id = `exp-${Date.now()}`;

  const { files, fileName, mimeType } = buildExportArtifacts(db, user, datasets, validated.format, {
    stamp,
    includeSensitive: Boolean(validated.includeSensitive)
  });

  cacheExportArtifacts(id, files);
  files.forEach((file) => triggerBlobDownload(file.blob, file.fileName));

  const job: ExportHistoryRecord = {
    id,
    requestedByEmail: user.email,
    requestedByName: user.name,
    requestedByRole: user.role,
    modules: validated.modules as ExportModuleId[],
    format: validated.format,
    scope: validated.scope,
    filters: validated.filters || {},
    ...(validated.scope === "selected" && validated.selectedIdsByModule
      ? { selectedIdsByModule: validated.selectedIdsByModule }
      : {}),
    selectedColumnsByModule: validated.selectedColumnsByModule || {},
    includeSensitive: Boolean(validated.includeSensitive),
    rowCount: preview.totalRows,
    status: "completed",
    progress: 100,
    isBackground: false,
    fileName,
    mimeType,
    createdAt: nowIso,
    completedAt: nowIso
  };

  return { job, datasets };
}

export function redownloadClientExport(
  db: any,
  user: User,
  job: ExportHistoryRecord
): { filesCount: number; fileName: string; source: "cache" | "regenerated" } {
  if (!user || !job) {
    throw new Error("Export record or user session is unavailable.");
  }

  const effectiveIncludeSensitive = Boolean(job.includeSensitive) && Boolean(user.role === "SUPER_ADMIN" || user.role === "ADMIN");
  const hasSelectedIds =
    job.scope === "selected" &&
    job.selectedIdsByModule &&
    Object.values(job.selectedIdsByModule).some((arr) => Array.isArray(arr) && arr.length > 0);

  if (job.scope === "selected" && !hasSelectedIds && !clientExportArtifactCache.has(job.id)) {
    throw new Error("Selected row IDs were not saved for this older export. Please generate a new export.");
  }

  const sanitizedColumns: Partial<Record<ExportModuleId, string[]>> = {};
  if (job.selectedColumnsByModule && typeof job.selectedColumnsByModule === "object") {
    for (const modId of job.modules || []) {
      const cols = job.selectedColumnsByModule[modId];
      if (Array.isArray(cols) && cols.length > 0) {
        sanitizedColumns[modId] = cols;
      }
    }
  }

  const payloadToValidate: ExportRequestPayload = {
    modules: job.modules || [],
    format: job.format || "xlsx",
    scope: job.scope || "all",
    filters: job.filters || {},
    ...(hasSelectedIds ? { selectedIdsByModule: job.selectedIdsByModule } : {}),
    ...(Object.keys(sanitizedColumns).length > 0 ? { selectedColumnsByModule: sanitizedColumns } : {}),
    includeSensitive: effectiveIncludeSensitive
  };

  // Validate RBAC & module access for the current user even if cached
  const validated = validateExportPayload(payloadToValidate, user.role);

  const cached = clientExportArtifactCache.get(job.id);
  if (cached && cached.length > 0 && cached[0].includeSensitive === Boolean(validated.includeSensitive)) {
    cached.forEach((file) => triggerBlobDownload(file.blob, file.fileName));
    return {
      filesCount: cached.length,
      fileName: cached[0].fileName || job.fileName,
      source: "cache"
    };
  }

  if (!db) {
    throw new Error("Workspace data is unavailable to regenerate this export.");
  }

  const { datasets } = buildOfflinePreview(db, validated, user.role);
  const stamp = (job.createdAt || "").slice(0, 10) || new Date().toISOString().slice(0, 10);
  const { files, fileName } = buildExportArtifacts(db, user, datasets, validated.format, {
    stamp,
    preferredFileName: job.fileName,
    includeSensitive: Boolean(validated.includeSensitive)
  });

  cacheExportArtifacts(job.id, files);
  files.forEach((file) => triggerBlobDownload(file.blob, file.fileName));

  return {
    filesCount: files.length,
    fileName: files[0]?.fileName || fileName,
    source: "regenerated"
  };
}

export function getModuleDefaultColumns(moduleId: ExportModuleId): string[] {
  return EXPORT_MODULES_REGISTRY[moduleId].columns
    .filter((c) => c.defaultSelected !== false)
    .map((c) => c.key);
}
