---
title: "Extensão Interação: pedidos em fila, ponte só nos endereços do painel e escolha lembrada só na aba"
author: Joaopaulodf52
date: 2026-12-10
branch: extensao
cost: { minutes: 40, tokens: 115731 }
id: l-ea9132d8
scope: repo
status: active
src: agent
touches:
  - complemento/fundo.js
  - public/index.html
  - teste-navegador/interacao-painel.js
  - teste-navegador/interacao.js
  - server.js
  - test.js
  - complemento/estilo.css
  - complemento/icones/128.png
  - complemento/icones/16.png
  - complemento/icones/32.png
---

## Decided
- A extensão processa os pedidos em fila (emFila no fundo.js). Ao recarregar o painel, o "reset" que a ponte manda no começo da página e o "ligar" que o painel manda logo depois (religar pela sessionStorage) se cruzavam: o ligar consulta as opções antes de aplicar, e o reset chegava por último e desligava. Falhava cerca de 1 em 3 rodadas do teste.
- A ponte (pagina.js) é registrada por chrome.scripting.registerContentScripts só nos hosts das opções, e não mais em todas as páginas. O padrão não leva a porta; a ponte confere a origem inteira.
- A escolha de ligar fica na sessionStorage: as recargas automáticas da TV (deploy, servidor de volta) religam; aba nova ou navegador reiniciado começam desligados, como o usuário pediu ("se não clicar, opera no padrão").
- Sem loja do Chrome por decisão do usuário (10/12/2026): download pela janela Extensão do painel e "Carregar sem compactação".

## Watch out
- Logo depois de criada uma aba por CDP, Runtime.evaluate pode responder "Cannot find default execution context": o teste tenta de novo.

In the code: complemento/fundo.js (emFila, registrarPonte, alternarAba), public/index.html (religar, CHAVE_INTERACAO, recarregar(forcar)).
