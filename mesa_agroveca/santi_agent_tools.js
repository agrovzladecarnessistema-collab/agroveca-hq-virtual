const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { execFileSync } = require("child_process");

const ROOT_DIR = path.resolve(__dirname, "..");
const RUNS_DIR = path.join(__dirname, "runs");
const MEMORY_FILE = path.join(RUNS_DIR, "santi_memory.json");
const ORDERS_FILE = path.join(RUNS_DIR, "santi_orders.json");
const POLICIES_FILE = path.join(__dirname, "policies.json");

function ensureRunsDir() { fs.mkdirSync(RUNS_DIR, { recursive: true }); }
function readJsonSafe(filePath, fallback) {
  try { return fs.existsSync(filePath) ? JSON.parse(fs.readFileSync(filePath, "utf8")) : fallback; }
  catch (_) { return fallback; }
}
function writeJsonSafe(filePath, data) { ensureRunsDir(); fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf8"); }

function loadMemory() {
  return readJsonSafe(MEMORY_FILE, {
    agent: "AG-00",
    updatedAt: null,
    knownFindings: [
      "V66 (Cierre_Costos_Mensual) reporto 0 filas bajo READ_ONLY en ultima simulacion.",
      "pre_genesis_20270101 conservo appsscript.json limpio (sin ANYONE_ANONYMOUS en espejo local)."
    ],
    notes: []
  });
}
function saveMemory(patch) {
  const next = Object.assign({}, loadMemory(), patch, { updatedAt: new Date().toISOString() });
  writeJsonSafe(MEMORY_FILE, next);
  return next;
}
function listOrders() { return readJsonSafe(ORDERS_FILE, []); }
function queueOrder(title, targetScope, summary) {
  const orders = listOrders();
  const entry = {
    id: `ORD-${String(orders.length + 1).padStart(3, "0")}`,
    title: String(title || "Auditoria local"),
    targetScope: String(targetScope || "_respaldo_pruebas"),
    summary: String(summary || ""),
    status: "BORRADOR_LISTO",
    requiresApprovalFor: ["clasp push", "git push", "mutar hojas reales (v6, V66, Cierre General)"],
    createdAt: new Date().toISOString()
  };
  orders.push(entry);
  writeJsonSafe(ORDERS_FILE, orders);
  return entry;
}
function readScriptSlice(relFile, startLine, endLine) {
  const safeRel = String(relFile || "").replace(/^[/\\]+/, "");
  const fullPath = path.resolve(ROOT_DIR, safeRel);
  if (!fullPath.startsWith(ROOT_DIR + path.sep)) return { ok: false, error: "Ruta fuera del repositorio" };
  if (!fs.existsSync(fullPath)) return { ok: false, error: `Archivo no encontrado: ${safeRel}` };
  const lines = fs.readFileSync(fullPath, "utf8").split(/\r?\n/);
  const s = Math.max(1, Number(startLine) || 1);
  const e = Math.min(lines.length, Number(endLine) || Math.min(lines.length, s + 80));
  return { ok: true, file: safeRel, startLine: s, endLine: e, totalLines: lines.length, content: lines.slice(s - 1, e).map((l, i) => `${s + i}: ${l}`).join("\n") };
}
function getLatestAuditReport() {
  ensureRunsDir();
  const files = fs.readdirSync(RUNS_DIR).filter((f) => /^clasp_pull_audit.*\.txt$/i.test(f)).sort().reverse();
  if (!files.length) return null;
  return { file: files[0], tail: fs.readFileSync(path.join(RUNS_DIR, files[0]), "utf8").slice(-2500) };
}
function getGitShortStatus() {
  try { return execFileSync("git", ["status", "-sb"], { cwd: ROOT_DIR, encoding: "utf8" }).trim(); }
  catch (err) { return `git status no disponible: ${err.message}`; }
}
function checkDraftSafety(codeText) {
  const src = String(codeText || "");
  const warnings = [];
  if (/ANYONE_ANONYMOUS/i.test(src)) warnings.push("Detectado ANYONE_ANONYMOUS.");
  if (/USER_DEPLOYING/i.test(src)) warnings.push("Detectado USER_DEPLOYING.");
  if (/clasp\s+(?:cmd\s+)?push/i.test(src)) warnings.push("Incluye clasp push.");
  let syntaxOk = true, syntaxError = null;
  try { new vm.Script(src, { filename: "draft_preflight.js" }); } catch (err) { syntaxOk = false; syntaxError = err.message; }
  return { syntaxOk, syntaxError, warnings, safeForDraft: syntaxOk && warnings.length === 0 };
}
function detectAnomalies(snapshotSummary) {
  const alerts = [];
  const latestAudit = getLatestAuditReport();
  const policies = readJsonSafe(POLICIES_FILE, {});
  const memory = loadMemory();
  if (snapshotSummary && Number(snapshotSummary.v66Rows) === 0) alerts.push({ severity: "WARN", code: "V66_ZERO_ROWS", detail: "Cierre_Costos_Mensual en 0 filas (READ_ONLY)." });
  if (latestAudit && /DIFERENCIA|SOLO EN REMOTO|ANYONE_ANONYMOUS/i.test(latestAudit.tail)) alerts.push({ severity: "INFO", code: "AUDIT_DRIFT", detail: `Hallazgos en ${latestAudit.file}.` });
  return { policiesLoaded: Object.keys(policies).length > 0, memoryFindingsCount: (memory.knownFindings || []).length, alerts };
}
function buildAgentContextBlock(snapshotSummary) {
  const memory = loadMemory();
  const orders = listOrders().slice(-5);
  const latestAudit = getLatestAuditReport();
  const anomalies = detectAnomalies(snapshotSummary);
  const gitStatus = getGitShortStatus();
  return [
    "MODO AGENTE SANTI (AG-00) — HERRAMIENTAS LOCALES ACTIVAS:",
    `- Git: ${gitStatus.replace(/\r?\n/g, " | ")}`,
    `- Memoria previa: ${(memory.knownFindings || []).join(" // ")}`,
    `- Ultimo reporte clasp: ${latestAudit ? latestAudit.file : "ninguno"}`,
    `- Ordenes recientes: ${orders.length ? orders.map((o) => `${o.id}[${o.status}] ${o.title}`).join("; ") : "ninguna"}`,
    `- Alertas proactivas: ${anomalies.alerts.length ? anomalies.alerts.map((a) => `${a.code}: ${a.detail}`).join(" | ") : "sin alertas nuevas"}`,
    "- Regla: Opera libremente en lectura, memoria, borradores locales y preflight; exige OK explicito para clasp push, git push o mutar v6/V66/Cierre General."
  ].join("\n");
}
module.exports = { loadMemory, saveMemory, listOrders, queueOrder, readScriptSlice, getLatestAuditReport, getGitShortStatus, checkDraftSafety, detectAnomalies, buildAgentContextBlock };