#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..", "app", "src", "main", "assets", "www", "hexa");
const FILES = [
  "util.js",
  "memory.js",
  "kb-data.js",
  "kb.js",
  "intent.js",
  "natural.js",
  "reason.js",
  "skills.js",
  "prompt.js",
  "search.js",
  "french.js",
  "engine.js",
];

function loadEngine() {
  const ctx = { console, globalThis: {} };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const file of FILES) {
    const code = fs.readFileSync(path.join(ROOT, file), "utf8");
    vm.runInContext(code, ctx, { filename: file });
  }
  if (!ctx.HexaEngine) throw new Error("HexaEngine missing");
  return ctx;
}

function converse(ctx, turns) {
  const history = [];
  let memory = ctx.HexaMemory.empty();
  const replies = [];
  for (const user of turns) {
    history.push({ role: "user", content: user });
    const result = ctx.HexaEngine.reply(user, history, memory);
    memory = result.memory;
    history.push({ role: "assistant", content: result.text });
    replies.push(result);
  }
  return { history, memory, replies };
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function includesAny(text, needles) {
  const t = String(text).toLowerCase();
  return needles.some((n) => t.includes(String(n).toLowerCase()));
}

function run() {
  const ctx = loadEngine();
  const failures = [];
  const log = [];

  function check(name, fn) {
    try {
      fn();
      log.push("OK  " + name);
    } catch (err) {
      failures.push(name + " — " + err.message);
      log.push("FAIL " + name + " — " + err.message);
    }
  }

  check("version 8.2", () => {
    assert(ctx.HexaEngine.VERSION === "8.2", "version " + ctx.HexaEngine.VERSION);
  });

  check("KB expanded", () => {
    const n = ctx.HexaEngine.kbSize();
    assert(n >= 140, "KB size " + n);
  });

  check("greeting", () => {
    const { replies } = converse(ctx, ["salut"]);
    assert(replies[0].intent === "greet", "intent " + replies[0].intent);
    assert(replies[0].text.length > 8, "empty greet");
    assert(!/Je comprends :/.test(replies[0].text), "mechanical echo");
  });

  check("memory name + recall", () => {
    const { replies, memory } = converse(ctx, [
      "Je m'appelle Léa et je code en Python",
      "Tu te souviens de mon nom ?",
    ]);
    assert(memory.userName && /léa|lea/i.test(memory.userName), "name not stored: " + memory.userName);
    assert(/léa|lea/i.test(replies[1].text), "recall failed: " + replies[1].text);
  });

  check("KB photosynthesis", () => {
    const { replies } = converse(ctx, ["C'est quoi la photosynthèse ?"]);
    assert(includesAny(replies[0].text, ["photosynth", "chlorophylle", "glucose", "lumière", "lumiere"]), replies[0].text);
  });

  check("typo + variant", () => {
    const { replies } = converse(ctx, ["explike moi la fotosynthese"]);
    assert(includesAny(replies[0].text, ["photosynth", "chlorophylle", "glucose", "lumière", "lumiere", "plante"]), replies[0].text);
  });

  check("follow-up pronoun", () => {
    const { replies } = converse(ctx, [
      "Parle-moi de la photosynthèse",
      "Et où ça se passe ?",
    ]);
    assert(includesAny(replies[1].text, ["chloroplaste", "feuille", "photosynth", "plante", "où", "ou "]), replies[1].text);
  });

  check("math", () => {
    const { replies } = converse(ctx, ["calcule 12*8"]);
    assert(includesAny(replies[0].text, ["96"]), replies[0].text);
  });

  check("word problem steps", () => {
    const { replies } = converse(ctx, ["J'ai 12 billes, j'en donne 5, puis j'en achète 4. Combien j'en ai ?"]);
    assert(includesAny(replies[0].text, ["11"]), replies[0].text);
    assert(includesAny(replies[0].text, ["1.", "raisonnement", "départ", "depart", "retire"]), replies[0].text);
  });

  check("capital of France", () => {
    const { replies } = converse(ctx, ["Quelle est la capitale de la France ?"]);
    assert(includesAny(replies[0].text, ["paris"]), replies[0].text);
  });

  check("capital of Switzerland is not Paris", () => {
    const { replies } = converse(ctx, ["Quelle est la capitale de la Suisse ?"]);
    assert(includesAny(replies[0].text, ["berne"]), replies[0].text);
    assert(!/paris/i.test(replies[0].text), replies[0].text);
  });

  check("introduction is acknowledged", () => {
    const { replies } = converse(ctx, ["Je m'appelle Léa"]);
    assert(/léa/i.test(replies[0].text), replies[0].text);
    assert(!/fiche précise/.test(replies[0].text), replies[0].text);
  });

  check("todo app skill", () => {
    const { replies } = converse(ctx, ["crée une todo offline"]);
    assert(includesAny(replies[0].text, ["todo", "<!doctype html", "localstorage"]), replies[0].text);
  });

  check("python file organize skill", () => {
    const { replies } = converse(ctx, ["code · python · organiser des fichiers par extension"]);
    assert(includesAny(replies[0].text, ["python", "path", "suffix", "organis"]), replies[0].text);
  });

  check("no mechanical fallback", () => {
    const { replies } = converse(ctx, ["xyzzy plugh foobar"]);
    assert(!/Je comprends :/.test(replies[0].text), replies[0].text);
    assert(!/Pick un numéro/.test(replies[0].text), replies[0].text);
  });

  check("native prompt has history and memory", () => {
    const { history, memory } = converse(ctx, [
      "Je m'appelle Nina",
      "C'est quoi une API ?",
    ]);
    const prompt = ctx.HexaPrompt.buildQwenPrompt({
      system: "Tu es Hexa 1.",
      memory,
      history,
      userText: "C'est quoi une API ?",
    });
    assert(prompt.includes("<|im_start|>system"), "missing chatml");
    assert(prompt.includes("Nina"), "memory missing from prompt");
    assert(prompt.includes("API") || prompt.includes("api"), "history missing");
    assert(prompt.includes("<|im_start|>assistant"), "assistant turn missing");
  });

  check("prefer local for math when native ready", () => {
    const local = ctx.HexaEngine.reply("12*8", [], null);
    assert(ctx.HexaPrompt.preferLocal(local), "math should stay local");
  });

  check("native failure detection", () => {
    assert(ctx.HexaPrompt.nativeFailed("[Hexa 1] Modèle non chargé."), "should fail");
    assert(ctx.HexaPrompt.nativeFailed(""), "empty should fail");
    assert(!ctx.HexaPrompt.nativeFailed("Bonjour, voici la réponse."), "valid should pass");
  });

  check("API messages include memory", () => {
    const { history, memory } = converse(ctx, ["Je m'appelle Sam"]);
    const msgs = ctx.HexaPrompt.enrichApiMessages({
      system: "sys",
      memory,
      history,
      userText: "Salut",
    });
    assert(msgs[0].role === "system", "system first");
    assert(/sam/i.test(msgs[0].content), msgs[0].content);
  });

  check("identity mentions Hexa 1", () => {
    const { replies } = converse(ctx, ["qui es-tu ?"]);
    assert(includesAny(replies[0].text, ["8.2", "hexa 1"]), replies[0].text);
  });

  check("search needed for current facts", () => {
    assert(ctx.HexaSearch.needsSearch("recherche la population de Lyon", "generic"), "should search");
    assert(!ctx.HexaSearch.needsSearch("salut", "greet"), "greet should not search");
    assert(!ctx.HexaSearch.needsSearch("12*8", "math"), "math should not search");
    assert(ctx.HexaSearch.cleanQuery("recherche la population de Lyon") === "la population de Lyon" || ctx.HexaSearch.cleanQuery("recherche Lyon").toLowerCase().includes("lyon"), "clean query");
  });

  check("prompt includes web sources", () => {
    const prompt = ctx.HexaPrompt.buildQwenPrompt({
      system: "Tu es Hexa 1.",
      memory: ctx.HexaMemory.empty(),
      history: [{ role: "user", content: "Qui est le président ?" }],
      userText: "Qui est le président ?",
      webContext: "Résultats web : 1. Exemple — snippet (https://fr.wikipedia.org/wiki/Exemple)",
    });
    assert(prompt.includes("Résultats web"), prompt.slice(0, 400));
    assert(prompt.includes("<|im_start|>system"), "chatml");
  });

  check("citation formatter", () => {
    const md = ctx.HexaSearch.formatCitations({
      sources: [{ title: "Lyon", url: "https://fr.wikipedia.org/wiki/Lyon", source: "Wikipedia" }],
    });
    assert(md.includes("Lyon") && md.includes("Sources"), md);
  });

  check("offline fallback path exists", () => {
    const r = ctx.HexaEngine.reply("bonjour", [], null);
    assert(r.text && r.text.length > 5, "no local reply");
  });

  console.log(log.join("\n"));
  console.log("\nKB cards:", ctx.HexaEngine.kbSize());
  if (failures.length) {
    console.error("\n" + failures.length + " failure(s)");
    process.exit(1);
  }
  console.log("\nAll checks passed.");
}

run();
