(function () {
  const BRIDGE_URL = "http://127.0.0.1:4177";
  const HISTORY_KEY = "agv_santi_chat_history_v1";
  const MAX_HISTORY = 40;

  let currentAgent = "AG-00";
  let isOpen = false;
  let sending = false;

  function loadHistory() {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function saveHistory(items) {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(-MAX_HISTORY)));
    } catch (_) {}
  }

  function injectStyles() {
    if (document.getElementById("agv-chat-styles")) return;
    const style = document.createElement("style");
    style.id = "agv-chat-styles";
    style.textContent = `
      #agv-central-toggle {
        position: fixed;
        left: 14px;
        bottom: 14px;
        z-index: 9998;
        background: #5b0f22;
        color: #f4f4f5;
        border: 1px solid #9f1239;
        border-radius: 999px;
        padding: 8px 14px;
        font: 600 12px/1.2 system-ui, -apple-system, Segoe UI, sans-serif;
        cursor: pointer;
        box-shadow: 0 6px 20px rgba(0,0,0,.45);
      }
      #agv-central-toggle:hover { background: #7a142d; }
      #agv-central-modal {
        position: fixed;
        right: 18px;
        bottom: 18px;
        width: min(460px, calc(100vw - 24px));
        height: min(620px, calc(100vh - 36px));
        z-index: 9999;
        background: #0f1117;
        color: #e4e4e7;
        border: 1px solid #3f3f46;
        border-radius: 14px;
        display: none;
        flex-direction: column;
        overflow: hidden;
        box-shadow: 0 18px 48px rgba(0,0,0,.65);
        font-family: system-ui, -apple-system, Segoe UI, sans-serif;
      }
      #agv-central-modal.open { display: flex; }
      .agv-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 10px 14px;
        background: #18181b;
        border-bottom: 1px solid #27272a;
      }
      .agv-title { font-size: 13px; font-weight: 700; color: #f4f4f5; }
      .agv-sub { font-size: 11px; color: #a1a1aa; margin-top: 2px; }
      .agv-head-actions { display: flex; gap: 6px; }
      .agv-btn-sm {
        background: #27272a;
        color: #e4e4e7;
        border: 1px solid #3f3f46;
        border-radius: 8px;
        padding: 4px 9px;
        font-size: 11px;
        cursor: pointer;
      }
      .agv-btn-sm:hover { background: #3f3f46; }
      .agv-guard {
        padding: 6px 12px;
        font-size: 10.5px;
        background: rgba(16,185,129,.12);
        color: #6ee7b7;
        border-bottom: 1px solid rgba(16,185,129,.25);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      #agv-chat-history {
        flex: 1;
        overflow-y: auto;
        padding: 12px;
        display: flex;
        flex-direction: column;
        gap: 10px;
        background: #0b0d12;
      }
      .agv-msg {
        max-width: 90%;
        padding: 8px 11px;
        border-radius: 10px;
        font-size: 12.5px;
        line-height: 1.45;
        white-space: pre-wrap;
        word-break: break-word;
      }
      .agv-msg.user {
        align-self: flex-end;
        background: #5b0f22;
        color: #fff;
        border: 1px solid #881337;
      }
      .agv-msg.santi {
        align-self: flex-start;
        background: #18181b;
        color: #e4e4e7;
        border: 1px solid #27272a;
      }
      .agv-msg.sys {
        align-self: center;
        background: transparent;
        color: #a1a1aa;
        font-size: 11px;
        padding: 2px 6px;
      }
      .agv-msg-meta {
        font-size: 10px;
        color: #a1a1aa;
        margin-bottom: 3px;
      }
      .agv-chips {
        display: flex;
        gap: 6px;
        padding: 6px 12px;
        background: #11131a;
        border-top: 1px solid #27272a;
        overflow-x: auto;
      }
      .agv-chip {
        background: #1f222c;
        color: #d4d4d8;
        border: 1px solid #3f3f46;
        border-radius: 999px;
        padding: 3px 9px;
        font-size: 10.5px;
        cursor: pointer;
        white-space: nowrap;
      }
      .agv-chip:hover { border-color: #9f1239; color: #fff; }
      .agv-form {
        display: flex;
        gap: 8px;
        padding: 10px 12px;
        background: #18181b;
        border-top: 1px solid #27272a;
      }
      #agv-chat-input {
        flex: 1;
        background: #0b0d12;
        color: #f4f4f5;
        border: 1px solid #3f3f46;
        border-radius: 8px;
        padding: 8px 10px;
        font-size: 12.5px;
        outline: none;
        resize: none;
        min-height: 36px;
        max-height: 96px;
        font-family: inherit;
      }
      #agv-chat-input:focus { border-color: #9f1239; }
      #agv-chat-send {
        background: #7f1d1d;
        color: #fff;
        border: 1px solid #b91c1c;
        border-radius: 8px;
        padding: 0 14px;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
      }
      #agv-chat-send:disabled { opacity: .5; cursor: wait; }
    `;
    document.head.appendChild(style);
  }

  function escapeText(t) {
    return String(t == null ? "" : t);
  }

  function renderHistory(container, items) {
    container.innerHTML = "";
    if (!items.length) {
      const welcome = document.createElement("div");
      welcome.className = "agv-msg santi";
      welcome.innerHTML = '<div class="agv-msg-meta">Santi (AG-00) · Consola unificada</div>';
      welcome.appendChild(
        document.createTextNode(
          "Canal directo abierto con 127.0.0.1:4177. Escribe lo que necesites en lenguaje natural o usa /git, /ids, /cierre o /limpiar."
        )
      );
      container.appendChild(welcome);
      return;
    }
    items.forEach((m) => {
      const el = document.createElement("div");
      el.className = "agv-msg " + (m.role || "santi");
      if (m.role !== "sys") {
        const meta = document.createElement("div");
        meta.className = "agv-msg-meta";
        meta.textContent = (m.author || (m.role === "user" ? "Tú" : "Santi (" + currentAgent + ")")) + (m.time ? " · " + m.time : "");
        el.appendChild(meta);
      }
      el.appendChild(document.createTextNode(escapeText(m.text)));
      container.appendChild(el);
    });
    container.scrollTop = container.scrollHeight;
  }

  async function callBridge(payload) {
    const res = await fetch(BRIDGE_URL + "/api/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const text = await res.text();
    try {
      return { ok: res.ok, status: res.status, data: JSON.parse(text) };
    } catch (_) {
      return { ok: res.ok, status: res.status, data: { stdout: text } };
    }
  }

  async function checkBridge(subEl) {
    try {
      const res = await fetch(BRIDGE_URL + "/api/clasp-mirrors", { method: "GET" });
      subEl.textContent = "Santi (" + currentAgent + ") · 127.0.0.1:4177 · " + (res.ok ? "EN LÍNEA" : "HTTP " + res.status);
    } catch (_) {
      subEl.textContent = "Santi (" + currentAgent + ") · 127.0.0.1:4177 · SIN CONEXIÓN";
    }
  }

  function resolveCommand(raw) {
    const t = raw.trim().toLowerCase();
    if (t === "/limpiar" || t === "/clear") return { local: "clear" };
    if (t === "/git" || t === "estado git") return { action: "git_status", prompt: "" };
    if (t === "/ids" || t === "verificar ids") return { action: "verify_ids", prompt: "" };
    if (t === "/cierre" || t === "brief cierre") {
      return {
        action: "ask_gemini",
        prompt: "Dame un brief ejecutivo corto del estado de Agroveca (V66 READ_ONLY, Conciliacion v6 PROTECTED, Cierre General AUDIT_AND_ISOLATE y ultimo evento en runs/).",
      };
    }
    return { action: "ask_gemini", prompt: raw };
  }

  function mount() {
    if (document.getElementById("agv-central-modal")) return;
    injectStyles();

    const toggle = document.createElement("button");
    toggle.id = "agv-central-toggle";
    toggle.textContent = "Consola Santi (AG-00)";

    const modal = document.createElement("div");
    modal.id = "agv-central-modal";
    modal.innerHTML = `
      <div class="agv-head">
        <div>
          <div class="agv-title">AGROVECA HQ · Consola Santi</div>
          <div class="agv-sub" id="agv-bridge-status">Santi (AG-00) · 127.0.0.1:4177 · verificando...</div>
        </div>
        <div class="agv-head-actions">
          <button class="agv-btn-sm" id="agv-btn-clear" title="Limpiar hilo">Limpiar</button>
          <button class="agv-btn-sm" id="agv-btn-close">Cerrar</button>
        </div>
      </div>
      <div class="agv-guard">Blindaje: V66 READ_ONLY · v6 PROTEGIDO · Cierre General AUDIT_AND_ISOLATE</div>
      <div id="agv-chat-history"></div>
      <div class="agv-chips">
        <button class="agv-chip" data-cmd="/git">/git</button>
        <button class="agv-chip" data-cmd="/ids">/ids</button>
        <button class="agv-chip" data-cmd="/cierre">/cierre</button>
      </div>
      <form class="agv-form" id="agv-chat-form">
        <textarea id="agv-chat-input" rows="1" placeholder="Escribe a Santi (Enter envía, Shift+Enter salto)..."></textarea>
        <button type="submit" id="agv-chat-send">Enviar</button>
      </form>
    `;

    document.body.appendChild(toggle);
    document.body.appendChild(modal);

    const historyEl = modal.querySelector("#agv-chat-history");
    const statusEl = modal.querySelector("#agv-bridge-status");
    const formEl = modal.querySelector("#agv-chat-form");
    const inputEl = modal.querySelector("#agv-chat-input");
    const sendBtn = modal.querySelector("#agv-chat-send");

    let messages = loadHistory();
    renderHistory(historyEl, messages);

    function setOpen(next) {
      isOpen = next;
      modal.classList.toggle("open", isOpen);
      if (isOpen) {
        checkBridge(statusEl);
        inputEl.focus();
      }
    }

    function pushMessage(role, text, author) {
      const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      messages.push({ role, text: escapeText(text), author, time });
      saveHistory(messages);
      renderHistory(historyEl, messages);
    }

    async function sendText(rawText) {
      const text = (rawText || "").trim();
      if (!text || sending) return;

      const resolved = resolveCommand(text);
      if (resolved.local === "clear") {
        messages = [];
        saveHistory(messages);
        renderHistory(historyEl, messages);
        return;
      }

      pushMessage("user", text, "Tú");
      inputEl.value = "";
      sending = true;
      sendBtn.disabled = true;
      pushMessage("sys", "Consultando " + BRIDGE_URL + " (" + resolved.action + ")...", "");

      try {
        const res = await callBridge({
          action: resolved.action,
          prompt: resolved.prompt,
          agent: currentAgent,
        });
        messages = messages.filter((m) => m.role !== "sys");
        const out = (res.data && (res.data.stdout || res.data.output || res.data.stderr || res.data.error)) || JSON.stringify(res.data);
        pushMessage("santi", out, "Santi (" + currentAgent + ")");
        statusEl.textContent = "Santi (" + currentAgent + ") · 127.0.0.1:4177 · HTTP " + res.status;
      } catch (err) {
        messages = messages.filter((m) => m.role !== "sys");
        pushMessage(
          "santi",
          "[SIN CONEXIÓN] No se alcanzó 127.0.0.1:4177 (" + err.message + "). Verifica que iniciar_mesa_oficina.ps1 esté activo.",
          "Santi (" + currentAgent + ")"
        );
        statusEl.textContent = "Santi (" + currentAgent + ") · 127.0.0.1:4177 · SIN CONEXIÓN";
      } finally {
        sending = false;
        sendBtn.disabled = false;
        inputEl.focus();
      }
    }

    toggle.addEventListener("click", () => setOpen(!isOpen));
    modal.querySelector("#agv-btn-close").addEventListener("click", () => setOpen(false));
    modal.querySelector("#agv-btn-clear").addEventListener("click", () => sendText("/limpiar"));

    modal.querySelectorAll(".agv-chip").forEach((chip) => {
      chip.addEventListener("click", () => sendText(chip.getAttribute("data-cmd")));
    });

    formEl.addEventListener("submit", (ev) => {
      ev.preventDefault();
      sendText(inputEl.value);
    });

    inputEl.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" && !ev.shiftKey) {
        ev.preventDefault();
        sendText(inputEl.value);
      }
    });

    window.addEventListener("agv:select-agent", (ev) => {
      const id = ev && ev.detail && (ev.detail.id || ev.detail.agent);
      if (id) currentAgent = String(id);
      setOpen(true);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mount);
  } else {
    mount();
  }
})();