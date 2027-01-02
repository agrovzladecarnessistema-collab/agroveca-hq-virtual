const fs = require("fs");
const path = require("path");

const ROOT_DIR = path.resolve(__dirname, "..");
const TOKENS_FILE = path.join(__dirname, "design_tokens.json");
const DRAFTS_DIR = path.join(ROOT_DIR, "_respaldo_pruebas", "design_drafts");

function ensureDraftsDir() {
  fs.mkdirSync(DRAFTS_DIR, { recursive: true });
}

function getDesignTokens() {
  if (!fs.existsSync(TOKENS_FILE)) return { ok: false, error: "design_tokens.json no encontrado" };
  return { ok: true, tokens: JSON.parse(fs.readFileSync(TOKENS_FILE, "utf8")) };
}

function listDesignDrafts() {
  ensureDraftsDir();
  const files = fs.readdirSync(DRAFTS_DIR).map((name) => {
    const stat = fs.statSync(path.join(DRAFTS_DIR, name));
    return { name, size: stat.size, updatedAt: stat.mtime.toISOString() };
  });
  return { ok: true, drafts: files };
}

function saveDesignDraft(filename, content, kind) {
  ensureDraftsDir();
  const cleanName = String(filename || `draft_${Date.now()}.json`).replace(/[^a-zA-Z0-9._-]/g, "_");
  const fullPath = path.join(DRAFTS_DIR, cleanName);
  const payload = typeof content === "string" ? content : JSON.stringify(content, null, 2);
  fs.writeFileSync(fullPath, payload, "utf8");
  return {
    ok: true,
    saved: path.relative(ROOT_DIR, fullPath),
    kind: kind || "canvas-draft",
    bytes: Buffer.byteLength(payload, "utf8")
  };
}

function buildSheetThemeSpec(title) {
  const { tokens } = getDesignTokens();
  const p = tokens ? tokens.palette : { vinotinto: "#6B0F1A", negro: "#111111", blanco: "#FFFFFF" };
  return {
    ok: true,
    spec: {
      title: String(title || "Plantilla Agroveca"),
      headerBg: p.vinotinto,
      subHeaderBg: p.negro,
      headerText: p.blanco,
      align: "CENTER",
      fontWeight: "bold",
      logoRequired: true,
      note: "Aplicar solo mediante borrador o copia en Drive; respetar V66 READ_ONLY."
    }
  };
}

module.exports = { getDesignTokens, listDesignDrafts, saveDesignDraft, buildSheetThemeSpec };