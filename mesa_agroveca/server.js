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
    "Reglas duras: V66 (1lAkJm3r8dcx6GrtgY1UW_fDK4O0k91ocEWKfFxG8luA) es READ_ONLY.",
    "v6 (1tjtZ4xSgml3WhkCZwnL5vomDMOna31svlTBtg3bvyN0) está protegido (Movimientos_Bancos!A:M, ID_SYNC, Inversiones Gahuma).",
    "Cierre General (1m0EJ8Jslj26TnB5Ot3Reh4apNFeXGZVLK1STv5KIzGk) está en auditoría/aislamiento.",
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
  return { ok: true, stdout: `[Modelo: ${model}]\n\n${content}`, stderr: "" };
}

const server = http.createServer(async (req, res) => {
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  if (req.method === "GET" && req.url === "/") {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.end(fs.readFileSync(path.join(MESA, "index.html"), "utf8"));
  }

  if (req.method === "GET" && req.url === "/api/policies") {
    return res.end(JSON.stringify(POLICIES, null, 2));
  }

  if (req.method === "POST" && req.url === "/api/run") {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", async () => {
      try {
        const { action, prompt = "" } = JSON.parse(body || "{}");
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
          result = await askGemini(prompt);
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