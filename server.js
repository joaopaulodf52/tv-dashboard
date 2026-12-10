// GTI-UIT: servidor HTTP puro (sem dependencias) que entrega o painel.
// A configuracao e as imagens/videos ficam no navegador de cada pessoa (localStorage e IndexedDB).
// Contas (opcional, contas.js): paineis com nome e midia de cada usuario guardados em DADOS_DIR.
// Proxy de dashboards (opcional, proxy.js): uma porta por sistema, para abrir no iframe o que nao abre direto.
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const zlib = require("zlib");
const PROXY = require("./proxy");

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, "public");
const TIPOS = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
               ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon"};
// ---------- arquivos estaticos: carregados uma vez, ja comprimidos (a pasta e imutavel no container) ----------
// Versao = hash do conteudo: so muda quando o codigo muda. As TVs consultam /api/info e se recarregam
// sozinhas quando a versao muda (deploy chega a todas as telas sem ninguem mexer nelas).
const COMPRIME = new Set([".html", ".js", ".css", ".json", ".svg"]);
function lerPasta(dir, base = "") {
  const out = {};
  for (const n of fs.readdirSync(dir, {withFileTypes: true})) {
    const rel = base + "/" + n.name;
    if (n.isDirectory()) Object.assign(out, lerPasta(path.join(dir, n.name), rel));
    else out[rel] = fs.readFileSync(path.join(dir, n.name));
  }
  return out;
}
const BRUTOS = lerPasta(PUBLIC);
const VERSAO = crypto.createHash("sha256").update(Object.entries(BRUTOS).sort().map(([k, v]) => k + v.length + crypto.createHash("sha1").update(v).digest("hex")).join()).digest("hex").slice(0, 12);
const ARQUIVOS = {};
for (const [rota, buf] of Object.entries(BRUTOS)) {
  const ext = path.extname(rota).toLowerCase();
  // index: scripts com ?v=<versao> (proxy/CDN nunca serve um util.js velho, e o navegador pode guardar o .js para sempre)
  const corpo = rota === "/index.html" ? Buffer.from(buf.toString("utf8").replace(/src="(\w+\.js)"/g, `src="$1?v=${VERSAO}"`)) : buf;
  ARQUIVOS[rota] = {corpo, gz: COMPRIME.has(ext) ? zlib.gzipSync(corpo, {level: 9}) : null, tipo: TIPOS[ext] || "application/octet-stream",
                    etag: '"' + crypto.createHash("sha1").update(corpo).digest("base64url").slice(0, 16) + '"',
                    csp: ext === ".html" ? csp(corpo.toString("utf8")) : null};
}
// Complemento "Interacao" (Chrome/Edge) para baixar e instalar na maquina da TV: arquivos de complemento/ lidos uma vez,
// na subida; o zip (metodo "stored", sem compressao: os arquivos sao pequenos e o zip fica simples) e montado a cada
// download porque pode levar o endereco do painel (painel.json): a extensao instalada ja sabe onde agir.
const DIR_COMPLEMENTO = path.join(__dirname, "complemento");
// subpastas entram com "/" no nome (icones/16.png); so arquivos
const ARQS_COMPLEMENTO = (fs.existsSync(DIR_COMPLEMENTO) ? fs.readdirSync(DIR_COMPLEMENTO, {recursive: true}) : [])
  .filter(n => fs.statSync(path.join(DIR_COMPLEMENTO, n)).isFile()).map(n => n.split(path.sep).join("/")).sort()
  .map(nome => [nome, fs.readFileSync(path.join(DIR_COMPLEMENTO, nome))]);
