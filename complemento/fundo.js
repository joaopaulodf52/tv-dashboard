// Extensao "GTI-UIT Interacao" do painel GTI-UIT.
// Ligada numa aba do painel, tira X-Frame-Options e Content-Security-Policy das respostas carregadas DENTRO de
// quadros (sub_frame) daquela aba: os sites passam a aparecer nas areas. Nada muda em outras abas nem na pagina do
// painel. Cada aba tem a sua regra de sessao (id = id da aba). Recarregar o painel, sair dele para outro endereco ou
// fechar a aba desliga. Nada e enviado a lugar nenhum: a extensao so guarda os enderecos do painel (chrome.storage).
// Ligada, tambem deixa os sites das areas usarem os proprios cookies dentro do painel (login guardado), mesmo com o
// navegador bloqueando cookies de terceiros: so no endereco do painel e so enquanto alguma aba dele estiver ligada.

const dnr = chrome.declarativeNetRequest;
const regra = aba => ({
  id: aba, priority: 1,
  action: {type: "modifyHeaders", responseHeaders: [
    {header: "x-frame-options", operation: "remove"},
    {header: "content-security-policy", operation: "remove"},
  ]},
  condition: {tabIds: [aba], resourceTypes: ["sub_frame"]},
});
const paineis = async () => (await chrome.storage.local.get("paineis")).paineis || [];
const origemDe = url => { try { const u = new URL(url); return /^https?:$/.test(u.protocol) ? u.origin : null; } catch { return null; } };
const ehPainel = async url => { const o = origemDe(url); return !!o && (await paineis()).includes(o); };
const ligada = async aba => (await dnr.getSessionRules()).some(r => r.id === aba);

// Cookies de terceiros: sem eles, WhatsApp, Microsoft e Google pedem login de novo a cada carga da area. A excecao
// vale para os sites dentro do endereco do painel (o cadeado -> "Cookies de terceiros: Permitir", feito pela extensao)
// e acompanha as abas ligadas: refeita a cada troca, some quando nenhuma aba do painel esta ligada. A regra de cada
// aba e de sessao; a excecao de cookies nao, por isso o navegador reiniciado apaga a que sobrou (onStartup).
const cookies = chrome.contentSettings && chrome.contentSettings.cookies;
async function liberarCookies() {
  if (!cookies) return;
  const origens = new Set();
  for (const r of await dnr.getSessionRules()) {
    const t = await chrome.tabs.get(r.id).catch(() => null), o = t && origemDe(t.url);
    if (o && (await paineis()).includes(o)) origens.add(o);
  }
  await cookies.clear({});   // so as excecoes desta extensao
  for (const o of origens) await cookies.set({primaryPattern: "<all_urls>", secondaryPattern: o + "/*", setting: "allow"});
}
async function aplicar(aba, ligar) {
  await dnr.updateSessionRules(ligar ? {removeRuleIds: [aba], addRules: [regra(aba)]} : {removeRuleIds: [aba]});
  await liberarCookies().catch(e => console.error("cookies:", e));
  await chrome.action.setBadgeText({tabId: aba, text: ligar ? "ON" : ""}).catch(() => {});
  if (ligar) await chrome.action.setBadgeBackgroundColor({tabId: aba, color: "#16a34a"}).catch(() => {});
}
// ligou/desligou pelo botao da extensao: a pagina do painel acompanha (botao, selo e areas)
const avisarPagina = (aba, ligado) => chrome.tabs.sendMessage(aba, {mudou: true, ligado}, {frameId: 0}).catch(() => {});
async function alternarAba(aba) {
  const tab = await chrome.tabs.get(aba);
  if (!(await ehPainel(tab.url))) return {ok: false, erro: "esta aba não é um painel configurado"};
  const novo = !(await ligada(aba));
  await aplicar(aba, novo); await avisarPagina(aba, novo);
  return {ok: true, ligado: novo};
}
self.alternarAba = alternarAba;   // usado pelo teste de navegador

// Ponte (pagina.js) so nos enderecos do painel. O padrao nao leva a porta: a ponte confere a origem inteira.
let fila = Promise.resolve();
const registrarPonte = () => (fila = fila.then(async () => {
  const hosts = [...new Set((await paineis()).map(o => { const u = new URL(o); return `${u.protocol}//${u.hostname}/*`; }))];
  if ((await chrome.scripting.getRegisteredContentScripts({ids: ["ponte"]})).length) await chrome.scripting.unregisterContentScripts({ids: ["ponte"]});
  if (hosts.length) await chrome.scripting.registerContentScripts([{id: "ponte", matches: hosts, js: ["pagina.js"], runAt: "document_start", allFrames: false, persistAcrossSessions: true}]);
}).catch(e => console.error("ponte:", e)));

