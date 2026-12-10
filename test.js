// Teste do servidor sem dependencias: node test.js
const {spawn} = require("child_process");
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const http = require("http");
const net = require("net");
const os = require("os");
const zlib = require("zlib");
const PORT = 39000 + Math.floor(Math.random() * 1000), ALVO = PORT + 1000, PPORTA = PORT + 2000;
const DADOS = fs.mkdtempSync(path.join(os.tmpdir(), "painel-"));
// "sistema" de mentira atras do proxy: bloqueia iframe, manda cookie Secure/Domain e redireciona para o proprio endereco
const alvo = http.createServer((req, res) => {
  if (req.url === "/redir") { res.writeHead(302, {Location: `http://127.0.0.1:${ALVO}/login?x=1`}); return res.end(); }
  res.writeHead(200, {"Content-Type": "application/json", "X-Frame-Options": "DENY",
    "Content-Security-Policy": "default-src 'self'; frame-ancestors 'none'",
    "Set-Cookie": [`sessao=abc; Path=/; Domain=127.0.0.1; HttpOnly; Secure; SameSite=None`]});
  res.end(JSON.stringify({host: req.headers.host, origin: req.headers.origin || null, auth: req.headers.authorization || null,
                          cookie: req.headers.cookie || null, url: req.url}));
}).listen(ALVO);
// "Grafana" de mentira: health, dashboard, API nova de dashboard, consulta e arquivo estatico com hash
const GRAF = PORT + 3000, HPORTA = PORT + 4000, DESLIGADO = PORT + 5000;
let estaticos = 0, comCookie = 0;
const grafana = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x"), auth = req.headers.authorization || null;
  if (u.pathname === "/api/health") { res.writeHead(200, {"Content-Type": "application/json"}); return res.end('{"database":"ok"}'); }
  if (u.pathname === "/d/noc2/ir-root-url") { res.writeHead(302, {Location: "https://grafana.exemplo.gov.br/d/noc1?kiosk"}); return res.end(); }   // root_url do Grafana
  if (/text\/html/.test(req.headers.accept || "")) {   // pagina: HTML (o proxy pede sem compressao para injetar o CSS)
    res.writeHead(200, {"Content-Type": "text/html; charset=utf-8", "X-Frame-Options": "deny"});
    return res.end(`<html><head><title>g</title></head><body data-ae="${req.headers["accept-encoding"] || ""}">${u.pathname}${u.search}</body></html>`);
  }
  if (u.pathname === "/public/build/sessao.js") { comCookie++; res.writeHead(200, {"Content-Type": "text/javascript", "Set-Cookie": "grafana_session=s1; Path=/"}); return res.end("/*s*/"); }
  if (u.pathname.startsWith("/public/build/")) { estaticos++; res.writeHead(200, {"Content-Type": "text/javascript", "Cache-Control": "public, max-age=31536000"}); return res.end("/*js*/"); }
  res.writeHead(200, {"Content-Type": "application/json", "X-Frame-Options": "deny"});
  res.end(JSON.stringify({caminho: u.pathname, busca: u.search, auth}));
}).listen(GRAF);
grafana.on("upgrade", () => {});   // WebSocket que nunca responde (Grafana travado)
const TOKEN_ARQ = path.join(DADOS, "token-grafana");
fs.writeFileSync(TOKEN_ARQ, "glsa_primeiro\n");
// proxies de usuario: o "Grafana" de mentira pelo IP da maquina (127.0.0.1 e sempre bloqueado para usuarios)
const IPL = Object.values(os.networkInterfaces()).flat().find(a => a && a.family === "IPv4" && !a.internal)?.address;
const ENV = {...process.env, PORT, DADOS_DIR: DADOS, CONTAS_MIDIA_MB: "1", CONTAS_ADMIN: "admin.ti",
             PROXY_USUARIOS_URL: `http://{nome}.tv.teste:${PORT + 4000}`, PROXY_USUARIOS_DESTINOS: `${IPL},*.liberado.teste`, PROXY_1_DESTINO: `http://127.0.0.1:${ALVO}`, PROXY_1_PORTA: PPORTA,
             PROXY_2_DESTINO: `http://127.0.0.1:${GRAF}`, PROXY_2_TIPO: "grafana", PROXY_2_HOST: "grafana-tv.teste", PROXY_2_ENDERECOS: "https://grafana.exemplo.gov.br",
             PROXY_2_TOKEN_ARQUIVO: TOKEN_ARQ, PROXY_2_DASHBOARDS: "noc1,noc2",
             PROXY_3_DESTINO: `http://127.0.0.1:${DESLIGADO}`, PROXY_3_TIPO: "grafana", PROXY_3_HOST: "grafana-off.teste", PROXY_PORTA: HPORTA,
             PROXY_4_DESTINO: `http://127.0.0.1:${ALVO}`, PROXY_4_HOST: "fixo.tv.teste",
             PROXY_1_TOKEN: "segredo-do-servidor", PROXY_PERMITIR: "127.0.0.0/8,::1/128"};
let srv = spawn(process.execPath, [path.join(__dirname, "server.js")], {env: ENV, stdio: "inherit"});
const url = p => `http://127.0.0.1:${PORT}${p}`;
const esperar = async () => { for (let i = 0; i < 50; i++) { try { await fetch(url("/health")); return; } catch { await new Promise(r => setTimeout(r, 100)); } } };
const U = require("./public/util.js");

