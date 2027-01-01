(function () {
  const BRIDGE_URL = "http://127.0.0.1:4177";
  const TIMEOUT_MS = 1500;

  function createUI() {
    if (document.getElementById("agroveca-bridge-badge")) return;

    const badge = document.createElement("button");
    badge.id = "agroveca-bridge-badge";
    badge.textContent = "Puente Local: Verificando...";
    badge.style.cssText = [
      "position:fixed", "bottom:16px", "right:16px", "z-index:9999",
      "padding:8px 14px", "border-radius:999px", "border:1px solid #6b1d2f",
      "background:#141414", "color:#e5e5e5", "font:600 12px/1.2 system-ui,sans-serif",
      "cursor:pointer", "box-shadow:0 4px 16px rgba(0,0,0,.45)"
    ].join(";");
    document.body.appendChild(badge);

    const drawer = document.createElement("div");
    drawer.id = "agroveca-bridge-drawer";
    drawer.style.cssText = [
      "position:fixed", "bottom:58px", "right:16px", "z-index:9999",
      "width:min(420px, calc(100vw - 32px))", "max-height:70vh",
      "display:none", "flex-direction:column", "gap:8px",
      "padding:14px", "border-radius:12px", "border:1px solid #6b1d2f",
      "background:rgba(16,16,16,0.96)", "color:#f3f3f3",
      "font:13px/1.4 system-ui,sans-serif", "box-shadow:0 12px 32px rgba(0,0,0,.6)"
    ].join(";");

    drawer.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <strong style="color:#d48c9c;">Mesa Agroveca · Santi OS</strong>
        <span id="agroveca-bridge-guard" style="font-size:11px;color:#9ca3af;">V66 READ_ONLY · v6 PROTEGIDO</span>
      </div>
      <textarea id="agroveca-bridge-prompt" rows="3" placeholder="Escribe orden para Gemini / Santi o auditoría de solo lectura..."
        style="width:100%;box-sizing:border-box;background:#0a0a0a;color:#fff;border:1px solid #3f3f46;border-radius:8px;padding:8px;font:12px system-ui,sans-serif;"></textarea>
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <button data-act="status" class="agv-btn">Estado Git</button>
        <button data-act="verify_ids" class="agv-btn">Verificar IDs</button>
        <button data-act="ask_gemini" class="agv-btn">Consultar Gemini</button>
        <button data-act="propose_patch" class="agv-btn">Proponer Parche</button>
      </div>
      <pre id="agroveca-bridge-out" style="margin:0;padding:10px;background:#09090b;border:1px solid #27272a;border-radius:8px;max-height:220px;overflow:auto;white-space:pre-wrap;font-size:11px;">Listo.</pre>
    `;
    document.body.appendChild(drawer);

    drawer.querySelectorAll(".agv-btn").forEach((btn) => {
      btn.style.cssText = "padding:6px 10px;border-radius:6px;border:1px solid #7f1d1d;background:#450a18;color:#fff;font-size:11px;font-weight:600;cursor:pointer;";
      btn.addEventListener("click", () => runAction(btn.dataset.act));
    });

    badge.addEventListener("click", () => {
      if (badge.dataset.online !== "true") return;
      drawer.style.display = drawer.style.display === "none" ? "flex" : "none";
    });

    return { badge, drawer };
  }

  async function runAction(action) {
    const out = document.getElementById("agroveca-bridge-out");
    const prompt = document.getElementById("agroveca-bridge-prompt").value.trim();
    out.textContent = "Ejecutando " + action + "...";
    try {
      const r = await fetch(BRIDGE_URL + "/api/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, prompt })
      });
      const data = await r.json();
      const tag = !r.ok && r.status === 403
        ? "[BLOQUEADO] "
        : (data.ok ? "[GUARD OK | RUN OK] " : "[GUARD OK | RUN ERR] ");
      out.textContent = tag + (data.guard || data.error || "") + "\n\n" +
        (data.stdout || "") + (data.stderr ? "\n\nSTDERR:\n" + data.stderr : "");
    } catch (e) {
      out.textContent = "[ERROR RED] " + e.message;
    }
  }

  async function probeBridge() {
    const { badge } = createUI();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const r = await fetch(BRIDGE_URL + "/api/policies", { signal: ctrl.signal });
      clearTimeout(timer);
      if (!r.ok) throw new Error("HTTP " + r.status);
      badge.dataset.online = "true";
      badge.textContent = "Puente Local: ACTIVO";
      badge.style.borderColor = "#16a34a";
      badge.style.color = "#86efac";
    } catch (_) {
      clearTimeout(timer);
      badge.dataset.online = "false";
      badge.textContent = "Modo Vitrineo / Solo Lectura";
      badge.style.borderColor = "#52525b";
      badge.style.color = "#a1a1aa";
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", probeBridge);
  } else {
    probeBridge();
  }
})();