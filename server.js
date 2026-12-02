// Painel rotativo: servidor HTTP puro (sem dependencias) que entrega a pagina.
// A configuracao e as imagens/videos ficam no navegador de cada pessoa (localStorage e IndexedDB).
// Salas de sincronizacao (opcional): o servidor guarda so a configuracao ja cifrada no navegador,
// em disco (DADOS_DIR) com as ultimas versoes, para sobreviver a reinicios e permitir desfazer.
// Proxy de dashboards (opcional, proxy.js): uma porta por sistema, para abrir no iframe o que nao abre direto.
const http = require("http");
const fs = require("fs");
const path = require("path");
const PROXY = require("./proxy");

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, "public");
const INDEX = path.join(PUBLIC, "index.html");
const VERSAO = Date.now().toString(36);  // muda a cada vez que o container sobe (deploy)
const TIPOS = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
               ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon"};
const CFG_PROXY = PROXY.lerConfig();
const PROXIES = PROXY.publicos(CFG_PROXY);

function json(res, status, obj) {
  res.writeHead(status, {"Content-Type": TIPOS[".json"], "Cache-Control": "no-store"});
  res.end(JSON.stringify(obj));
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
    const c = convites.get(id);
    if (req.method !== "GET") return json(res, 405, {erro: "metodo nao permitido"});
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
  for (const [id, s] of salas) if (!s.ouvintes.size && (!s.blob || agora - s.t > SALA_TTL)) {
    salas.delete(id);
    if (s.blob && gravavel) fs.rm(arqSala(id), {force: true}, () => {});
  }
}, 60e3).unref();

http.createServer((req, res) => {
  let rota;
  try { rota = decodeURIComponent(new URL(req.url, "http://x").pathname); } catch { return json(res, 400, {erro: "url invalida"}); }
  if (rota === "/health") return json(res, 200, {ok: true});
  if (rota === "/api/info" && req.method === "GET") return json(res, 200, {proxies: PROXIES, salasEmDisco: gravavel});
  const m = /^\/api\/(sala|pin)\/([^/]+)(?:\/(versoes))?$/.exec(rota);
  if (m) return rotaSala(req, res, m[1], m[2], m[1] === "sala" ? m[3] : m[3] && "x");
  if (req.method !== "GET" && req.method !== "HEAD") return json(res, 405, {erro: "metodo nao permitido"});
  const arq = path.normalize(path.join(PUBLIC, rota === "/" || rota === "/tv" ? "index.html" : rota));  // /tv#<sala>: link da TV
  if (!arq.startsWith(PUBLIC + path.sep)) return json(res, 403, {erro: "proibido"});
  if (arq === INDEX) {  // scripts com ?v=<versao>: proxy/CDN (Cloudflare guarda .js por horas) nunca serve um util.js velho
    res.writeHead(200, {"Content-Type": TIPOS[".html"], "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff"});
    return res.end(req.method === "HEAD" ? undefined : fs.readFileSync(INDEX, "utf8").replace(/src="(\w+\.js)"/g, `src="$1?v=${VERSAO}"`));
  }
  fs.stat(arq, (err, st) => {
    if (err || !st.isFile()) return json(res, 404, {erro: "nao encontrado"});
    res.writeHead(200, {"Content-Type": TIPOS[path.extname(arq).toLowerCase()] || "application/octet-stream",
                        "Content-Length": st.size, "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff"});
    req.method === "HEAD" ? res.end() : fs.createReadStream(arq).pipe(res);
  });
}).listen(PORT, () => console.log(`painel-rotativo na porta ${PORT} (dados no navegador; salas cifradas ${gravavel ? "em " + PASTA_SALAS : "so em memoria"})`));
PROXY.iniciar(CFG_PROXY);
