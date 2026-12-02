// Proxy de dashboards: cada sistema configurado ganha uma porta propria que repassa TUDO para ele.
// Para que serve: sistemas que nao abrem dentro de outra pagina (X-Frame-Options / CSP frame-ancestors)
// ou cujo login nao se mantem no iframe (cookie SameSite) passam a abrir no painel como se fossem do
// mesmo site. Porta propria (e nao um subcaminho /grafana/) porque Grafana, Zabbix etc. usam caminhos
// absolutos (/public/..., /api/...): com a raiz inteira repassada nada precisa ser reescrito no HTML.
//
// Configuracao (variaveis de ambiente, N = 1..9):
//   PROXY_N_DESTINO   https://grafana2.exemplo.gov.br   (obrigatorio; so este destino e alcancavel)
//   PROXY_N_PORTA     3001                              (porta em que o painel escuta para este sistema)
//   PROXY_N_PUBLICO   https://grafana-tv.exemplo         (opcional: endereco do proxy visto pelo navegador,
//                                                         quando ha um proxy reverso com https na frente)
//   PROXY_N_TOKEN     glsa_...                          (opcional: "Authorization: Bearer" injetado em todo
//                                                         pedido; no Grafana, token de service account Viewer
//                                                         = TV sem login. Nunca chega ao navegador)
//   PROXY_PERMITIR    10.0.0.0/8,192.168.0.0/16,...     (quem pode usar os proxies; padrao: redes privadas)
//   PROXY_CA          /certs/ca.pem                     (CA extra para o https do destino, ex. ICP-Brasil/interna)
//   PROXY_INSEGURO    1                                 (NAO confere o certificado do destino; so para teste)
const http = require("http");
const https = require("https");
const fs = require("fs");
const net = require("net");

const REDES_PADRAO = "127.0.0.0/8,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,::1/128,fc00::/7,fe80::/10";

function lerConfig(env = process.env) {
  const sites = [];
  for (let n = 1; n <= 9; n++) {
    const destino = (env[`PROXY_${n}_DESTINO`] || "").trim();
    if (!destino) continue;
    let u;
    try { u = new URL(destino); } catch { throw new Error(`PROXY_${n}_DESTINO invalido: ${destino}`); }
    if (!/^https?:$/.test(u.protocol)) throw new Error(`PROXY_${n}_DESTINO precisa ser http(s)`);
    const porta = parseInt(env[`PROXY_${n}_PORTA`] || String(3000 + n), 10);
    if (!(porta > 0 && porta < 65536)) throw new Error(`PROXY_${n}_PORTA invalida`);
    const publico = (env[`PROXY_${n}_PUBLICO`] || "").trim().replace(/\/+$/, "");
    if (publico && !/^https?:\/\/[^/]+$/.test(publico)) throw new Error(`PROXY_${n}_PUBLICO deve ser so origem (https://host[:porta])`);
    sites.push({n, destino: u.origin, alvo: u, porta, publico, token: (env[`PROXY_${n}_TOKEN`] || "").trim()});
  }
  const redes = (env.PROXY_PERMITIR || REDES_PADRAO).split(",").map(s => s.trim()).filter(Boolean).map(cidr);
  let ca;
  if (env.PROXY_CA) ca = fs.readFileSync(env.PROXY_CA);
  return {sites, redes, ca, inseguro: env.PROXY_INSEGURO === "1"};
}

