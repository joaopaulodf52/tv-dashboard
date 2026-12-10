---
title: "Extensão libera os cookies de terceiros só no endereço do painel enquanto a Interação está ligada; a pausa da área em uso vai a 30 min com ela ligada, porque o…"
author: Joaopaulodf52
date: 2026-12-10
branch: revisao-3
cost: { minutes: 28, tokens: 299913 }
id: l-1415e9d4
scope: repo
status: active
src: agent
touches:
  - README.md
  - complemento/fundo.js
  - complemento/manifest.json
  - public/index.html
  - public/manual.html
  - public/sw.js
  - public/util.js
  - server.js
  - test.js
  - teste-navegador/interacao-painel.js
---

## Decided
- Com a Interação ligada, a extensão cria uma exceção de cookies pelo `chrome.contentSettings.cookies` (primaryPattern `<all_urls>`, secondaryPattern = origem do painel). É o mesmo que o "Cookies de terceiros: Permitir" do cadeado, que antes era passo manual. Sem isso, com o navegador bloqueando cookies de terceiros, WhatsApp/Microsoft/Google pedem login a cada carga da área.
- A exceção acompanha as abas ligadas: é refeita a cada troca (clear + set das origens com regra de sessão) e some quando nenhuma aba do painel está ligada. Ela não é de sessão, por isso o onStartup a apaga. Assim "se não clicar, opera no padrão" continua valendo também para cookies.
- A área em uso (foco num iframe) volta a girar sozinha em 5 min como antes, mas em 30 min com a Interação ligada: quem responde no WhatsApp ou escreve no Outlook não é tirado do site no meio do uso.
- Ligar a Interação com a extensão instalada mais velha que a servida avisa para atualizar.

## Tried and ruled out
- Usar `:hover` da área (mouse sobre o iframe) como sinal de uso, para estender a pausa: o iframe de outro site roda em outro processo e o mouse sobre ele não atualiza o :hover do painel de forma confiável (num teste deu certo, em vários outros a cadeia parou no #display). O painel não tem como saber o que se faz dentro da área.

## Watch out
- O Chromium do teste roda com `--test-third-party-cookie-phaseout` (cookies de terceiros bloqueados). Cookie `Secure` funciona em http://localhost, o que permite testar sem https.
- Política da empresa que bloqueia cookies de terceiros pode prevalecer sobre a exceção da extensão: os textos mandam pedir ao TI.
- No harness, a aba criada por /json/new começa no about:blank, que já está "complete" e nega o localStorage: `aba()` espera a origem pedida.

In the code: complemento/fundo.js `liberarCookies` (chamada em `aplicar`, onStartup, onInstalled e storage.onChanged), complemento/manifest.json (permissão contentSettings, 1.3.0), public/index.html `PAUSA_MAX`/`PAUSA_INTERACAO`/`conferirPausa`, teste-navegador/roda.sh e interacao.js (`usaCookie`).
