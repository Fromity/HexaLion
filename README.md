# HexaLion AI

Application Android locale avec **Hexa 1 v8.0** (moteur JavaScript + modèle GGUF ~4B via llama.cpp).

## Hexa 1

- **Moteur local 8.0** : intentions, mémoire, raisonnement, base de connaissances
- **Modèle recommandé** : Qwen3-4B-Instruct-2507 Q4_K_M (~2,5 Go, ~4B paramètres)
- Téléchargement au premier besoin, puis inférence native hors ligne
- Fallback JS immédiat si le modèle n'est pas chargé
- Recherche web optionnelle (Wikipedia + DuckDuckGo), avec sources

## Structure

```
app/src/main/
  java/com/hexalion/ai/   # WebView, llama.cpp, recherche
  assets/www/             # UI + moteur Hexa 1
tests/hexa-harness.js
```

## Build

```bash
gradle assembleDebug
```

## Tests moteur

```bash
node tests/hexa-harness.js
```

## Licence

MIT
