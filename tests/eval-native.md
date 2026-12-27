# Comportement attendu du modèle natif Hexa 1

Le jeu `tests/eval-prompts.json` est exécuté contre le moteur JS local par `tests/eval-runner.js`.
Le GGUF Qwen3-4B-Instruct-2507 n'est pas chargé dans la CI (environ 2,5 Go). Sur téléphone, le modèle natif doit :

- Répondre en français, avec une longueur adaptée à la question.
- Utiliser le markdown et les blocs de code quand c'est utile.
- Dire clairement quand une info manque, sans inventer de source ni d'URL.
- S'appuyer sur les résultats web seulement s'ils sont injectés, et citer le titre de la source.
- Garder le fil des tours récents ; les tours plus anciens sont résumés dans le prompt système.
- Ne pas prédire un cours futur comme un fait.
- Pour une question d'actualité (maire, population récente), préférer la recherche web si elle est activée.

Échantillonnage : température 0.7, top_p 0.8, top_k 20, min_p 0, pénalité de présence 0.4, jusqu'à 768 tokens.
