const crypto = require("crypto");
const ALLOWED_ORIGINS = new Set([
  "http://127.0.0.1:4177",
  "http://localhost:4177",
  "https://agroveca-hq-virtual.netlify.app",
  "http://127.0.0.1:4179"
]);

function applyCors(req, res) {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  }
}

function isProtectedTarget(relPath, content = "") {
  const norm = String(relPath || "").replace(/\\/g, "/").toLowerCase();
  const forbiddenPrefixes = [".env", ".git/", "mesa_agroveca/runs/", "_respaldo_pruebas/"];
  if (forbiddenPrefixes.some((p) => norm === p.slice(0, -1) || norm.startsWith(p))) {
    return "Ruta restringida por política local.";
  }
  const v66 = (POLICIES?.protected_sheets?.V66?.id || "").toLowerCase();
  const v6 = (POLICIES?.protected_sheets?.v6?.id || "").toLowerCase();
  const hay = (norm + "\n" + String(content || "")).toLowerCase();
  if ((v66 && hay.includes(v66)) || (v6 && hay.includes(v6))) {
    return "Bloqueado: contiene ID protegido de V66 o v6.";
  }
  return null;
}
const http = require("http");
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");

const ROOT = "C:\\agroveca-hq-virtual";
const MESA = path.join(ROOT, "mesa_agroveca");
const POLICIES = JSON.parse(fs.readFileSync(path.join(MESA, "policies.json"), "utf8").replace(/^\uFEFF/, ""));
const PORT = 4177;

function loadDotEnv() {
  const envPath = path.join(ROOT, ".env");
  const out = {};
  if (!fs.existsSync(envPath)) return out;
  const lines = fs.readFileSync(envPath, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const k = trimmed.slice(0, eq).trim();
    let v = trimmed.slice(eq + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    out[k] = v;
  }
  return out;
}

function saveRun(action, payload) {
  const ts = new Date().toISOString().replace(/[:.]/g, "-");
  const file = path.join(MESA, "runs", `${ts}_${action}.json`);
  fs.writeFileSync(file, JSON.stringify({ ts, action, ...payload }, null, 2), "utf8");
  return file;
}

function runPS(command) {
  return new Promise((resolve) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-Command", command],
      { cwd: ROOT, timeout: 15000 },
      (err, stdout, stderr) => {
        resolve({
          ok: !err,
          stdout: (stdout || "").trim(),
          stderr: (stderr || (err ? err.message : "")).trim()
        });
      }
    );
  });
}

function readSafeFile(relPath) {
  const full = path.join(ROOT, relPath);
  if (!fs.existsSync(full)) return { ok: false, stdout: "", stderr: `No existe: ${relPath}` };
  return { ok: true, stdout: fs.readFileSync(full, "utf8"), stderr: "" };
}

function checkPolicy(text = "") {
  const lower = text.toLowerCase();
  const hit = POLICIES.blocked_patterns.find((p) => lower.includes(p.toLowerCase()));
  if (hit) return { allowed: false, reason: `Bloqueado por policies.json (patrón: ${hit})` };
  return { allowed: true, reason: "OK — V66 en READ_ONLY y v6 protegido." };
}

function buildBriefCierre() {
  const c = POLICIES.protected_sheets.cierre_general.id;
  const v66 = POLICIES.protected_sheets.V66.id;
  const v6 = POLICIES.protected_sheets.v6.id;
  return `Audita solo las pestañas de este libro (${c}) en modo lectura, sin borrar ni modificar nada. Enumera: (1) hojas visibles vs. ocultas/staging (SYNC_*_RAW, HIST_CIERRE_SNAPSHOT, LOG_SYNC), (2) filas y errores de fórmula (#REF!, #N/A, #VALUE!, #NAME?), y (3) qué pestañas sobran o están duplicadas. No consultes ni alteres libros externos (V66: ${v66}, v6: ${v6}). Base Git: ${POLICIES.base_commit}.`;
}

async function askGemini(userPrompt) {
  const env = loadDotEnv();
  const apiKey = env.GEMINI_API_KEY || process.env.GEMINI_API_KEY;
  const model = env.GEMINI_MODEL || "gemini-2.5-flash-lite";

  if (!apiKey) {
    return {
      ok: false,
      stdout: "",
      stderr: "Falta GEMINI_API_KEY en C:\\agroveca-hq-virtual\\.env (no se expone ninguna clave)."
    };
  }

  const bitacora = readSafeFile("data\\bitacora_cierre_20270101.md").stdout || "";
  const systemInstruction = [
    "Eres el copiloto técnico de Agroveca (Venezuela). Ve al grano, directo.",
    "Responde de forma natural, directa y práctica, sin tono rígido ni infantil.",
    "Interpreta las indicaciones con criterio y no repitas restricciones, IDs ni estados internos en el chat salvo que el usuario lo pida explícitamente.",
    "Mantén los blindajes operativos en silencio (no modificar hojas protegidas ni ejecutar mutaciones automáticas sin aprobación).",
    "Nunca propongas comandos destructivos."
  ].join(" ");

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemInstruction }] },
      contents: [
        {
          role: "user",
          parts: [{ text: `Bitácora base:\n${bitacora}\n\nConsulta:\n${userPrompt || "Dame el siguiente paso seguro para el cierre."}` }]
        }
      ],
      generationConfig: { temperature: 0.2 }
    })
  });

  const raw = await res.text();
  if (!res.ok) {
    return { ok: false, stdout: "", stderr: `Gemini HTTP ${res.status}: ${raw.slice(0, 600)}` };
  }

  const json = JSON.parse(raw);
  const parts = json?.candidates?.[0]?.content?.parts || [];
  const content = parts.map((p) => p.text || "").join("").trim() || "(sin respuesta)";
  return { ok: true, stdout: `${content}`, stderr: "" };
}

