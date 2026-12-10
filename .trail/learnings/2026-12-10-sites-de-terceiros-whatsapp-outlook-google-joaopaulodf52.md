---
title: "Sites de terceiros (WhatsApp, Outlook, Google) nas áreas só por complemento do navegador ligado pelo botão Interação, nunca por proxy"
author: Joaopaulodf52
date: 2026-12-10
branch: interacao
cost: { minutes: 54, tokens: 322607 }
id: l-b04b688d
scope: repo
status: active
src: agent
touches:
  - README.md
  - public/manual.html
  - public/index.html
  - teste-navegador/interacao-painel.js
  - teste-navegador/interacao.js
  - teste-navegador/roda.sh
  - Dockerfile
  - server.js
  - test.js
  - complemento/fundo.js
---

## Decided
- WhatsApp Web, Outlook e Google bloqueiam iframe. A saída escolhida com o usuário (10/12/2026) é o complemento complemento/ (MV3), ligado só quando a pessoa clica no botão Interação da exibição; desligado é o padrão em toda abertura da página.
- A regra é de sessão e por aba (tabIds + sub_frame) e remove X-Frame-Options e CSP. Por aba e não por domínio porque os logins redirecionam para outros domínios (outlook -> login.microsoftonline.com) e initiatorDomains não acompanha a navegação dentro do quadro.
- A página fala com o complemento por CustomEvent no document com detail em texto JSON: objeto em detail não atravessa do mundo da página para o do script de conteúdo. postMessage é ignorado de propósito, porque iframes das áreas conseguem mandar postMessage para o painel.

## Tried and ruled out
- Proxy reverso desses sites no servidor: os sites bloqueiam login por intermediário, as sessões passariam pelo servidor e o formato é o de um ataque de phishing.

## Watch out
- No teste (zenika/alpine-chrome no Docker), sem --disable-dev-shm-usage a aba do painel trava (Inspector.targetCrashed) ao abrir uma janela modal: o /dev/shm de 64 MB do Docker não basta.
- modifyHeaders exige permissão de host no destino e na origem: por isso host_permissions http/https inteiros; o limite real é a lista de origens nas opções e o tabIds.

In the code: complemento/fundo.js (regra), complemento/pagina.js (ponte), public/index.html (#b-interacao, pedirComplemento), teste-navegador/roda.sh.
