# Botão "Interação" e complemento para abrir sites que bloqueiam iframe

Aprovado pelo usuário em 10/12/2026 ("Siga com sua escolha… o usuário deve clicar em um botão interação que aí sim ativaria"; "Prossiga").

## Por quê
O usuário quer pôr nas áreas sites como WhatsApp Web, Outlook e Google e interagir (clicar, digitar, fazer login)
na área que quiser. Esses sites mandam `X-Frame-Options` / CSP `frame-ancestors` e o navegador os deixa em branco
dentro do painel. O painel sozinho não muda isso, e o proxy do painel não serve: Google, Microsoft e WhatsApp
bloqueiam login por intermediário, e as sessões passariam pelo servidor (o formato de um ataque de phishing).

## Objetivos
- Botão **Interação** na barra da exibição. Desligado (padrão, inclusive ao abrir/recarregar a página): o painel
  funciona exatamente como hoje.
- Ligado: um complemento do navegador (Chrome/Edge) deixa os sites aparecerem nas áreas; as áreas recarregam;
  clicar numa área já pausa a rotação (comportamento existente).
- Desligar: a liberação sai e as áreas recarregam (os sites que bloqueiam voltam a ficar em branco).
- Sem complemento: o botão explica como instalar.
- Complemento baixado do próprio painel (`/complemento.zip`), passo a passo no manual.

## Não-objetivos / anti-objetivos
- Nada de proxy para esses sites; nada passa pelo servidor do painel.
- O complemento não pode agir fora do painel: nenhum outro site consegue ligá-lo, e ele só vale na aba do painel.
- Não lembra o estado ligado entre aberturas da página (escolha do Claude, aceita no desenho).

## Abordagens consideradas
1. **Complemento (escolhida):** regras de sessão do `declarativeNetRequest` que removem `X-Frame-Options` e
   `Content-Security-Policy` das respostas `sub_frame` **só na aba do painel** (`tabIds`), ligadas e desligadas pela
   página via script de conteúdo. Funciona com o login direto no site.
2. Proxy reverso no servidor: descartado (bloqueado pelos sites, sessões no servidor, cara de phishing).
3. Janelas reais do navegador lado a lado por um agente na máquina da TV: produto diferente, mais pesado.

## Desenho
- `complemento/` (Manifest V3): `manifest.json`, `fundo.js` (service worker), `pagina.js` (script de conteúdo),
  `opcoes.html`/`opcoes.js` (endereço do painel).
  - Permissões: `declarativeNetRequest`, `storage`, host `http://*/*`, `https://*/*`
    (o `modifyHeaders` exige permissão de host no destino e na origem).
  - O script de conteúdo roda no quadro principal de qualquer página, mas só responde se a origem estiver na lista
    de endereços do painel (opções). A página fala com ele por eventos no `document` (um iframe de outro site não
    consegue disparar eventos no documento do painel); o fundo confere de novo a origem do remetente.
  - Ligar: regra de sessão por aba (`tabIds: [aba]`, `resourceTypes: ["sub_frame"]`) que remove `x-frame-options`,
    `content-security-policy`. Cobre os redirecionamentos de login (outlook → login.microsoftonline.com) porque vale
    para qualquer quadro daquela aba. Desligar, recarregar ou fechar a aba: remove a regra.
- Painel (`public/index.html`): botão no `#fab`, estado aceso visível; detecta o complemento; liga/desliga e
  recarrega as áreas.
- Servidor: monta `/complemento.zip` na memória a partir de `complemento/` (zip sem compressão, `zlib.crc32`).

## Limites (ditos ao usuário)
- Sites com bloqueio por script (ex.: login do Google) podem recusar mesmo assim: ↗ abre em aba para entrar.
- Cookies de terceiros precisam estar permitidos para o endereço do painel (manual explica).
- Com Interação ligada, os sites dentro das áreas ficam sem a CSP deles (só naquela aba).
- O teste com as contas reais é do usuário; aqui se testa com páginas locais que bloqueiam iframe.