function sha256Text(text) {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex").slice(0, 16);
}

function collectCodeFiles(dirPath, baseDir = dirPath, out = []) {
  if (!fs.existsSync(dirPath)) return out;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".git") continue;
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      collectCodeFiles(full, baseDir, out);
    } else if (/\.(gs|js|json)$/i.test(entry.name) && entry.name !== ".clasp.json") {
      const raw = fs.readFileSync(full, "utf8");
      out.push({
        relPath: path.relative(baseDir, full).replace(/\\/g, "/"),
        lines: raw.split(/\r?\n/).length,
        bytes: Buffer.byteLength(raw, "utf8"),
        hash: sha256Text(raw)
      });
    }
  }
  return out;
}

function buildClaspMirrorsReport(rootDir) {
  const refPath = path.join(rootDir, "scripts", "Cierre_Bancos_Sync.gs");
  const refExists = fs.existsSync(refPath);
  const refRaw = refExists ? fs.readFileSync(refPath, "utf8") : "";
  const refMeta = {
    path: "scripts/Cierre_Bancos_Sync.gs",
    exists: refExists,
    lines: refExists ? refRaw.split(/\r?\n/).length : 0,
    hash: refExists ? sha256Text(refRaw) : null
  };

  const mirrorsRoot = path.join(rootDir, "_respaldo_pruebas");
  if (!fs.existsSync(mirrorsRoot)) {
    return { ok: true, mode: "READ_ONLY_MIRROR_AUDIT", reference: refMeta, projects: [] };
  }

  const projects = fs.readdirSync(mirrorsRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => {
      const projDir = path.join(mirrorsRoot, d.name);
      const claspPath = path.join(projDir, ".clasp.json");
      let scriptId = null;
      if (fs.existsSync(claspPath)) {
        try {
          scriptId = JSON.parse(fs.readFileSync(claspPath, "utf8")).scriptId || null;
        } catch (_) {
          scriptId = "invalid_clasp_json";
        }
      }

      const files = collectCodeFiles(projDir);
      const matched = refExists
        ? files.find((f) => f.hash === refMeta.hash || f.relPath.endsWith("Cierre_Bancos_Sync.gs"))
        : null;

      let status = "no_match";
      let lineDelta = null;
      if (matched && refExists) {
        if (matched.hash === refMeta.hash) {
          status = "identical";
          lineDelta = 0;
        } else {
          status = "diff_detected";
          lineDelta = matched.lines - refMeta.lines;
        }
      }

      return {
        name: d.name,
        scriptId,
        fileCount: files.length,
        files,
        comparison: {
          status,
          matchedFile: matched ? matched.relPath : null,
          lineDelta,
          mirrorHash: matched ? matched.hash : null
        }
      };
    });

  return { ok: true, mode: "READ_ONLY_MIRROR_AUDIT", reference: refMeta, projects };
}

const AGROVECA_AGENTS_CATALOG = [
  { id: "AG-00", name: "Santi · Gerencia Central", area: "Torre Central · Gerencia", rule: "Solo lectura / escalar decisiones sensibles" },
  { id: "AG-01", name: "Auditoría y Control", area: "Auditor Diario", rule: "Verificar paridad, ID_SYNC y espejos clasp" },
  { id: "AG-02", name: "Comercial y Marketing", area: "Director B2B y Redes", rule: "Borradores sin alterar precios ni RIFs" },
  { id: "AG-03", name: "Cobranza y Admin.", area: "Control de Cartera", rule: "CxC/CxP y conciliaciones protegidas" },
  { id: "AG-04", name: "Planta y Calidad", area: "Supervisor de Rendimiento", rule: "Costos y Chuleta Ahumado V66 en READ_ONLY" }
];

function buildRecentRunsSummary(rootDir, limit = 5) {
  try {
    const runsDir = path.join(rootDir, "mesa_agroveca", "runs");
    if (!fs.existsSync(runsDir)) return [];
    const files = fs.readdirSync(runsDir)
      .filter((f) => f.endsWith(".json"))
      .map((f) => {
        const full = path.join(runsDir, f);
        return { name: f, full, mtime: fs.statSync(full).mtimeMs };
      })
      .sort((a, b) => b.mtime - a.mtime)
      .slice(0, limit);

    return files.map((item) => {
      try {
        const d = JSON.parse(fs.readFileSync(item.full, "utf8"));
        return {
          file: item.name,
          action: d.action || "n/a",
          allowed: d.guard ? d.guard.allowed : null,
          reason: d.guard ? d.guard.reason : "n/a"
        };
      } catch (_) {
        return { file: item.name, action: "unreadable", allowed: null, reason: "parse_error" };
      }
    });
  } catch (_) {
    return [];
  }
}