(async () => {
  await esperar();

  // o servidor nao guarda nada de ninguem: sem API de configuracao nem de midia
  for (const [m, p] of [["GET", "/api/config"], ["POST", "/api/config"], ["GET", "/api/midia"], ["POST", "/api/midia?nome=a.png"]])
    assert.notStrictEqual((await fetch(url(p), {method: m, body: m === "POST" ? "{}" : undefined})).status, 200, m + " " + p);

  // configuracao (validada no navegador)
  assert.deepStrictEqual(U.normalizar({}), U.padrao());
  const salvo = U.normalizar({layout: 2, mode: "display", extra: 1, tela: {resolucao: "3840x2160", ajuste: "esticar", lixo: 1},
    quadrants: [{links: [{title: "Zabbix", url: " http://10.0.0.1/ ", duration: 2}, {url: "http://10.0.0.2/", duration: "30"}]}]});
  assert.strictEqual(salvo.mode, "display"); assert.strictEqual(salvo.layout, 2);
  // vertical (TV em pe): 1 a 3 areas empilhadas; 4 areas nao tem versao vertical; divY2 so nas 3 empilhadas e abaixo de divY
  const v3 = U.normalizar({layout: 3, tela: {vertical: true, resolucao: "1080x1920", divY: .3, divY2: .7}});
  assert.deepStrictEqual(v3.tela, {resolucao: "1080x1920", ajuste: "preencher", vertical: true, divY: .3, divY2: .7});
  assert.strictEqual(U.normalizar({layout: 5, tela: {vertical: true}}).tela.vertical, true);
  assert.strictEqual(U.normalizar({layout: 7, tela: {vertical: true}}).layout, 4);   // no maximo 6 areas
  // formas (variacoes de cada numero de areas): a escolhida fica se combina com o numero e a orientacao; a padrao nao e gravada
  for (const [id, f] of Object.entries(U.FORMAS)) {
    let n = 0; (function conta(no) { if (!no) n++; else { assert.strictEqual(no.f.length, no.k.length + 1, id); no.f.forEach(conta); } })(f.arv);
    assert.strictEqual(n, f.n, `${id}: numero de areas da arvore`);
    const t = U.normalizar({layout: f.n, tela: {vertical: !!f.v || undefined, forma: id}});
    assert.strictEqual(U.formaDe(t), id, id); assert.strictEqual(t.quadrants.length, 6);
  }
  assert.strictEqual(U.normalizar({layout: 3, tela: {forma: "h3"}}).tela.forma, undefined);          // padrao: nao grava
  assert.strictEqual(U.normalizar({layout: 3, tela: {forma: "h4l"}}).tela.forma, undefined);         // forma de 4 areas com 3: cai
  assert.strictEqual(U.normalizar({layout: 3, tela: {forma: "v3t"}}).tela.forma, undefined);         // forma em pe sem vertical: cai
  assert.strictEqual(U.normalizar({layout: 3, tela: {forma: "__proto__"}}).tela.forma, undefined);
  assert.strictEqual(U.formaDe({layout: 4, tela: {vertical: true}}), "v4g");
  // divisorias: so as da forma; tres colunas com a 2a antes da 1a cai a 2a
  const c3 = U.normalizar({layout: 3, tela: {forma: "h3c", divX: .5, divX2: .55, divY: .3}}).tela;
  assert.strictEqual(c3.divX, .5); assert.strictEqual(c3.divX2, undefined); assert.strictEqual(c3.divY, undefined);
  assert.deepStrictEqual(U.divisorias("h4").grupos, [["divY"], ["divX"]]);   // grade: a mesma divisoria nas duas linhas
  assert.strictEqual(U.normalizar({layout: 1, tela: {divX: .3}}).tela.divX, undefined);   // tela inteira nao tem divisoria
  assert.strictEqual(U.normalizar({layout: 2, tela: {vertical: true, divY2: .7}}).tela.divY2, undefined);
  assert.strictEqual(U.normalizar({layout: 3, tela: {vertical: true, divY: .6, divY2: .65}}).tela.divY2, undefined);   // cruzaria a 1a
  assert.strictEqual(U.normalizar({layout: 3, tela: {vertical: true, divY2: 0.433}}).tela.divY2, 0.433);   // arrasto no limite (1/3 + 0,1) fica
  assert.strictEqual(U.normalizar({layout: 2, tela: {vertical: "sim"}}).tela.vertical, undefined);
  assert.strictEqual(salvo.extra, undefined);                    // campo desconhecido descartado
  assert.deepStrictEqual(salvo.tela, {resolucao: "3840x2160", ajuste: "esticar"});
  assert.strictEqual(U.normalizar({tela: {resolucao: "999x1", ajuste: "x"}}).tela.resolucao, "auto");
  assert.deepStrictEqual(U.normalizar({tela: {divX: 0.3333, divY: 2}}).tela, {resolucao: "auto", ajuste: "preencher", divX: 0.333});  // divisoria; fora de 0,1-0,9 cai
  assert.strictEqual(salvo.quadrants.length, 6);                 // sempre 6 areas (o maximo das formas)
  assert.deepStrictEqual(salvo.quadrants[0].links[0], {title: "Zabbix", url: "http://10.0.0.1/", duration: 5, zoom: 100});  // minimo 5 s
  assert.strictEqual(salvo.quadrants[0].links[1].duration, 30);
  assert.strictEqual(U.normalizar({quadrants: [{links: [{url: "http://a/", zoom: 9999}]}]}).quadrants[0].links[0].zoom, 400);
  assert.throws(() => U.normalizar([]));
  // nome da midia guardada no navegador
  assert.strictEqual(U.nomeMidia("Vídeo da Recepção.MP4", 1), "1-video-da-recepcao.mp4");
  assert.strictEqual(U.nomeMidia("pagina.html", 1), null); assert.strictEqual(U.nomeMidia("semextensao", 1), null);
  // sites que recusam abrir dentro de outra pagina: o painel avisa que so aparecem com a Interacao
  for (const u of ["https://web.whatsapp.com/", "https://outlook.office.com/mail/", "https://outlook.office365.com/owa/", "https://outlook.live.com/mail/0/",
                   "https://mail.google.com/mail/u/0/", "https://www.google.com/", "https://google.com/search?q=x", "https://teams.microsoft.com/v2/"])
    assert.ok(U.precisaInteracao(u), u);
  for (const u of ["https://www.google.com/maps/embed?pb=1", "https://www.youtube.com/watch?v=x", "http://10.0.0.1/zabbix", "midia/1-a.png",
                   "https://outlook.office365.com/owa/calendar/abc/def/calendar.html", "https://web.whatsapp.com.exemplo.com/", "lixo", ""])
    assert.ok(!U.precisaInteracao(u), u);

  for (const p of ["/../server.js", "/%2e%2e/server.js", "/..%2fserver.js"])  // nada fora de /public
    assert.notStrictEqual((await fetch(url(p))).status, 200, p);
  assert.match(await (await fetch(url("/"))).text(), /GTI-UIT/);
  assert.match(await (await fetch(url("/"))).text(), /<script src="util\.js\?v=\w+"><\/script>/);  // sem cache velho de CDN

  // YouTube: links comuns viram embed (o "watch" bloqueia iframe)
  const {paraEmbed} = require("./public/util.js");
  const E = "https://www.youtube.com/embed/";
  assert.match(paraEmbed("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s"), /^https:\/\/www\.youtube\.com\/embed\/dQw4w9WgXcQ\?.*autoplay=1&mute=1.*loop=1.*start=42.*playlist=dQw4w9WgXcQ/);
  assert.ok(paraEmbed("https://youtu.be/dQw4w9WgXcQ").startsWith(E + "dQw4w9WgXcQ?"));
  assert.ok(paraEmbed("https://youtube.com/shorts/dQw4w9WgXcQ?si=x").startsWith(E + "dQw4w9WgXcQ?"));
  assert.ok(paraEmbed("https://m.youtube.com/live/dQw4w9WgXcQ").startsWith(E + "dQw4w9WgXcQ?"));
  assert.match(paraEmbed("https://www.youtube.com/playlist?list=PL123"), /embed\/videoseries\?.*list=PL123/);
  assert.match(paraEmbed("https://www.youtube.com/channel/UCabc/live"), /embed\/live_stream\?.*channel=UCabc/);
  const mix = paraEmbed("https://www.youtube.com/watch?v=1WHPExTeOwg&list=RD1WHPExTeOwg&start_radio=1");
  assert.ok(mix.startsWith(E + "1WHPExTeOwg?") && !/[?&]list=/.test(mix) && mix.includes("playlist=1WHPExTeOwg"), mix);  // Mix nao embeda
  assert.ok(paraEmbed("https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLabc").includes("list=PLabc"));
  assert.strictEqual(paraEmbed("http://10.0.0.1/zabbix"), "http://10.0.0.1/zabbix");   // o resto nao muda
  assert.strictEqual(paraEmbed("https://www.youtube.com/@canal"), "https://www.youtube.com/@canal");
  assert.strictEqual((await fetch(url("/util.js"))).status, 200);

  const {lerTempo, mostrarTempo} = require("./public/util.js");
  for (const [txt, seg] of [["90", 90], ["90s", 90], ["5m", 300], ["5 min", 300], ["2h", 7200], ["1h30m", 5400], ["1:30", 90],
                            ["1:02:03", 3723], ["1,5m", 90], ["", null], ["abc", null], ["5x", null]])
    assert.strictEqual(lerTempo(txt), seg, txt);
  assert.strictEqual(mostrarTempo(90), "1m 30s"); assert.strictEqual(mostrarTempo(3600), "1h"); assert.strictEqual(mostrarTempo(45), "45s");

  // ---------- funcoes da pagina ----------
  assert.ok(U.urlOk("midia/123-logo.png") && U.urlOk("https://x.y/") && !U.urlOk("midia/../x") && !U.urlOk("ftp://x"));
  assert.strictEqual(U.tipoMidia("midia/1-a.webm"), "video"); assert.strictEqual(U.tipoMidia("https://x/logo.PNG?v=2"), "imagem");
  assert.strictEqual(U.tipoMidia("http://grafana/d/x"), "pagina");
  // enquadramento: Full HD numa area 960x540 (grade 2x2 de uma TV Full HD) = escala exata 0,5, sem sobra
  assert.deepStrictEqual(U.encaixe(960, 540, 1920, 1080, "conter"), {sx: .5, sy: .5, ox: 0, oy: 0});
  const alta = U.encaixe(800, 1000, 1920, 1080, "conter");        // area alta (layout 3): centraliza na vertical
  assert.ok(alta.sx === alta.sy && alta.ox === 0 && alta.oy > 0);
  // preencher: area larga (1 grande em cima) e area alta ganham pagina na proporcao delas, na escala do conter, sem faixa
  for (const [aw, ah] of [[1200, 400], [800, 1000], [960, 540]]) {
    const [vw, vh] = U.virtualPreencher(aw, ah, 1920, 1080), e = U.encaixe(aw, ah, vw, vh, "conter");
    assert.ok(Math.abs(e.ox) < 1 && Math.abs(e.oy) < 1 && Math.abs(e.sx - e.sy) < 1e-9, `${aw}x${ah}: sem faixa e sem distorcer`);
    assert.ok(Math.abs(e.sx - Math.min(aw / 1920, ah / 1080)) < 1e-9, "mesma escala do conter (letras do mesmo tamanho)");
  }
  assert.deepStrictEqual(U.virtualPreencher(1200, 400, 1920, 1080), [3240, 1080]);
  assert.strictEqual(U.normalizar({tela: {ajuste: "preencher"}}).tela.ajuste, "preencher");
  const est = U.encaixe(800, 1000, 1920, 1080, "esticar");
  assert.ok(Math.abs(est.sx * 1920 - 800) < 1e-9 && Math.abs(est.sy * 1080 - 1000) < 1e-9);


  // /api/info: proxies configurados (sem o token) e se as contas estao ligadas
  const info = await (await fetch(url("/api/info"))).json();
  assert.match(info.versao, /^[0-9a-f]{12}$/);   // hash do conteudo: as TVs se recarregam quando muda
  assert.deepStrictEqual(info.proxies[0], {destino: `http://127.0.0.1:${ALVO}`, enderecos: [`http://127.0.0.1:${ALVO}`], porta: PPORTA, host: null, publico: null, tipo: "generico", login: "token", dashboards: []});
  assert.deepStrictEqual(info.proxies[1], {destino: `http://127.0.0.1:${GRAF}`, enderecos: [`http://127.0.0.1:${GRAF}`, "https://grafana.exemplo.gov.br"], porta: null, host: "grafana-tv.teste", publico: null, tipo: "grafana", login: "token", dashboards: ["noc1", "noc2"]});
  assert.strictEqual(info.salasEmDisco, undefined);
  const vcod = (await (await fetch(url("/health"))).json()).versao;   // versao do codigo (scripts ?v=)
  assert.notStrictEqual(vcod, info.versao);   // a de /api/info tambem leva a config dos proxies: TV recarrega se ela mudar

  // ---------- arquivos estaticos: gzip, ETag/304, cache longo so para o .js da versao atual, cabecalhos de seguranca ----------
  const pg = await fetch(url("/"), {headers: {"Accept-Encoding": "gzip"}});
  assert.strictEqual(pg.headers.get("content-encoding"), "gzip");       // fetch descompacta sozinho
  assert.match(await pg.text(), new RegExp(`src="util\\.js\\?v=${vcod}"`));
  assert.strictEqual(pg.headers.get("cache-control"), "no-cache");
  assert.match(pg.headers.get("content-security-policy"), /frame-ancestors 'self'/);
  assert.strictEqual(pg.headers.get("x-content-type-options"), "nosniff");
  assert.strictEqual((await fetch(url("/"), {headers: {"If-None-Match": pg.headers.get("etag")}})).status, 304);
  const js = await fetch(url(`/util.js?v=${vcod}`));
  assert.match(js.headers.get("cache-control"), /immutable/);
  assert.strictEqual((await fetch(url("/util.js?v=velha"))).headers.get("cache-control"), "no-cache");  // versao velha: nao fixa
  assert.strictEqual((await fetch(url("/midia/codevasf-logo.svg"))).headers.get("content-type"), "image/svg+xml");
  const sw = await fetch(url("/sw.js"));   // service worker: sempre revalidado (no-cache), tipo JS
  assert.strictEqual(sw.status, 200); assert.match(sw.headers.get("content-type"), /javascript/); assert.strictEqual(sw.headers.get("cache-control"), "no-cache");
  assert.strictEqual((await fetch(url("/../server.js"))).status === 200, false);
  assert.notStrictEqual((await fetch(url("/%2e%2e/server.js"))).status, 200);
  assert.ok(!JSON.stringify(info).includes("segredo"));   // token nunca vai ao navegador

  // ---------- proxy de dashboards ----------
  const P = [{destino: "https://grafana2.exemplo.gov.br", porta: 3001, publico: null}];
  assert.strictEqual(U.viaProxy("https://grafana2.exemplo.gov.br/d/abc/noc?kiosk&var-h=a#p", P, {protocol: "http:", hostname: "10.0.0.9"}),
                     "http://10.0.0.9:3001/d/abc/noc?kiosk&var-h=a#p");
  assert.strictEqual(U.viaProxy("https://grafana2.exemplo.gov.br/d/x", [{...P[0], publico: "https://tv.exemplo"}], {protocol: "https:", hostname: "p"}),
                     "https://tv.exemplo/d/x");
  assert.strictEqual(U.viaProxy("http://zabbix.local/x", P, {protocol: "http:", hostname: "h"}), "http://zabbix.local/x");  // outro sistema: igual
  assert.strictEqual(U.viaProxy("midia/a.png", P, {protocol: "http:", hostname: "h"}), "midia/a.png");
  const PX = `http://127.0.0.1:${PPORTA}`;
  const r1 = await fetch(PX + "/api/dash?a=1", {headers: {Origin: PX, Cookie: "do=navegador"}});
  const e1 = await r1.json();
  assert.strictEqual(r1.headers.get("x-frame-options"), null);                         // libera o iframe
  assert.strictEqual(r1.headers.get("content-security-policy"), "default-src 'self'"); // so o frame-ancestors sai
  assert.strictEqual(e1.host, `127.0.0.1:${ALVO}`); assert.strictEqual(e1.origin, `http://127.0.0.1:${ALVO}`);  // destino ve a si mesmo (CSRF)
  assert.strictEqual(e1.auth, "Bearer segredo-do-servidor"); assert.strictEqual(e1.cookie, null);  // token no lugar da sessao
  assert.strictEqual(e1.url, "/api/dash?a=1");
  assert.strictEqual(r1.headers.get("set-cookie"), "sessao=abc; Path=/; HttpOnly; SameSite=Lax");  // http: sem Domain/Secure
  const r2 = await fetch(PX + "/redir", {redirect: "manual"});
  assert.strictEqual(r2.headers.get("location"), `${PX}/login?x=1`);                    // redireciona para o proxy, nao para o destino
  const PROX = require("./proxy");
  const redes = ["10.0.0.0/8", "192.168.0.0/16", "::1/128"].map(PROX.cidr);
  assert.ok(PROX.permitido("10.20.30.40", redes) && PROX.permitido("::ffff:192.168.1.5", redes) && PROX.permitido("::1", redes));
  assert.ok(!PROX.permitido("8.8.8.8", redes) && !PROX.permitido("172.16.0.1", redes) && !PROX.permitido("lixo", redes));
  assert.strictEqual(PROX.cookie("s=1; Secure; SameSite=None", true), "s=1; Secure; SameSite=None");  // https: fica como veio

  // ---------- proxy do Grafana por nome (porta compartilhada), token em arquivo, somente leitura ----------
  // fetch ignora o cabecalho Host: pedido "cru" com http.request para escolher o sistema pelo nome
  const pedir = (host, caminho, op = {}) => new Promise((ok, erro) => {
    const r = http.request({host: "127.0.0.1", port: HPORTA, path: caminho, method: op.method || "GET", headers: {Host: host, ...(op.headers || {})}}, resp => {
      const partes = []; resp.on("data", c => partes.push(c));
      resp.on("end", () => { const corpo = Buffer.concat(partes).toString();
        ok({status: resp.statusCode, headers: {get: k => resp.headers[k.toLowerCase()] ?? null}, text: async () => corpo, json: async () => JSON.parse(corpo)}); });
    });
    r.on("error", erro); r.end(op.body);
  });
  const G = (caminho, op = {}) => pedir("grafana-tv.teste", caminho, op);
  const d1 = await (await G("/d/noc1/noc?kiosk&orgId=1")).json();
  assert.strictEqual(d1.auth, "Bearer glsa_primeiro"); assert.strictEqual(d1.busca, "?kiosk&orgId=1");
  assert.strictEqual((await G("/apis/dashboard.grafana.app/v1beta1/namespaces/default/dashboards/noc2/dto")).status, 200);
  assert.strictEqual((await G("/api/ds/query", {method: "POST", body: "{}"})).status, 200);
  assert.strictEqual((await G("/d/outro")).status, 403);                         // fora da lista de dashboards
  assert.strictEqual((await G("/api/admin/users")).status, 403);                 // admin
  assert.strictEqual((await G("/api/dashboards/db", {method: "POST", body: "{}"})).status, 403);   // escrita
  assert.strictEqual((await G("/api/serviceaccounts/search")).status, 403);
  assert.strictEqual((await G("/public-dashboards/e2d941203f4b4afda3e13cca3f31e77a")).status, 200);          // dashboard publico
  assert.strictEqual((await G("/api/public/dashboards/e2d941203f4b4afda3e13cca3f31e77a")).status, 200);
  assert.strictEqual((await G("/api/public/dashboards/e2d941203f4b4afda3e13cca3f31e77a/panels/4/query", {method: "POST", body: "{}"})).status, 200);
  assert.strictEqual((await G("/api/public/dashboards/e2d941203f4b4afda3e13cca3f31e77a", {method: "DELETE"})).status, 403);
  assert.strictEqual((await (await G("/api/public/dashboards/e2d941203f4b4afda3e13cca3f31e77a")).json()).auth, null);   // publico: sem o token
  // TV que cai no meio do aperto de mao do WebSocket (Grafana demorando) nao derruba o painel
  await new Promise(ok => { const so = net.connect(HPORTA, "127.0.0.1", () => {
    so.write("GET /api/live/ws HTTP/1.1\r\nHost: grafana-tv.teste\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n");
    setTimeout(() => { so.resetAndDestroy(); ok(); }, 200); }); so.on("error", () => {}); });
  await new Promise(r => setTimeout(r, 300));
  assert.strictEqual((await fetch(url("/health"))).status, 200);
  // complemento "Interacao": zip montado pelo servidor com os arquivos de complemento/ (sem compressao, CRC conferido)
  const cz = await fetch(url("/complemento.zip"));
  assert.strictEqual(cz.status, 200); assert.strictEqual(cz.headers.get("content-type"), "application/zip");
  assert.match(cz.headers.get("content-disposition") || "", /attachment; filename="gti-uit-interacao\.zip"/);
  const lerZip = zb => {
    const arqs = {};
    for (let o = 0; zb.readUInt32LE(o) === 0x04034b50;) {
      const tam = zb.readUInt32LE(o + 18), nl = zb.readUInt16LE(o + 26), xl = zb.readUInt16LE(o + 28), nome = zb.toString("utf8", o + 30, o + 30 + nl);
      const dados = zb.subarray(o + 30 + nl + xl, o + 30 + nl + xl + tam);
      assert.strictEqual(zb.readUInt16LE(o + 8), 0); assert.strictEqual(zlib.crc32(dados), zb.readUInt32LE(o + 14), nome);
      arqs[nome] = dados; o += 30 + nl + xl + tam;
    }
    return arqs;
  };
  const noZip = lerZip(Buffer.from(await cz.arrayBuffer()));
  // baixada pelo painel, a extensao ja vem com o endereco dele (painel.json); so vale o endereco por onde o pedido chegou
  const zipCom = async p => lerZip(Buffer.from(await (await fetch(url("/complemento.zip?painel=" + encodeURIComponent(p)))).arrayBuffer()));
  const proprio = await zipCom(`http://127.0.0.1:${PORT}`);
  assert.deepStrictEqual(JSON.parse(proprio["painel.json"]), {paineis: [`http://127.0.0.1:${PORT}`]});
  assert.ok(proprio["manifest.json"].equals(noZip["manifest.json"]));
  for (const p of ["https://evil.exemplo", `http://127.0.0.1:${PORT}/caminho`, "javascript:alert(1)", `ftp://127.0.0.1:${PORT}`, "x".repeat(300)])
    assert.strictEqual((await zipCom(p))["painel.json"], undefined, p);
  const arqs = fs.readdirSync(path.join(__dirname, "complemento"), {recursive: true}).filter(n => fs.statSync(path.join(__dirname, "complemento", n)).isFile());
  assert.ok(arqs.includes(path.join("icones", "128.png")));
  assert.deepStrictEqual(Object.keys(noZip).sort(), arqs.map(n => n.split(path.sep).join("/")).sort());
  for (const n of arqs) assert.ok(noZip[n.split(path.sep).join("/")].equals(fs.readFileSync(path.join(__dirname, "complemento", n))), n);
  const manif = JSON.parse(noZip["manifest.json"]);
  assert.strictEqual(manif.manifest_version, 3);
  // o painel compara a versao instalada com a servida para avisar "extensao desatualizada"
  assert.strictEqual((await (await fetch(url("/api/info"))).json()).extensao, manif.version);
  // arquivo estatico que cria sessao (Set-Cookie) nao vai para o cache compartilhado (a sessao iria para todas as TVs)
  await G("/public/build/sessao.js"); const sc2 = await G("/public/build/sessao.js");
  assert.strictEqual(comCookie, 2); assert.strictEqual(sc2.headers.get("x-proxy-cache"), null);
  const zbx = await G("/api/datasources/uid/zbx01/resources/zabbix-api", {method: "POST", body: "{}"});              // plugin Zabbix
  assert.strictEqual(zbx.status, 200); assert.match((await zbx.json()).auth, /^Bearer glsa_/);
  assert.strictEqual((await G("/api/datasources/uid/zbx01", {method: "DELETE"})).status, 403);
  assert.strictEqual((await G("/api/datasources", {method: "POST", body: "{}"})).status, 403);
  const kio = await G("/d/noc1/noc?orgId=1", {headers: {Accept: "text/html"}});  // TV: kiosk sozinho
  assert.strictEqual(kio.status, 302);
  assert.strictEqual(kio.headers.get("location"), "/d/noc1/noc?orgId=1&kiosk&_dash.hideTimePicker&_dash.hideVariables&_dash.hideLinks");
  const parcial = await G("/d/noc1/noc?var-x=a%2Fb&kiosk", {headers: {Accept: "text/html"}});   // so o que falta, sem recodificar o resto
  assert.strictEqual(parcial.headers.get("location"), "/d/noc1/noc?var-x=a%2Fb&kiosk&_dash.hideTimePicker&_dash.hideVariables&_dash.hideLinks");
  const tv = await G("/d/noc1/noc?kiosk&_dash.hideTimePicker&_dash.hideVariables&_dash.hideLinks", {headers: {Accept: "text/html", "Accept-Encoding": "gzip, br"}});
  const html = await tv.text();
  assert.strictEqual(tv.status, 200); assert.match(html, /<style id="gti-uit-tv">[^<]*public-dashboard-footer[^<]*<\/style><\/head>/);   // logo escondido
  assert.match(html, /data-ae="identity"/); assert.strictEqual(tv.headers.get("x-frame-options"), null);
  const raiz = await G("/", {headers: {Accept: "text/html"}});                   // raiz: primeiro dashboard liberado
  assert.strictEqual(raiz.headers.get("location"), "/d/noc1?kiosk");
  const st1 = await G("/public/build/app.123.js"), st2 = await G("/public/build/app.123.js");
  assert.strictEqual(st2.headers.get("x-proxy-cache"), "hit"); assert.strictEqual(await st2.text(), "/*js*/"); assert.strictEqual(estaticos, 1);  // 2a TV: do cache
  assert.strictEqual(st1.headers.get("x-frame-options"), null);
  await new Promise(r => setTimeout(r, 20)); fs.writeFileSync(TOKEN_ARQ, "glsa_trocado\n");   // token trocado sem reiniciar
  assert.strictEqual((await (await G("/d/noc2")).json()).auth, "Bearer glsa_trocado");
  // atras de proxy reverso (127.0.0.1 e confiavel): vale o cliente do X-Forwarded-For; publico fica de fora
  assert.strictEqual((await G("/d/noc1", {headers: {"X-Forwarded-For": "200.1.2.3"}})).status, 403);
  assert.strictEqual((await G("/d/noc1", {headers: {"X-Forwarded-For": "127.0.0.5, 200.1.2.3"}})).status, 403);   // forjar no inicio nao adianta
  assert.strictEqual((await G("/d/noc1", {headers: {"X-Forwarded-For": "127.0.0.9"}})).status, 200);
  assert.strictEqual((await pedir("desconhecido.teste", "/x")).status, 421);
  const rr = await G("/d/noc2/ir-root-url");   // Grafana com root_url publico redireciona para ele: volta para o proxy
  assert.strictEqual(rr.headers.get("location"), "http://grafana-tv.teste/d/noc1?kiosk");
  // Grafana fora do ar: TV recebe pagina que tenta de novo sozinha; API recebe JSON
  const off = await pedir("grafana-off.teste", "/d/noc1?kiosk&_dash.hideTimePicker&_dash.hideVariables&_dash.hideLinks", {headers: {Accept: "text/html"}});
  assert.strictEqual(off.status, 503); assert.strictEqual(off.headers.get("retry-after"), "30"); assert.match(await off.text(), /http-equiv="refresh" content="30"/);
  const offApi = await pedir("grafana-off.teste", "/api/ds/query", {method: "POST", body: "{}"});
  assert.strictEqual(offApi.status, 502); assert.ok((await offApi.json()).erro);
  // saude e contadores dos proxies (sem token)
  await new Promise(r => setTimeout(r, 300));
  const saude = await (await fetch(url("/api/proxies"))).json();
  const sg = saude.sites.find(x => x.host === "grafana-tv.teste"), so = saude.sites.find(x => x.host === "grafana-off.teste");
  assert.strictEqual(sg.online, true); assert.ok(sg.bloqueados >= 6 && sg.cache_hits >= 1); assert.strictEqual(so.online, false);
  assert.ok(!JSON.stringify(saude).includes("glsa_"));
  assert.strictEqual(U.viaProxy("http://127.0.0.1:" + GRAF + "/d/noc1", info.proxies, {protocol: "https:", hostname: "painel"}), "https://grafana-tv.teste/d/noc1");
  assert.strictEqual(U.viaProxy("https://grafana.exemplo.gov.br/d/noc1?kiosk", info.proxies, {protocol: "https:", hostname: "painel"}), "https://grafana-tv.teste/d/noc1?kiosk");  // endereco publico cadastrado
  const ambos = [{destino: "http://10.10.0.25:3000", enderecos: ["https://grafana2.exemplo.gov.br"], host: "grafana-tv.exemplo.gov.br", porta: 3001}];
  assert.strictEqual(U.viaProxy("https://grafana2.exemplo.gov.br/d/x", ambos, {protocol: "http:", hostname: "172.20.0.23"}), "http://172.20.0.23:3001/d/x");   // painel pelo IP: porta
  assert.strictEqual(U.viaProxy("https://grafana2.exemplo.gov.br/d/x", ambos, {protocol: "https:", hostname: "painel.exemplo.gov.br"}), "https://grafana-tv.exemplo.gov.br/d/x");  // pelo nome: host

  // proxy de usuario: entra por /__gti/entrar com a chave e volta ao mesmo caminho, busca e #
  const PU = [{destino: "http://10.10.0.25:3000", enderecos: ["https://grafana.exemplo.gov.br"], publico: "https://noc.tv.exemplo.gov.br", chave: "K1"}];
  assert.strictEqual(U.viaProxy("https://grafana.exemplo.gov.br/d/abc?orgId=1&kiosk#x", PU, {protocol: "https:", hostname: "painel"}),
    "https://noc.tv.exemplo.gov.br/__gti/entrar?k=K1&volta=%2Fd%2Fabc%3ForgId%3D1%26kiosk%23x");
  assert.strictEqual(U.viaProxy("https://outro.gov.br/d/abc", PU, {protocol: "https:", hostname: "painel"}), "https://outro.gov.br/d/abc");
  // link colado com dois "?" (ex.: "...&refresh=auto?kiosk"): o segundo vira "&"
  assert.strictEqual(U.normalizar({quadrants: [{links: [{url: "https://g.exemplo/d/x?orgId=1&refresh=auto?kiosk"}]}]}).quadrants[0].links[0].url,
                     "https://g.exemplo/d/x?orgId=1&refresh=auto&kiosk");
  const PX2 = require("./proxy").lerConfig({PROXY_1_DESTINO: "http://g.interno:3000", PROXY_1_TIPO: "grafana", PROXY_1_AUTOFIT: "1", PROXY_1_OCULTAR: "nada"});
  assert.deepStrictEqual([PX2.sites[0].autofit, PX2.sites[0].ocultar, PX2.sites[0].semLogo], [true, [], true]);

  // ---------- contas: paineis e midia no servidor, login opcional ----------
  assert.strictEqual(info.contas, true);
  const conta = (cookie = "") => (caminho, op = {}) => fetch(url(caminho), {...op, headers: {"X-GTI": "1", "Content-Type": "application/json", ...(cookie ? {Cookie: cookie} : {}), ...(op.headers || {})}});
  const anon = conta();
  const pegaCookie = r => (r.headers.get("set-cookie") || "").split(";")[0];
  assert.strictEqual((await anon("/api/conta")).status, 401);
  // administrador inicial: criado sozinho, senha temporaria so no arquivo (modo 600), cadastro fechado ate ele abrir
  const ARQ_ADM = path.join(DADOS, "contas", "admin-inicial.txt");
  for (let k = 0; k < 30 && !fs.existsSync(ARQ_ADM); k++) await new Promise(r => setTimeout(r, 100));
  assert.strictEqual(fs.statSync(ARQ_ADM).mode & 0o777, 0o600);
  const senhaIni = /senha temporaria: (\S+)/.exec(fs.readFileSync(ARQ_ADM, "utf8"))[1];
  assert.ok(/usuario: admin\n/.test(fs.readFileSync(ARQ_ADM, "utf8")) && senhaIni.length >= 24);
  assert.strictEqual(info.cadastro, false);
  assert.strictEqual((await anon("/api/conta/registrar", {method: "POST", body: JSON.stringify({login: "noc.sede", senha: "senha-forte-1"})})).status, 403);
  const admCk = pegaCookie(await anon("/api/conta/entrar", {method: "POST", body: JSON.stringify({login: "admin", senha: senhaIni})})), adm = conta(admCk);
  const meAdm = await (await adm("/api/conta")).json(); assert.ok(meAdm.admin && meAdm.senhaTemporaria);
  const bloq = await adm("/api/admin/config"); assert.strictEqual(bloq.status, 403); assert.strictEqual((await bloq.json()).trocarSenha, true);   // troca obrigatoria
  assert.strictEqual((await adm("/api/paineis")).status, 403);
  assert.strictEqual((await adm("/api/conta/senha", {method: "POST", body: JSON.stringify({atual: senhaIni, nova: "senha-admin-1"})})).status, 200);
  assert.ok(!fs.existsSync(ARQ_ADM));                                                          // arquivo apagado depois da troca
  assert.strictEqual((await (await adm("/api/admin/config")).json()).cadastro, false);
  const anonCfg = await anon("/api/admin/config", {method: "PUT", body: '{"cadastro":true}'}); assert.strictEqual(anonCfg.status, 401);
  assert.strictEqual((await adm("/api/admin/config", {method: "PUT", body: '{"cadastro":"sim"}'})).status, 400);
  assert.strictEqual((await (await adm("/api/admin/config", {method: "PUT", body: '{"cadastro":true}'})).json()).cadastro, true);
  assert.strictEqual((await (await fetch(url("/api/info"))).json()).cadastro, true);
  assert.strictEqual((await anon("/api/conta/registrar", {method: "POST", body: JSON.stringify({login: "admin.ti", senha: "senha-admin-1"})})).status, 403);   // login de CONTAS_ADMIN e reservado
  assert.strictEqual((await anon("/api/conta/registrar", {method: "POST", body: JSON.stringify({login: "AB", senha: "12345678"})})).status, 400);       // login curto
  assert.strictEqual((await anon("/api/conta/registrar", {method: "POST", body: JSON.stringify({login: "noc.sede", senha: "curta"})})).status, 400);     // senha curta
  assert.strictEqual((await fetch(url("/api/conta/registrar"), {method: "POST", body: JSON.stringify({login: "noc.sede", senha: "senha-forte-1"})})).status, 403);  // sem X-GTI (CSRF)
  const reg = await anon("/api/conta/registrar", {method: "POST", body: JSON.stringify({login: "NOC.Sede", senha: "senha-forte-1"})});
  assert.strictEqual(reg.status, 201); assert.strictEqual((await reg.json()).login, "noc.sede");
  const ck1 = pegaCookie(reg); assert.match(reg.headers.get("set-cookie"), /HttpOnly; SameSite=Lax/);
  assert.strictEqual((await anon("/api/conta/registrar", {method: "POST", body: JSON.stringify({login: "noc.sede", senha: "outra-senha-9"})})).status, 409);
  assert.strictEqual((await anon("/api/conta/entrar", {method: "POST", body: JSON.stringify({login: "noc.sede", senha: "errada!!"})})).status, 401);
  const ent = await anon("/api/conta/entrar", {method: "POST", body: JSON.stringify({login: "noc.sede", senha: "senha-forte-1"})});
  assert.strictEqual(ent.status, 200); const ck2 = pegaCookie(ent);       // "TV remota": outra sessao do mesmo usuario
  const pc = conta(ck1), tvc = conta(ck2);
  const usuariosJson = fs.readFileSync(path.join(DADOS, "contas", "usuarios.json"), "utf8");
  assert.ok(!usuariosJson.includes("senha-forte-1") && !fs.readFileSync(path.join(DADOS, "contas", "sessoes.json"), "utf8").includes(ck1.split("=")[1]));  // so hash
  const novo = await (await pc("/api/paineis", {method: "POST", body: JSON.stringify({nome: "TV Sala NOC", cfg: {layout: 2, mode: "display", quadrants: [{links: [{title: "W", url: "https://g/d/x", duration: 30}]}]}})})).json();
  assert.ok(novo.id); assert.strictEqual(novo.cfg.mode, undefined); assert.strictEqual(novo.cfg.layout, 2);   // o modo e de cada tela
  assert.deepStrictEqual((await (await tvc("/api/conta")).json()).paineis.map(p => p.nome), ["TV Sala NOC"]);
  // a TV ouve o painel; o PC salva; a TV recebe
  const abT = new AbortController(), evT = await fetch(url(`/api/paineis/${novo.id}/eventos`), {headers: {Cookie: ck2}, signal: abT.signal});
  const dec = new TextDecoder(), lt = evT.body.getReader(); assert.match(dec.decode((await lt.read()).value), /"layout":2/);
  await pc(`/api/paineis/${novo.id}`, {method: "PUT", body: JSON.stringify({cfg: {layout: 3, quadrants: []}})});
  assert.match(dec.decode((await lt.read()).value), /"layout":3/); abT.abort();
  assert.strictEqual((await (await pc(`/api/paineis/${novo.id}/versoes`)).json()).versoes.length, 2);
  // midia: envia no PC, aparece na TV, video com Range
  const up = await pc("/api/midia/video.mp4", {method: "PUT", headers: {"Content-Type": "application/octet-stream", "X-Nome": "Vídeo Institucional.mp4"}, body: Buffer.from("0123456789")});
  const mid = await up.json(); assert.strictEqual(up.status, 201); assert.match(mid.url, /^api\/midia\/\d+-video-institucional\.mp4$/);
  assert.ok(U.urlOk(mid.url));
  assert.deepStrictEqual((await (await tvc("/api/midia")).json()).midia.map(m => m.url), [mid.url]);
  const parte = await fetch(url("/" + mid.url), {headers: {Cookie: ck2, Range: "bytes=2-5"}});
  assert.strictEqual(parte.status, 206); assert.strictEqual(await parte.text(), "2345");
  assert.strictEqual((await fetch(url("/" + mid.url))).status, 401);                          // sem sessao, nao ve
  assert.strictEqual((await pc("/api/midia/x.exe", {method: "PUT", body: "x"})).status, 400);   // so imagem/video
  // outro usuario nao ve nada do primeiro
  let outro = pegaCookie(await anon("/api/conta/registrar", {method: "POST", body: JSON.stringify({login: "recepcao", senha: "senha-forte-2"})}));
  assert.strictEqual((await conta(outro)(`/api/paineis/${novo.id}`)).status, 404);
  assert.strictEqual((await fetch(url("/" + mid.url), {headers: {Cookie: outro}})).status, 404);
  // envio vai direto para o disco: sem Content-Length (em partes) o teto da conta (1 MB no teste) vale durante a leitura
  const out = conta(outro), emPartes = n => new ReadableStream({start(c) { for (let k = 0; k < n; k++) c.enqueue(new Uint8Array(64 * 1024)); c.close(); }});
  const grande = await out("/api/midia/g.mp4", {method: "PUT", headers: {"Content-Type": "application/octet-stream"}, body: emPartes(32), duplex: "half"}).catch(e => ({status: "reset"}));
  assert.strictEqual(grande.status, 413);                                                         // 2 MB > 1 MB: le e descarta, responde 413
  const pequeno = await out("/api/midia/p.mp4", {method: "PUT", headers: {"Content-Type": "application/octet-stream"}, body: emPartes(8), duplex: "half"});
  assert.strictEqual(pequeno.status, 201); const pq = await pequeno.json(); assert.strictEqual(pq.tamanho, 512 * 1024);
  const pastaM = path.join(DADOS, "contas", fs.readdirSync(path.join(DADOS, "contas")).find(d => fs.existsSync(path.join(DADOS, "contas", d, "midia", pq.nome))), "midia");
  assert.deepStrictEqual(fs.readdirSync(pastaM), [pq.nome]);                                   // nada de .tmp sobrando
  assert.strictEqual((await (await out("/api/conta")).json()).midia_bytes, 512 * 1024);
  assert.strictEqual((await out("/api/midia/p2.mp4", {method: "PUT", headers: {"Content-Type": "application/octet-stream"}, body: new Uint8Array(600 * 1024)})).status, 507);  // passaria de 1 MB
  await out("/" + pq.url, {method: "DELETE"}); assert.strictEqual((await (await out("/api/conta")).json()).midia_bytes, 0);
  // teto do arquivo de paineis (2 MB): versoes antigas saem para caber, a atual fica
  const gigante = k => ({layout: 4, quadrants: [0, 1, 2, 3].map(q => ({links: Array.from({length: 50}, (_, i) => ({title: "x", url: `https://e.gov.br/${k}/${q}/${i}/` + "a".repeat(1950), duration: 30}))}))});
  const pGde = await (await out("/api/paineis", {method: "POST", body: JSON.stringify({nome: "Grande", cfg: gigante(0)})})).json();
  for (let k = 1; k <= 7; k++) assert.strictEqual((await out(`/api/paineis/${pGde.id}`, {method: "PUT", body: JSON.stringify({cfg: gigante(k)})})).status, 200);
  const arqP = path.join(path.dirname(pastaM), "paineis.json");
  assert.ok(fs.statSync(arqP).size <= 2 * 1024 * 1024, String(fs.statSync(arqP).size));
  const vs = (await (await out(`/api/paineis/${pGde.id}/versoes`)).json()).versoes;
  assert.ok(vs.length >= 2 && vs.length < 8, String(vs.length)); assert.match(vs[0].cfg.quadrants[0].links[0].url, /\/7\//);   // a atual e a ultima
  await out(`/api/paineis/${pGde.id}`, {method: "DELETE"});
  // no maximo 30 sessoes por usuario (cada login de TV cria uma; a mais antiga sai)
  for (let k = 0; k < 32; k++) await anon("/api/conta/entrar", {method: "POST", body: JSON.stringify({login: "recepcao", senha: "senha-forte-2"})});
  const sesRec = Object.values(JSON.parse(fs.readFileSync(path.join(DADOS, "contas", "sessoes.json"), "utf8"))).filter(x => x.login === "recepcao");
  assert.strictEqual(sesRec.length, 30);
  assert.strictEqual((await out("/api/conta")).status, 401);                                    // a sessao mais antiga saiu
  outro = pegaCookie(await anon("/api/conta/entrar", {method: "POST", body: JSON.stringify({login: "recepcao", senha: "senha-forte-2"})}));
  // troca de senha derruba as outras sessoes; sair encerra a sessao
  assert.strictEqual((await pc("/api/conta/senha", {method: "POST", body: JSON.stringify({atual: "senha-forte-1", nova: "senha-nova-123"})})).status, 200);
  assert.strictEqual((await tvc("/api/conta")).status, 401); assert.strictEqual((await pc("/api/conta")).status, 200);
  await pc("/api/conta/sair", {method: "POST"}); assert.strictEqual((await pc("/api/conta")).status, 401);
  // limite de tentativas por usuario
  const tent = []; for (let k = 0; k < 9; k++) tent.push((await anon("/api/conta/entrar", {method: "POST", body: JSON.stringify({login: "recepcao", senha: "errada-" + k})})).status);
  assert.deepStrictEqual([tent[0], tent.at(-1)], [401, 429]);

  // ---------- proxies de usuario: so contas autorizadas pelo administrador, destinos da lista, acesso pela chave ----------
  const info2 = await (await fetch(url("/api/info"))).json();
  assert.strictEqual(info2.proxyUsuarios, `http://{nome}.tv.teste:${HPORTA}`);
  const op = conta(pegaCookie(await anon("/api/conta/registrar", {method: "POST", body: JSON.stringify({login: "operador", senha: "senha-oper-1"})})));
  const novoPx = (c, b) => c("/api/conta/proxies", {method: "POST", body: JSON.stringify(b)});
  const pxBase = {nome: "noc-op", destino: `http://${IPL}:${GRAF}`, tipo: "grafana", token: "glsa_usuario", dashboards: "noc9"};
  assert.strictEqual((await (await adm("/api/conta")).json()).admin, true);
  assert.strictEqual((await (await op("/api/conta")).json()).podeProxy, false);
  assert.strictEqual((await novoPx(op, pxBase)).status, 403);                                // sem autorizacao
  assert.strictEqual((await op("/api/admin/usuarios")).status, 403);                           // so administrador
  const lu = (await (await adm("/api/admin/usuarios")).json()).usuarios;
  assert.deepStrictEqual(lu.filter(u => ["admin", "operador"].includes(u.login)).map(u => [u.login, u.admin, u.podeProxy]), [["admin", true, true], ["operador", false, false]]);
  assert.strictEqual((await adm("/api/admin/usuarios/operador", {method: "PUT", body: JSON.stringify({podeProxy: true})})).status, 200);
  // destinos fora da lista do administrador (inclusive loopback e metadados de nuvem) sao recusados
  for (const d of [`http://127.0.0.1:${GRAF}`, "http://169.254.169.254", "http://10.99.0.1:3000", "ftp://x", `http://u:p@${IPL}`])
    assert.strictEqual((await novoPx(op, {...pxBase, destino: d})).status, 400, d);
  assert.strictEqual((await novoPx(op, {...pxBase, nome: "admin"})).status, 400);                  // nome reservado
  assert.strictEqual((await novoPx(op, {...pxBase, nome: "fixo"})).status, 400);                   // nome de um proxy do .env (fixo.tv.teste)
  const cri = await novoPx(op, pxBase); assert.strictEqual(cri.status, 201);
  const px = await cri.json();
  assert.strictEqual(px.publico, `http://noc-op.tv.teste:${HPORTA}`); assert.strictEqual(px.temToken, true); assert.strictEqual(px.token, undefined);
  assert.ok(px.chave.length >= 32 && px.ativo);
  assert.strictEqual((await novoPx(op, pxBase)).status, 409);                                // nome unico entre todos
  // acesso: sem a chave nada passa; /__gti/entrar com a chave poe o cookie e volta ao caminho pedido
  const H = "noc-op.tv.teste";
  assert.strictEqual((await pedir(H, "/api/dashboards/uid/noc9")).status, 403);
  assert.strictEqual((await pedir(H, "/__gti/entrar?k=errada&volta=/d/noc9")).status, 403);
  const entPx = await pedir(H, `/__gti/entrar?k=${px.chave}&volta=${encodeURIComponent("/d/noc9?orgId=1")}`);
  assert.strictEqual(entPx.status, 302); assert.strictEqual(entPx.headers.get("location"), "/d/noc9?orgId=1");
  const ck = [].concat(entPx.headers.get("set-cookie"))[0];
  assert.match(ck, /^gti_px=[\w-]+; Path=\/; HttpOnly/); assert.match(ck, /SameSite=Lax/);
  for (const v of ["//evil.example/x", "/\\evil.example", "https://evil.example"])
    assert.strictEqual((await pedir(H, `/__gti/entrar?k=${px.chave}&volta=${encodeURIComponent(v)}`)).headers.get("location"), "/", v);   // sem redirecionamento aberto
  const comChave = {headers: {Cookie: `gti_px=${px.chave}; grafana_session=x`}};
  const dash = await pedir(H, "/api/dashboards/uid/noc9", comChave);
  assert.strictEqual(dash.status, 200); assert.strictEqual((await dash.json()).auth, "Bearer glsa_usuario");   // token do usuario injetado
  assert.strictEqual((await pedir(H, "/api/dashboards/uid/outro", comChave)).status, 403);                  // so os dashboards dele
  assert.strictEqual((await pedir(H, "/api/dashboards/db", {...comChave, method: "POST"})).status, 403);    // somente leitura
  assert.strictEqual((await pedir("nao-existe.tv.teste", "/api/health", comChave)).status, 421);
  // a TV conectada a conta recebe os proxies (com a chave); outra conta nao ve
  assert.deepStrictEqual((await (await op("/api/conta/proxies")).json()).proxies.map(p => [p.nome, p.chave === px.chave]), [["noc-op", true]]);
  assert.deepStrictEqual((await (await adm("/api/conta/proxies")).json()).proxies, []);
  // editar: token "" remove; nova chave corta quem tinha a antiga
  const ed1 = await (await op(`/api/conta/proxies/${px.id}`, {method: "PUT", body: JSON.stringify({novaChave: true, dashboards: "noc9,noc10"})})).json();
  assert.notStrictEqual(ed1.chave, px.chave); assert.strictEqual(ed1.temToken, true);
  assert.strictEqual((await pedir(H, "/api/dashboards/uid/noc9", comChave)).status, 403);
  const comChave2 = {headers: {Cookie: `gti_px=${ed1.chave}`}};
  assert.strictEqual((await pedir(H, "/api/dashboards/uid/noc10", comChave2)).status, 200);
  // retirar a autorizacao desliga o proxy na hora
  await adm("/api/admin/usuarios/operador", {method: "PUT", body: JSON.stringify({podeProxy: false})});
  assert.strictEqual((await pedir(H, "/api/dashboards/uid/noc9", comChave2)).status, 421);
  assert.strictEqual((await (await op("/api/conta/proxies")).json()).proxies[0].ativo, false);
  assert.strictEqual((await op(`/api/conta/proxies/${px.id}`, {method: "PUT", body: "{}"})).status, 403);
  await adm("/api/admin/usuarios/operador", {method: "PUT", body: JSON.stringify({podeProxy: true})});
  assert.strictEqual((await pedir(H, "/api/dashboards/uid/noc9", comChave2)).status, 200);
  // dois proxies criados ao mesmo tempo (a validacao espera o DNS): nenhum apaga o outro do arquivo
  const par = await Promise.all(["par-a", "par-b"].map(n => novoPx(op, {...pxBase, nome: n, destino: `http://${IPL}:${GRAF}`})));
  assert.deepStrictEqual(par.map(r => r.status), [201, 201]);
  const lp = (await (await op("/api/conta/proxies")).json()).proxies;
  assert.deepStrictEqual(lp.map(p => p.nome).sort(), ["noc-op", "par-a", "par-b"]);
  for (const p of lp.filter(x => x.nome.startsWith("par-"))) assert.strictEqual((await op(`/api/conta/proxies/${p.id}`, {method: "DELETE"})).status, 200);

  // ---------- concorrencia e administracao de contas ----------
  const reg2 = (login, senha, ip) => anon("/api/conta/registrar", {method: "POST", headers: {"X-Forwarded-For": ip}, body: JSON.stringify({login, senha})});
  // dois cadastros simultaneos do mesmo login: um so ganha (antes o segundo sobrescrevia a conta do primeiro)
  const dup = await Promise.all([1, 2].map(k => reg2("duplo", "senha-dupla-" + k, "10.9.9." + k)));
  assert.deepStrictEqual(dup.map(r => r.status).sort(), [201, 409]);
  const dcCk = pegaCookie(dup.find(r => r.status === 201)), dc = conta(dcCk);
  // painéis criados ao mesmo tempo: todos ficam (antes cada um gravava a lista lida antes do corpo chegar)
  await Promise.all(["A", "B", "C", "D"].map(n => dc("/api/paineis", {method: "POST", body: JSON.stringify({nome: n, cfg: {layout: 1}})})));
  assert.deepStrictEqual((await (await dc("/api/paineis")).json()).paineis.map(p => p.nome), ["A", "B", "C", "D"]);
  // X-Nome mal codificado nao vira erro interno; Range vazio entrega o arquivo inteiro
  const xn = await dc("/api/midia/a.png", {method: "PUT", headers: {"Content-Type": "application/octet-stream", "X-Nome": "%E0%A4%A"}, body: Buffer.from("png")});
  assert.strictEqual(xn.status, 201);
  assert.strictEqual((await fetch(url("/" + (await xn.json()).url), {headers: {Cookie: dcCk, Range: "bytes="}})).status, 200);
  // administrador cria conta com senha temporaria
  assert.strictEqual((await op("/api/admin/usuarios", {method: "POST", body: JSON.stringify({login: "tv.hall"})})).status, 403);
  const cr = await adm("/api/admin/usuarios", {method: "POST", body: JSON.stringify({login: "tv.hall"})});
  assert.strictEqual(cr.status, 201); const tmp1 = (await cr.json()).senha; assert.ok(tmp1.length >= 12);
  const hallCk = pegaCookie(await anon("/api/conta/entrar", {method: "POST", body: JSON.stringify({login: "tv.hall", senha: tmp1})})), hall = conta(hallCk);
  assert.strictEqual((await (await hall("/api/conta")).json()).senhaTemporaria, true);
  assert.strictEqual((await hall("/api/paineis", {method: "POST", body: JSON.stringify({nome: "X", cfg: {}})})).status, 403);   // so depois de trocar
  assert.strictEqual((await hall("/api/conta/senha", {method: "POST", body: JSON.stringify({atual: tmp1, nova: "senha-do-hall-0"})})).status, 200);
  const ph = await (await hall("/api/paineis", {method: "POST", body: JSON.stringify({nome: "Hall", cfg: {layout: 1}})})).json();
  const abH = new AbortController(), lh = (await fetch(url(`/api/paineis/${ph.id}/eventos`), {headers: {Cookie: hallCk}, signal: abH.signal})).body.getReader();
  await lh.read();
  // nova senha: sessoes da conta caem, inclusive o SSE de quem estava exibindo
  const ns = await (await adm("/api/admin/usuarios/tv.hall", {method: "PUT", body: JSON.stringify({novaSenha: true})})).json();
  assert.ok(ns.senha && ns.senha !== tmp1);
  assert.strictEqual((await hall("/api/conta")).status, 401);
  assert.strictEqual((await lh.read()).done, true); abH.abort();
  const hall2 = conta(pegaCookie(await anon("/api/conta/entrar", {method: "POST", body: JSON.stringify({login: "tv.hall", senha: ns.senha})})));
  assert.strictEqual((await hall2("/api/conta/senha", {method: "POST", body: JSON.stringify({atual: ns.senha, nova: "senha-do-hall-1"})})).status, 200);
  assert.strictEqual((await (await hall2("/api/conta")).json()).senhaTemporaria, false);
  // apagar conta: administrador nao; os dados somem; recriar o login nao devolve a sessao antiga
  assert.strictEqual((await adm("/api/admin/usuarios/admin", {method: "DELETE"})).status, 400);
  const pastas = () => fs.readdirSync(path.join(DADOS, "contas")).filter(d => fs.statSync(path.join(DADOS, "contas", d)).isDirectory()).length;
  const antesDel = pastas();
  assert.strictEqual((await adm("/api/admin/usuarios/tv.hall", {method: "DELETE"})).status, 200);
  assert.strictEqual(pastas(), antesDel - 1); assert.strictEqual((await hall2("/api/conta")).status, 401);
  await adm("/api/admin/usuarios", {method: "POST", body: JSON.stringify({login: "tv.hall"})});
  assert.strictEqual((await hall2("/api/conta")).status, 401);

  // ---------- pentest: o que foi achado e corrigido ----------
  // poluicao de prototipo: /api/paineis/__proto__ mudava o Object.prototype do processo (renomeava paineis de todos)
  const pPol = await (await dc("/api/paineis", {method: "POST", body: JSON.stringify({nome: "Original", cfg: {}})})).json();
  for (const pid of ["__proto__", "constructor", "prototype"]) assert.strictEqual((await dc(`/api/paineis/${pid}`, {method: "PUT", body: '{"nome":"POLUIDO"}'})).status, 404, pid);
  assert.strictEqual((await (await dc(`/api/paineis/${pPol.id}`, {method: "PUT", body: '{"cfg":{"layout":2}}'})).json()).nome, "Original");
  assert.strictEqual(({}).nome, undefined);
  assert.strictEqual((await adm("/api/admin/usuarios/constructor", {method: "DELETE"})).status, 404);
  assert.strictEqual((await anon("/api/conta/entrar", {method: "POST", body: '{"login":"constructor","senha":"12345678"}'})).status, 401);
  // limite de tentativas: 30 pedidos simultaneos passavam todos pela conferencia antes do 1o scrypt terminar
  const raj = await Promise.all(Array.from({length: 30}, (_, k) => anon("/api/conta/entrar", {method: "POST", headers: {"X-Forwarded-For": "10.7.7." + k}, body: JSON.stringify({login: "duplo", senha: "chute-" + k})}).then(r => r.status)));
  assert.strictEqual(raj.filter(x => x === 401).length, 8); assert.strictEqual(raj.filter(x => x === 429).length, 22);
  // usuario fora do formato (ex.: 4 KB) responde 401 na hora, sem scrypt e sem virar chave no mapa de tentativas
  assert.strictEqual((await anon("/api/conta/entrar", {method: "POST", body: JSON.stringify({login: "a".repeat(4000), senha: "x"})})).status, 401);
  // senha igual ao usuario
  assert.strictEqual((await dc("/api/conta/senha", {method: "POST", body: JSON.stringify({atual: "x", nova: "duplo"})})).status, 400);
  // corpo enviado devagar: fecha em 30 s (antes segurava a conexao ate 30 min)
  const lento = await new Promise(ok => { const t0 = Date.now(), so = net.connect(PORT, "127.0.0.1", () => {
    so.write("POST /api/conta/entrar HTTP/1.1\r\nHost: x\r\nX-GTI: 1\r\nContent-Length: 100\r\n\r\n{"); }); so.on("close", () => ok(Date.now() - t0)); so.on("error", () => {}); });
  assert.ok(lento >= 29e3 && lento < 40e3, String(lento));
  // cabecalhos: CSP com o hash dos scripts inline (texto injetado nao roda), X-Frame-Options, HSTS em https
  const hp = await fetch(url("/"), {headers: {"X-Forwarded-Proto": "https"}}), cspP = hp.headers.get("content-security-policy");
  assert.match(cspP, /script-src 'self' 'sha256-[\w+/=]+' 'sha256-[\w+/=]+';/); assert.ok(!/unsafe-inline[^;]*;/.test(cspP.split("script-src")[1].split(";")[0]));
  assert.strictEqual(hp.headers.get("x-frame-options"), "SAMEORIGIN"); assert.strictEqual(hp.headers.get("strict-transport-security"), "max-age=31536000");
  assert.strictEqual((await fetch(url("/"))).headers.get("strict-transport-security"), null);
  // arquivos das contas so para o dono (hash das senhas, sessoes, tokens do Grafana)
  const C = path.join(DADOS, "contas");
  assert.strictEqual(fs.statSync(C).mode & 0o777, 0o700);
  for (const f of ["usuarios.json", "sessoes.json", "config.json"]) assert.strictEqual(fs.statSync(path.join(C, f)).mode & 0o777, 0o600, f);
  // X-Forwarded-For: lixo nao vira IP; gateway da rede (docker-proxy da porta publicada) nao e confiavel
  const PXP = require("./proxy"), cf = PXP.confiarPadrao();
  assert.strictEqual(PXP.ipCliente({socket: {remoteAddress: "127.0.0.1"}, headers: {"x-forwarded-for": "x".repeat(99)}}, cf), "127.0.0.1");
  if (cf.exceto.length) assert.strictEqual(PXP.ipCliente({socket: {remoteAddress: cf.exceto[0]}, headers: {"x-forwarded-for": "203.0.113.9"}}, cf), cf.exceto[0]);
  assert.strictEqual(PXP.ipCliente({socket: {remoteAddress: "10.20.0.50"}, headers: {"x-forwarded-for": "203.0.113.9"}}, cf), "10.20.0.50");
  // SSE: no maximo 60 telas por conta (1500 conexoes de uma conta somavam ~30 MB)
  const abS = new AbortController(), sse = await Promise.all(Array.from({length: 62}, () => fetch(url(`/api/paineis/${pPol.id}/eventos`), {headers: {Cookie: dcCk}, signal: abS.signal})));
  // guarda as respostas (nao so o status): resposta sem referencia e fechada pelo coletor de lixo do fetch, a conexao cai
  // e o servidor libera a vaga; dai entravam mais de 60 de vez em quando
  assert.strictEqual(sse.filter(x => x.status === 200).length, 60); assert.strictEqual(sse.filter(x => x.status === 429).length, 2); abS.abort();

  // ---------- dados das contas em disco: paineis e sessoes sobrevivem ao reinicio do servidor ----------
  const rec = conta(outro);
  const pr = await (await rec("/api/paineis", {method: "POST", body: JSON.stringify({nome: "Recepção", cfg: {layout: 1, quadrants: [{links: [{title: "Boas-vindas", url: "midia/codevasf-logo.svg", duration: 20}]}]}})})).json();
  await adm("/api/admin/config", {method: "PUT", body: '{"cadastro":false}'});
  srv.kill(); await new Promise(r => srv.once("exit", r));
  srv = spawn(process.execPath, [path.join(__dirname, "server.js")], {env: {...ENV, CONTAS_CADASTRO: "aberto"}, stdio: "inherit"}); await esperar();
  // a escolha do administrador fica guardada (vale mais que CONTAS_CADASTRO) e nao se cria outro administrador inicial
  assert.strictEqual((await (await fetch(url("/api/info"))).json()).cadastro, false);
  assert.strictEqual((await reg2("visitante", "senha-visita-1", "10.9.8.1")).status, 403);
  assert.ok(!fs.existsSync(ARQ_ADM));
  const volta = await (await rec(`/api/paineis/${pr.id}`)).json();         // mesma sessao (cookie) depois do reinicio
  assert.strictEqual(volta.nome, "Recepção"); assert.strictEqual(volta.cfg.quadrants[0].links[0].title, "Boas-vindas");
  assert.strictEqual((await pedir(H, "/api/dashboards/uid/noc9", comChave2)).status, 200);          // proxy de usuario volta sozinho
  await op(`/api/conta/proxies/${px.id}`, {method: "DELETE"});
  assert.strictEqual((await pedir(H, "/api/dashboards/uid/noc9", comChave2)).status, 421);
  // salas e PIN foram removidos (sincronismo agora e pela conta)
  for (const r of ["/api/sala/AAAAAAAAAAAAAAAAAAAAAA", "/api/pin/AAAAAAAAAAAAAAAAAAAAAA"]) assert.notStrictEqual((await fetch(url(r))).status, 200, r);
  console.log("ok: todos os testes passaram");
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => { srv.kill(); alvo.close(); grafana.close(); fs.rmSync(DADOS, {recursive: true, force: true}); });
