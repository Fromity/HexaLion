(function (root) {
  "use strict";

  var U = root.HexaUtil;

  function extractNumbers(text) {
    var m = String(text).replace(/,/g, ".").match(/-?\d+(?:\.\d+)?/g);
    return m ? m.map(Number) : [];
  }

  function wordProblem(text) {
    var t = U.fold(text);
    var nums = extractNumbers(text);
    if (nums.length < 2) return null;

    var a = nums[0];
    var b = nums[1];
    var c = nums.length > 2 ? nums[2] : null;
    var steps = [];
    var result = null;

    if (/(j'ai|il y a|nous avons).{0,40}(donne|mange|perdu|enleve|retire|vendu)/.test(t) || /\bpuis\b/.test(t) && /(achet|ajout|gagne|recois|reçois)/.test(t)) {
      if (/(donne|mange|perdu|enleve|retire|vendu)/.test(t) && /(achet|ajout|gagne|plus|encore)/.test(t) && nums.length >= 3) {
        result = a - b + c;
        steps.push("On part de " + a + ".");
        steps.push("On retire " + b + ", il reste " + (a - b) + ".");
        steps.push("On ajoute " + c + ", on obtient " + result + ".");
      } else if (/(donne|mange|perdu|enleve|retire|vendu)/.test(t)) {
        result = a - b;
        steps.push("Départ : " + a);
        steps.push("On retire " + b);
        steps.push("Il reste " + result);
      } else if (/(achet|ajout|gagne|recois|encore|plus)/.test(t)) {
        result = a + b;
        steps.push("Départ : " + a);
        steps.push("On ajoute " + b);
        steps.push("Total : " + result);
      }
    } else if (/\b(fois|multipli|chaque)\b/.test(t) && nums.length >= 2) {
      result = a * b;
      steps.push(a + " × " + b + " = " + result);
    } else if (/\b(partag|divis|chacun)\b/.test(t) && b !== 0) {
      result = a / b;
      steps.push(a + " ÷ " + b + " = " + result);
    }

    if (result == null) return null;
    return {
      result: result,
      steps: steps,
      text:
        "**Raisonnement**\n" +
        steps.map(function (s, i) { return (i + 1) + ". " + s; }).join("\n") +
        "\n\nLe résultat est donc **" + result + "**.",
    };
  }

  function splitMulti(text) {
    var raw = String(text || "").trim();
    var parts = raw.split(/\s+(?:et aussi|et puis|ensuite|;)\s+/i).map(function (p) {
      return p.replace(/[?!.]+$/, "").trim();
    }).filter(function (p) { return p.length > 8; });
    if (parts.length >= 2 && parts.length <= 3) return parts;
    var qParts = raw.split(/\?\s+/).map(function (p) { return p.replace(/[?!.]+$/, "").trim(); }).filter(function (p) { return p.length > 8; });
    if (qParts.length >= 2 && qParts.length <= 3) return qParts;
    if (/\bet\b/.test(raw) && /\?/.test(raw) && raw.length < 180) {
      var bits = raw.split(/\s+et\s+/i);
      if (bits.length === 2 && bits[0].length > 10 && bits[1].length > 8) return bits;
    }
    return [raw];
  }

  function constraints(folded) {
    var out = [];
    if (/pas d'argent|budget 0|gratuit|sans argent/.test(folded)) out.push("budget très limité");
    if (/rapide|urgent|aujourd'hui|asap|vite/.test(folded)) out.push("délai court");
    if (/debutant|facile|simple|novice/.test(folded)) out.push("niveau débutant");
    if (/mobile|android|iphone|telephone|smartphone/.test(folded)) out.push("mobile");
    if (/offline|sans internet|local|hors ligne/.test(folded)) out.push("hors ligne");
    return out;
  }

  function planSteps(kind) {
    if (kind === "code") {
      return [
        "Clarifier le besoin minimal, en une phrase.",
        "Choisir une stack simple, déjà connue.",
        "Livrer un premier jet qui marche.",
        "Tester un cas normal et un cas limite.",
        "Itérer seulement ensuite.",
      ];
    }
    if (kind === "learn") {
      return [
        "Fixer un objectif visible (mini-projet).",
        "Découper en notions d'une séance.",
        "Pratiquer tout de suite, sans tout relire.",
        "Revenir sur les erreurs le lendemain.",
      ];
    }
    if (kind === "decide") {
      return [
        "Nommer le vrai critère (temps, argent, risque, plaisir).",
        "Lister 2 ou 3 options réalistes.",
        "Écarter ce qui casse une contrainte.",
        "Choisir l'option réversible si le doute reste.",
      ];
    }
    return [
      "Reformuler le problème en une phrase.",
      "Séparer faits, contraintes et inconnues.",
      "Proposer deux voies concrètes.",
      "Recommander la plus simple qui avance vraiment.",
    ];
  }

  function deepSolve(raw, folded, memory, kbHit) {
    var goal = raw.replace(/^(pourquoi|comment|aide[- ]moi à|aide-moi a|analyse|réfléchis|reflechis|raisonne|explique)\s*/i, "").trim();
    if (goal.length > 180) goal = goal.slice(0, 180) + "…";
    var cons = constraints(folded);
    var kind = /code|program|dev|app|site|logiciel/.test(folded)
      ? "code"
      : /apprendre|etudier|cours/.test(folded)
        ? "learn"
        : /choisir|ou bien|vs|lequel|dilemme/.test(folded)
          ? "decide"
          : "generic";

    var lines = [];
    lines.push("On va le prendre dans l'ordre.");
    lines.push("");
    lines.push("**1. Ce que tu demandes**");
    lines.push(goal || raw);
    if (memory && memory.userName) lines.push("Je garde en tête que c'est " + memory.userName + " qui pose la question.");
    if (memory && memory.facts && memory.facts.length) {
      var but = memory.facts.filter(function (f) { return f.k === "but"; })[0];
      if (but) lines.push("Objectif déjà évoqué : " + but.v);
    }
    lines.push("");
    lines.push("**2. Contraintes**");
    lines.push(cons.length ? cons.join(", ") : "Rien d'explicite — je reste simple.");
    lines.push("");
    if (kbHit && kbHit.card) {
      lines.push("**3. Ce que je sais déjà**");
      lines.push(kbHit.card.summary || kbHit.card.title);
      lines.push("");
      lines.push("**4. Enchaînement**");
    } else {
      lines.push("**3. Enchaînement**");
    }
    planSteps(kind).forEach(function (s, i) {
      lines.push((i + 1) + ". " + s);
    });
    lines.push("");
    lines.push("**Prochaine action**");
    lines.push("Commence par l'étape 1, concrètement. Envoie-moi le résultat, je corrige le tir.");
    return lines.join("\n");
  }

  function whyAnswer(subject, kbHit) {
    if (kbHit && kbHit.card) {
      var card = kbHit.card;
      var mech = (card.points || []).slice(0, 3).map(function (p) {
        return "• **" + p[0] + "** — " + p[1];
      }).join("\n");
      return (
        "Pourquoi **" + card.title + "** ?\n\n" +
        (card.summary || "") +
        (mech ? "\n\n" + mech : "") +
        (card.example ? "\n\n" + card.example : "")
      );
    }
    return (
      "Pour répondre à « pourquoi " + (subject || "ça") + " », il me faut le contexte exact. " +
      "Donne-moi le fait observé, et ce qui te paraît bizarre — je remonte la chaîne cause → effet."
    );
  }

  root.HexaReason = {
    wordProblem: wordProblem,
    splitMulti: splitMulti,
    constraints: constraints,
    deepSolve: deepSolve,
    whyAnswer: whyAnswer,
    extractNumbers: extractNumbers,
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
