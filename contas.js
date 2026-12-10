// Contas de usuario (opcionais): o painel continua aberto para quem nao entra. Quem cria conta e entra guarda no
// servidor varios paineis com nome (ex.: "TV Sala NOC") e as suas imagens/videos; numa TV remota basta entrar e
// escolher o painel. TVs no mesmo painel recebem cada alteracao na hora (SSE).
//
// Sem dependencias: senha com scrypt (sal proprio), sessao = token aleatorio guardado so como hash (sha256),
// cookie HttpOnly + SameSite=Lax (+ Secure em https), escrita so com o cabecalho X-GTI (barra CSRF).
// Dados em DADOS_DIR/contas: usuarios.json, sessoes.json e <id>/paineis.json + <id>/midia/*. Gravacao atomica.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const {pipeline} = require("stream/promises");
const {Transform} = require("stream");
const U = require("./public/util.js");

const LOGIN = /^(?!(?:constructor|prototype)$)[a-z0-9][a-z0-9._-]{2,31}$/;
const MIN_SENHA = 8, MAX_SENHA = 200;
const SESSAO_DIAS = 180, COOKIE = "gti_sessao";
// arquivoPaineis: teto do paineis.json de cada usuario (lido inteiro a cada pedido): passou, as versoes mais antigas saem.
// sessoesUsuario: TVs/navegadores conectados por usuario; a mais antiga sai (cada login cria uma).
const LIM = {contas: +process.env.CONTAS_MAX || 500, paineis: 50, cfg: 512 * 1024, versoes: 20, arquivoPaineis: 2 * 1024 * 1024, sessoesUsuario: 30,
             midiaArquivo: 100 * 1024 * 1024, midiaUsuario: (+process.env.CONTAS_MIDIA_MB || 500) * 1024 * 1024,
             midiaTotal: (+process.env.CONTAS_MIDIA_TOTAL_MB || 2048) * 1024 * 1024};   // cadastro aberto: teto do servidor
const SCRYPT = {N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024};
// o que torna a senha recusada (ou null): curta demais, longa demais, igual ao usuario ou um caractere repetido
const senhaFraca = (senha, login) => senha.length < MIN_SENHA ? `no mínimo ${MIN_SENHA} caracteres` : senha.length > MAX_SENHA ? "longa demais"
  : senha.toLowerCase() === login ? "não pode ser igual ao nome de usuário" : /^(.)\1+$/.test(senha) ? "fraca demais (um caractere repetido)" : null;

// "__proto__", "constructor"...: nunca viram chave (com eles um usuario poluia o Object.prototype do processo inteiro)
const ID = /^(?!(?:__proto__|constructor|prototype)$)[\w-]{1,64}$/;
const agora = () => Date.now();
const hash = t => crypto.createHash("sha256").update(t).digest("hex");
const scrypt = (senha, sal) => new Promise((ok, erro) => crypto.scrypt(senha, sal, 32, SCRYPT, (e, k) => e ? erro(e) : ok(k)));
const semModo = c => ({layout: c.layout, tela: c.tela, quadrants: c.quadrants});