function zipar(arquivos) {
  const locais = [], centrais = []; let pos = 0;
  for (const [nome, dados] of arquivos) {
    const n = Buffer.from(nome), crc = zlib.crc32(dados);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6);   // utf-8
    h.writeUInt32LE(crc, 14); h.writeUInt32LE(dados.length, 18); h.writeUInt32LE(dados.length, 22); h.writeUInt16LE(n.length, 26);
    h.writeUInt16LE(0x21, 12);   // data fixa (01/01/1980): o zip so muda quando os arquivos mudam
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8);
    c.writeUInt16LE(0x21, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(dados.length, 20); c.writeUInt32LE(dados.length, 24);
    c.writeUInt16LE(n.length, 28); c.writeUInt32LE(pos, 42);
    locais.push(h, n, dados); centrais.push(c, n); pos += 30 + n.length + dados.length;
  }
  const central = Buffer.concat(centrais), fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(centrais.length / 2, 8); fim.writeUInt16LE(centrais.length / 2, 10);
  fim.writeUInt32LE(central.length, 12); fim.writeUInt32LE(pos, 16);
  return Buffer.concat([...locais, central, fim]);
}
const COMPLEMENTO = zipar(ARQS_COMPLEMENTO);
// ?painel=<origem>: o endereco do painel como o navegador o ve (atras do proxy reverso o servidor nao sabe se e https).
// So entra se for exatamente uma origem http(s) com o mesmo host do pedido: um link de outro site nao consegue
// fazer a extensao agir no endereco dele.
function painelDoPedido(req, valor) {
  if (!valor || valor.length > 200) return null;
  let u; try { u = new URL(valor); } catch { return null; }
  return /^https?:$/.test(u.protocol) && u.origin === valor && u.host === String(req.headers.host || "").toLowerCase() ? u.origin : null;
}
// versao da extensao servida: o painel avisa quando a instalada no navegador e mais antiga
let VERSAO_EXTENSAO = null;
try { VERSAO_EXTENSAO = JSON.parse(fs.readFileSync(path.join(DIR_COMPLEMENTO, "manifest.json"), "utf8")).version; } catch {}
// Cabecalhos de seguranca das paginas. CSP: so rodam os scripts do proprio painel (arquivos daqui e os blocos inline
// conferidos pelo hash, calculado ao subir): um texto injetado numa pagina nao executa. Imagem, video e iframe podem vir
// de qualquer http(s): e o que a pessoa cadastra nas areas. Ninguem embute o painel; nada de plugin/base/form externos.
function csp(html) {
  const hashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => `'sha256-${crypto.createHash("sha256").update(m[1]).digest("base64")}'`);
  return [`default-src 'self'`, `script-src 'self' ${hashes.join(" ")}`, `style-src 'self' 'unsafe-inline'`, `img-src 'self' data: blob: http: https:`,
          `media-src 'self' blob: http: https:`, `frame-src http: https:`, `connect-src 'self' http: https:`, `font-src 'self' data:`, `worker-src 'self'`,
          `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'self'`].join("; ");
}
const SEGURANCA = {"X-Content-Type-Options": "nosniff", "Referrer-Policy": "strict-origin-when-cross-origin", "X-Frame-Options": "SAMEORIGIN",
                   "Cross-Origin-Opener-Policy": "same-origin", "Content-Security-Policy": "frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self'"};
const CFG_PROXY = PROXY.lerConfig();
const PROXIES = PROXY.publicos(CFG_PROXY);

function json(res, status, obj) {
  res.writeHead(status, {"Content-Type": TIPOS[".json"], "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"});
  res.end(JSON.stringify(obj));
}

function servir(req, res, rota, versionado) {
  const a = ARQUIVOS[rota];
  if (!a) return json(res, 404, {erro: "nao encontrado"});
  const h = {"Content-Type": a.tipo, "ETag": a.etag, "Vary": "Accept-Encoding", ...SEGURANCA, ...(a.csp ? {"Content-Security-Policy": a.csp} : {}),
             // https (proxy reverso avisa): o navegador passa a recusar http neste endereco por 1 ano
             ...(String(req.headers["x-forwarded-proto"] || "").startsWith("https") ? {"Strict-Transport-Security": "max-age=31536000"} : {}),
             // .js com ?v=<versao atual>: imutavel; o resto revalida (304 barato) a cada uso
             "Cache-Control": versionado ? "public, max-age=31536000, immutable" : rota.startsWith("/midia/") ? "public, max-age=86400" : "no-cache"};
  if (req.headers["if-none-match"] === a.etag) { res.writeHead(304, h); return res.end(); }
  const gz = a.gz && /\bgzip\b/.test(req.headers["accept-encoding"] || "");
  const corpo = gz ? a.gz : a.corpo;
  if (gz) h["Content-Encoding"] = "gzip";
  h["Content-Length"] = corpo.length;
  res.writeHead(200, h);
  res.end(req.method === "HEAD" ? undefined : corpo);
}

// IP real do cliente (atras do proxy reverso, so o que os proxies confiaveis acrescentaram ao X-Forwarded-For):
// usado nos limites de tentativas de login e cadastro das contas
const ipCliente = req => PROXY.ipCliente(req, CFG_PROXY.confiar);

// ---------- contas de usuario (opcionais): paineis com nome e midia guardados no servidor (contas.js) ----------
const DADOS = process.env.DADOS_DIR || path.join(__dirname, "dados");
const proxies = PROXY.iniciar(CFG_PROXY);   // antes das contas: elas ligam os proxies de usuario guardados
const CONTAS = require("./contas").criar(DADOS, console.log, {proxies: proxies.usuarios || null});

