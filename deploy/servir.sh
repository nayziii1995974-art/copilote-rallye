#!/usr/bin/env bash
# Sert la PWA en statique. Rien d'autre : pas de base, pas de secret.
#
# PUBLIE=1 -> port 18000, derriere le proxy HTTPS du serveur.
# Sinon    -> 18003 en tunnel, pour regarder depuis le Mac.
#
# ATTENTION : le port 18000 est le SEUL port publie de la machine. L'occuper
# retire de l'adresse publique ce qui s'y trouvait. Le script le dit avant
# de le faire.
set -euo pipefail

RACINE="${HOME}/projets/copilote-rallye"
SESSION="copilote-rallye"
PUBLIE="${PUBLIE:-0}"
if [[ "$PUBLIE" == "1" ]]; then PORT="${PORT:-18000}"; HOTE="0.0.0.0"
else PORT="${PORT:-18003}"; HOTE="127.0.0.1"; fi

cd "$RACINE"

if [[ "$PUBLIE" == "1" ]]; then
  OCCUPANT="$(tmux ls 2>/dev/null | grep -v "^${SESSION}:" | cut -d: -f1 | tr '\n' ' ' || true)"
  echo "==> Port public 18000"
  echo "    Sessions en cours : ${OCCUPANT:-aucune}"
fi

tmux kill-session -t "$SESSION" 2>/dev/null || true

# Le port ne se libere pas a l'instant ou le processus meurt. Relier tout de
# suite echoue une fois sur deux, et le script rendait alors « HTTP 000 »
# sans que rien n'explique pourquoi.
for _ in $(seq 1 15); do
  ss -tln 2>/dev/null | grep -q ":${PORT}\b" || break
  sleep 1
done

tmux new -d -s "$SESSION" \
  "cd $RACINE && python3 -m http.server $PORT --bind $HOTE"

for _ in $(seq 1 15); do
  CODE=$(curl -s -o /dev/null -w "%{http_code}" "http://127.0.0.1:${PORT}/index.html" || true)
  [[ "$CODE" == "200" ]] && break
  sleep 1
done
if [[ "${CODE:-}" != "200" ]]; then
  echo "    ECHEC (HTTP ${CODE:-aucune reponse})" >&2
  tmux capture-pane -pt "$SESSION" | tail -20 >&2
  exit 1
fi

echo "    OK — HTTP 200 sur ${HOTE}:${PORT}"
echo
echo "Fichiers servis :"
ls -1 *.html *.js *.json *.css *.png 2>/dev/null | sed 's/^/  /'
