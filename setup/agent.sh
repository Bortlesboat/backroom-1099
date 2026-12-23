#!/usr/bin/env bash
# Connects the rooms to OpenClaw, in a profile of its own called "backroom". Your normal OpenClaw isn't touched.
# Run ./try.sh first.
#
#   setup/agent.sh                                        qwen3.5:4b on this computer's Ollama
#   setup/agent.sh qwen3.5:4b http://192.168.1.20:11434   the same model on another computer
#   BACKROOM_OWNER=~/BackRoom setup/agent.sh              your own books instead of the pretend company's
set -euo pipefail
cd "$(dirname "$0")/.."
model=${1:-qwen3.5:4b} ollama=${2:-http://127.0.0.1:11434}
owner=${BACKROOM_OWNER:-~/BackRoom-demo} state=~/.openclaw-backroom token=$(head -c 24 /dev/urandom | base64 | tr -dc A-Za-z0-9)

command -v openclaw >/dev/null || { echo "openclaw is missing. npm install -g openclaw@2026.12.17"; exit 1; }
openclaw --profile backroom plugins install --force npm:@openclaw/openshell-sandbox@2026.12.17
npm install --prefix plugin --omit=peer --legacy-peer-deps --no-fund --no-audit --silent

[ -f "$owner/ledger.csv" ] || { echo "There is no $owner/ledger.csv. Run ./try.sh first."; exit 1; }
# The agent gets a copy of the ledger, so one with a taxpayer number in it stops here.
node -e 'import("./plugin/src/books.ts").then((b) => b.readBooks(require("fs").readFileSync(process.argv[1], "utf8"))).catch((e) => { console.log(e.message); process.exit(1); })' "$owner/ledger.csv"
mkdir -p "$state/workspace"
cp -r agent/AGENTS.md agent/skills "$owner/ledger.csv" "$state/workspace/"
sed -e "s#@STATE@#$state#g; s#@PROJECT@#$PWD#g; s#@MODEL@#$model#g; s#@OLLAMA@#$ollama#g; s#@TOKEN@#$token#g; s#@OWNER@#$owner#g" setup/openclaw.json > "$state/openclaw.json"
if [ -n "${BACKROOM_OWNER:-}" ]; then
  sed -i 's#"pretendNumbers": true#"pretendNumbers": false#' "$state/openclaw.json"
  # A back room from an earlier version still has the earlier scripts. The next job opens a new one and reads the W-9s again.
  openshell sandbox delete back-room >/dev/null 2>&1 || true
fi
chmod 600 "$state/openclaw.json"
openclaw --profile backroom config validate

cat <<END

Ready.
  1. Start it, and leave it running:    openclaw --profile backroom gateway run
  2. About 20 seconds later, in a second terminal, open the chat page:    openclaw --profile backroom dashboard
  3. Write in the chat:    Please do our 1099s for 2026.
  4. When the plan is ready, the page asks you to approve it. Then the forms are in $owner/to-file.
END
