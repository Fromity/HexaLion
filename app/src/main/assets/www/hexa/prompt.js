(function (root) {
  "use strict";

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

  function summarizeOlder(history, keep) {
    var msgs = (history || []).filter(function (m) {
      return m && (m.role === "user" || m.role === "assistant") && m.content;
    });
    if (msgs.length <= keep) return { older: "", recent: msgs };
    var older = msgs.slice(0, msgs.length - keep);
    var bits = older.map(function (m) {
      return (m.role === "user" ? "Utilisateur" : "Hexa 1") + " : " + clipMsg(m.content, 140);
    });
    return { older: bits.join(" | "), recent: msgs.slice(-keep) };
  }

  function kbContext(userText) {
    if (!root.HexaKB) return "";
    var hit = root.HexaKB.lookup(userText, { minScore: 6 });
    if (!hit) return "";
    return "Fiche locale utile : " + root.HexaKB.snippet(hit.card);
  }

  function buildSystem(opts) {
    opts = opts || {};
    var extra = [];
    extra.push("Tu es Hexa 1, l'assistant local d'Hexalion. Tu réponds en français impeccable : orthographe, grammaire, accords et ponctuation.");
    extra.push("Réponds d'abord à la question posée. Style naturel et fluide, phrases complètes, structure claire.");
    extra.push("Pour une question difficile, raisonne étape par étape en interne, puis n'affiche que la réponse propre.");
    extra.push("Adapte la longueur : court si la question est simple, plus développé si elle demande une explication, un plan ou du code.");
    extra.push("Utilise le markdown seulement s'il aide. Pas de remplissage, pas de répétition, pas de formule mécanique.");
    extra.push("Si une information manque ou est incertaine, dis-le en une phrase claire. N'invente ni faits, ni chiffres, ni sources.");
    extra.push("Si des résultats web sont fournis, appuie-toi dessus et cite les sources par leur titre. N'invente pas d'URL.");
    extra.push("Tiens compte du fil de conversation. Ne répète pas la question. Termine la réponse, sans la couper au milieu.");
    extra.push("Si une pièce jointe est fournie, appuie-toi sur le texte extrait. Pour une image, dis clairement que tu ne vois que le texte lu dedans, pas l'image elle-même.");
    var mem = opts.memory ? root.HexaMemory.summary(opts.memory) : "";
    var kb = kbContext(opts.userText || "");
    if (mem) extra.push("Mémoire : " + mem);
    if (kb) extra.push(kb);
    if (opts.olderSummary) extra.push("Résumé des tours plus anciens : " + opts.olderSummary);
    if (opts.webContext) extra.push(opts.webContext);
    if (opts.localHint) extra.push("Piste du moteur local, à corriger si elle est faible : " + clipMsg(opts.localHint, 280));
    return extra.join("\n");
  }

  function budgetHistory(history, maxChars) {
    var packed = summarizeOlder(history, 8);
    var recent = packed.recent;
    var total = 0;
    var kept = [];
    for (var i = recent.length - 1; i >= 0; i--) {
      var piece = clipMsg(recent[i].content, 900);
      if (total + piece.length > (maxChars || 2800) && kept.length) break;
      kept.unshift({ role: recent[i].role, content: piece });
      total += piece.length;
    }
    return { older: packed.older, recent: kept };
  }

  function buildQwenPrompt(opts) {
    opts = opts || {};
    var packed = budgetHistory(opts.history, opts.maxChars || 2800);
    opts.olderSummary = packed.older;
    var system = buildSystem(opts);
    var chunks = [];
    chunks.push("<|im_start|>system\n" + system + "<|im_end|>");
    packed.recent.forEach(function (m) {
      var role = m.role === "assistant" ? "assistant" : "user";
      chunks.push("<|im_start|>" + role + "\n" + m.content + "<|im_end|>");
    });
    if (!packed.recent.length && opts.userText) {
      chunks.push("<|im_start|>user\n" + clipMsg(opts.userText, 900) + "<|im_end|>");
    }
    chunks.push("<|im_start|>assistant\n");
    return chunks.join("\n");
  }

  function cleanNative(text) {
    var s = String(text || "").trim();
    s = s.replace(/<\|im_end\|>[\s\S]*$/, "");
    s = s.replace(/<\|im_start\|>assistant\s*/g, "");
    s = s.replace(/^Assistant:\s*/i, "");
    s = s.replace(/<\|[^|>]+?\|>/g, "");
    if (root.HexaFrench) s = root.HexaFrench.polish(s);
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
    var packed = budgetHistory(opts.history, 4000);
    opts.olderSummary = packed.older;
    var system = buildSystem(opts);
    return [{ role: "system", content: system }].concat(
      packed.recent.map(function (m) {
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
