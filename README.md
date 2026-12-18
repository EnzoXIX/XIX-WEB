# XIX Server

Serveur Node.js 20+ avec interface de test et API de chat via OpenRouter.
Ce projet utilise un modèle hébergé par OpenRouter : il ne contient pas de modèle entraîné ni de poids propres.

## Local
Définir OPENROUTER_API_KEY dans l’environnement, puis `npm start`. Ouvrir http://localhost:3000.
OPENROUTER_MODEL est facultatif (défaut : openrouter/free).

## Render
Créer un Web Service depuis le dépôt GitHub. Runtime Node, build `npm install`, start `npm start`. Choisir Free si disponible. Ajouter OPENROUTER_API_KEY dans Environment, jamais dans GitHub. Facultatif : OPENROUTER_MODEL.
Ouvrir l’URL publique du service pour tester. GET /health vérifie la configuration. POST /api/chat accepte {"message":"Bonjour","history":[]}.
La clé est uniquement côté serveur. Les messages sont envoyés à OpenRouter. Le modèle gratuit peut être limité ou indisponible. Des frais peuvent s’appliquer selon le modèle choisi.

## Limites
Cette version de test adapte le chat texte du fichier original. Elle ne contient pas la génération d’images, l’analyse vidéo/photo ni la mémoire locale de l’original. Le modèle n’est pas entraîné par ce serveur. Pour une mise en production, ajouter authentification, quotas persistants par utilisateur et modération adaptée. La limite en mémoire est rudimentaire et peut partager un quota derrière un proxy. Ne pas exposer un service payant sans protection.
