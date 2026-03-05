const fs = require("fs");
const path = require("path");

const STORE_PATH = path.join(__dirname, "..", "..", "data", "state.json");

const DEFAULT_STATE = {
  locks: {},
  drafts: {},
  submissions: {}
};

function ensureStoreFile() {
  const dir = path.dirname(STORE_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  if (!fs.existsSync(STORE_PATH)) {
    fs.writeFileSync(STORE_PATH, JSON.stringify(DEFAULT_STATE, null, 2), "utf8");
  }
}

function readStore() {
  ensureStoreFile();
  const raw = fs.readFileSync(STORE_PATH, "utf8");
  try {
    const parsed = JSON.parse(raw);
    return {
      locks: parsed.locks || {},
      drafts: parsed.drafts || {},
      submissions: parsed.submissions || {}
    };
  } catch (_) {
    return { ...DEFAULT_STATE };
  }
}

function writeStore(nextState) {
  ensureStoreFile();
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(nextState, null, 2), "utf8");
  fs.renameSync(tmpPath, STORE_PATH);
}

function withStore(mutator) {
  const state = readStore();
  const result = mutator(state) || {};
  writeStore(state);
  return result;
}

module.exports = {
  readStore,
  withStore
};