// Administradores: o administrador inicial (criado sozinho na primeira subida, senha em contas/admin-inicial.txt) e as
// contas de CONTAS_ADMIN=login1,login2. Abrem/fecham o cadastro, criam e apagam contas e autorizam proxies.
// opcoes.proxies: controle dos proxies de usuario do proxy.js (null = recurso desligado no servidor).
const NOME_PROXY = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/;
const RESERVADOS = new Set(["www", "api", "admin", "painel", "proxy", "mail", "smtp", "ftp", "ns1", "ns2"]);
function criar(dadosDir, log = console.log, opcoes = {}) {
  const PX = opcoes.proxies || null;
  const ADMINS = new Set(String(opcoes.admins ?? process.env.CONTAS_ADMIN ?? "").split(",").map(s => s.trim().toLowerCase()).filter(Boolean));
  // Cadastro de novas contas: FECHADO por padrao; o administrador abre e fecha na janela Administracao (fica em
  // contas/config.json). CONTAS_CADASTRO=aberto so muda o valor inicial, antes de o administrador escolher.
  const CADASTRO_INICIAL = String(opcoes.cadastro ?? process.env.CONTAS_CADASTRO ?? "fechado").trim().toLowerCase() === "aberto";
  const BASE = path.join(dadosDir, "contas");
  let ativo = false;
  try { fs.mkdirSync(BASE, {recursive: true, mode: 0o700}); fs.chmodSync(BASE, 0o700); fs.accessSync(BASE, fs.constants.W_OK); ativo = true; }
  catch (e) { log(`contas desligadas: ${BASE} sem permissao de gravacao (${e.code})`); }

  // ---------- arquivos JSON com gravacao atomica ----------
  // objetos de chave->valor sem prototipo: usuarios["constructor"] ou paineis["__proto__"] sao so "nao existe"
  const nulo = o => Object.assign(Object.create(null), o && typeof o === "object" && !Array.isArray(o) ? o : {});
  const ler = (arq, padrao) => { try { return nulo(JSON.parse(fs.readFileSync(arq, "utf8"))); } catch { return nulo(padrao); } };
  // dados so do dono (uid 1000): senhas (hash), sessoes e tokens do Grafana nao ficam legiveis a outros usuarios do host
  const gravar = (arq, obj) => { const tmp = arq + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(obj), {mode: 0o600}); fs.renameSync(tmp, arq); };
  const ARQ_US = path.join(BASE, "usuarios.json"), ARQ_SES = path.join(BASE, "sessoes.json"), ARQ_CFG = path.join(BASE, "config.json");
  const ARQ_ADMIN = path.join(BASE, "admin-inicial.txt");
  const usuarios = ativo ? ler(ARQ_US, {}) : {};       // login -> {id, sal, chave, criado, admin?, senhaTemporaria?}
  const config = ativo ? ler(ARQ_CFG, {}) : {};
  const cadastroAberto = () => typeof config.cadastro === "boolean" ? config.cadastro : CADASTRO_INICIAL;
  const sessoes = ativo ? ler(ARQ_SES, {}) : {};       // hash(token) -> {id, login, criado, visto}
  const pastaUs = id => path.join(BASE, id);
  const arqPaineis = id => path.join(pastaUs(id), "paineis.json");
  const pastaMidia = id => path.join(pastaUs(id), "midia");
  let sesSujo = false;
  setInterval(() => { if (sesSujo && ativo) { sesSujo = false; gravar(ARQ_SES, sessoes); } }, 30e3).unref();
  // sessoes vencidas (180 dias) saem do arquivo: sem isto ele cresce para sempre (cada login de TV cria uma)
  const limparSessoes = () => { const t = agora(); for (const [h, x] of Object.entries(sessoes)) if (t - x.criado > SESSAO_DIAS * 864e5 || usuarios[x.login]?.id !== x.id) { delete sessoes[h]; sesSujo = true; } };
  if (ativo) { limparSessoes(); setInterval(limparSessoes, 3600e3).unref(); }

  // ---------- limites de tentativas (por IP e por login) ----------
  const janelas = new Map();
  function estourou(chave, max, ms) {
    const t = agora(), l = (janelas.get(chave) || []).filter(x => t - x < ms);
    janelas.set(chave, l);
    return l.length >= max;
  }
  const marcar = chave => {
    if (!janelas.has(chave) && janelas.size >= 50000) janelas.delete(janelas.keys().next().value);   // teto de memoria: sai a mais antiga
    (janelas.get(chave) || janelas.set(chave, []).get(chave)).push(agora());
  };
  const desmarcar = chave => janelas.get(chave)?.pop();
  setInterval(() => { const t = agora(); for (const [k, l] of janelas) if (!l.some(x => t - x < 3600e3)) janelas.delete(k); }, 600e3).unref();

  // ---------- sessao ----------
  function lerCookie(req) {
    const m = new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]{43})`).exec(req.headers.cookie || "");
    return m ? m[1] : null;
  }
  function sessao(req) {
    const tk = lerCookie(req); if (!tk) return null;
    const s = sessoes[hash(tk)];
    if (!s || agora() - s.criado > SESSAO_DIAS * 864e5 || usuarios[s.login]?.id !== s.id) return null;
    if (agora() - s.visto > 3600e3) { s.visto = agora(); sesSujo = true; }
    return s;
  }
  function abrirSessao(res, req, u) {
    const tk = crypto.randomBytes(32).toString("base64url");
    sessoes[hash(tk)] = {id: u.id, login: u.login, criado: agora(), visto: agora(), ua: String(req.headers["user-agent"] || "").slice(0, 120)};
    const doUsuario = Object.entries(sessoes).filter(([, x]) => x.id === u.id).sort((a, b) => b[1].visto - a[1].visto);
    for (const [h] of doUsuario.slice(LIM.sessoesUsuario)) delete sessoes[h];
    gravar(ARQ_SES, sessoes);
    const https = String(req.headers["x-forwarded-proto"] || (req.socket.encrypted ? "https" : "http")).startsWith("https");
    res.setHeader("Set-Cookie", `${COOKIE}=${tk}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSAO_DIAS * 86400}${https ? "; Secure" : ""}`);
  }

  // ---------- paineis ----------
  const lerPaineis = id => ler(arqPaineis(id), {});
  // grava cabendo no teto: tira as versoes mais antigas (de qualquer painel) ate caber; so as configuracoes atuais
  // nao cabendo, recusa (false) e nada e gravado
  function gravarPaineis(id, p) {
    let txt = JSON.stringify(p), n = Buffer.byteLength(txt);
    while (n > LIM.arquivoPaineis) {
      let alvo = null;
      for (const x of Object.values(p)) if (x.versoes.length && (!alvo || x.versoes.at(-1).t < alvo.versoes.at(-1).t)) alvo = x;
      if (!alvo) return false;
      n -= Buffer.byteLength(JSON.stringify(alvo.versoes.pop())) + 1;
      if (n <= LIM.arquivoPaineis) { txt = JSON.stringify(p); n = Buffer.byteLength(txt); }
    }
    fs.mkdirSync(pastaUs(id), {recursive: true, mode: 0o700});
    const tmp = arqPaineis(id) + ".tmp"; fs.writeFileSync(tmp, txt, {mode: 0o600}); fs.renameSync(tmp, arqPaineis(id));
    return true;
  }
  const CHEIO = {erro: "a conta passou do espaço para configurações: apague painéis que não usa"};
  const resumo = p => Object.entries(p).map(([pid, x]) => ({id: pid, nome: x.nome, atualizado: x.t})).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  const ouvintes = new Map();   // `${uid}/${pid}` -> Set<res>
  function avisar(uid, pid, dados) { for (const o of ouvintes.get(`${uid}/${pid}`) || []) o.write(`data: ${JSON.stringify(dados)}\n\n`); }
  // fecha o SSE das sessoes que deixaram de valer (troca de senha, senha redefinida, conta apagada)
  const fecharOuvintes = uid => { for (const [k, l] of ouvintes) if (k.startsWith(uid + "/")) for (const o of l) if (!sessoes[o.sessao]) o.end(); };
  const encerrarSessoes = (uid, manter = null) => { for (const [h, x] of Object.entries(sessoes)) if (x.id === uid && h !== manter) delete sessoes[h]; gravar(ARQ_SES, sessoes); fecharOuvintes(uid); };
  const senhaNova = () => crypto.randomBytes(9).toString("base64url");   // 12 caracteres, para o administrador repassar
  async function definirSenha(u, senha, temporaria) {
    const sal = crypto.randomBytes(16);
    Object.assign(u, {sal: sal.toString("base64"), chave: (await scrypt(senha, sal)).toString("base64")});
    if (temporaria) u.senhaTemporaria = true; else delete u.senhaTemporaria;
    gravar(ARQ_US, usuarios);
    if (!temporaria && u.admin) fs.rmSync(ARQ_ADMIN, {force: true});   // senha do administrador inicial ja trocada
  }
  async function novaConta(login, senha, temporaria) {
    const sal = crypto.randomBytes(16), chave = (await scrypt(senha, sal)).toString("base64");
    // conferido de novo depois do scrypt (assincrono): dois cadastros simultaneos do mesmo login nao se sobrescrevem
    if (usuarios[login]) throw Object.assign(new Error("este usuário já existe"), {st: 409});
    if (Object.keys(usuarios).length >= LIM.contas) throw Object.assign(new Error("limite de contas do servidor atingido"), {st: 507});
    const u = {id: crypto.randomBytes(12).toString("base64url"), login, sal: sal.toString("base64"), chave, criado: agora(), ...(temporaria ? {senhaTemporaria: true} : {})};
    usuarios[login] = u; gravar(ARQ_US, usuarios);
    return u;
  }
  const nomeValido = n => String(n || "").trim().replace(/\s+/g, " ").slice(0, 60);

  // ---------- proxies de dashboards do usuario (so contas autorizadas pelo administrador) ----------
  const ehAdmin = login => !!usuarios[login] && (usuarios[login].admin === true || ADMINS.has(login));
  const podeProxy = u => !!u && (ehAdmin(u.login) || !!u.podeProxy);
  const arqProxies = id => path.join(pastaUs(id), "proxies.json");
  const lerProxies = id => ler(arqProxies(id), {});
  const gravarProxies = (id, p) => { fs.mkdirSync(pastaUs(id), {recursive: true, mode: 0o700}); gravar(arqProxies(id), p); };
  const nomesProxy = new Map();   // nome (subdominio) -> "uid/pid": unico entre todos os usuarios
  const ligar = (uid, pid, p, on) => { if (PX) PX.definir(`${uid}/${pid}`, on ? p : null); };
  if (ativo) for (const u of Object.values(usuarios)) for (const [pid, p] of Object.entries(lerProxies(u.id))) {
    nomesProxy.set(p.nome, `${u.id}/${pid}`); ligar(u.id, pid, p, podeProxy(u));
  }
  const vistaProxy = (uid, pid, p, ligado) => {
    const estado = PX && ligado ? PX.estado(`${uid}/${pid}`) : null;
    return {id: pid, nome: p.nome, publico: PX ? PX.publico(p.nome) : null, destino: p.destino, tipo: p.tipo,
      dashboards: p.dashboards, enderecos: p.enderecos, kiosk: p.kiosk, autofit: p.autofit, semLogo: p.semLogo, temToken: !!p.token,
      chave: p.chave, ativo: !!estado, estado, t: p.t,
      motivo: !PX ? "proxies desligados no servidor" : !ligado ? "sem autorização" : !estado ? "destino fora da lista do administrador" : null};
  };
  // le e confere os campos do formulario; devolve {erro} ou o proxy (sem nome/chave)
  async function camposProxy(b, antigo = {}) {
    const p = {...antigo};
    if (b.destino !== undefined || !antigo.destino) {
      const v = await PX.validar(b.destino); if (v.erro) return {erro: v.erro};
      p.destino = v.origem;
    }
    if (b.tipo !== undefined || !antigo.tipo) p.tipo = b.tipo === "generico" ? "generico" : "grafana";
    if (b.token !== undefined) {   // undefined = mantem; "" = remove
      const t = String(b.token || "").trim();
      if (t && (t.length > 500 || !/^[\x21-\x7e]+$/.test(t))) return {erro: "token inválido"};
      p.token = t;
    }
    if (b.dashboards !== undefined) {
      const l = (Array.isArray(b.dashboards) ? b.dashboards : String(b.dashboards).split(",")).map(x => String(x).trim()).filter(Boolean);
      if (l.length > 50 || l.some(x => !/^[\w-]{1,64}$/.test(x))) return {erro: "dashboards: até 50 identificadores (uid), separados por vírgula"};
      p.dashboards = l;
    }
    if (b.enderecos !== undefined) {
      const l = [];
      for (const e of (Array.isArray(b.enderecos) ? b.enderecos : String(b.enderecos).split(",")).map(x => String(x).trim()).filter(Boolean)) {
        try { const o = new URL(e); if (!/^https?:$/.test(o.protocol)) throw 0; l.push(o.origin); } catch { return {erro: `endereço alternativo inválido: ${e}`}; }
      }
      if (l.length > 5) return {erro: "no máximo 5 endereços alternativos"};
      p.enderecos = [...new Set(l)].filter(e => e !== p.destino);
    }
    for (const k of ["kiosk", "autofit", "semLogo"]) if (b[k] !== undefined) p[k] = !!b[k];
    p.dashboards ??= []; p.enderecos ??= []; p.token ??= ""; p.kiosk ??= true; p.autofit ??= false; p.semLogo ??= true;
    return p;
  }

  // ---------- administrador inicial ----------
  // Nenhuma conta administradora: cria uma (login "admin", ou outro livre) com senha aleatoria temporaria, que vai so para
  // contas/admin-inicial.txt (dono uid 1000, modo 600) e para o log o caminho dele. Nunca promove uma conta ja existente
  // (alguem pode ter se cadastrado como "admin" com o cadastro aberto). O arquivo some quando a senha e trocada.
  async function garantirAdmin() {
    if (!ativo || Object.values(usuarios).some(u => ehAdmin(u.login))) return;
    const login = [process.env.CONTAS_ADMIN_INICIAL, "admin", "administrador"].map(x => String(x || "").trim().toLowerCase())
      .find(x => LOGIN.test(x) && !usuarios[x]) || "admin-" + crypto.randomBytes(3).toString("hex");
    const senha = senhaNova() + senhaNova();   // 24 caracteres
    const u = await novaConta(login, senha, true); u.admin = true; gravar(ARQ_US, usuarios);
    fs.writeFileSync(ARQ_ADMIN, `Administrador inicial do painel GTI-UIT\nusuario: ${login}\nsenha temporaria: ${senha}\n` +
      "Entre no painel com estes dados: a troca da senha e pedida no primeiro acesso e este arquivo e apagado em seguida.\n", {mode: 0o600});
    log(`administrador inicial criado: usuario "${login}"; senha temporaria em ${ARQ_ADMIN}`);
  }
  const pronto = garantirAdmin().catch(e => log("administrador inicial: " + e.message));

  // ---------- midia no servidor ----------
  // uso por usuario: varre a pasta so na 1a vez e depois so soma/subtrai (antes cada envio varria a midia de TODOS)
  const uso = new Map();
  const ehTemp = f => f.endsWith(".tmp");
  function usoMidia(id) {
    if (!uso.has(id)) {
      let t = 0;
      try { for (const f of fs.readdirSync(pastaMidia(id))) { const a = path.join(pastaMidia(id), f); if (ehTemp(f)) fs.rmSync(a, {force: true}); else t += fs.statSync(a).size; } } catch {}
      uso.set(id, t);
    }
    return uso.get(id);
  }
  const usoTotal = () => Object.values(usuarios).reduce((t, x) => t + usoMidia(x.id), 0);
  // envio direto para o disco, contando os bytes: a memoria nao depende do tamanho do arquivo (antes o arquivo inteiro
  // ficava na memoria e um video de ~100 MB derrubava o container de 128 MB)
  async function receberArquivo(req, destino, max) {
    const tmp = `${destino}.${crypto.randomBytes(4).toString("hex")}.tmp`;
    let n = 0;
    // passou do teto: para de gravar mas le o resto (descarta), para responder 413 em vez de cortar a conexao
    // (o navegador so mostraria "Failed to fetch")
    const contar = new Transform({transform(c, _, cb) { n += c.length; cb(null, n > max ? undefined : c); }});
    try {
      await pipeline(req, contar, fs.createWriteStream(tmp, {flags: "wx", mode: 0o600}));
      if (n > max) throw Object.assign(new Error("arquivo grande demais ou sem espaço na conta"), {st: 413});
      fs.renameSync(tmp, destino); return n;
    } catch (e) { fs.rm(tmp, {force: true}, () => {}); throw e; }
  }

  // ---------- respostas ----------
  const json = (res, st, obj, extra = {}) => { res.writeHead(st, {"Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extra}); res.end(JSON.stringify(obj)); };
  // recusa um envio ja anunciado (Content-Length) depois de ler e descartar o corpo: responder no meio do envio corta
  // a conexao e o navegador mostra so "Failed to fetch". Corpo absurdo (> 2x o maximo): fecha logo.
  function recusar(req, res, st, obj) {
    if (req.complete || +req.headers["content-length"] > 2 * LIM.midiaArquivo) return json(res, st, obj, {Connection: "close"});
    req.resume(); req.on("end", () => json(res, st, obj));
  }
  function corpo(req, max) {
    return new Promise((ok, erro) => {
      let n = 0; const partes = [];
      req.on("data", c => { n += c.length; if (n > max) { erro(Object.assign(new Error("grande demais"), {st: 413})); req.destroy(); } else partes.push(c); });
      req.on("end", () => ok(Buffer.concat(partes)));
      req.on("error", erro);
    });
  }
  const jsonCorpo = async (req, max = LIM.cfg + 4096) => { try { return JSON.parse((await corpo(req, max)).toString() || "{}"); } catch (e) { if (e.st) throw e; throw Object.assign(new Error("JSON invalido"), {st: 400}); } };

  // ---------- rotas: devolve true se tratou ----------
  async function rota(req, res, caminho, ip) {
    if (!/^\/api\/(conta|paineis|midia|admin)(\/|$)/.test(caminho)) return false;
    if (!ativo) return json(res, 503, {erro: "contas indisponíveis: o servidor está sem pasta de dados gravável"}), true;
    const escrita = !["GET", "HEAD"].includes(req.method);
    if (escrita && req.headers["x-gti"] !== "1") return json(res, 403, {erro: "pedido sem o cabeçalho do painel"}), true;   // CSRF
    try {
      // ----- conta -----
      if (caminho === "/api/conta/registrar" && req.method === "POST") {
        const b = await jsonCorpo(req, 4096), login = String(b.login || "").trim().toLowerCase(), senha = String(b.senha || "");
        if (!cadastroAberto()) return json(res, 403, {erro: "cadastro fechado: peça uma conta ao administrador"}), true;
        // login de CONTAS_ADMIN ainda sem conta: quem se cadastrasse com ele viraria administrador. So o administrador cria
        if (ADMINS.has(login)) return json(res, 403, {erro: "este usuário é reservado: peça ao administrador"}), true;
        if (estourou("reg:" + ip, 5, 3600e3)) return json(res, 429, {erro: "muitas contas criadas deste endereço; tente mais tarde"}), true;
        if (!LOGIN.test(login)) return json(res, 400, {erro: "usuário: 3 a 32 caracteres (letras minúsculas, números, ponto, hífen ou _)"}), true;
        const ruim = senhaFraca(senha, login); if (ruim) return json(res, 400, {erro: "senha: " + ruim}), true;
        if (usuarios[login]) return json(res, 409, {erro: "este usuário já existe"}), true;
        if (Object.keys(usuarios).length >= LIM.contas) return json(res, 507, {erro: "limite de contas do servidor atingido"}), true;
        marcar("reg:" + ip);
        const u = await novaConta(login, senha, false);
        abrirSessao(res, req, u);
        log(`conta criada: ${login}`);
        return json(res, 201, {login, paineis: []}), true;
      }
      if (caminho === "/api/conta/entrar" && req.method === "POST") {
        const b = await jsonCorpo(req, 4096), login = String(b.login || "").trim().toLowerCase(), senha = String(b.senha || "");
        // usuario fora do formato nao existe: responde sem scrypt e sem guardar a string (era chave sem teto no mapa)
        if (!LOGIN.test(login) || senha.length > MAX_SENHA) return json(res, 401, {erro: "usuário ou senha incorretos"}), true;
        if (estourou("ip:" + ip, 20, 900e3) || estourou("us:" + login, 8, 900e3)) return json(res, 429, {erro: "muitas tentativas; aguarde 15 minutos"}), true;
        // a tentativa conta ja: 60 pedidos ao mesmo tempo passavam todos pela conferencia antes do 1o scrypt terminar
        marcar("ip:" + ip); marcar("us:" + login);
        const u = usuarios[login];
        // sempre calcula o scrypt (mesmo sem usuario): o tempo de resposta nao revela se o login existe
        const chave = await scrypt(senha, u ? Buffer.from(u.sal, "base64") : Buffer.alloc(16));
        if (!u || !crypto.timingSafeEqual(chave, Buffer.from(u.chave, "base64"))) return json(res, 401, {erro: "usuário ou senha incorretos"}), true;
        desmarcar("ip:" + ip); desmarcar("us:" + login);   // acertou: nao conta como erro
        abrirSessao(res, req, u);
        return json(res, 200, {login, paineis: resumo(lerPaineis(u.id))}), true;
      }
      const s = sessao(req);
      if (caminho === "/api/conta/sair" && req.method === "POST") {
        const tk = lerCookie(req); if (tk) { delete sessoes[hash(tk)]; gravar(ARQ_SES, sessoes); }
        res.setHeader("Set-Cookie", `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
        return json(res, 200, {ok: true}), true;
      }
      if (!s) return json(res, 401, {erro: "não está conectado"}), true;
      // senha temporaria (administrador inicial, conta criada ou senha redefinida pelo administrador): so troca a senha
      if (usuarios[s.login].senhaTemporaria && !(caminho === "/api/conta" && req.method === "GET") && caminho !== "/api/conta/senha")
        return json(res, 403, {erro: "troque a senha temporária antes de continuar (Sua conta → Alterar senha)", trocarSenha: true}), true;
      if (caminho === "/api/conta" && req.method === "GET") return json(res, 200, {login: s.login, paineis: resumo(lerPaineis(s.id)), midia_bytes: usoMidia(s.id), midia_limite: LIM.midiaUsuario,
        admin: ehAdmin(s.login), senhaTemporaria: !!usuarios[s.login].senhaTemporaria, podeProxy: !!PX && podeProxy(usuarios[s.login]), proxyModelo: PX ? PX.modelo : null}), true;
      // ----- proxies de dashboards da conta -----
      const mx = /^\/api\/conta\/proxies(?:\/([\w-]+))?$/.exec(caminho);
      if (mx) {
        const u = usuarios[s.login], pid = mx[1], ligado = podeProxy(u);
        // listar vale para qualquer conta (a TV conectada usa os proxies do dono); mudar so com autorizacao
        if (!pid && req.method === "GET") return json(res, 200, {proxies: Object.entries(lerProxies(s.id)).map(([k, p]) => vistaProxy(s.id, k, p, ligado))}), true;
        if (!PX) return json(res, 503, {erro: "proxies de usuário desligados neste servidor (PROXY_USUARIOS_URL e PROXY_USUARIOS_DESTINOS)"}), true;
        if (!ligado) return json(res, 403, {erro: "sua conta não tem autorização para criar proxies: peça a um administrador"}), true;
        if (!["POST", "PUT", "DELETE"].includes(req.method) || !!pid === (req.method === "POST")) return json(res, 405, {erro: "método não permitido"}), true;
        const nomeOk = n => {
          n = String(n || "").trim().toLowerCase();
          if (!NOME_PROXY.test(n) || RESERVADOS.has(n)) return {erro: "nome: letras minúsculas, números e hífen (até 32), vira o subdomínio do proxy"};
          if (!PX.livre(n)) return {erro: "este nome é de um proxy do administrador: escolha outro"};
          return {n};
        };
        // esperas (corpo, DNS do destino) antes de ler a lista: dois pedidos ao mesmo tempo nao apagam o que o outro gravou
        const b = req.method === "DELETE" ? {} : await jsonCorpo(req, 16384);
        if (req.method !== "DELETE" && (pid ? !lerProxies(s.id)[pid] : false)) return json(res, 404, {erro: "proxy não encontrado"}), true;
        const nm = b.nome !== undefined || !pid ? nomeOk(b.nome) : null; if (nm && nm.erro) return json(res, 400, nm), true;
        const campos = req.method === "DELETE" ? null : await camposProxy(b, pid ? lerProxies(s.id)[pid] : {});
        if (campos && campos.erro) return json(res, 400, campos), true;
        const lista = lerProxies(s.id), atual = pid && lista[pid];
        if (pid && !atual) return json(res, 404, {erro: "proxy não encontrado"}), true;
        const nomeUsado = n => nomesProxy.has(n) && nomesProxy.get(n) !== `${s.id}/${pid}`;
        if (!pid) {
          if (Object.keys(lista).length >= 10) return json(res, 507, {erro: "no máximo 10 proxies por conta"}), true;
          if (nomeUsado(nm.n)) return json(res, 409, {erro: "este nome já está em uso: escolha outro"}), true;
          const novo = crypto.randomBytes(9).toString("base64url");
          const p = Object.assign(campos, {nome: nm.n, chave: crypto.randomBytes(24).toString("base64url"), criado: agora(), t: agora()});
          lista[novo] = p; gravarProxies(s.id, lista); nomesProxy.set(p.nome, `${s.id}/${novo}`); ligar(s.id, novo, p, true);
          log(`proxy criado por ${s.login}: ${p.nome} -> ${p.destino}`);
          return json(res, 201, vistaProxy(s.id, novo, p, true)), true;
        }
        if (req.method === "PUT") {
          const nome = nm ? nm.n : atual.nome;
          if (nomeUsado(nome)) return json(res, 409, {erro: "este nome já está em uso: escolha outro"}), true;
          const p = Object.assign(campos, {nome, chave: b.novaChave ? crypto.randomBytes(24).toString("base64url") : atual.chave, t: agora()});   // nova chave corta TVs/links antigos
          nomesProxy.delete(atual.nome); nomesProxy.set(nome, `${s.id}/${pid}`);
          lista[pid] = p; gravarProxies(s.id, lista); ligar(s.id, pid, p, true);
          return json(res, 200, vistaProxy(s.id, pid, p, true)), true;
        }
        delete lista[pid]; gravarProxies(s.id, lista); nomesProxy.delete(atual.nome); ligar(s.id, pid, null, false);
        return json(res, 200, {ok: true}), true;
      }
      // ----- administracao: quem pode criar proxies -----
      const ma = /^\/api\/admin\/usuarios(?:\/([a-z0-9._-]+))?$/.exec(caminho);
      if (ma || caminho.startsWith("/api/admin")) {
        if (!ehAdmin(s.login)) return json(res, 403, {erro: "só administradores"}), true;
        if (ma && !ma[1] && req.method === "GET") return json(res, 200, {usuarios: Object.values(usuarios).sort((a, b) => a.login.localeCompare(b.login)).map(u => ({
          login: u.login, criado: u.criado, admin: ehAdmin(u.login), podeProxy: podeProxy(u), senhaTemporaria: !!u.senhaTemporaria, proxies: Object.keys(lerProxies(u.id)).length,
          paineis: Object.keys(lerPaineis(u.id)).length, midia_bytes: usoMidia(u.id)}))}), true;
        if (caminho === "/api/admin/config") {   // cadastro de novas contas aberto ou fechado
          if (req.method === "GET") return json(res, 200, {cadastro: cadastroAberto()}), true;
          if (req.method !== "PUT") return json(res, 405, {erro: "método não permitido"}), true;
          const b = await jsonCorpo(req, 4096);
          if (typeof b.cadastro !== "boolean") return json(res, 400, {erro: "cadastro: true ou false"}), true;
          config.cadastro = b.cadastro; gravar(ARQ_CFG, config);
          log(`admin ${s.login}: cadastro de contas ${b.cadastro ? "aberto" : "fechado"}`);
          return json(res, 200, {cadastro: cadastroAberto()}), true;
        }
        if (ma && !ma[1] && req.method === "POST") {   // cria a conta com senha temporaria (cadastro fechado)
          const b = await jsonCorpo(req, 4096), login = String(b.login || "").trim().toLowerCase();
          if (!LOGIN.test(login)) return json(res, 400, {erro: "usuário: 3 a 32 caracteres (letras minúsculas, números, ponto, hífen ou _)"}), true;
          if (usuarios[login]) return json(res, 409, {erro: "este usuário já existe"}), true;
          const senha = senhaNova(); await novaConta(login, senha, true);
          log(`admin ${s.login}: conta ${login} criada`);
          return json(res, 201, {login, senha}), true;
        }
        if (ma && ma[1] && req.method === "DELETE") {
          const u = usuarios[ma[1]]; if (!u) return json(res, 404, {erro: "usuário não encontrado"}), true;
          if (ehAdmin(u.login)) return json(res, 400, {erro: "contas de administrador não podem ser apagadas por aqui"}), true;
          for (const [pid, p] of Object.entries(lerProxies(u.id))) { ligar(u.id, pid, null, false); nomesProxy.delete(p.nome); }
          delete usuarios[u.login]; gravar(ARQ_US, usuarios);
          encerrarSessoes(u.id); uso.delete(u.id);
          fs.rmSync(pastaUs(u.id), {recursive: true, force: true});   // paineis, proxies e midia
          log(`admin ${s.login}: conta ${u.login} apagada`);
          return json(res, 200, {ok: true}), true;
        }
        if (ma && ma[1] && req.method === "PUT") {
          const u = usuarios[ma[1]]; if (!u) return json(res, 404, {erro: "usuário não encontrado"}), true;
          const b = await jsonCorpo(req, 4096);
          if (b.novaSenha) {   // esqueceu a senha: o administrador gera uma temporaria e desconecta as TVs da conta
            const senha = senhaNova(); await definirSenha(u, senha, true); encerrarSessoes(u.id);
            log(`admin ${s.login}: nova senha para ${u.login}`);
            return json(res, 200, {login: u.login, senha}), true;
          }
          if (b.podeProxy !== undefined) {
            u.podeProxy = !!b.podeProxy; gravar(ARQ_US, usuarios);
            for (const [pid, p] of Object.entries(lerProxies(u.id))) ligar(u.id, pid, p, podeProxy(u));   // retirar a autorizacao desliga os proxies na hora
            log(`admin ${s.login}: ${u.login} ${u.podeProxy ? "pode" : "não pode"} criar proxies`);
          }
          return json(res, 200, {login: u.login, podeProxy: podeProxy(u), admin: ehAdmin(u.login)}), true;
        }
        return json(res, 404, {erro: "não encontrado"}), true;
      }
      if (caminho === "/api/conta/senha" && req.method === "POST") {
        const b = await jsonCorpo(req, 4096), u = usuarios[s.login];
        const nova = String(b.nova || ""), ruim = senhaFraca(nova, s.login); if (ruim) return json(res, 400, {erro: "senha nova: " + ruim}), true;
        if (estourou("us:" + s.login, 8, 900e3)) return json(res, 429, {erro: "muitas tentativas; aguarde 15 minutos"}), true;
        marcar("us:" + s.login);
        if (String(b.atual || "").length > MAX_SENHA || !crypto.timingSafeEqual(await scrypt(String(b.atual || ""), Buffer.from(u.sal, "base64")), Buffer.from(u.chave, "base64")))
          return json(res, 401, {erro: "senha atual incorreta"}), true;
        desmarcar("us:" + s.login);
        await definirSenha(u, nova, false);
        encerrarSessoes(s.id, hash(lerCookie(req)));   // troca de senha derruba as outras sessoes (TV esquecida, senha vazada), SSE incluido
        return json(res, 200, {ok: true}), true;
      }
      // ----- paineis -----
      const mp = /^\/api\/paineis(?:\/([\w-]+))?(?:\/(eventos|versoes))?$/.exec(caminho);
      if (mp) {
        const [, pid, extra] = mp;
        // corpo lido ANTES do arquivo: dois salvamentos ao mesmo tempo (outra aba, outro painel) nao apagam um ao outro
        const b = ["POST", "PUT"].includes(req.method) && !extra ? await jsonCorpo(req) : {};
        const paineis = lerPaineis(s.id);
        if (!pid && req.method === "GET") return json(res, 200, {paineis: resumo(paineis)}), true;
        if (!pid && req.method === "POST") {
          if (Object.keys(paineis).length >= LIM.paineis) return json(res, 507, {erro: `no máximo ${LIM.paineis} painéis por usuário`}), true;
          const nome = nomeValido(b.nome);
          if (!nome) return json(res, 400, {erro: "dê um nome ao painel"}), true;
          const novo = crypto.randomBytes(9).toString("base64url");
          paineis[novo] = {nome, cfg: semModo(U.normalizar(b.cfg || {})), t: agora(), versoes: []};
          if (!gravarPaineis(s.id, paineis)) return json(res, 507, CHEIO), true;
          return json(res, 201, {id: novo, nome, cfg: paineis[novo].cfg, t: paineis[novo].t}), true;
        }
        if (!pid || !ID.test(pid)) return json(res, 404, {erro: "painel não encontrado"}), true;
        const p = paineis[pid];
        if (!p) return json(res, 404, {erro: "painel não encontrado"}), true;
        if (extra === "eventos" && req.method === "GET") {
          let abertos = 0; for (const [k2, l] of ouvintes) if (k2.startsWith(s.id + "/")) abertos += l.size;
          if (abertos >= 60) return json(res, 429, {erro: "conexões demais desta conta (máx. 60 telas exibindo)"}), true;   // 1500 SSE de uma conta: +30 MB
          res.writeHead(200, {"Content-Type": "text/event-stream", "Cache-Control": "no-store", "X-Accel-Buffering": "no"});
          res.write(`data: ${JSON.stringify({cfg: p.cfg, nome: p.nome, t: p.t})}\n\n`);
          res.sessao = hash(lerCookie(req));
          const k = `${s.id}/${pid}`; if (!ouvintes.has(k)) ouvintes.set(k, new Set());
          ouvintes.get(k).add(res);
          const vivo = setInterval(() => res.write(": ok\n\n"), 25e3);
          // res, nao req: o "close" do pedido e o fim da leitura dele; o da resposta e a tela desconectando
          res.on("close", () => { clearInterval(vivo); const l = ouvintes.get(k); if (l) { l.delete(res); if (!l.size) ouvintes.delete(k); } });
          return true;
        }
        if (extra === "versoes" && req.method === "GET") return json(res, 200, {versoes: [{t: p.t, cfg: p.cfg, atual: true}, ...p.versoes]}), true;
        if (extra) return json(res, 404, {erro: "não encontrado"}), true;
        if (req.method === "GET") return json(res, 200, {id: pid, nome: p.nome, cfg: p.cfg, t: p.t}), true;
        if (req.method === "PUT") {
          if (b.nome !== undefined) { const n = nomeValido(b.nome); if (!n) return json(res, 400, {erro: "nome vazio"}), true; p.nome = n; }
          if (b.cfg) {
            const cfg = semModo(U.normalizar(b.cfg));
            if (JSON.stringify(cfg) !== JSON.stringify(p.cfg)) { p.versoes = [{t: p.t, cfg: p.cfg}, ...p.versoes].slice(0, LIM.versoes); p.cfg = cfg; }
          }
          p.t = agora(); if (!gravarPaineis(s.id, paineis)) return json(res, 507, CHEIO), true;
          avisar(s.id, pid, {cfg: p.cfg, nome: p.nome, t: p.t});
          return json(res, 200, {id: pid, nome: p.nome, cfg: p.cfg, t: p.t}), true;
        }
        if (req.method === "DELETE") { delete paineis[pid]; gravarPaineis(s.id, paineis); avisar(s.id, pid, {apagado: true}); return json(res, 200, {ok: true}), true; }
        return json(res, 405, {erro: "método não permitido"}), true;
      }
      // ----- midia do usuario (vale em qualquer TV em que ele entrar) -----
      const mm = /^\/api\/midia(?:\/([\w.-]+))?$/.exec(caminho);
      if (mm) {
        const nome = mm[1], dir = pastaMidia(s.id);
        if (!nome && req.method === "GET") {
          let lista = []; try { lista = fs.readdirSync(dir).filter(f => !ehTemp(f)).map(f => { const st = fs.statSync(path.join(dir, f)); return {nome: f, url: "api/midia/" + f, tipo: U.tipoMidia(f), tamanho: st.size, data: st.mtimeMs}; }); } catch {}
          return json(res, 200, {midia: lista.sort((a, b) => b.data - a.data), bytes: lista.reduce((t, m) => t + m.tamanho, 0), limite: LIM.midiaUsuario}), true;
        }
        if (!nome || U.tipoMidia(nome) === "pagina" || nome.startsWith(".") || ehTemp(nome)) return json(res, 400, {erro: "nome de mídia inválido"}), true;
        const arq = path.join(dir, nome);
        if (req.method === "PUT") {
          let original = nome; try { original = decodeURIComponent(req.headers["x-nome"] || nome); } catch {}
          const nomeFinal = U.nomeMidia(original) || nome;
          const tam = +req.headers["content-length"] || 0;
          if (tam > LIM.midiaArquivo) return recusar(req, res, 413, {erro: "arquivo grande demais (máx. 100 MB)"}), true;
          const livreConta = LIM.midiaUsuario - usoMidia(s.id), livreServidor = LIM.midiaTotal - usoTotal();
          if (tam > livreConta) return recusar(req, res, 507, {erro: "espaço de mídia da conta esgotado"}), true;
          if (tam > livreServidor) return recusar(req, res, 507, {erro: "espaço de mídia do servidor esgotado; avise o administrador"}), true;
          fs.mkdirSync(dir, {recursive: true, mode: 0o700});
          const destino = path.join(dir, nomeFinal);
          let antes = 0; try { antes = fs.statSync(destino).size; } catch {}
          // sem Content-Length (envio em partes), o teto vale durante a leitura
          req.estender?.();   // envio de conta autenticada: prazo longo para o corpo (rede lenta); os demais pedidos tem 30 s
          const n = await receberArquivo(req, destino, Math.min(LIM.midiaArquivo, livreConta + antes, livreServidor + antes));
          uso.set(s.id, usoMidia(s.id) - antes + n);
          return json(res, 201, {nome: nomeFinal, url: "api/midia/" + nomeFinal, tamanho: n}), true;
        }
        if (req.method === "DELETE") {
          let tam = 0; try { tam = fs.statSync(arq).size; fs.rmSync(arq); uso.set(s.id, Math.max(0, usoMidia(s.id) - tam)); } catch {}
          return json(res, 200, {ok: true}), true;
        }
        if (req.method === "GET" || req.method === "HEAD") {
          let st; try { st = fs.statSync(arq); } catch { return json(res, 404, {erro: "mídia não encontrada"}), true; }
          const tipos = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml",
                         ".avif": "image/avif", ".bmp": "image/bmp", ".mp4": "video/mp4", ".m4v": "video/mp4", ".webm": "video/webm", ".ogv": "video/ogg", ".mov": "video/quicktime"};
          const tipo = tipos[path.extname(arq).toLowerCase()] || "application/octet-stream";
          // video: aceita Range (a TV pula no video e o navegador busca so o pedaco)
          const faixa = /^bytes=(\d+-\d*|-\d+)$/.test(req.headers.range || "") && /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
          // arquivo apagado entre o stat e a leitura: sem este tratador o erro do stream derrubava o processo
          const enviarArq = op => fs.createReadStream(arq, op).on("error", () => res.destroy()).pipe(res);
          const h = {"Content-Type": tipo, "Accept-Ranges": "bytes", "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff",
                     "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox"};
          if (faixa) {
            const ini = faixa[1] ? +faixa[1] : st.size - +faixa[2], fim = faixa[1] && faixa[2] ? Math.min(+faixa[2], st.size - 1) : st.size - 1;
            if (ini < 0 || ini > fim) { res.writeHead(416, {"Content-Range": `bytes */${st.size}`}); res.end(); return true; }
            res.writeHead(206, {...h, "Content-Range": `bytes ${ini}-${fim}/${st.size}`, "Content-Length": fim - ini + 1});
            if (req.method === "HEAD") res.end(); else enviarArq({start: ini, end: fim});
            return true;
          }
          res.writeHead(200, {...h, "Content-Length": st.size});
          if (req.method === "HEAD") res.end(); else enviarArq();
          return true;
        }
        return json(res, 405, {erro: "método não permitido"}), true;
      }
      return json(res, 404, {erro: "não encontrado"}), true;
    } catch (e) {
      if (!res.headersSent) json(res, e.st || 500, {erro: e.st ? e.message : "erro interno"});
      if (!e.st) log("contas: " + (e.stack || e));
      return true;
    }
  }

  function fechar() { if (ativo && sesSujo) gravar(ARQ_SES, sessoes); for (const l of ouvintes.values()) for (const o of l) o.end(); }
  return {rota, ativo: () => ativo, cadastro: () => ativo && cadastroAberto(), pronto, fechar};
}

module.exports = {criar, LOGIN, COOKIE};
