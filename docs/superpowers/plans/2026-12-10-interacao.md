# Botão Interação + complemento — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** botão "Interação" na exibição que, com o complemento instalado, deixa sites que bloqueiam iframe aparecerem nas áreas; desligado, o painel fica como hoje.

**Architecture:** complemento MV3 (`complemento/`) com regra de sessão `declarativeNetRequest` por aba; a página do painel fala com ele por eventos no `document`; o servidor entrega `/complemento.zip` montado na memória.

**Tech Stack:** Node 26 sem dependências (servidor e testes), HTML/JS puro, Chrome/Edge MV3; teste de navegador com `zenika/alpine-chrome:124` por CDP.

**Spec:** `docs/superpowers/specs/2026-12-10-interacao-design.md`

## Global Constraints
- Desligado é o padrão em toda abertura da página; nada é lembrado.
- O complemento só age na aba cuja origem está nas opções; iframe ou outro site não liga.
- Nenhum tráfego dos sites passa pelo servidor do painel.
- Textos da interface em português, sem dependências novas.
- CSP do painel: scripts inline têm hash calculado pelo servidor; nada de `eval`/script externo.

## Review Focus
1. Iframe de outro site dentro do painel tentando ligar a Interação (evento/postMessage) — não pode ligar.
2. Recarregar/fechar a aba com Interação ligada — a regra some; a página volta desligada.
3. Duas abas do painel — ligar numa não libera a outra (`tabIds`).
4. Complemento sem endereço configurado — não age e o botão do painel orienta.
5. Área pausada (em uso) ao ligar/desligar — não perde o que está digitado sem aviso (recarrega só áreas não pausadas; as pausadas recarregam quando soltas).

---

### Task 1: complemento + teste de navegador
**Files:** Create `complemento/manifest.json`, `complemento/fundo.js`, `complemento/pagina.js`, `complemento/opcoes.html`, `complemento/opcoes.js`; Test `teste-navegador/interacao.js`, `teste-navegador/roda.sh`.

**Interfaces — Produces (protocolo página ↔ complemento):**
- Página dispara `document.dispatchEvent(new CustomEvent("gti-interacao", {detail: {pedido: "ligar"|"desligar"|"estado", id}}))`.
- Complemento responde `CustomEvent("gti-interacao-resposta", {detail: {id, ok, ligado, erro?}})`; ao carregar marca `document.documentElement.dataset.gtiInteracao = "<versão>"` e dispara `gti-interacao-pronto`.
- Opções: `chrome.storage.local` `{paineis: ["https://dashboard.exemplo"]}` (origens).

- [ ] Step 1: `teste-navegador/interacao.js` (node, CDP): servidor do painel de mentira em `127.0.0.1:P` com iframe para `localhost:Q/bloqueado` (XFO DENY + CSP frame-ancestors 'none'); asserts: desligado → quadro com erro (`Page.getFrameTree` mostra `unreachableUrl`/chrome-error); `ligar` → recarregar → quadro carregado; página de outra origem pede `ligar` → `ok:false`; iframe tenta via postMessage → continua desligado; recarregar a aba → desligado; outra aba do mesmo painel não liberada.
- [ ] Step 2: rodar `teste-navegador/roda.sh` sem complemento → FAIL (sem `gti-interacao-pronto`).
- [ ] Step 3: implementar o complemento (regra `{id: tabId, priority:1, action:{type:"modifyHeaders", responseHeaders:[remove x-frame-options, remove content-security-policy]}, condition:{tabIds:[tabId], resourceTypes:["sub_frame"]}}` via `updateSessionRules`; limpar em `tabs.onRemoved` e `webNavigation`/`tabs.onUpdated` com `status:"loading"` do quadro principal).
- [ ] Step 4: `roda.sh` → PASS.
- [ ] Step 5: commit.

### Task 2: `/complemento.zip`
**Files:** Modify `server.js`, `Dockerfile` (COPY complemento), `test.js`.
- [ ] Step 1: em `test.js`, `GET /complemento.zip` → 200, `application/zip`, começa com `PK\x03\x04`, contém `manifest.json` cujo conteúdo é igual ao arquivo; FAIL.
- [ ] Step 2: zip "stored" (método 0) com `zlib.crc32`, montado uma vez na subida; `Content-Disposition: attachment; filename="gti-uit-interacao.zip"`.
- [ ] Step 3: `node test.js` PASS; commit.

### Task 3: botão no painel
**Files:** Modify `public/index.html`; Test `teste-navegador/interacao.js` (cenário do painel real).
- [ ] Step 1: cenário no teste: painel real com uma área apontando para o site bloqueado; sem clicar → quadro bloqueado e botão `#b-interacao` sem `.on`; clicar → `.on` e quadro carregado; clicar de novo → bloqueado; sem complemento → clicar mostra toast com o link `/complemento.zip`. FAIL.
- [ ] Step 2: botão no `#fab` (ícone de mão, `title` "Interação: liberar sites que bloqueiam o painel"); com `.on` fica visível sempre (badge); `areas.forEach(a => a.recarregar())` após a resposta; pedido com tempo limite de 2 s.
- [ ] Step 3: PASS; commit.

### Task 4: manual, README, publicação
- [ ] Manual (seção "Interação: WhatsApp, Outlook, Google…": instalar, opções, cookies de terceiros, limites), README; `node test.js` e `roda.sh`; deploy no studypro com backup e tag; PR.
