// Teste do complemento "Interação" no Chromium headless por CDP (node 26: fetch e WebSocket globais, sem dependencias).
// Roda pelo teste-navegador/roda.sh: o Chromium carrega ../complemento e nao tem rede externa.
// "Painel" de mentira em 127.0.0.1:P, "site que bloqueia iframe" em localhost:Q (outro site).
const http = require("http");
const assert = require("assert");
const P = 18000 + Math.floor(Math.random() * 500), Q = P + 1000;
const PAINEL = `http://127.0.0.1:${P}`, SITE = `http://localhost:${Q}`;
const CENARIO_PAINEL = process.env.PAINEL_REAL;   // tarefa 3: endereco do painel de verdade (opcional)

const PAGINA = `<!doctype html><meta charset="utf-8"><title>painel de mentira</title><body><script>
window.carregados = [];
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
    if (r.result.exceptionDetails) throw new Error("JS: " + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text));
    return r.result.result.value;
  };
  return {cmd, ev, fechar: () => ws.close()};
}
async function aba(url) {
  const t = await (await fetch(`http://127.0.0.1:9222/json/new?${encodeURIComponent(url)}`, {method: "PUT"})).json();
  const c = await conectar(t.webSocketDebuggerUrl);
  await c.cmd("Runtime.enable");
  for (let i = 0; i < 50 && (await c.ev("document.readyState")) !== "complete"; i++) await dorme(100);
  return Object.assign(c, {id: t.id});
}
// carrega um iframe e diz se a pagina dele rodou (avisou o painel) em ate 1,5 s
async function carrega(c, src, nome) {
  await c.ev(`carregados.length = 0; quadro(${JSON.stringify(src)}); 1`);
  for (let i = 0; i < 15; i++) { await dorme(100); if ((await c.ev("carregados")).includes(nome)) return true; }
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
  const origens = [PAINEL].concat(CENARIO_PAINEL ? [CENARIO_PAINEL] : []);
  await fundo.ev(`chrome.storage.local.set({paineis: ${JSON.stringify(origens)}}).then(() => 1)`);

  const a = await aba(PAINEL + "/pagina");
  confere(await pronto(a), "o painel autorizado detecta o complemento");
  confere(!(await carrega(a, SITE + "/bloqueado", "bloqueado")), "desligado: o site que bloqueia continua bloqueado (como hoje)");
  confere((await a.ev(`pedir("estado")`)).ligado === false, "começa desligado");
  const r = await a.ev(`pedir("ligar")`);
  confere(r.ok && r.ligado, "ligar responde ligado");
  confere(await carrega(a, SITE + "/bloqueado", "bloqueado"), "ligado: o site que bloqueia aparece na área");
  confere(await carrega(a, SITE + "/login", "bloqueado"), "ligado: vale também depois de redirecionar (login)");

  const b = await aba(PAINEL + "/pagina");
  confere(await pronto(b), "segunda aba do painel detecta o complemento");
  confere(!(await carrega(b, SITE + "/bloqueado", "bloqueado")), "ligar numa aba não libera outra aba");
  await carrega(b, SITE + "/atacante", "atacante"); await dorme(300);
  confere((await b.ev(`pedir("estado")`)).ligado === false, "um site dentro de uma área não consegue ligar a Interação");

  const outro = await aba(`http://localhost:${P}/pagina`);
  await dorme(800);
  confere(!(await outro.ev("document.documentElement.dataset.gtiInteracao || ''")), "endereço fora das opções: complemento não aparece");
  confere((await outro.ev(`pedir("ligar")`)).semResposta, "endereço fora das opções: não liga");

  await a.ev(`pedir("desligar")`);
  confere(!(await carrega(a, SITE + "/bloqueado", "bloqueado")), "desligar: volta a bloquear");
  await a.ev(`pedir("ligar")`);
  await a.cmd("Page.reload"); await dorme(1200);
  confere(await pronto(a), "recarregada, a página detecta o complemento");
  confere((await a.ev(`pedir("estado")`)).ligado === false, "recarregar a página desliga");
  confere(!(await carrega(a, SITE + "/bloqueado", "bloqueado")), "recarregada: bloqueia de novo");

  if (CENARIO_PAINEL) await require("./interacao-painel.js")({aba, carrega: null, dorme, confere, SITE, CENARIO_PAINEL});
  console.log(`\nok: ${ok.length} verificações do complemento passaram`);
  process.exit(0);
})().catch(e => { console.error("FALHOU:", e.message); process.exit(1); });
