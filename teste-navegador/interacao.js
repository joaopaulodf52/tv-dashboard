// Teste do complemento "Interação" no Chromium headless por CDP (node 26: fetch e WebSocket globais, sem dependencias).
// Roda pelo teste-navegador/roda.sh: o Chromium carrega ../complemento e nao tem rede externa.
// "Painel" de mentira em 127.0.0.1:P, "site que bloqueia iframe" em localhost:Q (outro site).
const http = require("http");
const assert = require("assert");
const P = 18000 + Math.floor(Math.random() * 500), Q = P + 1000;
const PAINEL = `http://127.0.0.1:${P}`, SITE = `http://localhost:${Q}`;
const CENARIO_PAINEL = process.env.PAINEL_REAL;   // tarefa 3: endereco do painel de verdade (opcional)

const PAGINA = `<!doctype html><meta charset="utf-8"><title>painel de mentira</title><body><script>
window.carregados = []; window.mudancas = [];
document.addEventListener("gti-interacao-mudou", e => mudancas.push(JSON.parse(e.detail)));
addEventListener("message", e => { if (e.data && e.data.carregou) carregados.push(e.data.carregou); });
window.pedir = p => new Promise(ok => {
  const id = Math.random().toString(36).slice(2);
  const f = e => { const d = JSON.parse(e.detail); if (d.id === id) { document.removeEventListener("gti-interacao-resposta", f); ok(d); } };
  document.addEventListener("gti-interacao-resposta", f);
  document.dispatchEvent(new CustomEvent("gti-interacao", {detail: JSON.stringify({pedido: p, id})}));
  setTimeout(() => ok({semResposta: true}), 2000);
});
window.quadro = src => { const f = document.createElement("iframe"); f.src = src; document.body.appendChild(f); };
</script></body>`;
http.createServer((req, res) => { res.writeHead(200, {"Content-Type": "text/html; charset=utf-8"}); res.end(PAGINA); }).listen(P);

const avisa = nome => `<!doctype html><body>${nome}<script>parent.postMessage({carregou: ${JSON.stringify(nome)}}, "*")</script>`;
http.createServer((req, res) => {
  if (req.url.startsWith("/bloqueado")) {
    res.writeHead(200, {"Content-Type": "text/html", "X-Frame-Options": "DENY", "Content-Security-Policy": "frame-ancestors 'none'"});
    return res.end(avisa("bloqueado"));
  }
  if (req.url.startsWith("/login")) {   // redirecionamento de login para outra pagina que tambem bloqueia
    res.writeHead(302, {Location: "/bloqueado?depois-do-login"}); return res.end();
  }
  if (req.url.startsWith("/cookie")) {   // site que guarda login em cookie: diz se o cookie dele voltou
    const tem = /(^|; )gti=1/.test(req.headers.cookie || "");
    res.writeHead(200, {"Content-Type": "text/html", ...(tem ? {} : {"Set-Cookie": "gti=1; SameSite=None; Secure; Path=/; Max-Age=600"})});
    return res.end(avisa(tem ? "cookie-sim" : "cookie-nao"));
  }
  if (req.url.startsWith("/atacante")) {   // site dentro de uma area tentando ligar a Interacao do painel
    res.writeHead(200, {"Content-Type": "text/html"});
    return res.end(`<!doctype html><body><script>
      for (const m of [{pedido: "ligar", id: "x"}, JSON.stringify({pedido: "ligar", id: "x"})]) parent.postMessage(m, "*");
      try { parent.document.dispatchEvent(new CustomEvent("gti-interacao", {detail: JSON.stringify({pedido: "ligar", id: "x"})})); } catch {}
      parent.postMessage({carregou: "atacante"}, "*");
    </script>`);
  }
  res.writeHead(404); res.end();
}).listen(Q);

