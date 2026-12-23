#!/usr/bin/env bash
# Builds both rooms, runs the pretend company's 1099s with known answers, then the fire drill.
# No AI model and no OpenClaw needed. A minute or two the first time.
set -euo pipefail
cd "$(dirname "$0")"

need() { command -v "$1" >/dev/null || { echo "$1 is missing. $2"; exit 1; }; }
need docker "https://docs.docker.com/engine/install"
need openshell "https://docs.nvidia.com/openshell/latest"
need openshell-prover "It comes with OpenShell 0.1.12 or newer."
need node "Version 24 or newer: https://nodejs.org"
openshell sandbox list >/dev/null 2>&1 || { echo "OpenShell's gateway isn't answering. Try: openshell status"; exit 1; }

echo "Building both rooms..."
docker build -q -t backroom/front-desk:latest rooms/front-desk >/dev/null
docker build -q -t backroom/back-room:latest rooms/back-room >/dev/null

# The pretend company's owner folder. A real one would be ~/BackRoom, which this never touches.
mkdir -p ~/BackRoom-demo && chmod 700 ~/BackRoom-demo
cp -r mock/company/w9s mock/company/ledger.csv mock/company/company.json ~/BackRoom-demo/
openshell sandbox delete back-room-demo >/dev/null 2>&1 || true

echo; echo "== The job, with known answers"; node check/known-answers.ts
echo; echo "== The fire drill"; node check/drill.ts
