# Auto-TLS

O HTTP Server do Bootgly pode gerenciar o próprio certificado HTTPS. Passe uma config tipada `AutoTLS` no parâmetro `AutoTLS:` do Configs do servidor e o servidor obtém sozinho um certificado do **Let's Encrypt** (ACME v2, RFC 8555) — sem certbot, sem cron, sem pacote de terceiros:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\AutoTLS;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs as ServerConfigs;

$Server = new HTTP_Server_CLI;
$Server->configure(
   new ServerConfigs(
      host: '0.0.0.0',
      port: 443,
      workers: 8,
      AutoTLS: new AutoTLS(
         domains: ['example.com', 'www.example.com'],
         email: 'admin@example.com'
      ),
      user: 'www-data',
      group: 'www-data'
   )
);
```

Essa é toda a configuração. O mesmo Configs continua aceitando o array raw de contexto SSL (`local_cert` / `local_pk`) no parâmetro `secure:` exatamente como antes — `AutoTLS:` é a alternativa gerenciada, e os dois são mutuamente exclusivos: passar ambos lança `InvalidArgumentException` na construção. Todo scaffold de projeto WPI (e os projetos Web inclusos) carrega um bloco de Auto-TLS comentado no seu `configure()` — defina seu domínio e descomente. O bloco do scaffold vem com `staging: true`: valide o fluxo contra a CA de staging primeiro e depois troque para `false` para o certificado real.

> [!NOTE]
> Na plataforma Web, o `App->configure()` recebe exatamente a mesma instância pelo seu próprio Configs tipado — `new Web\App\Configs(AutoTLS: new AutoTLS(...))` — e monta o Configs do servidor para você.

## O que acontece no primeiro boot

1. **O servidor binda imediatamente** com um certificado self-signed temporário — sem esperar a CA, sem janela de downtime.
2. Um processo **certifier** em background registra a conta ACME, faz o pedido e responde o challenge `HTTP-01` nativamente.
3. O certificado emitido é instalado e **trocado a quente (hot swap)** em todos os workers vivos — novos handshakes TLS apresentam o certificado real, sem restart.
4. Um tick de supervisão no master **renova automaticamente** quando resta 1/3 da validade do certificado por padrão (30 dias em um certificado de 90 dias, 21,3 dias em 64 dias, 15 dias em 45 dias, 2 dias em 6 dias, 8 horas em 1 dia — checado no que vier primeiro entre 12h e o horário devido, protegido por lock), fazendo hot swap de novo no sucesso.

Se a CA estiver inacessível, o servidor continua servindo com o certificado atual e tenta de novo com backoff (60s → 5m → 15m → 1h → 6h). O agendamento (`attempts`, `retry`, `error`) fica persistido em `order.json` dentro do store do certificado: tanto o log de falha quanto qualquer servidor reiniciado durante a espera registram o horário da próxima tentativa (UTC) e o último erro. Para forçar uma nova tentativa imediata após corrigir a falha, apague `order.json`. Falhas de emissão nunca derrubam o servidor.

**O startup é uma barreira.** O servidor só se anuncia como iniciado depois que *todos* os workers bindaram seu socket, ativaram o certificado e o confirmaram. Um worker que não consegue ativar sua credencial recusa tráfego e sai, e o launcher reporta a falha com exit não-zero — você nunca fica com um servidor meio-iniciado escutando em silêncio com a identidade errada.

## Porta 80

A validação `HTTP-01` sempre chega por HTTP puro na porta 80, então o servidor precisa respondê-la. O Auto-TLS cobre os três cenários de deploy:

- **Só o servidor 443 (padrão)** — o master binda a porta 80 antes de derrubar privilégios e mantém um pequeno processo **helper** nela: tokens ACME são respondidos e todo o resto é redirecionado para HTTPS (`308`), como o Caddy faz.
- **Um servidor Bootgly já na porta 80** — faça opt-in explícito apontando-o para o diretório de tokens compartilhado (a rota nunca é reservada implicitamente, então rotas de usuário existentes ou outro cliente ACME continuam funcionando):

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\ACME_Client\Challenges;

Challenges::configure('/caminho/para/projects/<Name>/storage/security/tls/challenges/');
```

  Com isso definido, essa instância responde `/.well-known/acme-challenge/` antes de qualquer middleware ou rota — nada que você configure quebra uma validação.
