# HexaLion AI

Application Android locale avec **Hexa 1** (moteur natif llama.cpp + fallback JavaScript).

## Hexa 1

- **Modèle recommandé** : Qwen2.5-7B-Instruct Q4_K_M (~4,7 Go)
- Téléchargement au premier lancement
- Inférence native via llama.cpp
- Fallback JS disponible immédiatement

## Structure

```
app/
├── src/main/
│   ├── java/com/hexalion/ai/
│   │   ├── MainActivity.java      # WebView + pont natif
│   │   └── HexaNative.java        # Interface llama.cpp
│   └── assets/www/                # Interface web
│       ├── index.html
│       ├── app.js                 # Hexa 1 (JS) + logique chat
│       └── styles.css
```

## Build

```bash
cd HexaLionAI
./gradlew assembleDebug
```

APK généré dans `app/build/outputs/apk/debug/`.

## Utilisation

1. Installe l’APK
2. Appuie sur **Télécharger Hexa 1 (7B)**
3. Une fois le modèle téléchargé (~4,7 Go), Hexa 1 tourne en local

## Dépendances

- `net.ladenthin:llama-android:6.0.0` (llama.cpp précompilé)
- AndroidX

## Licence

MIT
