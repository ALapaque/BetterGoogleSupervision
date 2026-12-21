# Nest Cam

PWA perso pour les caméras Google Nest : live WebRTC, historique d'événements, notifications filtrées.

- `web/` : Angular 22 (zoneless, signals, standalone), déployé sur Vercel
- `functions/` : Firebase Functions v2 (TypeScript), région `europe-west1`
- Firestore `europe-west1`, bucket média `gs://<projet>-media` en `us-central1` (quota gratuit), rétention 30 jours
- Pub/Sub : topic `sdm-events` dans notre projet, `sdm-publisher@googlegroups.com` publisher
- Secrets (Secret Manager) : `SDM_OAUTH_CLIENT_SECRET`, `SDM_REFRESH_TOKEN`

## Mise en place

1. `gcloud auth login`, `gcloud auth application-default login`, `firebase login`
2. `./scripts/setup-infra.ps1 -ProjectId <id> -BillingAccount <compte>` (idempotent : projet, Blaze, budget 1 €, APIs, Firestore, bucket, topic, secrets)
3. Manuel : écran de consentement + client OAuth « Application Web » (redirect URI `https://www.google.com`), projet Device Access avec ce client et le topic `projects/<id>/topics/sdm-events`
4. Remplir `functions/.env` (voir `functions/.env.example`)
5. `node scripts/sdm-authorize.mjs` : autorisation PCM, refresh token → Secret Manager, liste des appareils

Aucun secret dans le repo ni dans le front : le token Google reste côté functions.
