---
title: "Extensão já sai configurada pelo download, recarrega as abas do painel ao instalar e a TV não recarrega com alguém usando uma área"
author: Joaopaulodf52
date: 2026-12-10
branch: revisao-2
cost: { minutes: 19, tokens: 264804 }
id: l-86d21dc0
scope: repo
status: active
src: agent
touches:
  - test.js
  - public/util.js
  - teste-navegador/interacao.js
  - public/index.html
  - server.js
  - complemento/fundo.js
  - teste-navegador/roda.sh
---

## Decided
- O botão Baixar da janela Extensão pede `complemento.zip?painel=<location.origin>`. O servidor monta o zip a cada download e acrescenta `painel.json` só quando o valor é exatamente uma origem http(s) com o mesmo host do pedido (cabeçalho Host). A origem vem do navegador porque atrás do proxy reverso o servidor não sabe se é https. O Host conferido impede que um link de outro site gere uma extensão que age no endereço dele.
- Ao instalar ou atualizar, a extensão guarda o endereço do `painel.json`, registra a ponte e recarrega as abas do painel. Na atualização, a ponte antiga fica órfã ("Extension context invalidated") e a página não fala mais com a extensão até recarregar. A aba recarregada religa a Interação pelo sessionStorage.
- Recarregar ou remontar a exibição inteira (deploy, painel alterado em outra TV, proxies da conta) passa por `quandoLivre`: com o foco num iframe, espera a pessoa soltar a área, no máximo 30 min. O teto existe porque uma TV esquecida com o foco dentro de uma área de item único nunca pausa e nunca receberia o deploy.
- Ligar ou desligar a Interação recarrega também a área pausada (`recarregar(true)` ignora a pausa). Antes, a área que a pessoa estava tentando usar ficava em branco até a rotação.

## Tried and ruled out
- Injetar a ponte nas abas abertas com `chrome.scripting.executeScript`, em vez de recarregar: a ponte órfã da versão anterior continua ouvindo o `document` e responde primeiro com erro.
- Trocar a área de um site bloqueado por um cartão explicativo quando a Interação está desligada: a lista de sites é heurística, e um falso positivo esconderia um site que abre. Ficou só a etiqueta na configuração e o aviso ao iniciar.

## Watch out
- O selo "Interação ligada" fica embaixo à esquerda. Em cima à esquerda ele cobria o aviso "Em uso" da área 1.
- `precisaInteracao` (util.js) é uma lista conservadora: Maps embed e calendário publicado do Outlook ficam de fora.

In the code: server.js `painelDoPedido`, complemento/fundo.js `enderecoDoDownload` e onInstalled, public/index.html `quandoLivre`/`executarAdiado`, teste-navegador/roda.sh (carrega a extensão com painel.json).
