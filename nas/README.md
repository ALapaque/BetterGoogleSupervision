# Enregistrement des caméras Nest sur le Synology

Le Synology ouvre lui-même les flux Nest via l'API Device Access (le même projet que Vigie),
les ressert en RTSP local, et **Surveillance Station** les enregistre comme des caméras IP.

```
Google SDM (WebRTC / RTSP) ──> go2rtc (Docker, 1 conteneur par caméra) ──RTSP──> Surveillance Station
```

- Image : [`alexxit/go2rtc:1.11.0`](https://github.com/AlexxIT/go2rtc) (source `nest:`, renouvellement
  automatique du flux 1 min avant son expiration).
- **Un conteneur par caméra** : go2rtc garde l'état du renouvellement dans un objet partagé par
  identifiants OAuth. Avec plusieurs caméras dans le même go2rtc, seule la dernière ouverte serait
  renouvelée et les autres couperaient toutes les 5 min. Un processus par caméra évite ça (~20 Mo de RAM chacun).
- L'audio Opus des caméras WebRTC est converti en AAC (`ffmpeg:cam#audio=aac`, `default_query: mp4`),
  car Surveillance Station ne lit pas l'Opus.

## Surveillance automatique (healthcheck + autoheal)

Google peut garder une connexion WebRTC ouverte sans plus envoyer d'images (vu sur la sonnette le
22/12/2026) : go2rtc reste alors « connecté » à vide et Surveillance Station n'enregistre rien.
Chaque conteneur a donc un healthcheck (`healthcheck.sh`, toutes les 60 s) : si un flux Nest est
ouvert et que son compteur d'octets n'avance plus pendant 3 contrôles, le conteneur passe
« unhealthy » et le conteneur `go2rtc-autoheal` le redémarre (~3-4 min de trou au pire).
Une caméra coupée dans Google Home n'a pas de flux ouvert : elle reste « healthy », pas de boucle.

`autoheal` a accès au socket Docker du NAS (nécessaire pour redémarrer les conteneurs).

## 1. Générer les fichiers (sur le PC, une fois)

Pré-requis : `gcloud` connecté au compte propriétaire, `functions/.env` rempli (comme pour Vigie).

```powershell
node nas/generate-config.mjs
```

Le script lit le client secret et le refresh token dans Secret Manager, fait **un** `devices.list`
et écrit, dans `nas/` :

| Fichier | Contenu | Versionné |
|---|---|---|
| `.env` | identifiants OAuth + utilisateur / mot de passe RTSP (généré une fois, conservé ensuite) | non |
| `config/<camera>.yaml` | config go2rtc d'une caméra | non |
| `docker-compose.yml` | un service par caméra, ports RTSP 8561+ et web 1991+, + autoheal | non |
| `healthcheck.sh` | contrôle « flux figé » (fourni, à copier aussi) | oui |

Il affiche aussi l'URL RTSP de chaque caméra. Les ports suivent l'ordre alphabétique des noms,
donc ils restent stables tant qu'on ne renomme / n'ajoute pas de caméra.

## 2. Déployer sur le Synology (Container Manager)

1. Copier le dossier `nas/` (avec `.env` et `config/`, sans `generate-config.mjs` ni ce README si on veut)
   dans un dossier partagé, par exemple `/volume1/docker/nest-go2rtc/`.
2. **Container Manager > Projet > Créer** : nom `nest-go2rtc`, chemin = ce dossier,
   source = « Utiliser le docker-compose.yml existant ». Valider : les 6 conteneurs démarrent.
3. Vérifier une caméra dans le navigateur : `http://<IP_DU_NAS>:1991` (utilisateur / mot de passe
   = `RTSP_USER` / `RTSP_PASS` de `.env`), stream `cam`, lien « video+audio ».

Les ports 1991+ et 8561+ ne doivent **pas** être ouverts vers Internet (pas de redirection sur la box).

## 3. Ajouter les caméras dans Surveillance Station

Pour chaque caméra : **Caméra IP > Ajouter > Configuration complète**

- Marque : `[User Define]` (Défini par l'utilisateur)
- Chemin : `rtsp://<IP_DU_NAS>:856x/cam`
- Utilisateur / mot de passe : `RTSP_USER` / `RTSP_PASS`
- Transport : TCP

Puis régler l'enregistrement (continu, ou sur détection de mouvement de Surveillance Station).

## Quota Google (partagé avec Vigie)

Device Access limite les commandes (`executeCommand`) par projet. En régime établi, chaque caméra
envoie un `Extend…Stream` toutes les ~4 min : 6 caméras ≈ 1,5 commande/min. Vigie garde donc
largement de la marge. Après une coupure Internet, les 6 conteneurs se reconnectent en même temps :
go2rtc réessaie seul sur 429 (attente 30 s, puis 60 s).

## Limites

- Le flux vient de Google : pas d'enregistrement si Internet tombe, et une petite coupure est
  possible quand Google refuse un renouvellement (go2rtc rouvre alors le flux).
- Toutes les caméras, sonnette « Hall » comprise, sont filaires : le flux continu ne pose pas de
  problème de batterie.
- **Hub Max (Cuisine, Salle de bain)** : en RTSP Google aujourd'hui. Google les fait migrer vers
  l'app Home / WebRTC (échéance annoncée au 25/01/2027) : relancer `node nas/generate-config.mjs`
  après la migration pour basculer leur protocole, puis redéployer le projet.
- Surveillance Station inclut en général 2 licences caméra ; les suivantes sont payantes.
- Si le refresh token est révoqué (`scripts/sdm-authorize.mjs`), relancer le script et redéployer.
