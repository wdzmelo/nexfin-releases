#!/usr/bin/env bash
# Gera os arquivos que vão para o GitHub Releases (repositório nexfin-releases):
#   NexFin-Setup-X.Y.Z.exe  e  NexFin-Setup-X.Y.Z.exe.sha256
# Uso: npm run dist:win && bash scripts/make-release.sh
set -euo pipefail
cd "$(dirname "$0")/.."
V=$(node -p "require('./package.json').version")
EXE="dist-desktop/NexFin-Setup-$V.exe"
[ -f "$EXE" ] || { echo "Falta $EXE (rode npm run dist:win)"; exit 1; }
mkdir -p release
cp "$EXE" release/
( cd release && sha256sum "NexFin-Setup-$V.exe" > "NexFin-Setup-$V.exe.sha256" )
echo "Pronto em release/: NexFin-Setup-$V.exe e .sha256"
echo "Publicar: gh release create v$V release/NexFin-Setup-$V.exe release/NexFin-Setup-$V.exe.sha256 --repo wdzmelo/nexfin-releases --title \"NexFin $V\" --notes \"...\""
