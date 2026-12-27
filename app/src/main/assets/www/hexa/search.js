(function (root) {
  "use strict";

  var U = root.HexaUtil;

  function needsSearch(text, intentName) {
    var t = U.fold(text || "");
    if (!t || t.length < 4) return false;
    if (intentName === "greet" || intentName === "thanks" || intentName === "farewell" || intentName === "math" || intentName === "memory") {
      return false;
    }
    if (/\b(recherche|cherche sur internet|sur le web|actualite|news|aujourd'hui|en ce moment|dernier|recente|recent)\b/.test(t)) {
      return true;
    }
    if (/\b(qui est|qui etait|capitale de|population|president|premier ministre|maire|meteo|cours de|prix du)\b/.test(t)) {
      return true;
    }
    if (/\b(20[2-3][0-9]|hier|cette semaine|cette annee)\b/.test(t)) return true;
    if (intentName === "explain" || intentName === "generic") {
      if (/\b(qui est|qui etait|ou se trouve|quand a|combien)\b/.test(t) && t.split(/\s+/).length >= 3) return true;
    }
    return false;
  }

  function cleanQuery(text) {
    return String(text || "")
      .replace(/^(?:peux[- ]tu |tu peux )?(?:m['’])?/i, "")
      .replace(/^(?:ecris|écris|redige|rédige|fais|donne)(?:[- ]moi)?\s+(?:une?\s+)?(?:longue\s+)?(?:explication|resume|résumé|texte)?\s*(?:detaillee|détaillée)?\s*(?:sur|de|d['’])\s+/i, "")
      .replace(/^(recherche|cherche|explique(?:-moi)?|c'est quoi|cest quoi|qui est|parle[- ]moi de|histoire de|l['’]histoire de)\s+/i, "")
      .replace(/[?!.]+$/, "")
      .trim() || String(text || "").trim();
  }

  function relevant(result, query) {
    if (!result || !result.ok || !result.sources || !result.sources.length) return false;
    var tokens = U.tokens(U.fold(cleanQuery(query))).filter(function (w) { return w.length > 3; });
    if (!tokens.length) return true;
    var blob = U.fold((result.sources || []).map(function (s) {
      return (s.title || "") + " " + (s.snippet || "");
    }).join(" "));
    var hits = tokens.filter(function (w) { return blob.indexOf(w) !== -1; }).length;
    return hits >= Math.min(2, tokens.length) || hits / tokens.length >= 0.5;
  }

  function parseNative(raw) {
    try {
      return JSON.parse(raw || "{}");
    } catch (_) {
      return { ok: false, sources: [], summary: "" };
    }
  }

  function search(query) {
    var q = cleanQuery(query);
    if (root.HexaNative && typeof root.HexaNative.search === "function") {
      return Promise.resolve(parseNative(root.HexaNative.search(q)));
    }
    return browserSearch(q);
  }

  function browserSearch(query) {
    var q = encodeURIComponent(query);
    var url = "https://fr.wikipedia.org/w/api.php?action=query&list=search&srlimit=3&format=json&origin=*&srsearch=" + q;
    return fetch(url)
      .then(function (r) { return r.json(); })
      .then(function (json) {
        var hits = (((json || {}).query || {}).search) || [];
        var sources = hits.map(function (h) {
          return {
            title: h.title,
            url: "https://fr.wikipedia.org/wiki/" + encodeURIComponent(h.title.replace(/ /g, "_")),
            snippet: String(h.snippet || "").replace(/<[^>]+>/g, "").replace(/&#039;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&"),
            source: "Wikipedia",
          };
        });
        return {
          ok: sources.length > 0,
          query: query,
          summary: sources.map(function (s) { return "• " + s.title + " — " + s.snippet; }).join("\n"),
          sources: sources,
        };
      })
      .catch(function () {
        return { ok: false, error: "offline", sources: [], summary: "" };
      });
  }

  function formatCitations(result) {
    if (!result || !result.sources || !result.sources.length) return "";
    var lines = ["", "**Sources**"];
    result.sources.slice(0, 4).forEach(function (s, i) {
      lines.push((i + 1) + ". [" + (s.title || "Source") + "](" + (s.url || "#") + ")" + (s.source ? " · " + s.source : ""));
    });
    return lines.join("\n");
  }

  function contextBlock(result) {
    if (!result || !result.ok) return "";
    var bits = ["Résultats web (à utiliser, citer les sources, ne pas inventer) :"];
    (result.sources || []).slice(0, 4).forEach(function (s, i) {
      bits.push((i + 1) + ". " + (s.title || "") + " — " + (s.snippet || "") + " (" + (s.url || "") + ")");
    });
    return bits.join("\n");
  }

  root.HexaSearch = {
    needsSearch: needsSearch,
    search: search,
    formatCitations: formatCitations,
    contextBlock: contextBlock,
    cleanQuery: cleanQuery,
    relevant: relevant,
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
