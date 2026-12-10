#!/bin/sh
# Teste do complemento "Interação" e do botão do painel no Chromium headless, sem rede externa (so loopback).
# Uso (na pasta do painel): sh teste-navegador/roda.sh
set -e
cd "$(dirname "$0")/.."
N=tvt-cdp-$$
docker run -d --rm --name $N --network none -v "$PWD/complemento:/ext:ro" --entrypoint chromium-browser zenika/alpine-chrome:124 \
  --no-sandbox --headless=new --disable-gpu --remote-debugging-port=9222 --load-extension=/ext --disable-extensions-except=/ext about:blank >/dev/null
trap 'docker rm -f $N >/dev/null 2>&1' EXIT
docker run --rm --network container:$N -u node -v "$PWD:/src:ro" -w /src node:26-alpine node teste-navegador/interacao.js
