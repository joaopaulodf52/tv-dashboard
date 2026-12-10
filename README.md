# GTI-UIT · Painéis de monitoramento

Tela de NOC para TVs e monitores da Codevasf. A tela é dividida em até 6 áreas, com várias arrumações para cada número (deitada ou em pé), e cada área reveza sozinha entre links cadastrados (Zabbix, Grafana, GLPI...). Cada link tem o seu próprio tempo de exibição.

- **Sem dependências:** o servidor usa só o módulo `http` do Node, e o front-end é um único `public/index.html`.
- **Aberto, sem login obrigatório:** sem entrar, links, configuração (`localStorage`) e imagens/vídeos (IndexedDB) ficam só no navegador de quem cadastrou; outra pessoa, ou outro navegador, abre o painel vazio.
- **Contas (opcional):** quem quiser clica em **Entrar** e guarda no servidor vários painéis com nome e as suas imagens/vídeos. Em qualquer TV: **Entrar → Abrir** o painel. Cada **Salvar** chega na hora às TVs que usam o mesmo painel, com as últimas 20 versões guardadas. Veja [Contas](#contas-painéis-guardados-no-servidor-opcional).
- **Proxy de dashboards (opcional):** sistemas que não abrem dentro do painel (Grafana, Zabbix...) ou que perdem o login no iframe passam por uma porta do próprio painel, que libera o iframe e pode até dispensar o login da TV. Veja [Proxy de dashboards](#proxy-de-dashboards).
- **Retomada automática:** se a última tela foi a de exibição, ao reabrir naquele navegador os links já estão rodando.
- **Feito para ficar ligado:** veja [Confiabilidade na TV](#confiabilidade-na-tv) (atualização sozinha a cada deploy, tela sempre acesa, recuperação de queda de rede, abre mesmo com o servidor fora).
- **Mídia fixa:** o logo da Codevasf já vem na biblioteca de mídia, em todo navegador, e não pode ser apagado.
- **Limpar os dados do navegador** (ou janela anônima) apaga a configuração local: para não perder, guarde-a num painel da sua conta.

## Subir em outro local

Precisa só de Docker com o plugin `compose`.

```sh
git clone https://github.com/joaopaulodf52/tv-dashboard.git
cd tv-dashboard
cp .env.example .env        # opcional: troque PORTA se a 8080 estiver ocupada
docker compose up -d --build
```

Abra `http://IP_DO_SERVIDOR:8080`, ou a porta definida no `.env`.

**Servidor sem acesso à internet ou sem compilar nele:** não há imagem publicada num registry. Gere a imagem numa máquina com Docker e leve o arquivo:

```sh
docker build -t gti-uit:local . && docker save gti-uit:local | gzip > gti-uit.tar.gz   # na máquina com internet
docker load < gti-uit.tar.gz && docker compose up -d                                   # no servidor (sem --build)
```

Para Raspberry Pi (arm64) a partir de um PC amd64: `docker buildx build --platform linux/arm64 -t gti-uit:local --load .`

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
| Backup | copie a pasta `./dados` (contas, painéis com versões e mídia das contas) |
| Restaurar | pare o painel, devolva a pasta `./dados` e suba de novo (`docker compose up -d` acerta o dono, uid 1000) |
| Versões de um painel | `GET /api/paineis/<id>/versoes` (com a sessão da conta) traz as 20 últimas configurações |
| Testar o servidor | `node test.js` (Node 22 ou mais; a imagem usa o Node 26 LTS) |

**Atrás de proxy (nginx, Traefik, NPM):** funciona também num subcaminho, como `location /painel/ { proxy_pass http://painel:3000/; }`, porque a página usa caminhos relativos.

**udocker / podman rootless:** não precisa de volume nem de permissão de gravação. Exemplo com udocker:

```sh
udocker load -i gti-uit.tar          # o arquivo do "docker save" acima, descompactado
udocker create --name=gti-uit gti-uit:local
nohup udocker run -e PORT=8080 gti-uit > gti-uit.log 2>&1 &
```

O udocker não mapeia portas: o servidor escuta direto na porta do `PORT`.

## Uso

Manual para quem usa (passo a passo, login nos dashboards, problemas comuns): `/manual.html`, também no botão **Manual** do topo.

1. **Configuração:**
   - escolha o layout: na horizontal, 1 área, 2 lado a lado, 1 grande + 2 empilhadas ou 2×2; na vertical (TV ou monitor em pé), 1, 2 ou 3 áreas uma sobre a outra;
   - em cada área, adicione links com nome (opcional), URL e tempo na tela (mínimo 5 s; aceita `30s`, `5m`, `1h30m` ou `1:30`), e reordene com ↑ ↓ ou arrastando pela alça ⋮⋮ (também leva o item a outra área; a alça do cabeçalho troca o conteúdo de duas áreas; o arrasto salva sozinho);
   - **Salvar** grava neste navegador;
   - **Iniciar exibição** grava e abre o modo kiosk.
2. **Exibição:** mova o mouse para ver, em cada área, o nome, a URL e o progresso até a troca, além dos botões de tela cheia (tecla **F**) e de configuração (tecla **Esc**). Com o mouse parado, tudo some e o cursor também.

## Enquadramento (dashboards inteiros em 2, 3 ou 4 áreas)

Numa área pequena, um dashboard responsivo se reorganiza, aperta e corta. Para evitar isso, o painel desenha cada página numa **tela virtual do tamanho de uma TV inteira** e reduz para caber na área. É como ter 4 TVs em tela cheia lado a lado.

| Opção (tela de configuração → Enquadramento) | Efeito |
|---|---|
| **Tela da TV** (padrão) | a tela virtual tem o tamanho da própria TV ou janela. Numa grade 2×2, cada dashboard aparece exatamente como em tela cheia, em 50% |
| **HD / Full HD / QHD / 4K** | força 1280×720, 1920×1080, 2560×1440 ou 3840×2160. Com 4K o dashboard mostra mais conteúdo, com letra menor. Use Full HD para os dashboards ficarem iguais em TVs diferentes |
| **Full HD em pé / 4K em pé** | 1080×1920 ou 2160×3840; só nos layouts verticais |
| **Vertical, 2 ou 3 áreas, Tela da TV** | a tela virtual é a própria área (mais larga que alta), sem faixas; com Full HD, o dashboard aparece como numa TV deitada, reduzido |
| **Preencher** (padrão) | a página abre no formato da própria área e se reorganiza: ocupa tudo, sem faixas nem distorção |
| **Conter** | mantém a proporção, sem cortar. Pode sobrar uma faixa preta (ex.: área alta do layout de 3) |
| **Esticar** | preenche a área toda, com uma pequena distorção quando a proporção é diferente |

## Zoom e digitação (login) dentro das áreas

- **Zoom fixo por item:** o campo **Zoom** de cada item (25% a 400%) aumenta ou diminui só aquela página, imagem ou vídeo, e fica salvo, então a TV já abre assim. Na página, 125% equivale ao Ctrl + do navegador, só que apenas naquela área.
- **Zoom na hora:** clique dentro da área e use **Ctrl +**, **Ctrl −** ou **Ctrl 0**. É o zoom do próprio navegador e não fica salvo.
- **Digitar, por exemplo para fazer login:** clique dentro da área e digite normalmente.
  - Enquanto o foco estiver nela, a área **pausa a rotação**, mostra a faixa "Em uso: rotação pausada" e ganha borda âmbar, para a página não trocar no meio do login. As outras áreas continuam girando.
  - Clique no selo amarelo "⏸ Em uso" (ou fora da área) para retomar a rotação. Depois de 5 min parada, ela retoma sozinha (30 min com a Interação ligada: quem usa WhatsApp ou Outlook não é tirado do site).

## Imagens e vídeos

Clique em **Mídia** no topo, ou no botão ao lado do link de um item, e arraste os arquivos, ou use **Escolher arquivos**. Os arquivos não saem da máquina: ficam guardados no navegador.

- **Formatos:** PNG, JPG, GIF, WEBP, SVG e AVIF; vídeos MP4, WEBM, OGV e MOV (o MOV depende do codec).
- **Armazenamento:** IndexedDB do navegador. O limite é o espaço livre do disco que o navegador libera (normalmente vários GB); o painel pede ao navegador para não apagar esses arquivos sozinho.
- **Ao escolher um vídeo**, o "Tempo na tela" vira a duração dele. Vídeos tocam sem som, em loop e do começo a cada vez.
- **Links diretos:** um link para uma imagem ou vídeo (`https://…/banner.png`) também funciona.
- **Apagar:** o ícone de lixeira, com dois cliques, apaga do navegador. Mídia em uso por algum item aparece marcada como "em uso".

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
| Cache | arquivos estáticos (`/public/…`, nomes com hash) ficam na memória do proxy (`PROXY_CACHE_MB`, padrão 32; só guarda arquivos de até 1/8 desse valor): a 2ª TV em diante não busca no Grafana |
| Saúde | o proxy consulta `/api/health` do destino a cada 30 s; `GET /api/proxies` devolve online, latência, último erro e contadores (requisições, erros, bloqueados, acertos de cache) |

### Quem pode usar

O proxy alcança sistemas internos: só atende as redes de `PROXY_PERMITIR` (padrão: redes privadas). Atrás do proxy reverso vale o **IP real do cliente**: o `X-Forwarded-For` é lido da direita para a esquerda, pulando só os proxies de `PROXY_CONFIAR` (padrão: a própria máquina e as redes do container, onde fica o proxy reverso, menos o gateway de cada rede, que é o host repassando a porta publicada); forjar um IP interno no início do cabeçalho não adianta. Para TVs fora da rede interna, use `PROXY_PERMITIR=0.0.0.0/0,::/0` **com** token Viewer e `PROXY_N_DASHBOARDS`: quem alcança o endereço vê só aqueles dashboards, em modo leitura.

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

### Proxies dos usuários (configurados no painel)

Além dos proxies do `.env` (do administrador, iguais para todos), cada conta **autorizada** pode criar os seus pela tela, na janela **Sua conta → Proxies de dashboards**: nome, endereço do sistema, tipo (Grafana ou outro), token de leitura, dashboards liberados, outros endereços do mesmo sistema e modo TV. Só as TVs conectadas à conta do dono usam esses proxies; nos itens, cadastra-se o link normal do sistema.

**Administrador (`.env`):**

| Variável | Exemplo | Para quê |
|---|---|---|
| `PROXY_USUARIOS_URL` | `https://{nome}.tv.exemplo.gov.br` | endereço de cada proxy. Precisa de DNS curinga `*.tv.exemplo.gov.br` apontando para o painel e, no proxy reverso, um host curinga com certificado curinga → `tv-painel:3100` (`PROXY_PORTA`) |
| `PROXY_USUARIOS_DESTINOS` | `10.10.0.25,10.20.0.0/16,*.exemplo.gov.br` | **únicos** destinos que os usuários podem usar (IPs, redes, nomes; `*.` vale para subdomínios). Vazio = recurso desligado |
| `CONTAS_ADMIN` | `joao.silva,maria` | administradores: na janela **Administração** marcam quais contas podem criar proxies (administrador sempre pode), criam e apagam contas e geram senha nova |

**Segurança:**

- **Destino:** só o que está em `PROXY_USUARIOS_DESTINOS`. Loopback, `0.0.0.0`, link-local (inclui `169.254.169.254`, metadados de nuvem) e multicast nunca. A lista é conferida no cadastro **e na resolução DNS de cada conexão**: um nome liberado que passe a apontar para outro lugar é recusado (`EDESTINO`).
- **Acesso:** cada proxy tem uma chave secreta (192 bits). O painel abre o proxy por `/__gti/entrar?k=<chave>`, que grava a chave em cookie `HttpOnly` do endereço do proxy e volta ao caminho pedido (sem redirecionamento para fora). Sem a chave: 403. **Gerar nova chave** corta as TVs e links antigos; as TVs da conta recebem a nova em até 1 minuto.
- **Grafana:** a mesma guarda somente leitura dos proxies do `.env` (só o que um dashboard em kiosk usa) e a lista de dashboards do usuário. O token fica só no servidor (`dados/contas/<id>/proxies.json`) e nunca volta para o navegador.
- **Autorização:** retirar a autorização desliga os proxies da conta na hora (ficam guardados). Se o administrador tirar um IP de `PROXY_USUARIOS_DESTINOS`, os proxies que apontam para ele ficam desligados ao reiniciar ("destino fora da lista do administrador"). No máximo 10 proxies por conta; o nome é único entre todos e alguns são reservados (`painel`, `www`, `api`, `admin`…).

**http ou https:** a chave vai em cookie carregado dentro do iframe do painel.

- **Proxies em https:** o cookie vai como `SameSite=None; Secure; Partitioned` e funciona com o painel em qualquer endereço.
- **Proxies em http:** o navegador só aceita o cookie se o painel estiver **no mesmo site**. Abra o painel por `http://painel.tv.exemplo.gov.br:<porta>` (o nome `painel` é reservado para isso), e não pelo IP. O painel avisa quando isso não acontece.

## API

| Rota | O que faz |
|---|---|
| `GET /api/info` | `{"versao": "<hash>", "proxies": [{"destino", "porta", "publico", "login"}], "contas": true}`: versão do código, proxies configurados (sem token) e se as contas estão ligadas |
| `GET /health` | `{"ok": true, "versao": "<hash>"}` |
| `GET /tv` | a mesma página (endereço antigo das TVs, continua funcionando) |
| `GET /api/conta/proxies`, `POST`, `PUT`/`DELETE /api/conta/proxies/<id>` | proxies da conta (escrita só para contas autorizadas; o token nunca é devolvido) |
| `GET /api/admin/usuarios`, `PUT /api/admin/usuarios/<login>` | administração: `{"podeProxy": true}` |
| `GET /api/proxies` | saúde e contadores de cada proxy (online, latência, último erro, requisições, erros, bloqueados, cache) — nunca o token |

As rotas das contas estão em [Contas](#contas-painéis-guardados-no-servidor-opcional).

## Contas: painéis guardados no servidor (opcional)

O painel continua aberto: sem entrar, tudo fica só no navegador, como antes. Quem quiser clica em **Entrar** (ou **Criar conta** na mesma janela) e passa a guardar no servidor:

- **Vários painéis com nome** ("TV Sala NOC", "TV Recepção"). Em qualquer TV: **Entrar → Abrir** o painel. Com um painel aberto, cada **Salvar** vai para o servidor e chega na hora às outras TVs que usam o mesmo painel (inclusive às que estão exibindo). Além do aviso instantâneo (SSE), cada TV confere a versão do painel a cada minuto e aplica se mudou: cobre conexão cortada por proxy ou firewall, sem desfazer edição local ainda não salva. As últimas 20 versões ficam guardadas.
- **Imagens e vídeos da conta**: conectado, o que é enviado em **Mídia** vai para o servidor e aparece em qualquer TV em que a pessoa entrar (vídeo com avanço por faixa, `Range`).
- **A TV fica conectada** por 180 dias; **Sair** encerra a sessão, e **Alterar senha** desconecta as outras TVs da conta.
- **Servidor fora quando a TV liga** (queda de energia): a TV abre pela cópia local, segue com o último painel e confere o servidor a cada minuto; quando ele volta, a exibição recomeça sozinha com conta, painel e proxies.

**Administrador inicial:** na primeira subida sem nenhum administrador, o servidor cria a conta `admin` (ou `CONTAS_ADMIN_INICIAL`) com uma senha aleatória **temporária**, gravada só em `dados/contas/admin-inicial.txt` (modo 600; o log mostra o caminho, não a senha). Ao entrar, a troca da senha é obrigatória: até lá a conta não abre painéis, mídia nem administração. Depois da troca o arquivo é apagado. Uma conta já existente com o nome `admin` nunca é promovida (usa outro nome).

```sh
cat dados/contas/admin-inicial.txt        # no servidor, antes do primeiro acesso
```

**Quem cria contas:** o cadastro começa **fechado**. O administrador abre ou fecha na janela **Administração** (chave "Permitir que novas pessoas criem conta"), e a escolha fica guardada em `dados/contas/config.json`. `CONTAS_CADASTRO=aberto` só muda o valor inicial. Com o cadastro aberto, qualquer pessoa que abrir o painel cria conta e guarda mídia no servidor: num painel exposto na internet, deixe fechado. Os logins de `CONTAS_ADMIN` são reservados: só o administrador cria a conta deles (senão quem se cadastrasse primeiro com o nome viraria administrador).

Na janela **Administração** (só administradores): abrir/fechar o cadastro, criar conta, **Nova senha** (senha temporária para quem esqueceu; desconecta as TVs da conta), **apagar conta** (com painéis, mídia e proxies) e autorizar proxies. A senha temporária aparece uma vez para o administrador repassar, e a pessoa é lembrada de trocá-la ao entrar.

| Segurança | Como |
|---|---|
| Senha | `scrypt` com sal próprio por usuário; comparação em tempo constante; o tempo de resposta não revela se o usuário existe |
| Sessão | token aleatório guardado no servidor só como hash; cookie `HttpOnly`, `SameSite=Lax` e `Secure` em https |
| CSRF | toda escrita exige o cabeçalho `X-GTI: 1` (outro site não consegue enviar) |
| Força bruta | 8 tentativas por usuário e 20 por IP em 15 min → espera (a tentativa conta antes de conferir a senha: pedidos simultâneos não passam do limite); no máximo 5 contas novas por IP por hora |
| Senha temporária | administrador inicial, conta criada ou senha redefinida pelo administrador: só troca a senha até trocar |
| Arquivos | `dados/contas` só do dono (pasta 700, arquivos 600): hash das senhas, sessões e tokens do Grafana não ficam legíveis a outros usuários do host |
| Página | CSP com o hash dos scripts inline (texto injetado não executa), `X-Frame-Options`, `Cross-Origin-Opener-Policy`; HSTS quando o proxy reverso avisa https |
| Conexões | pedido precisa chegar inteiro em 30 s (só o envio de mídia autenticado tem 30 min); no máximo 60 telas (SSE) por conta |
| Cadastro | fechado por padrão: contas só pelo administrador. Aberto: teto de contas (`CONTAS_MAX`, 500), 50 painéis por usuário, 512 KB por configuração, mídia por usuário (`CONTAS_MIDIA_MB`, 500) e total do servidor (`CONTAS_MIDIA_TOTAL_MB`, 2048) |
| Isolamento | cada usuário só vê os próprios painéis e mídias; a configuração é validada no servidor pela mesma função do navegador |

Precisa da pasta de dados gravável (`/dados`, uid 1000): sem ela o botão **Entrar** aparece apagado e, ao clicar, explica o motivo (`/api/info` → `"contas": false`). Com o `docker-compose.yml` do repositório isso se resolve sozinho: o serviço `dados-permissao` passa a pasta para o uid 1000 a cada `docker compose up -d` (e ajusta o rótulo do SELinux com `:z`). Em outra instalação: `chown -R 1000:1000 dados` e reinicie o painel.

Atrás de um proxy reverso, deixe o *buffering* desligado para `/api/paineis/` (no nginx, `proxy_buffering off`); o servidor já manda `X-Accel-Buffering: no` e um *keep-alive* a cada 25 s.

API (todas as escritas com `X-GTI: 1`): `POST /api/conta/registrar|entrar|sair|senha`, `GET /api/conta`, administração `GET|POST /api/admin/usuarios` e `PUT|DELETE /api/admin/usuarios/<login>` (`{podeProxy}` ou `{novaSenha: true}`), `GET|POST /api/paineis`, `GET|PUT|DELETE /api/paineis/<id>`, `GET /api/paineis/<id>/eventos` (SSE) e `/versoes`, `GET /api/midia`, `GET|PUT|DELETE /api/midia/<nome>`.

## Sites que aparecem em branco

Sites que mandam `X-Frame-Options` ou a CSP `frame-ancestors` não abrem dentro de outra página. Duas saídas: liberar no próprio sistema (tabela abaixo) ou passar o sistema pelo [Proxy de dashboards](#proxy-de-dashboards), que retira esses cabeçalhos sem mexer no sistema.

| Sistema | Como liberar |
|---|---|
| Grafana | `GF_SECURITY_ALLOW_EMBEDDING=true`. Para dispensar o login, use um usuário só leitura para a TV ou dashboards públicos |
| Zabbix | Administração → Geral → Outros → "Usar X-Frame-Options": coloque a origem do painel ou desligue |
| GLPI e outros | cabeçalho `X-Frame-Options` / `Content-Security-Policy` no servidor web (nginx/Apache) |

Para conferir um site: `curl -sI http://site | grep -i -E "x-frame|frame-ancestors"`.

### Sites de terceiros (WhatsApp Web, Outlook, Google…): extensão Interação

Esses não se liberam no sistema nem pelo proxy (bloqueiam login por intermediário, e as sessões passariam pelo servidor). A extensão `complemento/` (Chrome/Edge, Manifest V3), baixada pelo botão **Extensão** do painel (`/complemento.zip`; a versão sai em `/api/info` → `extensao`), faz isso no navegador da TV, só quando a pessoa liga a **Interação** (botão ✋ da exibição ou ícone da extensão):

- regra de sessão do `declarativeNetRequest` por aba (`tabIds`, `resourceTypes: ["sub_frame"]`) que remove `X-Frame-Options` e `Content-Security-Policy` das páginas dentro das áreas; selo **ON** no ícone; recarregar, sair do painel para outro endereço ou fechar a aba desliga;
- cookies de terceiros: enquanto alguma aba do painel está ligada, `chrome.contentSettings.cookies` libera os cookies dos sites dentro do endereço do painel (`secondaryPattern` = origem do painel), como o "Cookies de terceiros: Permitir" do cadeado; a exceção é refeita a cada troca e apagada quando nenhuma aba está ligada e ao reiniciar o navegador. Política da empresa que bloqueia cookies de terceiros pode prevalecer;
- a ponte (`pagina.js`) é registrada por `chrome.scripting` só nos endereços das opções; a página fala com ela por eventos no `document`; um iframe ou outro site não liga;
- o download do painel (`/complemento.zip?painel=<origem>`) leva `painel.json` com o endereço do painel, só se o host for o mesmo do pedido: a extensão instalada já sabe onde agir. Ao instalar ou atualizar, ela recarrega as abas do painel (na atualização a ponte antiga fica órfã);
- recarga da tela inteira (deploy, painel alterado em outra TV, proxies da conta) espera a área em uso (foco num iframe) ser solta, no máximo 30 min;
- recargas automáticas da TV religam a Interação de quem ligou naquela aba (`sessionStorage`); aba nova começa desligada;
- nenhum dado de login passa pelo servidor nem fica guardado nele: dito na janela de download, nas opções e no manual;
- ligar a Interação com a extensão mais velha que a servida avisa para atualizar;
- fora da loja do Chrome, só "Carregar sem compactação" (Modo do desenvolvedor). Teste no Chromium headless: `sh teste-navegador/roda.sh` (sem rede externa, com cookies de terceiros bloqueados).

## Confiabilidade na TV

| Situação | O que o painel faz |
|---|---|
| Deploy de versão nova | a cada 5 min a TV compara `versao` (hash do código) em `/api/info`; exibindo, recarrega sozinha e volta a exibir; na configuração, só avisa (não perde edição) |
| PC ou notebook como TV | pede ao navegador para manter a tela acesa durante a exibição (Screen Wake Lock), e pede de novo quando a aba volta |
| Queda de rede | quando o navegador volta a ficar online, as áreas recarregam (a página que deu erro na queda não fica presa) |
| Área com um item só | recarrega a cada 6 h (memória acumulada do dashboard, sessão presa) |
| Servidor do painel fora do ar | service worker (`sw.js`, só em https) guarda a página: a TV abre e exibe mesmo assim; rede primeiro, cópia só se a rede falhar ou demorar 4 s |
| `docker stop` / atualização | o servidor fecha as conexões e sai na hora; as TVs reconectam sozinhas ao painel da conta |

O servidor carrega os arquivos da página na memória já comprimidos (gzip) e responde `304` quando nada mudou (`ETag`); os scripts com `?v=<versão>` ficam no cache do navegador para sempre e mudam de endereço a cada versão.

## Segurança

Sem conta, o servidor não guarda nada de quem usa: cada navegador tem os seus próprios links, imagens e vídeos. Com conta, cada usuário só vê os próprios painéis e mídias (senha com `scrypt`, sessão em cookie `HttpOnly`; detalhes em [Contas](#contas-painéis-guardados-no-servidor-opcional)). Sem proxies configurados, o painel pode ficar aberto na internet. **Com proxies, não exponha as portas deles na internet**: elas dão acesso aos sistemas internos (veja `PROXY_PERMITIR`). Quem tem acesso ao computador/TV vê o que está cadastrado nele. Login e cadastro têm limite de tentativas por IP (atrás de proxy reverso, vale o IP informado em `X-Forwarded-For` pelos proxies confiáveis). Numa TV de uso público, use **Sair** ao terminar. As páginas saem com `X-Content-Type-Options`, `Referrer-Policy` e CSP `frame-ancestors 'self'` (o painel não pode ser embutido por outro site).

## Exibição: tamanho das áreas, login e atualizar

- **Tamanho das áreas:** com o mouse em movimento aparecem as divisórias entre as áreas; arraste para aumentar ou diminuir (fica salvo). Duplo clique volta ao padrão.
- **Barra e progresso:** só aparecem com o mouse em movimento; a troca acontece sozinha no tempo definido, sem aviso na tela.
- **Navegar / fazer login num painel:** clique na área (com o mouse parado há um tempo, o 1º clique seleciona a área e o seguinte já cai no campo) e use normalmente. A rotação daquela área pausa enquanto você usa; o selo amarelo "⏸ Em uso" volta à rotação (sozinha após 5 min; 30 min com a Interação ligada).
- **Botões de cada área** (na barra de baixo): ↻ atualiza a área; ↗ abre o link numa aba nova. Use a aba nova para fazer login quando o sistema não deixa entrar dentro do iframe; depois de logado, atualize a área.
- Login dentro do iframe depende do sistema: Grafana precisa de `allow_embedding = true` (e `cookie_samesite = none` + HTTPS se o painel estiver em outro domínio); Zabbix precisa liberar o X-Frame-Options em *Administração → Geral → Outros*. Pelo [Proxy de dashboards](#proxy-de-dashboards) nada disso é necessário.

## Dashboards da rede local pelo domínio https

Aberto por um endereço **https** (ex.: Cloudflare Tunnel), o navegador bloqueia dentro dele links **http** e IPs da rede local (Grafana em `http://172.25…`). A área mostra o aviso. Para liberar, no navegador da TV ou do PC, uma vez por site:

**Chrome/Edge:** cadeado ao lado do endereço → Configurações do site → **Conteúdo não seguro: Permitir** e **Acesso à rede local: Permitir** → recarregue.

O navegador precisa estar na mesma rede dos dashboards. Pelo endereço http da rede (`http://IP:porta`) nada disso é necessário, mas a configuração fica guardada por endereço: o que foi cadastrado só no navegador pelo domínio não aparece pelo IP. Guarde num painel da conta e abra-o pelo outro endereço.
