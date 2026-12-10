---
title: "Layouts da tela são uma árvore de linhas e colunas, com áreas na ordem de leitura"
author: Joaopaulodf52
date: 2026-12-10
branch: layouts-variados
cost: { minutes: 1, tokens: 890 }
id: l-dfc9f254
scope: repo
status: active
src: agent
touches:
  - public/util.js
  - public/index.html
---

## Decided
Cada layout (forma) é uma árvore de divisões: colunas ou linhas com as divisórias do nó, e áreas nas folhas. A exibição monta flex aninhado a partir dela, e as miniaturas da configuração saem da mesma árvore. Assim, uma forma nova é só uma linha no catálogo, sem CSS novo.
As áreas são numeradas na ordem de leitura, porque a grade 2×2 antiga (CSS grid) já era por linha: área 2 = em cima à direita. Montar a 2×2 como colunas trocaria o conteúdo das TVs já configuradas.
A forma padrão de cada número de áreas não é gravada (tela.forma só aparece quando é outra), para os painéis salvos antes continuarem iguais.

## Watch out
A mesma chave de divisória em dois nós é uma divisória só (na grade, a linha do meio atravessa as colunas): arrastar uma move as duas.
Trocar de forma zera as divisórias: a mesma chave (divX2, por exemplo) significa coisas diferentes em formas diferentes.
flex-grow em frações que somam menos de 1 deixa sobra na tela, por isso a exibição usa inteiros (fração × 10⁴).

In the code: public/util.js (FORMAS, formaDe, divisorias, normalizar), public/index.html (desenhoForma, telaExibicao/monta, aplicarDivisao)