const dorme = ms => new Promise(ok => setTimeout(ok, ms));
async function conectar(wsUrl) {
  const ws = new WebSocket(wsUrl); let n = 0; const pend = {};
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend[m.id]) { pend[m.id](m); delete pend[m.id]; }
    if (m.method === "Page.javascriptDialogOpening") console.log("DIALOGO:", m.params.type, m.params.message);
    if (process.env.DEPURAR && m.method && /^(Inspector|Runtime\.exception|Page\.frameNavigated|Page\.loadEventFired)/.test(m.method)) console.log("EV:", m.method, JSON.stringify(m.params).slice(0, 200)); };
  await new Promise((ok, falha) => { ws.onopen = ok; ws.onerror = falha; });
  const cmd = (method, params = {}) => new Promise(ok => { const i = ++n; pend[i] = ok; ws.send(JSON.stringify({id: i, method, params})); });
  const ev = async x => {
    const r = await cmd("Runtime.evaluate", {expression: x, awaitPromise: true, returnByValue: true});
    if (r.error) throw new Error("CDP: " + r.error.message + " em " + x.slice(0, 80));
    if (r.result.exceptionDetails) throw new Error("JS: " + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text));
    return r.result.result.value;
  };
  return {cmd, ev, fechar: () => ws.close()};
}
async function aba(url) {
  const t = await (await fetch(`http://127.0.0.1:9222/json/new?${encodeURIComponent(url)}`, {method: "PUT"})).json();
  const c = await conectar(t.webSocketDebuggerUrl);
  await c.cmd("Runtime.enable");
  // logo depois de criada a aba pode ainda nao ter contexto de JS, ou ainda estar no about:blank inicial (que ja
  // esta "complete" e nega o localStorage): espera a pagina pedida carregar
  const origem = new URL(url).origin;
  for (let i = 0; i < 50; i++) { try { if ((await c.ev(`document.readyState === "complete" && location.origin === ${JSON.stringify(origem)}`))) break; } catch {} await dorme(100); }
  return Object.assign(c, {id: t.id});
}
// carrega um iframe e diz se a pagina dele rodou (avisou o painel) em ate 1,5 s
async function carrega(c, src, nome) {
  await c.ev(`carregados.length = 0; quadro(${JSON.stringify(src)}); 1`);
  for (let i = 0; i < 15; i++) { await dorme(100); if ((await c.ev("carregados")).includes(nome)) return true; }
  return false;
}
// o site da area recebe de volta o cookie que guardou? (duas cargas: a 1a grava, a 2a manda; o Chromium do teste
// bloqueia cookies de terceiros, como navegador com a opcao ligada ou gerenciado pela empresa)
async function usaCookie(c) {
  await carrega(c, SITE + "/cookie?1", "cookie-");
  await c.ev(`carregados.length = 0; quadro(${JSON.stringify(SITE + "/cookie?2")}); 1`);
  for (let i = 0; i < 15; i++) { await dorme(100); const l = await c.ev("carregados"); if (l.length) return l.includes("cookie-sim"); }
  return false;
}
const pronto = async c => { for (let i = 0; i < 20; i++) { if (await c.ev("document.documentElement.dataset.gtiInteracao || ''")) return true; await dorme(100); } return false; };

const ok = [];
const confere = (cond, msg) => { assert.ok(cond, msg); ok.push(msg); console.log("ok  ", msg); };

