const timezone = "Asia/Jakarta";
const statusEl = document.getElementById("submitStatus");
const lockInfoEl = document.getElementById("lockInfo");

const lockState = {
  token: "",
  version: 0,
  owner: ""
};

const pendingKey = "laporan_potong_pending_v1";

function id(id) {
  return document.getElementById(id);
}

function todayJakarta() {
  const fmt = new Intl.DateTimeFormat("sv-SE", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  });
  return fmt.format(new Date());
}

function notify(text, isError = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle("error", isError);
}

function updateLockInfo() {
  lockInfoEl.textContent = lockState.token
    ? `Lock owner: ${lockState.owner} | version: ${lockState.version}`
    : "Belum lock team.";
}

function parseTimedStatus(text) {
  return String(text || "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const m = line.match(/^(\d{2}:\d{2})\s+(.+)$/);
      if (!m) return null;
      return { time: m[1], status: m[2] };
    })
    .filter(Boolean);
}

function parseTimedPack(text) {
  return String(text || "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const m = line.match(/^(\d{2}:\d{2})\s+(\d+)$/);
      if (!m) return null;
      return { time: m[1], pack: Number(m[2]) };
    })
    .filter(Boolean);
}

function formData() {
  return {
    teamId: id("teamId").value.trim(),
    workDate: id("workDate").value,
    shift: id("shift").value.trim(),
    pelapor: id("pelapor").value.trim(),
    productName: id("productName").value.trim(),
    machineSettingShortCm: id("machineSettingShortCm").value.trim(),
    machineSettingLongCm: id("machineSettingLongCm").value.trim(),
    tlSettingChecked: id("tlSettingChecked").checked,
    machineSetter: id("machineSetter").value.trim(),
    machineSettingStatus: parseTimedStatus(id("machineSettingStatus").value),
    siliconeStatus: parseTimedStatus(id("siliconeStatus").value),
    defrostEntries: parseTimedPack(id("defrostEntries").value),
    totalFrozenTakenPack: Number(id("totalFrozenTakenPack").value || 0),
    totalDiscardPack: Number(id("totalDiscardPack").value || 0),
    totalNetPack: Number(id("totalNetPack").value || 0),
    pillowReady: id("pillowReady").checked,
    cutEvents: String(id("cutEvents").value || "")
      .split("\n")
      .map((x) => x.trim())
      .filter(Boolean),
    totalCutPack: Number(id("totalCutPack").value || 0),
    machineType: id("machineType").value.trim(),
    leftoverKg: Number(id("leftoverKg").value || 0),
    leftoverPack: Number(id("leftoverPack").value || 0),
    isFinishedNote: id("isFinishedNote").value.trim()
  };
}

function fillForm(payload = {}) {
  const set = (key, value) => {
    if (id(key)) id(key).value = value ?? "";
  };
  set("shift", payload.shift);
  set("pelapor", payload.pelapor);
  set("productName", payload.productName);
  set("machineSettingShortCm", payload.machineSettingShortCm);
  set("machineSettingLongCm", payload.machineSettingLongCm);
  if (typeof payload.tlSettingChecked === "boolean") id("tlSettingChecked").checked = payload.tlSettingChecked;
  set("machineSetter", payload.machineSetter);
  if (Array.isArray(payload.machineSettingStatus)) {
    set("machineSettingStatus", payload.machineSettingStatus.map((x) => `${x.time} ${x.status}`).join("\n"));
  }
  if (Array.isArray(payload.siliconeStatus)) {
    set("siliconeStatus", payload.siliconeStatus.map((x) => `${x.time} ${x.status}`).join("\n"));
  }
  if (Array.isArray(payload.defrostEntries)) {
    set("defrostEntries", payload.defrostEntries.map((x) => `${x.time} ${x.pack}`).join("\n"));
  }
  set("totalFrozenTakenPack", payload.totalFrozenTakenPack);
  set("totalDiscardPack", payload.totalDiscardPack);
  set("totalNetPack", payload.totalNetPack);
  if (typeof payload.pillowReady === "boolean") id("pillowReady").checked = payload.pillowReady;
  if (Array.isArray(payload.cutEvents)) set("cutEvents", payload.cutEvents.join("\n"));
  set("totalCutPack", payload.totalCutPack);
  set("machineType", payload.machineType);
  set("leftoverKg", payload.leftoverKg);
  set("leftoverPack", payload.leftoverPack);
  set("isFinishedNote", payload.isFinishedNote);
}

function draftStorageKey(teamId, workDate) {
  return `laporan_potong_draft_${teamId}_${workDate}`;
}

function saveLocalDraft() {
  const data = formData();
  if (!data.teamId || !data.workDate) return;
  localStorage.setItem(draftStorageKey(data.teamId, data.workDate), JSON.stringify(data));
}

function loadLocalDraft(teamId, workDate) {
  const raw = localStorage.getItem(draftStorageKey(teamId, workDate));
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (_) {
    return null;
  }
}

function readPending() {
  const raw = localStorage.getItem(pendingKey);
  if (!raw) return [];
  try {
    return JSON.parse(raw);
  } catch (_) {
    return [];
  }
}

function writePending(list) {
  localStorage.setItem(pendingKey, JSON.stringify(list));
}

function upsertPending(item) {
  const list = readPending();
  const idx = list.findIndex((x) => x.idempotencyKey === item.idempotencyKey);
  if (idx >= 0) list[idx] = item;
  else list.push(item);
  writePending(list);
}

function removePending(idempotencyKey) {
  writePending(readPending().filter((x) => x.idempotencyKey !== idempotencyKey));
}

function makeIdempotencyKey(data) {
  return `laporan-potong:${data.teamId}:${data.workDate}:${Date.now()}`;
}

