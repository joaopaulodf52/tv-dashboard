#!/bin/sh
# Teste do complemento "Interação" e do botão do painel no Chromium headless, sem rede externa (so loopback).
# O Chromium bloqueia cookies de terceiros (--test-third-party-cookie-phaseout), como um navegador com a opcao ligada.
# Uso (na pasta do painel): sh teste-navegador/roda.sh
set -e
cd "$(dirname "$0")/.."
N=tvt-cdp-$$
# extensao como sai do botao "Baixar" do painel real: os arquivos de complemento/ + painel.json com o endereco dele
EXT=$(mktemp -d); cp -r complemento/. "$EXT"; printf '{"paineis":["http://127.0.0.1:3000"]}' > "$EXT/painel.json"; chmod -R a+rX "$EXT"
trap 'docker rm -f $N >/dev/null 2>&1; rm -rf "$EXT"' EXIT
docker run -d --rm --name $N --network none -v "$EXT:/ext:ro" --entrypoint chromium-browser zenika/alpine-chrome:124 \
  --no-sandbox --headless=new --disable-gpu --disable-dev-shm-usage --test-third-party-cookie-phaseout --remote-debugging-port=9222 --load-extension=/ext --disable-extensions-except=/ext about:blank >/dev/null
# painel de verdade (server.js) na porta 3000 da mesma rede do navegador, para o cenario do botao
docker run --rm --network container:$N -u node -v "$PWD:/src:ro" -w /src -e DADOS_DIR=/tmp/d -e PORT=3000 -e DEPURAR node:26-alpine \
  sh -c 'node server.js >/tmp/painel.log 2>&1 & sleep 1; PAINEL_REAL=http://127.0.0.1:3000 node teste-navegador/interacao.js'
