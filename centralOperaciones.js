(function () {
  const BRIDGE_URL = "http://127.0.0.1:4177";
  let lastDraft = null;

  function ensureStyles() {
    if (document.getElementById("agv-central-style")) return;
    const style = document.createElement("style");
    style.id = "agv-central-style";
    style.textContent = `
      #agv-central-toggle {
        position:fixed; bottom:16px; left:16px; z-index:9999;
        padding:9px 15px; border-radius:999px; border:1px solid #881337;
        background:#18090e; color:#ffe4e6; font:600 12px/1.2 system-ui,sans-serif;
        cursor:pointer; box-shadow:0 6px 20px rgba(0,0,0,.5);
      }
      #agv-central-panel {
        position:fixed; top:18px; right:18px; z-index:10000;
        width:min(540px, calc(100vw - 36px)); max-height:calc(100vh - 96px);
        display:none; flex-direction:column; gap:10px; padding:16px;
        border-radius:14px; border:1px solid #881337;
        background:rgba(15,15,18,0.97); color:#f4f4f5;
        font:13px/1.45 system-ui,sans-serif; box-shadow:0 18px 48px rgba(0,0,0,.7);
      }
      .agv-row { display:flex; gap:8px; flex-wrap:wrap; align-items:center; }
      .agv-tab {
        padding:6px 12px; border-radius:8px; border:1px solid #3f3f46;
        background:#18181b; color:#e4e4e7; font-size:12px; font-weight:600; cursor:pointer;
      }
      .agv-tab.active { background:#6b1d2f; border-color:#be123c; color:#fff; }
      .agv-action {
        padding:6px 11px; border-radius:7px; border:1px solid #7f1d1d;
        background:#450a18; color:#fff; font-size:12px; font-weight:600; cursor:pointer;
      }
      .agv-action.ok { background:#14532d; border-color:#16a34a; }
      .agv-alert {
        padding:8px 10px; border-radius:8px; font-size:12px;
        border-left:3px solid #eab308; background:#1c1917; color:#fef08a;
      }
      .agv-alert.guard { border-left-color:#22c55e; color:#bbf7d0; }
      #agv-central-log {
        margin:0; padding:12px; border-radius:10px; background:#09090b;
        border:1px solid #27272a; min-height:190px; max-height:340px;
        overflow:auto; white-space:pre-wrap; font:12px/1.45 ui-monospace,Consolas,monospace;
      }
    `;
    document.head.appendChild(style);
  }

  function mountCentral() {
    if (document.getElementById("agv-central-panel")) return;
    ensureStyles();

    const toggle = document.createElement("button");
    toggle.id = "agv-central-toggle";
    toggle.textContent = "Central Santi + Gemini";
    document.body.appendChild(toggle);

    const panel = document.createElement("section");
    panel.id = "agv-central-panel";
    panel.innerHTML = `
      <div class="agv-row" style="justify-content:space-between;">
        <div>
          <strong style="color:#fda4af;font-size:14px;">AGROVECA HQ · Central de Programación, Auditoría y Alertas</strong>
          <div style="font-size:11px;color:#a1a1aa;">Santi (AG-00) · Gemini · 127.0.0.1:4177</div>
        </div>
        <button id="agv-central-close" class="agv-tab">Cerrar</button>
      </div>
      <div class="agv-alert guard" id="agv-guard-banner">
        Blindaje activo: V66 READ_ONLY · v6 PROTEGIDO · Cierre General AUDIT_AND_ISOLATE
      </div>
      <div class="agv-row">
        <button class="agv-tab active" data-tab="console">Consola Santi</button>
        <button class="agv-tab" data-tab="audit">Auditoría & Cableado</button>
        <button class="agv-tab" data-tab="alerts">Alertas</button>
      </div>
      <div id="agv-view-console" style="display:flex;flex-direction:column;gap:8px;">
        <div class="agv-row">
          <input id="agv-target-file" type="text" value="hqBridge.js" placeholder="Archivo permitido (ej. centralOperaciones.js)"
            style="flex:1;min-width:180px;background:#09090b;color:#fff;border:1px solid #3f3f46;border-radius:7px;padding:6px 9px;font-size:12px;" />
          <button class="agv-action" data-run="propose_patch">Proponer Parche</button>
          <button class="agv-action ok" id="agv-apply-btn">Aplicar Borrador</button>
        </div>
        <textarea id="agv-prompt" rows="3" placeholder="Instrucción para Santi y Gemini (auditoría, cierre, código o alerta)..."
          style="width:100%;box-sizing:border-box;background:#09090b;color:#fff;border:1px solid #3f3f46;border-radius:8px;padding:9px;font-size:12px;"></textarea>
        <div class="agv-row">
          <button class="agv-action" data-run="status">Estado Git</button>
          <button class="agv-action" data-run="verify_ids">Verificar IDs</button>
          <button class="agv-action" data-run="brief_cierre">Brief Cierre</button>
          <button class="agv-action" data-run="ask_gemini">Consultar Gemini</button>
        </div>
      </div>
      <div id="agv-view-audit" style="display:none;flex-direction:column;gap:6px;font-size:12px;">
        <div class="agv-alert guard">V66 (Chuleta Ahumado): READ_ONLY estricto</div>
        <div class="agv-alert guard">Control y Conciliación v6: Movimientos_Bancos!A:M + ID_SYNC + Gahuma</div>
        <div class="agv-alert">Cierre General: AUDIT_AND_ISOLATE · Respaldos en mesa_agroveca/runs/</div>
        <div class="agv-row">
          <button class="agv-action" data-run="read_bitacora">Leer Bitácora</button>
          <button class="agv-action" data-run="read_estado">Estado Conexión</button>
          <button class="agv-action" id="agv-audit-mirrors-btn">Auditar Espejos clasp</button>
        </div>
      </div>
      <div id="agv-view-alerts" style="display:none;flex-direction:column;gap:6px;font-size:12px;">
        <div class="agv-alert" id="agv-alert-bridge">Puente local: pendiente de verificación en :4177.</div>
        <div class="agv-alert" id="agv-alert-draft">Borrador de parche: ninguno en memoria.</div>
      </div>
      <pre id="agv-central-log">Central lista. Selecciona una acción o escribe una orden para Santi y Gemini.</pre>
    `;
    document.body.appendChild(panel);

    const logEl = document.getElementById("agv-central-log");
    const alertBridge = document.getElementById("agv-alert-bridge");
    const alertDraft = document.getElementById("agv-alert-draft");

    function setAlert(el, text, isOk) {
      el.textContent = text;
      el.className = isOk ? "agv-alert guard" : "agv-alert";
    }

    async function callBridge(payload) {
      logEl.textContent = "Ejecutando " + payload.action + "...";
      try {
        const res = await fetch(BRIDGE_URL + "/api/run", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        setAlert(alertBridge, "Puente :4177 responde (" + res.status + ") · " + (data.guard || ""), !!data.ok);
        if (payload.action === "propose_patch" && data.ok) {
          lastDraft = {
            target: document.getElementById("agv-target-file").value.trim(),
            prompt: payload.prompt,
            raw: data.stdout || ""
          };
          setAlert(alertDraft, "Borrador listo para " + lastDraft.target + " (requiere confirmación explícita).", true);
        }
        logEl.textContent = JSON.stringify(data, null, 2);
      } catch (err) {
        setAlert(alertBridge, "Alerta: sin conexión con 127.0.0.1:4177 (" + err.message + ").", false);
        logEl.textContent = "[MODO VITRINEO] No se alcanzó 127.0.0.1:4177: " + err.message;
      }
    }

    toggle.addEventListener("click", () => {
      panel.style.display = panel.style.display === "none" ? "flex" : "none";
      fetch(BRIDGE_URL + "/api/policies")
        .then((r) => r.ok ? r.json() : Promise.reject(new Error("HTTP " + r.status)))
        .then((p) => setAlert(alertBridge, "Puente ACTIVO · commit base: " + (p.base_commit || "sincronizado"), true))
        .catch(() => setAlert(alertBridge, "Puente OFFLINE · Solo lectura en navegador.", false));
    });

    document.getElementById("agv-central-close").addEventListener("click", () => {
      panel.style.display = "none";
    });

    panel.querySelectorAll(".agv-tab[data-tab]").forEach((tab) => {
      tab.addEventListener("click", () => {
        panel.querySelectorAll(".agv-tab[data-tab]").forEach((t) => t.classList.remove("active"));
        tab.classList.add("active");
        const name = tab.dataset.tab;
        document.getElementById("agv-view-console").style.display = name === "console" ? "flex" : "none";
        document.getElementById("agv-view-audit").style.display = name === "audit" ? "flex" : "none";
        document.getElementById("agv-view-alerts").style.display = name === "alerts" ? "flex" : "none";
      });
    });

    panel.querySelectorAll(".agv-action[data-run]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const action = btn.dataset.run;
        const prompt = document.getElementById("agv-prompt").value.trim();
        const target = document.getElementById("agv-target-file").value.trim();
        callBridge({ action, prompt, target });
      });
    });

        async function auditClaspMirrors() {
      logEl.textContent = "Auditando espejos clasp en /api/clasp-mirrors...";
      try {
        const res = await fetch(BRIDGE_URL + "/api/clasp-mirrors");
        const data = await res.json();
        const projects = Array.isArray(data.projects) ? data.projects : [];
        const diffs = projects.filter((p) => p.comparison && p.comparison.status === "diff_detected").length;

        setAlert(
          alertBridge,
          `Espejos clasp (${data.mode || "READ_ONLY"}): ${projects.length} proyecto(s) · ${diffs} con diferencia`,
          diffs === 0
        );

        const summary = projects.map((p) => {
          const comp = p.comparison || {};
          const delta = comp.lineDelta === null || comp.lineDelta === undefined ? "n/a" : comp.lineDelta;
          return {
            name: p.name,
            scriptId: p.scriptId || null,
            fileCount: p.fileCount || 0,
            status: comp.status || "no_match",
            lineDelta: delta,
            matchedFile: comp.matchedFile || null
          };
        });

        logEl.textContent = JSON.stringify({
          ok: !!data.ok,
          mode: data.mode,
          reference: data.reference,
          projects: summary
        }, null, 2);
      } catch (err) {
        setAlert(alertBridge, "Alerta: fallo al consultar /api/clasp-mirrors (" + err.message + ").", false);
        logEl.textContent = "[ERROR] /api/clasp-mirrors: " + err.message;
      }
    }

    const mirrorBtn = document.getElementById("agv-audit-mirrors-btn");
    if (mirrorBtn) {
      mirrorBtn.addEventListener("click", auditClaspMirrors);
    }
        window.addEventListener("agv:select-agent", (ev) => {
      const detail = ev.detail || {};
      const agent = detail.agent || "AG-00";
      const role = detail.role || "Gerencia Central";
      panel.style.display = "flex";
      const promptEl = document.getElementById("agv-prompt");
      if (promptEl) {
        promptEl.value = `Audita en solo lectura el puesto ${agent} (${role}) con el estado de /api/clasp-mirrors y alertas locales.`;
      }
      setAlert(alertBridge, `Foco 3D: ${agent} · ${role}`, true);
    });
document.getElementById("agv-apply-btn").addEventListener("click", () => {
      const target = document.getElementById("agv-target-file").value.trim();
      const content = document.getElementById("agv-prompt").value;
      if (!target || !content.trim()) {
        logEl.textContent = "Indica el archivo destino y el contenido/parche antes de aplicar.";
        return;
      }
      if (!window.confirm("Aplicar parche con respaldo en mesa_agroveca/runs/ sobre: " + target + "?")) {
        return;
      }
      callBridge({ action: "apply_patch", target, content, confirm: true });
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountCentral);
  } else {
    mountCentral();
  }
})();