async function api(path, method, body) {
  const resp = await fetch(path, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const err = new Error(json.message || `HTTP ${resp.status}`);
    err.payload = json;
    throw err;
  }
  return json;
}

async function openLock(isTakeover = false) {
  const teamId = id("teamId").value.trim();
  const workDate = id("workDate").value;
  const owner = id("pelapor").value.trim() || "operator";
  if (!teamId || !workDate) {
    notify("Isi Team ID dan Tanggal kerja dulu.", true);
    return;
  }
  const endpoint = isTakeover ? "/api/lock/takeover" : "/api/lock/open";
  const result = await api(endpoint, "POST", { teamId, workDate, owner });
  lockState.token = result.lock.token;
  lockState.version = result.lock.version;
  lockState.owner = result.lock.owner;
  updateLockInfo();
  notify(isTakeover ? "Take over berhasil." : "Open team berhasil.");

  await reloadState();
}

async function reloadState() {
  const teamId = id("teamId").value.trim();
  const workDate = id("workDate").value;
  if (!teamId || !workDate) return;

  const result = await api(`/api/state?teamId=${encodeURIComponent(teamId)}&workDate=${encodeURIComponent(workDate)}`, "GET");
  if (result.lock) {
    lockState.token = result.lock.token;
    lockState.version = result.lock.version;
    lockState.owner = result.lock.owner;
    updateLockInfo();
  }
  if (result.draft && result.draft.payload) {
    fillForm(result.draft.payload);
  } else {
    const local = loadLocalDraft(teamId, workDate);
    if (local) fillForm(local);
  }
}

function clientValidate(data) {
  if (!data.teamId || !data.workDate || !data.shift || !data.pelapor) {
    return "Team, tanggal, shift, pelapor wajib diisi.";
  }
  if (!lockState.token || !lockState.version) {
    return "Lock team dulu (Open Team/Take Over Team).";
  }
  if (!data.tlSettingChecked) {
    return "TL kupas wajib cek setting mesin sebelum submit.";
  }
  return "";
}

async function saveDraftRemote() {
  const data = formData();
  const err = clientValidate(data);
  if (err) {
    notify(err, true);
    return;
  }
  const result = await api("/api/draft/save", "POST", {
    teamId: data.teamId,
    workDate: data.workDate,
    lockToken: lockState.token,
    version: lockState.version,
    payload: data
  });
  lockState.version = result.version;
  updateLockInfo();
  saveLocalDraft();
  notify("Draft tersimpan.");
}

async function submitOnce(item) {
  const result = await api("/api/submit", "POST", item);
  lockState.version = result.version || lockState.version;
  updateLockInfo();
  return result;
}

async function submitReport() {
  const data = formData();
  const err = clientValidate(data);
  if (err) {
    notify(err, true);
    return;
  }
  const idempotencyKey = makeIdempotencyKey(data);
  const item = {
    teamId: data.teamId,
    workDate: data.workDate,
    lockToken: lockState.token,
    version: lockState.version,
    idempotencyKey,
    payload: data
  };

  upsertPending({ ...item, status: "pending", createdAt: Date.now() });
  notify("sending...");

  try {
    const result = await submitOnce(item);
    removePending(idempotencyKey);
    saveLocalDraft();
    const warn = result.result && result.result.warning ? `\nWarning: ${result.result.warning}` : "";
    notify(`success${warn}`);
  } catch (error) {
    upsertPending({ ...item, status: "failed", error: error.message, updatedAt: Date.now() });
    notify(`failed: ${error.message}\nRetry tersedia.`, true);
  }
}

async function retryPending() {
  const list = readPending();
  if (!list.length) {
    notify("Pending queue kosong.");
    return;
  }
  notify(`Retry ${list.length} pending submission...`);
  for (const item of list) {
    try {
      await submitOnce(item);
      removePending(item.idempotencyKey);
    } catch (_) {
      upsertPending({ ...item, status: "failed", updatedAt: Date.now() });
    }
  }
  notify(`Retry selesai. Pending tersisa: ${readPending().length}`);
}

function init() {
  id("workDate").value = todayJakarta();
  updateLockInfo();

  const autosaveIds = [
    "teamId",
    "workDate",
    "shift",
    "pelapor",
    "productName",
    "machineSettingShortCm",
    "machineSettingLongCm",
    "machineSetter",
    "machineSettingStatus",
    "siliconeStatus",
    "defrostEntries",
    "totalFrozenTakenPack",
    "totalDiscardPack",
    "totalNetPack",
    "cutEvents",
    "totalCutPack",
    "machineType",
    "leftoverKg",
    "leftoverPack",
    "isFinishedNote"
  ];

  autosaveIds.forEach((k) => id(k).addEventListener("input", saveLocalDraft));
  id("tlSettingChecked").addEventListener("change", saveLocalDraft);
  id("pillowReady").addEventListener("change", saveLocalDraft);

  id("openLockBtn").addEventListener("click", async () => {
    try {
      await openLock(false);
    } catch (e) {
      notify(e.message, true);
    }
  });
  id("takeoverBtn").addEventListener("click", async () => {
    try {
      await openLock(true);
    } catch (e) {
      notify(e.message, true);
    }
  });
  id("loadStateBtn").addEventListener("click", async () => {
    try {
      await reloadState();
      notify("State terbaru dimuat.");
    } catch (e) {
      notify(e.message, true);
    }
  });
  id("saveDraftBtn").addEventListener("click", async () => {
    try {
      await saveDraftRemote();
    } catch (e) {
      notify(e.message, true);
    }
  });
  id("submitBtn").addEventListener("click", submitReport);
  id("retryBtn").addEventListener("click", retryPending);
}

init();
