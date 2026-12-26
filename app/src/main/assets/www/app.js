(() => {
  const MODEL_NAME = "Hexa 1";
  const MODEL_VER = "6.5";
  const STORAGE_KEY = "hexalion_v2";

  const DEFAULT_SYSTEM = `Tu es Hexa 1, le chatbot d'HexaLion AI.
Tu discutes naturellement en français, tu es direct, utile, un peu cash.
Tu expliques clairement, tu poses des questions de suivi, tu codes quand on te le demande.
Tu n'inventes pas de faits douteux. Si tu n'es pas sûr, tu le dis.`;

  const $ = (sel) => document.querySelector(sel);
  const messagesEl = $("#messages");
  const welcomeEl = $("#welcome");
  const chatListEl = $("#chatList");
  const userInput = $("#userInput");
  const sendBtn = $("#sendBtn");
  const chatForm = $("#chatForm");
  const sidebar = $("#sidebar");
  const sidebarOverlay = $("#sidebarOverlay");
  const settingsModal = $("#settingsModal");
  const modelLabel = $("#modelLabel");
  const installBtn = $("#installBtn");

  let state = loadState();
  let currentId = state.chats[0]?.id || null;
  let streaming = false;
  let deferredPrompt = null;
  // Mémoire de session Hexa 1 (préférences détectées)
  let session = { lang: null, lastDomain: null, project: null, intent: null, mood: "neutre", topics: [], turns: 0 };
  let mlcEngine = null;
  let mlcLoading = false;
  let mlcReady = false;
  let mlcProgress = 0;
  let mlcError = null;

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    try {
      const legacy = localStorage.getItem("hexalion_v1");
      if (legacy) {
        const s = JSON.parse(legacy);
        s.settings = s.settings || {};
        s.settings.mode = s.settings.mode || "local";
        return s;
      }
    } catch (_) {}
    return {
      settings: {
        mode: "local",
        localModel: "Qwen2.5-0.5B-Instruct-q4f16_1-MLC",
        apiBase: "https://api.openai.com/v1",
        apiKey: "",
        model: "gpt-4o-mini",
        systemPrompt: DEFAULT_SYSTEM,
      },
      chats: [],
    };
  }

  function saveState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function currentChat() {
    return state.chats.find((c) => c.id === currentId) || null;
  }

  function ensureChat() {
    let chat = currentChat();
    if (!chat) {
      chat = { id: uid(), title: "Nouvelle discussion", messages: [], updatedAt: Date.now() };
      state.chats.unshift(chat);
      currentId = chat.id;
      saveState();
    }
    return chat;
  }

  function updateModelLabel() {
    const mode = state.settings.mode || "local";
    if (mode === "api" && state.settings.apiKey && state.settings.apiKey.trim()) {
      modelLabel.textContent = state.settings.model || "API cloud";
    } else if (mode === "ondevice") {
      if (mlcReady) modelLabel.textContent = "LLM on-device · prêt";
      else if (mlcLoading) modelLabel.textContent = "LLM · chargement " + Math.round(mlcProgress) + "%";
      else modelLabel.textContent = "LLM on-device · non chargé";
    } else {
      modelLabel.textContent = MODEL_NAME + " · v" + MODEL_VER;
    }
    const banner = document.getElementById("modelBanner");
    const title = document.getElementById("bannerTitle");
    const status = document.getElementById("bannerStatus");
    if (title && status) {
      if (mode === "ondevice") {
        if (mlcReady) {
          title.textContent = "LLM on-device prêt";
          status.textContent = "Inférence locale active. Hexa 1 reste en secours si besoin.";
        } else if (mlcLoading) {
          title.textContent = "Téléchargement du modèle…";
          status.textContent = Math.round(mlcProgress) + "% — garde l'écran allumé.";
        } else if (mlcError) {
          title.textContent = "Échec chargement LLM";
          status.textContent = mlcError + " — Hexa 1 reste dispo.";
        } else {
          title.textContent = "LLM on-device (millions de params)";
          status.textContent = "Premier download ~quelques centaines de Mo. WebGPU recommandé (Chrome).";
        }
      } else if (mode === "api") {
        title.textContent = "Mode API cloud";
        status.textContent = "Les réponses passent par ton endpoint configuré.";
      } else {
        title.textContent = "Hexa 1 · expert local";
        status.textContent = "Réponses instantanées offline. Passe en LLM on-device pour un vrai réseau de neurones.";
      }
    }
    const track = document.getElementById("progressTrack");
    const fill = document.getElementById("progressFill");
    if (track && fill) {
      if (mlcLoading) {
        track.classList.remove("hidden");
        fill.style.width = Math.max(2, Math.min(100, mlcProgress)) + "%";
      } else {
        track.classList.add("hidden");
      }
    }
  }

  function renderChatList() {
    chatListEl.innerHTML = "";
    if (!state.chats.length) {
      const empty = document.createElement("p");
      empty.style.cssText = "padding:12px;color:var(--text-muted);font-size:13px;";
      empty.textContent = "Aucune discussion.";
      chatListEl.appendChild(empty);
      return;
    }
    state.chats.forEach((chat) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chat-item" + (chat.id === currentId ? " active" : "");
      const title = document.createElement("span");
      title.textContent = chat.title || "Discussion";
      const del = document.createElement("button");
      del.type = "button";
      del.className = "del";
      del.title = "Supprimer";
      del.textContent = "×";
      del.addEventListener("click", (e) => {
        e.stopPropagation();
        deleteChat(chat.id);
      });
      btn.appendChild(title);
      btn.appendChild(del);
      btn.addEventListener("click", () => {
        currentId = chat.id;
        renderMessages();
        renderChatList();
        closeSidebar();
      });
      chatListEl.appendChild(btn);
    });
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function formatContent(text) {
    let html = escapeHtml(text);
    html = html.replace(/&lt;think&gt;([\s\S]*?)&lt;\/think&gt;/g, (_, body) => {
      const lines = body.trim().split(/\n/).map((l) => l.trim()).filter(Boolean).join("<br/>");
      return `<div class="think-block"><div class="think-label">Fil de pensée</div><div class="think-body">${lines}</div></div>`;
    });
    const blocks = [];
    html = html.replace(/```(\w*)\n?([\s\S]*?)```/g, (_, lang, code) => {
      const i = blocks.length;
      blocks.push(`<pre><code>${code.trim()}</code></pre>`);
      return `@@BLOCK${i}@@`;
    });
    html = html.replace(/`([^`]+)`/g, "<code>$1</code>");
    html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    html = html.replace(/\n/g, "<br/>");
    blocks.forEach((b, i) => { html = html.replace(`@@BLOCK${i}@@`, b); });
    return html;
  }


  function renderMessages() {
    const chat = currentChat();
    messagesEl.querySelectorAll(".msg").forEach((n) => n.remove());
    if (!chat || !chat.messages.length) {
      welcomeEl.classList.remove("hidden");
      return;
    }
    welcomeEl.classList.add("hidden");
    chat.messages.forEach((m) => messagesEl.appendChild(buildMessageEl(m.role, m.content)));
    scrollBottom();
  }

  function buildMessageEl(role, content, isTyping = false) {
    const row = document.createElement("div");
    row.className = `msg ${role}`;
    const avatar = document.createElement("div");
    avatar.className = "avatar";
    if (role === "user") {
      avatar.textContent = "Toi";
      avatar.style.fontSize = "10px";
    } else {
      const img = document.createElement("img");
      img.src = "icon.svg";
      img.alt = "H1";
      avatar.appendChild(img);
    }
    const bubble = document.createElement("div");
    bubble.className = "bubble";
    if (isTyping) {
      bubble.innerHTML = `<div class="typing"><span></span><span></span><span></span></div>`;
    } else {
      bubble.innerHTML = formatContent(content);
    }
    row.appendChild(avatar);
    row.appendChild(bubble);
    return row;
  }

  function scrollBottom() {
    requestAnimationFrame(() => {
      messagesEl.scrollTop = messagesEl.scrollHeight;
    });
  }

  function autoResize() {
    userInput.style.height = "auto";
    userInput.style.height = Math.min(userInput.scrollHeight, 140) + "px";
    sendBtn.disabled = !userInput.value.trim() || streaming;
  }


  // ═══════════════════════════════════════════════════════════
  // HEXA 1 — moteur local v2.0 (boost intelligence)
  // ═══════════════════════════════════════════════════════════

  function detectLang(t) {
    const rules = [
      ["python", /\b(python|django|flask|fastapi|pandas|pytorch|pip)\b/],
      ["typescript", /\b(typescript|\.tsx?\b)\b/],
      ["javascript", /\b(javascript|js\b|node|react|vue|next|npm)\b/],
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
    for (const [lang, re] of rules) if (re.test(t)) return lang;
    return session.lang || null;
  }

  function scoreIntent(t) {
    const tests = [
      ["greet", /^(salut|hello|hey|bonjour|coucou|yo|wesh|slt)\b/],
      ["identity", /qui es[- ]tu|c'?est quoi hexa|présente[- ]toi|ton nom|quelle version/],
      ["help", /^(aide|help|menu|commandes?)\b|que peux[- ]tu|capacités/],
      ["app", /\b(crée|creer|fais[- ]moi|build|construire|génère|genere).*\b(app|application|site|page|jeu|todo|chat|bot|timer|quiz|notes)\b|\b(todo app|chat app|clicker|pomodoro)\b/],
      ["explain", /^(explique|c'?est quoi|définition|comment ça marche)\b|\bexplique[- ]moi\b/],
      ["plan", /\b(plan|roadmap|organise|organiser|étapes|mvp|lancer un projet)\b/],
      ["text", /\b(rédige|écrire|écris|mail|email|message|lettre|post|caption|reformule|cv|lettre de motivation)\b/],
      ["ideas", /\b(idée|idee|brainstorm|inspiration|que faire comme projet)\b/],
      ["debug", /\b(erreur|error|exception|crash|bug|marche pas|undefined|nullpointer|stack trace)\b/],
      ["algo", /\b(algo|algorithme|tri|sort|binary search|fibonacci|récursiv|complexité|big o|leetcode)\b/],
      ["math", /\b(calcule|calcul|équation|math|pourcentage|moyenne|racine)\b|\d+\s*[\+\-\*\/x×]\s*\d+/],
      ["archi", /\b(architecture|clean code|solid|design pattern|mvc|structure projet)\b/],
      ["learn", /\b(apprendre|cours|leçon|lecon|étudier|revision|révision|tutoriel|tuto)\b/],
      ["compare", /\b(différence|vs\b|versus|comparer|lequel choisir)\b/],
      ["code", /\b(code|script|fonction|programme|développ|develop|snippet|class|méthode|api)\b/],
      ["reason", /\b(pourquoi|comment faire pour|aide[- ]moi à|réfléch|raisonn|stratég|décide|choix|dilemme|problème|probleme|analyse|step by step|étape par étape)\b/],
      ["chat", /^(ça va|sa va|comment tu|quoi de neuf|on parle|discutons|je m'ennuie|raconte|t'en penses|tu penses|selon toi|et toi)\b|\b(lol|mdr|ptdr|haha)\b/],
      ["opinion", /\b(avis|opinion|t'en penses|tu trouves|selon toi|plutôt|mieux|prefer|préfère)\b/],
      ["follow", /^(oui|ok|go|continue|vas[- ]y|plus|détaille|detaille|améliore|ameliore|v2|ensuite)\b/],
    ];
    let best = "generic", bestScore = 0;
    for (const [name, re] of tests) {
      if (re.test(t)) {
        const score = (t.match(re) || [""])[0].length + (name === "app" ? 5 : 0);
        if (score >= bestScore) {
          best = name;
          bestScore = score;
        }
      }
    }
    // language mention boosts code
    if (best === "generic" && detectLang(t)) best = "code";
    return best;
  }

  function ctxSummary(history) {
    const recent = history.filter((m) => m.role === "user").slice(-3);
    return recent.map((m) => m.content.slice(0, 100)).join(" | ");
  }

  function tryMath(t) {
    const m = t.replace(/,/g, ".").match(/(-?\d+(?:\.\d+)?)\s*([\+\-\*\/x×])\s*(-?\d+(?:\.\d+)?)/);
    if (!m) {
      if (/pourcentage|%\b/.test(t)) {
        const p = t.match(/(\d+(?:\.\d+)?)\s*%\s*(?:de|of)?\s*(\d+(?:\.\d+)?)/i);
        if (p) {
          const r = (parseFloat(p[1]) / 100) * parseFloat(p[2]);
          return `**${p[1]}% de ${p[2]}** = **${Number(r.toFixed(6))}**`;
        }
      }
      if (/moyenne/.test(t)) {
        const nums = t.match(/-?\d+(?:[.,]\d+)?/g);
        if (nums && nums.length >= 2) {
          const vals = nums.map((n) => parseFloat(n.replace(",", ".")));
          const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
          return `**Moyenne** de [${vals.join(", ")}] = **${Number(avg.toFixed(6))}**`;
        }
      }
      return null;
    }
    const a = parseFloat(m[1]), b = parseFloat(m[3]);
    const op = m[2].replace("x", "*").replace("×", "*");
    let r;
    if (op === "+") r = a + b;
    else if (op === "-") r = a - b;
    else if (op === "*") r = a * b;
    else if (op === "/") r = b === 0 ? "Division par zéro" : a / b;
    else return null;
    return `**Calcul**\n\`${a} ${op} ${b} = ${typeof r === "number" ? Number(r.toFixed(8)) : r}\``;
  }

  function algoPack(t) {
    if (/fibonacci/.test(t)) {
      return {
        title: "Fibonacci",
        code: `def fib(n: int) -> int:\n    if n < 2:\n        return n\n    a, b = 0, 1\n    for _ in range(2, n + 1):\n        a, b = b, a + b\n    return b\n\nprint([fib(i) for i in range(10)])`,
        note: "O(n) temps, O(1) mémoire — mieux que la récursion naïve.",
      };
    }
    if (/binary search|recherche dichotomique/.test(t)) {
      return {
        title: "Binary Search",
        code: `def binary_search(arr, target):\n    lo, hi = 0, len(arr) - 1\n    while lo <= hi:\n        mid = (lo + hi) // 2\n        if arr[mid] == target:\n            return mid\n        if arr[mid] < target:\n            lo = mid + 1\n        else:\n            hi = mid - 1\n    return -1\n\nprint(binary_search([1, 3, 5, 7, 9], 7))`,
        note: "Tableau **trié** obligatoire. Complexité O(log n).",
      };
    }
    if (/tri|sort|quicksort|mergesort/.test(t)) {
      return {
        title: "Quick-ish sort (Python)",
        code: `def quicksort(arr):\n    if len(arr) <= 1:\n        return arr\n    pivot = arr[len(arr) // 2]\n    left = [x for x in arr if x < pivot]\n    mid = [x for x in arr if x == pivot]\n    right = [x for x in arr if x > pivot]\n    return quicksort(left) + mid + quicksort(right)\n\nprint(quicksort([3, 1, 4, 1, 5, 9, 2]))`,
        note: "Moyenne O(n log n). Pour la prod: `sorted(arr)` ou Timsort.",
      };
    }
    if (/deux sommes|two sum/.test(t)) {
      return {
        title: "Two Sum",
        code: `def two_sum(nums, target):\n    seen = {}\n    for i, n in enumerate(nums):\n        need = target - n\n        if need in seen:\n            return [seen[need], i]\n        seen[n] = i\n    return []\n\nprint(two_sum([2, 7, 11, 15], 9))`,
        note: "Hash map → O(n) au lieu de O(n²).",
      };
    }
    return {
      title: "Pattern algo solide",
      code: `def solve(data):\n    \"\"\"Template: clarifier → structure → boucle → résultat.\"\"\"\n    if not data:\n        return None\n    best = data[0]\n    for x in data[1:]:\n        if x > best:\n            best = x\n    return best\n\nprint(solve([3, 1, 4, 1, 5]))`,
      note: "Dis l’énoncé exact (entrées/sorties), je code la solution ciblée.",
    };
  }

  function scaffoldApp(t) {
    if (/todo|tâche|task/.test(t)) {
      return {
        title: "Todo App",
        stack: "HTML + JS + localStorage",
        code: `<!DOCTYPE html>
<html lang="fr"><head>
<meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>Hexa Todo</title>
<style>
:root{--bg:#0b0b10;--card:#14141e;--a:#f5a524;--t:#f2f2f7;--m:#8b8ba0}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:system-ui;background:var(--bg);color:var(--t);min-height:100vh;padding:20px;max-width:480px;margin:0 auto}
h1{font-size:1.35rem;margin-bottom:14px}
.row{display:flex;gap:8px;margin-bottom:14px}
input{flex:1;padding:12px;border-radius:12px;border:1px solid #222;background:var(--card);color:var(--t);font-size:16px}
button{background:var(--a);color:#111;border:0;padding:12px 14px;border-radius:12px;font-weight:700}
li{list-style:none;padding:12px;background:var(--card);border-radius:12px;margin-bottom:8px;display:flex;justify-content:space-between;gap:8px;align-items:center}
li.done span{text-decoration:line-through;color:var(--m)}
.x{background:transparent;color:var(--m)}
.meta{font-size:12px;color:var(--m);margin-bottom:10px}
</style></head><body>
<h1>Hexa Todo</h1>
<p class="meta" id="meta"></p>
<div class="row"><input id="inp" placeholder="Nouvelle tâche…"/><button id="add">Ajouter</button></div>
<ul id="list"></ul>
<script>
const KEY="hexa_todo_v2";
let items=JSON.parse(localStorage.getItem(KEY)||"[]");
const list=document.getElementById("list"), inp=document.getElementById("inp"), meta=document.getElementById("meta");
function save(){localStorage.setItem(KEY,JSON.stringify(items));render()}
function render(){
  const left=items.filter(i=>!i.done).length;
  meta.textContent=items.length? left+" restantes · "+items.length+" total":"Aucune tâche";
  list.innerHTML=items.map((it,i)=>\`<li class="\${it.done?"done":""}"><span onclick="toggle(\${i})">\${it.text}</span><button class="x" onclick="del(\${i})">×</button></li>\`).join("");
}
function add(){const t=inp.value.trim();if(!t)return;items.unshift({text:t,done:false,ts:Date.now()});inp.value="";save()}
function toggle(i){items[i].done=!items[i].done;save()}
function del(i){items.splice(i,1);save()}
document.getElementById("add").onclick=add;
inp.onkeydown=e=>{if(e.key==="Enter")add()};
render();
</script></body></html>`,
      };
    }
    if (/pomodoro|timer|minuteur/.test(t)) {
      return {
        title: "Pomodoro Timer",
        stack: "HTML + JS",
        code: `<!DOCTYPE html>
<html lang="fr"><head>
<meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>Hexa Pomodoro</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#07070b;color:#f2f2f7;font-family:system-ui;text-align:center}
#t{font-size:4rem;font-weight:800;letter-spacing:2px}
button{margin:6px;padding:12px 18px;border:0;border-radius:14px;font-weight:700;background:#f5a524;color:#111}
.sec{background:#1a1a28;color:#f2f2f7}
</style></head><body>
<div>
  <div id="t">25:00</div>
  <p id="mode">Focus</p>
  <button id="start">Start</button>
  <button class="sec" id="reset">Reset</button>
</div>
<script>
let sec=25*60, timer=null, focus=true;
const el=document.getElementById("t"), mode=document.getElementById("mode");
function fmt(s){return String(Math.floor(s/60)).padStart(2,"0")+":"+String(s%60).padStart(2,"0")}
function tick(){if(sec<=0){clearInterval(timer);timer=null;focus=!focus;sec=focus?25*60:5*60;mode.textContent=focus?"Focus":"Pause";return}sec--;el.textContent=fmt(sec)}
document.getElementById("start").onclick=()=>{if(timer)return;timer=setInterval(tick,1000)};
document.getElementById("reset").onclick=()=>{clearInterval(timer);timer=null;focus=true;sec=25*60;mode.textContent="Focus";el.textContent=fmt(sec)};
el.textContent=fmt(sec);
</script></body></html>`,
      };
    }
    if (/notes|journal|markdown/.test(t)) {
      return {
        title: "Notes locales",
        stack: "HTML + localStorage",
        code: `<!DOCTYPE html>
<html lang="fr"><head>
<meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>Hexa Notes</title>
<style>
body{margin:0;background:#07070b;color:#f2f2f7;font-family:system-ui;padding:16px}
textarea{width:100%;min-height:60vh;background:#12121a;color:#f2f2f7;border:1px solid #222;border-radius:12px;padding:14px;font-size:16px;line-height:1.5}
.ok{color:#f5a524;font-size:13px;margin-top:8px}
</style></head><body>
<h1>Hexa Notes</h1>
<textarea id="n" placeholder="Écris ici…"></textarea>
<div class="ok" id="s">Auto-save</div>
<script>
const k="hexa_notes", n=document.getElementById("n"), s=document.getElementById("s");
n.value=localStorage.getItem(k)||"";
n.oninput=()=>{localStorage.setItem(k,n.value);s.textContent="Sauvé · "+new Date().toLocaleTimeString()};
</script></body></html>`,
      };
    }
    if (/chat|bot|message/.test(t)) {
      return {
        title: "Mini Chat UI",
        stack: "HTML + JS",
        code: `<!DOCTYPE html>
<html lang="fr"><head>
<meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>Hexa Chat</title>
<style>
body{margin:0;font-family:system-ui;background:#07070b;color:#f2f2f7;height:100vh;display:flex;flex-direction:column}
#log{flex:1;overflow:auto;padding:16px}
.b{max-width:80%;padding:10px 14px;border-radius:14px;margin:8px 0;line-height:1.4}
.me{background:#1a1a28;margin-left:auto}
.bot{background:#14141e;border:1px solid #222}
form{display:flex;gap:8px;padding:12px;border-top:1px solid #1f1f2e}
input{flex:1;padding:12px;border-radius:20px;border:1px solid #222;background:#0e0e15;color:#fff;font-size:16px}
button{border:0;background:#f5a524;color:#111;padding:12px 16px;border-radius:20px;font-weight:700}
</style></head><body>
<div id="log"></div>
<form id="f"><input id="i" placeholder="Message…"/><button>Envoyer</button></form>
<script>
const log=document.getElementById("log");
function add(text,cls){const d=document.createElement("div");d.className="b "+cls;d.textContent=text;log.appendChild(d);log.scrollTop=log.scrollHeight}
document.getElementById("f").onsubmit=e=>{
  e.preventDefault();
  const v=i.value.trim();if(!v)return;
  add(v,"me");i.value="";
  setTimeout(()=>add("Hexa 1 · reçu. Branche ta logique IA ici.","bot"),280);
};
</script></body></html>`,
      };
    }
    if (/quiz|qcm|flashcard/.test(t)) {
      return {
        title: "Quiz simple",
        stack: "HTML + JS",
        code: `<!DOCTYPE html>
<html lang="fr"><head>
<meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>Hexa Quiz</title>
<style>
body{font-family:system-ui;background:#07070b;color:#f2f2f7;padding:24px;max-width:480px;margin:0 auto}
button{display:block;width:100%;margin:8px 0;padding:14px;border-radius:12px;border:1px solid #333;background:#14141e;color:#f2f2f7;text-align:left}
#score{color:#f5a524}
</style></head><body>
<h1>Hexa Quiz</h1>
<p id="score">Score: 0</p>
<p id="q"></p>
<div id="opts"></div>
<script>
const data=[{q:"2+2 ?",a:["3","4","5"],c:1},{q:"HTML = ?",a:["Langage de style","Structure de page","Base de données"],c:1}];
let i=0,score=0;
const q=document.getElementById("q"), opts=document.getElementById("opts"), sc=document.getElementById("score");
function show(){
  if(i>=data.length){q.textContent="Terminé";opts.innerHTML="";return}
  const d=data[i];q.textContent=d.q;opts.innerHTML="";
  d.a.forEach((t,idx)=>{const b=document.createElement("button");b.textContent=t;b.onclick=()=>{if(idx===d.c)score++;sc.textContent="Score: "+score;i++;show()};opts.appendChild(b)});
}
show();
</script></body></html>`,
      };
    }
    return {
      title: "Starter Web App",
      stack: "HTML + CSS + JS",
      code: `<!DOCTYPE html>
<html lang="fr"><head>
<meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>Hexa App</title>
<style>
body{font-family:system-ui;margin:0;background:#07070b;color:#f2f2f7;padding:24px}
.card{background:#14141e;border:1px solid #222;border-radius:16px;padding:20px;max-width:420px}
button{background:#f5a524;border:0;padding:12px 18px;border-radius:12px;font-weight:700;color:#111}
</style></head><body>
<div class="card">
  <h1>Hexa App</h1>
  <p>Base propre. Remplace par ta feature.</p>
  <button onclick="this.textContent='Hexa 1 ✓'">Test</button>
</div>
</body></html>`,
    };
  }

  function codeSnippet(lang, intent) {
    const L = {
      python: {
        default: `from dataclasses import dataclass\n\n@dataclass\nclass Task:\n    title: str\n    done: bool = False\n\ndef main():\n    tasks = [Task("Ship Hexa 1"), Task("Build APK")]\n    for t in tasks:\n        print(("✓" if t.done else "·"), t.title)\n\nif __name__ == "__main__":\n    main()`,
        reverse: `def reverse_string(s: str) -> str:\n    return s[::-1]\n\nassert reverse_string("hexa") == "axeh"`,
        file: `from pathlib import Path\n\ndef organize(folder: str) -> dict:\n    root = Path(folder)\n    stats = {}\n    for f in root.iterdir():\n        if f.is_file() and f.suffix:\n            dest = root / f.suffix[1:].upper()\n            dest.mkdir(exist_ok=True)\n            f.rename(dest / f.name)\n            stats[dest.name] = stats.get(dest.name, 0) + 1\n    return stats`,
        api: `import json\nfrom urllib.request import urlopen, Request\n\ndef get_json(url: str) -> dict:\n    req = Request(url, headers={"User-Agent": "Hexa1/2.0"})\n    with urlopen(req, timeout=15) as r:\n        return json.loads(r.read().decode())`,
        class_: `class LRUCache:\n    def __init__(self, capacity: int):\n        self.cap = capacity\n        self.data = {}\n        self.order = []\n\n    def get(self, key):\n        if key not in self.data:\n            return None\n        self.order.remove(key)\n        self.order.append(key)\n        return self.data[key]\n\n    def put(self, key, value):\n        if key in self.data:\n            self.order.remove(key)\n        elif len(self.order) >= self.cap:\n            old = self.order.pop(0)\n            del self.data[old]\n        self.data[key] = value\n        self.order.append(key)`,
      },
      javascript: {
        default: `const hexa = {\n  pipeline: (...fns) => (input) => fns.reduce((v, fn) => fn(v), input),\n  debounce(fn, ms = 300) {\n    let t;\n    return (...args) => {\n      clearTimeout(t);\n      t = setTimeout(() => fn(...args), ms);\n    };\n  },\n};\n\nconst run = hexa.pipeline(\n  (s) => s.trim(),\n  (s) => s.toLowerCase(),\n  (s) => s.split(/\\s+/).filter(Boolean)\n);\nconsole.log(run("  Hexa  1  Engine "));`,
        reverse: `const reverse = (str) => [...str].reverse().join("");\nconsole.log(reverse("Hexa 1"));`,
        fetch: `async function getJson(url, opts = {}) {\n  const res = await fetch(url, opts);\n  if (!res.ok) throw new Error(\`HTTP \${res.status}\`);\n  return res.json();\n}`,
        react: `export default function Card({ title, children, onAction }) {\n  return (\n    <section className="card">\n      <h2>{title}</h2>\n      <div>{children}</div>\n      {onAction && <button type="button" onClick={onAction}>Action</button>}\n    </section>\n  );\n}`,
        storage: `const store = {\n  get(key, fallback = null) {\n    try {\n      const raw = localStorage.getItem(key);\n      return raw ? JSON.parse(raw) : fallback;\n    } catch {\n      return fallback;\n    }\n  },\n  set(key, value) {\n    localStorage.setItem(key, JSON.stringify(value));\n  },\n};`,
      },
      typescript: {
        default: `type Task = { id: string; title: string; done: boolean };\n\nexport function toggle(tasks: Task[], id: string): Task[] {\n  return tasks.map((t) => (t.id === id ? { ...t, done: !t.done } : t));\n}\n\nexport function activeCount(tasks: Task[]): number {\n  return tasks.filter((t) => !t.done).length;\n}`,
      },
      kotlin: {
        default: `data class Task(val title: String, var done: Boolean = false)\n\nfun main() {\n    val tasks = listOf(Task("Hexa 1"), Task("Ship APK"))\n    tasks.forEach { println("\${if (it.done) "✓" else "·"} \${it.title}") }\n}`,
      },
      java: {
        default: `import java.util.*;\n\npublic class Main {\n  public static void main(String[] args) {\n    List<String> items = Arrays.asList("hexa", "lion", "ai");\n    items.stream().map(String::toUpperCase).forEach(System.out::println);\n  }\n}`,
      },
      html: {
        default: `<!DOCTYPE html>\n<html lang="fr">\n<head>\n  <meta charset="UTF-8" />\n  <meta name="viewport" content="width=device-width, initial-scale=1" />\n  <title>Hexa</title>\n  <style>\n    body { font-family: system-ui; margin: 0; background: #07070b; color: #f2f2f7; padding: 24px; }\n    .btn { background: #f5a524; color: #111; border: 0; padding: 12px 18px; border-radius: 12px; font-weight: 700; }\n  </style>\n</head>\n<body>\n  <h1>Hexa 1</h1>\n  <button class="btn">Go</button>\n</body>\n</html>`,
      },
      sql: {
        default: `SELECT u.id, u.name, COUNT(o.id) AS orders\nFROM users u\nLEFT JOIN orders o ON o.user_id = u.id\nWHERE u.active = 1\nGROUP BY u.id, u.name\nHAVING COUNT(o.id) > 0\nORDER BY orders DESC\nLIMIT 20;`,
      },
      bash: {
        default: `#!/usr/bin/env bash\nset -euo pipefail\nROOT="\${1:-.}"\nfind "$ROOT" -type f -name "*.log" -mtime -1 -print0 |\n  while IFS= read -r -d "" f; do\n    echo "== $f =="; tail -n 15 "$f"\n  done`,
      },
      php: {
        default: `<?php\nfunction slugify(string $text): string {\n  $text = strtolower(trim($text));\n  $text = preg_replace('/[^a-z0-9]+/', '-', $text);\n  return trim($text, '-');\n}\necho slugify("Hexa 1 Engine");`,
      },
      go: {
        default: `package main\n\nimport "fmt"\n\nfunc reverse(s string) string {\n\tr := []rune(s)\n\tfor i, j := 0, len(r)-1; i < j; i, j = i+1, j-1 {\n\t\tr[i], r[j] = r[j], r[i]\n\t}\n\treturn string(r)\n}\n\nfunc main() {\n\tfmt.Println(reverse("Hexa1"))\n}`,
      },
      rust: {
        default: `fn reverse(s: &str) -> String {\n    s.chars().rev().collect()\n}\n\nfn main() {\n    println!("{}", reverse("Hexa1"));\n}`,
      },
      csharp: {
        default: `using System;\nusing System.Linq;\n\nclass Program {\n  static void Main() {\n    var items = new[] { "hexa", "lion", "ai" };\n    foreach (var x in items.Select(i => i.ToUpper()))\n      Console.WriteLine(x);\n  }\n}`,
      },
    };
    const pack = L[lang] || L.javascript;
    if (/invers|reverse|retourne/.test(intent)) return pack.reverse || pack.default;
    if (/fichier|file|organis/.test(intent)) return pack.file || pack.default;
    if (/api|fetch|http|requ[eê]te/.test(intent)) return pack.fetch || pack.api || pack.default;
    if (/react|composant/.test(intent)) return pack.react || pack.default;
    if (/storage|localstorage|cache|lru/.test(intent)) return pack.storage || pack.class_ || pack.default;
    if (/class|classe|objet|lru/.test(intent)) return pack.class_ || pack.default;
    if (/debounce/.test(intent)) return pack.default;
    return pack.default;
  }

  function buildPlan(topic) {
    return [
      `**Objectif** — ${topic || "clarifier en 1 phrase"}`,
      "**MVP (48h)** — plus petite version utile",
      "**Stack** — 1 langage, outils minimaux",
      "**Découpe**",
      "  1. Structure dossiers",
      "  2. Feature cœur",
      "  3. UI basique",
      "  4. Persistance",
      "  5. Test manuel",
      "**Risque** — trop de features → couper",
      "**Aujourd’hui** — étapes 1–2 seulement",
    ].join("\n");
  }

  function explainConcept(t) {
    const map = {
      api: ["API", "Contrat pour faire parler deux programmes.", "Tu commandes, le serveur répond (souvent JSON).", "`GET /users/1` → `{ \"name\": \"Alex\" }`"],
      git: ["Git", "Historique versionné de ton code.", "Sauvegardes nommées, retour arrière possible.", "`git commit -m \"fix\"`"],
      json: ["JSON", "Format texte pour données structurées.", "Objets `{ }` et listes `[ ]`.", '`{ "ok": true }`'],
      "local storage": ["localStorage", "Stockage clé/valeur dans le navigateur.", "Survit au refresh, ~5 Mo.", "`localStorage.setItem('k','v')`"],
      docker: ["Docker", "App + deps dans un conteneur.", "Même comportement dev/prod.", "`docker run -p 8080:80 nginx`"],
      rest: ["REST", "API HTTP orientée ressources.", "GET/POST/PUT/DELETE.", "`POST /orders`"],
      async: ["Async / await", "Gérer des opérations longues sans bloquer.", "Tu lances, tu attends le résultat plus tard.", "`const data = await fetch(url)`"],
      "machine learning": ["Machine Learning", "Apprendre des patterns depuis des données.", "Pas magique : maths + exemples → prédictions.", "Spam filter, reco, chatbots."],
      solid: ["SOLID", "5 principes de design orienté objet.", "Code plus maintenable et testable.", "S = Single Responsibility, etc."],
    };
    for (const [k, v] of Object.entries(map)) {
      if (t.includes(k)) {
        return `**${v[0]}**\n\n1. **Phrase** — ${v[1]}\n2. **Simple** — ${v[2]}\n3. **Exemple** — ${v[3]}\n\nTu veux un mini-lab ensuite ?`;
      }
    }
    return null;
  }

  function compareThings(t) {
    if (/react.*vue|vue.*react/.test(t)) {
      return `**React vs Vue**\n\n| | React | Vue |\n| Courbe | Plus de concepts | Plus douce |\n| Écosystème | Énorme | Très bon |\n| Emplois | Très fort | Fort selon région |\n| Style | JSX + liberté | Templates guidés |\n\n**Hexa 1 advice** : React si écosystème/emploi ; Vue si tu veux démarrer vite et clean.`;
    }
    if (/python.*js|js.*python|javascript.*python|python.*javascript/.test(t)) {
      return `**Python vs JavaScript**\n\n| | Python | JS |\n| Backend | Excellent | Node solide |\n| Frontend | Non | Standard |\n| Data / IA | Roi | Moyen |\n| Débutant | Très lisible | Partout (web) |\n\n**Advice** : web UI → JS ; data/IA/scripts → Python ; full-stack → les deux.`;
    }
    if (/sql.*nosql|nosql.*sql|mongodb.*postgres/.test(t)) {
      return `**SQL vs NoSQL**\n\n| | SQL (Postgres) | NoSQL (Mongo) |\n| Schéma | Strict | Flexible |\n| Relations | Fort | Faible |\n| Requêtes complexes | Excellent | Limité |\n\n**Advice** : données relationnelles → SQL ; documents variables / scale simple → NoSQL.`;
    }
    return null;
  }

  function learnPath(t) {
    if (/python/.test(t)) {
      return `**Parcours Python (30 jours)**\n\n**S1** bases : variables, if, boucles, fonctions\n**S2** listes/dicts, fichiers, erreurs\n**S3** modules, venv, petits scripts utiles\n**S4** projet : organisateur de fichiers ou todo CLI\n\n**Règle** : 45 min code / jour > 5 h le dimanche.\nDis ton niveau, j’adapte la semaine 1 en exercices.`;
    }
    if (/javascript|js\b|web/.test(t)) {
      return `**Parcours JS Web (30 jours)**\n\n**S1** JS base + DOM\n**S2** events, localStorage\n**S3** fetch + petite UI\n**S4** projet : todo ou notes offline\n\nEnsuite : React si tu veux aller pro.`;
    }
    if (/android|kotlin/.test(t)) {
      return `**Parcours Android / Kotlin**\n\n1. Kotlin bases\n2. Activity + layout XML/Compose\n3. Navigation simple\n4. Stockage local\n5. Mini-app (notes ou compteur)\n\nAndroid Studio obligatoire. Je peux te guider écran par écran.`;
    }
    return `**Méthode Hexa 1 pour apprendre**\n\n1. **Un objectif visible** (app, script)\n2. **1 concept / jour**\n3. **Reproduis sans regarder**\n4. **Mini projet dès J7**\n\nDis la techno, je te sors le plan 30 jours.`;
  }

  function archiAdvice(t) {
    return `**Architecture simple qui scale**\n\n\`\`\`\nsrc/\n  ui/          # écrans / composants\n  domain/      # règles métier pures\n  data/        # API, DB, storage\n  utils/\n\`\`\`\n\n**Règles Hexa 1**\n1. UI ne parle pas directement à l’API brute\n2. Une feature = un dossier quand ça grossit\n3. Noms explicites > commentaires longs\n4. Pas de god-file de 2000 lignes\n\nPour **${session.project || "ton projet"}** : commence UI + data séparés, domain plus tard.`;
  }

  function textHelp(t) {
    if (/cv|curriculum/.test(t)) {
      return `**CV — structure Hexa 1**\n\n1. **Titre** — poste visé (pas juste “CV”)\n2. **Accroche** — 2 lignes : force + objectif\n3. **Expériences** — impact chiffré (pas listes de tâches)\n4. **Compétences** — stack réelle\n5. **Projets** — 2 max, liens si possible\n\n**Formule bullet**\n> Action + contexte + résultat\n> “Réduit le temps de X de 30% en automatisant Y”\n\nEnvoie ton parcours brut, je le reformule.`;
    }
    if (/motivation|candidature/.test(t)) {
      return `**Lettre de motivation courte**\n\n1. Pourquoi **eux** (1 fait précis)\n2. Pourquoi **toi** (2 preuves)\n3. Disponibilité + call-to-action\n\nMax 200–250 mots. Colle : entreprise + poste + tes points forts.`;
    }
    return `**Copy efficace**\n\n1. Accroche (pourquoi)\n2. Fond (faits + demande)\n3. Close (prochaine étape)\n\n**Modèle**\n> Salut [Prénom],\n> Je te contacte pour [objectif]. Contexte : [preuve].\n> Tu serais dispo pour [action] ?\n\nEnvoie destinataire · ton · points clés.`;
  }

  function expertFrame(title, points, example, next) {
    return (
      "**" + title + "**\n\n" +
      points.map(function (p, i) { return (i + 1) + ". **" + p[0] + "** — " + p[1]; }).join("\n") +
      (example ? "\n\n**Exemple** — " + example : "") +
      (next ? "\n\n**Ensuite** — " + next : "")
    );
  }

  /** Base de connaissances Hexa 1 v3.5 — fiches expertes locales */
  const HEXA_KB = [
    // ===== SCIENCE =====
    { keys: ["photosynthèse", "photosynthese"], title: "Photosynthèse",
      points: [["Idée", "Conversion de la lumière en énergie chimique (glucose)."], ["Intrants", "CO₂ + H₂O + photons."], ["Lieu", "Chloroplastes ; pigment = chlorophylle."], ["Phases", "Claire (ATP/NADPH) et sombre (Calvin → sucre)."], ["Impact", "Base des chaînes alimentaires terrestres."]],
      example: "Sans photosynthèse, quasi aucune vie complexe telle qu'on la connaît.", next: "Cycle de Calvin ou bilan énergétique ?" },
    { keys: ["adn", "dna", "gène", "gene", "génome"], title: "ADN & gènes",
      points: [["Structure", "Double hélice ; bases A-T et C-G."], ["Gène", "Segment qui code souvent une protéine."], ["Expression", "Transcription (ARN) puis traduction (protéine)."], ["Réplication", "Semi-conservative avant division."], ["Mutation", "Changement de séquence — parfois neutre, parfois critique."]],
      example: "CRISPR permet d'éditer des séquences ciblées en labo.", next: "Mitose, protéine ou CRISPR ?" },
    { keys: ["gravité", "gravite", "newton", "pesanteur"], title: "Gravité",
      points: [["Newton", "F = G·m1·m2 / r²."], ["Effet", "Attraction entre masses."], ["Einstein", "La masse courbe l'espace-temps."], ["Orbite", "Chute libre perpétuelle autour d'un astre."], ["g", "≈ 9,81 m/s² à la surface terrestre."]],
      example: "L'ISS est en apesanteur apparente car en chute libre orbitale.", next: "Formules lycée ou relativité qualitative ?" },
    { keys: ["atome", "électron", "proton", "neutron"], title: "Atome",
      points: [["Noyau", "Protons (+) et neutrons (0)."], ["Électrons", "Charge − ; nuage autour du noyau."], ["Élément", "Défini par Z (nombre de protons)."], ["Isotope", "Même Z, neutrons différents."], ["Chimie", "Les électrons de valence expliquent les liaisons."]],
      example: "Carbone Z=6 → base de la chimie organique.", next: "Tableau périodique ou liaisons ?" },
    { keys: ["évolution", "darwin", "sélection naturelle"], title: "Évolution",
      points: [["Moteur", "Variation + hérédité + sélection."], ["Sélection", "Les traits favorables se répandent."], ["Espèce", "Critère classique : reproduction fertile."], ["Preuves", "Fossiles, anatomie, ADN."], ["Temps", "Longues échelles, parfois observable (bactéries)."]],
      example: "Résistance aux antibiotiques = évolution en direct.", next: "Spéciation ou génétique des populations ?" },
    { keys: ["énergie", "cinétique", "potentielle", "joule"], title: "Énergie (bases)",
      points: [["Idée", "Capacité à produire un travail."], ["Formes", "Cinétique, potentielle, thermique, chimique…"], ["Conservation", "Elle se transforme (système isolé)."], ["Puissance", "Énergie / temps (Watt)."], ["Unités", "Joule (J) ; kWh en pratique."]],
      example: "Monter un objet augmente son énergie potentielle.", next: "Thermo ou électricité ?" },
    { keys: ["cellule", "mitochondrie", "cytoplasme"], title: "Cellule",
      points: [["Unité", "Brique du vivant."], ["Prokaryote", "Sans noyau (bactéries)."], ["Eukaryote", "Noyau + organites."], ["Mitochondrie", "ATP via respiration."], ["Membrane", "Contrôle les échanges."]],
      example: "Muscle = beaucoup de mitochondries.", next: "Mitose ou respiration cellulaire ?" },
    { keys: ["relativity", "relativité", "einstein", "e=mc"], title: "Relativité (aperçu)",
      points: [["Restreinte", "c constant ; temps et espace relatifs à la vitesse."], ["E=mc²", "Masse et énergie liées."], ["Générale", "Gravité = courbure de l'espace-temps."], ["GPS", "Corrige les effets relativistes sinon erreurs."], ["Limite", "Ne remplace pas la quantique à l'échelle microscopique."]],
      example: "Horloges en orbite ne battent pas comme au sol.", next: "Dilatation du temps ou trous noirs (qualitatif) ?" },
    { keys: ["quantique", "photon", "qubit", "heisenberg"], title: "Quantique (bases)",
      points: [["Échelle", "Monde de l'infiniment petit."], ["Quantification", "Énergie en paquets (quanta)."], ["Dualité", "Onde et particule selon le contexte."], ["Incertitude", "On ne mesure pas tout avec une précision absolue simultanée."], ["Tech", "Lasers, semi-conducteurs, naissance de l'info quantique."]],
      example: "Un photon = quantum de lumière.", next: "Atome de Bohr ou qubits ?" },
    { keys: ["électricité", "courant", "voltage", "ohm", "ampère"], title: "Électricité de base",
      points: [["Tension", "“Pression” électrique (Volt)."], ["Courant", "Débit de charges (Ampère)."], ["Résistance", "Opposition au passage (Ohm)."], ["Loi d'Ohm", "U = R × I."], ["Puissance", "P = U × I."]],
      example: "Piles en série : tensions qui s'additionnent.", next: "Circuits série/parallèle ?" },
    { keys: ["eau", "h2o", "cycle de l'eau"], title: "Eau & cycle de l'eau",
      points: [["Molécule", "H₂O ; solvant universel du vivant."], ["États", "Solide, liquide, gaz."], ["Cycle", "Évaporation → condensation → précipitation → ruissellement."], ["Enjeu", "Accès, pollution, stress hydrique."], ["Corps", "Majorité de la masse corporelle."]],
      example: "La chaleur latente explique pourquoi la transpiration refroidit.", next: "Traitement de l'eau ou propriétés physiques ?" },
    { keys: ["immunité", "anticorps", "vaccin", "virus", "bactérie"], title: "Immunité & microbes",
      points: [["Bactérie", "Organisme vivant, souvent traité par antibiotiques."], ["Virus", "Besoin d'une cellule hôte pour se répliquer."], ["Immunité innée", "Réponse rapide, peu spécifique."], ["Adaptative", "Mémoire (anticorps, lymphocytes)."], ["Vaccin", "Entraîne le système sans maladie complète."]],
      example: "Un vaccin n'est pas un médicament curatif : c'est de la préparation.", next: "ARNm ou antibiotiques (résistance) ?" },
    { keys: ["cerveau", "neurone", "synapse"], title: "Cerveau & neurones",
      points: [["Neurone", "Cellule qui propage des signaux électriques/chimiques."], ["Synapse", "Zone de communication entre neurones."], ["Plasticité", "Les connexions se renforcent avec l'usage."], ["Zones", "Spécialisation relative (langage, moteur, vision…)."], ["Limite", "Simplifier le cerveau en “un bouton = une idée” est faux."]],
      example: "Apprendre = souvent reconfigurer des connexions, pas “remplir un disque”.", next: "Mémoire, sommeil et apprentissage ?" },
    { keys: ["big bang", "univers", "galaxie", "trou noir"], title: "Univers — repères",
      points: [["Big Bang", "Expansion à partir d'un état très dense/chaud."], ["Galaxies", "Amas d'étoiles, gaz, poussière, matière noire."], ["Trou noir", "Région si compact que la lumière ne s'échappe pas."], ["Âge", "Univers ≈ 13,8 milliards d'années (modèle standard)."], ["Observation", "On voit le passé : la lumière met du temps à arriver."]],
      example: "Regarder une galaxie lointaine = regarder des millions d'années en arrière.", next: "Expansion ou matière noire (intro) ?" },

    // ===== HISTORY =====
    { keys: ["révolution française", "1789", "bastille"], title: "Révolution française",
      points: [["Causes", "Crise fiscale, inégalités, Lumières."], ["1789", "États généraux, Bastille."], ["Déclaration", "Droits de l'homme et du citoyen."], ["Radicalisation", "République, Terreur."], ["Héritage", "Souveraineté nationale, droit moderne."]],
      example: "La Bastille devient symbole contre l'arbitraire.", next: "Chronologie ou Napoléon ?" },
    { keys: ["guerre mondiale", "ww2", "1945", "hitler", "seconde guerre"], title: "Seconde Guerre mondiale",
      points: [["Cadre", "1939–1945, conflit global."], ["Axes", "Allemagne, Italie, Japon."], ["Alliés", "UK, URSS, USA…"], ["Tournants", "Stalingrad, Midway, Normandie."], ["Fin", "1945 ; ONU ensuite."]],
      example: "Guerre totale : sociétés entières mobilisées.", next: "Front Europe ou Pacifique ?" },
    { keys: ["ww1", "première guerre", "1914", "1918"], title: "Première Guerre mondiale",
      points: [["Déclenchement", "1914, système d'alliances + étincelle de Sarajevo."], ["Caractère", "Guerre de tranchées, industrielle."], ["Coût", "Millions de morts, sociétés traumatisées."], ["Fin", "Armistice 1918, traités (Versailles)."], ["Suite", "Instabilités → contexte de la WW2."]],
      example: "Ce n'est pas “une guerre de plus” : c'est une rupture de bascule.", next: "Tranchées ou conséquences politiques ?" },
    { keys: ["empire romain", "rome antique", "jules césar", "césar"], title: "Rome antique",
      points: [["Phases", "Royauté → République → Empire."], ["Force", "Armée, droit, infrastructures."], ["Expansion", "Méditerranée = Mare Nostrum."], ["Crises", "Guerres civiles, frontières."], ["Héritage", "Droit, langue, urbanisme."]],
      example: "Les routes romaines structurent encore une partie de l'Europe.", next: "République ou chute de l'Occident ?" },
    { keys: ["moyen âge", "moyen age", "féodalité", "médiéval"], title: "Moyen Âge",
      points: [["Période", "≈ Ve–XVe s. en Europe."], ["Féodalité", "Vassalité et tenures."], ["Église", "Acteur politique et culturel."], ["Villes", "Renaissance urbaine progressive."], ["Fin", "États modernes, Grandes Découvertes."]],
      example: "Le château = pouvoir local, pas seulement un décor.", next: "Croisades ou peste noire ?" },
    { keys: ["lumières", "voltaires", "voltaire", "rousseau", "montesquieu"], title: "Lumières",
      points: [["Idée", "Raison, critique, progrès, liberté de penser."], ["Voltaire", "Tolérance, critique de l'intolérance."], ["Rousseau", "Contrat social, volonté générale."], ["Montesquieu", "Séparation des pouvoirs."], ["Impact", "Influence les révolutions politiques modernes."]],
      example: "“Oser savoir” : sortir de la tutelle intellectuelle.", next: "Un auteur en particulier ?" },
    { keys: ["guerre froide", "urss", "mur de berlin"], title: "Guerre froide",
      points: [["Cadre", "Rivalité USA–URSS après 1945."], ["Pas une guerre mondiale directe", "Mais crises, courses, guerres proxy."], ["Symboles", "Mur de Berlin, course à l'espace nucléaire."], ["Fin", "Fin des années 1980 / 1991 (dissolution URSS)."], ["Héritage", "Alliances, géopolitique encore structurante."]],
      example: "La dissuasion nucléaire a changé le calcul de la guerre.", next: "Crise de Cuba ou chute du Mur ?" },
    { keys: ["esclavage", "traite", "abolition"], title: "Esclavage & traites (repères)",
      points: [["Réalité", "Système de déshumanisation et d'exploitation."], ["Traite atlantique", "Commerce triangulaire, déportation massive."], ["Abolitions", "Processus longs, variables selon les pays."], ["Mémoire", "Enjeu historique et social contemporain."], ["Méthode", "Sources, chiffres, contextes — éviter les simplifications."]],
      example: "L'abolition légale ≠ fin immédiate des formes d'exploitation.", next: "Période ou région précise ?" },

    // ===== GEO / SOCIETY =====
    { keys: ["capitale", "paris"], title: "Paris — repères",
      points: [["Rôle", "Capitale politique et économique FR."], ["Site", "Bassin parisien, Seine."], ["Climat", "Océanique dégradé."], ["Aire", "Métropole dominante (IDF)."], ["Enjeux", "Logement, transport, centralisation."]],
      example: "L'IDF pèse une part majeure du PIB français.", next: "Autre capitale ?" },
    { keys: ["climat", "réchauffement", "effet de serre", "ges"], title: "Climat & effet de serre",
      points: [["Effet de serre", "Gaz qui retiennent la chaleur."], ["Naturel", "Rend la Terre habitable."], ["Anthropique", "Hausse des GES → réchauffement."], ["Preuves", "Températures, glaces, mers."], ["Leviers", "Énergie, transport, industrie, sols."]],
      example: "Le CO₂ a une longue durée de résidence → inertie.", next: "Gestes perso ou politiques ?" },
    { keys: ["continent", "afrique", "asie", "europe", "amérique"], title: "Continents — lecture",
      points: [["Asie", "Plus peuplée, diversité extrême."], ["Afrique", "Jeunesse démo, ressources, défis infra."], ["Europe", "États connectés, vieillissement."], ["Amériques", "Contrastes Nord/Sud."], ["Océanie", "Vaste maritime, faible densité."]],
      example: "La géographie conditionne routes et puissances.", next: "Focus pays ?" },
    { keys: ["démographie", "population", "natalité"], title: "Démographie",
      points: [["Indicateurs", "Natalité, mortalité, migration, âge médian."], ["Transition", "De hautes à basses natalité/mortalité."], ["Pyramide", "Structure par âge = avenir social."], ["Enjeux", "Retraites, emploi, urbanisation."], ["Attention", "Moyennes cachent d'énormes écarts régionaux."]],
      example: "Un pays peut croître en pop. tout en vieillissant.", next: "France ou monde ?" },
    { keys: ["démocratie", "élection", "république"], title: "Démocratie — bases",
      points: [["Idée", "Légitimité issue du peuple (via règles)."], ["Ingrédients", "Élections, droits, contre-pouvoirs, info."], ["République", "Forme institutionnelle (variable)."], ["Fragilités", "Désinformation, abstention, capture."], ["Citoyenneté", "Droits + devoirs + participation."]],
      example: "Voter ne suffit pas : institutions et normes comptent.", next: "Séparation des pouvoirs ?" },

    // ===== BUSINESS / MONEY =====
    { keys: ["mvp", "startup", "business model"], title: "Startup & MVP",
      points: [["MVP", "Version minimale pour apprendre."], ["Problème", "Valider un pain point réel."], ["Mesure", "Usage, rétention, paiement."], ["Itération", "Build → measure → learn."], ["Piège", "Sur-engineer avant les clients."]],
      example: "Landing + 10 vrais entretiens > 6 mois de code isolé.", next: "Découpe ton idée en MVP ?" },
    { keys: ["marketing", "acquisition", "funnel", "seo"], title: "Marketing — funnel",
      points: [["Awareness", "Être vu."], ["Acquisition", "Visite / signup."], ["Activation", "Première valeur."], ["Rétention", "Revenir."], ["Revenu", "Payer, référer."]],
      example: "Un onboarding fort bat parfois plus de pubs.", next: "Organic, paid ou contenu ?" },
    { keys: ["budget", "épargne", "investir", "inflation", "etf"], title: "Finance perso",
      points: [["Budget", "Tracker 30 jours revenus/charges."], ["Urgence", "3–6 mois de dépenses."], ["Inflation", "L'argent dort perd du pouvoir d'achat."], ["Investir", "Horizon long, diversification."], ["Risque", "Rendement espéré ↔ volatilité."]],
      example: "Versements auto > timing de marché.", next: "Budget, dettes ou ETF (général) ?" },
    { keys: ["crypto", "bitcoin", "blockchain", "ethereum"], title: "Crypto — bases",
      points: [["Blockchain", "Registre distribué difficile à altérer."], ["Bitcoin", "Actif numérique rare par protocole."], ["Volatilité", "Très élevée."], ["Usage", "Spéculation, transfert, niches."], ["Prudence", "Ne risquer que ce que tu peux perdre."]],
      example: "Seed phrase perdue = fonds souvent perdus.", next: "Technique ou risques ?" },
    { keys: ["négociation", "negociation", "salaire"], title: "Négociation",
      points: [["Préparer", "Chiffres, alternatives, BATNA."], ["Écouter", "Comprendre les intérêts, pas seulement les positions."], ["Ancrage", "Le premier chiffre influence la suite."], ["Échanges", "Trade-offs > ultimatum."], ["Écrit", "Résumer les accords par écrit."]],
      example: "“Que faudrait-il pour que ça marche ?” débloque souvent.", next: "Salaire ou business deal ?" },
    { keys: ["productivité", "priorisation", "eisenhower"], title: "Priorisation",
      points: [["Urgent ≠ important", "Matrice d'Eisenhower utile."], ["1 chose", "Une priorité réelle par bloc de temps."], ["Non", "Dire non protège le focus."], ["Batch", "Grouper les tâches similaires."], ["Revue", "15 min/jour pour recaler."]],
      example: "Une to-do de 40 items n'est pas un plan.", next: "Construire ta matrice du jour ?" },

    // ===== HEALTH / BODY =====
    { keys: ["sommeil", "dormir", "insomnie"], title: "Sommeil",
      points: [["Durée", "Souvent 7–9 h adultes."], ["Régularité", "Horaires stables."], ["Hygiène", "Lumière le jour, sombre le soir."], ["Caféine", "Couper 6–8 h avant le lit."], ["Impact", "Mémoire, humeur, hormones, perf."]],
      example: "Écrans brillants tard retardent l'endormissement.", next: "Routine du soir ?" },
    { keys: ["musculation", "protéine", "force", "musculation"], title: "Musculation — bases",
      points: [["Stimulus", "Tension mécanique progressive."], ["Progression", "+charge ou +reps."], ["Protéines", "Utiles à la reconstruction."], ["Technique", "Avant l'ego-lifting."], ["Récup", "Sommeil + repos = gains."]],
      example: "3 full body/semaine marchent très bien débutant.", next: "Programme 3 jours ?" },
    { keys: ["cardio", "course à pied", "endurance", "footing"], title: "Cardio / endurance",
      points: [["Base", "Volume facile majoritaire."], ["Intensité", "Quelques séances dures."], ["Progression", "~10%/semaine max."], ["Blessure", "Trop trop tôt = arrêt."], ["VO2", "S'améliore avec constance."]],
      example: "80% facile / 20% dur.", next: "Plan 5 km ?" },
    { keys: ["nutrition", "calories", "protéine", "macros"], title: "Nutrition — repères",
      points: [["Énergie", "Calories = budget."], ["Protéines", "Satiété + muscle."], ["Fibres", "Digestion, satiété."], ["Ultra-transformé", "À limiter pour beaucoup."], ["Hydratation", "Selon soif/activité."]],
      example: "Déficit trop agressif casse énergie et hormones.", next: "Prise de muscle ou perte de gras ?" },
    { keys: ["stress", "anxiété", "respiration"], title: "Stress — bases pratiques",
      points: [["Signal", "Corps en mode alerte."], ["Court terme", "Utile pour agir."], ["Chronique", "Usant (sommeil, humeur, focus)."], ["Leviers", "Sommeil, mouvement, respiration, limites."], ["Aide", "Si envahissant → professionnel de santé."]],
      example: "Respiration 4-6 : expire plus long que l'inspire.", next: "Proto anti-stress 5 min ?" },
    { keys: ["posture", "dos", "bureau"], title: "Posture & bureau",
      points: [["Varier", "La meilleure posture = la suivante."], ["Écran", "Haut de l'écran ≈ hauteur des yeux."], ["Pauses", "Se lever régulièrement."], ["Force", "Gainage et mobilité aident."], ["Douleur", "Persistante → pro de santé."]],
      example: "Timer 30–45 min : debout 2 min.", next: "Setup bureau minimal ?" },

    // ===== FOOD =====
    { keys: ["recette", "cuisine", "pâtes", "pates", "cuisiner"], title: "Cuisine — méthode",
      points: [["Sel", "Assaisonner aux étapes."], ["Chaleur", "Poêle chaude pour dorer."], ["Maillard", "Brunissement = goût."], ["Acidité", "Citron/vinaigre réveillent."], ["Texture", "Contraster croquant/fondant."]],
      example: "Pâtes : eau salée + eau de cuisson pour lier.", next: "Recette 15 min ?" },
    { keys: ["pain", "levain", "pâte à pain"], title: "Pain — idées clés",
      points: [["Gluten", "Réseau qui emprisonne le gaz."], ["Fermentation", "CO₂ via levure/levain."], ["Hydratation", "% d'eau → mie."], ["Cuisson", "Four chaud, vapeur au début."], ["Repos", "Patience > force."]],
      example: "Pain rassis grillé + huile d'olive = excellent.", next: "Pain express ?" },
    { keys: ["café", "caféine", "espresso"], title: "Café & caféine",
      points: [["Effet", "Stimulant, alerte."], ["Pic", "≈ 30–60 min après ingestion."], ["Demi-vie", "Plusieurs heures (variable)."], ["Sommeil", "Éviter tard le soir."], ["Tolérance", "Augmente avec l'usage quotidien."]],
      example: "Couper le café après 14–16 h aide beaucoup de gens à dormir.", next: "Dosage ou timing entraînement ?" },

    // ===== LANG / COMMS =====
    { keys: ["anglais", "english"], title: "Anglais — méthode",
      points: [["Input", "Écouter/lire chaque jour."], ["Chunks", "Phrases utiles > mots isolés."], ["Output", "Parler même avec erreurs."], ["Spaced rep", "Réviser à intervalles."], ["Prononciation", "Schwa et liaisons."]],
      example: "10 phrases de ton quotidien cette semaine.", next: "Voyage, job ou exam ?" },
    { keys: ["traduction", "traduis", "translate"], title: "Traduction",
      points: [["Sens", "Traduire l'intention."], ["Registre", "Soutenu ≠ familier."], ["Idiomes", "Équivalents, pas calques."], ["Contexte", "La situation change tout."]],
      example: "“Ça marche” → “It works” / “Sounds good”.", next: "Colle ta phrase." },
    { keys: ["écriture", "style", "rédaction"], title: "Écriture claire",
      points: [["1 idée", "Une idée par phrase si possible."], ["Actif", "Sujet + verbe fort."], ["Couper", "Enlever les mots vides."], ["Rythme", "Phrases courtes + une longue."], ["Relire", "À voix haute."]],
      example: "“Il a été décidé que” → “Nous avons décidé”.", next: "Colle un paragraphe à resserrer." },
    { keys: ["prise de parole", "oral", "présentation"], title: "Prise de parole",
      points: [["Message", "1 idée claire à retenir."], ["Structure", "Hook → points → close."], ["Respirer", "Pauses = autorité."], ["Support", "Slides = illustration, pas prompteur."], ["Répéter", "3 passages > 30 lectures silencieuses."]],
      example: "Commence par le “pourquoi on est là”.", next: "Pitch 60 secondes ?" },

    // ===== MIND =====
    { keys: ["procrastination", "procrastiner"], title: "Procrastination",
      points: [["Cause", "Aversion + vague."], ["Start", "Réduire à 2–5 minutes."], ["Clarté", "Prochaine action visible."], ["Environnement", "Friction sur les distractions."], ["Win", "Boucler une micro-tâche."]],
      example: "Ouvrir le fichier et écrire une phrase bat “attendre la motivation”.", next: "Casser une tâche que tu évites ?" },
    { keys: ["habitude", "routine"], title: "Habitudes",
      points: [["Formule", "Signal → routine → récompense."], ["Taille", "Version ridicule au début."], ["Ancrage", "Après un rituel déjà stable."], ["Identité", "“Je suis quelqu'un qui…”."], ["Suivi", "Streak simple."]],
      example: "1 pompe après le brossage > programme parfait non fait.", next: "Quelle habitude installer ?" },
    { keys: ["focus", "concentration", "deep work"], title: "Focus",
      points: [["Mono-tâche", "Une chose à la fois."], ["Blocs", "25–50 min + pause."], ["Notifs", "Off pendant le bloc."], ["Énergie", "Deep work quand tu es frais."], ["Capture", "Inbox pour idées parasites."]],
      example: "Téléphone dans une autre pièce change le niveau.", next: "Planning type journée ?" },
    { keys: ["motivation", "discipline"], title: "Motivation vs discipline",
      points: [["Motivation", "Variable, émotionnelle."], ["Discipline", "Système + déclencheurs."], ["Design", "Rendre l'action facile, la distraction dure."], ["Identité", "Agir comme la personne visée."], ["Rechute", "Normale ; reprendre sans drame."]],
      example: "Préparer ses affaires la veille bat la motivation du matin.", next: "Construire un système sur ton objectif ?" },
    { keys: ["stoïcisme", "stoic", "marc aurèle"], title: "Stoïcisme",
      points: [["Cœur", "Distinguer ce que tu contrôles."], ["Jugements", "Souvent eux qui perturbent."], ["Vertus", "Sagesse, courage, justice, tempérance."], ["Pratique", "Préparer les obstacles."], ["Moderne", "Robustesse, pas passivité."]],
      example: "Tu ne contrôles pas le retard du bus ; tu contrôles ta réaction.", next: "Exercice du jour ?" },
    { keys: ["biais", "biais cognitif", "confirmation"], title: "Biais cognitifs",
      points: [["Confirmation", "Chercher ce qui nous donne raison."], ["Ancrage", "Le premier chiffre influence."], ["Disponibilité", "Le spectaculaire paraît plus fréquent."], ["Surconfiance", "On surestime nos certitudes."], ["Remède", "Chercher le contre-argument."]],
      example: "Avant de conclure : “Qu’est-ce qui me prouverait le contraire ?”", next: "Biais utiles en décision ?" },

    // ===== LAW / ECO / CIVIC =====
    { keys: ["rgpd", "données personnelles", "privacy"], title: "RGPD — idée générale",
      points: [["But", "Protéger les données perso en UE."], ["Principes", "Finalité, minimisation, sécurité."], ["Droits", "Accès, rectification, effacement…"], ["Base légale", "Consentement, contrat…"], ["Limite", "Cas concret → juriste/DPO."]],
      example: "Collecter un email “au cas où” sans but clair = mauvaise pratique.", next: "Consentement ou cookies (général) ?" },
    { keys: ["écologie", "recyclage", "carbone", "empreinte"], title: "Écologie pratique",
      points: [["Ordre", "Réduire > réutiliser > recycler."], ["Énergie", "Gros levier."], ["Transport", "Souvent le poste individuel majeur."], ["Alimentation", "Gaspillage + part animale."], ["Système", "Collectif + infra comptent énormément."]],
      example: "Isoler un logement > 10 gadgets “green”.", next: "Perso ou macro ?" },
    { keys: ["contrat", "cdd", "cdi", "licenciement"], title: "Travail & contrats (repères FR)",
      points: [["CDI/CDD", "Cadres légaux différents."], ["Bulletin", "Document clé."], ["Fin de contrat", "Règles strictes selon le cas."], ["Lire", "Poste, rémunération, durée, non-concurrence."], ["Limite", "Pas un conseil juridique personnalisé."]],
      example: "Avant de signer : qui doit quoi, jusqu’à quand, comment sortir.", next: "Sujet général précis ?" },

    // ===== TECH =====
    { keys: ["api", "endpoint", "rest"], title: "API",
      points: [["Idée", "Interface entre systèmes."], ["HTTP", "GET lit, POST crée…"], ["JSON", "Format d'échange fréquent."], ["Auth", "Clés, tokens, OAuth."], ["Erreurs", "4xx client, 5xx serveur."]],
      example: "GET /users/42 → profil JSON.", next: "Designer une mini-API ?" },
    { keys: ["git", "commit", "github", "branche"], title: "Git",
      points: [["But", "Historique du code."], ["Commit", "Snapshot nommé."], ["Branche", "Ligne parallèle."], ["Merge", "Réintégrer."], ["Remote", "Clone/push vers GitHub etc."]],
      example: "Commits fréquents + messages clairs = debug plus simple.", next: "Workflow débutant ?" },
    { keys: ["json"], title: "JSON",
      points: [["Format", "Texte structuré."], ["Types", "objet, tableau, string, number, bool, null."], ["Usage", "API, config, stockage léger."], ["Strict", "Pas de virgule finale ; clés entre guillemets."]],
      example: '{ "ok": true, "n": 3 }', next: "Parser en JS/Python ?" },
    { keys: ["http", "https", "statut 404", "404"], title: "HTTP",
      points: [["Requête", "Méthode + URL + headers + body."], ["Réponse", "Status + headers + body."], ["200", "OK."], ["404", "Ressource introuvable."], ["HTTPS", "HTTP chiffré (TLS)."]],
      example: "404 ≠ “internet cassé” : c’est “pas trouvé ici”.", next: "Codes 3xx ou CORS ?" },
    { keys: ["base de données", "sql", "table", "requête"], title: "Bases de données",
      points: [["Table", "Lignes + colonnes."], ["Clé primaire", "Identifiant unique."], ["Relation", "Lier des tables (SQL)."], ["Requête", "SELECT pour lire."], ["Index", "Accélère certaines recherches."]],
      example: "Mieux vaut un schéma simple et clair au début.", next: "SQL de base ou NoSQL ?" },
    { keys: ["algorithme", "complexité", "big o", "o(n)"], title: "Algorithmes & complexité",
      points: [["Algo", "Suite d'étapes pour résoudre un problème."], ["Complexité", "Comment le coût croît avec la taille."], ["O(1)", "Constant."], ["O(n)", "Linéaire."], ["O(n log n)", "Tri efficace typique."]],
      example: "Un O(n²) sur 1M d’éléments fait mal.", next: "Tri, recherche ou exo concret ?" },
    { keys: ["sécurité", "mot de passe", "phishing", "2fa"], title: "Sécurité perso",
      points: [["Mots de passe", "Uniques + gestionnaire."], ["2FA", "Deuxième facteur."], ["Phishing", "Faux sites / messages pour voler des accès."], ["Mises à jour", "Corrigent des failles."], ["Principe", "Moindre privilège."]],
      example: "Un mail “urgent, clique ici” = méfiance par défaut.", next: "Checklist sécurité téléphone ?" },
    { keys: ["ia", "intelligence artificielle", "machine learning", "llm"], title: "IA & ML — bases",
      points: [["ML", "Apprendre des patterns depuis des données."], ["LLM", "Modèle de langage entraîné à prédire le texte."], ["Limites", "Hallucinations, biais, coût."], ["Usage", "Aide, pas autorité absolue."], ["Local vs cloud", "Cloud = plus gros modèles ; local = contrôle/offline."]],
      example: "Un LLM peut être confiant et faux en même temps.", next: "Comment entraîner (idée) ou prompts ?" },
    { keys: ["réseau", "ip", "dns", "wifi"], title: "Réseau — bases",
      points: [["IP", "Adresse d'une machine sur un réseau."], ["DNS", "Nom de domaine → IP."], ["Wi-Fi", "Lien radio local."], ["Latence", "Délai d'aller-retour."], ["Bande passante", "Débit possible."]],
      example: "Internet lent peut être latence, débit, ou Wi-Fi saturé.", next: "Debugger une connexion ?" },
    { keys: ["linux", "terminal", "bash", "shell"], title: "Linux & terminal",
      points: [["Shell", "Interface texte pour commander le système."], ["cd/ls", "Naviguer et lister."], ["Pipes", "Enchaîner des commandes."], ["Permissions", "Qui peut lire/écrire/exécuter."], ["SSH", "Accès distant sécurisé."]],
      example: "`ls -la` montre fichiers cachés + permissions.", next: "Mini parcours commandes utiles ?" },
    { keys: ["html", "css", "dom"], title: "HTML & CSS",
      points: [["HTML", "Structure de la page."], ["CSS", "Style et mise en page."], ["DOM", "Arbre manipulable par JS."], ["Sémantique", "Balises qui décrivent le sens."], ["Responsive", "S’adapter aux écrans."]],
      example: "HTML = squelette, CSS = habit, JS = muscles.", next: "Layout flex/grid ?" },
    { keys: ["javascript", "js ", "ecmascript"], title: "JavaScript — idée",
      points: [["Rôle", "Logique côté navigateur (et Node)."], ["Types", "Dynamique."], ["Async", "Promesses / async-await."], ["DOM", "Modifier la page."], ["Écosystème", "npm, frameworks."]],
      example: "JS n’est pas “que pour les animations”.", next: "Bases langage ou DOM ?" },
    { keys: ["python", "pip", "venv"], title: "Python — idée",
      points: [["Lisibilité", "Syntaxe claire."], ["Usages", "Script, data, web, automatisation."], ["venv", "Environnement isolé."], ["pip", "Installer des paquets."], ["Batteries", "Standard library riche."]],
      example: "Idéal pour prototyper vite.", next: "Script utile de débutant ?" },

    // ===== ARTS / SPORT / MISC =====
    { keys: ["musique", "accord", "rythme", "guitare", "piano"], title: "Musique — bases",
      points: [["Rythme", "Tempo + pulse."], ["Hauteur", "Notes / intervalles."], ["Harmonie", "Accords (ex. C–G–Am–F)."], ["Oreille", "Chanter/rejouer ce que tu entends."], ["Pratique", "15 min/jour > binge."]],
      example: "Métronome lent = progrès réel.", next: "Instrument + niveau ?" },
    { keys: ["football", "hors-jeu", "hors jeu"], title: "Football — hors-jeu (idée)",
      points: [["Principe", "Attaquant trop près du but adverse sans défenseurs suffisants au moment de la passe."], ["But", "Éviter de “camper” derrière la défense."], ["Détail", "Règle fine, VAR selon compétitions."], ["Lecture", "Ligne défensive et timing de passe."]],
      example: "Ce n’est pas “devant le dernier défenseur” en absolu, c’est au moment du ballon joué.", next: "Autre règle ?" },
    { keys: ["photographie", "ouverture", "iso", "shutter"], title: "Photo — exposition",
      points: [["Triangle", "Ouverture, vitesse, ISO."], ["Ouverture", "Lumière + flou d’arrière-plan."], ["Vitesse", "Fige ou file le mouvement."], ["ISO", "Sensibilité ; trop haut = bruit."], ["Expo", "Équilibrer les trois."]],
      example: "Sujet qui bouge → vitesse plus rapide.", next: "Portrait ou low-light ?" },
    { keys: ["échecs", "ouverture", "roi", "échec et mat"], title: "Échecs — bases",
      points: [["But", "Échec et mat au roi."], ["Ouverture", "Centre, développement, sécurité du roi."], ["Milieu", "Plans, tactique."], ["Finale", "Roi actif, pions."], ["Progresser", "Tactique quotidienne > 10 parties tilted."]],
      example: "Ne pas sortir la dame trop tôt sans raison.", next: "Exercice tactique ou principes d’ouverture ?" },
    { keys: ["first principles", "principes premiers"], title: "First principles",
      points: [["Idée", "Revenir aux vérités de base, pas aux analogies toutes faites."], ["Étapes", "Casser le problème → faits → reconstruire."], ["Utile", "Innovation, décisions complexes."], ["Piège", "Tout “first principles” sans data devient opinion."]],
      example: "“On a toujours fait comme ça” n’est pas un principe premier.", next: "Appliquer sur ton problème ?" },
    { keys: ["statistique", "moyenne", "médiane", "probabilité"], title: "Stats — pièges utiles",
      points: [["Moyenne vs médiane", "La moyenne est tirée par les extrêmes."], ["Corrélation ≠ causalité", "Deux courbes ensemble ≠ l’une cause l’autre."], ["Taille d’échantillon", "Petit N = conclusions fragiles."], ["Probabilité", "0–1, pas des certitudes émotionnelles."]],
      example: "Salaire “moyen” peut cacher une majorité en dessous.", next: "Lire un graphique ou proba simple ?" },
  ];

  function lookupKB(t) {
    let best = null;
    let bestScore = 0;
    for (let i = 0; i < HEXA_KB.length; i++) {
      const card = HEXA_KB[i];
      let score = 0;
      for (let k = 0; k < card.keys.length; k++) {
        const key = card.keys[k];
        if (t.indexOf(key) !== -1) score += key.length + 2;
      }
      // title token soft match
      const titleLow = card.title.toLowerCase();
      titleLow.split(/[^a-zàâäéèêëïîôùûüç0-9]+/).forEach(function (w) {
        if (w.length > 3 && t.indexOf(w) !== -1) score += 2;
      });
      if (score > bestScore) {
        bestScore = score;
        best = card;
      }
    }
    if (!best || bestScore < 3) return null;
    return expertFrame(best.title, best.points, best.example, best.next);
  }

  function domainExpert(intent, t, raw) {
    // 1) Fiche KB si mots-clés présents (tous intents)
    const kb = lookupKB(t);
    if (kb) return kb;

    // 2) Fallbacks par famille de domaine
    const frames = {
      science: ["Science", "Donne un concept précis (ADN, gravité, cellule, énergie…).", "Méthode : définition → mécanisme → exemple → limite du modèle."],
      history: ["Histoire", "Donne un événement ou une période.", "Méthode : contexte → causes → faits → conséquences."],
      geo: ["Géographie", "Pays, capitale, climat, enjeu…", "Méthode : repère → physique → humain → enjeux."],
      business: ["Business", "Idée, offre, clients, canal.", "Méthode : problème → offre → distribution → unité économique."],
      finance: ["Finance", "Budget, dette, épargne, investissement.", "Méthode : cashflow → risque → horizon."],
      health: ["Santé générale", "Sommeil, entraînement, nutrition (pas de diagnostic).", "Méthode : habitude → progression → récupération."],
      cook: ["Cuisine", "Plat ou ingrédients.", "Méthode : sel · chaleur · temps · goût."],
      sport: ["Sport", "Discipline + niveau.", "Méthode : spécificité · progression · récup."],
      music: ["Musique", "Instrument ou notion (rythme, accords…).", "Méthode : tempo · oreille · répétition courte."],
      lang: ["Langues", "Langue + objectif.", "Méthode : input quotidien · phrases utiles · output."],
      psych: ["Productivité / psycho pratique", "Focus, habitude, procrastination…", "Méthode : petite action · environnement · suivi."],
      philo: ["Philosophie", "Ta question précise.", "Méthode : clarifier · arguments · objections."],
      law: ["Droit (repères)", "Sujet général uniquement.", "Pas un conseil juridique personnalisé."],
      eco: ["Écologie", "Geste, énergie, climat…", "Réduire > réutiliser > recycler ; leviers systémiques inclus."]
    };
    if (frames[intent]) {
      const f = frames[intent];
      return expertFrame(f[0] + " — mode expert", [
        ["Angle", f[1]],
        ["Méthode", f[2]],
        ["Niveau", "Dis débutant / inter / pro pour calibrer."]
      ], "Plus le sujet est précis, plus la fiche est dense.", "Reformule en 3–8 mots clés.");
    }
    return null;
  }

  function pushTopic(topic) {
    if (!topic) return;
    session.topics = (session.topics || []).filter(function (x) { return x !== topic; });
    session.topics.unshift(String(topic).slice(0, 48));
    session.topics = session.topics.slice(0, 8);
  }

  function recentTopics() {
    return (session.topics || []).slice(0, 4);
  }

  function extractFacts(history) {
    const facts = [];
    const users = history.filter(function (m) { return m.role === "user"; }).slice(-8);
    users.forEach(function (m) {
      const c = (m.content || "").trim();
      const low = c.toLowerCase();
      if (!c) return;
      if (/je (suis|m'appelle|mappelle)\b/.test(low)) facts.push({ k: "qui", v: c.slice(0, 90) });
      if (/je (veux|voudrais|cherche|dois|aimerais)\b/.test(low)) facts.push({ k: "but", v: c.slice(0, 100) });
      if (/j'ai |jai |j'aime |jaime |je deteste|je déteste/.test(low)) facts.push({ k: "ctx", v: c.slice(0, 90) });
      if (/\b(python|javascript|typescript|kotlin|android|react|java|sql)\b/.test(low)) {
        const tech = low.match(/\b(python|javascript|typescript|kotlin|android|react|java|sql)\b/);
        if (tech) facts.push({ k: "tech", v: tech[0] });
      }
      if (/\b(urgent|rapidement|aujourd'hui|budget|sans argent|débutant|avance)\b/.test(low)) {
        facts.push({ k: "contrainte", v: c.slice(0, 80) });
      }
    });
    const seen = {};
    return facts.filter(function (f) {
      const id = f.k + ":" + f.v;
      if (seen[id]) return false;
      seen[id] = 1;
      return true;
    }).slice(0, 6);
  }

  function salience(raw, history) {
    // Score what matters most in the message for relevance
    const t = raw.toLowerCase();
    const signals = [];
    if (/[?]/.test(raw)) signals.push("question");
    if (/!/.test(raw)) signals.push("emphase");
    if (/parce que|car |donc |mais |cependant|sauf/.test(t)) signals.push("causalité");
    if (/je (dois|veux|cherche|peux|peux pas|n'arrive pas)/.test(t)) signals.push("intention");
    if (/\b(aide|besoin|bloqué|coincé|marche pas)\b/.test(t)) signals.push("demande d'aide");
    if (/\b(code|app|plan|explique|compare)\b/.test(t)) signals.push("tâche");
    const lastUsers = history.filter(function (m) { return m.role === "user"; }).slice(-3);
    const continuity = lastUsers.length > 1;
    return { signals: signals, continuity: continuity, length: raw.length };
  }

  function thinkAloud(raw, t, history) {
    // Human-like sequential thought — short, then land on relevance
    const sal = salience(raw, history);
    const facts = extractFacts(history);
    const words = raw.trim().split(/\s+/).filter(Boolean);
    const head = words.slice(0, 4).join(" ");
    const thoughts = [];

    thoughts.push("Je lis : « " + (raw.length > 90 ? raw.slice(0, 90) + "…" : raw) + " »");

    if (sal.signals.indexOf("intention") !== -1) {
      thoughts.push("Il y a une intention claire — je m’accroche à ça en priorité.");
    } else if (sal.signals.indexOf("question") !== -1) {
      thoughts.push("C’est une question — je vise une réponse utile, pas un pavé.");
    } else if (sal.signals.indexOf("demande d'aide") !== -1) {
      thoughts.push("Signal d’aide — je réduis le problème avant de proposer.");
    } else if (sal.signals.indexOf("tâche") !== -1) {
      thoughts.push("Tâche concrète détectée — je vise un livrable.");
    } else {
      thoughts.push("Message ouvert — je cherche le point le plus important.");
    }

    if (sal.signals.indexOf("causalité") !== -1) {
      thoughts.push("Il y a un parce-que / mais — le raisonnement doit respecter cette logique.");
    }
    if (sal.continuity) {
      thoughts.push("On est dans un fil, pas un one-shot — je reste cohérent avec ce qui précède.");
    }

    const but = facts.find(function (f) { return f.k === "but"; });
    if (but) thoughts.push("But déjà vu dans la session : " + but.v.slice(0, 70));

    // Self-check
    thoughts.push("Filtre de pertinence : répondre à *ça*, pas à un sujet voisin.");

    return {
      preamble:
        "<think>\n" +
        thoughts.map(function (x, i) { return (i + 1) + ". " + x; }).join("\n") +
        "\n</think>\n\n",
      facts: facts,
      sal: sal,
      focus: head || raw.slice(0, 40),
    };
  }

  function withThought(raw, t, history, answer) {
    const th = thinkAloud(raw, t, history);
    // Keep think block compact in UI; user asked for human neuron-like flow
    return th.preamble + answer;
  }

  function reasonTrace(goal, constraints, options) {
    const lines = [];
    lines.push("**Fil de pensée**");
    lines.push("");
    lines.push("→ Je pose l’objectif : **" + (goal || "à clarifier") + "**");
    if (constraints && constraints.length) {
      lines.push("→ Je vois les freins : " + constraints.join(" · "));
    } else {
      lines.push("→ Pas de contrainte explicite — j’évite de sur-compliquer.");
    }
    lines.push("→ J’énumère des voies, comme on le ferait à voix haute :");
    (options || ["voie minimale", "voie intermédiaire", "voie ambitieuse"]).forEach(function (o, i) {
      lines.push("   " + String.fromCharCode(97 + i) + ") " + o);
    });
    lines.push("→ Je tranche sur le ratio **impact / effort / réversibilité**.");
    lines.push("→ Je ne garde **qu’une** prochaine action (sinon le cerveau décroche).");
    return lines.join("\n");
  }

  function deepSolve(raw, t, history) {
    const th = thinkAloud(raw, t, history);
    pushTopic("raisonnement");
    let goal = raw.replace(/^(pourquoi|comment|aide[- ]moi à|analyse|réfléchis|reflechis|raisonne|explique)\s*/i, "").trim();
    if (goal.length > 160) goal = goal.slice(0, 160) + "…";

    const constraints = [];
    if (/pas d'?argent|budget 0|gratuit|sans argent/.test(t)) constraints.push("budget très limité");
    if (/rapide|urgent|aujourd'?hui|asap|vite/.test(t)) constraints.push("délai court");
    if (/débutant|facile|simple|novice/.test(t)) constraints.push("niveau débutant");
    if (/mobile|android|iphone|tel|smartphone/.test(t)) constraints.push("mobile");
    if (/offline|sans ?internet|local|hors ligne/.test(t)) constraints.push("offline");

    let out = "**Analyse**\n";
    out += "Objectif : " + (goal || raw.slice(0, 120)) + "\n";
    if (constraints.length) out += "Contraintes : " + constraints.join(", ") + "\n";
    out += "\n";

    out += "**Approche**\n";
    if (/code|program|dev|app|site|logiciel/.test(t)) {
      out += "• Clarifier le besoin minimal\n";
      out += "• Choisir une stack simple\n";
      out += "• Livrer un MVP fonctionnel\n";
      out += "• Itérer selon les retours\n";
    } else if (/apprendre|étudier|cours/.test(t)) {
      out += "• Définir un objectif mesurable\n";
      out += "• Pratiquer régulièrement\n";
      out += "• Faire un projet concret\n";
      out += "• Revoir et ajuster\n";
    } else if (/business|argent|vendre|client|startup/.test(t)) {
      out += "• Valider le problème avec de vraies personnes\n";
      out += "• Proposer une offre minimale\n";
      out += "• Tester avant de scaler\n";
      out += "• Itérer sur ce qui marche\n";
    } else {
      out += "• Comprendre le point central\n";
      out += "• Identifier les contraintes\n";
      out += "• Proposer des options concrètes\n";
      out += "• Recommander la plus adaptée\n";
    }

    out += "\n**Prochaine étape**\n";
    out += "Commence par une action simple et mesurable. Dis-moi ce que tu veux détailler et je le découpe.";

    return th.preamble + out;
  }

  function smartExplain(topic, level) {
    const lvl = level || "inter";
    return expertFrame(topic || "Sujet", [
      ["D’abord", "Je fixe l’idée en une phrase."],
      ["Ensuite", "Je déroule le mécanisme cause → effet."],
      ["Pourquoi ça compte", "À quoi ça sert dans la vraie vie."],
      ["Image", "Une analogie pour que ça tienne en mémoire."],
      ["Piège", "L’erreur classique que je surveille."],
      ["Check", "Une question pour vérifier que c’est acquis."]
    ], "Niveau " + lvl + ".", "Réponds au check — j’ajuste le tir mot à mot.");
  }

  function chatReply(raw, t, history) {
    session.turns = (session.turns || 0) + 1;
    const turns = session.turns;
    const topics = recentTopics();
    const th = thinkAloud(raw, t, history);

    // Réponses conversationnelles plus naturelles
    if (/^(ça va|sa va|comment tu vas|tu vas bien|comment ça va)/.test(t)) {
      session.mood = "cool";
      return withThought(raw, t, history, "Ça va. Et toi ?\n\nTu as un truc en tête ou on discute librement ?");
    }
    if (/je vais bien|ça va bien|nickel|tranquille|super|bien/.test(t)) {
      return withThought(raw, t, history, "Content pour toi.\nSi quelque chose te trotte dans la tête, pose-le comme ça vient.");
    }
    if (/je vais pas bien|triste|crevé|fatigue|fatigué|stress|mal|déprimé|angoiss/.test(t)) {
      session.mood = "support";
      return withThought(raw, t, history, "Je t’écoute.\n\nTu veux en parler librement, ou tu préfères qu’on cherche ensemble une petite chose concrète à faire ?");
    }
    if (/^(merci|thanks|merci beaucoup|thx)/.test(t)) {
      return "Avec plaisir. On continue sur le même sujet ou tu changes ?";
    }
    if (/qui es[- ]tu|t'es qui|c'est quoi hexa|c'est quoi hexalion/.test(t)) {
      return withThought(raw, t, history,
        "Je suis **Hexa 1**, le modèle local d’HexaLion.\n\n" +
        "Je tourne directement sur ton téléphone, sans API. Je raisonne, je code, j’explique, et je m’adapte à ce que tu me dis.\n\n" +
        "Tu veux tester sur un sujet précis ?"
      );
    }
    if (/m'ennuie|ennui|rien à faire|rien a faire|bored/.test(t)) {
      return withThought(raw, t, history, "On peut :\n• Débattre d’un sujet que tu choisis\n• Résoudre un problème ensemble\n• Faire un mini-défi créatif\n• Ou juste parler\n\nQu’est-ce qui te tente ?");
    }
    if (/raconte|histoire|blague|joke/.test(t)) {
      return withThought(raw, t, history, "Un jour, quelqu’un a voulu un chatbot qui « pense comme un humain ». Il a fini par discuter avec un moteur local dans une app Android.\n\nPas mal comme histoire, non ?\n\nTu veux continuer sur un vrai sujet ?");
    }
    if (/^(lol|mdr|ptdr|haha|😂|🤣)/.test(t)) {
      return "😄\nOn reprend le fil ?";
    }
    if (/selon toi|t'en penses|tu penses|ton avis|opinion|qu'est-ce que tu en penses/.test(t)) {
      pushTopic("opinion");
      return deepSolve(raw, t, history);
    }

    const lastAssistant = [...history].reverse().find(function (m) { return m.role === "assistant"; });
    if (lastAssistant && /^(oui|nan|non|peut-être|peut etre|je sais pas|idk|bof|ok|d'accord)/.test(t)) {
      return withThought(raw, t, history, "Ok.\nDis-moi simplement ce que tu veux faire ou comprendre maintenant.");
    }

    // Réponse plus naturelle et contextuelle
    const clipped = raw.length > 300 ? raw.slice(0, 300) + "…" : raw;
    pushTopic(clipped.split(/\s+/).slice(0, 4).join(" "));

    let out = "";
    if (turns > 2 && topics.length) {
      out += "Je suis toujours sur **" + topics[0] + "**.\n\n";
    }
    out += "Je comprends : « " + clipped + " »\n\n";
    out += "Tu veux que je :\n";
    out += "• **Explique** clairement\n";
    out += "• **Raisonne** étape par étape\n";
    out += "• **Propose** une action concrète\n";
    out += "• Ou on continue simplement la discussion ?";
    if (th.facts.length) {
      out += "\n\nJe garde en mémoire : " + th.facts.slice(0, 2).map(function (f) { return f.v; }).join(", ");
    }
    return th.preamble + out;
  }

  function hexa1(userText, history) {
    const raw = userText.trim();
    const t = raw.toLowerCase();
    const prevUser = [...history].reverse().find(function (m) { return m.role === "user" && m.content !== raw; });
    let intent = scoreIntent(t);
    const lang = detectLang(t);
    if (lang) session.lang = lang;
    session.intent = intent;
    session.turns = (session.turns || 0) + 1;

    // Quick commands to force reasoning mode
    if (/^(r|raisonne|raisonnement|step by step|étape par étape)\b/.test(t) || intent === "reason") {
      return deepSolve(raw, t, history);
    }
    if (/^e\b/.test(t) || (/^explique\b/.test(t) && t.split(/\s+/).length <= 2)) {
      return smartExplain(prevUser ? prevUser.content.slice(0, 80) : "Sujet", "inter");
    }
    if (/^a\b/.test(t) && prevUser) {
      intent = scoreIntent(prevUser.content.toLowerCase()) || "plan";
    }

    if (intent === "math") {
      const m = tryMath(t);
      if (m) return m + "\n\nTu veux la **méthode** détaillée ou un autre calcul ?";
    }

    const kb = typeof lookupKB === "function" ? lookupKB(t) : null;
    if (kb && intent !== "chat" && intent !== "greet") {
      pushTopic((raw.split(/\s+/).slice(0, 3).join(" ")) || intent);
      return kb + "\n\n**Suite intelligente** : tu veux un **raisonnement plus profond**, un **exemple vécu**, ou un **mini-exercice** ?";
    }

    const domainHit = domainExpert(intent, t, raw);
    if (domainHit && intent !== "chat" && intent !== "greet" && intent !== "follow" && intent !== "reason") {
      pushTopic(intent);
      return domainHit + "\n\nOn creuse (pourquoi/comment), ou tu passes à l’action ?";
    }

    switch (intent) {
      case "greet":
        return "Hey — **Hexa 1** v" + MODEL_VER + ".\n\nJe suis là. Balance ce que tu as en tête : une question, un problème, une idée, ou juste une discussion.";

      case "identity":
        return (
          "**Hexa 1** v" + MODEL_VER + " — modèle local d’HexaLion.\n\n" +
          "Je tourne sur ton téléphone, sans API.\n" +
          "• Raisonnement structuré\n" +
          "• Mémoire de conversation\n" +
          "• Expert multi-domaines\n" +
          "• Code, plans, explications\n\n" +
          "Donne-moi un sujet et on y va."
        );

      case "help":
        return (
          "**Commandes mentales**\n" +
          "· Parle normalement\n" +
          "· `R` ou “raisonne…” → raisonnement étape par étape\n" +
          "· `E` → explication structurée\n" +
          "· `A` → action / livrable\n" +
          "· code / plan / explique / compare…\n\n" +
          "Astuce : plus le **but** et les **contraintes** sont clairs, plus je suis fort."
        );

      case "reason":
        return deepSolve(raw, t, history);

      case "chat":
      case "opinion":
        return chatReply(raw, t, history);

      case "app": {
        session.lastDomain = "app";
        const sc = scaffoldApp(t);
        session.project = sc.title;
        pushTopic(sc.title);
        return (
          "**Build · " + sc.title + "**\n\n" +
          reasonTrace("Livrer " + sc.title, ["simple", "local"], [
            "A — coller le scaffold et tester",
            "B — ajouter 1 feature clé",
            "C — polish UI + PWA"
          ]) +
          "\n\n**Stack** — " + sc.stack + "\n\n```html\n" + sc.code + "\n```\n\nOn part sur A, B ou C ?"
        );
      }

      case "explain": {
        session.lastDomain = "explain";
        if (kb) return kb;
        for (const d of ["science", "history", "geo", "business", "finance", "health", "cook", "sport", "music", "lang", "psych", "philo", "law", "eco"]) {
          const hit = domainExpert(d, t, raw);
          if (hit) return hit + "\n\nTu veux le mode **pourquoi en profondeur** ou **analogie ultra-simple** ?";
        }
        const explained = explainConcept(t);
        if (explained) return explained;
        const topic = raw.replace(/^(explique[- ]moi|explique|c'est quoi|cest quoi|définition de|comment ça marche)\s*/i, "").trim();
        pushTopic(topic || "explication");
        return smartExplain(topic, "inter");
      }

      case "plan": {
        session.lastDomain = "plan";
        const topic = raw.replace(/^.*\b(pour|de|d')\s+/i, "").slice(0, 80);
        session.project = topic.slice(0, 60);
        pushTopic(topic || "plan");
        return (
          deepSolve(raw, t, history) +
          "\n\n**Plan cadre**\n" + buildPlan(topic)
        );
      }

      case "text":
        session.lastDomain = "text";
        return textHelp(t) + "\n\nEnvoie le **brut** (points + ton + destinataire) — je rédige, puis on itère.";

      case "ideas":
        return "Idées selon le mode cérébral :\n1. Micro-app offline (build)\n2. Problème à raisonner ensemble\n3. Concept à maîtriser en 10 min\n4. Plan de semaine réaliste\n5. Débat (je prends l’autre côté)\n\nPick un numéro.";

      case "debug":
        session.lastDomain = "debug";
        return (
          "**Debug intelligent**\n" +
          reasonTrace("Trouver et corriger le bug", ["reproductible"], [
            "A — isoler le message d’erreur",
            "B — réduire le snippet minimal",
            "C — hypothèses ordonnées (null, async, types, perms)"
          ]) +
          "\n\nColle **erreur + extrait de code**. Je classe les hypothèses de la plus probable à la moins probable."
        );

      case "algo": {
        session.lastDomain = "algo";
        const a = algoPack(t);
        return (
          "**Algo · " + a.title + "**\n\n" +
          "```python\n" + a.code + "\n```\n\n" +
          a.note +
          "\n\n**Raisonnement** : invariant → complexité → cas limites.\nTu veux la preuve informal, des tests, ou une variante ?"
        );
      }

      case "math": {
        const m = tryMath(t);
        return m || "Envoie un calcul : `12*8`, `15% de 240`, `moyenne 10 12 15`.";
      }

      case "archi":
        session.lastDomain = "archi";
        return archiAdvice(t) + "\n\nDécris ton app en 1 phrase, je te propose une découpe de dossiers + responsabilités.";

      case "learn":
        session.lastDomain = "learn";
        return (
          learnPath(t) +
          "\n\n**Mode tuteur** : j’explique → tu reformules → je corrige.\nDis la techno + ton niveau."
        );

      case "compare": {
        const c = compareThings(t);
        if (c) {
          return c + "\n\n" + reasonTrace("Choisir entre les options comparées", [], [
            "A — optimiser le court terme",
            "B — optimiser 12 mois",
            "C — garder les deux (hybride)"
          ]);
        }
        return "Dis les 2–3 éléments à comparer + ton **critère** (vitesse, salaire, simplicité…).";
      }

      case "code": {
        session.lastDomain = "code";
        const useLang = lang || session.lang || "javascript";
        const snippet = codeSnippet(useLang, t);
        const labels = { python: "Python", javascript: "JavaScript", typescript: "TypeScript", kotlin: "Kotlin", java: "Java", html: "HTML", sql: "SQL", bash: "Bash", php: "PHP", go: "Go", rust: "Rust", csharp: "C#" };
        pushTopic(useLang);
        return (
          "**" + (labels[useLang] || useLang) + "**\n\n```" + (useLang === "html" ? "html" : useLang) + "\n" + snippet + "\n```\n\n" +
          "**Pair programming** : dis le comportement attendu + un cas limite, j’itère."
        );
      }

      case "follow": {
        if (prevUser) {
          return (
            "Suite de :\n> " + prevUser.content.slice(0, 180) + (prevUser.content.length > 180 ? "…" : "") +
            "\n\nJe peux : **approfondir le raisonnement**, **donner un exemple**, ou **produire le livrable**.\nDis R / E / A."
          );
        }
        return chatReply(raw, t, history);
      }

      default: {
        const m = tryMath(t);
        if (m) return m;
        const c = compareThings(t);
        if (c) return c;
        if (kb) return kb;
        // Long or complex messages → reasoning
        if (raw.length > 120 || /parce que|car |donc |mais |si je|comment/.test(t)) {
          return deepSolve(raw, t, history);
        }
        for (const d of ["science", "history", "geo", "business", "finance", "health", "cook", "sport", "music", "lang", "psych", "philo", "law", "eco"]) {
          const hit = domainExpert(d, t, raw);
          if (hit) return hit;
        }
        if (lang) {
          session.lang = lang;
          const snippet = codeSnippet(lang, t);
          return "**" + lang + "**\n\n```" + lang + "\n" + snippet + "\n```\n\nOn affine avec un cas de test ?";
        }
        return chatReply(raw, t, history);
      }
    }
  }

  function selectedLocalModel() {
    return (state.settings && state.settings.localModel) || "Qwen2.5-0.5B-Instruct-q4f16_1-MLC";
  }

  async function loadOnDeviceModel() {
    if (mlcLoading) return;
    if (mlcReady && mlcEngine) {
      updateModelLabel();
      return;
    }
    mlcLoading = true;
    mlcError = null;
    mlcProgress = 0;
    updateModelLabel();
    try {
      const webllm = await import("https://esm.run/@mlc-ai/web-llm");
      const modelId = selectedLocalModel();
      mlcEngine = await webllm.CreateMLCEngine(modelId, {
        initProgressCallback: (p) => {
          // p.progress is 0..1 when available
          if (p && typeof p.progress === "number") mlcProgress = p.progress * 100;
          else if (p && typeof p === "object" && p.text) {
            const m = String(p.text).match(/(\d+(?:\.\d+)?)\s*%/);
            if (m) mlcProgress = parseFloat(m[1]);
          }
          updateModelLabel();
        },
      });
      mlcReady = true;
      mlcLoading = false;
      state.settings.mode = "ondevice";
      saveState();
      updateModelLabel();
    } catch (err) {
      mlcLoading = false;
      mlcReady = false;
      mlcEngine = null;
      mlcError = (err && err.message) ? err.message.slice(0, 180) : String(err);
      console.error("WebLLM load failed", err);
      updateModelLabel();
    }
  }

  async function onDeviceReply(chat) {
    if (!mlcEngine || !mlcReady) {
      throw new Error("Modèle on-device non chargé. Appuie sur « Charger ».");
    }
    const systemPrompt = (state.settings && state.settings.systemPrompt) || DEFAULT_SYSTEM;
    const messages = [
      { role: "system", content: systemPrompt },
      ...chat.messages.map((m) => ({ role: m.role, content: m.content })),
    ];
    const result = await mlcEngine.chat.completions.create({
      messages,
      temperature: 0.7,
      max_tokens: 512,
    });
    const text = result.choices && result.choices[0] && result.choices[0].message
      ? result.choices[0].message.content
      : "";
    if (!text) throw new Error("Réponse LLM vide.");
    return String(text).trim();
  }

  async function apiReply(chat) {
    const { apiKey, apiBase, model, systemPrompt } = state.settings;
    const base = (apiBase || "https://api.openai.com/v1").replace(/\/$/, "");
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey.trim()}`,
      },
      body: JSON.stringify({
        model: model || "gpt-4o-mini",
        messages: [
          { role: "system", content: systemPrompt || DEFAULT_SYSTEM },
          ...chat.messages.map((m) => ({ role: m.role, content: m.content })),
        ],
        temperature: 0.7,
      }),
    });
    if (!res.ok) {
      let detail = "";
      try {
        const j = await res.json();
        detail = j.error?.message || JSON.stringify(j);
      } catch (_) {
        detail = await res.text();
      }
      throw new Error(`API ${res.status}: ${detail}`);
    }
    const data = await res.json();
    const text = data.choices?.[0]?.message?.content;
    if (!text) throw new Error("Réponse API vide.");
    return text.trim();
  }

  async function nativeReply(chat) {
    if (!window.HexaNative || !window.HexaNative.ready()) {
      return null;
    }
    const last = chat.messages[chat.messages.length - 1]?.content || "";
    const sys = (state.settings && state.settings.systemPrompt) || DEFAULT_SYSTEM;
    const prompt = sys + "\n\nUser: " + last + "\nAssistant:";
    try {
      const result = window.HexaNative.generate(prompt);
      return result || null;
    } catch (e) {
      console.warn("Native inference failed", e);
      return null;
    }
  }

  async function getReply(chat) {
    const last = chat.messages[chat.messages.length - 1]?.content || "";
    const mode = state.settings.mode || "local";

    // Priorité au moteur natif llama.cpp si un modèle est chargé
    if (window.HexaNative && window.HexaNative.ready()) {
      const native = await nativeReply(chat);
      if (native) return native;
    }

    if (mode === "api" && state.settings.apiKey && state.settings.apiKey.trim()) {
      return apiReply(chat);
    }
    if (mode === "ondevice") {
      if (!mlcReady) {
        if (!mlcLoading) await loadOnDeviceModel();
      }
      if (mlcReady) {
        try {
          return await onDeviceReply(chat);
        } catch (err) {
          console.warn("on-device failed, fallback Hexa 1", err);
          await new Promise((r) => setTimeout(r, 150));
          return hexa1(last, chat.messages) + "\n\n_Note : le LLM on-device a échoué. Réponse Hexa 1 de secours._";
        }
      }
      return "Le **LLM on-device** n’est pas encore prêt.\n\nEn attendant, Hexa 1 peut répondre (mode local).";
    }
    await new Promise((r) => setTimeout(r, 180 + Math.random() * 220));
    return hexa1(last, chat.messages);
  }

  /** Affiche la réponse avec un léger effet stream */
  async function streamInto(bubble, text) {
    bubble.innerHTML = "";
    const chunk = Math.max(12, Math.floor(text.length / 40));
    let i = 0;
    while (i < text.length) {
      i = Math.min(text.length, i + chunk);
      bubble.innerHTML = formatContent(text.slice(0, i));
      scrollBottom();
      await new Promise((r) => setTimeout(r, 12));
    }
    bubble.innerHTML = formatContent(text);
  }

  async function sendMessage(text) {
    const content = (text || userInput.value).trim();
    if (!content || streaming) return;

    const chat = ensureChat();
    welcomeEl.classList.add("hidden");
    if (!chat.messages.length) {
      chat.title = content.slice(0, 42) + (content.length > 42 ? "…" : "");
    }

    chat.messages.push({ role: "user", content });
    chat.updatedAt = Date.now();
    userInput.value = "";
    autoResize();
    saveState();
    renderChatList();
    messagesEl.appendChild(buildMessageEl("user", content));
    scrollBottom();

    const typingEl = buildMessageEl("assistant", "", true);
    messagesEl.appendChild(typingEl);
    scrollBottom();
    streaming = true;
    sendBtn.disabled = true;

    try {
      const reply = await getReply(chat);
      const bubble = typingEl.querySelector(".bubble");
      await streamInto(bubble, reply);
      chat.messages.push({ role: "assistant", content: reply });
      chat.updatedAt = Date.now();
      saveState();
      scrollBottom();
    } catch (err) {
      typingEl.remove();
      messagesEl.appendChild(
        buildMessageEl(
          "assistant",
          "Erreur : " + (err.message || String(err)) + "\n\nRepasse en mode local (Hexa 1) ou vérifie l’API."
        )
      );
      scrollBottom();
    } finally {
      streaming = false;
      autoResize();
    }
  }

  function newChat() {
    currentId = null;
    session = { lang: null, lastDomain: null, project: null };
    renderMessages();
    renderChatList();
    closeSidebar();
    userInput.focus();
  }

  function deleteChat(id) {
    state.chats = state.chats.filter((c) => c.id !== id);
    if (currentId === id) currentId = state.chats[0]?.id || null;
    saveState();
    renderMessages();
    renderChatList();
  }

  function openSettings() {
    const modeEl = $("#engineMode");
    const apiFields = $("#apiFields");
    if (modeEl) modeEl.value = state.settings.mode || "local";
    if (apiFields) apiFields.classList.toggle("hidden", (state.settings.mode || "local") !== "api");
    if ($("#localModel") && state.settings.localModel) $("#localModel").value = state.settings.localModel;
    if ($("#apiBase")) $("#apiBase").value = state.settings.apiBase || "";
    if ($("#apiKey")) $("#apiKey").value = state.settings.apiKey || "";
    if ($("#apiModel")) $("#apiModel").value = state.settings.model || "";
    if ($("#systemPrompt")) $("#systemPrompt").value = state.settings.systemPrompt || DEFAULT_SYSTEM;
    settingsModal.classList.remove("hidden");
    closeSidebar();
  }

  function closeSettings() {
    settingsModal.classList.add("hidden");
  }

  function saveSettings() {
    if ($("#engineMode")) state.settings.mode = $("#engineMode").value;
    if ($("#localModel")) state.settings.localModel = $("#localModel").value;
    if ($("#apiBase")) state.settings.apiBase = $("#apiBase").value.trim() || "https://api.openai.com/v1";
    if ($("#apiKey")) state.settings.apiKey = $("#apiKey").value.trim();
    if ($("#apiModel")) state.settings.model = $("#apiModel").value.trim() || "gpt-4o-mini";
    if ($("#systemPrompt")) state.settings.systemPrompt = $("#systemPrompt").value.trim() || DEFAULT_SYSTEM;
    // Si on switch de modèle on-device, forcer un reload
    if (state.settings.mode === "ondevice" && mlcReady) {
      // keep engine; user can reload manually if model id changed
    }
    saveState();
    updateModelLabel();
    closeSettings();
    if (state.settings.mode === "ondevice" && !mlcReady && !mlcLoading) {
      loadOnDeviceModel();
    }
  }

  function openSidebar() {
    sidebar.classList.add("open");
    sidebarOverlay.classList.add("open");
  }
  function closeSidebar() {
    sidebar.classList.remove("open");
    sidebarOverlay.classList.remove("open");
  }

  chatForm.addEventListener("submit", (e) => {
    e.preventDefault();
    sendMessage();
  });
  userInput.addEventListener("input", autoResize);
  userInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });

  $("#newChatBtn")?.addEventListener("click", newChat);
  $("#menuBtn")?.addEventListener("click", openSidebar);
  sidebarOverlay?.addEventListener("click", closeSidebar);
  $("#settingsBtn")?.addEventListener("click", openSettings);
  $("#topSettingsBtn")?.addEventListener("click", openSettings);
  $("#saveSettings")?.addEventListener("click", saveSettings);
  settingsModal?.querySelectorAll("[data-close]").forEach((el) => el.addEventListener("click", closeSettings));
  $("#engineMode")?.addEventListener("change", (e) => {
    $("#apiFields")?.classList.toggle("hidden", e.target.value !== "api");
  });
  $("#clearDataBtn")?.addEventListener("click", () => {
    if (confirm("Effacer l'historique local ?")) {
      state.chats = [];
      currentId = null;
      saveState();
      renderMessages();
      renderChatList();
      closeSettings();
    }
  });
  $("#loadModelBtn")?.addEventListener("click", () => {
    state.settings.mode = "ondevice";
    saveState();
    loadOnDeviceModel();
    closeSidebar();
  });
  $("#bannerLoadBtn")?.addEventListener("click", () => {
    state.settings.mode = "ondevice";
    saveState();
    loadOnDeviceModel();
  });

  document.querySelectorAll(".suggestion").forEach((btn) => {
    btn.addEventListener("click", () => sendMessage(btn.dataset.prompt));
  });

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e;
    installBtn?.classList.remove("hidden");
  });
  installBtn?.addEventListener("click", async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    installBtn.classList.add("hidden");
  });

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }

  updateModelLabel();
  renderChatList();
  renderMessages();
  autoResize();
})();