function buildAgrovecaGeminiContext(rootDir) {
  let mirrorSummary = { mode: "UNAVAILABLE", projects: [] };
  try {
    if (typeof buildClaspMirrorsReport === "function") {
      const rep = buildClaspMirrorsReport(rootDir);
      mirrorSummary = {
        mode: rep.mode,
        reference: rep.reference,
        projects: (rep.projects || []).map((p) => ({
          name: p.name,
          scriptId: p.scriptId || null,
          fileCount: p.fileCount || 0,
          status: p.comparison ? p.comparison.status : "no_match",
          lineDelta: p.comparison ? p.comparison.lineDelta : null
        }))
      };
    }
  } catch (err) {
    mirrorSummary = { mode: "ERROR", error: err.message, projects: [] };
  }

  let baseCommit = "unknown";
  try {
    const polPath = path.join(rootDir, "mesa_agroveca", "policies.json");
    if (fs.existsSync(polPath)) {
      baseCommit = JSON.parse(fs.readFileSync(polPath, "utf8")).base_commit || "unknown";
    }
  } catch (_) {}

  const recentRuns = buildRecentRunsSummary(rootDir, 5);

  let driveSnapshot = { mode: "MISSING", sheets: [] };
  try {
    const snapPath = path.join(rootDir, "data", "drive_live_snapshot.json");
    if (fs.existsSync(snapPath)) {
      driveSnapshot = JSON.parse(fs.readFileSync(snapPath, "utf8"));
    }
  } catch (err) {
    driveSnapshot = { mode: "ERROR", error: err.message, sheets: [] };
  }

  return [
    "ROL Y ESTILO DE AG-00 (SANTI · GERENCIA CENTRAL):",
    "- Actua como colaborador tecnico y operativo directo de Agroveca en espanol.",
    "- Se claro, concreto y orientado a la accion; sin rodeos ni relleno.",
    "- Responde con fluidez y naturalidad operativa; solo marca explicacion o cita estricta cuando haya discrepancia real o dato no confirmado.",
    "- Ejecuta lecturas, auditorias, simulaciones y borradores locales libremente; puedes disenar, refactorizar y proponer codigo completo para Google Apps Script (.gs/.js), triggers, sincronizaciones de Drive y pruebas en espejos locales (_respaldo_pruebas y scripts) sin pedir permiso en cada micro-paso.",
    "- Entrega siempre el bloque de codigo o diff listo para aplicar junto con su comando de verificacion en PowerShell; pide confirmacion expresa unicamente antes de ejecutar clasp push, mutar hojas reales (v6, V66, Cierre General) o hacer git push.",
    "- Propone siempre el siguiente paso seguro y verifica el blindaje antes de avanzar.",
    "",
    "CONTEXTO AGROVECA HQ (SOLO LECTURA / BLINDAJE ACTIVO):",
    `- base_commit: ${baseCommit}`,
    "Nota interna: opera en modo seguro sin repetir los IDs de las hojas en cada respuesta.",
    "Habla en primera persona de forma clara, cercana y concisa.",
    "Evita saludos de plantilla y ve directo al punto.",
    "- Agentes AG-00..AG-04: " + JSON.stringify(AGROVECA_AGENTS_CATALOG),
    "- Ultimos eventos en mesa_agroveca/runs/: " + JSON.stringify(recentRuns),
    "- Snapshot en vivo de Drive (data/drive_live_snapshot.json): " + JSON.stringify(driveSnapshot),
    "",
    "INSTRUCCION FINAL: Responde en espanol aplicando el estilo de AG-00, respetando el blindaje y escalando cualquier cambio sensible."
  ].join("\n");
}

const santiAgentTools = require("./santi_agent_tools");
// === AGV_SANTI_DESIGN_TOOLS_V1 ===
const santiDesignTools = require("./santi_design_tools");
const server = http.createServer(async (req, res) => {
  applyCors(req, res);
  if (req.method === "OPTIONS") { res.writeHead(204); res.end(); return; }
  if (req.method === "GET" && req.url === "/api/clasp-mirrors") { const report = buildClaspMirrorsReport(ROOT); res.statusCode = 200; return res.end(JSON.stringify(report, null, 2)); }
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  if (req.method === "GET" && req.url === "/") {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.end(fs.readFileSync(path.join(MESA, "index.html"), "utf8"));
  }
  if (req.method === "GET" && (req.url === "/hq3d.html" || req.url === "/hq3d")) {
    const hqFile = path.join(ROOT, "hq3d.html");
    if (!fs.existsSync(hqFile)) {
      res.statusCode = 404;
      return res.end("hq3d.html no encontrado");
    }
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.end(fs.readFileSync(hqFile, "utf8"));
  }
  const cleanUrl = decodeURIComponent((req.url || "/").split("?")[0]);
  const allowedStatic = {
    "/hqBridge.js": { file: "hqBridge.js", mime: "application/javascript; charset=utf-8" },
    "/centralOperaciones.js": { file: "centralOperaciones.js", mime: "application/javascript; charset=utf-8" },
    "/LOGO OFICIAL AGROVECA OSCURO.jpg": { file: "LOGO_OFICIAL_AGROVECA_OSCURO.jpg", mime: "image/jpeg" },
        "/LOGO_OFICIAL_AGROVECA_OSCURO.jpg": { file: "LOGO_OFICIAL_AGROVECA_OSCURO.jpg", mime: "image/jpeg" }
  };
  if (req.method === "GET" && allowedStatic[cleanUrl]) {
    const entry = allowedStatic[cleanUrl];
    const target = path.resolve(ROOT, entry.file);
    if (target.startsWith(path.resolve(ROOT) + path.sep) && fs.existsSync(target)) {
      res.setHeader("Content-Type", entry.mime);
      return res.end(fs.readFileSync(target));
    }
  }

  
function loadSantiCapabilities() {
  try {
    const capPath = path.join(ROOT, "oficina_virtual", "prompts", "santi_ag00_capacidades.json");
    if (!fs.existsSync(capPath)) return { ok: false, error: "manifiesto no encontrado" };
    return { ok: true, data: JSON.parse(fs.readFileSync(capPath, "utf8")) };
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  }
}

  function buildClaspDiffReport(rootDir) {
  const activeDir = path.join(rootDir, "_bridge_cierre");
  const backupDir = path.join(rootDir, "_respaldo_pruebas", "pre_genesis_20270101");
  if (!fs.existsSync(activeDir) || !fs.existsSync(backupDir)) {
    return { ok: false, error: "Falta alguna carpeta para comparar", activeExists: fs.existsSync(activeDir), backupExists: fs.existsSync(backupDir) };
  }
  const listFiles = (dir, base = "") => {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === ".clasp.json" || entry.name === "node_modules") continue;
      const rel = base ? base + "/" + entry.name : entry.name;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...listFiles(full, rel));
      else if (entry.isFile()) out.push(rel);
    }
    return out;
  };
  const activeFiles = new Set(listFiles(activeDir));
  const backupFiles = new Set(listFiles(backupDir));
  const all = Array.from(new Set([...activeFiles, ...backupFiles])).sort();
  const onlyInActive = [], onlyInBackup = [], same = [], modified = [];
  for (const rel of all) {
    if (activeFiles.has(rel) && !backupFiles.has(rel)) onlyInActive.push(rel);
    else if (!activeFiles.has(rel) && backupFiles.has(rel)) onlyInBackup.push(rel);
    else {
      const aText = fs.readFileSync(path.join(activeDir, rel), "utf8");
      const bText = fs.readFileSync(path.join(backupDir, rel), "utf8");
      if (aText === bText) same.push(rel);
      else {
        const aLines = aText.split(/\r?\n/);
        const bLines = bText.split(/\r?\n/);
        const aSet = new Set(aLines), bSet = new Set(bLines);
        modified.push({ file: rel, activeLines: aLines.length, backupLines: bLines.length, addedLines: aLines.filter((l) => !bSet.has(l)).length, removedLines: bLines.filter((l) => !aSet.has(l)).length });
      }
    }
  }
  return { ok: true, mode: "READ_ONLY", activeDir: "_bridge_cierre", backupDir: "_respaldo_pruebas/pre_genesis_20270101", summary: { totalCompared: all.length, same: same.length, modified: modified.length, onlyInActive: onlyInActive.length, onlyInBackup: onlyInBackup.length }, onlyInActive, onlyInBackup, modified, same };
}
  if (req.method === "GET" && req.url === "/api/clasp-diff") { res.statusCode = 200; res.setHeader("Content-Type", "application/json; charset=utf-8"); return res.end(JSON.stringify(buildClaspDiffReport(ROOT), null, 2)); }
  function inspectJsonSnapshot(rootDir, relPath) {
  const full = path.join(rootDir, relPath);
  if (!fs.existsSync(full)) return { file: relPath, exists: false, error: "Archivo no encontrado" };
  try {
    const stat = fs.statSync(full);
    const raw = fs.readFileSync(full, "utf8");
    const parsed = JSON.parse(raw);
    const isArray = Array.isArray(parsed);
    const keys = isArray ? [] : Object.keys(parsed || {});
    const counts = {};
    for (const k of keys) {
      const v = parsed[k];
      if (Array.isArray(v)) counts[k] = v.length;
      else if (v && typeof v === "object") counts[k] = Object.keys(v).length;
    }
    return {
      file: relPath,
      exists: true,
      sizeBytes: stat.size,
      modifiedAt: stat.mtime.toISOString(),
      type: isArray ? "array" : "object",
      arrayLength: isArray ? parsed.length : undefined,
      topKeys: keys.slice(0, 25),
      nestedCounts: counts
    };
  } catch (err) {
    return { file: relPath, exists: true, parseError: String(err && err.message || err) };
  }
}