- **Outro servidor (nginx, etc.) na porta 80** — faça proxy de `/.well-known/acme-challenge/` para este host; o Auto-TLS loga um aviso e segue funcionando através do proxy.

### Atrás de porta mapeada ou proxy TCP (`publicPort`) :version="v1.6.0";

Por padrão, o helper da porta 80 redireciona requisições HTTP puras (`308`) para a porta em que o listener Auto-TLS está escutando. Quando o Bootgly escuta em uma porta interna atrás de mapeamento Docker (`-p 443:8443`), NAT ou um balanceador TCP pass-through, passe `publicPort:` para redirecionar navegadores à porta externa (`443` é omitida da URL):

```php
$Server->configure(
   new ServerConfigs(
      host: '0.0.0.0',
      port: 8443,
      workers: 8,
      AutoTLS: new AutoTLS(
         domains: ['example.com'],
         email: 'admin@example.com',
         publicPort: 443
      )
   )
);
```

Requisições para `http://example.com/path` passam a receber `308` com `Location: https://example.com/path` (ou `https://example.com:9443/path` quando `publicPort: 9443`).

### Portas privilegiadas sem root

Prefira conceder ao PHP a capability de bind e rodar o servidor inteiro como um usuário comum — sem root, sem demotion, sem divisão de ownership:

```bash :toolbar="true";
sudo setcap 'cap_net_bind_service=+ep' "$(readlink -f "$(which php)")"
```

> [!NOTE]
> A capability torna todo processo PHP não-dumpable, então `lsof -i`, `ss -p` e
> `fuser` deixam de resolver sockets PHP até o processo dono. O `bootgly project
> <nome> stop` não é afetado — ele lê a tabela de locks do kernel (`/proc/locks`).

Iniciar como root também funciona: passe `user:`/`group:` (obrigatório com Auto-TLS) e o boot privilegiado entrega o credential store inteiro — incluindo os diretórios pais — para essa identidade de runtime antes da demotion. Um startup que não consegue alcançar o store falha nomeando o path e o dono exatos, no terminal que o lançou.

## Renovação e o fallback de reload

A renovação é automática — nada para agendar. O swap vale para **novos** handshakes; conexões estabelecidas mantêm o certificado antigo até reconectarem.

Um swap só conta como aplicado quando **todo worker vivo confirma exatamente o certificado que ativou**. Cada worker copia os bytes validados para um artefato privado, faz um probe nele e reporta de volta; o master mantém a geração pendente até todos convergirem. Se não convergirem, o master tenta de novo e então cai sozinho para um reload gracioso limitado. Você também pode forçar a releitura completa do disco quando quiser:

```bash :toolbar="true";
bootgly project reload   # SIGUSR2 — re-exec gracioso, relê a config secure
```

**Preflight somente-leitura no reload (desde a v1.6.0).** No `reload`, o preflight valida as `options` do Auto-TLS (como `ciphers`, `cafile` e `capath`) sem alterar o store de certificados em uso — usando o certificado guardado quando já existe, ou testando com um par RSA autoassinado descartável em um diretório temporário fora do store quando o Auto-TLS está sendo ativado pela primeira vez ou uma nova identidade de domínio ainda não tem certificado guardado. O teste descartável começa em 2048 bits por velocidade e repete uma vez em 3072 bits se falhar e o `bits:` configurado for 3072 ou maior (assim configurações como `bits: 4096` com `HIGH:@SECLEVEL=3` do OpenSSL passam no preflight sem pagar o tempo de geração de uma chave de 4096 bits). Quando o `path` ainda não existe ou não há certificado válido guardado, o preflight verifica sem criar nenhum diretório que nenhum componente existente é um link simbólico e que o ancestral existente mais próximo é um diretório gravável (sob o `user`/`group` de runtime configurado). Da mesma forma, sempre que `challenges` aponta para fora de `path` e ainda não existe como diretório real, o preflight valida sua segurança e a permissão de escrita do ancestral mesmo quando já existe um certificado válido guardado.

