# XIX – IA Core (version de démarrage locale)

Cette archive contient le site XIX, son serveur Flask et le logo fourni.

## 1. Prérequis
- Python 3.10 ou plus récent
- Une clé OpenRouter pour utiliser le chat IA

## 2. Installation sous Windows
Ouvre PowerShell dans ce dossier (`XIX`), puis exécute :

```powershell
py --version
py -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
```

Si PowerShell bloque l'activation, utilise directement :
```powershell
.venv\Scripts\python.exe -m pip install -r requirements.txt
```

## 3. Configuration
Copie `env.example` vers `.env`, puis remplis au minimum :
- `SECRET_KEY` : une longue valeur aléatoire privée
- `OPENROUTER_KEY` : ta clé OpenRouter
- `XIX_MODEL` : un identifiant de modèle disponible sur OpenRouter

Ne partage jamais `.env` et ne l'envoie jamais sur GitHub.

## 4. Démarrage
Dans PowerShell :
```powershell
python app.py
```
Puis ouvre http://127.0.0.1:5000

Arrête le serveur avec Ctrl+C.

## État actuel et limites
- Le compte email et les conversations sont stockés localement dans `xix.db` (SQLite).
- Supabase n'est PAS encore connecté dans cette version.
- Les connexions Google/Microsoft ne fonctionnent qu'après configuration OAuth.
- Les onglets Image et Modèle 3D préparent des instructions avec l'IA ; ils ne génèrent pas encore directement des fichiers image ou 3D.
- Cette version est destinée aux tests locaux, pas à une publication publique. Avant déploiement, il faudra notamment sécuriser les sessions, ajouter des protections adaptées aux requêtes, configurer HTTPS, les quotas et les règles de données.

## Fichiers
- `app.py` : serveur Flask et API
- `static/index.html` : interface
- `static/logo.png` : logo XIX
- `env.example` : exemple de configuration
- `requirements.txt` : dépendances Python
