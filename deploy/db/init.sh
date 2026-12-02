#!/bin/sh
# Esquema do banco de mercado (roda uma vez, na criacao do volume).
# O Grafana usa o papel "leitor" (so SELECT): mesmo um visitante anonimo que monte uma consulta
# nao consegue alterar nada nem ler outro banco.
set -e
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<SQL
CREATE TABLE ativo (
  ticker      text PRIMARY KEY,
  nome        text,
  tipo        text,          -- stock | fund
  subtipo     text,          -- stock, unit, fii, etf...
  setor       text,
  subsetor    text,
  logo        text,
  preco       numeric,
  var_dia     numeric,       -- variacao % no dia
  volume      bigint,        -- quantidade negociada no dia
  market_cap  numeric,
  atualizado  timestamptz
);
-- cotacao ao longo do dia (so do universo acompanhado), a cada coleta
CREATE TABLE intradia (
  ts      timestamptz NOT NULL,
  ticker  text NOT NULL,
  preco   numeric,
  var_dia numeric,
  volume  bigint,
  PRIMARY KEY (ticker, ts)
);
CREATE INDEX intradia_ts ON intradia (ts);
-- historico diario oficial da B3 (COTAHIST), mercado a vista, lote padrao
CREATE TABLE diario (
  data        date NOT NULL,
  ticker      text NOT NULL,
  abertura    numeric, maxima numeric, minima numeric, media numeric, fechamento numeric,
  negocios    integer,
  quantidade  bigint,
  volume_fin  numeric,       -- volume financeiro (R$)
  PRIMARY KEY (ticker, data)
);
CREATE INDEX diario_data ON diario (data);
-- universo acompanhado no painel: maiores empresas (valor de mercado) e maiores FIIs (liquidez)
CREATE TABLE universo (
  ticker  text PRIMARY KEY,
  grupo   text NOT NULL,     -- acao | fii | indice
  posicao integer
);
CREATE TABLE coleta (fonte text PRIMARY KEY, ultima timestamptz, detalhe text);

CREATE ROLE leitor LOGIN PASSWORD '${DB_LEITOR_SENHA}';
GRANT CONNECT ON DATABASE ${POSTGRES_DB} TO leitor;
GRANT USAGE ON SCHEMA public TO leitor;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO leitor;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO leitor;
ALTER ROLE leitor SET statement_timeout = '15s';
SQL
