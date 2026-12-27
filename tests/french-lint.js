#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..", "app", "src", "main", "assets", "www", "hexa");
const FILES = [
  "util.js", "memory.js", "kb-data.js", "kb.js", "intent.js", "natural.js",
  "reason.js", "skills.js", "prompt.js", "search.js", "french.js", "engine.js",
];

function loadEngine() {
  const ctx = { console, globalThis: {} };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const file of FILES) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), "utf8"), ctx, { filename: file });
  }
  return ctx;
}

function converse(ctx, turns) {
  const history = [];
  let memory = ctx.HexaMemory.empty();
  let last = null;
  for (const user of turns) {
    history.push({ role: "user", content: user });
    last = ctx.HexaEngine.reply(user, history, memory);
    memory = last.memory;
    history.push({ role: "assistant", content: last.text });
  }
  return last;
}

function main() {
  const cases = JSON.parse(fs.readFileSync(path.join(__dirname, "eval-prompts.json"), "utf8"));
  const ctx = loadEngine();
  const failures = [];
  for (const item of cases) {
    const reply = converse(ctx, item.turns);
    const errors = ctx.HexaFrench.lint(reply && reply.text);
    if (errors.length) {
      failures.push(item.id + " — " + errors.join(", ") + "\n" + String(reply.text || "").slice(0, 280));
    }
  }
  if (failures.length) {
    console.error(failures.join("\n\n"));
    console.error("\n" + failures.length + " réponse(s) avec une erreur de français.");
    process.exit(1);
  }
  console.log(cases.length + " réponses sans erreur de français détectée.");
}

main();