**`/proc` restrito (`hidepid`) e `/tmp` compartilhado entre contêineres (desde a v1.6.0).** Cada processo sela a sua cópia privada da chave TLS em `TMPDIR` (ou `/dev/shm`) mantendo um lock compartilhado não bloqueante (`flock(LOCK_SH)`) enquanto estiver vivo. Ao varrer diretórios `bootgly-tls-*` abandonados, o Bootgly verifica os ticks em `/proc/<pid>/stat`, recorre à checagem por sinal (`kill(pid, 0)`) sempre que `/proc/<pid>/stat` estiver oculto por `hidepid=1`/`hidepid=2`, `ProtectProc=invisible` do systemd ou `setcap`, e testa cada arquivo regular com um lock exclusivo não bloqueante (`flock(LOCK_EX | LOCK_NB)`) antes de apagar — de modo que workers irmãos sob `hidepid` e contêineres distintos compartilhando `/tmp` ou `/dev/shm` nunca apaguem as cópias de chave ativas uns dos outros.

**Resiliência a disco cheio e storage não gravável (desde a v1.6.0).** Se o store de certificados, o diretório de swaps ou o diretório temporário ficarem sem escrita (disco cheio, montagem somente leitura, inodes esgotados ou `TMPDIR` cheio) enquanto o servidor já possui um certificado válido, o Auto-TLS entra em modo degradado em vez de cair ou rebaixar um certificado emitido por CA de volta para o bootstrap autoassinado: a inicialização e os reloads comprovam a ativação nos workers via beacon interno, registram o caminho afetado uma única vez, suprimem loops de fallback por `SIGUSR2` e mantêm um backoff em memória no certificador (`60 s → 5 m → 15 m → 1 h → 6 h`) quando `order.json` não puder ser gravado — registrando o horário da próxima tentativa (`issuance waiting until <UTC>`) uma vez por falha e informando se o certificador foi encerrado por sinal (`the certifier was killed by signal <N>`) ou se o backoff não pôde ser persistido em disco. Quando o `TMPDIR` está cheio ou sem escrita, a geração do bootstrap, as cópias privadas seladas e o handoff do reload caem automaticamente para `/dev/shm` (registrando todos os diretórios tentados se nenhum funcionar). Se uma limpeza da `/tmp` remover a cópia selada do master enquanto o servidor está no ar, o `reload()` recupera a credencial pelos descritores já abertos em vez de abortar, e limpa as cópias privadas do master anterior após a conclusão do reload.

**Retomada de emissões interrompidas (desde a v1.6.0).** Antes de chamar o `finalize` do ACME, o certificador persiste a URL do pedido pendente (`pending.json`, incluindo `finalize` e `created`) e a sua chave privada (`pending.key.pem`, permissão `0600`) no store nomeado pela identidade do certificado. Se um `reload`, stop/restart ou timeout de polling interromper a emissão durante ou após o `finalize`, a tentativa seguinte retoma o pedido existente — reenviando `finalize` uma vez com a chave privada persistida caso a CA ainda responda `ready` — e instala o certificado emitido em vez de abrir um pedido duplicado contra os limites de taxa da CA. Pedidos pendentes que ficarem presos em `processing` sem o campo `expires` da CA têm um teto de 24 horas a partir de `created` (`ACME_Client::PENDING_CEILING`) antes de serem descartados em favor de um novo pedido.

## Staging e testes locais

