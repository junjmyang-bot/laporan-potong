require("dotenv").config();

const express = require("express");
const path = require("path");
const crypto = require("crypto");

const { readStore, withStore } = require("./lib/jsonStore");
const {
  appendSheetsBackup,
  normalizeErrorMessage,
  sendTelegramReport
} = require("./lib/integrations");
const {
  formatTelegramParts,
  toSheetsRow,
  validate
} = require("./report/laporanPotong");

const PORT = Number(process.env.PORT || 8080);
const TIMEZONE = process.env.TZ || "Asia/Jakarta";

const app = express();
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "..", "public")));

function nowIso() {
  return new Date().toISOString();
}

function reportKey(teamId, workDate) {
  return `${teamId}::${workDate}`;
}

function makeLockToken() {
  return crypto.randomUUID();
}

app.get("/api/health", (_, res) => {
  res.json({
    ok: true,
    reportType: "laporan_potong",
    timezone: TIMEZONE,
    now: nowIso()
  });
});

app.get("/api/state", (req, res) => {
  const teamId = String(req.query.teamId || "").trim();
  const workDate = String(req.query.workDate || "").trim();
  if (!teamId || !workDate) {
    return res.status(400).json({ ok: false, message: "teamId/workDate wajib." });
  }

  const key = reportKey(teamId, workDate);
  const state = readStore();
  return res.json({
    ok: true,
    lock: state.locks[key] || null,
    draft: state.drafts[key] || null
  });
});

app.post("/api/lock/open", (req, res) => {
  const teamId = String(req.body.teamId || "").trim();
  const workDate = String(req.body.workDate || "").trim();
  const owner = String(req.body.owner || "").trim();
  if (!teamId || !workDate || !owner) {
    return res.status(400).json({ ok: false, message: "teamId/workDate/owner wajib." });
  }

  const key = reportKey(teamId, workDate);
  const out = withStore((state) => {
    const existing = state.locks[key];
    if (!existing) {
      const lock = {
        owner,
        token: makeLockToken(),
        version: 1,
        updatedAt: nowIso()
      };
      state.locks[key] = lock;
      return { status: 200, body: { ok: true, lock } };
    }
    if (existing.owner === owner) {
      existing.updatedAt = nowIso();
      return { status: 200, body: { ok: true, lock: existing } };
    }
    return {
      status: 409,
      body: {
        ok: false,
        message: `Team sedang dipakai oleh ${existing.owner}. Gunakan Take Over jika perlu.`,
        lock: existing
      }
    };
  });

  return res.status(out.status).json(out.body);
});

app.post("/api/lock/takeover", (req, res) => {
  const teamId = String(req.body.teamId || "").trim();
  const workDate = String(req.body.workDate || "").trim();
  const owner = String(req.body.owner || "").trim();
  if (!teamId || !workDate || !owner) {
    return res.status(400).json({ ok: false, message: "teamId/workDate/owner wajib." });
  }

  const key = reportKey(teamId, workDate);
  const out = withStore((state) => {
    const existing = state.locks[key];
    const nextVersion = existing ? Number(existing.version || 0) + 1 : 1;
    const lock = {
      owner,
      token: makeLockToken(),
      version: nextVersion,
      updatedAt: nowIso()
    };
    state.locks[key] = lock;
    return { status: 200, body: { ok: true, lock } };
  });
  return res.status(out.status).json(out.body);
});

function checkLockAndVersion(state, key, lockToken, version) {
  const lock = state.locks[key];
  if (!lock) return { ok: false, code: 409, message: "Lock team belum dibuka." };
  if (lock.token !== lockToken) {
    return { ok: false, code: 409, message: "Lock token tidak cocok. Refresh dan Open/Take Over ulang." };
  }
  if (Number(lock.version) !== Number(version)) {
    return { ok: false, code: 409, message: "Versi data berubah. Ambil state terbaru lalu ulangi." };
  }
  return { ok: true, lock };
}

app.post("/api/draft/save", (req, res) => {
  const teamId = String(req.body.teamId || "").trim();
  const workDate = String(req.body.workDate || "").trim();
  const lockToken = String(req.body.lockToken || "").trim();
  const version = Number(req.body.version || 0);
  const payload = req.body.payload || {};
  if (!teamId || !workDate || !lockToken || !version) {
    return res.status(400).json({ ok: false, message: "teamId/workDate/lockToken/version wajib." });
  }
  const key = reportKey(teamId, workDate);

  const out = withStore((state) => {
    const checked = checkLockAndVersion(state, key, lockToken, version);
    if (!checked.ok) return { status: checked.code, body: { ok: false, message: checked.message } };

    state.drafts[key] = {
      teamId,
      workDate,
      rootMessageId: payload.rootMessageId || null,
      payload,
      updatedAt: nowIso()
    };
    checked.lock.version += 1;
    checked.lock.updatedAt = nowIso();
    return {
      status: 200,
      body: { ok: true, message: "Draft tersimpan.", version: checked.lock.version }
    };
  });

  return res.status(out.status).json(out.body);
});

