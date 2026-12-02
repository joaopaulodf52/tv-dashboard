"""Coletor de cotacoes da B3 para o Grafana.

Fontes (sem chave):
- brapi.dev /api/quote/list: cotacao atual de todas as acoes e fundos (preco, variacao, volume,
  valor de mercado, setor, logo). A cada 5 min no pregao (10h-18h30, dias uteis) e 1x por hora fora.
- B3 COTAHIST (arquivos oficiais de serie historica): OHLC + volume financeiro diario. Carga inicial
  com os anos inteiros (atual e anterior) e, depois, os arquivos diarios que faltarem.

Universo do painel (tabela universo), recalculado a cada coleta:
- acao: 20 maiores empresas por valor de mercado (uma classe por empresa: a mais liquida);
- fii: 20 maiores FIIs por liquidez media diaria em 30 dias (sem valor de mercado na fonte gratuita);
- indice: BOVA11 (ETF do Ibovespa) e XFIX11 (ETF do IFIX), referencias dos indices.
"""
import datetime as dt
import io
import json
import os
import time
import urllib.request
import zipfile
from zoneinfo import ZoneInfo

import psycopg

DSN = os.environ["DB_DSN"]
TZ = ZoneInfo("America/Sao_Paulo")
UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) painel-b3-coletor"}
N_ACOES, N_FIIS = 20, 20
INDICES = {"BOVA11": "Ibovespa (via BOVA11)", "XFIX11": "IFIX (via XFIX11)"}
COTAHIST = "https://bvmf.bmfbovespa.com.br/InstDados/SerHist/COTAHIST_{}.ZIP"


def log(msg):
    print(dt.datetime.now(TZ).strftime("%Y-%m-%d %H:%M:%S"), msg, flush=True)


def baixar(url, timeout=60):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
        return r.read()


# ---------------------------------------------------------------- cotacao atual (brapi)

def lista(tipo):
    d = json.loads(baixar(f"https://brapi.dev/api/quote/list?type={tipo}&limit=1000"))
    return d.get("stocks") or []


def coletar_atual(con):
    itens = lista("stock") + lista("fund")
    agora = dt.datetime.now(dt.timezone.utc)
    with con.cursor() as c:
        for x in itens:
            c.execute("""INSERT INTO ativo (ticker, nome, tipo, subtipo, setor, subsetor, logo, preco, var_dia, volume, market_cap, atualizado)
                         VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
                         ON CONFLICT (ticker) DO UPDATE SET nome=COALESCE(NULLIF(EXCLUDED.nome, EXCLUDED.ticker), ativo.nome),
                           tipo=EXCLUDED.tipo, subtipo=EXCLUDED.subtipo, setor=EXCLUDED.setor, subsetor=EXCLUDED.subsetor,
                           logo=EXCLUDED.logo, preco=EXCLUDED.preco, var_dia=EXCLUDED.var_dia, volume=EXCLUDED.volume,
                           market_cap=EXCLUDED.market_cap, atualizado=EXCLUDED.atualizado""",
                      (x["stock"], x.get("name"), x.get("type"), x.get("subType"), x.get("sector"), x.get("subsector"),
                       x.get("logo"), x.get("close"), x.get("change"), x.get("volume"), x.get("market_cap"), agora))
    con.commit()
    atualizar_universo(con)
    with con.cursor() as c:
        c.execute("""INSERT INTO intradia (ts, ticker, preco, var_dia, volume)
                     SELECT %s, a.ticker, a.preco, a.var_dia, a.volume FROM ativo a JOIN universo u USING (ticker)
                     ON CONFLICT DO NOTHING""", (agora,))
        c.execute("DELETE FROM intradia WHERE ts < now() - interval '15 days'")
        c.execute("INSERT INTO coleta VALUES ('brapi', now(), %s) ON CONFLICT (fonte) DO UPDATE SET ultima=now(), detalhe=EXCLUDED.detalhe",
                  (f"{len(itens)} ativos",))
    con.commit()
    log(f"brapi: {len(itens)} ativos atualizados")


