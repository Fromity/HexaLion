(() => {
  const MODEL_NAME = "Hexa 1";
  const STORAGE_KEY = "hexalion_v2";
  const DEFAULT_SYSTEM = "Tu es Hexa 1, assistant local d'Hexalion. Français, clair, chaleureux, sans inventer.";

  const $ = (sel) => document.querySelector(sel);
  const messagesEl = $("#messages");
  const welcomeEl = $("#welcome");
  const chatListEl = $("#chatList");
  const userInput = $("#userInput");
  const sendBtn = $("#sendBtn");
  const stopBtn = $("#stopBtn");
  const chatForm = $("#chatForm");
  const sidebar = $("#sidebar");
  const sidebarOverlay = $("#sidebarOverlay");
  const settingsModal = $("#settingsModal");
  const modelLabel = $("#modelLabel");
  const modelMenu = $("#modelMenu");
  const webChip = $("#webChip");
  const scrollBottomBtn = $("#scrollBottomBtn");

  let state = loadState();
  let currentId = state.chats[0]?.id || null;
  let streaming = false;
  let stopRequested = false;
  let nativeDownload = { active: false, pct: 0, text: "" };
  let pendingNative = null;
  let menuChatId = null;
  let stickToBottom = true;
  let pendingAttach = [];
  const MAX_ATTACH = 4;
  const MAX_ATTACH_BYTES = 8 * 1024 * 1024;

  window.HexaEvents = {
    onDownloadProgress(pct, text) {
      nativeDownload = { active: pct < 100 && !(text || "").includes("insuffisant") && !(text || "").includes("corrompu"), pct: pct || 0, text: text || "" };
      updateModelLabel();
    },
    onDownloadDone(ok, err) {
      nativeDownload.active = false;
      nativeDownload.text = ok ? "Hexa 1 est prêt." : (err || "L'installation a échoué.");
      if (ok) tryLoadNative();
      updateModelLabel();
    },
    onNativeReady(ok) {
      if (ok) nativeDownload = { active: false, pct: 100, text: "Hexa 1 est prêt." };
      updateModelLabel();
    },
    onNativeToken(id, token) {
      if (!pendingNative || pendingNative.id !== id) return;
      pendingNative.buf += token || "";
      if (pendingNative.onToken) pendingNative.onToken(pendingNative.buf);
    },
    onNativeDone(id, full, err) {
      if (!pendingNative || pendingNative.id !== id) return;
      const resolve = pendingNative.resolve;
      pendingNative = null;
      resolve({ text: full || "", error: err || "" });
    },
  };

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return normalize(JSON.parse(raw));
    } catch (_) {}
    return normalize({ settings: {}, chats: [] });
  }

  function normalize(s) {
    s = s || {};
    s.settings = Object.assign({
      mode: "local",
      apiBase: "",
      apiKey: "",
      model: "",
      systemPrompt: DEFAULT_SYSTEM,
      webSearch: true,
      theme: "system",
    }, s.settings || {});
    s.chats = Array.isArray(s.chats) ? s.chats : [];
    return s;
  }

  function saveState() {
    const raw = JSON.stringify(state);
    localStorage.setItem(STORAGE_KEY, raw);
    try {
      const req = indexedDB.open("hexalion", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("kv");
      req.onsuccess = () => {
        const tx = req.result.transaction("kv", "readwrite");
        tx.objectStore("kv").put(raw, STORAGE_KEY);
      };
    } catch (_) {}
  }

  function resolvedTheme() {
    const t = state.settings.theme || "system";
    if (t === "light" || t === "dark") return t;
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  }

  function applyTheme() {
    const theme = resolvedTheme();
    document.documentElement.setAttribute("data-theme", theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", theme === "light" ? "#ffffff" : "#212121");
    try {
      if (window.HexaChrome && window.HexaChrome.setTheme) window.HexaChrome.setTheme(theme);
    } catch (_) {}
  }

  function haptic(ms) {
    try { if (navigator.vibrate) navigator.vibrate(ms || 8); } catch (_) {}
  }

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function currentChat() {
    return state.chats.find((c) => c.id === currentId) || null;
  }

  function ensureChat() {
    let chat = currentChat();
    if (!chat) {
      chat = { id: uid(), title: "Nouveau chat", messages: [], memory: null, updatedAt: Date.now() };
      state.chats.unshift(chat);
      currentId = chat.id;
      saveState();
    }
    if (!chat.memory && window.HexaMemory) {
      chat.memory = window.HexaMemory.rebuildFromHistory(chat.messages || []);
    }
    return chat;
  }

  function nativeReady() {
    try { return !!(window.HexaNative && window.HexaNative.ready && window.HexaNative.ready()); }
    catch (_) { return false; }
  }

  function nativeStatus() {
    try {
      if (window.HexaNative && window.HexaNative.statusJson) return JSON.parse(window.HexaNative.statusJson());
    } catch (_) {}
    return {};
  }

  function tryLoadNative() {
    try {
      if (!window.HexaNative) return false;
      if (window.HexaNative.ready && window.HexaNative.ready()) return true;
      if (window.HexaNative.modelFilePresent && window.HexaNative.modelFilePresent()) {
        const mem = window.HexaNative.memoryCheck ? JSON.parse(window.HexaNative.memoryCheck()) : { ok: true };
        if (mem && mem.ok === false) {
          nativeDownload.text = mem.message || "Mémoire insuffisante";
          return false;
        }
        return !!window.HexaNative.loadDefault();
      }
    } catch (e) { console.warn(e); }
    return false;
  }

  function ensureInstall() {
    try {
      if (window.HexaNative && window.HexaNative.ensureModel) window.HexaNative.ensureModel();
    } catch (_) {}
    syncInstallStatus();
  }

  function syncInstallStatus() {
    const st = nativeStatus();
    if (st.downloading) {
      nativeDownload = { active: true, pct: st.installPct || 0, text: st.installText || "Installation d'Hexa 1…" };
    } else if (st.installError) {
      nativeDownload = { active: false, pct: st.installPct || 0, text: st.installError };
    } else if (st.ready) {
      nativeDownload = { active: false, pct: 100, text: "Hexa 1 est prêt." };
    }
    updateModelLabel();
  }

  function updateModelLabel() {
    modelLabel.textContent = MODEL_NAME;
    const st = nativeStatus();
    const status = $("#modelMenuStatus");
    const statusText = $("#modelStatusText");
    const bar = $("#installBar");
    const installText = $("#installText");
    const installFill = $("#installFill");
    let line = "Le moteur local répond pendant l'installation d'Hexa 1.";
    if (nativeReady()) line = "Hexa 1 est prêt.";
    else if (nativeDownload.active || st.downloading) {
      const pct = nativeDownload.pct || st.installPct || 0;
      line = "Installation d'Hexa 1… " + pct + " %";
    } else if (nativeDownload.text) line = nativeDownload.text;
    else if (st.installError) line = st.installError;
    if (status) status.textContent = line;
    if (statusText) statusText.textContent = line;
    const showBar = !nativeReady() && (nativeDownload.active || st.downloading || !!(st.installError || nativeDownload.text));
    if (bar) bar.classList.toggle("hidden", !showBar || nativeReady());
    if (installText) installText.textContent = line;
    if (installFill) installFill.style.width = Math.max(2, Math.min(100, nativeDownload.pct || st.installPct || 0)) + "%";
    const track = $("#settingsProgressTrack");
    const fill = $("#settingsProgressFill");
    if (track && fill) {
      if (!nativeReady() && (nativeDownload.active || st.downloading)) {
        track.classList.remove("hidden");
        fill.style.width = Math.max(2, Math.min(100, nativeDownload.pct || 0)) + "%";
      } else track.classList.add("hidden");
    }
    webChip.setAttribute("aria-pressed", state.settings.webSearch ? "true" : "false");
  }

  let drawerOpen = false;
  let drawerDrag = null;

  function drawerWidth() {
    return sidebar.getBoundingClientRect().width || Math.min(window.innerWidth * 0.84, 340);
  }

  function paintDrawer(progress) {
    const p = Math.max(0, Math.min(1, progress));
    sidebar.style.transform = "translate3d(" + ((p - 1) * 100) + "%,0,0)";
    sidebarOverlay.style.opacity = String(p);
    const main = document.querySelector(".main");
    if (main) main.style.transform = "scale(" + (1 - p * 0.015) + ")";
  }

  function clearDrawerPaint() {
    sidebar.style.transform = "";
    sidebarOverlay.style.opacity = "";
    const main = document.querySelector(".main");
    if (main) main.style.transform = "";
  }

  function openSidebar(open) {
    drawerOpen = !!open;
    sidebar.classList.toggle("open", drawerOpen);
    sidebarOverlay.classList.toggle("open", drawerOpen);
    document.getElementById("app").classList.toggle("drawer-open", drawerOpen);
    sidebar.classList.remove("dragging");
    sidebarOverlay.classList.remove("dragging");
    clearDrawerPaint();
    const edge = $("#edgeSwipe");
    if (edge) edge.style.pointerEvents = drawerOpen ? "none" : "auto";
  }

  function beginDrawerDrag(x, opening) {
    drawerDrag = { x, opening, start: opening ? 0 : 1, lastX: x, lastT: performance.now(), vx: 0 };
    sidebar.classList.add("dragging");
    sidebarOverlay.classList.add("dragging");
    sidebarOverlay.classList.add("open");
    paintDrawer(opening ? 0 : 1);
  }

  function moveDrawerDrag(x) {
    if (!drawerDrag) return;
    const now = performance.now();
    const dt = Math.max(1, now - drawerDrag.lastT);
    drawerDrag.vx = (x - drawerDrag.lastX) / dt;
    drawerDrag.lastX = x;
    drawerDrag.lastT = now;
    const delta = (x - drawerDrag.x) / drawerWidth();
    paintDrawer(drawerDrag.start + delta);
  }

  function endDrawerDrag(x) {
    if (!drawerDrag) return;
    const delta = (x - drawerDrag.x) / drawerWidth();
    const progress = Math.max(0, Math.min(1, drawerDrag.start + delta));
    const flung = drawerDrag.opening ? drawerDrag.vx > 0.45 : drawerDrag.vx < -0.45;
    const shouldOpen = flung || progress > 0.38;
    drawerDrag = null;
    if (shouldOpen !== drawerOpen) haptic(10);
    openSidebar(shouldOpen);
  }

  function groupLabel(ts) {
    const d = new Date(ts || Date.now());
    const now = new Date();
    const start = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const diff = (start(now) - start(d)) / 86400000;
    if (diff <= 0) return "Aujourd'hui";
    if (diff === 1) return "Hier";
    if (diff < 7) return "7 derniers jours";
    if (diff < 30) return "30 derniers jours";
    return "Plus ancien";
  }

  function renderChatList() {
    const q = ($("#chatSearch").value || "").trim().toLowerCase();
    const chats = state.chats
      .filter((c) => !q || (c.title || "").toLowerCase().includes(q) || (c.messages || []).some((m) => (m.content || "").toLowerCase().includes(q)))
      .slice()
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    chatListEl.innerHTML = "";
    let last = "";
    chats.forEach((chat) => {
      const g = groupLabel(chat.updatedAt);
      if (g !== last) {
        const h = document.createElement("div");
        h.className = "chat-group";
        h.textContent = g;
        chatListEl.appendChild(h);
        last = g;
      }
      const row = document.createElement("button");
      row.type = "button";
      row.className = "chat-item" + (chat.id === currentId ? " active" : "");
      row.innerHTML = `<span>${escapeHtml(chat.title || "Nouveau chat")}</span>`;
      const more = document.createElement("button");
      more.type = "button";
      more.className = "chat-more";
      more.setAttribute("aria-label", "Options");
      more.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><circle cx="6" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="18" cy="12" r="1.4"/></svg>';
      more.addEventListener("click", (e) => {
        e.stopPropagation();
        menuChatId = chat.id;
        $("#chatMenu").classList.remove("hidden");
      });
      row.appendChild(more);
      let pressTimer = null;
      row.addEventListener("pointerdown", () => {
        pressTimer = setTimeout(() => {
          menuChatId = chat.id;
          haptic(12);
          $("#chatMenu").classList.remove("hidden");
        }, 480);
      });
      row.addEventListener("pointerup", () => clearTimeout(pressTimer));
      row.addEventListener("pointerleave", () => clearTimeout(pressTimer));
      row.addEventListener("click", () => {
        currentId = chat.id;
        renderChatList();
        renderMessages();
        openSidebar(false);
      });
      chatListEl.appendChild(row);
    });
  }

  function escapeHtml(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function formatContent(text) {
    let s = escapeHtml(text || "");
    s = s.replace(/```(\w*)\n([\s\S]*?)```/g, (_, lang, code) => {
      return `<pre data-lang="${lang || ""}"><button type="button" class="copy-code">Copier</button><code>${code}</code></pre>`;
    });
    s = s.replace(/`([^`]+)`/g, "<code>$1</code>");
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/(^|\n)### (.+)/g, "$1<strong>$2</strong>");
    s = s.replace(/(^|\n)- (.+)/g, "$1• $2");
    s = s.replace(/\n/g, "<br>");
    return s;
  }

  function iconBtn(label, path) {
    return `<button type="button" aria-label="${label}" title="${label}"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">${path}</svg></button>`;
  }

  function buildMessageEl(role, content, typing, meta) {
    const el = document.createElement("article");
    el.className = "msg " + role;
    const bubble = document.createElement("div");
    bubble.className = "bubble";
    if (typing) bubble.innerHTML = thinkMarkup(meta && meta.searching ? "Recherche sur le web…" : "Réflexion…");
    else if (role === "user") {
      bubble.innerHTML = "";
      if (meta && meta.attachments && meta.attachments.length) {
        const row = document.createElement("div");
        row.className = "msg-attach";
        meta.attachments.forEach((a) => {
          if (a.thumb) {
            const img = document.createElement("img");
            img.src = a.thumb;
            img.alt = a.name || "Image";
            row.appendChild(img);
          } else {
            const chip = document.createElement("span");
            chip.textContent = a.name || "Fichier";
            row.appendChild(chip);
          }
        });
        bubble.appendChild(row);
      }
      if (content) {
        const text = document.createElement("div");
        text.innerHTML = escapeHtml(content).replace(/\n/g, "<br>");
        bubble.appendChild(text);
      }
    } else bubble.innerHTML = formatContent(content);
    el.appendChild(bubble);
    if (role === "assistant" && !typing) {
      if (meta && meta.sources && meta.sources.length) {
        const cites = document.createElement("div");
        cites.className = "citations";
        meta.sources.slice(0, 4).forEach((src) => {
          const a = document.createElement("a");
          a.className = "cite";
          a.href = src.url || "#";
          a.target = "_blank";
          a.rel = "noopener";
          a.innerHTML = `<strong>${escapeHtml(src.title || "Source")}</strong><small>${escapeHtml(src.snippet || src.url || "")}</small>`;
          cites.appendChild(a);
        });
        el.appendChild(cites);
      }
      const actions = document.createElement("div");
      actions.className = "actions";
      actions.innerHTML =
        iconBtn("Copier", '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5h10"/>') +
        iconBtn("Régénérer", '<path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 4v6h-6"/>') +
        iconBtn("Utile", '<path d="M7 11v9H4v-9h3zm3 9h7.2a2 2 0 0 0 2-1.6l1.2-6A2 2 0 0 0 18.4 10H14l.6-3.2A2 2 0 0 0 12.7 4L10 11"/>') +
        iconBtn("Pas utile", '<path d="M17 13V4h3v9h-3zm-3-9H6.8a2 2 0 0 0-2 1.6l-1.2 6A2 2 0 0 0 5.6 14H10l-.6 3.2A2 2 0 0 0 11.3 20L14 13"/>') +
        iconBtn("Lire", '<path d="M4 10v4h4l5 4V6L8 10H4z"/><path d="M16 9a4 4 0 0 1 0 6"/>');
      const buttons = actions.querySelectorAll("button");
      if (meta && meta.feedback === "up") buttons[2].classList.add("on");
      if (meta && meta.feedback === "down") buttons[3].classList.add("on");
      buttons[0].onclick = () => navigator.clipboard && navigator.clipboard.writeText(content);
      buttons[1].onclick = () => regenerateLast();
      buttons[2].onclick = () => setFeedback(el, "up");
      buttons[3].onclick = () => setFeedback(el, "down");
      buttons[4].onclick = () => speak(content);
      el.appendChild(actions);
    }
    el.addEventListener("click", (e) => {
      const btn = e.target.closest(".copy-code");
      if (!btn) return;
      const code = btn.parentElement.querySelector("code");
      if (code && navigator.clipboard) navigator.clipboard.writeText(code.textContent);
      btn.textContent = "Copié";
    });
    return el;
  }

  function setFeedback(el, value) {
    const chat = currentChat();
    if (!chat) return;
    const assistants = [...messagesEl.querySelectorAll(".msg.assistant")];
    const idx = assistants.indexOf(el);
    const msgs = chat.messages.filter((m) => m.role === "assistant");
    if (msgs[idx]) msgs[idx].feedback = value;
    saveState();
    renderMessages();
  }

  function speak(text) {
    if (!window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(String(text || "").replace(/[*_`#]/g, ""));
    u.lang = "fr-FR";
    window.speechSynthesis.speak(u);
  }

  function renderMessages() {
    const chat = currentChat();
    messagesEl.innerHTML = "";
    if (!chat || !chat.messages.length) {
      messagesEl.appendChild(welcomeEl);
      welcomeEl.classList.remove("hidden");
      return;
    }
    welcomeEl.classList.add("hidden");
    chat.messages.forEach((m) => messagesEl.appendChild(buildMessageEl(m.role, m.content, false, m)));
    scrollBottom(true);
  }

  function scrollBottom(force) {
    if (!force && !stickToBottom) return;
    messagesEl.scrollTop = messagesEl.scrollHeight;
    scrollBottomBtn.classList.add("hidden");
  }

  function autoResize() {
    userInput.style.height = "auto";
    userInput.style.height = Math.min(userInput.scrollHeight, 140) + "px";
    sendBtn.disabled = (!userInput.value.trim() && !pendingAttach.length) || streaming;
  }

  function thinkMarkup(label) {
    return `<div class="think"><svg class="think-mark" viewBox="0 0 1024 1024" aria-hidden="true"><polygon class="hex" points="512,205 762,350 762,640 512,785 262,640 262,350"/><path class="hbar" d="M410,335 L410,660 M614,335 L614,660 M410,497 L614,497"/></svg><span class="think-label">${label}</span></div>`;
  }

  function modelText(message) {
    if (!message) return "";
    return message.modelContent || message.content || "";
  }

  function localReply(chat) {
    const lastMsg = chat.messages[chat.messages.length - 1];
    const last = modelText(lastMsg);
    if (window.HexaEngine) {
      const result = window.HexaEngine.reply(last, chat.messages, chat.memory);
      chat.memory = result.memory;
      return result;
    }
    return { text: "Moteur Hexa 1 indisponible.", intent: "generic", confidence: 0.1, memory: chat.memory };
  }

  async function maybeSearch(chat, local) {
    const last = modelText(chat.messages[chat.messages.length - 1]);
    if (!state.settings.webSearch || !window.HexaSearch) return null;
    if (!window.HexaSearch.needsSearch(last, local && local.intent)) return null;
    try {
      const result = await window.HexaSearch.search(last);
      if (result && result.ok && window.HexaSearch.relevant && !window.HexaSearch.relevant(result, last)) {
        return null;
      }
      if (result && result.ok) return result;
    } catch (_) {}
    return { ok: false, sources: [], summary: "", error: "offline" };
  }

  function nativePrompt(chat, local, web) {
    const last = modelText(chat.messages[chat.messages.length - 1]);
    return window.HexaPrompt.buildQwenPrompt({
      system: DEFAULT_SYSTEM,
      memory: chat.memory,
      history: chat.messages.map((m) => ({ role: m.role, content: modelText(m) })),
      userText: last,
      localHint: local && local.text,
      webContext: web && web.ok && window.HexaSearch ? window.HexaSearch.contextBlock(web) : "",
    });
  }

  function nativeStream(prompt, onToken) {
    return new Promise((resolve) => {
      if (!window.HexaNative || !window.HexaNative.generateStream) {
        try { resolve({ text: window.HexaNative.generate(prompt) || "", error: "" }); }
        catch (e) { resolve({ text: "", error: String(e) }); }
        return;
      }
      const id = uid();
      pendingNative = { id, buf: "", resolve, onToken };
      window.HexaNative.generateStream(prompt, id);
    });
  }

  async function getReply(chat, typingBubble) {
    const local = localReply(chat);
    const lastMsg = chat.messages[chat.messages.length - 1];
    if (lastMsg && lastMsg.attachments && lastMsg.attachments.length) {
      const notes = lastMsg.attachments.map((a) => a.note).filter(Boolean);
      const extracted = lastMsg.attachments.map((a) => a.text).filter(Boolean).join("\n");
      if (extracted) {
        local.text = "Voici ce que j'ai lu dans la pièce jointe :\n\n" + extracted.slice(0, 1200);
        local.confidence = 0.88;
        local.intent = "explain";
      } else if (notes.length) {
        local.text = notes.join("\n");
        local.confidence = 0.8;
      }
    }
    if (typingBubble && state.settings.webSearch && window.HexaSearch && window.HexaSearch.needsSearch(modelText(lastMsg), local.intent)) {
      typingBubble.innerHTML = thinkMarkup("Recherche sur le web…");
    }
    const web = await maybeSearch(chat, local);
    const sources = web && web.ok ? web.sources : null;
    const note = (text) => {
      if (web && web.error === "offline" && state.settings.webSearch) {
        return text + "\n\n_Recherche web indisponible pour le moment._";
      }
      return text;
    };

    if (nativeReady() || state.settings.mode === "native") {
      if (!nativeReady()) tryLoadNative();
      if (nativeReady()) {
        if (window.HexaPrompt.preferLocal(local) && !(web && web.ok)) return { text: note(local.text), sources };
        try {
          const factual = local && (local.intent === "math" || local.intent === "explain" || local.intent === "memory");
          if (window.HexaNative.setTemperature) window.HexaNative.setTemperature(factual ? 0.35 : 0.6);
        } catch (_) {}
        const streamed = await nativeStream(nativePrompt(chat, local, web), (buf) => {
          if (typingBubble) {
            typingBubble.innerHTML = thinkMarkup("Réflexion…").replace('class="think"', 'class="think streaming"') + formatContent(window.HexaPrompt.cleanNative(buf));
            scrollBottom();
          }
        });
        const cleaned = window.HexaFrench
          ? window.HexaFrench.polish(window.HexaPrompt.cleanNative(streamed.text))
          : window.HexaPrompt.cleanNative(streamed.text);
        if (cleaned && !window.HexaPrompt.nativeFailed(cleaned) && streamed.error !== "cancelled") {
          return { text: note(cleaned), sources };
        }
        if (streamed.error === "cancelled" && cleaned) return { text: note(cleaned + "\n\n_Génération arrêtée._"), sources };
      }
      return { text: note(local.text), sources };
    }

    let text = local.text;
    if (web && web.ok && web.summary && (!local.confidence || local.confidence < 0.7)) {
      text = web.summary;
    }
    await new Promise((r) => setTimeout(r, 80));
    return { text: note(text), sources };
  }

  async function streamInto(bubble, text) {
    bubble.innerHTML = thinkMarkup("Réflexion…").replace('class="think"', 'class="think streaming"');
    const chunk = Math.max(10, Math.floor(text.length / 36));
    let i = 0;
    while (i < text.length && !stopRequested) {
      i = Math.min(text.length, i + chunk);
      bubble.innerHTML = thinkMarkup("Réflexion…").replace('class="think"', 'class="think streaming"') + formatContent(text.slice(0, i));
      scrollBottom();
      await new Promise((r) => setTimeout(r, 12));
    }
    bubble.innerHTML = formatContent(stopRequested ? text.slice(0, i) : text);
    return stopRequested ? text.slice(0, i) : text;
  }

  function showAttachError(message) {
    const el = $("#attachError");
    if (!el) return;
    el.textContent = message || "";
    el.classList.toggle("hidden", !message);
  }

  function renderAttachTray() {
    const tray = $("#attachTray");
    if (!tray) return;
    tray.innerHTML = "";
    tray.classList.toggle("hidden", !pendingAttach.length);
    pendingAttach.forEach((item, index) => {
      const chip = document.createElement("div");
      chip.className = "attach-chip";
      if (item.thumb) {
        const img = document.createElement("img");
        img.src = item.thumb;
        img.alt = item.name;
        chip.appendChild(img);
      } else {
        chip.textContent = item.name;
      }
      const remove = document.createElement("button");
      remove.type = "button";
      remove.setAttribute("aria-label", "Retirer");
      remove.textContent = "×";
      remove.onclick = () => {
        pendingAttach.splice(index, 1);
        renderAttachTray();
        autoResize();
      };
      chip.appendChild(remove);
      tray.appendChild(chip);
    });
    autoResize();
  }

  function buildModelContent(content, attachments) {
    const parts = [];
    if (content) parts.push(content);
    (attachments || []).forEach((a) => {
      parts.push("Pièce jointe : " + a.name);
      if (a.note) parts.push(a.note);
      if (a.text) parts.push(a.text);
    });
    return parts.join("\n\n");
  }

  function readFileBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || "").split(",")[1] || "");
      reader.onerror = () => reject(new Error("Lecture impossible"));
      reader.readAsDataURL(file);
    });
  }

  function makeThumb(file) {
    return new Promise((resolve) => {
      if (!file.type.startsWith("image/")) return resolve("");
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const scale = Math.min(1, 160 / Math.max(img.width, img.height));
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL("image/jpeg", 0.72));
      };
      img.onerror = () => { URL.revokeObjectURL(url); resolve(""); };
      img.src = url;
    });
  }

  async function addFiles(fileList) {
    showAttachError("");
    const files = [...(fileList || [])];
    for (const file of files) {
      if (pendingAttach.length >= MAX_ATTACH) {
        showAttachError("Tu peux joindre 4 fichiers au maximum.");
        break;
      }
      if (file.size > MAX_ATTACH_BYTES) {
        showAttachError("« " + file.name + " » dépasse 8 Mo.");
        continue;
      }
      const item = { name: file.name || "fichier", mime: file.type || "", text: "", note: "", thumb: "" };
      try {
        item.thumb = await makeThumb(file);
        const textLike = /^(text\/|application\/json)/.test(file.type) || /\.(txt|md|csv|json|js|py|html|css|xml|java|kt)$/i.test(file.name);
        if (textLike) {
          item.text = (await file.text()).slice(0, 3500);
          item.note = "Contenu du fichier texte.";
        } else if (window.HexaNative && window.HexaNative.extractAttachment) {
          const raw = window.HexaNative.extractAttachment(file.name, file.type || "", await readFileBase64(file));
          const parsed = JSON.parse(raw || "{}");
          if (!parsed.ok) {
            showAttachError(parsed.error || "Impossible de lire ce fichier.");
            continue;
          }
          item.text = parsed.text || "";
          item.note = parsed.note || "";
        } else if ((file.type || "").startsWith("image/") || /\.pdf$/i.test(file.name)) {
          item.note = "La lecture du texte de ce fichier est disponible dans l'application Android.";
        } else {
          showAttachError("Ce type de fichier n'est pas pris en charge.");
          continue;
        }
        pendingAttach.push(item);
      } catch (err) {
        showAttachError("Impossible de lire « " + file.name + " ».");
      }
    }
    renderAttachTray();
  }

  function setGenerating(on) {
    streaming = on;
    sendBtn.classList.toggle("hidden", on);
    stopBtn.classList.toggle("hidden", !on);
    sendBtn.disabled = on || (!userInput.value.trim() && !pendingAttach.length);
  }

  async function sendMessage(text) {
    const content = (text || userInput.value).trim();
    if ((!content && !pendingAttach.length) || streaming) return;
    stopRequested = false;
    const chat = ensureChat();
    const attachments = pendingAttach.slice();
    pendingAttach = [];
    renderAttachTray();
    const titleSeed = content || (attachments[0] && attachments[0].name) || "Pièce jointe";
    if (!chat.messages.length) chat.title = titleSeed.slice(0, 42) + (titleSeed.length > 42 ? "…" : "");
    chat.messages.push({ role: "user", content, attachments, modelContent: buildModelContent(content, attachments) });
    chat.updatedAt = Date.now();
    userInput.value = "";
    autoResize();
    saveState();
    renderChatList();
    renderMessages();

    const typingEl = buildMessageEl("assistant", "", true);
    messagesEl.appendChild(typingEl);
    scrollBottom(true);
    setGenerating(true);
    const bubble = typingEl.querySelector(".bubble");
    try {
      const reply = await getReply(chat, bubble);
      let finalText = reply.text || "";
      if (!nativeReady()) finalText = await streamInto(bubble, finalText);
      else bubble.innerHTML = formatContent(finalText);
      chat.messages.push({ role: "assistant", content: finalText, sources: reply.sources || null });
      chat.updatedAt = Date.now();
      saveState();
      renderMessages();
    } catch (err) {
      const msg = "Je n'ai pas pu répondre. " + (err && err.message ? err.message : "");
      chat.messages.push({ role: "assistant", content: msg });
      saveState();
      renderMessages();
    } finally {
      setGenerating(false);
      autoResize();
    }
  }

  async function regenerateLast() {
    const chat = currentChat();
    if (!chat || streaming) return;
    if (chat.messages.length && chat.messages[chat.messages.length - 1].role === "assistant") chat.messages.pop();
    const lastUser = [...chat.messages].reverse().find((m) => m.role === "user");
    if (!lastUser) return;
    chat.messages.pop();
    saveState();
    await sendMessage(lastUser.content);
  }

  function newChat() {
    currentId = null;
    ensureChat();
    renderChatList();
    renderMessages();
    openSidebar(false);
    userInput.focus();
  }

  function stopGeneration() {
    stopRequested = true;
    try { if (window.HexaNative && window.HexaNative.cancelGenerate) window.HexaNative.cancelGenerate(); } catch (_) {}
    if (window.speechSynthesis) window.speechSynthesis.cancel();
  }

  function startDictation() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      userInput.placeholder = "Dictée indisponible sur cet appareil";
      return;
    }
    const rec = new SR();
    rec.lang = "fr-FR";
    rec.onresult = (e) => {
      const said = e.results[0][0].transcript;
      userInput.value = (userInput.value + " " + said).trim();
      autoResize();
    };
    rec.start();
  }

  function openSettings() {
    $("#themeSelect").value = state.settings.theme || "system";
    $("#webSearchToggle").checked = !!state.settings.webSearch;
    if ($("#apiBase")) $("#apiBase").value = state.settings.apiBase || "";
    if ($("#apiKey")) $("#apiKey").value = state.settings.apiKey || "";
    if ($("#apiModel")) $("#apiModel").value = state.settings.model || "";
    settingsModal.classList.remove("hidden");
    updateModelLabel();
  }

  function bind() {
    $("#menuBtn").onclick = () => { haptic(8); openSidebar(true); };
    sidebarOverlay.onclick = () => openSidebar(false);
    const edge = $("#edgeSwipe");
    const onPointerDown = (e, opening) => {
      if (window.innerWidth >= 900) return;
      if (opening && drawerOpen) return;
      if (!opening && !drawerOpen) return;
      beginDrawerDrag(e.clientX, opening);
      e.currentTarget.setPointerCapture && e.currentTarget.setPointerCapture(e.pointerId);
    };
    edge.addEventListener("pointerdown", (e) => onPointerDown(e, true));
    sidebar.addEventListener("pointerdown", (e) => {
      if (e.target.closest("input, button, a")) return;
      onPointerDown(e, false);
    });
    window.addEventListener("pointermove", (e) => { if (drawerDrag) moveDrawerDrag(e.clientX); });
    window.addEventListener("pointerup", (e) => { if (drawerDrag) endDrawerDrag(e.clientX); });
    window.addEventListener("pointercancel", (e) => { if (drawerDrag) endDrawerDrag(e.clientX); });
    $("#newChatBtn").onclick = newChat;
    $("#newChatTopBtn").onclick = newChat;
    $("#settingsBtn").onclick = () => { openSidebar(false); openSettings(); };
    $("#chatSearch").oninput = renderChatList;
    $("#modelMenuBtn").onclick = () => modelMenu.classList.toggle("hidden");
    webChip.onclick = () => {
      state.settings.webSearch = !state.settings.webSearch;
      saveState();
      updateModelLabel();
    };
    $("#plusBtn").onclick = () => $("#plusSheet").classList.remove("hidden");
    $("#attachCameraBtn").onclick = () => { $("#plusSheet").classList.add("hidden"); $("#cameraInput").click(); };
    $("#attachPhotosBtn").onclick = () => { $("#plusSheet").classList.add("hidden"); $("#photosInput").click(); };
    $("#attachFilesBtn").onclick = () => { $("#plusSheet").classList.add("hidden"); $("#filesInput").click(); };
    ["cameraInput", "photosInput", "filesInput"].forEach((id) => {
      $("#" + id).onchange = (e) => { addFiles(e.target.files); e.target.value = ""; };
    });
    document.querySelectorAll("[data-close-sheet]").forEach((b) => {
      b.onclick = () => b.parentElement.classList.add("hidden");
    });
    $("#renameChatBtn").onclick = () => {
      const chat = state.chats.find((c) => c.id === menuChatId);
      $("#chatMenu").classList.add("hidden");
      if (!chat) return;
      const title = prompt("Nouveau nom", chat.title || "");
      if (title && title.trim()) { chat.title = title.trim(); saveState(); renderChatList(); }
    };
    $("#deleteChatBtn").onclick = () => {
      state.chats = state.chats.filter((c) => c.id !== menuChatId);
      if (currentId === menuChatId) currentId = state.chats[0]?.id || null;
      $("#chatMenu").classList.add("hidden");
      saveState();
      renderChatList();
      renderMessages();
    };
    document.querySelectorAll("[data-close]").forEach((b) => {
      b.onclick = () => settingsModal.classList.add("hidden");
    });
    $("#saveSettings").onclick = () => {
      state.settings.theme = $("#themeSelect").value;
      state.settings.webSearch = $("#webSearchToggle").checked;
      state.settings.mode = "local";
      saveState();
      applyTheme();
      updateModelLabel();
      settingsModal.classList.add("hidden");
    };
    $("#settingsRedownloadBtn").onclick = () => {
      try {
        if (window.HexaNative && window.HexaNative.redownloadModel) window.HexaNative.redownloadModel();
      } catch (_) {}
      nativeDownload = { active: true, pct: 0, text: "Installation d'Hexa 1…" };
      updateModelLabel();
    };
    $("#clearDataBtn").onclick = () => {
      if (!confirm("Effacer toutes les conversations ?")) return;
      state.chats = [];
      currentId = null;
      saveState();
      renderChatList();
      renderMessages();
    };
    chatForm.onsubmit = (e) => { e.preventDefault(); haptic(8); sendMessage(); };
    stopBtn.onclick = stopGeneration;
    $("#micBtn").onclick = startDictation;
    userInput.oninput = autoResize;
    userInput.onkeydown = (e) => {
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(); }
    };
    document.querySelectorAll(".suggestion").forEach((btn) => {
      btn.onclick = () => sendMessage(btn.dataset.prompt);
    });
    messagesEl.addEventListener("scroll", () => {
      const gap = messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight;
      stickToBottom = gap < 80;
      scrollBottomBtn.classList.toggle("hidden", stickToBottom);
      document.querySelector(".topbar").classList.toggle("scrolled", messagesEl.scrollTop > 6);
    });
    if (window.visualViewport) {
      const syncKb = () => {
        const covered = Math.max(0, window.innerHeight - window.visualViewport.height - window.visualViewport.offsetTop);
        document.documentElement.style.setProperty("--kb", covered + "px");
      };
      window.visualViewport.addEventListener("resize", syncKb);
      window.visualViewport.addEventListener("scroll", syncKb);
    }
    scrollBottomBtn.onclick = () => { stickToBottom = true; scrollBottom(true); };
    if (window.matchMedia) {
      window.matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => {
        if ((state.settings.theme || "system") === "system") applyTheme();
      });
    }
  }

  applyTheme();
  bind();
  if (!state.chats.length) ensureChat();
  renderChatList();
  renderMessages();
  updateModelLabel();
  ensureInstall();
  tryLoadNative();
  setInterval(syncInstallStatus, 1000);
  autoResize();
})();