// ---------- controle de acesso por rede (o proxy alcanca sistemas internos: nao deixar aberto a qualquer um) ----------
function cidr(txt) {
  const [ip, bits] = txt.split("/");
  const v6 = net.isIPv6(ip);
  if (!net.isIP(ip)) throw new Error("rede invalida em PROXY_PERMITIR: " + txt);
  return {bytes: ipBytes(ip), bits: bits === undefined ? (v6 ? 128 : 32) : parseInt(bits, 10), v6};
}
function ipBytes(ip) {
  if (net.isIPv4(ip)) return ip.split(".").map(Number);
  const [a, b = ""] = ip.split("::");
  const pa = a ? a.split(":") : [], pb = b ? b.split(":") : [];
  const meio = Array(8 - pa.length - pb.length).fill("0");
  return [...pa, ...meio, ...pb].flatMap(h => { const v = parseInt(h || "0", 16); return [v >> 8, v & 255]; });
}
function permitido(ip, redes) {
  ip = String(ip || "").replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/, "");  // IPv4 mapeado em IPv6
  if (!net.isIP(ip)) return false;
  const b = ipBytes(ip), v6 = net.isIPv6(ip);
  return redes.some(r => {
    if (r.v6 !== v6) return false;
    for (let i = 0, resto = r.bits; resto > 0; i++, resto -= 8) {
      const m = resto >= 8 ? 255 : (0xff << (8 - resto)) & 255;
      if ((b[i] & m) !== (r.bytes[i] & m)) return false;
    }
    return true;
  });
}

// ---------- reescrita de cabecalhos ----------
const SALTO = new Set(["connection", "keep-alive", "proxy-connection", "transfer-encoding", "te", "trailer", "upgrade", "proxy-authorization"]);

function cabecalhosIda(req, site, origemProxy) {
  const h = {};
  for (const [k, v] of Object.entries(req.headers)) if (!SALTO.has(k)) h[k] = v;
  h.host = site.alvo.host;
  // o destino confere Origin/Referer contra o proprio endereco (CSRF do Grafana: "origin not allowed")
  if (h.origin) h.origin = site.destino;
  if (h.referer) h.referer = h.referer.replace(origemProxy, site.destino);
  h["x-forwarded-for"] = [req.headers["x-forwarded-for"], req.socket.remoteAddress].filter(Boolean).join(", ");
  h["x-forwarded-proto"] = req.headers["x-forwarded-proto"] || (req.socket.encrypted ? "https" : "http");
  h["x-forwarded-host"] = req.headers.host || "";
  if (site.token) { h.authorization = "Bearer " + site.token; delete h.cookie; }  // a TV usa o token, nunca uma sessao
  return h;
}

function cabecalhosVolta(headers, site, origemProxy, seguro) {
  const h = {};
  for (const [k, v] of Object.entries(headers)) {
    if (SALTO.has(k) || k === "x-frame-options") continue;
    if (k === "content-security-policy" || k === "content-security-policy-report-only") {
      const sem = String(v).split(";").map(s => s.trim()).filter(s => s && !/^frame-ancestors\b/i.test(s)).join("; ");
      if (sem) h[k] = sem;
      continue;
    }
    if (k === "location") { h[k] = String(v).startsWith(site.destino) ? origemProxy + String(v).slice(site.destino.length) : v; continue; }
    if (k === "set-cookie") { h[k] = [].concat(v).map(c => cookie(c, seguro)); continue; }
    if (k === "strict-transport-security" && !seguro) continue;
    h[k] = v;
  }
  return h;
}

// cookie do destino passa a ser do proxy: sem Domain; em http, sem Secure (senao o navegador descarta)
// e SameSite=None vira Lax (None exige Secure). Em https fica como veio.
function cookie(c, seguro) {
  let partes = c.split(";").map(s => s.trim()).filter(s => !/^domain=/i.test(s));
  if (!seguro) {
    partes = partes.filter(s => !/^secure$/i.test(s)).map(s => /^samesite=none$/i.test(s) ? "SameSite=Lax" : s);
  }
  return partes.join("; ");
}

function origemDoPedido(req, site) {
  if (site.publico) return site.publico;
  const proto = req.headers["x-forwarded-proto"] || (req.socket.encrypted ? "https" : "http");
  return `${proto}://${req.headers["x-forwarded-host"] || req.headers.host}`;
}

