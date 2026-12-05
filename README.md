# GTI-UIT · Painéis de monitoramento

Tela de NOC para TVs e monitores da Codevasf. A tela é dividida em até 4 áreas, e cada área reveza sozinha entre links cadastrados (Zabbix, Grafana, GLPI...). Cada link tem o seu próprio tempo de exibição.

- **Sem dependências:** o servidor usa só o módulo `http` do Node, e o front-end é um único `public/index.html`.
- **Privado por navegador:** links, configuração (`localStorage`) e imagens/vídeos (IndexedDB) ficam só no navegador de quem cadastrou. O servidor só entrega a página e não guarda nada: outra pessoa, ou outro navegador, abre o painel vazio. Uma instância pública pode ser usada por várias pessoas sem que uma veja os dados da outra.
- **Sincronizar TVs (opcional):** várias TVs ou navegadores numa mesma sala recebem cada alteração na hora. A configuração é cifrada no navegador antes de sair, e o servidor só guarda e repassa dados embaralhados, sem a chave (zero-knowledge). A sala fica em disco (`/dados`) com as últimas 20 versões: sobrevive a reinício e atualização, e uma alteração errada pode ser desfeita. Veja [Sincronizar TVs](#sincronizar-tvs-salas).
- **Proxy de dashboards (opcional):** sistemas que não abrem dentro do painel (Grafana, Zabbix...) ou que perdem o login no iframe passam por uma porta do próprio painel, que libera o iframe e pode até dispensar o login da TV. Veja [Proxy de dashboards](#proxy-de-dashboards).
- **Levar para a TV:** use **Importar / Exportar** (arquivo YAML ou JSON). Imagens e vídeos não vão no arquivo: envie de novo no navegador da TV.
- **Retomada automática:** se a última tela foi a de exibição, ao reabrir naquele navegador os links já estão rodando.
- **Feito para ficar ligado:** veja [Confiabilidade na TV](#confiabilidade-na-tv) (atualização sozinha a cada deploy, tela sempre acesa, recuperação de queda de rede, abre mesmo com o servidor fora).
- **Mídia fixa:** o logo da Codevasf já vem na biblioteca de mídia, em todo navegador, e não pode ser apagado.
- **Stack completa (`deploy/`):** painel + Grafana com o dashboard "Monitor B3" (ações e FIIs) + coletor de cotações. Veja [`deploy/README.md`](deploy/README.md).
- **Limpar os dados do navegador** (ou janela anônima) apaga a configuração: guarde um backup pelo **Importar / Exportar**.

## Subir em outro local

Precisa só de Docker com o plugin `compose`.

```sh
git clone https://github.com/joaopaulodf52/tv-dashboard.git
cd tv-dashboard
cp .env.example .env        # opcional: troque PORTA se a 8080 estiver ocupada
docker compose up -d --build
```

Abra `http://IP_DO_SERVIDOR:8080`, ou a porta definida no `.env`.

**Usando a imagem pronta (sem compilar no servidor):** a cada push na `main`, o GitHub Actions roda o teste e publica `ghcr.io/joaopaulodf52/tv-dashboard:latest` para amd64 e arm64, o que inclui o Raspberry Pi.

```sh
docker compose pull && docker compose up -d
```

Se o `pull` pedir login (`unauthorized`), o pacote ainda está privado. Para torná-lo público, vá em GitHub → seu perfil → Packages → `tv-dashboard` → Package settings → Change visibility → Public. Outra opção é fazer `docker login ghcr.io` com um token que tenha `read:packages`.

**Sem docker compose:**

```sh
docker build -t gti-uit .
docker run -d --name gti-uit --restart unless-stopped -p 8080:3000 gti-uit
```

## Operação

| Tarefa | Comando |
|---|---|
| Atualizar | `git pull && docker compose up -d --build` |
| Ver logs | `docker compose logs -f` |
| Saúde | `curl http://localhost:8080/health` responde `{"ok":true}` (o container também tem `HEALTHCHECK`) |
| Backup | botão **Importar / Exportar** → Baixar arquivo, em cada navegador |
| Backup das salas | copie a pasta `./dados` (salas cifradas e versões; sem a chave do link da TV elas não abrem) |
| Restaurar | **Importar / Exportar** → Abrir arquivo → Aplicar |
| Testar o servidor | `node test.js` (Node 18 ou mais) |

**Atrás de proxy (nginx, Traefik, NPM):** funciona também num subcaminho, como `location /painel/ { proxy_pass http://painel:3000/; }`, porque a página usa caminhos relativos.

**udocker / podman rootless:** não precisa de volume nem de permissão de gravação. Exemplo com udocker:

```sh
udocker pull ghcr.io/joaopaulodf52/tv-dashboard:latest
udocker create --name=gti-uit ghcr.io/joaopaulodf52/tv-dashboard:latest
nohup udocker run -e PORT=8080 gti-uit > gti-uit.log 2>&1 &
```

O udocker não mapeia portas: o servidor escuta direto na porta do `PORT`.

## Uso

Manual para quem usa (passo a passo, login nos dashboards, problemas comuns): `/manual.html`, também no botão **Manual** do topo.

1. **Configuração:**
   - escolha o layout: 1 área, 2 lado a lado, 1 grande + 2 empilhadas, ou 2×2;
   - em cada área, adicione links com nome (opcional), URL e tempo na tela (mínimo 5 s; aceita `30s`, `5m`, `1h30m` ou `1:30`), e reordene com ↑ ↓;
   - **Salvar** grava neste navegador;
   - **Iniciar exibição** grava e abre o modo kiosk.
2. **Exibição:** mova o mouse para ver, em cada área, o nome, a URL e o progresso até a troca, além dos botões de tela cheia (tecla **F**) e de configuração (tecla **Esc**). Com o mouse parado, tudo some e o cursor também.

## Enquadramento (dashboards inteiros em 2, 3 ou 4 áreas)

Numa área pequena, um dashboard responsivo se reorganiza, aperta e corta. Para evitar isso, o painel desenha cada página numa **tela virtual do tamanho de uma TV inteira** e reduz para caber na área. É como ter 4 TVs em tela cheia lado a lado.

| Opção (tela de configuração → Enquadramento) | Efeito |
|---|---|
| **Tela da TV** (padrão) | a tela virtual tem o tamanho da própria TV ou janela. Numa grade 2×2, cada dashboard aparece exatamente como em tela cheia, em 50% |
| **HD / Full HD / QHD / 4K** | força 1280×720, 1920×1080, 2560×1440 ou 3840×2160. Com 4K o dashboard mostra mais conteúdo, com letra menor. Use Full HD para os dashboards ficarem iguais em TVs diferentes |
| **Conter** | mantém a proporção, sem cortar. Pode sobrar uma faixa preta (ex.: área alta do layout de 3) |
| **Esticar** | preenche a área toda, com uma pequena distorção quando a proporção é diferente |

## Zoom e digitação (login) dentro das áreas

- **Zoom fixo por item:** o campo **Zoom** de cada item (25% a 400%) aumenta ou diminui só aquela página, imagem ou vídeo, e fica salvo, então a TV já abre assim. Na página, 125% equivale ao Ctrl + do navegador, só que apenas naquela área.
- **Zoom na hora:** clique dentro da área e use **Ctrl +**, **Ctrl −** ou **Ctrl 0**. É o zoom do próprio navegador e não fica salvo.
- **Digitar, por exemplo para fazer login:** clique dentro da área e digite normalmente.
  - Enquanto o foco estiver nela, a área **pausa a rotação**, mostra a faixa "Em uso: rotação pausada" e ganha borda âmbar, para a página não trocar no meio do login. As outras áreas continuam girando.
  - Clique no selo amarelo "⏸ Em uso" (ou fora da área) para retomar a rotação. Depois de 5 min parada, ela retoma sozinha.

## Imagens e vídeos

Clique em **Mídia** no topo, ou no botão ao lado do link de um item, e arraste os arquivos, ou use **Escolher arquivos**. Os arquivos não saem da máquina: ficam guardados no navegador.

- **Formatos:** PNG, JPG, GIF, WEBP, SVG e AVIF; vídeos MP4, WEBM, OGV e MOV (o MOV depende do codec).
- **Armazenamento:** IndexedDB do navegador. O limite é o espaço livre do disco que o navegador libera (normalmente vários GB); o painel pede ao navegador para não apagar esses arquivos sozinho.
- **Ao escolher um vídeo**, o "Tempo na tela" vira a duração dele. Vídeos tocam sem som, em loop e do começo a cada vez.
- **Links diretos:** um link para uma imagem ou vídeo (`https://…/banner.png`) também funciona.
- **Apagar:** o ícone de lixeira, com dois cliques, apaga do navegador. Mídia em uso por algum item aparece marcada como "em uso".

## Importar e exportar (YAML ou JSON)

Em **Importar / Exportar**, escolha **YAML** ou **JSON**:
- **Baixar arquivo** gera um backup `gti-uit-AAAA-MM-DD.yml`.
- **Abrir arquivo…** carrega um `.yml` ou `.json`.
- **Aplicar e salvar** grava a configuração.

O YAML pode ser editado à mão, inclusive com comentários `#`:

```yaml
layout: 4
tela:
  resolucao: 1920x1080   # auto, 1280x720, 1920x1080, 2560x1440, 3840x2160
  ajuste: conter         # conter | esticar
quadrants:
  - links:
      - title: Grafana NOC
        url: http://grafana.local:3000/d/abc?kiosk
        duration: 60
      - title: Aviso da recepção
        url: midia/1795465579643-aviso.png   # arquivo enviado pela tela Mídia
        duration: 20
  - links: []
```

A configuração não carrega os arquivos de mídia. No outro navegador, envie as imagens e vídeos de novo e escolha-os nos itens.

## YouTube

O link pode ser colado como aparece no navegador. O painel converte sozinho para o player de embed, porque a página `watch` do YouTube bloqueia iframe.

| Link colado | Vira |
|---|---|
| `youtube.com/watch?v=ID`, `youtu.be/ID`, `/shorts/ID`, `/live/ID` | vídeo em loop |
| `youtube.com/playlist?list=PL…` ou `watch?v=ID&list=PL…` | playlist |
| `youtube.com/channel/UC…/live` | a transmissão ao vivo do canal |
| `&t=90s` | começa no segundo 90 |

- **Sem som:** o vídeo toca automático e mudo, porque os navegadores bloqueiam autoplay com som. Numa TV dedicada, rode o Chrome com `--autoplay-policy=no-user-gesture-required` para liberar o som; depois é só ajustar no player.
- **Mix e Rádio (`list=RD…`):** o embed não aceita essas listas. O painel toca só o vídeo, em loop.
- **"Este vídeo não está disponível":** o dono do canal desativou a reprodução fora do YouTube, o que é comum em clipes de gravadora. Não tem como contornar; use outro vídeo.
- **Tempo:** coloque no campo **Tempo na tela** a duração do vídeo (ex.: `3:45`) para trocar no fim, ou um tempo menor para mostrar só um trecho.

## Sites com login

O painel não guarda senhas. O navegador também não deixa uma página preencher o login de outro site dentro de um iframe, por segurança. O caminho é dar à TV um acesso próprio, só de leitura, em cada sistema:

| Sistema | Como fazer a TV entrar sozinha |
|---|---|
| Grafana | **Acesso anônimo** só leitura (`GF_AUTH_ANONYMOUS_ENABLED=true`, `GF_AUTH_ANONYMOUS_ORG_ROLE=Viewer`) + `GF_SECURITY_ALLOW_EMBEDDING=true`, ou **dashboard público** (Share → Public dashboard), que já gera um link sem login. Use `?kiosk` no fim do link |
| Zabbix | Usuário **guest** habilitado num grupo só leitura (Usuários → Grupos → "Guests": ativar, dar permissão de leitura aos hosts). Depois libere o iframe (Administração → Geral → Outros → X-Frame-Options) |
| GLPI e outros | Faça login **uma vez** na própria TV, dentro do painel. O cookie fica salvo naquele navegador. Se o site está em outro domínio, o Chrome pode bloquear o cookie no iframe: libere "cookies de terceiros" para esse site nas configurações da TV |

Sistemas na mesma rede e com HTTPS próprio costumam manter o login feito uma vez na TV. Sistemas com cookie `SameSite=Lax`, como o padrão do Grafana, não mantêm login dentro de iframe; para eles use o acesso anônimo, o link público ou o [Proxy de dashboards](#proxy-de-dashboards) (com ele o cookie passa a ser do mesmo site, e com `PROXY_N_TOKEN` a TV nem precisa de login).

## Proxy de dashboards

Para sistemas que não abrem no iframe (`X-Frame-Options`, CSP `frame-ancestors`) ou não mantêm o login nele. O proxy repassa a raiz inteira do sistema, então nada no HTML precisa ser reescrito. Para o Grafana ele vira um **acesso de TV**: somente leitura, sem login, com kiosk automático.

### Dois jeitos de chegar ao sistema

| Modo | Configuração | Quando usar |
|---|---|---|
| **Por nome** (recomendado) | `PROXY_N_HOST=grafana-tv.exemplo` na porta compartilhada `PROXY_PORTA` (3100) | atrás do NPM/proxy reverso com https: um host no NPM por sistema, todos para `painel:3100` |
| Por porta | `PROXY_N_PORTA=3001` | rede local, sem proxy reverso |

No painel, cadastre o link **normal** do dashboard (o que as pessoas usam, ex. `https://grafana.exemplo/d/abc`). Liste esses endereços em `PROXY_N_ENDERECOS` (o `DESTINO` pode ser o endereço interno, ex. `http://grafana:3000`). Na exibição o link é trocado sozinho pelo do proxy, e o editor mostra o selo **via proxy · online · 16 ms** (ou **fora do ar**).

### Grafana para TV (`PROXY_N_TIPO=grafana`)

```sh
PROXY_1_DESTINO=http://grafana:3000                 # endereço interno
PROXY_1_TIPO=grafana
PROXY_1_HOST=grafana-tv.exemplo                     # host no NPM -> painel:3100
PROXY_1_ENDERECOS=https://grafana.exemplo           # o que as pessoas cadastram no painel
PROXY_1_TOKEN_ARQUIVO=/run/segredos/grafana-tv.token
PROXY_1_DASHBOARDS=monitor-b3,noc                   # só estes abrem (vazio = todos os que o token vê)
```

| Recurso | Detalhe |
|---|---|
| TV sem login | token de *service account* com papel **Viewer** (Administration → Service accounts → Add → Viewer → Add token), injetado como `Authorization: Bearer`. Lido de arquivo (não aparece no `docker inspect`) e relido quando muda: troca de token sem reiniciar |
| Somente leitura | com token, só passa o que um dashboard em kiosk usa (medido no Grafana 12): a página, `/public/…`, a API do dashboard, `POST /api/ds/query`, anotações, pasta, plugins, feature flags e o WebSocket do Live. Admin, escrita, service accounts, busca de usuários etc. recebem **403** |
| Lista de dashboards | `PROXY_N_DASHBOARDS`: outros uids recebem 403, inclusive pela API nova (`/apis/dashboard.grafana.app/…`); a raiz `/` vai direto para o primeiro |
| Modo TV automático | abrir `/d/<uid>` acrescenta ao fim do link o que faltar entre `kiosk`, `_dash.hideTimePicker` (seletor de tempo e de atualização), `_dash.hideVariables` e `_dash.hideLinks`, sem mexer no resto do link. `PROXY_N_OCULTAR` muda a lista (`nada` = só kiosk); `PROXY_N_KIOSK=0` desliga |
| Sem logo | o rodapé "Powered by Grafana" do kiosk some (CSS injetado na página; no Grafana livre não há opção para tirá-lo). `PROXY_N_SEM_LOGO=0` mantém |
| Autofit | `&autofitpanels` no link faz todos os painéis caberem na tela; `PROXY_N_AUTOFIT=1` liga para todos (bom para dashboards feitos para uma tela só) |
| Link com dois `?` | ao salvar, o segundo `?` vira `&` (ex.: `...&refresh=auto?kiosk` → `...&refresh=auto&kiosk`) |
| Grafana fora do ar | a área mostra "Grafana indisponível no momento" e tenta de novo a cada 30 s, sozinha |
| Cache | arquivos estáticos (`/public/…`, nomes com hash) ficam na memória do proxy (`PROXY_CACHE_MB`, padrão 64): a 2ª TV em diante não busca no Grafana |
| Saúde | o proxy consulta `/api/health` do destino a cada 30 s; `GET /api/proxies` devolve online, latência, último erro e contadores (requisições, erros, bloqueados, acertos de cache) |

### Quem pode usar

O proxy alcança sistemas internos: só atende as redes de `PROXY_PERMITIR` (padrão: redes privadas). Atrás do proxy reverso vale o **IP real do cliente**: o `X-Forwarded-For` é lido da direita para a esquerda, pulando só os proxies de `PROXY_CONFIAR` (padrão: redes privadas); forjar um IP interno no início do cabeçalho não adianta. Para TVs fora da rede interna, use `PROXY_PERMITIR=0.0.0.0/0,::/0` **com** token Viewer e `PROXY_N_DASHBOARDS`: quem alcança o endereço vê só aqueles dashboards, em modo leitura.

### Grafana só na rede interna (ex.: atrás de um NPM interno)

O proxy tem de rodar **onde o Grafana é alcançável**. Se o Grafana só existe na rede das TVs, suba o GTI-UIT num servidor Docker **dessa rede**; um painel na internet nunca chega a um IP interno.

```sh
PROXY_1_DESTINO=http://10.10.0.25:3000              # container do Grafana (ou o endereço do NPM interno)
PROXY_1_TIPO=grafana
PROXY_1_ENDERECOS=https://grafana.interno.gov.br    # o que as pessoas usam (root_url do Grafana)
PROXY_1_TOKEN_ARQUIVO=/run/segredos/grafana-tv.token
PROXY_1_HOST=grafana-tv.interno.gov.br              # com https: host no NPM interno -> servidor:3100
# ou, sem NPM e em http:  PROXY_1_PORTA=3001
```

- Redirecionamentos do Grafana para o `root_url` (endereço do NPM) voltam para o proxy.
- Painel e proxy no **mesmo esquema**: painel em https exige o proxy em https (host no NPM interno com o mesmo tipo de certificado do Grafana); painel em http, proxy por porta em http.
- Sem `PROXY_N_TOKEN_*` cada TV faz o login uma vez dentro da área (o cookie passa a ser do mesmo site e fica salvo); com token, nenhuma TV faz login.

### Outros sistemas e detalhes

- `PROXY_N_TIPO=generico` (padrão para destinos sem "grafana" no nome): repassa tudo, retira `X-Frame-Options`/`frame-ancestors`, ajusta cookies (`Domain`, `Secure`, `SameSite`) e redirecionamentos, repassa WebSocket; sem guarda de leitura.
- Certificado do destino por CA interna ou ICP-Brasil: `PROXY_CA=/certs/ca.pem`. `PROXY_INSEGURO=1` só para teste.

## API

| Rota | O que faz |
|---|---|
| `GET /api/info` | `{"versao": "<hash>", "proxies": [{"destino", "porta", "publico", "login"}], "salasEmDisco": true}`: versão do código e proxies configurados (sem token) |
| `GET /health` | `{"ok": true, "versao": "<hash>"}` |
| `GET /tv` | a mesma página; o link da TV é `/tv#<sala>` |
| `GET /api/proxies` | saúde e contadores de cada proxy (online, latência, último erro, requisições, erros, bloqueados, cache) — nunca o token |
| `GET /api/sala/<id>` | SSE: entrega o blob cifrado atual da sala e cada alteração |
| `PUT /api/sala/<id>` | grava o blob cifrado (até 1 MB) e repassa para quem está ouvindo |
| `GET /api/sala/<id>/versoes` | blobs cifrados da versão atual e das 20 anteriores (o navegador decifra e restaura) |
| `PUT` / `GET /api/pin/<id>` | convite do PIN (blob cifrado, vale 5 min) |

Não há API de configuração em texto claro nem de mídia. As rotas de sala só aceitam blobs cifrados (`<iv>.<dados>` em base64url) e os guardam em `/dados/salas/<id>.json` (sem pasta gravável, só em memória).

## Contas: painéis guardados no servidor (opcional)

O painel continua aberto: sem entrar, tudo fica só no navegador, como antes. Quem quiser clica em **Entrar** (ou **Criar conta** na mesma janela) e passa a guardar no servidor:

- **Vários painéis com nome** ("TV Sala NOC", "TV Recepção"). Em qualquer TV: **Entrar → Abrir** o painel. Com um painel aberto, cada **Salvar** vai para o servidor e chega na hora às outras TVs que usam o mesmo painel (inclusive às que estão exibindo). As últimas 20 versões ficam guardadas.
- **Imagens e vídeos da conta**: conectado, o que é enviado em **Mídia** vai para o servidor e aparece em qualquer TV em que a pessoa entrar (vídeo com avanço por faixa, `Range`).
- **A TV fica conectada** por 180 dias; **Sair** encerra a sessão, e **Alterar senha** desconecta as outras TVs da conta.

| Segurança | Como |
|---|---|
| Senha | `scrypt` com sal próprio por usuário; comparação em tempo constante; o tempo de resposta não revela se o usuário existe |
| Sessão | token aleatório guardado no servidor só como hash; cookie `HttpOnly`, `SameSite=Lax` e `Secure` em https |
| CSRF | toda escrita exige o cabeçalho `X-GTI: 1` (outro site não consegue enviar) |
| Força bruta | 8 erros por usuário e 20 por IP em 15 min → espera; no máximo 5 contas novas por IP por hora |
| Cadastro aberto | teto de contas (`CONTAS_MAX`, 500), 50 painéis por usuário, 512 KB por configuração, mídia por usuário (`CONTAS_MIDIA_MB`, 500) e total do servidor (`CONTAS_MIDIA_TOTAL_MB`, 2048) |
| Isolamento | cada usuário só vê os próprios painéis e mídias; a configuração é validada no servidor pela mesma função do navegador |

Precisa da pasta de dados gravável (`/dados`, uid 1000): sem ela o botão **Entrar** não aparece (`/api/info` → `"contas": false`).

API (todas as escritas com `X-GTI: 1`): `POST /api/conta/registrar|entrar|sair|senha`, `GET /api/conta`, `GET|POST /api/paineis`, `GET|PUT|DELETE /api/paineis/<id>`, `GET /api/paineis/<id>/eventos` (SSE) e `/versoes`, `GET /api/midia`, `GET|PUT|DELETE /api/midia/<nome>`.

## Sincronizar TVs (salas)

> **Painel aberto em http (ex.: `http://<ip>:8080`):** o navegador só oferece a criptografia nativa (Web Crypto) em página segura (https ou `localhost`). Sem ela, o painel carrega `cripto.js` (AES-256-GCM e PBKDF2-SHA256 da biblioteca auditada [noble](https://paulmillr.com/noble), MIT) e cifra exatamente igual: TV em http e navegador em https usam a mesma sala. O PIN leva alguns segundos para ser calculado nesse modo (é proposital: torna caro adivinhá-lo).

Clique em **Sincronizar** → **Criar sala com a configuração atual**. Para levar a sala a outro navegador, há dois jeitos:

- **Link da TV** (`https://seu-painel/tv#…`): abra em qualquer navegador. Ele entra na sala e já começa a exibição. Bom para deixar salvo na TV.
- **PIN de 6 dígitos:** clique em **Gerar PIN** e digite o número em **Sincronizar → Entrar na sala** no outro navegador. Vale 5 minutos.

Quem entra recebe a configuração da sala. Depois disso, cada **Salvar** num navegador chega aos outros em menos de 1 segundo. O modo (configuração ou exibição) continua próprio de cada tela. Se dois navegadores salvarem ao mesmo tempo, fica o último. Imagens e vídeos enviados (`midia/…`) não vão junto, porque o arquivo fica no navegador de quem enviou: envie o mesmo arquivo em cada TV ou use um link http.

**Como fica a privacidade (zero-knowledge):**

- Cada sala tem um id aleatório, que é o endereço no servidor, e uma chave AES-256 aleatória, que nunca sai do navegador. No link, a chave vai depois do `#`, e o navegador nunca envia essa parte ao servidor.
- A configuração é cifrada com AES-256-GCM (Web Crypto) antes de sair. O servidor recusa texto claro, guarda o blob de cada sala (e as 20 versões anteriores, também cifradas) em disco e o repassa por SSE. Não há banco de dados nem arquivo.
- Reiniciar o container apaga as salas. Os navegadores continuam com a configuração e mandam de novo no próximo **Salvar**. Salas sem ninguém conectado somem depois de 30 dias. Limites: 1 MB por sala, 24 MB no total e 50 conexões por sala.
- O PIN não é a chave da sala, de propósito. Com 6 dígitos há só 1 milhão de combinações, e quem tem os blobs poderia testar todas. Por isso o PIN só abre um convite que vale 5 minutos: o PBKDF2-SHA256 do PIN, com 600 mil iterações, gera o endereço e a chave AES desse convite, e o convite contém a sala. Um terceiro precisaria acertar o PIN dentro desses 5 minutos, e cada tentativa custa o PBKDF2.
- Limite conhecido: quem controla o servidor e grava o convite durante esses 5 minutos pode descobrir o PIN por força bruta e, com isso, a sala. Se o servidor não for seu, use o link da TV: com ele a chave nunca passa pelo servidor.
- **Sair da sala** desliga a sincronização. A configuração continua no navegador.

**Protocolo (para quem for mexer no código):**

```text
Navegador A                          Servidor (/dados, cifrado)         Navegador B / TV
-----------                          ------------------                 ----------------
novaSala() -> id + chave (local)
cifrar(chave, config) ---PUT /api/sala/<id>--> guarda o blob
                                     <--GET /api/sala/<id> (SSE)------- abre o link /tv#<id>.<chave>
                                     --- data: <blob> ----------------> decifrar(chave) -> aplica
Gerar PIN: PBKDF2(PIN) -> idPin + chavePin
cifrar(chavePin, {sala}) --PUT /api/pin/<idPin>--> convite (5 min)
                                     <--GET /api/pin/<idPin>----------- PBKDF2(PIN digitado)
                                     --- {blob} ----------------------> decifra o convite -> entra na sala
```

- `public/util.js`: funções puras de criptografia (`novaSala`, `cifrar`, `decifrar`, `novoPin`, `chavesDoPin`). São testadas no Node pelo `test.js`.
- `public/index.html`: bloco "sala de sincronizacao". Ele cuida de enviar ao salvar, de ouvir por SSE e da janela **Sincronizar**.
- `server.js`: bloco "salas de sincronizacao". Contém `rotaSala`, os limites, o TTL e o *keep-alive* do SSE a cada 25 s, que evita que o proxy ou o Cloudflare fechem a conexão.
- Atrás de um proxy reverso, deixe o *buffering* desligado para `/api/sala/` (no nginx, `proxy_buffering off`). O servidor já manda `X-Accel-Buffering: no`.

## Sites que aparecem em branco

Sites que mandam `X-Frame-Options` ou a CSP `frame-ancestors` não abrem dentro de outra página. Duas saídas: liberar no próprio sistema (tabela abaixo) ou passar o sistema pelo [Proxy de dashboards](#proxy-de-dashboards), que retira esses cabeçalhos sem mexer no sistema.

| Sistema | Como liberar |
|---|---|
| Grafana | `GF_SECURITY_ALLOW_EMBEDDING=true`. Para dispensar o login, use um usuário só leitura para a TV ou dashboards públicos |
| Zabbix | Administração → Geral → Outros → "Usar X-Frame-Options": coloque a origem do painel ou desligue |
| GLPI e outros | cabeçalho `X-Frame-Options` / `Content-Security-Policy` no servidor web (nginx/Apache) |

Para conferir um site: `curl -sI http://site | grep -i -E "x-frame|frame-ancestors"`.

## Confiabilidade na TV

| Situação | O que o painel faz |
|---|---|
| Deploy de versão nova | a cada 5 min a TV compara `versao` (hash do código) em `/api/info`; exibindo, recarrega sozinha e volta a exibir; na configuração, só avisa (não perde edição) |
| PC ou notebook como TV | pede ao navegador para manter a tela acesa durante a exibição (Screen Wake Lock), e pede de novo quando a aba volta |
| Queda de rede | quando o navegador volta a ficar online, as áreas recarregam (a página que deu erro na queda não fica presa) |
| Área com um item só | recarrega a cada 6 h (memória acumulada do dashboard, sessão presa) |
| Servidor do painel fora do ar | service worker (`sw.js`, só em https) guarda a página: a TV abre e exibe mesmo assim; rede primeiro, cópia só se a rede falhar ou demorar 4 s |
| `docker stop` / atualização | o servidor fecha as conexões e sai na hora; as TVs reconectam sozinhas à sala |

O servidor carrega os arquivos da página na memória já comprimidos (gzip) e responde `304` quando nada mudou (`ETag`); os scripts com `?v=<versão>` ficam no cache do navegador para sempre e mudam de endereço a cada versão.

## Segurança

O servidor não guarda nada legível de quem usa: cada navegador tem os seus próprios links, imagens e vídeos, e ninguém vê os dados de outra pessoa; as salas ficam em disco só cifradas. Sem proxies configurados, o painel pode ficar aberto na internet sem login. **Com proxies, não exponha as portas deles na internet**: elas dão acesso aos sistemas internos (veja `PROXY_PERMITIR`). Quem tem acesso ao computador/TV vê o que está cadastrado nele. Numa sala de sincronização, o link da TV e o PIN dão acesso à configuração da sala: trate-os como senha. O PIN aceita no máximo 30 tentativas por IP a cada 5 minutos (atrás de proxy reverso, vale o IP informado em `X-Forwarded-For`). As páginas saem com `X-Content-Type-Options`, `Referrer-Policy` e CSP `frame-ancestors 'self'` (o painel não pode ser embutido por outro site).

## Exibição: tamanho das áreas, login e atualizar

- **Tamanho das áreas:** com o mouse em movimento aparecem as divisórias entre as áreas; arraste para aumentar ou diminuir (fica salvo). Duplo clique volta ao padrão.
- **Barra e progresso:** só aparecem com o mouse em movimento; a troca acontece sozinha no tempo definido, sem aviso na tela.
- **Navegar / fazer login num painel:** clique na área (com o mouse parado há um tempo, o 1º clique seleciona a área e o seguinte já cai no campo) e use normalmente. A rotação daquela área pausa enquanto você usa; o selo amarelo "⏸ Em uso" volta à rotação (sozinha após 5 min).
- **Botões de cada área** (na barra de baixo): ↻ atualiza a área; ↗ abre o link numa aba nova. Use a aba nova para fazer login quando o sistema não deixa entrar dentro do iframe; depois de logado, atualize a área.
- Login dentro do iframe depende do sistema: Grafana precisa de `allow_embedding = true` (e `cookie_samesite = none` + HTTPS se o painel estiver em outro domínio); Zabbix precisa liberar o X-Frame-Options em *Administração → Geral → Outros*. Pelo [Proxy de dashboards](#proxy-de-dashboards) nada disso é necessário.

## Dashboards da rede local pelo domínio https

Aberto por um endereço **https** (ex.: Cloudflare Tunnel), o navegador bloqueia dentro dele links **http** e IPs da rede local (Grafana em `http://172.25…`). A área mostra o aviso. Para liberar, no navegador da TV ou do PC, uma vez por site:

**Chrome/Edge:** cadeado ao lado do endereço → Configurações do site → **Conteúdo não seguro: Permitir** e **Acesso à rede local: Permitir** → recarregue.

O navegador precisa estar na mesma rede dos dashboards. Pelo endereço http da rede (`http://IP:porta`) nada disso é necessário, mas a configuração fica guardada por endereço: o que foi cadastrado no domínio não aparece pelo IP (use Importar / Exportar).
