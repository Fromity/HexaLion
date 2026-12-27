(() => {
  const MODEL_NAME = "Hexa 1";
  const MODEL_VER = (window.HexaEngine && window.HexaEngine.VERSION) || "8.0";
  const STORAGE_KEY = "hexalion_v2";

  const DEFAULT_SYSTEM = `Tu es Hexa 1, le chatbot d'HexaLion AI.
Tu discutes naturellement en français, tu es direct, utile, un peu cash.
Tu expliques clairement, tu poses des questions de suivi, tu codes quand on te le demande.
Tu n'inventes pas de faits douteux. Si tu n'es pas sûr, tu le dis.`;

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
  const installBtn = $("#installBtn");

  let state = loadState();
  let currentId = state.chats[0]?.id || null;
  let streaming = false;
  let deferredPrompt = null;
  let mlcEngine = null;
  let mlcLoading = false;
  let mlcReady = false;
  let mlcProgress = 0;
  let mlcError = null;
  let nativeDownload = { active: false, pct: 0, text: "" };
  let pendingNative = null;

  window.HexaEvents = {
    onDownloadProgress(pct, text) {
      nativeDownload = { active: pct < 100, pct: pct || 0, text: text || "" };
      updateModelLabel();
    },
    onDownloadDone(ok, err) {
      nativeDownload.active = false;
      if (ok) {
        nativeDownload.pct = 100;
        nativeDownload.text = "Téléchargé";
        tryLoadNative();
      } else {
        nativeDownload.text = err || "Échec du téléchargement";
      }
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
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    try {
      const legacy = localStorage.getItem("hexalion_v1");
      if (legacy) {
        const s = JSON.parse(legacy);
        s.settings = s.settings || {};
        s.settings.mode = s.settings.mode || "local";
        return s;
      }
    } catch (_) {}
    return {
      settings: {
        mode: "local",
        localModel: "qwen2.5-5b-q4",
        apiBase: "https://api.openai.com/v1",
        apiKey: "",
        model: "gpt-4o-mini",
        systemPrompt: DEFAULT_SYSTEM,
        webSearch: true,
        theme: "dark",
      },
      chats: [],
    };
  }

  function saveState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  function applyTheme() {
    const theme = state.settings.theme === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", theme === "light" ? "#f6f3ee" : "#0B0D12");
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
      chat = { id: uid(), title: "Nouvelle discussion", messages: [], memory: null, updatedAt: Date.now() };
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
    try {
      return !!(window.HexaNative && window.HexaNative.ready && window.HexaNative.ready());
    } catch (_) {
      return false;
    }
  }

  function nativeStatus() {
    try {
      if (window.HexaNative && window.HexaNative.statusJson) {
        return JSON.parse(window.HexaNative.statusJson());
      }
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
    } catch (e) {
      console.warn(e);
    }
    return false;
  }

  function startNativeDownload() {
    if (!window.HexaNative || !window.HexaNative.downloadDefaultModel) {
      state.settings.mode = "ondevice";
      saveState();
      loadOnDeviceModel();
      return;
    }
    if (window.HexaNative.modelFilePresent && window.HexaNative.modelFilePresent()) {
      tryLoadNative();
      updateModelLabel();
      return;
    }
    nativeDownload = { active: true, pct: 1, text: "Démarrage…" };
    updateModelLabel();
    window.HexaNative.downloadDefaultModel();
  }

  function updateModelLabel() {
    const mode = state.settings.mode || "local";
    const st = nativeStatus();
    if (nativeReady()) {
      modelLabel.textContent = MODEL_NAME + " · 4B";
    } else if (mode === "api" && state.settings.apiKey && state.settings.apiKey.trim()) {
      modelLabel.textContent = state.settings.model || "API cloud";
    } else if (mode === "ondevice") {
      if (mlcReady) modelLabel.textContent = "WebLLM · prêt";
      else if (mlcLoading) modelLabel.textContent = "WebLLM · " + Math.round(mlcProgress) + "%";
      else modelLabel.textContent = "WebLLM · non chargé";
    } else {
      modelLabel.textContent = MODEL_NAME + " · v" + MODEL_VER;
    }

    const title = document.getElementById("bannerTitle");
    const status = document.getElementById("bannerStatus");
    const banner = document.getElementById("modelBanner");
    if (title && status) {
      if (nativeReady()) {
        title.textContent = "Hexa 1 · 4B prêt";
        status.textContent = "Inférence native active. Le moteur local reste le filet de sécurité.";
        if (banner) banner.classList.add("hidden");
      } else if (nativeDownload.active) {
        title.textContent = "Téléchargement Hexa 1 · 4B";
        status.textContent = (nativeDownload.pct || 0) + "% — " + (nativeDownload.text || "");
        if (banner) banner.classList.remove("hidden");
      } else if (st.downloaded) {
        title.textContent = "Modèle téléchargé";
        status.textContent = nativeDownload.text || "Charge Hexa 1 4B pour l'inférence native.";
        if (banner) banner.classList.remove("hidden");
      } else {
        title.textContent = "Hexa 1 · 4B";
        status.textContent = "Télécharge Qwen3-4B (~2,5 Go) une fois. Hexa 1 local répond déjà hors ligne.";
        if (banner) banner.classList.remove("hidden");
      }
    }
    const tracks = [
      ["progressTrack", "progressFill", nativeDownload.active || mlcLoading],
      ["settingsProgressTrack", "settingsProgressFill", nativeDownload.active || mlcLoading],
    ];
    tracks.forEach(([tid, fid, on]) => {
      const track = document.getElementById(tid);
      const fill = document.getElementById(fid);
      if (!track || !fill) return;
      if (on) {
        track.classList.remove("hidden");
        fill.style.width = Math.max(2, Math.min(100, nativeDownload.active ? nativeDownload.pct : mlcProgress)) + "%";
      } else {
        track.classList.add("hidden");
      }
    });
    const statusText = document.getElementById("modelStatusText");
    if (statusText) {
      if (nativeReady()) statusText.textContent = "Modèle chargé. Threads adaptés au téléphone, contexte 2048.";
      else if (nativeDownload.active) statusText.textContent = nativeDownload.text || "Téléchargement en cours…";
      else if (st.downloaded) statusText.textContent = "Fichier présent. Appuie pour charger le modèle en mémoire.";
      else statusText.textContent = "Qwen3-4B-Instruct Q4_K_M · ~2,5 Go · hors ligne après téléchargement.";
    }
  }

  function renderChatList() {
    chatListEl.innerHTML = "";
    if (!state.chats.length) {
      const empty = document.createElement("p");
      empty.style.cssText = "padding:12px;color:var(--text-muted);font-size:13px;";
      empty.textContent = "Aucune discussion.";
      chatListEl.appendChild(empty);
      return;
    }
    state.chats.forEach((chat) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chat-item" + (chat.id === currentId ? " active" : "");
      const title = document.createElement("span");
      title.textContent = chat.title || "Discussion";
      const del = document.createElement("button");
      del.type = "button";
      del.className = "del";
      del.title = "Supprimer";
      del.textContent = "×";
      del.addEventListener("click", (e) => {
        e.stopPropagation();
        deleteChat(chat.id);
      });
      btn.appendChild(title);
      btn.appendChild(del);
      btn.addEventListener("click", () => {
        currentId = chat.id;
        renderMessages();
        renderChatList();
        closeSidebar();
      });
      chatListEl.appendChild(btn);
    });
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function formatContent(text) {
    let html = escapeHtml(text);
    const blocks = [];
    html = html.replace(/```(\w*)\n?([\s\S]*?)```/g, (_, lang, code) => {
      const i = blocks.length;
      blocks.push(`<pre><code>${code.trim()}</code></pre>`);
      return `@@BLOCK${i}@@`;
    });
    html = html.replace(/`([^`]+)`/g, "<code>$1</code>");
    html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    html = html.replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    html = html.replace(/\n/g, "<br/>");
    blocks.forEach((b, i) => { html = html.replace(`@@BLOCK${i}@@`, b); });
    return html;
  }

  function renderCitations(bubble, sources) {
    if (!sources || !sources.length) return;
    const box = document.createElement("div");
    box.className = "citations";
    sources.slice(0, 4).forEach((s) => {
      const a = document.createElement("a");
      a.className = "cite";
      a.href = s.url || "#";
      a.target = "_blank";
      a.rel = "noopener";
      a.innerHTML = `${escapeHtml(s.title || "Source")}<small>${escapeHtml(s.source || "")}</small>`;
      box.appendChild(a);
    });
    bubble.appendChild(box);
  }

  function renderMessages() {
    const chat = currentChat();
    messagesEl.querySelectorAll(".msg").forEach((n) => n.remove());
    if (!chat || !chat.messages.length) {
      welcomeEl.classList.remove("hidden");
      return;
    }
    welcomeEl.classList.add("hidden");
    chat.messages.forEach((m) => {
      const el = buildMessageEl(m.role, m.content);
      if (m.sources) renderCitations(el.querySelector(".bubble"), m.sources);
      messagesEl.appendChild(el);
    });
    scrollBottom();
  }

  function buildMessageEl(role, content, isTyping = false) {
    const row = document.createElement("div");
    row.className = `msg ${role}`;
    const avatar = document.createElement("div");
    avatar.className = "avatar";
    if (role === "user") {
      avatar.textContent = "Toi";
      avatar.style.fontSize = "10px";
    } else {
      const img = document.createElement("img");
      img.src = "icon-mark.svg";
      img.alt = "H1";
      avatar.appendChild(img);
    }
    const bubble = document.createElement("div");
    bubble.className = "bubble";
    if (isTyping) {
      bubble.innerHTML = `<div class="typing"><span></span><span></span><span></span></div>`;
    } else {
      bubble.innerHTML = formatContent(content);
    }
    row.appendChild(avatar);
    row.appendChild(bubble);
    return row;
  }

  function scrollBottom() {
    requestAnimationFrame(() => {
      messagesEl.scrollTop = messagesEl.scrollHeight;
    });
  }

  function autoResize() {
    userInput.style.height = "auto";
    userInput.style.height = Math.min(userInput.scrollHeight, 140) + "px";
    sendBtn.disabled = !userInput.value.trim() || streaming;
  }

  function localReply(chat) {
    const last = chat.messages[chat.messages.length - 1]?.content || "";
    if (!window.HexaEngine) {
      return { text: "Hexa 1 n'a pas pu démarrer le moteur local.", memory: chat.memory, intent: "generic", confidence: 0 };
    }
    const result = window.HexaEngine.reply(last, chat.messages, chat.memory);
    chat.memory = result.memory;
    return result;
  }

  function selectedLocalModel() {
    return (state.settings && state.settings.localModel) || "qwen2.5-5b-q4";
  }

  async function loadOnDeviceModel() {
    if (mlcLoading) return;
    if (mlcReady && mlcEngine) {
      updateModelLabel();
      return;
    }
    mlcLoading = true;
    mlcError = null;
    mlcProgress = 0;
    updateModelLabel();
    try {
      const webllm = await import("https://esm.run/@mlc-ai/web-llm");
      const modelId = selectedLocalModel();
      mlcEngine = await webllm.CreateMLCEngine(modelId, {
        initProgressCallback: (p) => {
          if (p && typeof p.progress === "number") mlcProgress = p.progress * 100;
          updateModelLabel();
        },
      });
      mlcReady = true;
      mlcLoading = false;
      saveState();
      updateModelLabel();
    } catch (err) {
      mlcLoading = false;
      mlcReady = false;
      mlcEngine = null;
      mlcError = (err && err.message) ? err.message.slice(0, 180) : String(err);
      updateModelLabel();
    }
  }

  async function maybeSearch(chat, local) {
    const last = chat.messages[chat.messages.length - 1]?.content || "";
    if (!state.settings.webSearch || !window.HexaSearch) return null;
    const explicit = /\b(recherche|cherche sur internet|sur le web|actualit[eé]|news)\b/i.test(last);
    if (!explicit && local && local.confidence >= 0.7 && local.intent !== "generic") return null;
    if (!window.HexaSearch.needsSearch(last, local && local.intent)) return null;
    try {
      const result = await window.HexaSearch.search(last);
      if (result && result.ok) return result;
    } catch (_) {}
    return { ok: false, sources: [], summary: "", error: "offline" };
  }

  async function onDeviceReply(chat, web) {
    if (!mlcEngine || !mlcReady) throw new Error("Modèle on-device non chargé.");
    const last = chat.messages[chat.messages.length - 1]?.content || "";
    const messages = window.HexaPrompt.enrichApiMessages({
      system: (state.settings && state.settings.systemPrompt) || DEFAULT_SYSTEM,
      memory: chat.memory,
      history: chat.messages,
      userText: last,
      webContext: web && window.HexaSearch ? window.HexaSearch.contextBlock(web) : "",
    });
    const result = await mlcEngine.chat.completions.create({ messages, temperature: 0.7, max_tokens: 512 });
    const text = result.choices?.[0]?.message?.content;
    if (!text) throw new Error("Réponse LLM vide.");
    return String(text).trim();
  }

  async function apiReply(chat, web) {
    const { apiKey, apiBase, model, systemPrompt } = state.settings;
    const last = chat.messages[chat.messages.length - 1]?.content || "";
    const base = (apiBase || "https://api.openai.com/v1").replace(/\/$/, "");
    const messages = window.HexaPrompt.enrichApiMessages({
      system: systemPrompt || DEFAULT_SYSTEM,
      memory: chat.memory,
      history: chat.messages,
      userText: last,
      webContext: web && window.HexaSearch ? window.HexaSearch.contextBlock(web) : "",
    });
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey.trim()}` },
      body: JSON.stringify({ model: model || "gpt-4o-mini", messages, temperature: 0.7 }),
    });
    if (!res.ok) throw new Error(`API ${res.status}`);
    const data = await res.json();
    const text = data.choices?.[0]?.message?.content;
    if (!text) throw new Error("Réponse API vide.");
    return text.trim();
  }

  function nativePrompt(chat, local, web) {
    const last = chat.messages[chat.messages.length - 1]?.content || "";
    return window.HexaPrompt.buildQwenPrompt({
      system: (state.settings && state.settings.systemPrompt) || DEFAULT_SYSTEM,
      memory: chat.memory,
      history: chat.messages,
      userText: last,
      localHint: local && local.text,
      webContext: web && window.HexaSearch ? window.HexaSearch.contextBlock(web) : "",
    });
  }

  function nativeStream(prompt, onToken) {
    return new Promise((resolve) => {
      if (!window.HexaNative || !window.HexaNative.generateStream) {
        try {
          const result = window.HexaNative.generate(prompt);
          resolve({ text: result || "", error: "" });
        } catch (e) {
          resolve({ text: "", error: String(e) });
        }
        return;
      }
      const id = uid();
      pendingNative = { id, buf: "", resolve, onToken };
      window.HexaNative.generateStream(prompt, id);
    });
  }

  async function getReply(chat, typingBubble) {
    const last = chat.messages[chat.messages.length - 1]?.content || "";
    const mode = state.settings.mode || "local";
    const local = localReply(chat);
    const web = await maybeSearch(chat, local);
    chat._lastSources = web && web.ok ? web.sources : null;

    const attachSources = (text) => {
      if (web && web.ok && window.HexaSearch) {
        return text;
      }
      if (web && web.error === "offline" && state.settings.webSearch) {
        return text + "\n\n_Recherche web indisponible (hors ligne ou réseau bloqué)._";
      }
      return text;
    };

    if (nativeReady() || mode === "native") {
      if (!nativeReady()) tryLoadNative();
      if (nativeReady()) {
        if (window.HexaPrompt.preferLocal(local) && !(web && web.ok)) {
          return { text: attachSources(local.text), sources: chat._lastSources };
        }
        const prompt = nativePrompt(chat, local, web);
        const streamed = await nativeStream(prompt, (buf) => {
          if (typingBubble) {
            typingBubble.innerHTML = formatContent(window.HexaPrompt.cleanNative(buf));
            scrollBottom();
          }
        });
        const cleaned = window.HexaPrompt.cleanNative(streamed.text);
        if (cleaned && !window.HexaPrompt.nativeFailed(cleaned) && streamed.error !== "cancelled") {
          return { text: attachSources(cleaned), sources: chat._lastSources };
        }
        if (streamed.error === "cancelled" && cleaned) {
          return { text: attachSources(cleaned + "\n\n_Génération arrêtée._"), sources: chat._lastSources };
        }
      }
      return { text: attachSources(local.text), sources: chat._lastSources };
    }

    if (mode === "api" && state.settings.apiKey && state.settings.apiKey.trim()) {
      try {
        return { text: attachSources(await apiReply(chat, web)), sources: chat._lastSources };
      } catch (err) {
        return { text: attachSources(local.text + "\n\n_Note : l'API a échoué. Réponse Hexa 1 de secours._"), sources: chat._lastSources };
      }
    }
    if (mode === "ondevice") {
      if (!mlcReady && !mlcLoading) await loadOnDeviceModel();
      if (mlcReady) {
        try {
          return { text: attachSources(await onDeviceReply(chat, web)), sources: chat._lastSources };
        } catch (err) {
          return { text: attachSources(local.text + "\n\n_Note : WebLLM a échoué. Réponse Hexa 1 de secours._"), sources: chat._lastSources };
        }
      }
    }

    let text = local.text;
    if (web && web.ok && web.summary) {
      text = web.summary;
    }
    await new Promise((r) => setTimeout(r, 120));
    return { text: attachSources(text), sources: chat._lastSources };
  }

  async function streamInto(bubble, text) {
    bubble.innerHTML = "";
    const chunk = Math.max(12, Math.floor(text.length / 40));
    let i = 0;
    while (i < text.length) {
      i = Math.min(text.length, i + chunk);
      bubble.innerHTML = formatContent(text.slice(0, i));
      scrollBottom();
      await new Promise((r) => setTimeout(r, 10));
    }
    bubble.innerHTML = formatContent(text);
  }

  async function sendMessage(text) {
    const content = (text || userInput.value).trim();
    if (!content || streaming) return;

    const chat = ensureChat();
    welcomeEl.classList.add("hidden");
    if (!chat.messages.length) {
      chat.title = content.slice(0, 42) + (content.length > 42 ? "…" : "");
    }

    chat.messages.push({ role: "user", content });
    chat.updatedAt = Date.now();
    userInput.value = "";
    autoResize();
    saveState();
    renderChatList();
    messagesEl.appendChild(buildMessageEl("user", content));
    scrollBottom();

    const typingEl = buildMessageEl("assistant", "", true);
    messagesEl.appendChild(typingEl);
    scrollBottom();
    streaming = true;
    sendBtn.disabled = true;
    stopBtn?.classList.remove("hidden");

    try {
      const bubble = typingEl.querySelector(".bubble");
      const reply = await getReply(chat, bubble);
      if (!nativeReady()) await streamInto(bubble, reply.text);
      else bubble.innerHTML = formatContent(reply.text);
      renderCitations(bubble, reply.sources);
      chat.messages.push({ role: "assistant", content: reply.text, sources: reply.sources || null });
      chat.updatedAt = Date.now();
      saveState();
      scrollBottom();
    } catch (err) {
      typingEl.remove();
      messagesEl.appendChild(buildMessageEl("assistant", "Erreur : " + (err.message || String(err))));
      scrollBottom();
    } finally {
      streaming = false;
      stopBtn?.classList.add("hidden");
      autoResize();
    }
  }

  function newChat() {
    currentId = null;
    renderMessages();
    renderChatList();
    closeSidebar();
    userInput.focus();
  }

  function deleteChat(id) {
    state.chats = state.chats.filter((c) => c.id !== id);
    if (currentId === id) currentId = state.chats[0]?.id || null;
    saveState();
    renderMessages();
    renderChatList();
  }

  function openSettings() {
    const modeEl = $("#engineMode");
    const apiFields = $("#apiFields");
    if (modeEl) modeEl.value = state.settings.mode || "local";
    if (apiFields) apiFields.classList.toggle("hidden", (state.settings.mode || "local") !== "api");
    if ($("#localModel") && state.settings.localModel) $("#localModel").value = state.settings.localModel;
    if ($("#apiBase")) $("#apiBase").value = state.settings.apiBase || "";
    if ($("#apiKey")) $("#apiKey").value = state.settings.apiKey || "";
    if ($("#apiModel")) $("#apiModel").value = state.settings.model || "";
    if ($("#systemPrompt")) $("#systemPrompt").value = state.settings.systemPrompt || DEFAULT_SYSTEM;
    if ($("#themeSelect")) $("#themeSelect").value = state.settings.theme || "dark";
    if ($("#webSearchToggle")) $("#webSearchToggle").checked = state.settings.webSearch !== false;
    settingsModal.classList.remove("hidden");
    closeSidebar();
    updateModelLabel();
  }

  function closeSettings() {
    settingsModal.classList.add("hidden");
  }

  function saveSettings() {
    if ($("#engineMode")) state.settings.mode = $("#engineMode").value;
    if ($("#localModel")) state.settings.localModel = $("#localModel").value;
    if ($("#apiBase")) state.settings.apiBase = $("#apiBase").value.trim() || "https://api.openai.com/v1";
    if ($("#apiKey")) state.settings.apiKey = $("#apiKey").value.trim();
    if ($("#apiModel")) state.settings.model = $("#apiModel").value.trim() || "gpt-4o-mini";
    if ($("#systemPrompt")) state.settings.systemPrompt = $("#systemPrompt").value.trim() || DEFAULT_SYSTEM;
    if ($("#themeSelect")) state.settings.theme = $("#themeSelect").value;
    if ($("#webSearchToggle")) state.settings.webSearch = $("#webSearchToggle").checked;
    applyTheme();
    saveState();
    updateModelLabel();
    closeSettings();
    if (state.settings.mode === "ondevice" && !mlcReady && !mlcLoading) loadOnDeviceModel();
    if (state.settings.mode === "native") startNativeDownload();
  }

  function openSidebar() {
    sidebar.classList.add("open");
    sidebarOverlay.classList.add("open");
  }
  function closeSidebar() {
    sidebar.classList.remove("open");
    sidebarOverlay.classList.remove("open");
  }

  chatForm.addEventListener("submit", (e) => {
    e.preventDefault();
    sendMessage();
  });
  userInput.addEventListener("input", autoResize);
  userInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });

  $("#newChatBtn")?.addEventListener("click", newChat);
  $("#menuBtn")?.addEventListener("click", openSidebar);
  sidebarOverlay?.addEventListener("click", closeSidebar);
  $("#settingsBtn")?.addEventListener("click", openSettings);
  $("#topSettingsBtn")?.addEventListener("click", openSettings);
  $("#saveSettings")?.addEventListener("click", saveSettings);
  $("#themeBtn")?.addEventListener("click", () => {
    state.settings.theme = state.settings.theme === "light" ? "dark" : "light";
    applyTheme();
    saveState();
  });
  stopBtn?.addEventListener("click", () => {
    try { window.HexaNative && window.HexaNative.cancelGenerate && window.HexaNative.cancelGenerate(); } catch (_) {}
  });
  settingsModal?.querySelectorAll("[data-close]").forEach((el) => el.addEventListener("click", closeSettings));
  $("#engineMode")?.addEventListener("change", (e) => {
    $("#apiFields")?.classList.toggle("hidden", e.target.value !== "api");
  });
  $("#clearDataBtn")?.addEventListener("click", () => {
    if (confirm("Effacer l'historique local ?")) {
      state.chats = [];
      currentId = null;
      saveState();
      renderMessages();
      renderChatList();
      closeSettings();
    }
  });
  $("#loadModelBtn")?.addEventListener("click", () => {
    startNativeDownload();
    closeSidebar();
  });
  $("#bannerLoadBtn")?.addEventListener("click", startNativeDownload);
  $("#settingsDownloadBtn")?.addEventListener("click", startNativeDownload);

  document.querySelectorAll(".suggestion").forEach((btn) => {
    btn.addEventListener("click", () => sendMessage(btn.dataset.prompt));
  });

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e;
    installBtn?.classList.remove("hidden");
  });
  installBtn?.addEventListener("click", async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    installBtn.classList.add("hidden");
  });

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }

  if (state.settings.webSearch == null) state.settings.webSearch = true;
  if (!state.settings.theme) state.settings.theme = "dark";
  applyTheme();
  tryLoadNative();
  updateModelLabel();
  renderChatList();
  renderMessages();
  autoResize();
})();
