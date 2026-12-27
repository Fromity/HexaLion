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
    if (/\b(qui est|qui etait|capitale de|population|president|premier ministre|meteo|cours de|prix du)\b/.test(t)) {
      return true;
    }
    if (/\b(20[2-3][0-9]|hier|cette semaine|cette annee)\b/.test(t)) return true;
    if (intentName === "explain" || intentName === "generic") {
      if (root.HexaKB) {
        var hit = root.HexaKB.lookup(text);
        if (!hit && t.split(/\s+/).length >= 4) return true;
      }
    }
    return false;
  }

  function cleanQuery(text) {
    return String(text || "")
      .replace(/^(recherche|cherche|explique(?:-moi)?|c'est quoi|cest quoi|qui est|parle[- ]moi de)\s+/i, "")
      .replace(/[?!.]+$/, "")
      .trim() || String(text || "").trim();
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
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