app.post("/api/submit", async (req, res) => {
  const teamId = String(req.body.teamId || "").trim();
  const workDate = String(req.body.workDate || "").trim();
  const lockToken = String(req.body.lockToken || "").trim();
  const version = Number(req.body.version || 0);
  const idempotencyKey = String(req.body.idempotencyKey || "").trim();
  const payload = req.body.payload || {};

  if (!teamId || !workDate || !lockToken || !version || !idempotencyKey) {
    return res.status(400).json({ ok: false, message: "teamId/workDate/lockToken/version/idempotencyKey wajib." });
  }

  const validation = validate(payload);
  if (!validation.ok) {
    return res.status(400).json({ ok: false, message: "Validasi gagal.", errors: validation.errors });
  }

  const key = reportKey(teamId, workDate);
  const before = readStore();
  const existing = before.submissions[idempotencyKey];
  if (existing && existing.status === "success") {
    return res.json({ ok: true, idempotencyReused: true, result: existing.result, version: before.locks[key]?.version || version });
  }

  const lockCheck = checkLockAndVersion(before, key, lockToken, version);
  if (!lockCheck.ok) {
    return res.status(lockCheck.code).json({ ok: false, message: lockCheck.message });
  }

  withStore((state) => {
    state.submissions[idempotencyKey] = {
      status: "sending",
      teamId,
      workDate,
      updatedAt: nowIso()
    };
  });

  let telegramResult = null;
  let sheetsResult = null;
  let rootMessageId = payload.rootMessageId || null;
  let warning = null;

  try {
    const textParts = formatTelegramParts({ ...payload, teamId, workDate });
    telegramResult = await sendTelegramReport({
      botToken: process.env.TELEGRAM_BOT_TOKEN,
      chatId: process.env.TELEGRAM_CHAT_ID,
      textParts,
      rootMessageId
    });

    if (!telegramResult.ok && !telegramResult.skipped) {
      throw new Error("Telegram send gagal.");
    }
    if (telegramResult.rootMessageId) {
      rootMessageId = telegramResult.rootMessageId;
    }

    try {
      sheetsResult = await appendSheetsBackup({
        webhookUrl: process.env.SHEETS_WEBHOOK_URL,
        idempotencyKey,
        reportType: "laporan_potong",
        teamId,
        workDate,
        payload: toSheetsRow(
          { ...payload, teamId, workDate },
          { idempotencyKey, submittedAtSystem: nowIso() }
        )
      });
    } catch (error) {
      warning = `Sheets backup gagal: ${normalizeErrorMessage(error, "unknown error")}. Retry tetap tersedia.`;
      sheetsResult = { ok: false, skipped: false, reason: warning };
    }

    const result = {
      telegram: telegramResult,
      sheets: sheetsResult,
      rootMessageId,
      submittedAtSystem: nowIso(),
      warning
    };

    const save = withStore((state) => {
      const checked = checkLockAndVersion(state, key, lockToken, version);
      if (!checked.ok) return { status: checked.code, body: { ok: false, message: checked.message } };

      state.submissions[idempotencyKey] = {
        status: "success",
        teamId,
        workDate,
        updatedAt: nowIso(),
        result
      };
      state.drafts[key] = {
        teamId,
        workDate,
        rootMessageId,
        payload: { ...payload, rootMessageId },
        updatedAt: nowIso()
      };
      checked.lock.version += 1;
      checked.lock.updatedAt = nowIso();
      return { status: 200, body: { ok: true, result, version: checked.lock.version } };
    });
    return res.status(save.status).json(save.body);
  } catch (error) {
    const message = normalizeErrorMessage(error, "Submit gagal");
    withStore((state) => {
      state.submissions[idempotencyKey] = {
        status: "failed",
        teamId,
        workDate,
        updatedAt: nowIso(),
        error: message
      };
    });
    return res.status(500).json({ ok: false, message, retryAvailable: true });
  }
});

app.get("*", (_, res) => {
  res.sendFile(path.join(__dirname, "..", "public", "index.html"));
});

app.listen(PORT, () => {
  console.log(`Laporan Potong app listening on http://localhost:${PORT}`);
});