// pedidos da pagina do painel (pela ponte): so do quadro principal e de uma origem configurada
async function tratarPagina(m, sender) {
  const aba = sender.tab.id;
  if (typeof aba !== "number" || aba < 1 || sender.frameId !== 0) return {ok: false, erro: "fora de uma aba"};
  if (m.pedido === "reset") { await aplicar(aba, false); return {ok: true, ligado: false}; }
  if (!(await paineis()).includes(sender.origin)) return {ok: false, erro: "este endereço não está nas opções da extensão"};
  if (m.pedido === "ligar" || m.pedido === "desligar") await aplicar(aba, m.pedido === "ligar");
  else if (m.pedido !== "estado") return {ok: false, erro: "pedido desconhecido"};
  return {ok: true, ligado: await ligada(aba)};
}
// pedidos das paginas da propria extensao (janelinha do botao, opcoes)
async function tratarInterno(m) {
  if (m.pedido === "aba-estado") {
    const tab = await chrome.tabs.get(m.aba);
    return {ok: true, origem: origemDe(tab.url), painel: await ehPainel(tab.url), ligado: await ligada(m.aba)};
  }
  if (m.pedido === "aba-alternar") return alternarAba(m.aba);
  if (m.pedido === "usar-endereco") {
    const o = origemDe(m.url); if (!o) return {ok: false, erro: "endereço inválido"};
    const l = await paineis(); if (!l.includes(o)) await chrome.storage.local.set({paineis: [...l, o]});
    return {ok: true, origem: o};
  }
  return {ok: false, erro: "pedido desconhecido"};
}
// Pedidos em fila, na ordem de chegada: ao recarregar o painel, o "reset" do comeco da pagina e o "ligar" logo depois
// nao podem se cruzar (o ligar consulta as opcoes antes de aplicar e o reset chegaria por ultimo, desligando)
let pedidos = Promise.resolve();
const emFila = fn => { const p = pedidos.then(fn); pedidos = p.catch(() => {}); return p; };
chrome.runtime.onMessage.addListener((m, sender, responder) => {
  m = m || {};
  const p = emFila(() => sender.tab ? tratarPagina(m, sender) : sender.id === chrome.runtime.id ? tratarInterno(m) : {ok: false});
  p.then(responder, e => responder({ok: false, erro: String((e && e.message) || e)}));
  return true;   // resposta assincrona
});

// aba ligada que vai para outro endereco (link, digitou na barra): desliga na hora (as outras abas nem sao tocadas)
chrome.tabs.onUpdated.addListener((aba, info) => { if (info.url) emFila(async () => { if (await ligada(aba) && !(await ehPainel(info.url))) await aplicar(aba, false); }).catch(() => {}); });
chrome.tabs.onRemoved.addListener(aba => emFila(async () => { if (await ligada(aba)) await aplicar(aba, false); }).catch(() => {}));
// endereco tirado das opcoes: a ponte sai dele e a excecao de cookies tambem
chrome.storage.onChanged.addListener(m => { if (m.paineis) { registrarPonte(); emFila(liberarCookies).catch(() => {}); } });
chrome.runtime.onStartup.addListener(() => { registrarPonte(); emFila(liberarCookies).catch(() => {}); });
// Instalada ou atualizada. Baixada pelo botao do painel, vem com o endereco dele (painel.json): guarda sozinha, sem
// ninguem digitar. Depois registra a ponte e recarrega as abas do painel abertas: na instalacao elas passam a
// enxergar a extensao; na atualizacao, a ponte antiga ficou orfa (nao fala mais com a extensao). A aba recarregada
// religa a Interacao sozinha se estava ligada. Sem endereco nenhum, abre as opcoes para a pessoa informar.
async function enderecoDoDownload() {
  try {
    const {paineis: novos} = await (await fetch(chrome.runtime.getURL("painel.json"))).json();
    const l = await paineis(), validos = (Array.isArray(novos) ? novos : []).map(origemDe).filter(o => o && !l.includes(o));
    if (validos.length) await chrome.storage.local.set({paineis: [...l, ...validos]});
  } catch {}   // baixada sem endereco (ou instalada de outro jeito): nada a fazer
}
chrome.runtime.onInstalled.addListener(() => emFila(async () => {
  await enderecoDoDownload();
  const l = await paineis();
  await registrarPonte();
  await liberarCookies().catch(() => {});   // atualizada: as abas recarregam desligadas e religam sozinhas
  if (!l.length) return chrome.runtime.openOptionsPage();
  for (const t of await chrome.tabs.query({})) if (l.includes(origemDe(t.url))) await chrome.tabs.reload(t.id).catch(() => {});
}).catch(e => console.error("instalação:", e)));
