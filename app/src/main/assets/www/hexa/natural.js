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
    "Je ne sais pas répondre avec assez de certitude. Je préfère ne pas inventer.\n\nTu peux charger le modèle Hexa 1 · 4B, ou activer la recherche web si le sujet est factuel ou d'actualité.",
    "Là, je n'ai pas d'information fiable. Reformule le sujet, charge le modèle natif, ou lance une recherche web.",
    "Je ne suis pas sûr. Sans fiche locale ni source, je m'arrête là plutôt que de combler les trous.",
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
