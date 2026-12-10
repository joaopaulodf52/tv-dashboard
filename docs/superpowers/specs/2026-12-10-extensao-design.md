# Extensão GTI-UIT Interação: janela de download, extensão completa e correções da exibição

Aprovado pelo usuário em 10/12/2026 ("Pode prosseguir"), depois de recusar a loja do Chrome: "preciso apenas que seja
como uma extensão que seja baixada na interface do sistema, preciso do modal para o download que informe que nenhum
dado de login passa ou é armazenado no servidor".

## Objetivos
- Janela "Extensão" (botão no topo da configuração e o ✋ da exibição): passo a passo, download, versão disponível,
  estado (não detectada / instalada / desatualizada) e quadro de privacidade: nenhum dado de login (usuário, senha,
  cookies, mensagens) passa pelo servidor do painel nem fica guardado nele.
- Extensão 1.1.0: ícones, botão na barra do Chrome com janelinha (estado da aba, ligar/desligar, opções, "usar este
  endereço"), selo ON na aba ligada, opções no visual do painel.
- Roda só nos endereços do painel (script de conteúdo registrado pelas opções, não em todas as páginas). Aba que sai
  do painel para outro endereço desliga na hora.
- Painel: recargas automáticas (deploy, servidor que volta) mantêm a Interação ligada se alguém ligou naquela aba
  (sessionStorage); aba nova ou computador reiniciado começam desligados. Ligar/desligar pela barra do Chrome
  atualiza o painel.
- Área em uso (foco dentro dela) não recarrega sozinha (6 h, rede de volta).

## Não-objetivos
- Loja do Chrome, .crx assinado, política de TI. Fora da loja o Chrome só aceita "Carregar sem compactação" (Modo do
  desenvolvedor), com o aviso dele ao iniciar: dito ao usuário.
- Liberação automática de cookies de terceiros (exigiria a permissão contentSettings): segue manual, explicada.

## Abordagem
Mesma arquitetura do PR #22 (regra de sessão DNR por aba). Muda a forma de injetar a ponte
(`chrome.scripting.registerContentScripts` com os hosts das opções), o desligamento ao sair do painel
(`tabs.onUpdated` com `url`), e entra `action` (popup + selo). `/api/info` passa a dizer a versão da extensão servida.