(async () => {
  // 1) service worker do complemento: configura o endereco do painel nas opcoes
  let sw;
  for (let i = 0; i < 60 && !sw; i++) {
    try { sw = (await (await fetch("http://127.0.0.1:9222/json/list")).json()).find(t => t.type === "service_worker" && /^chrome-extension:/.test(t.url)); } catch {}
    if (!sw) await dorme(250);
  }
  confere(sw, "complemento carregado no navegador");
  const fundo = await conectar(sw.webSocketDebuggerUrl);
  // service worker recem-subido: as APIs da extensao (chrome.storage...) podem ainda nao estar ligadas
  for (let i = 0; i < 50; i++) { try { if (await fundo.ev(`!!(chrome.storage && chrome.storage.local)`)) break; } catch {} await dorme(100); }
  // baixada do painel (painel.json no zip): ao instalar ja guarda o endereco dele e nao pede para configurar
  if (CENARIO_PAINEL) {
    let iniciais = [];
    for (let i = 0; i < 30 && !iniciais.includes(CENARIO_PAINEL); i++) { iniciais = await fundo.ev(`chrome.storage.local.get("paineis").then(r => r.paineis || [])`); await dorme(100); }
    confere(iniciais.includes(CENARIO_PAINEL), "extensão baixada do painel já vem com o endereço dele");
    const abas = await (await fetch("http://127.0.0.1:9222/json/list")).json();
    confere(!abas.some(t => /opcoes\.html/.test(t.url)), "com o endereço já configurado, a instalação não abre as opções");
  }
  const origens = [PAINEL].concat(CENARIO_PAINEL ? [CENARIO_PAINEL] : []);
  await fundo.ev(`chrome.storage.local.set({paineis: ${JSON.stringify(origens)}}).then(() => 1)`);
  await dorme(800);   // a extensao registra a ponte nos enderecos novos
  // id da aba do Chrome pela URL (cada aba do teste tem um ?marcador proprio)
  const abaId = m => fundo.ev(`chrome.tabs.query({}).then(ts => (ts.find(t => (t.url || "").includes(${JSON.stringify(m)})) || {}).id)`);
  const regras = id => fundo.ev(`chrome.declarativeNetRequest.getSessionRules().then(rs => rs.filter(r => r.id === ${id}).length)`);
  const selo = id => fundo.ev(`chrome.action.getBadgeText({tabId: ${id}})`);

  const a = await aba(PAINEL + "/pagina?aba-a");
  confere(await pronto(a), "o painel autorizado detecta o complemento");
  confere(!(await carrega(a, SITE + "/bloqueado", "bloqueado")), "desligado: o site que bloqueia continua bloqueado (como hoje)");
  confere((await a.ev(`pedir("estado")`)).ligado === false, "começa desligado");
  confere(!(await usaCookie(a)), "desligado: o site da área não recebe os próprios cookies (cookies de terceiros bloqueados, como hoje)");
  const r = await a.ev(`pedir("ligar")`);
  confere(r.ok && r.ligado, "ligar responde ligado");
  confere(await carrega(a, SITE + "/bloqueado", "bloqueado"), "ligado: o site que bloqueia aparece na área");
  confere(await carrega(a, SITE + "/login", "bloqueado"), "ligado: vale também depois de redirecionar (login)");
  confere(await usaCookie(a), "ligado: o site da área usa os próprios cookies (o login fica guardado), sem configurar o navegador");
  const idA = await abaId("aba-a");
  confere(await selo(idA) === "ON", "ligado: selo ON no botão da extensão, nesta aba");

  const b = await aba(PAINEL + "/pagina?aba-b");
  confere(await pronto(b), "segunda aba do painel detecta o complemento");
  confere(!(await carrega(b, SITE + "/bloqueado", "bloqueado")), "ligar numa aba não libera outra aba");
  await carrega(b, SITE + "/atacante", "atacante"); await dorme(300);
  confere((await b.ev(`pedir("estado")`)).ligado === false, "um site dentro de uma área não consegue ligar a Interação");
  confere((await b.ev(`pedir("aba-alternar")`)).semResposta, "a página não usa os pedidos internos da extensão");
  const idB = await abaId("aba-b");
  confere((await fundo.ev(`alternarAba(${idB})`)).ligado === true, "botão da extensão liga a aba");
  await dorme(300);
  confere((await b.ev("mudancas")).some(m => m.ligado === true), "a página é avisada quando liga pelo botão da extensão");
  confere(await carrega(b, SITE + "/bloqueado", "bloqueado"), "ligado pelo botão da extensão: o site aparece");
  await fundo.ev(`alternarAba(${idB})`); await dorme(300);
  confere((await b.ev("mudancas")).some(m => m.ligado === false) && !(await carrega(b, SITE + "/bloqueado", "bloqueado")), "desligar pelo botão da extensão avisa e bloqueia");
  await b.ev(`pedir("ligar")`);
  await b.cmd("Page.navigate", {url: `http://localhost:${P}/pagina?saiu`}); await dorme(1000);
  confere(await regras(idB) === 0 && await selo(idB) === "", "aba que sai do painel para outro endereço desliga na hora");

  const outro = await aba(`http://localhost:${P}/pagina`);
  await dorme(800);
  confere(!(await outro.ev("document.documentElement.dataset.gtiInteracao || ''")), "endereço fora das opções: complemento não aparece");
  confere((await outro.ev(`pedir("ligar")`)).semResposta, "endereço fora das opções: não liga");

  await a.ev(`pedir("desligar")`);
  confere(!(await carrega(a, SITE + "/bloqueado", "bloqueado")), "desligar: volta a bloquear");
  confere(!(await usaCookie(a)), "desligar: os cookies de terceiros voltam a ser bloqueados");
  await a.ev(`pedir("ligar")`);
  await a.cmd("Page.reload"); await dorme(1200);
  confere(await pronto(a), "recarregada, a página detecta o complemento");
  confere((await a.ev(`pedir("estado")`)).ligado === false, "recarregar a página desliga");
  confere(!(await carrega(a, SITE + "/bloqueado", "bloqueado")), "recarregada: bloqueia de novo");

  if (CENARIO_PAINEL) await require("./interacao-painel.js")({aba, dorme, confere, SITE, CENARIO_PAINEL, fundo, abaId, conectar});
  console.log(`\nok: ${ok.length} verificações do complemento passaram`);
  process.exit(0);
})().catch(e => { console.error("FALHOU:", e.message); process.exit(1); });
