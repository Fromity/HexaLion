# HexaLion AI

Application Android locale avec **Hexa 1 v7.0** (moteur JavaScript + fallback / inference native llama.cpp).

## Hexa 1

- **Moteur local 7.0** : intentions, mémoire de conversation, raisonnement, base de connaissances
- **Modèle recommandé** : Qwen2.5-7B-Instruct Q4_K_M (~4,7 Go)
- Téléchargement au premier lancement
- Inférence native via llama.cpp si le GGUF est chargé
- Fallback JS disponible immédiatement, même sans modèle

## Structure

```
app/
├── src/main/
│   ├── java/com/hexalion/ai/
│   │   ├── MainActivity.java      # WebView + pont natif
│   │   └── HexaNative.java        # Interface llama.cpp
│   └── assets/www/                # Interface web
│       ├── index.html
│       ├── app.js                 # UI chat + routage
│       ├── hexa/                  # Moteur Hexa 1 v7.0
│       └── styles.css
tests/
└── hexa-harness.js                # Conversations d'exemple (Node)
```

## Build

```bash
gradle assembleDebug
```

APK généré dans `app/build/outputs/apk/debug/`.

## Tests moteur

```bash
node tests/hexa-harness.js
```

## Utilisation

1. Installe l'APK
2. Hexa 1 répond tout de suite, hors ligne
3. Optionnel : télécharge le modèle GGUF (~4,7 Go) pour l'inférence native

## Dépendances

- `net.ladenthin:llama-android:6.0.0` (llama.cpp précompilé)
- AndroidX

## Licence

MIT
