(function (root) {
  "use strict";

  var U = root.HexaUtil;

  var RULES = [
    { name: "greet", w: 8, re: /^(salut|hello|hey|bonjour|coucou|yo|wesh|bonsoir|re)\b/ },
    { name: "farewell", w: 8, re: /^(au revoir|bye|a plus|à plus|ciao|bonne nuit|a bientot|à bientôt)\b/ },
    { name: "thanks", w: 8, re: /^(merci|merci beaucoup|thanks|thx)\b/ },
    { name: "identity", w: 9, re: /\b(qui es[- ]tu|t'es qui|c'est quoi hexa|presente[- ]toi|ton nom|quelle version|tu es qui)\b/ },
    { name: "help", w: 7, re: /^(aide|help|menu|commandes?)\b|\b(que peux[- ]tu|tes capacites|tu sers a quoi)\b/ },
    { name: "memory", w: 10, re: /\b(tu te souviens|tu te rappelles|mon nom|comment je m'appelle|ce que tu sais de moi|qu'est-ce que tu sais de moi)\b/ },
    { name: "app", w: 9, re: /\b(cree|creer|fais[- ]moi|build|construire|genere|generer).{0,40}\b(app|application|site|page|jeu|todo|chat|bot|timer|quiz|notes)\b|\b(todo app|chat app|clicker|pomodoro)\b/ },
    { name: "explain", w: 7, re: /^(explique|c'est quoi|cest quoi|definition|comment ca marche|kesako)\b|\bexplique[- ]moi\b|\bc'est quoi\b/ },
    { name: "plan", w: 7, re: /\b(plan|roadmap|organise|organiser|etapes|mvp|lancer un projet)\b/ },
    { name: "text", w: 7, re: /\b(redige|mail|email|lettre|caption|reformule|cv|lettre de motivation)\b|\b(ecris|ecrire)\b.{0,24}\b(mail|email|lettre|message|sms|post)\b/ },
    { name: "ideas", w: 7, re: /\b(idee|brainstorm|inspiration|que faire comme projet)\b/ },
    { name: "debug", w: 8, re: /\b(erreur|error|exception|crash|bug|marche pas|undefined|nullpointer|stack trace)\b/ },
    { name: "algo", w: 8, re: /\b(algo|algorithme|tri|sort|binary search|fibonacci|recursiv|complexite|big o|leetcode|two sum)\b/ },
    { name: "math", w: 8, re: /\b(calcule|calcul|equation|math|pourcentage|moyenne|racine|combien font|combien ca fait)\b|\d+\s*[\+\-\*\/x×]\s*\d+|\d+\s*%\s*(de|of)?\s*\d+/ },
    { name: "archi", w: 7, re: /\b(architecture|clean code|solid|design pattern|mvc|structure projet)\b/ },
    { name: "learn", w: 7, re: /\b(apprendre|lecon|etudier|revision|tutoriel|tuto|parcours|cours de)\b/ },
    { name: "compare", w: 8, re: /\b(difference|vs\b|versus|comparer|lequel choisir|ou bien)\b/ },
    { name: "code", w: 6, re: /\b(code|script|fonction|programme|developp|snippet|classe|methode)\b/ },
    { name: "reason", w: 7, re: /\b(pourquoi|comment faire pour|aide[- ]moi a|reflech|raisonn|strateg|decide|choix|dilemme|probleme|analyse|etape par etape|step by step)\b/ },
    { name: "chat", w: 6, re: /^(ca va|comment tu|quoi de neuf|on parle|discutons|je m'ennuie|raconte|et toi)\b|\b(lol|mdr|ptdr|haha)\b/ },
    { name: "opinion", w: 6, re: /\b(avis|opinion|t'en penses|tu trouves|selon toi|plutot|mieux|prefere)\b/ },
    { name: "follow", w: 5, re: /^(oui|ok|go|continue|vas[- ]y|plus|detaille|ameliore|v2|ensuite|pourquoi|et ca|et lui)\b/ },
    { name: "mood", w: 7, re: /\b(triste|creve|fatigue|stresse|angoiss|deprime|je vais pas bien|j'en peux plus)\b/ },
  ];

  var LANGS = [
    ["python", /\b(python|django|flask|fastapi|pandas|pytorch|pip)\b/],
    ["typescript", /\b(typescript|\.tsx?\b)\b/],
    ["javascript", /\b(javascript|\bjs\b|node|react|vue|next|npm)\b/],
    ["kotlin", /\b(kotlin|android studio)\b/],
    ["java", /\b(java\b|spring|maven)\b/],
    ["html", /\b(html|css|tailwind|frontend|page web)\b/],
    ["sql", /\b(sql|mysql|postgres|sqlite)\b/],
    ["bash", /\b(bash|shell|terminal|linux cmd)\b/],
    ["php", /\b(php|laravel)\b/],
    ["go", /\b(golang|\bgo\b)\b/],
    ["rust", /\b(rust|cargo)\b/],
    ["csharp", /\b(c#|csharp|\.net|dotnet)\b/],
  ];

  var LEXICON = [
    "bonjour", "salut", "merci", "pourquoi", "comment", "explique", "photosynthese",
    "gravite", "revolution", "capitale", "algorithme", "javascript", "python",
    "application", "fonction", "erreur", "comparer", "difference", "apprendre",
  ];

  function detectLang(folded, fallback) {
    for (var i = 0; i < LANGS.length; i++) {
      if (LANGS[i][1].test(folded)) return LANGS[i][0];
    }
    return fallback || null;
  }

  function correctTypos(folded) {
    var parts = folded.split(/(\s+)/);
    var changed = false;
    for (var i = 0; i < parts.length; i++) {
      var w = parts[i];
      if (!/^[a-z]{5,}$/.test(w)) continue;
      var hit = U.closest(w, LEXICON, w.length >= 9 ? 2 : 1);
      if (hit && U.fold(hit) !== w) {
        parts[i] = U.fold(hit);
        changed = true;
      }
    }
    return { text: parts.join(""), changed: changed };
  }

  function detect(raw, memory) {
    var analysis = U.analyze(raw);
    var folded = analysis.folded;
    var typo = correctTypos(folded);
    if (typo.changed) folded = typo.text;

    var scores = {};
    var best = "generic";
    var bestScore = 0;
    var second = 0;

    for (var i = 0; i < RULES.length; i++) {
      var rule = RULES[i];
      var m = folded.match(rule.re);
      if (!m) continue;
      var score = rule.w + Math.min(8, (m[0] || "").length / 3);
      if (rule.name === "app") score += 3;
      if (rule.name === "explain" && /^(explique|c'est quoi)/.test(folded)) score += 3;
      scores[rule.name] = score;
      if (score > bestScore) {
        second = bestScore;
        bestScore = score;
        best = rule.name;
      } else if (score > second) {
        second = score;
      }
    }

    var lang = detectLang(folded, memory && memory.prefs && memory.prefs.lang);
    if (best === "generic" && lang) {
      best = "code";
      bestScore = 6;
    }

    if (memory && root.HexaMemory && root.HexaMemory.isFollowup(raw) && bestScore < 8) {
      best = "follow";
      bestScore = Math.max(bestScore, 6);
    }

    var gap = bestScore - second;
    var confidence = 0.35;
    if (bestScore >= 12 && gap >= 3) confidence = 0.92;
    else if (bestScore >= 9 && gap >= 2) confidence = 0.8;
    else if (bestScore >= 7) confidence = 0.66;
    else if (bestScore >= 5) confidence = 0.52;
    if (best === "generic") confidence = 0.28;

    return {
      name: best,
      confidence: confidence,
      scores: scores,
      lang: lang,
      folded: folded,
      analysis: analysis,
      corrected: typo.changed,
    };
  }

  root.HexaIntent = {
    detect: detect,
    detectLang: detectLang,
    correctTypos: correctTypos,
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
