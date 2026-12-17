# XIX – site web (Flask + Supabase + OpenRouter)

## Supabase (une seule fois)
1. supabase.com > New project.
2. SQL Editor : colle le contenu de `supabase.sql` et clique Run.
3. Project Settings > API : copie l'URL, la clé `anon` et la clé `service_role` (secrète !).
4. Authentication > URL Configuration : mets l'adresse de ton site (ex. https://ton-site.onrender.com)
   dans « Site URL » et dans « Redirect URLs ».
5. Authentication > Providers :
   - Email : déjà actif. Pour tester plus vite, tu peux désactiver « Confirm email ».
   - Google : active-le, colle ton Client ID/Secret. Dans la console Google, l'URI de redirection est
     l'adresse affichée par Supabase (https://xxxx.supabase.co/auth/v1/callback).
   - Azure (Microsoft) : active-le, colle l'ID et le secret de ton inscription Azure (comptes personnels inclus),
     avec la même URI de redirection Supabase.

## Render > Environment
OPENROUTER_KEY, XIX_MODEL, SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_KEY
Build : pip install -r requirements.txt — Start : gunicorn --bind 0.0.0.0:$PORT app:app

## En local
Copie env.example en .env, remplis-le, puis `python app.py` et ouvre http://127.0.0.1:5000

Ne mets JAMAIS .env ni la clé service_role sur GitHub.
