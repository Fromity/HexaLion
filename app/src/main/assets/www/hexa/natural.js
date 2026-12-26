(function (root) {
  "use strict";

  var U = root.HexaUtil;

  var GREET = [
    "Salut{name}. Je suis là — question, problème, ou juste envie de parler ?",
    "Hey{name}. Dis-moi ce qui t'occupe.",
    "Bonjour{name}. On commence par quoi ?",
    "Coucou{name}. Je t'écoute.",
  ];
  var THANKS = [
    "Avec plaisir.",
    "De rien.",
    "Quand tu veux.",
    "Content que ça aide.",
  ];
  var FAREWELL = [
    "À plus. Je reste dispo quand tu reviens.",
    "Bonne continuation. Reviens avec la suite si tu veux.",
    "Ciao. On reprendra le fil.",
  ];
  var ACK = [
    "Ok.",
    "D'accord.",
    "Je vois.",
    "Compris.",
  ];
  var UNKNOWN = [
    "Je n'ai pas encore de fiche précise là-dessus. Tu peux reformuler en une phrase, ou me donner le contexte ?",
    "Là je préfère ne pas inventer. Dis-m'en un peu plus : le but, et ce que tu as déjà essayé.",
    "Je ne suis pas sûr de viser juste. Tu veux une explication, un plan, ou un avis ?",
  ];
  var CLOSINGS = [
    "Tu veux que j'aille plus loin ?",
    "On creuse un point en particulier ?",
    "Dis-moi si tu veux un exemple.",
    "Je peux aussi te faire une version plus courte.",
    "Si tu as un cas concret, envoie-le.",
  ];

  function nameBit(mem) {
    return mem && mem.userName ? " " + mem.userName : "";
  }

  function greet(mem, seed) {
    return U.pick(GREET, seed).replace("{name}", nameBit(mem));
  }

  function thanks(seed) {
    return U.pick(THANKS, seed);
  }

  function farewell(seed) {
    return U.pick(FAREWELL, seed);
  }

  function ack(seed) {
    return U.pick(ACK, seed);
  }

  function unknown(seed) {
    return U.pick(UNKNOWN, seed);
  }

  function closing(mem, seed) {
    mem = mem || { usedClosings: [] };
    var pool = CLOSINGS.filter(function (c) {
      return (mem.usedClosings || []).indexOf(c) === -1;
    });
    if (!pool.length) pool = CLOSINGS.slice();
    var choice = U.pick(pool, seed + ":" + ((mem.turn || 0) + ""));
    mem.usedClosings = (mem.usedClosings || []).concat([choice]).slice(-3);
    return choice;
  }

  function withName(mem, text) {
    if (!mem || !mem.userName) return text;
    if (text.indexOf(mem.userName) !== -1) return text;
    if (mem.turn <= 2) return text;
    return text;
  }

  function soften(text) {
    return String(text || "")
      .replace(/\*\*Suite intelligente\*\*[\s\S]*$/m, "")
      .replace(/Je comprends : «[\s\S]*?»\n\n/g, "")
      .trim();
  }

  root.HexaNatural = {
    greet: greet,
    thanks: thanks,
    farewell: farewell,
    ack: ack,
    unknown: unknown,
    closing: closing,
    withName: withName,
    soften: soften,
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
