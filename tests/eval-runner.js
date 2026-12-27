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

function scoreCase(item, text) {
  const low = String(text || "").toLowerCase();
  const misses = [];
  if (item.expectAny && !item.expectAny.some((s) => low.includes(String(s).toLowerCase()))) {
    misses.push("missing one of: " + item.expectAny.join(" | "));
  }
  if (item.rejectAny) {
    for (const s of item.rejectAny) {
      if (low.includes(String(s).toLowerCase())) misses.push("rejected phrase: " + s);
    }
  }
  if (!text || text.trim().length < 8) misses.push("too short");
  return misses;
}

function main() {
  const label = process.argv[2] || "run";
  const outPath = process.argv[3] || path.join(__dirname, "eval-" + label + ".json");
  const cases = JSON.parse(fs.readFileSync(path.join(__dirname, "eval-prompts.json"), "utf8"));
  const ctx = loadEngine();
  const results = [];
  let pass = 0;
  for (const item of cases) {
    const reply = converse(ctx, item.turns);
    const misses = scoreCase(item, reply && reply.text);
    const ok = misses.length === 0;
    if (ok) pass += 1;
    results.push({
      id: item.id,
      ok,
      intent: reply && reply.intent,
      confidence: reply && reply.confidence,
      text: reply && reply.text,
      misses,
      needsWeb: !!item.needsWeb,
    });
    console.log((ok ? "OK  " : "FAIL") + " " + item.id);
  }
  const summary = {
    label,
    version: ctx.HexaEngine.VERSION,
    total: cases.length,
    pass,
    fail: cases.length - pass,
    results,
  };
  fs.writeFileSync(outPath, JSON.stringify(summary, null, 2));
  console.log("\n" + pass + "/" + cases.length + " passed → " + outPath);
  if (pass < cases.length) process.exitCode = 0;
}

main();
