# Stack completa: painel GTI-UIT + Grafana "Monitor B3"

| Serviço | O que faz |
|---|---|
| `painel` | o GTI-UIT (build da raiz do repositório); contas (painéis e mídia) em `./painel-dados` |
| `grafana` | Grafana 12.4 com Business Charts e Business Text; dashboard **Monitor B3 · Ações e FIIs** provisionado (`grafana/dashboards/b3.json`, gerado por `grafana/gerar_dashboard.py`); acesso anônimo só leitura e `allow_embedding` para as TVs |
| `db` | PostgreSQL 16; o Grafana lê com o papel `leitor` (só `SELECT`, `statement_timeout` 15 s) |
| `coletor` | cotação do dia (brapi.dev, sem chave) a cada 5 min no pregão e histórico oficial da B3 (COTAHIST) |

Nenhuma porta é publicada no host: os serviços `painel` e `grafana` ficam na rede externa `proxy`, do proxy reverso (ex.: Nginx Proxy Manager → `tv-painel:3000` e `tv-grafana:3000`).

```sh
cd deploy
cp .env.example .env && chmod 600 .env     # troque todas as senhas
docker network create proxy 2>/dev/null     # se ainda não existir
docker compose up -d --build
```

A primeira carga baixa os arquivos anuais da B3 (~110 MB cada) e leva ~5 min; o dashboard mostra "Sem dados ainda" até lá.

## Dados

- **Universo:** 20 maiores empresas por valor de mercado (a classe mais líquida de cada uma: ON, PN ou unit) e 20 maiores FIIs por liquidez **mediana** diária em 30 dias, só fundos com ≥ 15 pregões e ≥ 100 negócios/dia no período (a média deixava entrar fundo de um único negócio em bloco).
- **Índices:** Ibovespa e IFIX pelos ETFs BOVA11 e XFIX11 (o índice em si exige token na brapi).
- **Ajuste:** o COTAHIST traz preço não ajustado; o coletor detecta desdobramentos e grupamentos (salto de um pregão para o outro igual a uma razão inteira, ±6%) na tabela `evento`, e as visões usam o preço ajustado. Não há ajuste por proventos.
- **Desempenho:** o cálculo pesado (`calc_ativo`, `calc_base100`, ~100 ms) vai para visões materializadas atualizadas pelo coletor a cada coleta (`REFRESH ... CONCURRENTLY`); o Grafana lê `v_ativo`/`v_base100` em menos de 1 ms.

## Operação

| Tarefa | Como |
|---|---|
| Saúde do coletor | `docker inspect tv-coletor -f '{{.State.Health.Status}}'` (fica `unhealthy` se a cotação parou há mais de 3 h) |
| Logs | `docker logs -f tv-coletor` |
| Mudar o dashboard | edite `grafana/gerar_dashboard.py` e rode `python3 grafana/gerar_dashboard.py` (o Grafana relê em segundos) |
| Mudar as visões | edite `db/02-views.sql` e rode `docker exec -i tv-db psql -U coletor -d mercado < db/02-views.sql` |
| Queda do banco | o coletor reconecta sozinho; falha da brapi tenta de novo em 1, 2, 4… min |
