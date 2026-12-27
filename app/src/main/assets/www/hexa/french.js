(function (root) {
  "use strict";

  var ACCENTS = {
    ca: "ça", etre: "être", francais: "français", probleme: "problème", problemes: "problèmes",
    reponse: "réponse", reponses: "réponses", memoire: "mémoire", deja: "déjà", apres: "après",
    tres: "très", meme: "même", idee: "idée", idees: "idées", energie: "énergie", lumiere: "lumière",
    systeme: "système", donnees: "données", donnee: "donnée", modele: "modèle", etape: "étape",
    etapes: "étapes", methode: "méthode", experience: "expérience", difference: "différence",
    securite: "sécurité", qualite: "qualité", activite: "activité", realite: "réalité",
    necessaire: "nécessaire", interessant: "intéressant", different: "différent", premiere: "première",
    derniere: "dernière", annee: "année", ecran: "écran", reseau: "réseau", requete: "requête",
    telephone: "téléphone", evenement: "événement", interet: "intérêt", succes: "succès",
    echec: "échec", parametre: "paramètre", caractere: "caractère", general: "général",
    reel: "réel", precis: "précis", detail: "détail", theorie: "théorie", hypothese: "hypothèse",
    reference: "référence", consequence: "conséquence", frequence: "fréquence", sequence: "séquence",
    presence: "présence", capacite: "capacité", possibilite: "possibilité", societe: "société",
    universite: "université", identite: "identité", ecrire: "écrire", repondre: "répondre",
    verifier: "vérifier", numero: "numéro", eleve: "élève", debutant: "débutant",
    mathematiques: "mathématiques", francaises: "françaises", francaise: "française"
  };

  var TYPOS = [
    [/\bsa va\b/gi, "ça va"],
    [/\bje suis aller\b/gi, "je suis allé"],
    [/\bmalgres\b/gi, "malgré"],
    [/\bparmis\b/gi, "parmi"],
    [/\baujourd hui\b/gi, "aujourd'hui"],
    [/\bquelquechose\b/gi, "quelque chose"]
  ];

  function splitCode(text) {
    var parts = [];
    var re = /```[\s\S]*?```|`[^`]+`/g;
    var last = 0;
    var m;
    while ((m = re.exec(text))) {
      if (m.index > last) parts.push({ code: false, text: text.slice(last, m.index) });
      parts.push({ code: true, text: m[0] });
      last = m.index + m[0].length;
    }
    if (last < text.length) parts.push({ code: false, text: text.slice(last) });
    return parts;
  }

  function polishProse(s) {
    s = s.replace(/[ \t]{2,}/g, " ");
    s = s.replace(/ +([,.;:!?])/g, function (all, p) {
      return p === "?" || p === "!" || p === ":" || p === ";" ? "\u202f" + p : p;
    });
    s = s.replace(/([^\s\u202f])([?!:;])/g, function (all, a, p) {
      if (p === ":" && /\d/.test(a)) return all;
      return a + "\u202f" + p;
    });
    s = s.replace(/\b([A-Za-zÀ-ÿ']+)\b/g, function (word) {
      var low = word.toLowerCase();
      if (!ACCENTS[low]) return word;
      var fixed = ACCENTS[low];
      if (word[0] === word[0].toUpperCase() && word[0] !== word[0].toLowerCase()) {
        return fixed.charAt(0).toUpperCase() + fixed.slice(1);
      }
      return fixed;
    });
    TYPOS.forEach(function (pair) { s = s.replace(pair[0], pair[1]); });
    s = s.replace(/\b(\w+)( \1\b)+/gi, "$1");
    return s;
  }

  function polish(text) {
    var s = String(text || "");
    s = s.replace(/<\|[^|>]+?\|>/g, "");
    s = s.replace(/<\/?think>/g, "");
    s = s.replace(/\r\n/g, "\n");
    s = splitCode(s).map(function (part) {
      return part.code ? part.text : polishProse(part.text);
    }).join("");
    s = s.replace(/\n{3,}/g, "\n\n");
    return s.trim();
  }

  function lint(text) {
    var errors = [];
    var prose = splitCode(String(text || "")).filter(function (p) { return !p.code; }).map(function (p) { return p.text; }).join("\n");
    if (/[^\n] {2,}[^\n]/.test(prose)) errors.push("double space");
    if (/\b(ca|etre|francais|probleme|reponse|memoire|deja|apres|tres|modele|etape)\b/i.test(prose)) {
      errors.push("missing accent");
    }
    if (/\b(\w+)\s+\1\b/i.test(prose)) errors.push("repeated word");
    var pairs = [["(", ")"], ["[", "]"], ["«", "»"]];
    pairs.forEach(function (pair) {
      var a = prose.split(pair[0]).length - 1;
      var b = prose.split(pair[1]).length - 1;
      if (a !== b) errors.push("unbalanced " + pair[0] + pair[1]);
    });
    if ((prose.match(/```/g) || []).length % 2) errors.push("unbalanced code fence");
    if (/[A-Za-zÀ-ÿ][?!:]/.test(prose.replace(/https?:\/\/\S+/g, ""))) errors.push("missing space before punctuation");
    if (/\b(sa va|malgres|parmis|quelquechose)\b/i.test(prose)) errors.push("common typo");
    return errors;
  }

  root.HexaFrench = { polish: polish, lint: lint };
})(typeof globalThis !== "undefined" ? globalThis : this);
