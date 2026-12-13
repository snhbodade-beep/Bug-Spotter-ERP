"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.validateAndFormatIndianPhone = validateAndFormatIndianPhone;
exports.isWithinQuietHoursIst = isWithinQuietHoursIst;
exports.sanitizePayrollExternalText = sanitizePayrollExternalText;
exports.buildServerDedupeKey = buildServerDedupeKey;
exports.renderServerTemplate = renderServerTemplate;
exports.resolveServerRuleAndTemplate = resolveServerRuleAndTemplate;
exports.sendEmailViaAdapter = sendEmailViaAdapter;
exports.sendSmsViaAdapter = sendSmsViaAdapter;
exports.dispatchNotificationPipeline = dispatchNotificationPipeline;
exports.processQueuedQuietHoursNotifications = processQueuedQuietHoursNotifications;
const firestore_1 = require("firebase-admin/firestore");
const SEQUENTIAL_DUMMIES = new Set([
    "0123456789",
    "1234567890",
    "2345678901",
    "3456789012",
    "4567890123",
    "5678901234",
    "6789012345",
    "7890123456",
    "8901234567",
    "9012345678",
    "9876543210",
    "8765432109",
    "7654321098",
    "6543210987"
]);
function validateAndFormatIndianPhone(raw) {
    const trimmed = String(raw || "").trim();
    if (!trimmed) {
        return { valid: false, formatted: "", e164: "", error: "Phone number is empty" };
    }
    const hasPlus91 = /^\+\s*91(?:[\s\-]|$)/.test(trimmed) || trimmed.startsWith("+91");
    const allDigits = trimmed.replace(/\D/g, "");
    let digits = allDigits;
    if (hasPlus91) {
        digits = allDigits.startsWith("91") ? allDigits.slice(2) : allDigits;
    }
    else if (allDigits.length >= 11 && allDigits.startsWith("91")) {
        digits = allDigits.slice(2);
    }
    else if (allDigits.startsWith("0")) {
        digits = allDigits.slice(1);
    }
    if (digits.length !== 10 || !/^[6-9]\d{9}$/.test(digits)) {
        return { valid: false, formatted: trimmed, e164: "", error: "Invalid 10-digit Indian mobile number" };
    }
    if (/^(\d)\1{9}$/.test(digits) || SEQUENTIAL_DUMMIES.has(digits) || /(\d)\1{6,}/.test(digits)) {
        return { valid: false, formatted: trimmed, e164: "", error: "Dummy or repeated mobile number rejected" };
    }
    return {
        valid: true,
        formatted: `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`,
        e164: `+91${digits}`
    };
}
function parseHm(hm, fallback) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(hm || "").trim());
    if (!m)
        return fallback;
    return Math.min(23, Number(m[1])) * 60 + Math.min(59, Number(m[2]));
}
function isWithinQuietHoursIst(now = new Date(), startHm = "21:00", endHm = "08:00") {
    const startMin = parseHm(startHm, 21 * 60);
    const endMin = parseHm(endHm, 8 * 60);
    if (startMin === endMin)
        return false;
    let hour = now.getUTCHours();
    let minute = now.getUTCMinutes();
    try {
        const parts = new Intl.DateTimeFormat("en-GB", {
            timeZone: "Asia/Kolkata",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false
        }).formatToParts(now);
        hour = Number(parts.find((p) => p.type === "hour")?.value ?? hour) % 24;
        minute = Number(parts.find((p) => p.type === "minute")?.value ?? minute) % 60;
    }
    catch {
        // fallback
    }
    const cur = hour * 60 + minute;
    return startMin > endMin ? cur >= startMin || cur < endMin : cur >= startMin && cur < endMin;
}
function sanitizePayrollExternalText(category, channel, text, monthLabel) {
    if (category !== "Payroll" || channel === "in_app")
        return text;
    const suffix = monthLabel ? ` for ${monthLabel}` : "";
    if (/(₹|rs\.?|inr|\b\d{3,}\b)/i.test(text)) {
        return channel === "sms"
            ? `BugSpotter ERP: Your payroll${suffix} is ready. Open portal to view details.`
            : `Your payroll${suffix} is ready`;
    }
    return text;
}
function buildServerDedupeKey(ruleId, recipientKey, periodKey) {
    const clean = (s) => String(s || "na")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9._-]+/g, "_")
        .slice(0, 80);
    return `${clean(ruleId)}__${clean(recipientKey)}__${clean(periodKey)}`;
}
function renderServerTemplate(template, variables) {
    return String(template || "").replace(/\{([a-zA-Z0-9_]+)\}/g, (_match, key) => {
        const val = variables[key];
        return val !== undefined && val !== null && String(val).trim() !== ""
            ? String(val)
            : `{${key}}`;
    });
}
async function resolveServerRuleAndTemplate(db, fallback) {
    const [ruleSnap, tplSnap] = await Promise.all([
        db.doc(`notificationRules/${fallback.ruleId}`).get().catch(() => null),
        db.doc(`notificationTemplates/${fallback.templateId}`).get().catch(() => null)
    ]);
    const ruleData = ruleSnap?.exists ? ruleSnap.data() || {} : {};
    const tplId = String(ruleData.templateId || fallback.templateId);
    let resolvedTplData = tplSnap?.exists ? tplSnap.data() || {} : {};
    if (tplId !== fallback.templateId) {
        const altTpl = await db.doc(`notificationTemplates/${tplId}`).get().catch(() => null);
        if (altTpl?.exists) {
            resolvedTplData = altTpl.data() || {};
        }
    }
    const enabled = (ruleData.enabled === undefined ? true : Boolean(ruleData.enabled)) &&
        (resolvedTplData.active === undefined ? true : Boolean(resolvedTplData.active));
    return {
        enabled,
        ruleId: fallback.ruleId,
        templateId: tplId,
        category: ruleData.category || fallback.category,
        priority: ruleData.priority || fallback.priority,
        channels: Array.isArray(ruleData.channels) && ruleData.channels.length > 0
            ? ruleData.channels
            : fallback.channels,
        respectQuietHours: ruleData.respectQuietHours === undefined
            ? fallback.respectQuietHours
            : Boolean(ruleData.respectQuietHours),
        inAppTitle: String(resolvedTplData.inAppTitle || fallback.inAppTitle),
        inAppBody: String(resolvedTplData.inAppBody || fallback.inAppBody),
        emailSubject: String(resolvedTplData.emailSubject || fallback.emailSubject),
        emailBody: String(resolvedTplData.emailBody || fallback.emailBody),
        smsBody: String(resolvedTplData.smsBody || fallback.smsBody),
        dltTemplateId: resolvedTplData.dltTemplateId
            ? String(resolvedTplData.dltTemplateId)
            : fallback.dltTemplateId
    };
}
async function withRetry(op, maxAttempts = 3) {
    let lastError = "Unknown dispatch failure";
    let lastProvider = "none";
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
            const res = await op();
            lastProvider = res.provider;
            if (res.ok) {
                return { ok: true, attempts: attempt, provider: res.provider, messageId: res.messageId };
            }
            lastError = res.error || "Provider rejected request";
            if (!res.transient) {
                return { ok: false, attempts: attempt, provider: res.provider, error: lastError };
            }
        }
        catch (err) {
            lastError = err?.message || String(err);
        }
        if (attempt < maxAttempts) {
            await new Promise((r) => setTimeout(r, 250 * Math.pow(3, attempt - 1)));
        }
    }
    return { ok: false, attempts: maxAttempts, provider: lastProvider, error: lastError };
}
async function sendEmailViaAdapter(params) {
    const provider = String(params.settings.emailProvider || "disabled");
    const from = String(params.settings.emailFromAddress || params.settings.email || "noreply@bugspotter.in");
    if (params.settings.emailAlertsEnabled === false || provider === "disabled") {
        return { ok: true, provider: "dry_run", messageId: `dry-email-${Date.now()}` };
    }
    if (provider === "resend") {
        const apiKey = process.env.RESEND_API_KEY;
        if (!apiKey) {
            return { ok: true, provider: "dry_run_missing_resend_key", messageId: `dry-resend-${Date.now()}` };
        }
        const resp = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
            body: JSON.stringify({ from, to: [params.to], subject: params.subject, text: params.body })
        });
        if (!resp.ok) {
            const errText = await resp.text().catch(() => resp.statusText);
            return { ok: false, provider: "resend", error: errText.slice(0, 300), transient: resp.status >= 500 };
        }
        const json = (await resp.json().catch(() => ({})));
        return { ok: true, provider: "resend", messageId: json.id || `resend-${Date.now()}` };
    }
    if (provider === "sendgrid") {
        const apiKey = process.env.SENDGRID_API_KEY;
        if (!apiKey) {
            return { ok: true, provider: "dry_run_missing_sendgrid_key", messageId: `dry-sg-${Date.now()}` };
        }
        const resp = await fetch("https://api.sendgrid.com/v3/mail/send", {
            method: "POST",
            headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
            body: JSON.stringify({
                personalizations: [{ to: [{ email: params.to }] }],
                from: { email: from },
                subject: params.subject,
                content: [{ type: "text/plain", value: params.body }]
            })
        });
        if (!resp.ok) {
            const errText = await resp.text().catch(() => resp.statusText);
            return { ok: false, provider: "sendgrid", error: errText.slice(0, 300), transient: resp.status >= 500 };
        }
        return {
            ok: true,
            provider: "sendgrid",
            messageId: resp.headers.get("x-message-id") || `sg-${Date.now()}`
        };
    }
    const webhook = process.env.EMAIL_WEBHOOK_URL;
    if (!webhook) {
        return { ok: true, provider: "dry_run_smtp", messageId: `dry-smtp-${Date.now()}` };
    }
    const resp = await fetch(webhook, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ from, to: params.to, subject: params.subject, body: params.body })
    });
    if (!resp.ok) {
        return { ok: false, provider: "smtp", error: resp.statusText, transient: resp.status >= 500 };
    }
    return { ok: true, provider: "smtp", messageId: `smtp-${Date.now()}` };
}
async function sendSmsViaAdapter(params) {
    const provider = String(params.settings.smsProvider || "disabled");
    if (params.settings.smsAlertsEnabled === false || provider === "disabled") {
        return { ok: true, provider: "dry_run", messageId: `dry-sms-${Date.now()}` };
    }
    if (provider === "msg91") {
        const authKey = process.env.MSG91_AUTH_KEY;
        if (!authKey) {
            return { ok: true, provider: "dry_run_missing_msg91_key", messageId: `dry-msg91-${Date.now()}` };
        }
        const resp = await fetch("https://control.msg91.com/api/v5/flow/", {
            method: "POST",
            headers: { authkey: authKey, "Content-Type": "application/json" },
            body: JSON.stringify({
                template_id: params.dltTemplateId || "",
                sender: String(params.settings.smsSenderId || "BUGSPT"),
                mobiles: params.toE164.replace("+", ""),
                message: params.body
            })
        });
        if (!resp.ok) {
            const errText = await resp.text().catch(() => resp.statusText);
            return { ok: false, provider: "msg91", error: errText.slice(0, 300), transient: resp.status >= 500 };
        }
        return { ok: true, provider: "msg91", messageId: `msg91-${Date.now()}` };
    }
    if (provider === "twilio") {
        const sid = process.env.TWILIO_ACCOUNT_SID;
        const token = process.env.TWILIO_AUTH_TOKEN;
        const fromNum = process.env.TWILIO_FROM_NUMBER;
        if (!sid || !token || !fromNum) {
            return { ok: true, provider: "dry_run_missing_twilio_env", messageId: `dry-twilio-${Date.now()}` };
        }
        const form = new URLSearchParams({ To: params.toE164, From: fromNum, Body: params.body });
        const resp = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
            method: "POST",
            headers: {
                Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`,
                "Content-Type": "application/x-www-form-urlencoded"
            },
            body: form.toString()
        });
        if (!resp.ok) {
            const errText = await resp.text().catch(() => resp.statusText);
            return { ok: false, provider: "twilio", error: errText.slice(0, 300), transient: resp.status >= 500 };
        }
        const json = (await resp.json().catch(() => ({})));
        return { ok: true, provider: "twilio", messageId: json.sid || `twilio-${Date.now()}` };
    }
    return { ok: true, provider: "dry_run", messageId: `dry-sms-${Date.now()}` };
}
async function dispatchNotificationPipeline(db, payload) {
    if (payload.targetIsDeleted) {
        return { skippedDeleted: true, logIds: [] };
    }
    if (payload.dedupeKey) {
        const candidateKeys = [
            payload.dedupeKey,
            `${payload.dedupeKey}:in_app`,
            `${payload.dedupeKey}:email`,
            `${payload.dedupeKey}:sms`,
            `${payload.dedupeKey}:whatsapp`
        ];
        const dupSnap = await db
            .collection("notificationLogs")
            .where("dedupeKey", "in", candidateKeys)
            .limit(5)
            .get();
        const alreadySentOrQueued = dupSnap.docs.some((d) => {
            const st = d.data()?.status;
            return st === "sent" || st === "queued" || st === "read";
        });
        if (alreadySentOrQueued) {
            return { deduped: true, logIds: [] };
        }
    }
    const settingsSnap = await db.doc("settings/default").get();
    const settings = settingsSnap.exists ? settingsSnap.data() || {} : {};
    if (settings.notificationsEnabled === false) {
        return { logIds: [] };
    }
    let prefs = null;
    if (payload.recipientId) {
        const prefSnap = await db.doc(`notificationPreferences/${payload.recipientId}`).get();
        prefs = prefSnap.exists ? prefSnap.data() || null : null;
    }
    const now = new Date();
    const quiet = isWithinQuietHoursIst(now, String(settings.quietHoursStart || "21:00"), String(settings.quietHoursEnd || "08:00"));
    const logIds = [];
    let notificationId;
    const isCriticalCategory = ["Payroll", "Fees", "Approvals"].includes(payload.category);
    const catPref = prefs?.categories?.[payload.category];
    for (const channel of payload.channels) {
        const logId = `nlog-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
        if (channel === "in_app") {
            const inAppAllowed = isCriticalCategory ? true : catPref?.inApp !== false;
            if (!inAppAllowed)
                continue;
            notificationId = `notif-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
            await db.doc(`notifications/${notificationId}`).set({
                id: notificationId,
                title: String(payload.title).slice(0, 180),
                message: String(payload.message).slice(0, 600),
                type: payload.priority === "critical" || payload.priority === "high" ? "warning" : "info",
                category: payload.category,
                priority: payload.priority,
                ...(payload.recipientId ? { recipientId: payload.recipientId } : {}),
                ...(payload.recipientEmail ? { recipientEmail: payload.recipientEmail.slice(0, 160) } : {}),
                ...(payload.recipientRole ? { role: payload.recipientRole } : {}),
                ...(payload.link ? { link: payload.link } : {}),
                channels: payload.channels,
                status: "sent",
                timestamp: now.toISOString(),
                read: false,
                ...(payload.dedupeKey ? { dedupeKey: payload.dedupeKey.slice(0, 180) } : {}),
                ...(payload.ruleId ? { ruleId: payload.ruleId } : {}),
                actorUid: payload.actorUid,
                ...(payload.actorName ? { actorName: payload.actorName.slice(0, 120) } : {}),
                ...(payload.actorRole ? { actorRole: payload.actorRole.slice(0, 60) } : {}),
                createdByUid: payload.actorUid,
                createdAt: firestore_1.FieldValue.serverTimestamp(),
                updatedAt: firestore_1.FieldValue.serverTimestamp()
            });
            await db.doc(`notificationLogs/${logId}`).set({
                id: logId,
                notificationId,
                ...(payload.ruleId ? { ruleId: payload.ruleId } : {}),
                ...(payload.templateId ? { templateId: payload.templateId } : {}),
                category: payload.category,
                priority: payload.priority,
                ...(payload.recipientId ? { recipientId: payload.recipientId } : {}),
                recipientLabel: payload.recipientLabel.slice(0, 160),
                channel: "in_app",
                status: "sent",
                attempts: 1,
                ...(payload.dedupeKey ? { dedupeKey: `${payload.dedupeKey}:in_app`.slice(0, 180) } : {}),
                provider: "in_app",
                subjectOrTitle: String(payload.title).slice(0, 180),
                bodyPreview: String(payload.message).slice(0, 600),
                triggeredByUid: payload.actorUid,
                ...(payload.actorRole ? { triggeredByRole: payload.actorRole } : {}),
                createdAt: firestore_1.FieldValue.serverTimestamp(),
                sentAt: firestore_1.FieldValue.serverTimestamp(),
                updatedAt: firestore_1.FieldValue.serverTimestamp()
            });
            logIds.push(logId);
            continue;
        }
        if (channel === "email") {
            if (settings.emailAlertsEnabled === false || (prefs && (!prefs.emailEnabled || catPref?.email === false))) {
                continue;
            }
            if (!payload.recipientEmail || !payload.recipientEmail.includes("@")) {
                await db.doc(`notificationLogs/${logId}`).set({
                    id: logId,
                    ...(payload.ruleId ? { ruleId: payload.ruleId } : {}),
                    category: payload.category,
                    priority: payload.priority,
                    ...(payload.recipientId ? { recipientId: payload.recipientId } : {}),
                    recipientLabel: payload.recipientLabel.slice(0, 160),
                    channel: "email",
                    status: "failed",
                    attempts: 1,
                    errorMessage: "Missing or invalid recipient email address.",
                    subjectOrTitle: sanitizePayrollExternalText(payload.category, "email", payload.emailSubject || payload.title, payload.monthLabel).slice(0, 180),
                    bodyPreview: "Skipped invalid email",
                    triggeredByUid: payload.actorUid,
                    createdAt: firestore_1.FieldValue.serverTimestamp(),
                    updatedAt: firestore_1.FieldValue.serverTimestamp()
                });
                logIds.push(logId);
                continue;
            }
            const safeSubj = sanitizePayrollExternalText(payload.category, "email", payload.emailSubject || payload.title, payload.monthLabel).slice(0, 180);
            const safeBody = sanitizePayrollExternalText(payload.category, "email", payload.emailBody || payload.message, payload.monthLabel).slice(0, 600);
            const res = await withRetry(() => sendEmailViaAdapter({
                to: payload.recipientEmail,
                subject: safeSubj,
                body: safeBody,
                settings
            }));
            await db.doc(`notificationLogs/${logId}`).set({
                id: logId,
                ...(notificationId ? { notificationId } : {}),
                ...(payload.ruleId ? { ruleId: payload.ruleId } : {}),
                ...(payload.templateId ? { templateId: payload.templateId } : {}),
                category: payload.category,
                priority: payload.priority,
                ...(payload.recipientId ? { recipientId: payload.recipientId } : {}),
                recipientLabel: payload.recipientEmail.slice(0, 160),
                channel: "email",
                status: res.ok ? "sent" : "failed",
                attempts: res.attempts,
                ...(payload.dedupeKey ? { dedupeKey: `${payload.dedupeKey}:email`.slice(0, 180) } : {}),
                provider: res.provider,
                ...(res.messageId ? { providerMessageId: res.messageId } : {}),
                ...(res.error ? { errorMessage: res.error } : {}),
                subjectOrTitle: safeSubj,
                bodyPreview: safeBody,
                triggeredByUid: payload.actorUid,
                ...(payload.actorRole ? { triggeredByRole: payload.actorRole } : {}),
                createdAt: firestore_1.FieldValue.serverTimestamp(),
                ...(res.ok ? { sentAt: firestore_1.FieldValue.serverTimestamp() } : {}),
                updatedAt: firestore_1.FieldValue.serverTimestamp()
            });
            logIds.push(logId);
            continue;
        }
        if (channel === "sms") {
            if (settings.smsAlertsEnabled === false || (prefs && (!prefs.smsEnabled || catPref?.sms === false))) {
                continue;
            }
            const phoneCheck = validateAndFormatIndianPhone(payload.recipientPhone || "");
            const safeSmsBody = sanitizePayrollExternalText(payload.category, "sms", payload.smsBody || payload.message, payload.monthLabel).slice(0, 320);
            if (!phoneCheck.valid) {
                await db.doc(`notificationLogs/${logId}`).set({
                    id: logId,
                    ...(payload.ruleId ? { ruleId: payload.ruleId } : {}),
                    category: payload.category,
                    priority: payload.priority,
                    ...(payload.recipientId ? { recipientId: payload.recipientId } : {}),
                    recipientLabel: payload.recipientLabel.slice(0, 160),
                    channel: "sms",
                    status: "failed",
                    attempts: 1,
                    errorMessage: phoneCheck.error || "Invalid mobile number",
                    subjectOrTitle: "SMS Skipped (Invalid Phone)",
                    bodyPreview: safeSmsBody,
                    triggeredByUid: payload.actorUid,
                    createdAt: firestore_1.FieldValue.serverTimestamp(),
                    updatedAt: firestore_1.FieldValue.serverTimestamp()
                });
                logIds.push(logId);
                continue;
            }
            const todayKey = now.toISOString().slice(0, 10);
            const monthKey = now.toISOString().slice(0, 7);
            const cap = Number(settings.dailySmsCap ?? 250);
            const dailyUsed = settings.dailySmsDate === todayKey ? Number(settings.dailySmsCount ?? 0) : 0;
            if (cap > 0 && dailyUsed >= cap) {
                await db.doc(`notificationLogs/${logId}`).set({
                    id: logId,
                    ...(payload.ruleId ? { ruleId: payload.ruleId } : {}),
                    category: payload.category,
                    priority: payload.priority,
                    ...(payload.recipientId ? { recipientId: payload.recipientId } : {}),
                    recipientLabel: phoneCheck.formatted,
                    channel: "sms",
                    status: "failed",
                    attempts: 1,
                    errorMessage: `Daily SMS cap reached (${dailyUsed}/${cap}).`,
                    subjectOrTitle: "SMS Cap Exceeded",
                    bodyPreview: safeSmsBody,
                    triggeredByUid: payload.actorUid,
                    createdAt: firestore_1.FieldValue.serverTimestamp(),
                    updatedAt: firestore_1.FieldValue.serverTimestamp()
                });
                logIds.push(logId);
                continue;
            }
            if (quiet && payload.respectQuietHours !== false && payload.priority !== "critical") {
                await db.doc(`notificationLogs/${logId}`).set({
                    id: logId,
                    ...(notificationId ? { notificationId } : {}),
                    ...(payload.ruleId ? { ruleId: payload.ruleId } : {}),
                    ...(payload.templateId ? { templateId: payload.templateId } : {}),
                    category: payload.category,
                    priority: payload.priority,
                    ...(payload.recipientId ? { recipientId: payload.recipientId } : {}),
                    recipientLabel: phoneCheck.formatted,
                    channel: "sms",
                    status: "queued",
                    attempts: 0,
                    quietHoursDeferred: true,
                    ...(payload.dedupeKey ? { dedupeKey: `${payload.dedupeKey}:sms`.slice(0, 180) } : {}),
                    provider: String(settings.smsProvider || "disabled"),
                    subjectOrTitle: safeSmsBody.slice(0, 180),
                    bodyPreview: safeSmsBody,
                    triggeredByUid: payload.actorUid,
                    ...(payload.actorRole ? { triggeredByRole: payload.actorRole } : {}),
                    createdAt: firestore_1.FieldValue.serverTimestamp(),
                    updatedAt: firestore_1.FieldValue.serverTimestamp()
                });
                logIds.push(logId);
                continue;
            }
            const res = await withRetry(() => sendSmsViaAdapter({
                toE164: phoneCheck.e164,
                body: safeSmsBody,
                dltTemplateId: payload.dltTemplateId,
                settings
            }));
            if (res.ok) {
                const monthlyUsed = settings.monthlySmsMonth === monthKey ? Number(settings.monthlySmsCount ?? 0) : 0;
                await db.doc("settings/default").set({
                    dailySmsDate: todayKey,
                    dailySmsCount: dailyUsed + 1,
                    monthlySmsMonth: monthKey,
                    monthlySmsCount: monthlyUsed + 1
                }, { merge: true });
            }
            await db.doc(`notificationLogs/${logId}`).set({
                id: logId,
                ...(notificationId ? { notificationId } : {}),
                ...(payload.ruleId ? { ruleId: payload.ruleId } : {}),
                ...(payload.templateId ? { templateId: payload.templateId } : {}),
                category: payload.category,
                priority: payload.priority,
                ...(payload.recipientId ? { recipientId: payload.recipientId } : {}),
                recipientLabel: phoneCheck.formatted,
                channel: "sms",
                status: res.ok ? "sent" : "failed",
                attempts: res.attempts,
                ...(payload.dedupeKey ? { dedupeKey: `${payload.dedupeKey}:sms`.slice(0, 180) } : {}),
                provider: res.provider,
                ...(res.messageId ? { providerMessageId: res.messageId } : {}),
                ...(res.error ? { errorMessage: res.error } : {}),
                subjectOrTitle: safeSmsBody.slice(0, 180),
                bodyPreview: safeSmsBody,
                triggeredByUid: payload.actorUid,
                ...(payload.actorRole ? { triggeredByRole: payload.actorRole } : {}),
                createdAt: firestore_1.FieldValue.serverTimestamp(),
                ...(res.ok ? { sentAt: firestore_1.FieldValue.serverTimestamp() } : {}),
                updatedAt: firestore_1.FieldValue.serverTimestamp()
            });
            logIds.push(logId);
        }
    }
    return { notificationId, logIds };
}
async function processQueuedQuietHoursNotifications(db) {
    const settingsSnap = await db.doc("settings/default").get();
    const settings = settingsSnap.exists ? settingsSnap.data() || {} : {};
    const now = new Date();
    if (isWithinQuietHoursIst(now, String(settings.quietHoursStart || "21:00"), String(settings.quietHoursEnd || "08:00"))) {
        return 0;
    }
    const snap = await db
        .collection("notificationLogs")
        .where("status", "==", "queued")
        .limit(50)
        .get();
    let flushed = 0;
    for (const docSnap of snap.docs) {
        const data = docSnap.data() || {};
        if (data.channel !== "sms")
            continue;
        const phoneCheck = validateAndFormatIndianPhone(String(data.recipientLabel || ""));
        if (!phoneCheck.valid) {
            await docSnap.ref.update({
                status: "failed",
                attempts: Number(data.attempts || 0) + 1,
                errorMessage: "Queued phone failed re-validation.",
                updatedAt: firestore_1.FieldValue.serverTimestamp()
            });
            continue;
        }
        const res = await withRetry(() => sendSmsViaAdapter({
            toE164: phoneCheck.e164,
            body: String(data.bodyPreview || data.subjectOrTitle || ""),
            settings
        }));
        await docSnap.ref.update({
            status: res.ok ? "sent" : "failed",
            attempts: res.attempts,
            provider: res.provider,
            ...(res.messageId ? { providerMessageId: res.messageId } : {}),
            ...(res.error ? { errorMessage: res.error } : {}),
            ...(res.ok ? { sentAt: firestore_1.FieldValue.serverTimestamp() } : {}),
            quietHoursDeferred: false,
            updatedAt: firestore_1.FieldValue.serverTimestamp()
        });
        if (res.ok)
            flushed++;
    }
    return flushed;
}
//# sourceMappingURL=notificationEngine.js.map