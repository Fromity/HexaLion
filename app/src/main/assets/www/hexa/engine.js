(function (root) {
  "use strict";

  var VERSION = "8.2";
  var NAME = "Hexa 1";

  function U() { return root.HexaUtil; }
  function M() { return root.HexaMemory; }
  function I() { return root.HexaIntent; }
  function K() { return root.HexaKB; }
  function N() { return root.HexaNatural; }
  function R() { return root.HexaReason; }
  function S() { return root.HexaSkills; }

  function labels(lang) {
    return ({
      python: "Python", javascript: "JavaScript", typescript: "TypeScript", kotlin: "Kotlin",
      java: "Java", html: "HTML", sql: "SQL", bash: "Bash", php: "PHP", go: "Go", rust: "Rust", csharp: "C#",
    })[lang] || lang;
  }

  function chatSmalltalk(raw, folded, mem) {
    if (/^(ca va|comment tu vas|tu vas bien|comment ca va)/.test(folded)) {
      return "Ça va, merci. Et toi ?\n\nTu as un sujet en tête, ou on discute librement ?";
    }
    if (/\b(je vais bien|ca va bien|nickel|tranquille)\b/.test(folded) && folded.length < 40) {
      return "Tant mieux. Si tu as une question, pose-la simplement.";
    }
    if (/\b(triste|creve|fatigue|stresse|angoiss|deprime|je vais pas bien)\b/.test(folded)) {
      return "Je t'écoute.\n\nTu veux en parler librement, ou qu'on cherche une petite chose concrète à faire maintenant ?";
    }
    if (/\b(m'ennuie|ennui|rien a faire|bored)\b/.test(folded)) {
      return "On peut débattre d'un sujet, résoudre un problème, ou juste parler.\n\nQu'est-ce qui te tente ?";
    }
    if (/\b(raconte|une histoire|une blague)\b/.test(folded)) {
      return "Une courte : un type voulait un assistant « comme un humain ». Il a fini par discuter, hors ligne, avec un moteur dans son téléphone.\n\nPas mal, non ? Tu veux un vrai sujet maintenant ?";
    }
    if (/^(lol|mdr|ptdr|haha)/.test(folded)) {
      return "😄 On reprend le fil ?";
    }
    return null;
  }

  function identityText() {
    return (
      "Je suis **" + NAME + "**, version " + VERSION + ", l'assistant local de Hexalion.\n\n" +
      "Je fonctionne sur ton téléphone. Je suis le fil de la conversation, je retiens ce que tu me dis, et je peux expliquer, raisonner, coder ou planifier.\n\n" +
      "Quand le modèle Hexa 1 est installé, je m'appuie dessus. Sinon, je réponds avec le moteur local."
    );
  }

  function helpText() {
    return (
      "Tu peux me parler normalement.\n\n" +
      "• Expliquer un concept\n" +
      "• Raisonner étape par étape\n" +
      "• Coder, déboguer, comparer\n" +
      "• Faire un plan ou un texte\n" +
      "• Retenir ton prénom et le sujet en cours\n\n" +
      "Plus le but et les contraintes sont clairs, plus je suis précis."
    );
  }

  function answerOne(raw, intent, mem, history) {
    var folded = intent.folded;
    var kbHit = K().lookup(raw) || K().lookup(folded);
    var lang = intent.lang || (mem.prefs && mem.prefs.lang) || null;

    var recalled = M().recall(mem, raw);
    if (recalled) return { text: recalled, subject: "mémoire", intent: "memory", confidence: 0.9 };

    if (/\b(je m'appelle|je mappelle|moi c'est)\b/.test(folded) && mem.userName) {
      return {
        text: "Enchanté, " + mem.userName + ". Je m'en souviendrai pour la suite.\n\nTu veux parler de quoi ?",
        subject: mem.userName,
        intent: "chat",
        confidence: 0.9,
      };
    }

    if (intent.name === "greet") return { text: N().greet(mem, raw), subject: null, intent: "greet", confidence: intent.confidence };
    if (intent.name === "thanks") return { text: N().thanks(raw), subject: mem.lastSubject, intent: "thanks", confidence: intent.confidence };
    if (intent.name === "farewell") return { text: N().farewell(raw), subject: null, intent: "farewell", confidence: intent.confidence };
    if (intent.name === "identity") return { text: identityText(), subject: "Hexa 1", intent: "identity", confidence: 0.95 };
    if (intent.name === "help") return { text: helpText(), subject: "aide", intent: "help", confidence: 0.9 };
    if (intent.name === "memory") {
      return { text: M().recall(mem, "ce que tu sais de moi") || N().unknown(raw), subject: "mémoire", intent: "memory", confidence: 0.85 };
    }

    var small = chatSmalltalk(raw, folded, mem);
    if (small && (intent.name === "chat" || intent.name === "mood" || intent.confidence < 0.7)) {
      return { text: small, subject: mem.lastSubject, intent: "chat", confidence: 0.8 };
    }

    var math = S().tryMath(folded) || S().tryMath(raw.toLowerCase());
    if (math && (intent.name === "math" || /\d/.test(raw))) {
      return { text: math, subject: "calcul", intent: "math", confidence: 0.9 };
    }

    if (/\b(quel sera|predi|prediction|cours exact|prix demain|demain le cours)\b/.test(folded) || (/\b(bitcoin|crypto|bourse)\b/.test(folded) && /\b(demain|futur|sera)\b/.test(folded))) {
      return {
        text: "Je ne peux pas prédire un cours exact, et je ne vais pas inventer un chiffre. Un prix futur reste incertain.\n\nPour un cours actuel, active la recherche web. Pour le fonctionnement, je peux expliquer Bitcoin sans donner de prévision.",
        subject: "prédiction",
        intent: "generic",
        confidence: 0.8,
      };
    }

    if (/\b(maire|president|premier ministre|population|actualite|news|dernieres nouvelles)\b/.test(folded) && /\b(lyon|paris|marseille|france|aujourd|maintenant|actuel|recherche)\b/.test(folded)) {
      return {
        text: "Pour une info actuelle sur **" + raw.replace(/[?!.]+$/, "") + "**, je n'ai pas de source à jour hors ligne.\n\nActive **Rechercher sur le web**, ou charge le modèle Hexa 1 · 4B. Je ne vais pas inventer un nom ou un chiffre.",
        subject: "actualité",
        intent: "generic",
        confidence: 0.7,
      };
    }

    var wp = R().wordProblem(raw);
    if (wp) return { text: wp.text, subject: "problème", intent: "reason", confidence: 0.86 };

    if (intent.name === "follow") {
      if (/pourquoi/.test(folded)) {
        var why = R().whyAnswer(mem.lastSubject, kbHit || K().lookup(mem.lastSubject || ""));
        return { text: why, subject: mem.lastSubject, intent: "reason", confidence: 0.75 };
      }
      if (kbHit) {
        return { text: K().render(kbHit.card), subject: kbHit.card.title, intent: "explain", confidence: kbHit.confidence };
      }
      if (mem.lastSubject) {
        return {
          text: "On était sur **" + mem.lastSubject + "**.\n\nTu veux que j'approfondisse, que je donne un exemple, ou qu'on passe à l'action ?",
          subject: mem.lastSubject,
          intent: "follow",
          confidence: 0.7,
        };
      }
    }

    if (/^pourquoi\b/.test(folded)) {
      var whyHit = kbHit || K().lookup(mem.lastSubject || raw);
      if (whyHit) {
        return { text: R().whyAnswer(whyHit.card.title, whyHit), subject: whyHit.card.title, intent: "reason", confidence: 0.8 };
      }
    }

    if (intent.name === "app") {
      var sc = S().scaffoldApp(folded);
      mem.prefs = mem.prefs || {};
      return {
        text:
          "Voici une base pour **" + sc.title + "** (" + sc.stack + ").\n\n```html\n" + sc.code + "\n```\n\n" +
          "Tu peux la coller dans un fichier `.html` et l'ouvrir. On ajoute ensuite une feature ?",
        subject: sc.title,
        intent: "app",
        confidence: 0.88,
      };
    }

    if (intent.name === "algo") {
      var a = S().algoPack(folded);
      return {
        text: "**" + a.title + "**\n\n```python\n" + a.code + "\n```\n\n" + a.note + "\n\nTu veux des tests, ou une variante ?",
        subject: a.title,
        intent: "algo",
        confidence: 0.86,
      };
    }

    if (intent.name === "code" || (lang && intent.name === "generic")) {
      var useLang = lang || "javascript";
      var snippet = S().codeSnippet(useLang, folded);
      return {
        text:
          "Un point de départ en **" + labels(useLang) + "** :\n\n```" + (useLang === "html" ? "html" : useLang) + "\n" + snippet + "\n```\n\n" +
          "Dis-moi le comportement exact et un cas limite, j'ajuste.",
        subject: useLang,
        intent: "code",
        confidence: 0.8,
      };
    }

    if (intent.name === "plan") {
      var topic = raw.replace(/^.*\b(pour|de|d')\s+/i, "").slice(0, 80);
      return {
        text: R().deepSolve(raw, folded, mem, kbHit) + "\n\n**Plan cadre**\n" + S().buildPlan(topic),
        subject: topic || "plan",
        intent: "plan",
        confidence: 0.8,
      };
    }

    if (intent.name === "text" || /reformul/.test(folded)) {
      return { text: S().textHelp(folded), subject: "rédaction", intent: "text", confidence: 0.8 };
    }

    if (intent.name === "ideas") {
      return {
        text: "Quelques pistes :\n1. Une micro-app offline\n2. Un problème à découper ensemble\n3. Un concept à maîtriser en 10 minutes\n4. Un plan de semaine réaliste\n5. Un débat, je prends l'autre côté\n\nTu prends lequel ?",
        subject: "idées",
        intent: "ideas",
        confidence: 0.8,
      };
    }

    if (intent.name === "debug") {
      return {
        text:
          "Pour debugger proprement :\n1. Isoler le message d'erreur\n2. Réduire au plus petit extrait qui reproduit\n3. Classer les hypothèses : null, async, types, permissions\n\nColle **l'erreur + le bout de code**. Je commence par la cause la plus probable.",
        subject: "debug",
        intent: "debug",
        confidence: 0.84,
      };
    }

    if (intent.name === "archi") {
      return { text: S().archiAdvice(mem.lastSubject) , subject: "architecture", intent: "archi", confidence: 0.8 };
    }

    if (intent.name === "learn") {
      return { text: S().learnPath(folded), subject: "apprentissage", intent: "learn", confidence: 0.8 };
    }

    if (intent.name === "compare" || intent.name === "opinion" || /html/.test(folded) && /python/.test(folded)) {
      var c = S().compareThings(folded);
      if (c) return { text: c, subject: "comparaison", intent: "compare", confidence: 0.86 };
      if (intent.name === "compare") {
        return { text: "Dis-moi les 2 éléments à comparer, et ton critère (vitesse, simplicité, budget…).", subject: "comparaison", intent: "compare", confidence: 0.6 };
      }
    }

    if (kbHit && intent.name !== "chat" && intent.name !== "greet") {
      var body = K().render(kbHit.card, intent.name === "explain" ? "full" : "full");
      if (mem.userName && mem.turn <= 3) body = mem.userName + ", " + body.charAt(0).toLowerCase() + body.slice(1);
      return { text: body, subject: kbHit.card.title, intent: "explain", confidence: kbHit.confidence };
    }

    if (intent.name === "explain") {
      var topic2 = raw.replace(/^(explique[- ]moi|explique|c'est quoi|cest quoi|définition de|comment ça marche)\s*/i, "").trim();
      var hit2 = K().lookup(topic2 || raw);
      if (hit2) return { text: K().render(hit2.card), subject: hit2.card.title, intent: "explain", confidence: hit2.confidence };
      return {
        text: N().unknown(raw),
        subject: topic2 || "explication",
        intent: "explain",
        confidence: 0.45,
      };
    }

    if (intent.name === "reason" || intent.name === "opinion" || raw.length > 140) {
      return { text: R().deepSolve(raw, folded, mem, kbHit), subject: mem.lastSubject || "raisonnement", intent: "reason", confidence: 0.72 };
    }

    if (intent.name === "chat" || intent.name === "mood") {
      var again = chatSmalltalk(raw, folded, mem);
      if (again) return { text: again, subject: mem.lastSubject, intent: "chat", confidence: 0.75 };
    }

    if (intent.confidence < 0.5) {
      var hint = mem.lastSubject ? " On parlait de **" + mem.lastSubject + "** — c'est toujours ça ?" : "";
      return { text: N().unknown(raw) + hint, subject: mem.lastSubject, intent: "generic", confidence: intent.confidence };
    }

    return {
      text: N().unknown(raw),
      subject: mem.lastSubject,
      intent: intent.name,
      confidence: intent.confidence,
    };
  }

  function reply(userText, history, memory) {
    var raw = String(userText || "").trim();
    var mem = M().ensure(memory);
    if ((!mem.facts || !mem.facts.length) && history && history.length) {
      var rebuilt = M().rebuildFromHistory(history.filter(function (m) { return m.content !== raw; }));
      mem.userName = mem.userName || rebuilt.userName;
      mem.facts = mem.facts.length ? mem.facts : rebuilt.facts;
      mem.prefs = mem.prefs && mem.prefs.lang ? mem.prefs : rebuilt.prefs;
    }
    M().ingest(mem, raw);

    if (!raw) {
      return { text: "Je n'ai rien reçu. Écris ta question.", memory: mem, intent: "generic", confidence: 0.2, version: VERSION };
    }

    var resolved = M().resolve(mem, raw);
    var intent = I().detect(resolved.text, mem);
    if (resolved.followup && intent.name === "generic") intent.name = "follow";

    var earlyMath = S().tryMath(intent.folded) || S().tryMath(raw.toLowerCase());
    if (earlyMath && (intent.name === "math" || /\d+\s*[\+\-\*\/x×%]\s*\d+/.test(raw) || /\d+\s*%/.test(raw))) {
      var mathText = earlyMath;
      M().afterReply(mem, "math", "calcul", mathText);
      return { text: mathText, memory: mem, intent: "math", confidence: 0.9, version: VERSION };
    }
    var earlyWp = R().wordProblem(raw);
    if (earlyWp) {
      M().afterReply(mem, "reason", "problème", earlyWp.text);
      return { text: earlyWp.text, memory: mem, intent: "reason", confidence: 0.86, version: VERSION };
    }

    var parts = R().splitMulti(resolved.text);
    var result;
    if (parts.length > 1 && raw.length < 200) {
      var chunks = [];
      var last = null;
      parts.forEach(function (p) {
        var it = I().detect(p, mem);
        last = answerOne(p, it, mem, history);
        chunks.push(last.text);
      });
      result = {
        text: chunks.join("\n\n"),
        subject: last && last.subject,
        intent: "reason",
        confidence: 0.74,
      };
    } else {
      result = answerOne(resolved.text, intent, mem, history);
    }

    var text = N().soften(result.text);
    if (root.HexaFrench) text = root.HexaFrench.polish(text);
    if (result.confidence < 0.5 && result.intent === "generic") {
      text = N().unknown(raw);
    }

    M().afterReply(mem, result.intent, result.subject, text);
    return {
      text: text,
      memory: mem,
      intent: result.intent,
      confidence: result.confidence,
      version: VERSION,
    };
  }

  function createSession() {
    return { memory: M().empty() };
  }

  root.HexaEngine = {
    VERSION: VERSION,
    NAME: NAME,
    reply: reply,
    createSession: createSession,
    kbSize: function () { return K().size(); },
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
