// Complemento "Interação" do painel GTI-UIT.
// Ligado numa aba do painel, tira X-Frame-Options e Content-Security-Policy das respostas carregadas DENTRO de
// quadros (sub_frame) daquela aba: os sites passam a aparecer nas areas. Nada muda em outras abas nem na pagina do
// painel. Cada aba tem a sua regra de sessao (id = id da aba); recarregar, sair do painel ou fechar a aba apaga.

const regra = aba => ({
  id: aba, priority: 1,
  action: {type: "modifyHeaders", responseHeaders: [
    {header: "x-frame-options", operation: "remove"},
    {header: "content-security-policy", operation: "remove"},
  ]},
  condition: {tabIds: [aba], resourceTypes: ["sub_frame"]},
});
const dnr = chrome.declarativeNetRequest;
const paineis = async () => (await chrome.storage.local.get("paineis")).paineis || [];
const ligada = async aba => (await dnr.getSessionRules()).some(r => r.id === aba);

async function tratar(m, sender) {
  const aba = sender.tab && sender.tab.id;
  // so o quadro principal de uma aba fala com o complemento (o script de conteudo nao roda em iframes)
  if (typeof aba !== "number" || aba < 1 || sender.frameId !== 0) return {ok: false, erro: "fora de uma aba"};
  if (m.pedido === "reset") { await dnr.updateSessionRules({removeRuleIds: [aba]}); return {ok: true, ligado: false}; }
  if (!(await paineis()).includes(sender.origin)) return {ok: false, erro: "este endereço não está nas opções do complemento"};
  if (m.pedido === "ligar") await dnr.updateSessionRules({removeRuleIds: [aba], addRules: [regra(aba)]});
  else if (m.pedido === "desligar") await dnr.updateSessionRules({removeRuleIds: [aba]});
  else if (m.pedido !== "estado") return {ok: false, erro: "pedido desconhecido"};
  return {ok: true, ligado: await ligada(aba)};
}

chrome.runtime.onMessage.addListener((m, sender, responder) => {
  tratar(m || {}, sender).then(responder, e => responder({ok: false, erro: String((e && e.message) || e)}));
  return true;   // resposta assincrona
});
chrome.tabs.onRemoved.addListener(aba => dnr.updateSessionRules({removeRuleIds: [aba]}).catch(() => {}));
// instalado sem endereco do painel: abre as opcoes para a pessoa informar
chrome.runtime.onInstalled.addListener(async () => { if (!(await paineis()).length) chrome.runtime.openOptionsPage(); });