def atualizar_universo(con):
    with con.cursor() as c:
        # acoes: maior valor de mercado; uma classe por empresa (a de maior volume financeiro no dia)
        c.execute("""
          WITH liq AS (SELECT ticker, avg(volume_fin) AS liq30 FROM diario
                       WHERE data > (SELECT max(data) FROM diario) - 30 GROUP BY ticker),
          cand AS (   -- valor de mercado da empresa (as units vem sem); escolhe a classe mais liquida (ON, PN ou unit)
            SELECT a.ticker, max(a.market_cap) OVER (PARTITION BY a.nome) AS cap_empresa,
                   row_number() OVER (PARTITION BY a.nome ORDER BY COALESCE(l.liq30, a.preco * a.volume) DESC NULLS LAST) AS r
            FROM ativo a LEFT JOIN liq l USING (ticker)
            WHERE a.tipo = 'stock' AND a.subtipo IN ('stock', 'unit') AND a.preco > 0)
          SELECT ticker FROM cand WHERE r = 1 AND cap_empresa > 0 ORDER BY cap_empresa DESC LIMIT %s""", (N_ACOES,))
        acoes = [r[0] for r in c.fetchall()]
        # FIIs: liquidez MEDIANA diaria em 30 dias (um negocio em bloco nao infla), so fundos negociados de
        # verdade (>= 15 pregoes no periodo e >= 100 negocios/dia em media); sem historico, pelo volume do dia
        c.execute("""
          SELECT a.ticker FROM ativo a
          LEFT JOIN (SELECT ticker, percentile_cont(0.5) WITHIN GROUP (ORDER BY volume_fin) AS liq, count(*) AS dias,
                            avg(negocios) AS neg
                     FROM diario WHERE data > (SELECT max(data) FROM diario) - 30 GROUP BY ticker) d USING (ticker)
          WHERE a.subtipo = 'fii' AND a.preco > 0 AND (d.ticker IS NULL OR (d.dias >= 15 AND d.neg >= 100))
          ORDER BY COALESCE(d.liq, a.preco * a.volume) DESC NULLS LAST LIMIT %s""", (N_FIIS,))
        fiis = [r[0] for r in c.fetchall()]
        c.execute("DELETE FROM universo")
        for grupo, lst in (("acao", acoes), ("fii", fiis), ("indice", list(INDICES))):
            for i, t in enumerate(lst, 1):
                c.execute("INSERT INTO universo VALUES (%s,%s,%s) ON CONFLICT DO NOTHING", (t, grupo, i))
        for t, nome in INDICES.items():
            c.execute("UPDATE ativo SET nome=%s WHERE ticker=%s", (nome, t))
    con.commit()


# ---------------------------------------------------------------- historico oficial (B3 COTAHIST)

def _num(s):
    return int(s) / 100


def carregar_cotahist(con, nome):
    """Le um arquivo COTAHIST (layout fixo de 245 posicoes) e grava o mercado a vista (lote padrao)."""
    t0 = time.time()
    dados = baixar(COTAHIST.format(nome), timeout=900)
    linhas = 0
    with zipfile.ZipFile(io.BytesIO(dados)) as z, con.cursor() as c:
        for arq in z.namelist():
            lote = []
            with z.open(arq) as f:
                for raw in io.TextIOWrapper(f, encoding="latin-1"):
                    if raw[:2] != "01" or raw[24:27] != "010" or raw[10:12] not in ("02", "12"):
                        continue   # so mercado a vista, lote padrao (02 acoes, 12 FII)
                    lote.append((dt.date(int(raw[2:6]), int(raw[6:8]), int(raw[8:10])), raw[12:24].strip(),
                                 _num(raw[56:69]), _num(raw[69:82]), _num(raw[82:95]), _num(raw[95:108]), _num(raw[108:121]),
                                 int(raw[147:152]), int(raw[152:170]), _num(raw[170:188]), raw[27:39].strip()))
                    if len(lote) >= 5000:
                        linhas += _gravar(c, lote); lote = []
            linhas += _gravar(c, lote)
        c.execute("INSERT INTO coleta VALUES ('cotahist', now(), %s) ON CONFLICT (fonte) DO UPDATE SET ultima=now(), detalhe=EXCLUDED.detalhe",
                  (nome,))
    con.commit()
    log(f"COTAHIST {nome}: {linhas} registros em {time.time() - t0:.0f}s")
    return linhas


def _gravar(c, lote):
    if not lote:
        return 0
    c.executemany("""INSERT INTO diario (data, ticker, abertura, maxima, minima, media, fechamento, negocios, quantidade, volume_fin)
                     VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) ON CONFLICT (ticker, data) DO UPDATE SET
                     abertura=EXCLUDED.abertura, maxima=EXCLUDED.maxima, minima=EXCLUDED.minima, media=EXCLUDED.media,
                     fechamento=EXCLUDED.fechamento, negocios=EXCLUDED.negocios, quantidade=EXCLUDED.quantidade,
                     volume_fin=EXCLUDED.volume_fin""", [x[:10] for x in lote])
    # nome curto da B3 para quem nao tem nome na brapi (FIIs vem so com o ticker)
    c.executemany("""UPDATE ativo SET nome=%s WHERE ticker=%s AND (nome IS NULL OR nome = ticker)""",
                  list({(x[10], x[1]) for x in lote}))
    return len(lote)


