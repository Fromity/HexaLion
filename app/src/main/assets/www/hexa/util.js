(function (root) {
  "use strict";

  var SMS = [
    [/\b(pk|pq|prq)\b/g, "pourquoi"],
    [/\b(c koi|ckoi|ckoa|c kwa|c quoi|sé koi|se koi)\b/g, "c'est quoi"],
    [/\b(keske|keski|kesc|qu'es ce|quesce)\b/g, "qu'est-ce que"],
    [/\b(jsuis|chui|chuis|j'suis)\b/g, "je suis"],
    [/\b(stp|svp)\b/g, "s'il te plaît"],
    [/\b(bcp)\b/g, "beaucoup"],
    [/\b(tjr|tjrs)\b/g, "toujours"],
    [/\b(pcq|pck|paske|parske)\b/g, "parce que"],
    [/\b(dc|donk)\b/g, "donc"],
    [/\b(mtn|mnt)\b/g, "maintenant"],
    [/\b(auj|ajd)\b/g, "aujourd'hui"],
    [/\b(qqn)\b/g, "quelqu'un"],
    [/\b(qqch|qqchose)\b/g, "quelque chose"],
    [/\b(cad|càd)\b/g, "c'est-à-dire"],
    [/\b(dsl|désolé)\b/g, "désolé"],
    [/\b(slt|bjr)\b/g, "salut"],
    [/\b(re|coucou)\b/g, "salut"],
    [/\b(mrc|thx|thanks)\b/g, "merci"],
    [/\b(jsp)\b/g, "je ne sais pas"],
    [/\b(tkt)\b/g, "t'inquiète"],
    [/\b(nrv)\b/g, "énervé"],
    [/\b(bg)\b/g, "beau gosse"],
    [/\b(osef)\b/g, "on s'en fiche"],
    [/\b(askip)\b/g, "à ce qu'il paraît"],
  ];

  function fold(s) {
    return String(s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  }

  function unifyApostrophes(s) {
    return String(s || "").replace(/[’‘`´]/g, "'");
  }

  function collapse(s) {
    return String(s || "").replace(/\s+/g, " ").trim();
  }

  function expandSms(s) {
    var out = unifyApostrophes(s).toLowerCase();
    for (var i = 0; i < SMS.length; i++) out = out.replace(SMS[i][0], SMS[i][1]);
    return collapse(out);
  }

  function levenshtein(a, b) {
    a = String(a);
    b = String(b);
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    var prev = new Array(b.length + 1);
    var cur = new Array(b.length + 1);
    for (var j = 0; j <= b.length; j++) prev[j] = j;
    for (var i = 1; i <= a.length; i++) {
      cur[0] = i;
      var ca = a.charCodeAt(i - 1);
      for (j = 1; j <= b.length; j++) {
        var cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
        cur[j] = Math.min(cur[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
      }
      var tmp = prev;
      prev = cur;
      cur = tmp;
    }
    return prev[b.length];
  }

  function tokens(s) {
    return fold(s)
      .split(/[^a-z0-9àâäéèêëïîôùûüç'+-]+/i)
      .filter(Boolean);
  }

  function wordBoundaryIndex(hay, needle) {
    if (!needle) return -1;
    var h = fold(hay);
    var n = fold(needle);
    var from = 0;
    while (from <= h.length) {
      var i = h.indexOf(n, from);
      if (i === -1) return -1;
      var before = i === 0 ? " " : h.charAt(i - 1);
      var after = i + n.length >= h.length ? " " : h.charAt(i + n.length);
      var boundBefore = !/[a-z0-9]/.test(before);
      var boundAfter = !/[a-z0-9]/.test(after);
      if (boundBefore && boundAfter) return i;
      from = i + 1;
    }
    return -1;
  }

  function hasPhrase(hay, needle) {
    if (!needle) return false;
    if (needle.length <= 3) return wordBoundaryIndex(hay, needle) !== -1;
    return fold(hay).indexOf(fold(needle)) !== -1;
  }

  function closest(word, lexicon, maxDist) {
    var w = fold(word);
    if (!w || w.length < 4) return null;
    var best = null;
    var bestD = maxDist == null ? 1 : maxDist;
    for (var i = 0; i < lexicon.length; i++) {
      var cand = fold(lexicon[i]);
      if (Math.abs(cand.length - w.length) > bestD) continue;
      var d = levenshtein(w, cand);
      if (d > 0 && d <= bestD && (best == null || d < bestD || cand.length > fold(best).length)) {
        best = lexicon[i];
        bestD = d;
      }
    }
    return best;
  }

  function hash(str) {
    var h = 2166136261;
    var s = String(str || "");
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function pick(list, seed) {
    if (!list || !list.length) return "";
    return list[hash(String(seed)) % list.length];
  }

  function clip(s, n) {
    s = String(s || "");
    return s.length > n ? s.slice(0, n - 1) + "…" : s;
  }

  function escapeReg(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function analyze(raw) {
    var original = collapse(unifyApostrophes(raw));
    var expanded = expandSms(original);
    return {
      raw: original,
      lower: original.toLowerCase(),
      expanded: expanded,
      folded: fold(expanded),
      tokens: tokens(expanded),
    };
  }

  root.HexaUtil = {
    fold: fold,
    unifyApostrophes: unifyApostrophes,
    collapse: collapse,
    expandSms: expandSms,
    levenshtein: levenshtein,
    tokens: tokens,
    hasPhrase: hasPhrase,
    wordBoundaryIndex: wordBoundaryIndex,
    closest: closest,
    hash: hash,
    pick: pick,
    clip: clip,
    escapeReg: escapeReg,
    analyze: analyze,
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
