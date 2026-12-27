(function (root) {
  "use strict";

  var U = root.HexaUtil;

  function cards() {
    return root.HEXA_KB || [];
  }

  var GENERIC = {
    capitale: 1, continent: 1, ouverture: 1, energie: 1, eau: 1, roi: 1,
    moyenne: 1, energie: 1, courant: 1, table: 1, plan: 1, message: 1,
  };

  function scoreCard(card, folded) {
    var score = 0;
    var keys = (card.keys || []).concat(card.aliases || []);
    var specific = 0;
    for (var i = 0; i < keys.length; i++) {
      var key = keys[i];
      if (!U.hasPhrase(folded, key)) continue;
      var fk = U.fold(key);
      var add = Math.min(18, fk.length + 3);
      if (GENERIC[fk]) add = 2;
      else specific += 1;
      score += add;
    }
    var titleTokens = U.tokens(card.title || "");
    for (var t = 0; t < titleTokens.length; t++) {
      if (titleTokens[t].length > 3 && U.hasPhrase(folded, titleTokens[t])) {
        score += 3;
        specific += 1;
      }
    }
    if (specific === 0 && score > 0) score = Math.min(score, 3);
    if (/\bcapitale\b/.test(folded) && specific > 0) score += 4;
    return score;
  }

  function lookup(text, opts) {
    opts = opts || {};
    var folded = U.fold(U.expandSms(text));
    var best = null;
    var bestScore = 0;
    var second = 0;
    var list = cards();
    for (var i = 0; i < list.length; i++) {
      var s = scoreCard(list[i], folded);
      if (s > bestScore) {
        second = bestScore;
        bestScore = s;
        best = list[i];
      } else if (s > second) {
        second = s;
      }
    }
    var min = opts.minScore == null ? 5 : opts.minScore;
    if (!best || bestScore < min) return null;
    return {
      card: best,
      score: bestScore,
      confidence: Math.min(0.95, 0.45 + bestScore / 30),
      close: bestScore - second < 3,
    };
  }

  function related(card, n) {
    if (!card) return [];
    var ids = card.related || [];
    var out = [];
    var list = cards();
    for (var i = 0; i < list.length && out.length < (n || 3); i++) {
      if (ids.indexOf(list[i].id) !== -1) out.push(list[i]);
    }
    return out;
  }

  function render(card, style) {
    if (!card) return "";
    var lines = [];
    var lead = card.summary || (card.points && card.points[0] && card.points[0][1]) || "";
    lines.push("**" + card.title + "**");
    if (lead) {
      lines.push("");
      lines.push(asSentence(lead));
    }
    if (card.points && card.points.length) {
      lines.push("");
      card.points.forEach(function (p) {
        if (lead && (p[1] === lead || lead.indexOf(p[1]) !== -1)) return;
        lines.push("- " + p[0] + " : " + asSentence(p[1]));
      });
    }
    if (card.example) {
      lines.push("");
      lines.push("Par exemple : " + asSentence(card.example));
    }
    if (style !== "short" && card.next) {
      lines.push("");
      lines.push(card.next);
    }
    return lines.join("\n");
  }

  function asSentence(text) {
    var s = String(text || "").trim();
    if (!s) return "";
    s = s.replace(/\s*:\s*/, " : ");
    if (!/[.!?…]$/.test(s)) s += ".";
    return s;
  }

  function snippet(card) {
    if (!card) return "";
    return card.title + " — " + (card.summary || (card.points && card.points[0] && card.points[0][1]) || "");
  }

  root.HexaKB = {
    lookup: lookup,
    render: render,
    related: related,
    snippet: snippet,
    size: function () {
      return cards().length;
    },
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
