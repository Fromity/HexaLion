(function (root) {
  "use strict";

  var U = root.HexaUtil;

  function empty() {
    return {
      userName: null,
      facts: [],
      entities: [],
      topics: [],
      lastIntent: null,
      lastSubject: null,
      lastAnswer: null,
      lastUser: null,
      prefs: { lang: null, level: null },
      usedClosings: [],
      turn: 0,
    };
  }

  function ensure(mem) {
    var m = mem && typeof mem === "object" ? mem : empty();
    m.facts = m.facts || [];
    m.entities = m.entities || [];
    m.topics = m.topics || [];
    m.prefs = m.prefs || { lang: null, level: null };
    m.usedClosings = m.usedClosings || [];
    m.turn = m.turn || 0;
    return m;
  }

  function addFact(mem, k, v) {
    v = U.collapse(v);
    if (!v) return;
    var id = k + ":" + U.fold(v);
    for (var i = 0; i < mem.facts.length; i++) {
      if (mem.facts[i].id === id) {
        mem.facts[i].turn = mem.turn;
        return;
      }
    }
    mem.facts.unshift({ id: id, k: k, v: v.slice(0, 140), turn: mem.turn });
    mem.facts = mem.facts.slice(0, 24);
  }

  function addEntity(mem, name, type) {
    name = U.collapse(name);
    if (!name || name.length < 2) return;
    var folded = U.fold(name);
    mem.entities = mem.entities.filter(function (e) {
      return U.fold(e.name) !== folded;
    });
    mem.entities.unshift({ name: name.slice(0, 60), type: type || "sujet", turn: mem.turn });
    mem.entities = mem.entities.slice(0, 16);
  }

  function pushTopic(mem, topic) {
    if (!topic) return;
    var t = U.clip(U.collapse(topic), 64);
    mem.topics = mem.topics.filter(function (x) {
      return U.fold(x) !== U.fold(t);
    });
    mem.topics.unshift(t);
    mem.topics = mem.topics.slice(0, 10);
    mem.lastSubject = t;
    addEntity(mem, t, "sujet");
  }

  function ingest(mem, raw) {
    mem = ensure(mem);
    mem.turn += 1;
    var t = U.expandSms(raw);
    var m;

    m = String(raw || "").match(/\b(?:je m'appelle|je mappelle|moi c'est|mon nom(?: est| c'est)?)\s+([A-Za-zÀ-ÿ' -]{2,30})/i);
    if (m) {
      mem.userName = m[1].replace(/[.,!?].*$/, "").trim();
      addFact(mem, "nom", mem.userName);
      addEntity(mem, mem.userName, "personne");
    }

    m = t.match(/\b(?:je suis|j'suis)\s+([^.,!?]{2,50})/i);
    if (m && !/^(en train|d'accord|la|le|un|une|pas)\b/i.test(m[1])) {
      addFact(mem, "identite", m[1].trim());
    }

    m = t.match(/\b(?:j'habite|je vis|je suis de|je viens de)\s+([^.,!?]{2,40})/i);
    if (m) addFact(mem, "lieu", m[1].trim());

    m = t.match(/\b(?:j'aime|j'adore|je prefere|je préfère)\s+([^.,!?]{2,50})/i);
    if (m) addFact(mem, "gout", m[1].trim());

    m = t.match(/\b(?:je deteste|je déteste|je n'aime pas)\s+([^.,!?]{2,50})/i);
    if (m) addFact(mem, "aversion", m[1].trim());

    m = t.match(/\b(?:je veux|je voudrais|je cherche|j'aimerais|je dois|mon but(?: est)?)\s+([^.,!?]{3,80})/i);
    if (m) addFact(mem, "but", m[1].trim());

    m = t.match(/\b(?:je code en|je programme en|j'utilise)\s+([A-Za-z+#.]{2,20})/i);
    if (m) {
      mem.prefs.lang = m[1];
      addFact(mem, "tech", m[1]);
    }

    m = t.match(/\b(python|javascript|typescript|kotlin|android|react|java|sql|rust|go)\b/i);
    if (m) {
      mem.prefs.lang = mem.prefs.lang || m[1];
      addFact(mem, "tech", m[1]);
    }

    if (/\b(débutant|debutant|novice)\b/i.test(t)) mem.prefs.level = "débutant";
    if (/\b(intermédiaire|intermediaire)\b/i.test(t)) mem.prefs.level = "intermédiaire";
    if (/\b(avancé|avance|expert|pro)\b/i.test(t)) mem.prefs.level = "avancé";

    mem.lastUser = raw;
    return mem;
  }

  function rebuildFromHistory(history) {
    var mem = empty();
    (history || []).forEach(function (msg) {
      if (msg.role === "user") ingest(mem, msg.content || "");
      else if (msg.role === "assistant") mem.lastAnswer = msg.content || "";
    });
    return mem;
  }

  function isFollowup(text) {
    var t = U.fold(U.expandSms(text));
    if (t.length > 80) return false;
    return /^(et |donc |alors |pourquoi|comment ca|et ca|et lui|et elle|et eux|plus de details|detaille|continue|ensuite|vas[- ]y|ok et|et apres|et ensuite|ca veut dire|c'est[- ]a[- ]dire|explique encore|un exemple|exemple)\b/.test(t)
      || /^(pourquoi|comment|et alors|et donc)\s*\??$/.test(t)
      || /^(il|elle|ca|cela|celui[- ]la|celle[- ]la|ce truc|cette chose)\b/.test(t);
  }

  function resolve(mem, raw) {
    mem = ensure(mem);
    var text = raw;
    var subject = mem.lastSubject || (mem.entities[0] && mem.entities[0].name) || null;
    var follow = isFollowup(raw);
    if (follow && subject) {
      var folded = U.fold(raw);
      if (/^(pourquoi|comment)\s*\??$/.test(folded) || /^(pourquoi|comment)\b/.test(folded) && folded.split(/\s+/).length <= 3) {
        text = raw.replace(/\?+$/, "") + " " + subject + " ?";
      } else if (/\b(il|elle|ca|cela|ce truc|cette chose|celui-la|celle-la)\b/i.test(raw) && !U.hasPhrase(raw, subject)) {
        text = raw + " (" + subject + ")";
      } else if (/^(et |plus |detaille|continue|ensuite|un exemple)/.test(folded)) {
        text = raw + " — sujet: " + subject;
      }
    }
    return { text: text, followup: follow, subject: subject };
  }

  function recall(mem, query) {
    mem = ensure(mem);
    var q = U.fold(query);
    if (/\b(mon nom|comment je m'appelle|tu te souviens de mon nom|qui je suis)\b/.test(q) && mem.userName) {
      return "Tu m'as dit que tu t'appelles **" + mem.userName + "**.";
    }
    if (/\b(tu te souviens|tu te rappelles|qu'est-ce que tu sais de moi|ce que tu sais de moi|ma memoire)\b/.test(q)) {
      if (!mem.facts.length && !mem.userName) {
        return "Pour l'instant je n'ai pas encore de fait perso sur toi. Tu peux me dire ton prénom, ce que tu fais, ou ce que tu cherches.";
      }
      var lines = [];
      if (mem.userName) lines.push("• Prénom : " + mem.userName);
      mem.facts.slice(0, 8).forEach(function (f) {
        if (f.k === "nom") return;
        var label = { identite: "Profil", lieu: "Lieu", gout: "Tu aimes", aversion: "Tu n'aimes pas", but: "Objectif", tech: "Tech" }[f.k] || f.k;
        lines.push("• " + label + " : " + f.v);
      });
      return "Voici ce que je garde de notre fil :\n" + lines.join("\n");
    }
    return null;
  }

  function summary(mem) {
    mem = ensure(mem);
    var bits = [];
    if (mem.userName) bits.push("L'utilisateur s'appelle " + mem.userName + ".");
    mem.facts.slice(0, 8).forEach(function (f) {
      bits.push(f.k + ": " + f.v);
    });
    if (mem.lastSubject) bits.push("Sujet en cours: " + mem.lastSubject);
    if (mem.prefs.lang) bits.push("Langage: " + mem.prefs.lang);
    if (mem.prefs.level) bits.push("Niveau: " + mem.prefs.level);
    return bits.join(" ");
  }

  function afterReply(mem, intent, subject, answer) {
    mem.lastIntent = intent;
    if (subject) pushTopic(mem, subject);
    mem.lastAnswer = answer;
    return mem;
  }

  root.HexaMemory = {
    empty: empty,
    ensure: ensure,
    ingest: ingest,
    rebuildFromHistory: rebuildFromHistory,
    resolve: resolve,
    recall: recall,
    summary: summary,
    afterReply: afterReply,
    pushTopic: pushTopic,
    addFact: addFact,
    addEntity: addEntity,
    isFollowup: isFollowup,
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
