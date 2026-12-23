#!/bin/sh
# Healthcheck go2rtc : "unhealthy" si le flux Nest est ouvert mais ne reçoit plus rien.
# Google peut garder la connexion WebRTC ouverte sans plus envoyer d'images (vu sur la sonnette) ;
# go2rtc ne le détecte pas. L'état "unhealthy" fait redémarrer le conteneur par autoheal.
J=$(curl -sf -m 10 -u "$RTSP_USER:$RTSP_PASS" "http://127.0.0.1:1984/api/streams?src=cam") || exit 1
# Pas de producteur Nest (personne ne regarde, ou caméra coupée dans Google Home) : rien à surveiller.
echo "$J" | jq -e '[.producers[]? | select(.format_name // "" | startswith("nest"))] | length > 0' >/dev/null || { rm -f /tmp/hc; exit 0; }
B=$(echo "$J" | jq '[.producers[]? | select(.format_name // "" | startswith("nest")) | .bytes_recv // 0] | max')
P=$(cat /tmp/hc 2>/dev/null || echo -1)
echo "$B" > /tmp/hc
[ "$B" != "$P" ]
