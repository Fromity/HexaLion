(function (root) {
  "use strict";

  function tryMath(t) {
    var m = String(t).replace(/,/g, ".").match(/(-?\d+(?:\.\d+)?)\s*([\+\-\*\/x×])\s*(-?\d+(?:\.\d+)?)/);
    if (!m) {
      if (/pourcentage|%/.test(t)) {
        var p = t.match(/(\d+(?:\.\d+)?)\s*%\s*(?:de|of)?\s*(\d+(?:\.\d+)?)/i);
        if (p) {
          var r = (parseFloat(p[1]) / 100) * parseFloat(p[2]);
          return "**" + p[1] + "% de " + p[2] + "** = **" + Number(r.toFixed(6)) + "**";
        }
      }
      if (/moyenne/.test(t)) {
        var nums = t.match(/-?\d+(?:[.,]\d+)?/g);
        if (nums && nums.length >= 2) {
          var vals = nums.map(function (n) { return parseFloat(n.replace(",", ".")); });
          var avg = vals.reduce(function (a, b) { return a + b; }, 0) / vals.length;
          return "**Moyenne** de [" + vals.join(", ") + "] = **" + Number(avg.toFixed(6)) + "**";
        }
      }
      return null;
    }
    var a = parseFloat(m[1]), b = parseFloat(m[3]);
    var op = m[2].replace("x", "*").replace("×", "*");
    var r;
    if (op === "+") r = a + b;
    else if (op === "-") r = a - b;
    else if (op === "*") r = a * b;
    else if (op === "/") r = b === 0 ? "Division par zéro" : a / b;
    else return null;
    return "**Calcul**\n`" + a + " " + op + " " + b + " = " + (typeof r === "number" ? Number(r.toFixed(8)) : r) + "`";
  }

  function algoPack(t) {
    if (/fibonacci/.test(t)) {
      return {
        title: "Fibonacci",
        code: "def fib(n: int) -> int:\n    if n < 2:\n        return n\n    a, b = 0, 1\n    for _ in range(2, n + 1):\n        a, b = b, a + b\n    return b\n\nprint([fib(i) for i in range(10)])",
        note: "O(n) temps, O(1) mémoire — mieux que la récursion naïve.",
      };
    }
    if (/binary search|recherche dichotomique/.test(t)) {
      return {
        title: "Binary Search",
        code: "def binary_search(arr, target):\n    lo, hi = 0, len(arr) - 1\n    while lo <= hi:\n        mid = (lo + hi) // 2\n        if arr[mid] == target:\n            return mid\n        if arr[mid] < target:\n            lo = mid + 1\n        else:\n            hi = mid - 1\n    return -1\n\nprint(binary_search([1, 3, 5, 7, 9], 7))",
        note: "Tableau **trié** obligatoire. Complexité O(log n).",
      };
    }
    if (/tri|sort|quicksort|mergesort/.test(t)) {
      return {
        title: "Tri (Python)",
        code: "def quicksort(arr):\n    if len(arr) <= 1:\n        return arr\n    pivot = arr[len(arr) // 2]\n    left = [x for x in arr if x < pivot]\n    mid = [x for x in arr if x == pivot]\n    right = [x for x in arr if x > pivot]\n    return quicksort(left) + mid + quicksort(right)\n\nprint(quicksort([3, 1, 4, 1, 5, 9, 2]))",
        note: "Moyenne O(n log n). Pour la prod: `sorted(arr)` ou Timsort.",
      };
    }
    if (/deux sommes|two sum/.test(t)) {
      return {
        title: "Two Sum",
        code: "def two_sum(nums, target):\n    seen = {}\n    for i, n in enumerate(nums):\n        need = target - n\n        if need in seen:\n            return [seen[need], i]\n        seen[n] = i\n    return []\n\nprint(two_sum([2, 7, 11, 15], 9))",
        note: "Hash map → O(n) au lieu de O(n²).",
      };
    }
    return {
      title: "Pattern algo",
      code: "def solve(data):\n    \"\"\"Clarifier → structure → boucle → résultat.\"\"\"\n    if not data:\n        return None\n    best = data[0]\n    for x in data[1:]:\n        if x > best:\n            best = x\n    return best\n\nprint(solve([3, 1, 4, 1, 5]))",
      note: "Donne l'énoncé exact (entrées/sorties), je code la solution ciblée.",
    };
  }

  function scaffoldApp(t) {
    if (/todo|tâche|tache|task/.test(t)) {
      return {
        title: "Todo App",
        stack: "HTML + JS + localStorage",
        code: "<!DOCTYPE html>\n<html lang=\"fr\"><head>\n<meta charset=\"UTF-8\"/><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"/>\n<title>Hexa Todo</title>\n<style>\nbody{font-family:system-ui;background:#0b0b10;color:#f2f2f7;min-height:100vh;padding:20px;max-width:480px;margin:0 auto}\ninput,button{padding:12px;border-radius:12px;border:0} input{flex:1;background:#14141e;color:#fff} button{background:#f5a524;font-weight:700}\n.row{display:flex;gap:8px} li{list-style:none;padding:12px;background:#14141e;border-radius:12px;margin:8px 0;display:flex;justify-content:space-between}\n</style></head><body>\n<h1>Hexa Todo</h1>\n<div class=\"row\"><input id=\"inp\" placeholder=\"Nouvelle tâche…\"/><button id=\"add\">Ajouter</button></div>\n<ul id=\"list\"></ul>\n<script>\nconst KEY='hexa_todo_v2';\nlet items=JSON.parse(localStorage.getItem(KEY)||'[]');\nconst list=document.getElementById('list'), inp=document.getElementById('inp');\nfunction save(){localStorage.setItem(KEY,JSON.stringify(items));render()}\nfunction render(){list.innerHTML=items.map((it,i)=>`<li><span onclick=\"toggle(${i})\">${it.text}</span><button onclick=\"del(${i})\">×</button></li>`).join('')}\nfunction add(){const t=inp.value.trim();if(!t)return;items.unshift({text:t,done:false});inp.value='';save()}\nfunction toggle(i){items[i].done=!items[i].done;save()}\nfunction del(i){items.splice(i,1);save()}\ndocument.getElementById('add').onclick=add; inp.onkeydown=e=>{if(e.key==='Enter')add()}; render();\n</script></body></html>",
      };
    }
    if (/pomodoro|timer|minuteur/.test(t)) {
      return {
        title: "Pomodoro Timer",
        stack: "HTML + JS",
        code: "<!DOCTYPE html>\n<html lang=\"fr\"><head><meta charset=\"UTF-8\"/><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"/><title>Hexa Pomodoro</title>\n<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#07070b;color:#f2f2f7;font-family:system-ui;text-align:center}#t{font-size:4rem;font-weight:800}button{margin:6px;padding:12px 18px;border:0;border-radius:14px;font-weight:700;background:#f5a524}</style></head><body>\n<div><div id=\"t\">25:00</div><p id=\"mode\">Focus</p><button id=\"start\">Start</button><button id=\"reset\">Reset</button></div>\n<script>\nlet sec=25*60, timer=null, focus=true;\nconst el=document.getElementById('t'), mode=document.getElementById('mode');\nfunction fmt(s){return String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0')}\nfunction tick(){if(sec<=0){clearInterval(timer);timer=null;focus=!focus;sec=focus?25*60:5*60;mode.textContent=focus?'Focus':'Pause';return}sec--;el.textContent=fmt(sec)}\ndocument.getElementById('start').onclick=()=>{if(timer)return;timer=setInterval(tick,1000)};\ndocument.getElementById('reset').onclick=()=>{clearInterval(timer);timer=null;focus=true;sec=25*60;mode.textContent='Focus';el.textContent=fmt(sec)};\nel.textContent=fmt(sec);\n</script></body></html>",
      };
    }
    if (/notes|journal|markdown/.test(t)) {
      return {
        title: "Notes locales",
        stack: "HTML + localStorage",
        code: "<!DOCTYPE html>\n<html lang=\"fr\"><head><meta charset=\"UTF-8\"/><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"/><title>Hexa Notes</title>\n<style>body{margin:0;background:#07070b;color:#f2f2f7;font-family:system-ui;padding:16px}textarea{width:100%;min-height:60vh;background:#12121a;color:#f2f2f7;border:1px solid #222;border-radius:12px;padding:14px;font-size:16px}</style></head><body>\n<h1>Hexa Notes</h1>\n<textarea id=\"n\" placeholder=\"Écris ici…\"></textarea>\n<script>\nconst k='hexa_notes', n=document.getElementById('n');\nn.value=localStorage.getItem(k)||'';\nn.oninput=()=>localStorage.setItem(k,n.value);\n</script></body></html>",
      };
    }
    if (/chat|bot|message/.test(t)) {
      return {
        title: "Mini Chat UI",
        stack: "HTML + JS",
        code: "<!DOCTYPE html>\n<html lang=\"fr\"><head><meta charset=\"UTF-8\"/><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"/><title>Hexa Chat</title>\n<style>body{margin:0;font-family:system-ui;background:#07070b;color:#f2f2f7;height:100vh;display:flex;flex-direction:column}#log{flex:1;overflow:auto;padding:16px}.b{max-width:80%;padding:10px 14px;border-radius:14px;margin:8px 0}.me{background:#1a1a28;margin-left:auto}.bot{background:#14141e}form{display:flex;gap:8px;padding:12px}input{flex:1;padding:12px;border-radius:20px;border:1px solid #222;background:#0e0e15;color:#fff}button{border:0;background:#f5a524;padding:12px 16px;border-radius:20px;font-weight:700}</style></head><body>\n<div id=\"log\"></div>\n<form id=\"f\"><input id=\"i\" placeholder=\"Message…\"/><button>Envoyer</button></form>\n<script>\nconst log=document.getElementById('log');\nfunction add(text,cls){const d=document.createElement('div');d.className='b '+cls;d.textContent=text;log.appendChild(d);log.scrollTop=log.scrollHeight}\ndocument.getElementById('f').onsubmit=e=>{e.preventDefault();const v=i.value.trim();if(!v)return;add(v,'me');i.value='';setTimeout(()=>add('Hexa 1 · reçu.','bot'),280)};\n</script></body></html>",
      };
    }
    if (/quiz|qcm|flashcard/.test(t)) {
      return {
        title: "Quiz simple",
        stack: "HTML + JS",
        code: "<!DOCTYPE html>\n<html lang=\"fr\"><head><meta charset=\"UTF-8\"/><title>Hexa Quiz</title>\n<style>body{font-family:system-ui;background:#07070b;color:#f2f2f7;padding:24px;max-width:480px;margin:0 auto}button{display:block;width:100%;margin:8px 0;padding:14px;border-radius:12px;border:1px solid #333;background:#14141e;color:#f2f2f7;text-align:left}</style></head><body>\n<h1>Hexa Quiz</h1><p id=\"q\"></p><div id=\"opts\"></div>\n<script>\nconst data=[{q:'2+2 ?',a:['3','4','5'],c:1},{q:'HTML = ?',a:['Style','Structure','Base de données'],c:1}];\nlet i=0; const q=document.getElementById('q'), opts=document.getElementById('opts');\nfunction show(){if(i>=data.length){q.textContent='Terminé';opts.innerHTML='';return}const d=data[i];q.textContent=d.q;opts.innerHTML='';d.a.forEach((t,idx)=>{const b=document.createElement('button');b.textContent=t;b.onclick=()=>{i++;show()};opts.appendChild(b)})}\nshow();\n</script></body></html>",
      };
    }
    return {
      title: "Starter Web App",
      stack: "HTML + CSS + JS",
      code: "<!DOCTYPE html>\n<html lang=\"fr\"><head><meta charset=\"UTF-8\"/><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"/><title>Hexa App</title>\n<style>body{font-family:system-ui;margin:0;background:#07070b;color:#f2f2f7;padding:24px}.card{background:#14141e;border-radius:16px;padding:20px;max-width:420px}button{background:#f5a524;border:0;padding:12px 18px;border-radius:12px;font-weight:700}</style></head><body>\n<div class=\"card\"><h1>Hexa App</h1><p>Base propre. Remplace par ta feature.</p><button onclick=\"this.textContent='Hexa 1 ✓'\">Test</button></div>\n</body></html>",
    };
  }

  function codeSnippet(lang, intent) {
    var L = {
      python: {
        def: "from pathlib import Path\n\ndef organize(folder: str) -> dict:\n    root = Path(folder)\n    stats = {}\n    for f in root.iterdir():\n        if f.is_file() and f.suffix:\n            dest = root / f.suffix[1:].upper()\n            dest.mkdir(exist_ok=True)\n            f.rename(dest / f.name)\n            stats[dest.name] = stats.get(dest.name, 0) + 1\n    return stats",
        reverse: "def reverse_string(s: str) -> str:\n    return s[::-1]\n\nassert reverse_string('hexa') == 'axeh'",
        sum: "def add(a, b):\n    return a + b\n\nprint(add(2, 3))",
        api: "import json\nfrom urllib.request import urlopen, Request\n\ndef get_json(url: str) -> dict:\n    req = Request(url, headers={'User-Agent': 'Hexa1/7.0'})\n    with urlopen(req, timeout=15) as r:\n        return json.loads(r.read().decode())",
      },
      javascript: {
        def: "const store = {\n  get(key, fallback = null) {\n    try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; }\n    catch { return fallback; }\n  },\n  set(key, value) { localStorage.setItem(key, JSON.stringify(value)); },\n};",
        reverse: "const reverse = (str) => [...str].reverse().join('');\nconsole.log(reverse('Hexa 1'));",
        sum: "function add(a, b) {\n  return a + b;\n}\nconsole.log(add(2, 3));",
        api: "async function getJson(url, opts = {}) {\n  const res = await fetch(url, opts);\n  if (!res.ok) throw new Error(`HTTP ${res.status}`);\n  return res.json();\n}",
      },
      typescript: { def: "type Task = { id: string; title: string; done: boolean };\n\nexport function toggle(tasks: Task[], id: string): Task[] {\n  return tasks.map((t) => (t.id === id ? { ...t, done: !t.done } : t));\n}" },
      kotlin: { def: "data class Task(val title: String, var done: Boolean = false)\n\nfun main() {\n    val tasks = listOf(Task(\"Hexa 1\"), Task(\"Ship APK\"))\n    tasks.forEach { println(\"${if (it.done) \"✓\" else \"·\"} ${it.title}\") }\n}" },
      java: { def: "import java.util.*;\n\npublic class Main {\n  public static void main(String[] args) {\n    List<String> items = Arrays.asList(\"hexa\", \"lion\", \"ai\");\n    items.stream().map(String::toUpperCase).forEach(System.out::println);\n  }\n}" },
      html: { def: "<!DOCTYPE html>\n<html lang=\"fr\"><head><meta charset=\"UTF-8\" /><title>Hexa</title></head>\n<body><h1>Hexa 1</h1><button>Go</button></body></html>" },
      sql: { def: "SELECT u.id, u.name, COUNT(o.id) AS orders\nFROM users u\nLEFT JOIN orders o ON o.user_id = u.id\nWHERE u.active = 1\nGROUP BY u.id, u.name\nHAVING COUNT(o.id) > 0\nORDER BY orders DESC\nLIMIT 20;" },
      bash: { def: "#!/usr/bin/env bash\nset -euo pipefail\nROOT=\"${1:-.}\"\nfind \"$ROOT\" -type f -name \"*.log\" -mtime -1 -print" },
      php: { def: "<?php\nfunction slugify(string $text): string {\n  $text = strtolower(trim($text));\n  $text = preg_replace('/[^a-z0-9]+/', '-', $text);\n  return trim($text, '-');\n}\necho slugify('Hexa 1 Engine');" },
      go: { def: "package main\nimport \"fmt\"\nfunc reverse(s string) string {\n\tr := []rune(s)\n\tfor i, j := 0, len(r)-1; i < j; i, j = i+1, j-1 { r[i], r[j] = r[j], r[i] }\n\treturn string(r)\n}\nfunc main() { fmt.Println(reverse(\"Hexa1\")) }" },
      rust: { def: "fn reverse(s: &str) -> String { s.chars().rev().collect() }\nfn main() { println!(\"{}\", reverse(\"Hexa1\")); }" },
      csharp: { def: "using System;\nusing System.Linq;\nclass Program {\n  static void Main() {\n    foreach (var x in new[] { \"hexa\", \"lion\", \"ai\" }.Select(i => i.ToUpper()))\n      Console.WriteLine(x);\n  }\n}" },
    };
    var pack = L[lang] || L.javascript;
    if (/invers|reverse|retourne/.test(intent)) return pack.reverse || pack.def;
    if (/addition|somme|add\b|deux nombres/.test(intent)) return pack.sum || pack.def;
    if (/fichier|file|organis/.test(intent)) return pack.def;
    if (/api|fetch|http|requete/.test(intent)) return pack.api || pack.def;
    return pack.def;
  }

  function buildPlan(topic) {
    return [
      "**Objectif** — " + (topic || "clarifier en 1 phrase"),
      "**MVP** — plus petite version utile",
      "**Stack** — 1 langage, outils minimaux",
      "**Découpe**",
      "  1. Structure",
      "  2. Feature cœur",
      "  3. UI basique",
      "  4. Persistance",
      "  5. Test manuel",
      "**Aujourd'hui** — étapes 1–2 seulement",
    ].join("\n");
  }

  function compareThings(t) {
    if (/react.*vue|vue.*react/.test(t)) {
      return "**React vs Vue**\n\nReact : écosystème énorme, JSX, beaucoup d'offres.\nVue : démarrage plus doux, templates guidés.\n\nSi tu vises l'emploi large → React. Si tu veux avancer vite et clean → Vue.";
    }
    if (/python.*js|js.*python|javascript.*python|python.*javascript/.test(t)) {
      return "**Python vs JavaScript**\n\nPython : scripts, data, IA, très lisible.\nJS : le web, le navigateur, Node.\n\nUI web → JS. Data / scripts → Python. Full-stack → les deux.";
    }
    if (/html.*python|python.*html/.test(t)) {
      return "Selon le but : pour **un site**, commence par **HTML** (la structure visible), puis CSS, puis JavaScript. **Python** sert surtout aux scripts, à la data et au serveur.\n\nSi ton objectif est une page web, HTML d'abord. Si c'est automatiser ou analyser, Python d'abord.";
    }
    if (/sql.*nosql|nosql.*sql|mongodb.*postgres/.test(t)) {
      return "**SQL vs NoSQL**\n\nSQL (Postgres) : schéma clair, relations, requêtes riches.\nNoSQL (Mongo) : documents souples.\n\nDonnées liées → SQL. Documents variables → NoSQL.";
    }
    return null;
  }

  function learnPath(t) {
    if (/python/.test(t)) {
      return "**Parcours Python (30 jours)**\n\nS1 bases : variables, if, boucles, fonctions\nS2 listes/dicts, fichiers, erreurs\nS3 modules, venv, petits scripts\nS4 projet : organisateur de fichiers ou todo CLI\n\n45 min / jour > 5 h le dimanche. Dis ton niveau, j'adapte.";
    }
    if (/javascript|js\b|web/.test(t)) {
      return "**Parcours JS Web (30 jours)**\n\nS1 JS + DOM\nS2 events, localStorage\nS3 fetch + petite UI\nS4 projet : todo ou notes offline\n\nEnsuite React si tu veux aller plus loin.";
    }
    if (/android|kotlin/.test(t)) {
      return "**Parcours Android / Kotlin**\n\n1. Kotlin bases\n2. Activity + layout\n3. Navigation simple\n4. Stockage local\n5. Mini-app\n\nAndroid Studio est le point de départ.";
    }
    return "**Méthode pour apprendre**\n\n1. Un objectif visible\n2. Un concept par jour\n3. Reproduire sans regarder\n4. Mini projet dès J7\n\nDis la techno, je sors le plan 30 jours.";
  }

  function archiAdvice(project) {
    return "**Architecture simple**\n\n```\nsrc/\n  ui/\n  domain/\n  data/\n  utils/\n```\n\n1. L'UI ne parle pas directement à l'API brute\n2. Une feature = un dossier quand ça grossit\n3. Noms explicites\n4. Éviter le fichier unique de 2000 lignes\n\nPour **" + (project || "ton projet") + "** : commence UI + data séparés.";
  }

  function textHelp(t) {
    if (/cv|curriculum/.test(t)) {
      return "**CV**\n\n1. Titre = poste visé\n2. Accroche en 2 lignes\n3. Expériences avec impact chiffré\n4. Compétences réelles\n5. 2 projets max\n\nFormule : action + contexte + résultat. Envoie ton parcours brut, je reformule.";
    }
    if (/motivation|candidature/.test(t)) {
      return "**Lettre courte**\n\n1. Pourquoi eux\n2. Pourquoi toi (2 preuves)\n3. Disponibilité\n\n200–250 mots. Colle entreprise + poste + tes points forts.";
    }
    if (/reformul/.test(t)) {
      var quoted = String(t).split(":");
      var src = quoted.length > 1 ? quoted.slice(1).join(":").trim() : "";
      if (/pas dispo demain|pas disponible demain/.test(t)) {
        return "Reformulation : « Je ne suis pas disponible demain. »\n\nVersion plus polie : « Je ne pourrai pas être disponible demain. »";
      }
      if (src) return "Reformulation possible : « " + src.replace(/^je suis pas /, "je ne suis pas ").replace(/\s+/g, " ") + " ».";
      return "Envoie la phrase à reformuler, et le ton voulu : simple, poli, ou plus court.";
    }
    return "**Message efficace**\n\n1. Accroche\n2. Faits + demande\n3. Prochaine étape\n\nEnvoie destinataire, ton, et points clés.";
  }

  root.HexaSkills = {
    tryMath: tryMath,
    algoPack: algoPack,
    scaffoldApp: scaffoldApp,
    codeSnippet: codeSnippet,
    buildPlan: buildPlan,
    compareThings: compareThings,
    learnPath: learnPath,
    archiAdvice: archiAdvice,
    textHelp: textHelp,
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