O Let's Encrypt limita a taxa de emissão em produção. Use o ambiente de staging enquanto monta tudo:

```php
AutoTLS: new AutoTLS(
   domains: ['example.com'],
   email: 'admin@example.com',
   staging: true
)
```

Certificados de staging ficam guardados à parte (`certificates/example.com-staging-{identidade}/`) e nunca satisfazem checagens de produção.

Para testes end-to-end totalmente locais, aponte o Auto-TLS para o [Pebble](https://github.com/letsencrypt/pebble) (a CA de teste do próprio Let's Encrypt):

```bash
docker run --rm --net=host -e PEBBLE_VA_NOSLEEP=1 \
   ghcr.io/letsencrypt/pebble -config test/config/pebble-config.json
```

```php
AutoTLS: new AutoTLS(
   domains: ['localhost'],
   email: 'dev@example.com',
   directory: 'https://localhost:14000/dir',   // Pebble
   port: 5002,        // Pebble valida HTTP-01 na 5002 (não privilegiada)
   verify: false,     // Pebble usa a própria raiz de teste
   allowPrivate: true // egress para CA privada/de teste é opt-in
)
```

O repositório traz esse cenário exato como suite opt-in: `BOOTGLY_ACME_E2E=1 bootgly test`.

## Armazenamento

Por padrão, projetos montados isolam o estado ACME em `projects/<Name>/storage/security/tls/`
(`Context::locate('security/tls/')` — ou `<BOOTGLY_STORAGE_DIR>/projects/<slug>/...` quando `BOOTGLY_STORAGE_DIR` é definida no ambiente; `storage/security/tls/`
fora de projeto, sobrescrevível via `path:`), PEM puro protegido por permissões de arquivo —
inspecionável com `openssl x509` e portável para outras ferramentas:

```text
projects/<Name>/storage/security/tls/   (ou storage/security/tls/ fora de projeto)
├── account/{ca-host}-{service}/    ← chave da conta (0600) + URL registrada —
│                                      uma por SERVIÇO ACME (URL completa do directory)
├── certificates/{domain}-{id128}/  ← um store por identidade de configuração
│   ├── bootstrap.pem               ← self-signed temporário (com o conjunto SAN)
│   ├── current.json                ← manifest atômico (o ponto de commit)
│   ├── order.json                  ← agenda de backoff (attempts, retry, error)
│   ├── pending.json                ← metadados do pedido ACME em andamento (retomado após reload)
│   ├── pending.key.pem             ← chave privada do pedido pendente (0600)
│   └── {issued-ts}/                ← versionado: fullchain.pem, certificate.pem,
│                                      chain.pem, key.pem (0600)
├── challenges/                     ← tokens HTTP-01 (compartilhados entre processos)
└── renew.lock                      ← lock de renovação entre processos
```

O sufixo `{id128}` (128 bits do digest de identidade) e o manifest carregam uma **identidade de configuração** (o conjunto SAN ordenado e deduplicado mais a URL do directory ACME): adicionar um domínio ou trocar de CA nunca reusa silenciosamente um certificado emitido para outra configuração — e o label legível do domínio é truncado, então até um hostname máximo de 253 bytes nunca estoura os limites de nome do filesystem. Installs são validados antes do commit do manifest — correspondência certificado/chave, cada bloco da chain parseado, janela de validade e cobertura SAN; o snapshot de credencial é tudo-ou-nada (um certificado cuja chave sumiu nunca é servido).

**POSIX ACLs e ancestrais compartilhados.** POSIX ACLs padrão em um diretório pai podem sobrescrever `umask(0077)` na criação exclusiva do arquivo, portanto tanto `ACME_Client\Account` (chave da conta e URL registrada) quanto `ACME_Client\Challenges` (tokens HTTP-01) verificam o inode regular recém-criado (`fstat()`/`lstat()`, `nlink === 1`, mesmo device/inode, sem symlink), restringem suas permissões para `0600` via `chmod()` e reverificam antes de gravar qualquer byte de credencial ou token — falhando explicitamente se o selamento falhar (`Account` lança `RuntimeException`; `Challenges::save()` retorna `false`). Diretórios ancestrais graváveis pelo grupo sem o sticky bit são recusados na validação; defina o sticky bit com `chmod +t <dir>` (`1775`), ou remova a escrita do grupo com `chmod g-w <dir>`.

Wildcards não são suportados — exigem o challenge `DNS-01` (adiado; só `HTTP-01` por enquanto). Use SANs explícitos: `domains: ['example.com', 'www.example.com', 'api.example.com']`.

## Referência

### AutoTLS

```php
public function __construct (
   array $domains,
   string $email,
   bool $staging = false,
   null|string $directory = null,
   null|string $path = null,
   null|string $challenges = null,
   null|int $threshold = null,
   int $bits = 2048,
   bool $agreement = true,
   int $port = 80,
   bool $verify = true,
   array $options = [],
   array $authorities = [],
   bool $allowPrivate = false,
   null|int $publicPort = null
)
```

Valida toda a configuração na construção (`InvalidArgumentException` em qualquer valor inválido — configuração errada nunca chega à CA). `domains` é o conjunto SAN; `domains[0]` é o Common Name e nomeia o diretório do certificado. `directory` sobrescreve `staging`. `path` sobrescreve o diretório base de armazenamento TLS (padrão `Context::locate('security/tls/')` — `projects/<Name>/storage/security/tls/` quando um projeto está montado — ou `<BOOTGLY_STORAGE_DIR>/projects/<slug>/...` quando `BOOTGLY_STORAGE_DIR` é definida no ambiente — ou `storage/security/tls/` fora de projeto). `threshold` (`null|int`, padrão `null`) controla a janela de renovação. Quando omitido (`null`), o Auto-TLS renova proporcionalmente quando resta no máximo `1/3` da validade do certificado (`30` dias em um certificado de 90 dias, `21,3` dias em 64 dias, `15` dias em 45 dias, `2` dias em 6 dias, `8` horas em 1 dia; a propriedade `$threshold` permanece `int` e informa `AutoTLS::DEFAULT_THRESHOLD` = `30` por compatibilidade). Passar um inteiro explícito (`1`–`89` dias) sobrescreve a janela sempre que for estritamente menor que a validade do certificado; se `threshold * 86400 >= $lifetime`, o Auto-TLS limita a janela de volta a `1/3` da validade (no mínimo `60` segundos quando a validade excede 60 s) e registra um aviso para que certificados curtos nunca entrem em loop de renovação. `bits` dimensiona as chaves RSA de conta e certificado (≥ 2048). `agreement` é o aceite dos Termos de Serviço da RFC 8555 — configurar o Auto-TLS já o implica (modelo Caddy), então o default é `true` e passar `false` lança exceção. `port` é a porta de validação HTTP-01 em que a CA conecta. `verify` controla a verificação TLS do peer em direção ao directory ACME. `challenges` sobrescreve o diretório de tokens HTTP-01 — instâncias que compartilham uma porta de validação devem apontar para o mesmo spool. `options` são opções extras de contexto SSL mescladas no contexto do socket do servidor (opções explícitas vencem os valores gerenciados) — exceto as chaves seletoras de credencial `local_cert`, `local_pk`, `passphrase` e `SNI_server_certs`, que são gerenciadas pelo Auto-TLS e rejeitadas na construção: nenhuma opção aceita pode servir um certificado fora da geração validada e confirmada. `authorities` lista origens `https://` extras (sem path, query, credenciais ou fragment) confiáveis para endpoints ACME delegados pela CA — a origem do próprio directory já é confiável. `allowPrivate` é o opt-in explícito para alcançar uma CA privada ou de teste (cada origem ainda fixa o primeiro IP resolvido). `publicPort` (`1`–`65535`, padrão `null`) sobrescreve a porta HTTPS anunciada pelo helper de redirect `308` da porta 80 quando o servidor está atrás de mapeamento de porta, NAT ou proxy TCP pass-through (`null` usa a porta em que o listener escuta; `443` é omitida da URL).

```php
public function check (): bool
```

Se existe um certificado instalado (não-bootstrap) e ainda não expirado.

```php
public function forge (): void
```

Garante que exista um certificado servível: reusa o atual enquanto não expirado, senão gera o bootstrap self-signed temporário. O servidor chama durante o `configure()`.

```php
public function schedule (null|CertificateSnapshot $Snapshot = null): null|array
```

Calcula a agenda de renovação para o certificado instalado (não-bootstrap) informado ou atual: `['due' => int, 'window' => int, 'lifetime' => int, 'clamped' => bool]`, onde `'due'` é o timestamp Unix em que a renovação se torna devida e `'window'` e `'lifetime'` são durações em segundos — ou `null` quando não há certificado não-bootstrap válido instalado. Usado tanto por `AutoTLS::renew()` quanto pelo loop supervisor do master.

```php
public function renew (): bool
```

Emissão protegida por threshold, lock e backoff: registra a conta quando necessário, faz o pedido, instala. Retorna `true` quando um novo certificado foi instalado (o sinal de hot swap), `false` quando nada estava pendente, a emissão aguarda na janela de backoff registrada ou outro processo segura o lock de renovação. Falhas registram o backoff e são relançadas como `Exceptioning` (o marker de exceções do ACME).

```php
public array $context
```

As opções de contexto SSL para o socket do servidor — o certificado instalado quando commitado, senão o bootstrap. Nunca cacheado: o manifest muda sob um servidor vivo.

```php
public array $backoff
```

Leitura somente-leitura da agenda de backoff de emissão persistida em `order.json`: `['attempts' => int, 'retry' => int, 'error' => string]` (zeros e string vazia quando não há backoff ativo).

### HTTP Server

```php
public function configure (Bootgly\ABI\Configs ...$Configs): self
```

Recebe um Configs por preocupação, em qualquer ordem — o Auto-TLS pertence ao Configs do servidor. Veja [HTTP Server CLI](/manual/WPI/HTTP/HTTP_Server_CLI/overview/#referência) para o modelo de configuração completo.

```php
new Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs(
   host: '0.0.0.0',
   port: 443,
   workers: 8,
   AutoTLS: new AutoTLS(domains: ['example.com'], email: 'admin@example.com'),
   user: 'www-data',
   group: 'www-data'
)
```

`AutoTLS` entrega o ciclo de vida do certificado ao servidor (bootstrap, emissão em background, hot swap, renovação); `secure` mantém o array raw de contexto SSL. Eles são mutuamente exclusivos — uma fonte de certificado, nunca duas — e passar os dois lança `InvalidArgumentException`. Nas duas formas o socket do servidor nunca pede certificado de **cliente**: `verify_peer` e `verify_peer_name` ficam `false` por padrão no lado servidor (o `true` herdado do PHP faria os navegadores pedirem mTLS). Habilite mTLS deliberadamente via o `options: ['verify_peer' => true, 'cafile' => ...]` (ou `capath` / `peer_fingerprint` com `verify_peer => true`) do AutoTLS — opções explícitas sempre vencem e são testadas com o contexto SSL real do servidor em TLS 1.2 e TLS 1.3 durante a ativação. Somente argumentos nomeados: o primeiro slot do construtor do Configs é a guarda `Bootgly\ABI\Argument`, então uma chamada posicional lança um `TypeError`.

```php
public function swap (array $secure): bool
```

Hot swap de baixo nível (herdado do `TCP_Server_CLI`): substitui as opções de contexto SSL do listening socket vivo. Handshakes seguintes apresentam as novas credenciais; conexões estabelecidas mantêm as antigas. O Auto-TLS aciona automaticamente — uso direto só é necessário para tooling de certificado customizado.
