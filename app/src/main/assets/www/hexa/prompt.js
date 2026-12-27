(function (root) {
  "use strict";

  var U = root.HexaUtil;

  function clipMsg(s, n) {
    s = String(s || "").replace(/<\/?think>/g, "").trim();
    return s.length > n ? s.slice(0, n) + "…" : s;
  }

  function recentHistory(history, maxTurns) {
    var msgs = (history || []).filter(function (m) {
      return m && (m.role === "user" || m.role === "assistant") && m.content;
    });
    return msgs.slice(-(maxTurns || 10));
  }

  function kbContext(userText) {
    if (!root.HexaKB) return "";
    var hit = root.HexaKB.lookup(userText, { minScore: 6 });
    if (!hit) return "";
    return "Fiche locale utile : " + root.HexaKB.snippet(hit.card);
  }

  function buildSystem(opts) {
    opts = opts || {};
    var sys = opts.system || "Tu es Hexa 1, assistant local d'HexaLion AI. Tu parles français, naturellement, clairement, sans inventer.";
    var mem = opts.memory ? root.HexaMemory.summary(opts.memory) : "";
    var kb = kbContext(opts.userText || "");
    var extra = [];
    extra.push("Tu es Hexa 1, assistant local d'HexaLion. Réponds en français, ton humain, phrases naturelles.");
    extra.push("Si une info manque, dis-le. N'invente pas de faits.");
    extra.push("Tiens compte du fil de conversation et des faits utilisateur.");
    extra.push("Si des résultats web sont fournis, appuie-toi dessus et mentionne les sources.");
    if (mem) extra.push("Mémoire : " + mem);
    if (kb) extra.push(kb);
    if (opts.webContext) extra.push(opts.webContext);
    if (opts.localHint) extra.push("Piste du moteur local : " + clipMsg(opts.localHint, 400));
    return sys + "\n\n" + extra.join("\n");
  }

  function buildQwenPrompt(opts) {
    opts = opts || {};
    var system = buildSystem(opts);
    var history = recentHistory(opts.history, opts.maxTurns || 10);
    var chunks = [];
    chunks.push("<|im_start|>system\n" + system + "<|im_end|>");
    history.forEach(function (m) {
      var role = m.role === "assistant" ? "assistant" : "user";
      chunks.push("<|im_start|>" + role + "\n" + clipMsg(m.content, 700) + "<|im_end|>");
    });
    if (!history.length && opts.userText) {
      chunks.push("<|im_start|>user\n" + clipMsg(opts.userText, 700) + "<|im_end|>");
    }
    chunks.push("<|im_start|>assistant\n");
    return chunks.join("\n");
  }

  function cleanNative(text) {
    var s = String(text || "").trim();
    s = s.replace(/<\|im_end\|>[\s\S]*$/, "");
    s = s.replace(/<\|im_start\|>assistant\s*/g, "");
    s = s.replace(/^Assistant:\s*/i, "");
    return s.trim();
  }

  function nativeFailed(text) {
    var s = String(text || "");
    if (!s.trim()) return true;
    if (/^\[Hexa 1\] Modèle non chargé/.test(s)) return true;
    if (/^\[Erreur inference\]/.test(s)) return true;
    return false;
  }

  function preferLocal(localResult) {
    if (!localResult) return false;
    var intent = localResult.intent;
    var conf = localResult.confidence || 0;
    if (intent === "math" && conf >= 0.7) return true;
    if ((intent === "greet" || intent === "thanks" || intent === "farewell" || intent === "identity" || intent === "memory") && conf >= 0.7) return true;
    if (intent === "help" && conf >= 0.75) return true;
    return false;
  }

  function enrichApiMessages(opts) {
    opts = opts || {};
    var system = buildSystem(opts);
    var history = recentHistory(opts.history, 16);
    return [{ role: "system", content: system }].concat(
      history.map(function (m) {
        return { role: m.role, content: m.content };
      })
    );
  }

  root.HexaPrompt = {
    buildSystem: buildSystem,
    buildQwenPrompt: buildQwenPrompt,
    cleanNative: cleanNative,
    nativeFailed: nativeFailed,
    preferLocal: preferLocal,
    enrichApiMessages: enrichApiMessages,
    recentHistory: recentHistory,
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
