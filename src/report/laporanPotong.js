const TIMEZONE = process.env.TZ || "Asia/Jakarta";

function nowJakartaHHMM() {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).format(new Date());
}

function normalizeText(value) {
  return String(value || "").trim();
}

function normalizeName(value) {
  const cleaned = normalizeText(value).toLowerCase();
  return cleaned.replace(/\b\w/g, (c) => c.toUpperCase());
}

function yesNoSymbol(value) {
  return value ? "O" : "X";
}

function toNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function validate(payload) {
  const errors = [];

  const requiredText = [
    ["teamId", "Team wajib diisi."],
    ["shift", "Shift wajib diisi."],
    ["pelapor", "Nama pelapor wajib diisi."],
    ["productName", "Produk wajib diisi."],
    ["machineSetter", "Petugas setting mesin wajib diisi."]
  ];
  requiredText.forEach(([key, message]) => {
    if (!normalizeText(payload[key])) errors.push(message);
  });

  if (!payload.tlSettingChecked) {
    errors.push("TL kupas harus cek setting mesin sebelum submit.");
  }
  if (!Array.isArray(payload.machineSettingStatus) || payload.machineSettingStatus.length === 0) {
    errors.push("Status setting mesin minimal 1 titik waktu.");
  }
  if (!Array.isArray(payload.siliconeStatus) || payload.siliconeStatus.length === 0) {
    errors.push("Status silikon minimal 1 titik waktu.");
  }
  if (!Array.isArray(payload.defrostEntries) || payload.defrostEntries.length === 0) {
    errors.push("Defrost minimal 1 catatan ambil.");
  }

  const totalTaken = (payload.defrostEntries || []).reduce(
    (sum, e) => sum + toNumber(e.pack),
    0
  );
  const discard = toNumber(payload.totalDiscardPack);
  const computedNet = totalTaken - discard;

  if (toNumber(payload.totalFrozenTakenPack) !== totalTaken) {
    errors.push("Total barang beku diambil tidak sesuai rincian defrost.");
  }
  if (toNumber(payload.totalNetPack) !== computedNet) {
    errors.push("Total net tidak sesuai (total ambil - total buang).");
  }

  return { ok: errors.length === 0, errors };
}

function buildMessageBlocks(payload) {
  const dateLabel = normalizeText(payload.workDate) || new Date().toISOString().slice(0, 10);
  const totalTaken = (payload.defrostEntries || []).reduce(
    (sum, e) => sum + toNumber(e.pack),
    0
  );

  const headerBlock = [
    "13. Laporan Potong",
    `Tanggal: ${dateLabel}`,
    `Team: ${normalizeText(payload.teamId)} | Shift: ${normalizeText(payload.shift)} | Pelapor: ${normalizeName(payload.pelapor)}`
  ].join("\n");

  const petugasBlock = [
    "Petugas",
    `- TL kupas cek setting: ${yesNoSymbol(payload.tlSettingChecked)}`,
    `- Petugas setting mesin: ${normalizeName(payload.machineSetter)}`
  ].join("\n");

  const machineStatusLines = (payload.machineSettingStatus || []).map(
    (x) => `- ${normalizeText(x.time)}: ${normalizeText(x.status)}`
  );
  const siliconeLines = (payload.siliconeStatus || []).map(
    (x) => `- ${normalizeText(x.time)}: ${normalizeText(x.status)}`
  );

  const detailKerjaBlock = [
    "Detail kerja",
    `- Produk: ${normalizeText(payload.productName)}`,
    `- Pembatas pendek: ${normalizeText(payload.machineSettingShortCm)} cm`,
    `- Pembatas panjang: ${normalizeText(payload.machineSettingLongCm)} cm`,
    "- Status setting mesin:",
    ...(machineStatusLines.length ? machineStatusLines : ["- (tidak ada data)"]),
    "- Cek silikon (bintik hitam):",
    ...(siliconeLines.length ? siliconeLines : ["- (tidak ada data)"])
  ].join("\n");

  const defrostLines = (payload.defrostEntries || []).map(
    (x) => `- ${normalizeText(x.time)}: ambil ${normalizeText(payload.productName)} ${toNumber(x.pack)} pack`
  );
  const defrostBlock = [
    "Status defrost",
    ...(defrostLines.length ? defrostLines : ["- (tidak ada data)"]),
    `- Total barang beku diambil: ${totalTaken} pack`,
    `- Total dibuang (basi): ${toNumber(payload.totalDiscardPack)} pack`,
    `- Total net: ${toNumber(payload.totalNetPack)} pack`,
    `- Tempat buang pillow siap: ${yesNoSymbol(payload.pillowReady)}`
  ].join("\n");

  const cutEventLines = (payload.cutEvents || [])
    .map((x) => normalizeText(x))
    .filter(Boolean)
    .map((line) => `- ${line}`);

  const potongBlock = [
    "Status potong",
    ...(cutEventLines.length ? cutEventLines : ["- (tidak ada data)"]),
    `- Total hasil potong: ${toNumber(payload.totalCutPack)} pack / ${normalizeText(payload.machineType)}`
  ].join("\n");

  const handoverBlock = [
    "Handover sisa barang",
    `- Sisa barang: ${toNumber(payload.leftoverKg)} kg / ${toNumber(payload.leftoverPack)} pack`,
    `- Sudah habis: ${normalizeText(payload.isFinishedNote) || "-"}`
  ].join("\n");

  return [headerBlock, petugasBlock, detailKerjaBlock, defrostBlock, potongBlock, handoverBlock];
}