// ---------- servidores ----------
function iniciar(cfg = lerConfig(), log = console.log) {
  const servidores = [];
  for (const site of cfg.sites) {
    const mod = site.alvo.protocol === "https:" ? https : http;
    const agente = new mod.Agent({keepAlive: true, maxSockets: 64,
      ...(site.alvo.protocol === "https:" ? {ca: cfg.ca ? [...require("tls").rootCertificates, cfg.ca] : undefined, rejectUnauthorized: !cfg.inseguro, servername: site.alvo.hostname} : {})});
    const negar = (req, res) => {
      if (permitido(req.socket.remoteAddress, cfg.redes)) return false;
      log(`proxy ${site.porta}: recusado ${req.socket.remoteAddress} (fora de PROXY_PERMITIR)`);
      if (res.writeHead) { res.writeHead(403, {"Content-Type": "text/plain; charset=utf-8"}); res.end("Acesso ao proxy nao permitido a partir desta rede."); }
      else res.destroy();
      return true;
    };
    const srv = http.createServer((req, res) => {
      if (negar(req, res)) return;
      const origem = origemDoPedido(req, site), seguro = origem.startsWith("https:");
      const ida = mod.request({protocol: site.alvo.protocol, hostname: site.alvo.hostname, port: site.alvo.port || undefined,
        method: req.method, path: req.url, headers: cabecalhosIda(req, site, origem), agent: agente}, r => {
        res.writeHead(r.statusCode, r.statusMessage, cabecalhosVolta(r.headers, site, origem, seguro));
        r.pipe(res);
      });
      ida.setTimeout(120e3, () => ida.destroy(new Error("tempo esgotado")));
      ida.on("error", e => {
        log(`proxy ${site.porta} -> ${site.destino}: ${e.code || e.message}`);
        if (!res.headersSent) { res.writeHead(502, {"Content-Type": "text/plain; charset=utf-8"}); res.end(`Sem resposta de ${site.destino} (${e.code || e.message}).`); }
        else res.destroy();
      });
      req.pipe(ida);
    });
    // WebSocket (Grafana Live, Zabbix etc.): repassa o upgrade com os mesmos ajustes de cabecalho
    srv.on("upgrade", (req, sock, cabeca) => {
      if (negar(req, sock)) return;
      const origem = origemDoPedido(req, site);
      const h = cabecalhosIda(req, site, origem);
      h.connection = "Upgrade"; h.upgrade = req.headers.upgrade;
      const ida = mod.request({protocol: site.alvo.protocol, hostname: site.alvo.hostname, port: site.alvo.port || undefined,
        method: req.method, path: req.url, headers: h, agent: false,
        ...(site.alvo.protocol === "https:" ? {ca: cfg.ca ? [...require("tls").rootCertificates, cfg.ca] : undefined, rejectUnauthorized: !cfg.inseguro, servername: site.alvo.hostname} : {})});
      ida.on("upgrade", (r, s2, cabeca2) => {
        const linhas = [`HTTP/1.1 ${r.statusCode} ${r.statusMessage}`];
        for (const [k, v] of Object.entries(r.headers)) for (const x of [].concat(v)) linhas.push(`${k}: ${x}`);
        sock.write(linhas.join("\r\n") + "\r\n\r\n");
        if (cabeca2 && cabeca2.length) sock.write(cabeca2);
        if (cabeca && cabeca.length) s2.write(cabeca);
        s2.pipe(sock).pipe(s2);
        s2.on("error", () => sock.destroy()); sock.on("error", () => s2.destroy());
      });
      ida.on("response", r => { sock.end(`HTTP/1.1 ${r.statusCode} ${r.statusMessage}\r\n\r\n`); });
      ida.on("error", () => sock.destroy());
      ida.end();
    });
    srv.listen(site.porta, () => log(`proxy ${site.porta} -> ${site.destino}${site.token ? " (token injetado)" : ""}`));
    servidores.push(srv);
  }
  return servidores;
}

// o que o navegador precisa saber (sem token): destino e endereco do proxy
function publicos(cfg) {
  return cfg.sites.map(s => ({destino: s.destino, porta: s.porta, publico: s.publico || null, login: s.token ? "token" : "proprio"}));
}

module.exports = {lerConfig, iniciar, publicos, permitido, cidr, cookie, cabecalhosVolta, cabecalhosIda};