// versao vista pelas TVs: codigo + configuracao dos proxies. Mudou o .env (ex.: porta do proxy), as TVs
// em exibicao se recarregam sozinhas e passam a usar o endereco novo.
const VERSAO_INFO = crypto.createHash("sha256").update(VERSAO + JSON.stringify(PROXIES)).digest("hex").slice(0, 12);
// Prazo para o pedido chegar inteiro: 30 s. Antes o teto era o do servidor (30 min, por causa dos videos): quem mandasse
// o corpo 1 byte por vez prendia a conexao esse tempo todo, sem entrar. So o envio de midia de conta autenticada estende.
const PRAZO = 30e3, PRAZO_ENVIO = 30 * 60e3;
function prazoDoCorpo(req) {
  if (req.complete) return;
  let t;
  const armar = ms => { clearTimeout(t); t = setTimeout(() => { if (!req.complete) req.socket.destroy(); }, ms); t.unref(); };
  armar(PRAZO);
  req.estender = () => armar(PRAZO_ENVIO);
  const fim = () => clearTimeout(t); req.on("end", fim); req.on("close", fim);
}
const servidor = http.createServer((req, res) => {
  prazoDoCorpo(req);
  let rota;
  try { rota = decodeURIComponent(new URL(req.url, "http://x").pathname); } catch { return json(res, 400, {erro: "url invalida"}); }
  if (rota === "/health") return json(res, 200, {ok: true, versao: VERSAO});
  if (rota === "/api/info" && req.method === "GET") return json(res, 200, {versao: VERSAO_INFO, proxies: PROXIES, contas: CONTAS.ativo(), cadastro: CONTAS.cadastro(), proxyUsuarios: proxies.usuarios ? proxies.usuarios.modelo : null, extensao: VERSAO_EXTENSAO});
  if (rota === "/api/proxies" && req.method === "GET") return json(res, 200, PROXY.estados(CFG_PROXY, proxies));   // saude dos proxies (sem token)
  if (/^\/api\/(conta|paineis|midia|admin)(\/|$)/.test(rota)) { CONTAS.rota(req, res, rota, ipCliente(req)); return; }
  if (req.method !== "GET" && req.method !== "HEAD") return json(res, 405, {erro: "metodo nao permitido"});
  if (rota === "/complemento.zip") {
    const painel = painelDoPedido(req, new URL(req.url, "http://x").searchParams.get("painel"));
    const zip = painel ? zipar([...ARQS_COMPLEMENTO, ["painel.json", Buffer.from(JSON.stringify({paineis: [painel]}))]]) : COMPLEMENTO;
    res.writeHead(200, {"Content-Type": "application/zip", "Content-Length": zip.length, "Cache-Control": "no-store",
                        "Content-Disposition": 'attachment; filename="gti-uit-interacao.zip"', "X-Content-Type-Options": "nosniff"});
    return res.end(req.method === "HEAD" ? undefined : zip);
  }
  const alvo = rota === "/" || rota === "/tv" ? "/index.html" : path.posix.normalize(rota);  // /tv: links antigos de TV abrem o painel
  if (alvo.includes("..")) return json(res, 403, {erro: "proibido"});
  servir(req, res, alvo, new URL(req.url, "http://x").searchParams.get("v") === VERSAO && alvo.endsWith(".js"));
});
servidor.keepAliveTimeout = 65e3;   // maior que o keep-alive do proxy reverso (evita 502 esporadico em conexao reaproveitada)
// envio de video de ate 100 MB por rede lenta: o padrao do Node (300 s para receber o pedido inteiro) cortava no meio
servidor.requestTimeout = PRAZO_ENVIO + 60e3;   // teto geral; o prazo de cada pedido e o prazoDoCorpo
servidor.listen(PORT, () => console.log(`gti-uit na porta ${PORT} (contas ${CONTAS.ativo() ? "em " + DADOS : "desligadas: sem pasta de dados gravavel"})`));

// docker stop: fecha as conexoes SSE dos paineis (as TVs reconectam sozinhas) e sai na hora, sem esperar os 10 s do SIGKILL
function encerrar(sinal) {
  console.log(`${sinal}: encerrando`);
  CONTAS.fechar();
  servidor.close(); proxies.forEach(p => p.close());
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on("SIGTERM", () => encerrar("SIGTERM"));
process.on("SIGINT", () => encerrar("SIGINT"));
process.on("uncaughtException", e => { console.error("erro nao tratado:", e); process.exit(1); });   // o Docker reinicia