function splitByStructure(blocks, limit = 3500) {
  const parts = [];
  let current = "";

  const pushCurrent = () => {
    if (current.trim()) parts.push(current.trim());
    current = "";
  };

  const appendBlock = (block) => {
    if (!block) return;
    const chunk = current ? `${current}\n\n${block}` : block;
    if (chunk.length <= limit) {
      current = chunk;
      return;
    }
    if (current) pushCurrent();
    if (block.length <= limit) {
      current = block;
      return;
    }

    const lines = block.split("\n");
    let local = "";
    for (const line of lines) {
      const candidate = local ? `${local}\n${line}` : line;
      if (candidate.length <= limit) {
        local = candidate;
      } else {
        if (local) parts.push(local);
        local = line;
      }
    }
    if (local) current = local;
  };

  blocks.forEach(appendBlock);
  pushCurrent();

  if (parts.length <= 1) return parts;
  const hhmm = nowJakartaHHMM();
  return parts.map((part, idx) => {
    if (idx === 0) return part;
    return `Lanjutan laporan mulai ${hhmm} (part ${idx + 1})\n${part}`;
  });
}

function toSheetsRow(payload, meta = {}) {
  return {
    reportType: "laporan_potong",
    teamId: normalizeText(payload.teamId),
    shift: normalizeText(payload.shift),
    pelapor: normalizeName(payload.pelapor),
    workDate: normalizeText(payload.workDate),
    productName: normalizeText(payload.productName),
    machineSettingShortCm: normalizeText(payload.machineSettingShortCm),
    machineSettingLongCm: normalizeText(payload.machineSettingLongCm),
    tlSettingChecked: Boolean(payload.tlSettingChecked),
    machineSetter: normalizeName(payload.machineSetter),
    totalFrozenTakenPack: toNumber(payload.totalFrozenTakenPack),
    totalDiscardPack: toNumber(payload.totalDiscardPack),
    totalNetPack: toNumber(payload.totalNetPack),
    pillowReady: Boolean(payload.pillowReady),
    totalCutPack: toNumber(payload.totalCutPack),
    machineType: normalizeText(payload.machineType),
    leftoverKg: toNumber(payload.leftoverKg),
    leftoverPack: toNumber(payload.leftoverPack),
    isFinishedNote: normalizeText(payload.isFinishedNote),
    submittedAtSystem: meta.submittedAtSystem || new Date().toISOString(),
    idempotencyKey: meta.idempotencyKey || ""
  };
}

function formatTelegramParts(payload) {
  const blocks = buildMessageBlocks(payload);
  return splitByStructure(blocks);
}

module.exports = {
  formatTelegramParts,
  toSheetsRow,
  validate
};
