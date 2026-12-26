(() => {
  const MODEL_NAME = "Hexa 1";
  const MODEL_VER = (window.HexaEngine && window.HexaEngine.VERSION) || "7.0";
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
        localModel: "Qwen2.5-0.5B-Instruct-q4f16_1-MLC",
        apiBase: "https://api.openai.com/v1",
        apiKey: "",
        model: "gpt-4o-mini",
        systemPrompt: DEFAULT_SYSTEM,
      },
      chats: [],
    };
  }

  function saveState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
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

  function updateModelLabel() {
    const mode = state.settings.mode || "local";
    if (nativeReady()) {
      modelLabel.textContent = MODEL_NAME + " · GGUF";
    } else if (mode === "api" && state.settings.apiKey && state.settings.apiKey.trim()) {
      modelLabel.textContent = state.settings.model || "API cloud";
    } else if (mode === "ondevice") {
      if (mlcReady) modelLabel.textContent = "LLM on-device · prêt";
      else if (mlcLoading) modelLabel.textContent = "LLM · chargement " + Math.round(mlcProgress) + "%";
      else modelLabel.textContent = "LLM on-device · non chargé";
    } else {
      modelLabel.textContent = MODEL_NAME + " · v" + MODEL_VER;
    }
    const banner = document.getElementById("modelBanner");
    const title = document.getElementById("bannerTitle");
    const status = document.getElementById("bannerStatus");
    if (title && status) {
      if (nativeReady()) {
        title.textContent = "Hexa 1 · modèle GGUF chargé";
        status.textContent = "Inférence native active. Hexa 1 local reste le filet de sécurité.";
      } else if (mode === "ondevice") {
        if (mlcReady) {
          title.textContent = "LLM on-device prêt";
          status.textContent = "Inférence locale active. Hexa 1 reste en secours si besoin.";
        } else if (mlcLoading) {
          title.textContent = "Téléchargement du modèle…";
          status.textContent = Math.round(mlcProgress) + "% — garde l'écran allumé.";
        } else if (mlcError) {
          title.textContent = "Échec chargement LLM";
          status.textContent = mlcError + " — Hexa 1 reste dispo.";
        } else {
          title.textContent = "LLM on-device (millions de params)";
          status.textContent = "Premier download ~quelques centaines de Mo. WebGPU recommandé (Chrome).";
        }
      } else if (mode === "api") {
        title.textContent = "Mode API cloud";
        status.textContent = "Les réponses passent par ton endpoint configuré.";
      } else {
        title.textContent = "Hexa 1 · v" + MODEL_VER;
        status.textContent = "Réponses instantanées offline. Télécharge le GGUF pour l'inférence native.";
      }
    }
    const track = document.getElementById("progressTrack");
    const fill = document.getElementById("progressFill");
    if (track && fill) {
      if (mlcLoading) {
        track.classList.remove("hidden");
        fill.style.width = Math.max(2, Math.min(100, mlcProgress)) + "%";
      } else {
        track.classList.add("hidden");
      }
    }
    if (banner && nativeReady()) banner.classList.add("hidden");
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
    html = html.replace(/&lt;think&gt;([\s\S]*?)&lt;\/think&gt;/g, (_, body) => {
      const lines = body.trim().split(/\n/).map((l) => l.trim()).filter(Boolean).join("<br/>");
      return `<div class="think-block"><div class="think-label">Fil de pensée</div><div class="think-body">${lines}</div></div>`;
    });
    const blocks = [];
    html = html.replace(/```(\w*)\n?([\s\S]*?)```/g, (_, lang, code) => {
      const i = blocks.length;
      blocks.push(`<pre><code>${code.trim()}</code></pre>`);
      return `@@BLOCK${i}@@`;
    });
    html = html.replace(/`([^`]+)`/g, "<code>$1</code>");
    html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    html = html.replace(/\n/g, "<br/>");
    blocks.forEach((b, i) => { html = html.replace(`@@BLOCK${i}@@`, b); });
    return html;
  }

  function renderMessages() {
    const chat = currentChat();
    messagesEl.querySelectorAll(".msg").forEach((n) => n.remove());
    if (!chat || !chat.messages.length) {
      welcomeEl.classList.remove("hidden");
      return;
    }
    welcomeEl.classList.add("hidden");
    chat.messages.forEach((m) => messagesEl.appendChild(buildMessageEl(m.role, m.content)));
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
      img.src = "icon.svg";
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
    return (state.settings && state.settings.localModel) || "Qwen2.5-0.5B-Instruct-q4f16_1-MLC";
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
          else if (p && typeof p === "object" && p.text) {
            const m = String(p.text).match(/(\d+(?:\.\d+)?)\s*%/);
            if (m) mlcProgress = parseFloat(m[1]);
          }
          updateModelLabel();
        },
      });
      mlcReady = true;
      mlcLoading = false;
      state.settings.mode = "ondevice";
      saveState();
      updateModelLabel();
    } catch (err) {
      mlcLoading = false;
      mlcReady = false;
      mlcEngine = null;
      mlcError = (err && err.message) ? err.message.slice(0, 180) : String(err);
      console.error("WebLLM load failed", err);
      updateModelLabel();
    }
  }

  async function onDeviceReply(chat) {
    if (!mlcEngine || !mlcReady) {
      throw new Error("Modèle on-device non chargé. Appuie sur « Charger ».");
    }
    const last = chat.messages[chat.messages.length - 1]?.content || "";
    const messages = window.HexaPrompt
      ? window.HexaPrompt.enrichApiMessages({
          system: (state.settings && state.settings.systemPrompt) || DEFAULT_SYSTEM,
          memory: chat.memory,
          history: chat.messages,
          userText: last,
        })
      : [
          { role: "system", content: (state.settings && state.settings.systemPrompt) || DEFAULT_SYSTEM },
          ...chat.messages.map((m) => ({ role: m.role, content: m.content })),
        ];
    const result = await mlcEngine.chat.completions.create({
      messages,
      temperature: 0.7,
      max_tokens: 512,
    });
    const text = result.choices && result.choices[0] && result.choices[0].message
      ? result.choices[0].message.content
      : "";
    if (!text) throw new Error("Réponse LLM vide.");
    return String(text).trim();
  }

  async function apiReply(chat) {
    const { apiKey, apiBase, model, systemPrompt } = state.settings;
    const last = chat.messages[chat.messages.length - 1]?.content || "";
    const base = (apiBase || "https://api.openai.com/v1").replace(/\/$/, "");
    const messages = window.HexaPrompt
      ? window.HexaPrompt.enrichApiMessages({
          system: systemPrompt || DEFAULT_SYSTEM,
          memory: chat.memory,
          history: chat.messages,
          userText: last,
        })
      : [
          { role: "system", content: systemPrompt || DEFAULT_SYSTEM },
          ...chat.messages.map((m) => ({ role: m.role, content: m.content })),
        ];
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey.trim()}`,
      },
      body: JSON.stringify({
        model: model || "gpt-4o-mini",
        messages,
        temperature: 0.7,
      }),
    });
    if (!res.ok) {
      let detail = "";
      try {
        const j = await res.json();
        detail = j.error?.message || JSON.stringify(j);
      } catch (_) {
        detail = await res.text();
      }
      throw new Error(`API ${res.status}: ${detail}`);
    }
    const data = await res.json();
    const text = data.choices?.[0]?.message?.content;
    if (!text) throw new Error("Réponse API vide.");
    return text.trim();
  }

  function nativeReply(chat, local) {
    if (!nativeReady()) return null;
    const last = chat.messages[chat.messages.length - 1]?.content || "";
    const sys = (state.settings && state.settings.systemPrompt) || DEFAULT_SYSTEM;
    const prompt = window.HexaPrompt
      ? window.HexaPrompt.buildQwenPrompt({
          system: sys,
          memory: chat.memory,
          history: chat.messages,
          userText: last,
          localHint: local && local.text,
        })
      : sys + "\n\nUser: " + last + "\nAssistant:";
    try {
      const result = window.HexaNative.generate(prompt);
      if (window.HexaPrompt && window.HexaPrompt.nativeFailed(result)) return null;
      const cleaned = window.HexaPrompt ? window.HexaPrompt.cleanNative(result) : result;
      return cleaned || null;
    } catch (e) {
      console.warn("Native inference failed", e);
      return null;
    }
  }

  async function getReply(chat) {
    const last = chat.messages[chat.messages.length - 1]?.content || "";
    const mode = state.settings.mode || "local";
    const local = localReply(chat);

    if (nativeReady()) {
      if (window.HexaPrompt && window.HexaPrompt.preferLocal(local)) {
        return local.text;
      }
      const native = nativeReply(chat, local);
      if (native) return native;
      return local.text;
    }

    if (mode === "api" && state.settings.apiKey && state.settings.apiKey.trim()) {
      try {
        return await apiReply(chat);
      } catch (err) {
        return local.text + "\n\n_Note : l'API a échoué (" + (err.message || err) + "). Réponse Hexa 1 de secours._";
      }
    }
    if (mode === "ondevice") {
      if (!mlcReady) {
        if (!mlcLoading) await loadOnDeviceModel();
      }
      if (mlcReady) {
        try {
          return await onDeviceReply(chat);
        } catch (err) {
          console.warn("on-device failed, fallback Hexa 1", err);
          await new Promise((r) => setTimeout(r, 150));
          return local.text + "\n\n_Note : le LLM on-device a échoué. Réponse Hexa 1 de secours._";
        }
      }
      return local.text + "\n\n_Le LLM on-device n'est pas encore prêt. Hexa 1 répond en local._";
    }
    await new Promise((r) => setTimeout(r, 180 + Math.random() * 220));
    return local.text;
  }

  async function streamInto(bubble, text) {
    bubble.innerHTML = "";
    const chunk = Math.max(12, Math.floor(text.length / 40));
    let i = 0;
    while (i < text.length) {
      i = Math.min(text.length, i + chunk);
      bubble.innerHTML = formatContent(text.slice(0, i));
      scrollBottom();
      await new Promise((r) => setTimeout(r, 12));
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

    try {
      const reply = await getReply(chat);
      const bubble = typingEl.querySelector(".bubble");
      await streamInto(bubble, reply);
      chat.messages.push({ role: "assistant", content: reply });
      chat.updatedAt = Date.now();
      saveState();
      scrollBottom();
    } catch (err) {
      typingEl.remove();
      messagesEl.appendChild(
        buildMessageEl(
          "assistant",
          "Erreur : " + (err.message || String(err)) + "\n\nRepasse en mode local (Hexa 1) ou vérifie l'API."
        )
      );
      scrollBottom();
    } finally {
      streaming = false;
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
    settingsModal.classList.remove("hidden");
    closeSidebar();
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
    saveState();
    updateModelLabel();
    closeSettings();
    if (state.settings.mode === "ondevice" && !mlcReady && !mlcLoading) {
      loadOnDeviceModel();
    }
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
    state.settings.mode = "ondevice";
    saveState();
    loadOnDeviceModel();
    closeSidebar();
  });
  $("#bannerLoadBtn")?.addEventListener("click", () => {
    state.settings.mode = "ondevice";
    saveState();
    loadOnDeviceModel();
  });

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

  updateModelLabel();
  renderChatList();
  renderMessages();
  autoResize();
})();
