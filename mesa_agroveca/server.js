const http = require("http");
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");

const ROOT = "C:\\agroveca-hq-virtual";
const MESA = path.join(ROOT, "mesa_agroveca");
const POLICIES = JSON.parse(fs.readFileSync(path.join(MESA, "policies.json"), "utf8").replace(/^\uFEFF/, ""));
const PORT = 4177;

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
          result = await runPS(`Select-String -Path .\\scripts\\*, .\\data\\* -Pattern "${v66}|${v6}" -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Line`);
        } else if (action === "brief_cierre") {
          result = { ok: true, stdout: buildBriefCierre(), stderr: "" };
        } else if (action === "read_bitacora") {
          result = readSafeFile("data\\bitacora_cierre_20270101.md");
        } else if (action === "read_estado") {
          result = readSafeFile("data\\estado_conexion.json");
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