function buildSheetsAuditReport(rootDir) {
  const targets = ["data/drive_live_snapshot.json", "data/estado_cierre_dic_2026.json"];
  const snapshots = targets.map((rel) => inspectJsonSnapshot(rootDir, rel));
  return {
    ok: true,
    mode: "READ_ONLY",
    auditedAt: new Date().toISOString(),
    protectedWorkbooks: {
      v66_chuleta_ahumado: "READ_ONLY",
      conciliacion_v6: "PROTECTED",
      cierre_general: "AUDIT_AND_ISOLATE"
    },
    snapshots
  };
}
  if (req.method === "GET" && req.url === "/api/sheets-audit") { res.statusCode = 200; res.setHeader("Content-Type", "application/json; charset=utf-8"); return res.end(JSON.stringify(buildSheetsAuditReport(ROOT), null, 2)); }
  if (req.method === "GET" && req.url === "/api/capabilities") { res.statusCode = 200; res.setHeader("Content-Type", "application/json; charset=utf-8"); return res.end(JSON.stringify(loadSantiCapabilities(), null, 2)); }
    if (req.method === "GET" && req.url === "/api/agent-tools/status") {
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({
      ok: true,
      memory: santiAgentTools.loadMemory(),
      orders: santiAgentTools.listOrders().slice(-10),
      anomalies: santiAgentTools.detectAnomalies({ v66Rows: 0 }),
      git: santiAgentTools.getGitShortStatus()
    }));
    return;
  }
    if (req.method === "GET" && req.url && req.url.startsWith("/api/agent-tools/slice")) {
    const u = new URL(req.url, "http://127.0.0.1:4177");
    const file = u.searchParams.get("file") || "scripts/Cierre_Bancos_Sync.gs";
    const start = Number(u.searchParams.get("start") || 1);
    const end = Number(u.searchParams.get("end") || start + 80);
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify(santiAgentTools.readScriptSlice(file, start, end)));
    return;
  }
  if (req.method === "POST" && req.url === "/api/agent-tools/preflight") {
    let raw = "";
    req.on("data", (c) => { raw += c; });
    req.on("end", () => {
      let code = "";
      try {
        const j = JSON.parse(raw);
        if (j && typeof j === "object") {
          const candidate = (j.code !== undefined ? j.code : (j.script !== undefined ? j.script : (j.source !== undefined ? j.source : j.content)));
          if (typeof candidate === "string") code = candidate;
        }
      } catch (_) {
        code = raw;
      }
      res.statusCode = 200;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify(santiAgentTools.checkDraftSafety(code)));
    });
    return;
  }
  if (req.method === "POST" && req.url === "/api/agent-tools/order") {
    let raw = "";
    req.on("data", (c) => { raw += c; });
    req.on("end", () => {
      let body = {};
      try { body = JSON.parse(raw || "{}"); } catch (_) {}
      const ord = santiAgentTools.queueOrder(body.title, body.targetScope, body.summary);
      res.statusCode = 200;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ ok: true, order: ord }));
    });
    return;
  }
    // === AGV_SANTI_DESIGN_TOOLS_V1 ===
  if (req.method === "GET" && req.url === "/api/design/tokens") {
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify(santiDesignTools.getDesignTokens()));
    return;
  }
  if (req.method === "GET" && req.url === "/api/design/drafts") {
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify(santiDesignTools.listDesignDrafts()));
    return;
  }
  if (req.method === "POST" && req.url === "/api/design/save") {
    let raw = "";
    req.on("data", (chunk) => { raw += chunk; });
    req.on("end", () => {
      let body = {};
      try { body = JSON.parse(raw || "{}"); } catch (_) {}
      const saved = santiDesignTools.saveDesignDraft(body.filename, body.content, body.kind);
      res.statusCode = 200;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify(saved));
    });
    return;
  }
  if (req.method === "GET" && req.url === "/api/policies") {
    return res.end(JSON.stringify(POLICIES, null, 2));
  }

  function buildSheetsAuditPromptBlock() {
  if (typeof buildSheetsAuditReport !== "function") return "";
  const rep = buildSheetsAuditReport(ROOT);
  if (!rep || !rep.ok) return "";
  const snaps = Array.isArray(rep.snapshots)
    ? rep.snapshots.map((s) => {
        if (!s.exists) return s.file + " (no existe)";
        if (s.parseError) return s.file + " (error JSON)";
        const counts = s.nestedCounts && Object.keys(s.nestedCounts).length
          ? Object.entries(s.nestedCounts).map(([k, v]) => k + "=" + v).join(",")
          : "";
        return s.file + " (" + s.sizeBytes + "B" + (counts ? ", " + counts : "") + ")";
      }).join("; ")
    : "";
  return [
    "SHEETS_AUDIT_CONTEXT (referencia interna; NO repitas blindajes ni tamanos salvo que lo pidan):",
    "- Snapshots: " + snaps,
    "- Blindajes: V66=READ_ONLY, v6=PROTECTED, Cierre=AUDIT_AND_ISOLATE"
  ].join("\n");
}

