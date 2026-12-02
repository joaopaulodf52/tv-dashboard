// Teste do servidor sem dependencias: node test.js
const {spawn} = require("child_process");
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const http = require("http");
const os = require("os");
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
const ENV = {...process.env, PORT, DADOS_DIR: DADOS, PROXY_1_DESTINO: `http://127.0.0.1:${ALVO}`, PROXY_1_PORTA: PPORTA,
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
  assert.strictEqual(salvo.extra, undefined);                    // campo desconhecido descartado
  assert.deepStrictEqual(salvo.tela, {resolucao: "3840x2160", ajuste: "esticar"});
  assert.strictEqual(U.normalizar({tela: {resolucao: "999x1", ajuste: "x"}}).tela.resolucao, "auto");
  assert.deepStrictEqual(U.normalizar({tela: {divX: 0.3333, divY: 2}}).tela, {resolucao: "auto", ajuste: "conter", divX: 0.333});  // divisoria; fora de 0,1-0,9 cai
  assert.strictEqual(salvo.quadrants.length, 4);                 // sempre 4 areas
  assert.deepStrictEqual(salvo.quadrants[0].links[0], {title: "Zabbix", url: "http://10.0.0.1/", duration: 5, zoom: 100});  // minimo 5 s
  assert.strictEqual(salvo.quadrants[0].links[1].duration, 30);
  assert.strictEqual(U.normalizar({quadrants: [{links: [{url: "http://a/", zoom: 9999}]}]}).quadrants[0].links[0].zoom, 400);
  assert.throws(() => U.normalizar([]));
  // nome da midia guardada no navegador
  assert.strictEqual(U.nomeMidia("Vídeo da Recepção.MP4", 1), "1-video-da-recepcao.mp4");
  assert.strictEqual(U.nomeMidia("pagina.html", 1), null); assert.strictEqual(U.nomeMidia("semextensao", 1), null);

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
  const est = U.encaixe(800, 1000, 1920, 1080, "esticar");
  assert.ok(Math.abs(est.sx * 1920 - 800) < 1e-9 && Math.abs(est.sy * 1080 - 1000) < 1e-9);

  assert.strictEqual(U.proximoZoom(100, 1), 110); assert.strictEqual(U.proximoZoom(100, -1), 90); assert.strictEqual(U.proximoZoom(400, 1), 400);
  assert.strictEqual(U.proximoZoom(25, -1), 25); assert.strictEqual(U.proximoZoom(130, -1), 125); assert.strictEqual(U.proximoZoom(57, 0), 100);

  // YAML: ida e volta exata + arquivo escrito a mao
  const cfgY = {layout: 3, mode: "display", tela: {resolucao: "1920x1080", ajuste: "conter"}, quadrants: [
    {links: [{title: 'Zab: "bix" #1', url: "http://10.0.0.1:8080/z?a=1#x", duration: 30}, {title: "it's", url: "midia/1-logo.png", duration: 15}]},
    {links: []}, {links: [{title: "", url: "https://youtu.be/dQw4w9WgXcQ", duration: 90}]}, {links: []}]};
  assert.deepStrictEqual(U.lerYaml(U.paraYaml(cfgY)), cfgY);
  const mao = U.lerYaml(`# feito a mao
layout: 2
tela:
  resolucao: 3840x2160   # 4K
  ajuste: esticar
quadrants:
- links:
  - title: Grafana NOC
    url: http://grafana.local:3000/d/abc?kiosk
    duration: 60
  - url: 'https://x.com/a#b'
    duration: 5
- links: []
`);
  assert.deepStrictEqual(mao, {layout: 2, tela: {resolucao: "3840x2160", ajuste: "esticar"}, quadrants: [
    {links: [{title: "Grafana NOC", url: "http://grafana.local:3000/d/abc?kiosk", duration: 60}, {url: "https://x.com/a#b", duration: 5}]}, {links: []}]});
  assert.deepStrictEqual(U.lerConfigTexto('{"layout": 1}'), {layout: 1});      // JSON tambem entra
  assert.throws(() => U.lerYaml(["layout: 2", "  solto: 1"].join("\n")));  // indentacao sem dono = erro claro

  // /api/info: proxies configurados (sem o token) e se as salas vao para o disco
  const info = await (await fetch(url("/api/info"))).json();
  assert.match(info.versao, /^[0-9a-f]{12}$/);   // hash do conteudo: as TVs se recarregam quando muda
  assert.deepStrictEqual({...info, versao: undefined}, {versao: undefined, proxies: [{destino: `http://127.0.0.1:${ALVO}`, porta: PPORTA, publico: null, login: "token"}], salasEmDisco: true});
  assert.strictEqual((await (await fetch(url("/health"))).json()).versao, info.versao);

  // ---------- arquivos estaticos: gzip, ETag/304, cache longo so para o .js da versao atual, cabecalhos de seguranca ----------
  const pg = await fetch(url("/"), {headers: {"Accept-Encoding": "gzip"}});
  assert.strictEqual(pg.headers.get("content-encoding"), "gzip");       // fetch descompacta sozinho
  assert.match(await pg.text(), new RegExp(`src="util\\.js\\?v=${info.versao}"`));
  assert.strictEqual(pg.headers.get("cache-control"), "no-cache");
  assert.match(pg.headers.get("content-security-policy"), /frame-ancestors 'self'/);
  assert.strictEqual(pg.headers.get("x-content-type-options"), "nosniff");
  assert.strictEqual((await fetch(url("/"), {headers: {"If-None-Match": pg.headers.get("etag")}})).status, 304);
  const js = await fetch(url(`/util.js?v=${info.versao}`));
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

  // ---------- sala de sincronizacao: cifra no navegador, servidor so repassa ----------
  const sala = U.novaSala(), [sid, chave] = sala.split(".");
  assert.match(sala, U.SALA); assert.notStrictEqual(U.novaSala(), sala);
  const cfgS = {layout: 2, quadrants: [{links: [{url: "http://zabbix.segredo/"}]}]};
  const blob = await U.cifrar(chave, cfgS);
  assert.ok(!blob.includes("zabbix") && blob !== await U.cifrar(chave, cfgS));   // opaco e com IV novo a cada envio
  assert.deepStrictEqual(await U.decifrar(chave, blob), cfgS);
  await assert.rejects(U.decifrar(U.novaSala().split(".")[1], blob));            // chave errada nao abre
  await assert.rejects(U.decifrar(chave, blob.slice(0, -2) + (blob.endsWith("AA") ? "BB" : "AA")));  // adulterado nao abre
  assert.match(U.novoPin(), /^\d{6}$/);
  const p1 = await U.chavesDoPin("123456");
  assert.deepStrictEqual(p1, await U.chavesDoPin("123456")); assert.notStrictEqual(p1.id, (await U.chavesDoPin("123457")).id);
  assert.match(p1.id, /^[\w-]{22}$/); assert.match(p1.id + "." + p1.chave, U.SALA);

  // SSE: quem esta ouvindo recebe o blob de outro navegador; sala nova manda so o "keep-alive"
  const ab = new AbortController(), ev = await fetch(url(`/api/sala/${sid}`), {signal: ab.signal});
  assert.match(ev.headers.get("content-type"), /text\/event-stream/);
  const leitor = ev.body.getReader(), dec = new TextDecoder();
  assert.strictEqual(dec.decode((await leitor.read()).value), ": ok\n\n");
  assert.strictEqual((await fetch(url(`/api/sala/${sid}`), {method: "PUT", body: blob})).status, 200);
  assert.strictEqual(dec.decode((await leitor.read()).value), `data: ${blob}\n\n`);
  ab.abort();
  const ev2 = await fetch(url(`/api/sala/${sid}`)), l2 = ev2.body.getReader();  // quem entra depois recebe o estado atual
  assert.strictEqual(dec.decode((await l2.read()).value), `data: ${blob}\n\n`); l2.cancel();
  assert.strictEqual((await fetch(url(`/api/sala/${sid}`), {method: "PUT", body: '{"layout":1}'})).status, 400);  // texto claro recusado
  assert.strictEqual((await fetch(url(`/api/sala/${sid}`), {method: "PUT", body: "a.b" + "c".repeat(1 << 20)})).status, 413);
  assert.strictEqual((await fetch(url("/api/sala/curto"))).status, 400);
  // convite do PIN
  const convite = await U.cifrar(p1.chave, {sala});
  assert.strictEqual((await fetch(url(`/api/pin/${p1.id}`), {method: "PUT", body: convite})).status, 200);
  assert.strictEqual((await U.decifrar(p1.chave, (await (await fetch(url(`/api/pin/${p1.id}`))).json()).blob)).sala, sala);
  assert.strictEqual((await fetch(url(`/api/pin/${(await U.chavesDoPin("000001")).id}`))).status, 404);
  assert.match(await (await fetch(url("/tv"))).text(), /GTI-UIT/);  // link da TV abre o painel

  console.log("test ok");
  // ---------- salas em disco e versoes: sobrevivem ao reinicio ----------
  const sala2 = U.novaSala(), [sid2, k2] = sala2.split(".");
  const v1 = await U.cifrar(k2, {layout: 1}), v2 = await U.cifrar(k2, {layout: 2}), v3 = await U.cifrar(k2, {layout: 3});
  for (const b of [v1, v2, v3]) assert.strictEqual((await fetch(url(`/api/sala/${sid2}`), {method: "PUT", body: b})).status, 200);
  assert.ok(fs.existsSync(path.join(DADOS, "salas", sid2 + ".json")));
  assert.ok(!fs.readFileSync(path.join(DADOS, "salas", sid2 + ".json"), "utf8").includes("layout"));  // so cifrado no disco
  srv.kill(); await new Promise(r => srv.once("exit", r));
  srv = spawn(process.execPath, [path.join(__dirname, "server.js")], {env: ENV, stdio: "inherit"}); await esperar();
  const ev3 = await fetch(url(`/api/sala/${sid2}`)), l3 = ev3.body.getReader();
  assert.strictEqual(dec.decode((await l3.read()).value), `data: ${v3}\n\n`); l3.cancel();  // estado atual voltou do disco
  const {versoes} = await (await fetch(url(`/api/sala/${sid2}/versoes`))).json();
  assert.deepStrictEqual(versoes.map(v => v.blob), [v3, v2, v1]); assert.strictEqual(versoes[0].atual, true);
  assert.deepStrictEqual(await U.decifrar(k2, versoes[2].blob), {layout: 1});      // o navegador restaura a mais antiga
  assert.strictEqual((await fetch(url(`/api/pin/${sid2}/versoes`))).status, 404);
  // PIN: no maximo 30 tentativas por IP em 5 min (6 digitos dariam para varrer no prazo do convite)
  const pinAleatorio = () => fetch(url(`/api/pin/${U.novaSala().split(".")[0]}`)).then(r => r.status);
  const status = []; for (let k = 0; k < 32; k++) status.push(await pinAleatorio());
  assert.ok(status.slice(0, 25).every(x => x === 404) && status.at(-1) === 429, status.join(","));
  console.log("ok: todos os testes passaram");
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => { srv.kill(); alvo.close(); fs.rmSync(DADOS, {recursive: true, force: true}); });
