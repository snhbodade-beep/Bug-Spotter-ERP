import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import express from "express";
import { ExportRateLimiter, registerExportRoutes } from "../server/exportService.ts";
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

let server: http.Server;
let baseUrl = "";
let tmpExportsDir = "";
let mockDb: any;

function resetMockDb() {
  mockDb = {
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

const origThreshold = process.env.EXPORT_ASYNC_THRESHOLD;
const origRateMax = process.env.EXPORT_RATE_LIMIT_MAX;

const sharedLimiter = new ExportRateLimiter(
  () => Number(process.env.EXPORT_RATE_LIMIT_MAX || 20),
  () => 60000
);

before(async () => {
  resetMockDb();
  tmpExportsDir = fs.mkdtempSync(path.join(os.tmpdir(), "bugspotter-export-routes-"));

  const app = express();
  app.use(express.json());

  registerExportRoutes(app, {
    readDB: () => mockDb,
    writeDB: (nextDb) => {
      mockDb = nextDb;
    },
    getRequestUser: (req, db) => {
      const roleHeader = req.headers["x-test-role"];
      if (!roleHeader) return null;
      const norm = String(roleHeader).trim().toUpperCase().replace(/[\s-]+/g, "_");
      return db.users.find((u: any) => u.role === roleHeader || u.role === norm) || null;
    },
    appendAuditLog: (db, category, action, description, userEmail, userRole) => {
      db.logs.unshift({
        id: `log-${Date.now()}-${db.logs.length}`,
        timestamp: new Date().toISOString(),
        category,
        action,
        description,
        userEmail,
        userRole
      });
    },
    exportsDir: tmpExportsDir,
    rateLimiter: sharedLimiter
  });

  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (addr && typeof addr === "object") {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

after(async () => {
  if (origThreshold === undefined) delete process.env.EXPORT_ASYNC_THRESHOLD;
  else process.env.EXPORT_ASYNC_THRESHOLD = origThreshold;

  if (origRateMax === undefined) delete process.env.EXPORT_RATE_LIMIT_MAX;
  else process.env.EXPORT_RATE_LIMIT_MAX = origRateMax;

  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (tmpExportsDir) {
    fs.rmSync(tmpExportsDir, { recursive: true, force: true });
  }
});

describe("Export REST API Integration Tests", () => {
  it("rejects unauthenticated requests (401) and Read-Only Management users (403)", async () => {
    const unauth = await fetch(`${baseUrl}/api/exports/config`);
    assert.equal(unauth.status, 401);

    const readOnly = await fetch(`${baseUrl}/api/exports/config`, {
      headers: { "x-test-role": "Read-Only Management" }
    });
    assert.equal(readOnly.status, 403);

    const readOnlyCreate = await fetch(`${baseUrl}/api/exports`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-test-role": "Read-Only Management"
      },
      body: JSON.stringify({ modules: ["students"], format: "xlsx", scope: "all" })
    });
    assert.equal(readOnlyCreate.status, 403);
  });

  it("blocks Contributor from admin-only modules and PII unmasking", async () => {
    const usersAttempt = await fetch(`${baseUrl}/api/exports`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-test-role": "Contributor"
      },
      body: JSON.stringify({ modules: ["users"], format: "xlsx", scope: "all" })
    });
    assert.equal(usersAttempt.status, 403);

    const unmaskAttempt = await fetch(`${baseUrl}/api/exports`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-test-role": "Contributor"
      },
      body: JSON.stringify({ modules: ["students"], format: "xlsx", scope: "all", includeSensitive: true })
    });
    assert.equal(unmaskAttempt.status, 403);
  });

  it("previews, generates, streams download, and logs audit history for sync export", async () => {
    resetMockDb();
    sharedLimiter.reset();

    const previewRes = await fetch(`${baseUrl}/api/exports/preview`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-test-role": "Admin"
      },
      body: JSON.stringify({
        modules: ["payments", "students"],
        format: "xlsx",
        scope: "all"
      })
    });
    assert.equal(previewRes.status, 200);
    const previewJson: any = await previewRes.json();
    assert.equal(previewJson.totalRows, 4);
    assert.equal(previewJson.bundleType, "workbook");
    assert.ok(previewJson.sampleRows.length > 0);

    const createRes = await fetch(`${baseUrl}/api/exports`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-test-role": "Admin"
      },
      body: JSON.stringify({
        modules: ["payments", "students"],
        format: "xlsx",
        scope: "all"
      })
    });
    assert.equal(createRes.status, 201);
    const { job }: any = await createRes.json();
    assert.equal(job.status, "completed");
    assert.equal(job.isBackground, false);
    assert.ok(job.fileName.endsWith(".xlsx"));

    // Verify audit log recorded the Export action
    assert.equal(mockDb.logs[0].category, "Export");
    assert.equal(mockDb.logs[0].action, "Export");
    assert.match(mockDb.logs[0].description, /Payment Records, Students List/);

    // Verify status endpoint
    const statusRes = await fetch(`${baseUrl}/api/exports/${job.id}`, {
      headers: { "x-test-role": "Admin" }
    });
    assert.equal(statusRes.status, 200);
    const statusJson: any = await statusRes.json();
    assert.equal(statusJson.job.id, job.id);

    // Stream file download and confirm XLSX ZIP signature (PK)
    const dlRes = await fetch(`${baseUrl}/api/exports/${job.id}/download`, {
      headers: { "x-test-role": "Admin" }
    });
    assert.equal(dlRes.status, 200);
    assert.match(dlRes.headers.get("content-disposition") || "", /attachment;/);
    const buf = Buffer.from(await dlRes.arrayBuffer());
    assert.equal(buf.subarray(0, 2).toString("utf8"), "PK");
  });

  it("handles background job queue (202 Accepted), polling, notification, and rate limits (429)", async () => {
    resetMockDb();
    sharedLimiter.reset();
    process.env.EXPORT_ASYNC_THRESHOLD = "3";
    process.env.EXPORT_RATE_LIMIT_MAX = "20";

    // Generate 5 payment rows to exceed threshold of 3
    for (let i = 0; i < 4; i++) {
      mockDb.payments.push({
        ...defaultPayments[0],
        id: `pay-extra-${i}`,
        receiptNumber: `REC-EXTRA-${i}`
      });
    }

    const createBgRes = await fetch(`${baseUrl}/api/exports`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-test-role": "Super Admin"
      },
      body: JSON.stringify({
        modules: ["payments"],
        format: "pdf",
        scope: "all"
      })
    });
    assert.equal(createBgRes.status, 202);
    const { job }: any = await createBgRes.json();
    assert.equal(job.isBackground, true);

    // Poll until completed
    let polledJob: any = job;
    for (let attempt = 0; attempt < 40 && polledJob.status === "processing"; attempt++) {
      await new Promise((r) => setTimeout(r, 40));
      const pollRes = await fetch(`${baseUrl}/api/exports/${job.id}`, {
        headers: { "x-test-role": "Super Admin" }
      });
      const pollData: any = await pollRes.json();
      polledJob = pollData.job;
    }

    assert.equal(polledJob.status, "completed");
    assert.ok(polledJob.fileName.endsWith(".pdf"));
    assert.match(mockDb.notifications[0].title, /^Export Ready:/);

    const dlPdf = await fetch(`${baseUrl}/api/exports/${job.id}/download`, {
      headers: { "x-test-role": "Super Admin" }
    });
    assert.equal(dlPdf.status, 200);
    const pdfBuf = Buffer.from(await dlPdf.arrayBuffer());
    assert.equal(pdfBuf.subarray(0, 5).toString("utf8"), "%PDF-");

    // Verify interactive preview does NOT consume the export download rate-limit quota
    process.env.EXPORT_RATE_LIMIT_MAX = "2";
    sharedLimiter.reset();
    for (let i = 0; i < 4; i++) {
      const previewOk = await fetch(`${baseUrl}/api/exports/preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-test-role": "Admin" },
        body: JSON.stringify({ modules: ["courses"], format: "csv", scope: "all" })
      });
      assert.equal(previewOk.status, 200);
    }

    // Verify actual export creation enforces rate limit (429 + Retry-After)
    for (let i = 0; i < 2; i++) {
      const okRes = await fetch(`${baseUrl}/api/exports`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-test-role": "Admin" },
        body: JSON.stringify({ modules: ["courses"], format: "csv", scope: "all" })
      });
      assert.equal(okRes.status, 201);
    }
    const throttled = await fetch(`${baseUrl}/api/exports`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-role": "Admin" },
      body: JSON.stringify({ modules: ["courses"], format: "csv", scope: "all" })
    });
    assert.equal(throttled.status, 429);
    assert.ok(Number(throttled.headers.get("retry-after")) >= 1);
  });
});