function buildSantiCapabilitiesPromptBlock() {
  const res = typeof loadSantiCapabilities === "function" ? loadSantiCapabilities() : null;
  if (!res || !res.ok || !res.data) return "";
  const d = res.data;
  const caps = d.capabilities || {};
  const projects = Array.isArray(caps.clasp_projects) ? caps.clasp_projects.map((x) => x.name + " (" + x.path + ")") .join("; ") : "";
  const sources = Array.isArray(caps.sheets_audit_sources) ? caps.sheets_audit_sources.join(", ") : "";
  const backups = Array.isArray(caps.backup_roots) ? caps.backup_roots.join(", ") : "";
  return [
    "SANTI_CAPABILITIES_CONTEXT (uso interno; NO repitas rutas ni IDs salvo que lo pidan):",
    "- clasp: " + (caps.clasp_workflow || "leer -> diff -> aprobar -> clasp.cmd push"),
    "- proyectos: " + projects,
    "- snapshots: " + sources,
    "- respaldos: " + backups
  ].join("\n");
}

function readEnvVar(name) {
  if (process.env[name]) return String(process.env[name]).trim();
  const envPath = path.join(ROOT, ".env");
  if (!fs.existsSync(envPath)) return "";
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    if (trimmed.slice(0, eq).trim() === name) {
      return trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    }
  }
  return "";
}

