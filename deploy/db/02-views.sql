-- Visoes usadas pelo dashboard do Grafana (o papel leitor ve as visoes pelos privilegios padrao).
-- recriadas abaixo (o script pode rodar de novo)
DROP VIEW IF EXISTS v_base100, v_ativo;
DROP MATERIALIZED VIEW IF EXISTS mv_base100, mv_ativo;
DROP VIEW IF EXISTS calc_base100, calc_ativo, v_diario;
-- desdobramentos/grupamentos detectados pelo coletor: precos ANTES de "data" sao divididos por "fator"
CREATE TABLE IF NOT EXISTS evento (ticker text NOT NULL, data date NOT NULL, fator numeric NOT NULL, PRIMARY KEY (ticker, data));

-- preco diario ajustado por desdobramento/grupamento (nao por proventos)
CREATE OR REPLACE VIEW v_diario AS
SELECT d.data, d.ticker, d.volume_fin, d.negocios,
       d.abertura / f.k AS abertura, d.maxima / f.k AS maxima, d.minima / f.k AS minima, d.fechamento / f.k AS fechamento
FROM diario d
CROSS JOIN LATERAL (SELECT COALESCE(exp(sum(ln(e.fator))), 1) AS k FROM evento e WHERE e.ticker = d.ticker AND e.data > d.data) f;
CREATE OR REPLACE FUNCTION nome_curto(nome text, ticker text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT COALESCE(NULLIF(trim(both ' -' FROM regexp_replace(regexp_replace(regexp_replace(
    upper(COALESCE(nome, ticker)),
    '\m(FUNDO DE INVESTIMENTO IMOBILI[AÁ]RIO|FUNDO DE INVESTIMENTO IMOBILIARIO|RESPONSABILIDADE LIMITADA|RESPONSABILIDADE LIMITA|LIMITADA|FII|S\.?A\.?|S/A|CIA|PARTICIPA[CÇ][OÕ]ES|HOLDING|DE RESPONSABILIDADE)\M', '', 'g'),
    '\s*-\s*(-\s*)*', ' - ', 'g'), '(\s+\.)+|\s+', ' ', 'g')), ''), ticker)
$$;

-- calculo completo (~120 ms): o coletor grava o resultado em mv_ativo a cada coleta
CREATE VIEW calc_ativo AS
WITH ult AS (SELECT max(data) AS d FROM diario),
hist AS (
  SELECT d.ticker,
         percentile_cont(0.5) WITHIN GROUP (ORDER BY d.volume_fin) FILTER (WHERE d.data > u.d - 30) AS liq30,
         max(d.maxima)     FILTER (WHERE d.data > u.d - 365)                   AS max52,
         min(d.minima)     FILTER (WHERE d.data > u.d - 365)                   AS min52,
         (array_agg(d.fechamento ORDER BY d.data) FILTER (WHERE d.data >= u.d - 30))[1]  AS f30,
         (array_agg(d.fechamento ORDER BY d.data) FILTER (WHERE d.data >= u.d - 365))[1] AS f365
  FROM v_diario d, ult u
  WHERE d.data >= u.d - 370 AND d.ticker IN (SELECT ticker FROM universo)
  GROUP BY d.ticker)
SELECT u.grupo, u.posicao, a.ticker,
       regexp_replace(regexp_replace(initcap(lower(nome_curto(a.nome, a.ticker))), '^[\s.-]+|\s+\.(?=\s|$)', '', 'g'), '\s{2,}', ' ', 'g') AS nome,
       a.setor, a.subsetor, a.logo, a.preco, a.var_dia, a.volume,
       COALESCE(a.market_cap, (SELECT max(x.market_cap) FROM ativo x WHERE x.nome = a.nome)) AS market_cap, a.atualizado,
       h.liq30, h.max52, h.min52,
       round(100 * (a.preco / NULLIF(h.f30, 0) - 1), 2)  AS ret30,
       round(100 * (a.preco / NULLIF(h.f365, 0) - 1), 2) AS ret12m
FROM universo u JOIN ativo a USING (ticker) LEFT JOIN hist h USING (ticker);

-- desempenho em base 100 (fechamentos diarios oficiais)
CREATE VIEW calc_base100 AS
SELECT d.data, d.ticker, u.grupo, u.posicao,
       round(100 * d.fechamento / first_value(d.fechamento) OVER (PARTITION BY d.ticker ORDER BY d.data), 2) AS base100
FROM v_diario d JOIN universo u USING (ticker)
WHERE d.data >= (SELECT max(data) FROM diario) - 365;

-- O dashboard consulta varias vezes por minuto em cada TV; os dados so mudam a cada coleta (5 min).
-- Visoes materializadas (lidas em ~1 ms) atualizadas pelo coletor com REFRESH ... CONCURRENTLY
-- (as TVs continuam lendo durante a atualizacao). v_ativo e v_base100 mantem os nomes usados no Grafana.
CREATE MATERIALIZED VIEW mv_ativo AS SELECT * FROM calc_ativo;
CREATE UNIQUE INDEX mv_ativo_pk ON mv_ativo (ticker);
CREATE MATERIALIZED VIEW mv_base100 AS SELECT * FROM calc_base100;
CREATE UNIQUE INDEX mv_base100_pk ON mv_base100 (ticker, data);
CREATE INDEX mv_base100_grupo ON mv_base100 (grupo, posicao);
CREATE VIEW v_ativo AS SELECT * FROM mv_ativo;
CREATE VIEW v_base100 AS SELECT * FROM mv_base100;
GRANT SELECT ON mv_ativo, mv_base100, v_ativo, v_base100, calc_ativo, calc_base100, v_diario TO leitor;
