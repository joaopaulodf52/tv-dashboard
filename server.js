// GTI-UIT: servidor HTTP puro (sem dependencias) que entrega o painel.
// A configuracao e as imagens/videos ficam no navegador de cada pessoa (localStorage e IndexedDB).
// Salas de sincronizacao (opcional): o servidor guarda so a configuracao ja cifrada no navegador,
// em disco (DADOS_DIR) com as ultimas versoes, para sobreviver a reinicios e permitir desfazer.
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
                    etag: '"' + crypto.createHash("sha1").update(corpo).digest("base64url").slice(0, 16) + '"'};
}
// cabecalhos de seguranca das paginas: o painel nao pode ser embutido por outro site; nada de plugin/base/form externos
const SEGURANCA = {"X-Content-Type-Options": "nosniff", "Referrer-Policy": "strict-origin-when-cross-origin",
                   "Content-Security-Policy": "frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self'"};
const CFG_PROXY = PROXY.lerConfig();
const PROXIES = PROXY.publicos(CFG_PROXY);

function json(res, status, obj) {
  res.writeHead(status, {"Content-Type": TIPOS[".json"], "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"});
  res.end(JSON.stringify(obj));
}

function servir(req, res, rota, versionado) {
  const a = ARQUIVOS[rota];
  if (!a) return json(res, 404, {erro: "nao encontrado"});
  const h = {"Content-Type": a.tipo, "ETag": a.etag, "Vary": "Accept-Encoding", ...SEGURANCA,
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

// ---------- limite por IP para o PIN (6 digitos: sem limite, daria para varrer os 5 minutos de validade) ----------
const TENTATIVAS = new Map(), JANELA = 5 * 60e3, MAX_PIN = 30;
const PRIVADO = /^(::ffff:)?(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)|^::1$|^f[cd]/;
function ipCliente(req) {
  const par = req.socket.remoteAddress || "";
  const xff = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  return PRIVADO.test(par) && xff ? xff : par;   // atras do proxy reverso (rede privada), vale o IP que ele informa
}
function excedeu(req) {
  const ip = ipCliente(req), agora = Date.now();
  const lista = (TENTATIVAS.get(ip) || []).filter(t => agora - t < JANELA);
  lista.push(agora); TENTATIVAS.set(ip, lista);
  return lista.length > MAX_PIN;
}

// ---------- salas de sincronizacao (opcional) ----------
const ID = /^[\w-]{22}$/, BLOB = /^[\w-]+\.[\w-]+$/;
// So blobs cifrados no navegador: o servidor nao tem a chave. Cada sala vai para DADOS_DIR/salas/<id>.json
// (gravacao atomica) com as ultimas VERSOES versoes, para sobreviver a reinicio/atualizacao e permitir
// restaurar uma configuracao anterior. Sem pasta gravavel, funciona so em memoria, como antes.
const DADOS = process.env.DADOS_DIR || path.join(__dirname, "dados");
const PASTA_SALAS = path.join(DADOS, "salas");
const VERSOES = 20;
let gravavel = false;
try { fs.mkdirSync(PASTA_SALAS, {recursive: true}); fs.accessSync(PASTA_SALAS, fs.constants.W_OK); gravavel = true; }
catch (e) { console.log(`salas so em memoria: ${PASTA_SALAS} sem permissao de gravacao (${e.code})`); }
// contas de usuario (opcionais): paineis com nome e midia guardados no servidor (contas.js)
const CONTAS = require("./contas").criar(DADOS);
const salas = new Map();     // id -> {blob, t, versoes: [{t, blob}], ouvintes: Set<res>}
const arqSala = id => path.join(PASTA_SALAS, id + ".json");
function gravarSala(id, s) {
  if (!gravavel) return;
  const tmp = arqSala(id) + ".tmp";
  try { fs.writeFileSync(tmp, JSON.stringify({blob: s.blob, t: s.t, versoes: s.versoes || []})); fs.renameSync(tmp, arqSala(id)); }
  catch (e) { console.log(`sala ${id.slice(0, 6)}: nao gravou (${e.code})`); }
}
if (gravavel) for (const f of fs.readdirSync(PASTA_SALAS)) {
  const id = f.replace(/\.json$/, "");
  if (!ID.test(id) || f === id) continue;
  try { const d = JSON.parse(fs.readFileSync(arqSala(id), "utf8")); if (BLOB.test(d.blob)) salas.set(id, {blob: d.blob, t: d.t, versoes: d.versoes || [], ouvintes: new Set()}); }
  catch { console.log("sala ilegivel ignorada: " + f); }
}
const convites = new Map();  // endereco derivado do PIN -> {blob, t}
const MAX_BLOB = 1 << 20, MAX_TOTAL = 24 << 20, MAX_OUVINTES = 50;  // cabe no mem_limit de 64 MB
const SALA_TTL = 180 * 864e5, PIN_TTL = 5 * 60e3;                   // sala sem uso ha 180 dias; convite do PIN 5 min
const ocupado = () => [...salas.values(), ...convites.values()].reduce((n, s) => n + (s.blob ? s.blob.length : 0), 0);

function lerBlob(req, res, f) {
  let n = 0; const partes = [];
  req.on("data", c => { n += c.length; if (n <= MAX_BLOB) partes.push(c); });
  req.on("end", () => {
    const b = Buffer.concat(partes).toString();
    if (n > MAX_BLOB) return json(res, 413, {erro: "configuracao grande demais"});
    if (!BLOB.test(b)) return json(res, 400, {erro: "esperado um blob cifrado"});
    if (ocupado() + b.length > MAX_TOTAL) return json(res, 507, {erro: "servidor sem espaco para salas agora"});
    f(b);
  });
}

function rotaSala(req, res, tipo, id, extra) {
  if (!ID.test(id)) return json(res, 400, {erro: "id invalido"});
  if (extra === "versoes") {  // historico cifrado: o navegador decifra e escolhe qual restaurar
    if (req.method !== "GET") return json(res, 405, {erro: "metodo nao permitido"});
    const s = salas.get(id);
    return json(res, 200, {versoes: s && s.blob ? [{t: s.t, blob: s.blob, atual: true}, ...(s.versoes || [])] : []});
  }
  if (extra) return json(res, 404, {erro: "nao encontrado"});
  if (tipo === "pin") {
    if (req.method === "PUT") return lerBlob(req, res, blob => { convites.set(id, {blob, t: Date.now()}); json(res, 200, {ok: true}); });
    if (req.method !== "GET") return json(res, 405, {erro: "metodo nao permitido"});
    if (excedeu(req)) return json(res, 429, {erro: "muitas tentativas de PIN; aguarde alguns minutos"});
    const c = convites.get(id);
    return c && Date.now() - c.t < PIN_TTL ? json(res, 200, {blob: c.blob}) : json(res, 404, {erro: "PIN nao encontrado ou expirado"});
  }
  let s = salas.get(id);
  if (req.method === "PUT") return lerBlob(req, res, blob => {
    if (!s) salas.set(id, s = {ouvintes: new Set(), versoes: []});
    if (s.blob && s.blob !== blob) s.versoes = [{t: s.t, blob: s.blob}, ...(s.versoes || [])].slice(0, VERSOES);
    s.blob = blob; s.t = Date.now();
    gravarSala(id, s);
    for (const o of s.ouvintes) o.write(`data: ${blob}\n\n`);
    json(res, 200, {ok: true});
  });
  if (req.method !== "GET") return json(res, 405, {erro: "metodo nao permitido"});
  if (!s) salas.set(id, s = {ouvintes: new Set(), versoes: [], t: Date.now()});
  if (s.ouvintes.size >= MAX_OUVINTES) return json(res, 429, {erro: "sala cheia"});
  // SSE: manda o estado atual e depois cada alteracao; ": ok" a cada 25 s mantem proxy/CDN com a conexao aberta
  res.writeHead(200, {"Content-Type": "text/event-stream", "Cache-Control": "no-store", "X-Accel-Buffering": "no"});
  res.write(s.blob ? `data: ${s.blob}\n\n` : ": ok\n\n");
  s.ouvintes.add(res);
  const vivo = setInterval(() => res.write(": ok\n\n"), 25e3);
  req.on("close", () => { clearInterval(vivo); s.ouvintes.delete(res); s.t = Date.now(); });
}

setInterval(() => {  // TTL: limpa convites vencidos e salas sem ninguem ha 30 dias
  const agora = Date.now();
  for (const [id, c] of convites) if (agora - c.t > PIN_TTL) convites.delete(id);
  for (const [ip, l] of TENTATIVAS) if (!l.some(t => agora - t < JANELA)) TENTATIVAS.delete(ip);
  for (const [id, s] of salas) if (!s.ouvintes.size && (!s.blob || agora - s.t > SALA_TTL)) {
    salas.delete(id);
    if (s.blob && gravavel) fs.rm(arqSala(id), {force: true}, () => {});
  }
}, 60e3).unref();

// versao vista pelas TVs: codigo + configuracao dos proxies. Mudou o .env (ex.: porta do proxy), as TVs
// em exibicao se recarregam sozinhas e passam a usar o endereco novo.
const VERSAO_INFO = crypto.createHash("sha256").update(VERSAO + JSON.stringify(PROXIES)).digest("hex").slice(0, 12);
const servidor = http.createServer((req, res) => {
  let rota;
  try { rota = decodeURIComponent(new URL(req.url, "http://x").pathname); } catch { return json(res, 400, {erro: "url invalida"}); }
  if (rota === "/health") return json(res, 200, {ok: true, versao: VERSAO});
  if (rota === "/api/info" && req.method === "GET") return json(res, 200, {versao: VERSAO_INFO, proxies: PROXIES, salasEmDisco: gravavel, contas: CONTAS.ativo()});
  if (rota === "/api/proxies" && req.method === "GET") return json(res, 200, PROXY.estados(CFG_PROXY, proxies));   // saude dos proxies (sem token)
  if (/^\/api\/(conta|paineis|midia)(\/|$)/.test(rota)) { CONTAS.rota(req, res, rota, ipCliente(req)); return; }
  const m = /^\/api\/(sala|pin)\/([^/]+)(?:\/(versoes))?$/.exec(rota);
  if (m) return rotaSala(req, res, m[1], m[2], m[1] === "sala" ? m[3] : m[3] && "x");
  if (req.method !== "GET" && req.method !== "HEAD") return json(res, 405, {erro: "metodo nao permitido"});
  const alvo = rota === "/" || rota === "/tv" ? "/index.html" : path.posix.normalize(rota);  // /tv#<sala>: link da TV
  if (alvo.includes("..")) return json(res, 403, {erro: "proibido"});
  servir(req, res, alvo, new URL(req.url, "http://x").searchParams.get("v") === VERSAO && alvo.endsWith(".js"));
});
servidor.keepAliveTimeout = 65e3;   // maior que o keep-alive do proxy reverso (evita 502 esporadico em conexao reaproveitada)
servidor.listen(PORT, () => console.log(`gti-uit na porta ${PORT} (dados no navegador; salas cifradas ${gravavel ? "em " + PASTA_SALAS : "so em memoria"})`));
const proxies = PROXY.iniciar(CFG_PROXY);

// docker stop: fecha as conexoes SSE (as TVs reconectam sozinhas) e sai na hora, sem esperar os 10 s do SIGKILL
function encerrar(sinal) {
  console.log(`${sinal}: encerrando`);
  for (const s of salas.values()) for (const o of s.ouvintes) o.end();
  CONTAS.fechar();
  servidor.close(); proxies.forEach(p => p.close());
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on("SIGTERM", () => encerrar("SIGTERM"));
process.on("SIGINT", () => encerrar("SIGINT"));
process.on("uncaughtException", e => { console.error("erro nao tratado:", e); process.exit(1); });   // o Docker reinicia