function validateSafePsCommand(cmd) {
  const c = String(cmd || "").trim();
  if (!c) return { ok: false, reason: "Comando vacio." };
  const blocked = [
    /rm\s+-rf/i,
    /Remove-Item\b.*-Recurse/i,
    /Format-Volume/i,
    /Clear-Disk/i,
    /clasp(\.cmd)?\s+push\b.*--force/i,
    /del\s+\/s/i,
    /rmdir\s+\/s/i
  ];
  for (const rx of blocked) {
    if (rx.test(c)) return { ok: false, reason: "Bloqueado por politica de seguridad: " + rx };
  }
  return { ok: true, command: c };
}


  if (req.method === "POST" && req.url === "/api/ps-exec") {
    let body = "";
    req.on("data", (c) => (body += c));
    return req.on("end", async () => {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      try {
        const parsed = JSON.parse(body || "{}");
        const approved = Boolean(parsed.approved);
        const check = validateSafePsCommand(parsed.command || "");
        if (!check.ok) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ ok: false, error: check.reason }));
        }
        if (!approved) {
          res.statusCode = 200;
          return res.end(JSON.stringify({
            ok: true,
            mode: "PREVIEW_ONLY",
            command: check.command,
            message: "Requiere approved: true para ejecutarse en PowerShell."
          }, null, 2));
        }
        const out = await runPS(check.command);
        res.statusCode = 200;
        return res.end(JSON.stringify({ ok: out.ok, mode: "EXECUTED", command: check.command, ...out }, null, 2));
      } catch (e) {
        res.statusCode = 500;
        return res.end(JSON.stringify({ ok: false, error: e.message }));
      }
    });
  }

    // === AGV_DRIVE_ASSETS_READONLY_V1 ===
  if (req.method === "GET" && req.url && req.url.startsWith("/api/drive/assets")) {
    const u = new URL(req.url, "http://127.0.0.1:4177");
    const kind = (u.searchParams.get("kind") || "all").toLowerCase();
    const q = (u.searchParams.get("q") || "").trim().toLowerCase();
    const rootDir = path.resolve(__dirname, "..");
    const policiesPath = path.join(__dirname, "policies.json");
    const snapPath = path.join(rootDir, "data", "drive_live_snapshot.json");
    let policies = {};
    try { policies = JSON.parse(fs.readFileSync(policiesPath, "utf8")); } catch (_) {}
    const policyById = new Map();
    for (const v of Object.values(policies || {})) {
      if (v && typeof v === "object") {
        const pid = v.spreadsheetId || v.id;
        if (pid) policyById.set(String(pid), v.mode || v.policy || "PROTECTED");
      }
    }
    let rawItems = [];
    let sourceName = "empty-snapshot";
    let updatedAt = null;
    if (fs.existsSync(snapPath)) {
      try {
        const snap = JSON.parse(fs.readFileSync(snapPath, "utf8"));
        updatedAt = snap.updated_at || snap.updatedAt || null;
        if (Array.isArray(snap.sheets)) { rawItems = snap.sheets; sourceName = "data/drive_live_snapshot.json#sheets"; }
        else if (Array.isArray(snap.files)) { rawItems = snap.files; sourceName = "data/drive_live_snapshot.json#files"; }
        else if (Array.isArray(snap.items)) { rawItems = snap.items; sourceName = "data/drive_live_snapshot.json#items"; }
        else if (snap.sheets && typeof snap.sheets === "object") {
          rawItems = Object.entries(snap.sheets).map(([k, v]) => Object.assign({ id: k, name: k }, v || {}));
          sourceName = "data/drive_live_snapshot.json#sheetsMap";
        }
      } catch (_) {}
    }
    if (!rawItems.length && policies && typeof policies === "object") {
      for (const [k, v] of Object.entries(policies)) {
        if (v && typeof v === "object" && (v.spreadsheetId || v.id)) {
          rawItems.push({ id: v.spreadsheetId || v.id, name: v.label || v.name || k, mimeType: "application/vnd.google-apps.spreadsheet", policy: v.mode || v.policy || "READ_ONLY" });
        }
      }
      if (rawItems.length) sourceName = "policies-fallback";
    }
    const assets = rawItems.map((f) => {
      const id = String(f.id || f.spreadsheetId || f.fileId || "");
      const name = String(f.name || f.title || f.label || id || "sin_nombre");
      const mimeType = String(f.mimeType || f.type || "application/vnd.google-apps.spreadsheet");
      const lower = name.toLowerCase();
      let category = "files";
      if (/image\//.test(mimeType) && /logo|agroveca|marca|vinotinto/i.test(lower)) category = "logos";
      else if (/plantilla|template|nomina|formato|base/i.test(lower)) category = "templates";
      else if (/spreadsheet|sheets|conciliacion|cierre|v66|v6/i.test(mimeType + " " + lower)) category = "sheets";
      const isGahumaArchive = /gahuma/i.test(lower);
      const policy = f.policy || policyById.get(id) || (isGahumaArchive ? "ARCHIVE_ONLY" : "READ_ONLY");
      return { id, name, mimeType, category, policy, archiveOnly: isGahumaArchive, modifiedTime: f.modifiedTime || f.updatedAt || updatedAt };
    }).filter((it) => (kind === "all" || it.category === kind) && (!q || it.name.toLowerCase().includes(q)));
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ ok: true, readOnly: true, source: sourceName, updatedAt, count: assets.length, assets }));
    return;
  }
  if (req.method === "POST" && req.url === "/api/drive-bridge") {
    let body = "";
    req.on("data", (c) => (body += c));
    return req.on("end", async () => {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      try {
        const parsed = JSON.parse(body || "{}");
        const bridgeUrl = readEnvVar("AGRO_BRIDGE_URL");
        const bridgeToken = readEnvVar("AGRO_BRIDGE_TOKEN");
        if (!bridgeUrl || !bridgeToken) {
          res.statusCode = 200;
          return res.end(JSON.stringify({
            ok: false,
            configured: false,
            error: "Faltan AGRO_BRIDGE_URL o AGRO_BRIDGE_TOKEN en .env"
          }, null, 2));
        }
        const payload = { ...parsed, token: bridgeToken };
        const resp = await fetch(bridgeUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
        const text = await resp.text();
        res.statusCode = 200;
        return res.end(JSON.stringify({ ok: resp.ok, status: resp.status, data: text }, null, 2));
      } catch (e) {
        res.statusCode = 500;
        return res.end(JSON.stringify({ ok: false, error: e.message }));
      }
    });
  }

  const LIVE_BRIDGE_IDS = {
  CONCILIACION_V6: "1tjtZ4xSgml3WhkCZwnL5vomDMOna31svlTBtg3bvyN0",
  CIERRE_GENERAL:  "1M2m54j7lJfjpaZBmlm8ZbtGpDBLQXq8G-HE2rTlxcw4",
  PRODUCCION_V66:  "1lAkJm3r8dcx6GrtgY1UW_fDK4O0k91ocEWKfFxG8luA"
};
const liveBridgeCache = { ts: 0, ttlMs: 60000, summary: "" };

function necesitaContextoBancarioLive_(promptText = "") {
  return /\b(saldo|saldos|banco|bancos|banesco|bdv|venezuela|exterior|movimiento|movimientos|conciliaci[oó]n|cxc|cxp|cierre|v66|costo|costos|n[oó]mina|auditor[ií]a)\b/i.test(String(promptText));
}

async function leerHojaBridge_(bridgeUrl, bridgeToken, spreadsheetId, sheetName, maxRows = 35, maxCols = 13) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch(bridgeUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({
        token: bridgeToken,
        action: "read_sheet",
        spreadsheetId,
        sheetName,
        maxRows,
        maxCols
      }),
      signal: controller.signal
    });
    const raw = await res.text();
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.ok || !Array.isArray(parsed.values)) return null;
    return parsed.values;
  } catch (_e) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function normalizarFilas_(values = []) {
  if (!Array.isArray(values) || values.length === 0) return { headers: [], rows: [] };
  const headerIdx = values.findIndex(r => Array.isArray(r) && r.some(c => String(c || "").trim() !== ""));
  if (headerIdx < 0) return { headers: [], rows: [] };
  let headers = values[headerIdx].map(h => String(h || "").trim());
  let start = headerIdx + 1;
  if (headers.filter(Boolean).length <= 2 && values[headerIdx + 1]) {
    headers = values[headerIdx + 1].map(h => String(h || "").trim());
    start = headerIdx + 2;
  }
  const rows = values.slice(start).filter(r => Array.isArray(r) && r.some(c => String(c || "").trim() !== ""));
  return { headers, rows };
}