def historico(con):
    with con.cursor() as c:
        c.execute("SELECT max(data), count(*) FROM diario")
        ultima, n = c.fetchone()
    hoje = dt.datetime.now(TZ).date()
    if not n:   # carga inicial: ano anterior e ano atual
        for ano in (hoje.year - 1, hoje.year):
            try:
                carregar_cotahist(con, f"A{ano}")
            except Exception as e:  # noqa: BLE001
                log(f"COTAHIST A{ano} falhou: {type(e).__name__}: {e}")
        return
    d = ultima + dt.timedelta(days=1)
    while d <= hoje:   # arquivos diarios que faltam (404 = feriado ou ainda nao publicado)
        if d.weekday() < 5:
            try:
                carregar_cotahist(con, f"D{d:%d%m%Y}")
            except urllib.error.HTTPError as e:
                if e.code != 404:
                    log(f"COTAHIST D{d:%d%m%Y}: HTTP {e.code}")
            except Exception as e:  # noqa: BLE001
                log(f"COTAHIST D{d:%d%m%Y} falhou: {type(e).__name__}")
        d += dt.timedelta(days=1)
    with con.cursor() as c:
        c.execute("DELETE FROM diario WHERE data < current_date - interval '2 years'")
    con.commit()


# ---------------------------------------------------------------- desdobramentos e grupamentos

RAZOES = (2, 3, 4, 5, 8, 10, 20, 50, 100)


def detectar_eventos(con):
    """O COTAHIST traz preco nao ajustado: um desdobramento 1:4 parece uma queda de 75%. Um salto de um
    pregao para o outro que bate (+-6%) com uma razao inteira (ou o inverso, grupamento) vira evento, e as
    visoes usam o preco ajustado (preco antigo dividido pela razao)."""
    with con.cursor() as c:
        c.execute("""SELECT ticker, data, ant / fechamento FROM (
                       SELECT ticker, data, fechamento, lag(fechamento) OVER (PARTITION BY ticker ORDER BY data) AS ant
                       FROM diario WHERE ticker IN (SELECT ticker FROM universo)) x
                     WHERE ant > 0 AND fechamento > 0 AND (ant / fechamento > 1.7 OR ant / fechamento < 0.6)""")
        eventos = []
        for t, d, r in c.fetchall():
            r = float(r)
            for n in RAZOES:
                for alvo in (n, 1 / n):
                    if abs(r / alvo - 1) < 0.06:
                        eventos.append((t, d, alvo))
        c.execute("DELETE FROM evento")
        c.executemany("INSERT INTO evento (ticker, data, fator) VALUES (%s,%s,%s) ON CONFLICT DO NOTHING", eventos)
    con.commit()
    if eventos:
        log("eventos (desdobramento/grupamento): " + ", ".join(f"{t} {d:%d/%m/%Y} x{f:g}" for t, d, f in eventos))


# ---------------------------------------------------------------- laco

def pregao(agora):
    return agora.weekday() < 5 and dt.time(9, 55) <= agora.time() <= dt.time(18, 40)


def conectar():
    while True:
        try:
            return psycopg.connect(DSN, connect_timeout=10)
        except Exception as e:  # noqa: BLE001
            log(f"aguardando o banco ({type(e).__name__})"); time.sleep(5)


def materializar(con):
    """Grava o resultado das visoes pesadas nas visoes materializadas lidas pelo Grafana (~1 ms por consulta).
    CONCURRENTLY: as TVs continuam lendo a versao anterior durante a atualizacao."""
    with con.cursor() as c:
        for mv in ("mv_ativo", "mv_base100"):
            c.execute(f"REFRESH MATERIALIZED VIEW CONCURRENTLY {mv}")
    con.commit()


def etapa(con, nome, f):
    """Roda uma etapa; erro de conexao (banco reiniciou) reconecta; outro erro desfaz e segue. Devolve (con, ok)."""
    try:
        f(con)
        return con, True
    except psycopg.OperationalError as e:
        log(f"{nome}: conexao com o banco perdida ({e.__class__.__name__}); reconectando")
        try:
            con.close()
        except Exception:  # noqa: BLE001
            pass
        return conectar(), False
    except Exception as e:  # noqa: BLE001
        log(f"{nome} falhou: {type(e).__name__}: {e}")
        try:
            con.rollback()
        except Exception:  # noqa: BLE001
            return conectar(), False
        return con, False


def main():
    con = conectar()
    prox_hist = 0.0
    falhas_brapi = 0
    while True:
        agora = dt.datetime.now(TZ)
        con, ok = etapa(con, "brapi", coletar_atual)
        falhas_brapi = 0 if ok else falhas_brapi + 1
        if time.time() >= prox_hist:   # historico oficial: a cada 3 h basta (arquivo diario sai a noite)
            con, ok_h = etapa(con, "historico", lambda c: (historico(c), atualizar_universo(c), detectar_eventos(c)))
            prox_hist = time.time() + (3 * 3600 if ok_h else 900)   # falhou: tenta de novo em 15 min
        con, _ = etapa(con, "visoes materializadas", materializar)
        # brapi fora: tenta de novo em 1, 2, 4... min (ate o intervalo normal), em vez de esperar o ciclo inteiro
        normal = 300 if pregao(agora) else 3600
        time.sleep(min(normal, 60 * 2 ** (falhas_brapi - 1)) if falhas_brapi else normal)


if __name__ == "__main__":
    main()
