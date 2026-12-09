---
title: Botão Entrar sumia quando o servidor demorava mais de 3 s ou o navegador não tinha IndexedDB
author: Joaopaulodf52
date: 2026-12-09
branch: login-visivel
cost: { minutes: 5, tokens: 134702 }
id: l-eebefdd1
scope: repo
status: active
src: agent
touches:
  - public/index.html
---

## Decided
- A abertura do painel espera no máximo 3 s por /api/info. Quando a resposta chega depois disso, ela é aplicada (atualizarConta/mostrarConta) em vez de ser ignorada; antes o botão Entrar ficava escondido até recarregar a página.
- A espera usa Promise.allSettled: sem IndexedDB (janela anônima, TV), lerBiblioteca falha na hora e o Promise.all cortava a espera pelo servidor.
- Com o servidor respondendo "contas": false (pasta de dados sem gravação pelo uid 1000), o botão fica apagado (borda tracejada) e explica o motivo ao clicar, em vez de sumir: quem vê a tela não tinha como saber por que não havia login.

## Watch out
- Reprodução: proxy que atrasa /api/info em 4,5 s na frente do servidor e Chrome headless por CDP (node 26 tem WebSocket global). Não recarregar a página quando a resposta chega tarde: com servidor sempre lento isso vira laço.

In the code: public/index.html (infoOk, CONTAS_OFF_MSG, mostrarConta, retomada no fim do script).