async function obtenerContextoLiveAgroveca_(promptText, force = false) {
  if (!force && !necesitaContextoBancarioLive_(promptText)) return "";
  const now = Date.now();
  if (!force && liveBridgeCache.summary && (now - liveBridgeCache.ts < liveBridgeCache.ttlMs)) {
    return liveBridgeCache.summary;
  }

  const bridgeUrl = typeof readEnvVar === "function" ? readEnvVar("AGRO_BRIDGE_URL") : process.env.AGRO_BRIDGE_URL;
  const bridgeToken = typeof readEnvVar === "function" ? readEnvVar("AGRO_BRIDGE_TOKEN") : process.env.AGRO_BRIDGE_TOKEN;
  if (!bridgeUrl || !bridgeToken) return "";

  const [bancosRaw, v66Raw, cierreCxcRaw, cierreBancosRaw] = await Promise.all([
    leerHojaBridge_(bridgeUrl, bridgeToken, LIVE_BRIDGE_IDS.CONCILIACION_V6, "Movimientos_Bancos", 50, 13),
    leerHojaBridge_(bridgeUrl, bridgeToken, LIVE_BRIDGE_IDS.PRODUCCION_V66, "Cierre_Costos_Mensual", 40, 12),
    leerHojaBridge_(bridgeUrl, bridgeToken, LIVE_BRIDGE_IDS.CIERRE_GENERAL, "SYNC_CXC_CXP_RAW", 30, 10),
    leerHojaBridge_(bridgeUrl, bridgeToken, LIVE_BRIDGE_IDS.CIERRE_GENERAL, "SYNC_BANCOS_RAW", 30, 10)
  ]);

  const partes = [
    "[LECTURA AUTORIZADA READ_ONLY VÍA PUENTE @5 — Responde directamente con estos datos sin pedir permiso para leer celdas]"
  ];

  // 1. Bancos Conciliación v6 (limpio sin filas vacías)
  if (bancosRaw) {
    const { rows } = normalizarFilas_(bancosRaw);
    const porBanco = {};
    for (const r of rows) {
      const banco = String(r[0] || "").trim();
      if (!banco || banco.toUpperCase() === "BANCO") continue;
      if (!porBanco[banco]) porBanco[banco] = { filas: 0, ultimoSaldoBs: null, sumaUsd: 0 };
      porBanco[banco].filas += 1;
      const saldoBs = Number(r[6]);
      if (!Number.isNaN(saldoBs)) porBanco[banco].ultimoSaldoBs = saldoBs;
      const montoUsd = Number(r[9]);
      if (!Number.isNaN(montoUsd)) porBanco[banco].sumaUsd += montoUsd;
    }
    const ultimos = rows.slice(-4).map(r =>
      `${r[0] || "Banco"} | ${r[1] || "Entidad"} | ${String(r[3] || "").slice(0, 10)} | Bs ${r[7] ?? 0} | $${Number(r[9] || 0).toFixed(2)}`
    );
    partes.push("Bancos v6 (Movimientos_Bancos): " + JSON.stringify(porBanco));
    if (ultimos.length) partes.push("Últimos movimientos v6: " + ultimos.join(" ; "));
  }

  // 2. Chuleta Ahumado V66
  if (v66Raw) {
    const { rows } = normalizarFilas_(v66Raw);
    const muestraV66 = rows.slice(-6).map(r => r.filter(c => String(c || "").trim() !== "").slice(0, 5).join(" / "));
    partes.push("Chuleta Ahumado V66 (Cierre_Costos_Mensual): " + (muestraV66.length ? muestraV66.join(" ; ") : `filas=${rows.length}`));
  }

  // 3. Cierre de Mes General 2026
  const cierreResumen = [];
  if (cierreBancosRaw) {
    const { rows } = normalizarFilas_(cierreBancosRaw);
    cierreResumen.push(`SYNC_BANCOS_RAW=${rows.length} filas`);
  }
  if (cierreCxcRaw) {
    const { rows } = normalizarFilas_(cierreCxcRaw);
    const muestraCxc = rows.slice(-5).map(r => r.filter(c => String(c || "").trim() !== "").slice(0, 4).join(" / "));
    cierreResumen.push(`SYNC_CXC_CXP_RAW=${rows.length} filas (${muestraCxc.join(" ; ")})`);
  }
  if (cierreResumen.length) {
    partes.push("Cierre de Mes General 2026: " + cierreResumen.join(" | "));
  }

  if (partes.length === 1) return "";
  const summary = partes.join("\n");
  liveBridgeCache.ts = now;
  liveBridgeCache.summary = summary;
  return summary;
}
if (req.method === "POST" && req.url === "/api/run") {
    const __agentCtxBlock = santiAgentTools.buildAgentContextBlock({ v66Rows: 0 });
    req.__agvAgentContext = __agentCtxBlock;
    const santiCapBlock = [
      buildSantiCapabilitiesPromptBlock(),
      buildSheetsAuditPromptBlock()
    ].filter(Boolean).join("\n\n");
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", async () => {
      try {
        const parsed = JSON.parse(body || "{}"); const { action, prompt = "" } = parsed;
        if (!POLICIES.allowed_actions.includes(action)) {
          res.statusCode = 403;
          return res.end(JSON.stringify({ ok: false, error: `Acción no permitida: ${action}` }));
        }

        const guard = checkPolicy(prompt);
        if (!guard.allowed) {
          res.statusCode = 403;
          return res.end(JSON.stringify({ ok: false, error: guard.reason }));
        }

        let result;
        if (action === "status") {
          result = await runPS("git status --short; git log -n 3 --oneline");
        } else if (action === "parity_check") {
          result = await runPS("Compare-Object (Get-Content .\\scripts\\Cierre_Bancos_Sync.gs) (Get-Content .\\_bridge_cierre\\Code.gs)");
          if (result.ok && !result.stdout) result.stdout = "PARIDAD TOTAL: sin diferencias entre scripts\\Cierre_Bancos_Sync.gs y _bridge_cierre\\Code.gs";
        } else if (action === "verify_ids") {
          const v66 = POLICIES.protected_sheets.V66.id;
          const v6 = POLICIES.protected_sheets.v6.id;
          const re = new RegExp(`${v66}|${v6}`);
          const exts = new Set([".gs", ".js", ".json", ".md", ".ps1"]);
          const hits = [];

          function walk(dir) {
            if (!fs.existsSync(dir) || hits.length >= 30) return;
            for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
              if (hits.length >= 30) break;
              const full = path.join(dir, entry.name);
              if (entry.isDirectory()) {
                if (entry.name === "runs" || entry.name === "_respaldo_pruebas" || entry.name === "node_modules") continue;
                walk(full);
              } else if (entry.isFile() && exts.has(path.extname(entry.name).toLowerCase())) {
                const raw = fs.readFileSync(full, "utf8");
                const lines = raw.split(/\r?\n/);
                for (let i = 0; i < lines.length && hits.length < 30; i++) {
                  if (re.test(lines[i])) hits.push(`${full}:${i + 1}: ${lines[i].trim()}`);
                }
              }
            }
          }

          walk(path.join(ROOT, "scripts"));
          walk(path.join(ROOT, "data"));
          result = { ok: true, stdout: hits.join("\n") || "Sin coincidencias", stderr: "" };
        } else if (action === "brief_cierre") {
          result = { ok: true, stdout: buildBriefCierre(), stderr: "" };
        } else if (action === "read_bitacora") {
          result = readSafeFile("data\\bitacora_cierre_20270101.md");
        } else if (action === "read_estado") {
          result = readSafeFile("data\\estado_conexion.json");
        } else if (action === "ask_gemini") {
          const liveBridgeBlock = await obtenerContextoLiveAgroveca_(prompt, Boolean(parsed.liveBridge));
          const fullPrompt = `${buildAgrovecaGeminiContext(ROOT)}${liveBridgeBlock ? "\n\n" + liveBridgeBlock : ""}${santiCapBlock ? "\n\n" + santiCapBlock : ""}\n\nConsulta:\n${prompt || ""}`; result = await askGemini(fullPrompt);
        } else if (action === "propose_patch") {
          const target = String(parsed.target || "hqBridge.js");
          const reason = String(prompt || parsed.reason || "Propuesta planificada");
          const guardErr = isProtectedTarget(target, reason);
          if (guardErr) {
            result = { ok: false, stdout: "", stderr: guardErr };
          } else {
            const full = path.resolve(ROOT, target);
            const exists = fs.existsSync(full);
            const preview = exists ? fs.readFileSync(full, "utf8").slice(0, 600) : "(archivo nuevo)";
            result = {
              ok: true,
              stdout: JSON.stringify({ mode: "draft_only", target, exists, reason, preview_head: preview }, null, 2),
              stderr: ""
            };
          }
        } else if (action === "apply_patch") {
          const target = String(parsed.target || "");
          const content = typeof parsed.content === "string" ? parsed.content : null;
          const confirm = parsed.confirm === true;
          if (!confirm) {
            result = { ok: false, stdout: "", stderr: "Confirmación explícita requerida (confirm: true)." };
          } else if (!target || content === null) {
            result = { ok: false, stdout: "", stderr: "Faltan target o content." };
          } else {
            const rootResolved = path.resolve(ROOT);
            const full = path.resolve(rootResolved, target);
            if (!full.startsWith(rootResolved + path.sep)) {
              result = { ok: false, stdout: "", stderr: "Ruta fuera de C:\\agroveca-hq-virtual." };
            } else {
              const guardErr = isProtectedTarget(target, content);
              if (guardErr) {
                result = { ok: false, stdout: "", stderr: guardErr };
              } else {
                if (fs.existsSync(full)) {
                  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
                  const snap = path.join(ROOT, "mesa_agroveca", "runs", `patch_${stamp}_${path.basename(target)}.bak`);
                  fs.copyFileSync(full, snap);
                }
                fs.mkdirSync(path.dirname(full), { recursive: true });
                fs.writeFileSync(full, content, "utf8");
                result = { ok: true, stdout: `Parche aplicado en ${target} (respaldo en mesa_agroveca/runs/).`, stderr: "" };
              }
            }
          }
        }

        const logFile = saveRun(action, { prompt, guard, result });
        return res.end(JSON.stringify({ ok: result.ok, action, guard: guard.reason, logFile, ...result }));
      } catch (e) {
        res.statusCode = 400;
        return res.end(JSON.stringify({ ok: false, error: e.message }));
      }
    });
    return;
  }

  res.statusCode = 404;
  res.end(JSON.stringify({ ok: false, error: "Ruta no encontrada" }));
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Mesa Agroveca activa en http://127.0.0.1:${PORT} (base ${POLICIES.base_commit})`);
});