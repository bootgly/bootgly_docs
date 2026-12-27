# Authentication

O Bootgly traz um scaffold completo de autenticação por sessão/cookie:
registro, verificação de e-mail, login/logout com cookie remember-me opcional,
redefinição e troca de senha — construído sobre stores pequenos do core que
você também pode compor manualmente.

O scaffold é o projeto demo exportável **Auth**. A lógica de segurança vive no
framework:

- `Bootgly\API\Security\Users` — store de credenciais (argon2id via
  `Password`, rehash-on-verify, timing uniforme).
- `Bootgly\API\Security\Tokens` — tokens de ação de uso único (selector +
  verifier) para links de verificação e recuperação.
- `Bootgly\API\Security\Tokens\Trust` — tokens rotativos de dispositivo
  confiável (remember-me) com detecção de roubo.
- `Authentication\Session` + `Authentication\Remember` — os guards WPI que
  ligam sessões e o cookie remember às rotas protegidas.

## Gere o projeto Auth

Um kit Bootgly novo já importa o projeto Auth em `projects/Demo/Auth` — você
pode iniciá-lo de imediato (abaixo). Para gerar o seu próprio projeto a partir dele:

```bash :toolbar="true";
php bootgly projects create Auth --from=Demo/Auth --yes
```

Depois inicie:

```bash :toolbar="true";
php bootgly project Demo/Auth start
```

Abra `http://localhost:8087`. Uma conta demo verificada vem seedada:
`demo@bootgly.com` / `bootgly-demo`.

Sem SMTP configurado, todo e-mail vira um arquivo em `storage/mails/*.eml` —
abra o arquivo mais novo e copie o link. Zero setup.

## Os fluxos

### Registro → verificação de e-mail

`POST /register` valida a entrada, registra as credenciais e autentica o
usuário com um id de sessão novo:

```php
$user = $this->Users->enroll($email, $password);   // null se o e-mail já existe

$this->notify($user, $email);                      // minta + envia o link

$Request->Session->regenerate();                   // defesa contra fixation
$Request->Session->set('identity', $user);
```

O link de verificação é um token `selector.verifier` de uso único:

```php
$Token = $this->Tokens->mint($user, Purposes::Verification, ttl: 86400);
$link = "{$URL}/verify/" . str_replace('.', '/', $Token->value);
```

A tabela `tokens` impõe `UNIQUE (user_id, purpose)`, e `mint()` substitui essa
linha com um único upsert atômico. Dois callers concorrentes podem ambos
receber um `Token`, mas somente o valor gravado pelo upsert vencedor permanece
válido; o outro valor retornado já foi substituído.

`GET /verify/:selector/:verifier` resgata o token exatamente uma vez e marca a
conta:

```php
$user = $this->Tokens->redeem($token, Purposes::Verification);
if ($user !== null) {
   $this->Users->confirm($user);
}
```

Contas não verificadas ainda podem entrar — a página da conta mostra um banner
com botão de reenvio. Ajuste como preferir.

### Login, logout e remember-me

`POST /login` verifica as credenciais com timing uniforme (um e-mail
desconhecido custa uma verificação contra um decoy da política atual — o
trabalho de uma senha errada), regenera o id de sessão e
opcionalmente emite um cookie de dispositivo confiável:

```php
$Identity = $this->Users->verify($email, $password);
if ($Identity === null) {
   // "Invalid credentials." uniforme — nunca revela qual metade errou
}

$Request->Session->regenerate();
$Request->Session->set('identity', $Identity->id);

if (isSet($Request->fields['remember'])) {
   $this->Remember->emit($this->Trust->issue($Identity->id, Remember::$lifetime));
}
```

O valor do cookie remember é `selector.validator`: o selector (série) fica
estável por dispositivo, enquanto o validator rotaciona a cada uso
bem-sucedido. Para absorver uma request duplicada ainda em andamento, `Trust`
retém somente o digest do validator imediatamente anterior durante uma janela
de tolerância privada e fixa de cinco segundos. Uma duplicata exata dentro
dessa janela é recusada sem autenticar a request, limpar seu cookie ou revogar
nenhum dispositivo. Um replay depois de cinco segundos, ou qualquer validator
errado não relacionado, é a assinatura de cookie roubado — o store revoga
**todos** os dispositivos do usuário e o guard limpa o cookie.

O logout derruba a série do dispositivo apresentado, limpa o cookie e destrói
a sessão:

```php
$this->Trust->forget($Request->Cookies->get(Remember::$name));
$this->Remember->forget();
$Request->Session->flush();
$Request->Session->regenerate();
```

### Redefinição de senha

`POST /forgot` responde de forma uniforme, exista o e-mail ou não:

```php
$Identity = $this->Users->fetch($email);
if ($Identity !== null) {
   $Token = $this->Tokens->mint($Identity->id, Purposes::Recovery, ttl: 3600);
   // envia o link — a resposta abaixo nunca varia
}

$this->flash($Request, 'If that e-mail exists, we sent a password reset link.');
```

`GET /reset/:selector/:verifier` espia o token sem consumir
(`Tokens->check()`), então renderizar o formulário não queima o link. O POST
resgata o token e completa o contrato de orquestração:

```php
$user = $this->Tokens->redeem($token, Purposes::Recovery);

$this->Users->rotate($user, $password);   // novo hash argon2id
$tokens = $this->Tokens->revoke($user);   // links pendentes morrem
$trusts = $this->Trust->revoke($user);    // todos os dispositivos confiáveis morrem
if ($tokens === null || $trusts === null) {
   throw new RuntimeException('Credential revocation failed.');
}
$this->Users->confirm($user);             // reset prova posse da caixa de e-mail
```

### Troca de senha

`POST /password` exige a senha atual (`Users->check()`), rotaciona o hash,
revoga tokens e dispositivos confiáveis e regenera a sessão sobrevivente — os
outros dispositivos são deslogados.

## Configuração

O escopo de config `auth` vive em `configs/auth/auth.Config.php`:

| Env | Default | Significado |
|-----|---------|-------------|
| `APP_URL` | `http://localhost:8087` | Base canônica dos links de e-mail |
| `AUTH_VERIFICATION_TTL` | `86400` | Vida do link de verificação (segundos) |
| `AUTH_RECOVERY_TTL` | `3600` | Vida do link de reset (segundos) |
| `AUTH_REMEMBER_NAME` | `remember` | Nome do cookie remember |
| `AUTH_REMEMBER_TTL` | `2592000` | Vida do cookie remember (segundos) |

<d-block-hint kind="warning">
Os links de e-mail são construídos SOMENTE a partir de `APP_URL` — nunca do
header `Host` da request. Derivar links de reset do Host habilita
envenenamento de link de reset.
</d-block-hint>

Os cookies de sessão e remember saem com `Secure; HttpOnly; SameSite=Lax`
(política do framework — o php.ini não consegue rebaixar). Navegadores tratam
`localhost` como contexto seguro, então o demo funciona em HTTP puro no
localhost.

Para implantações em vários hosts, troque as sessões do cache local para SQL
com `migrate create --template=sessions` e `Session\Handlers\Database` — veja
[Sessões em banco de dados](/manual/WPI/HTTP/HTTP_Server_CLI/Request/overview/#sessões-em-banco-de-dados).

## Configuração de e-mail

`projects/Demo/Auth/Mails.php` escolhe uma de três vias de entrega pelo escopo de
config `mail`:

1. **File sink (default)** — `MAIL_HOST` vazio: as mensagens renderizadas caem
   em `storage/mails/*.eml`.
2. **SMTP síncrono** — defina `MAIL_HOST`, `MAIL_PORT`, `MAIL_SECURE`,
   `MAIL_USERNAME`, `MAIL_PASSWORD`.
3. **Fila** — adicionalmente `MAIL_QUEUE=1`; drene com
   `php bootgly queue run mail`.

Veja o guia de **[Mail](/guide/mail/overview/)** para o client SMTP em si.

## Proteja suas próprias rotas

Componha o guard de sessão com o guard remember — a checagem barata de sessão
vence, e a rotação só roda quando a sessão falha. Visitantes recebem um `303`
real para a página de login:

```php
use Bootgly\API\Security\Tokens\Trust;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authenticating;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication\Remember;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication\Session as SessionGuard;

$Trust = new Trust($Response->Database->Database);
$Auth = new Authentication(
   new Authenticating(new SessionGuard, new Remember($Trust)),
   Fallback: function ($Request, $Response) {
      $Request->Session->set('intended', $Request->URI);

      return $Response->redirect('/login', 303);
   }
);

yield $Router->route('/account', new Action(Accounts::class, 'show'), GET, middlewares: [$Auth]);
```

Um resultado de Fallback que já é redirect (3xx + `Location`) é devolvido
intocado; qualquer outro fallback continua normalizado para `401
Unauthorized`.

Combine endpoints sensíveis com rate limits por rota. Dê a cada política lógica
um `scope` explícito e estável para que a identidade da cota sobreviva a mudanças
no código-fonte e a rolling deployments. O resolvedor opcional `key` seleciona o
principal (por exemplo, uma API key, um usuário ou tenant); ele não é o namespace
da política. Sem um resolvedor customizado, o middleware usa o peer de transporte
imutável:

```php
new RateLimit(limit: 5, window: 60, scope: 'auth-login');
```

## Notas de segurança

- **Session fixation** — `Session->regenerate()` roda no login, no registro,
  no revival do remember e após troca/reset de senha.
- **Enumeração** — falhas de login e o fluxo forgot respondem uniformemente;
  um identificador desconhecido custa uma verificação contra um decoy da
  política atual, o mesmo trabalho de uma senha errada, para o timing não
  revelar existência de conta. Contas cujo hash guardado segue outro algoritmo
  ou custo (um hash bcrypt legado, ou um hash lido por um
  [verificador legado](/guide/cryptography/overview/)) verificam no custo desse
  hash até o próximo login com sucesso atualizá-lo — até lá, o timing delas
  difere, e dá para distinguir uma conta importada das demais. Medido em um
  núcleo: uma senha errada contra uma conta argon2id da política padrão e um
  identificador desconhecido levam cerca de 324 ms cada; uma senha errada
  contra uma linha PBKDF2-SHA256 leva cerca de 38 ms com 100 000 iterações,
  226 ms com 600 000 e 377 ms com 1 000 000. A diferença se fecha conta a
  conta, a cada primeiro login; para fechá-la de uma vez, force um reset de
  senha nas contas que ainda estão no formato legado.
- **Tokens em repouso** — só o digest sha256 do verifier/validator é
  persistido; o segredo raw existe uma vez, no `Token->value` retornado.
- **Uso único** — o resgate deleta a linha atomicamente
  (`DELETE … WHERE id AND verifier` + gate de affected-rows); resgates
  concorrentes perdem.
- **Substituição atômica** — `UNIQUE (user_id, purpose)` mais um upsert mantém
  exatamente um token de ação vivo por par. Emissores concorrentes podem ambos
  receber valores, mas somente o valor vencedor permanece válido.
- **Concorrência do remember** — somente o validator imediatamente anterior é
  tolerado, por cinco segundos inclusive. Essa duplicata é recusada sem
  autenticação nem alteração de estado.
- **Detecção de roubo** — um replay mais antigo ou qualquer validator errado
  não relacionado para uma série remember conhecida reporta `Theft` somente
  depois de revogar com sucesso todos os dispositivos do usuário. Uma falha de
  revogação registrada retorna `null`, em vez de fabricar um incidente.
- **Veredictos autoritativos** — decisões de credencial, token de ação e token
  remember são lidas do banco primário mesmo quando há réplicas de leitura
  configuradas. Um store apoiado em `Transaction` usa uma leitura corrente com
  lock no MySQL/PostgreSQL. No PostgreSQL, uma transação repeatable-read cuja
  linha mudou pode falhar com SQLSTATE `40001` — o store de credenciais lança
  a falha, permitindo ao caller fazer rollback e repetir a transação inteira.
  O SQLite usa uma barreira de escrita de zero linhas; um snapshot obsoleto
  lança `database is locked` do store de credenciais e falha fechado nos
  stores de token.
  Esses locks duram até commit/rollback, portanto mantenha transações de
  segurança curtas. Uma transação read-only não consegue adquiri-los e falha
  fechada.
- **CSRF** — todo POST (incluindo logout) carrega o `_token` mascarado do
  stack default do `Web\App`.

## Upgrade do store de tokens de ação

A tabela `tokens` precisa impor `UNIQUE (user_id, purpose)`. O scaffold Auth
fornece a migration aditiva `20260822000200_unique_tokens_user_purpose`. Ela
primeiro mantém o maior `id` de cada par existente, invalidando os demais
links, e então cria o índice unique. O índice comum original permanece.

Aplique e verifique essa migration antes de fazer deploy do código
correspondente do framework: os upserts do PostgreSQL e SQLite exigem esse
conflict target, e o MySQL precisa da constraint para tornar autoritativa a
linha do par usuário-propósito. Workers antigos podem executar temporariamente
depois da migration; numa emissão concorrente, um deles pode falhar, mas o
índice unique impede links vivos duplicados. Pause os writers de action tokens
durante a transição não transacional de deduplicação/índice no MySQL. Para
rollback, restaure e drene primeiro o código antigo; só então, quando nenhum
worker novo restar, reverta opcionalmente o índice unique.

## Upgrade do store remember

A tabela `trusts` exige duas colunas nullable além do digest do validator
atual: `previous VARCHAR(64)` armazena o digest sha256 imediatamente anterior,
e `rotated BIGINT` armazena o instante da rotação em segundos desde epoch. O
scaffold Auth fornece uma migration aditiva para cada coluna. Schemas
customizados precisam adicionar ambas antes de atualizar o código do
framework; linhas existentes não precisam de backfill.

Aplique primeiro as migrations enquanto os workers antigos ainda executam,
verifique as duas colunas e então faça deploy, restart ou drain de todos os
workers como uma única coorte. Misturar workers antigos e novos é inseguro,
pois os antigos rotacionam `verifier` sem atualizar `previous` e `rotated`. Em
um rollback, restaure o código antigo e drene todos os workers novos antes de
opcionalmente remover as colunas.

## Testes

```bash
# bootgly (core)
AI_AGENT=1 ./bootgly test 22   # API/Security — JWT, tokens, trust, users, RBAC (1.1-1.59)
AI_AGENT=1 ./bootgly test 29   # middlewares WPI — guard Remember, redirect do Fallback (11.2-11.3)

# bootgly-web
AI_AGENT=1 ./bootgly test 5    # E2E do demo Auth — 20 specs no wire real
```

A suíte E2E dirige as rotas reais: registro → link de verificação do sink de
e-mail → logout → login + remember → revival/rotação → duplicata tolerada →
replay tardio de roubo → forgot/reset → negativo de CSRF → rate limit.

Nas suas próprias specs, dirija a hora dos tokens com um relógio em vez de dormir: `Tokens`,
`Users` e `Trust` leem a propriedade `$Clock` (o [`Clock`](/manual/ABI/Clock/overview/) do
sistema por padrão), e `freeze()` ainda fixa um timestamp exato sobre ele até `resume()`:

```php
use Bootgly\ACI\Tests\Doubles\Fake\Clock;

$Clock = new Clock(1_000_000);
$Tokens->Clock = $Clock;

$Token = $Tokens->mint('7', Purposes::Recovery, ttl: 3600); // expira em 1003600
$Clock->advance(3600);
$Tokens->redeem($Token->value, Purposes::Recovery);        // null — expirou
```

## Reference

### `Bootgly\API\Security\Users`

```php
public function __construct (SQLDatabase|Transaction $Database, Password $Password, string $table = 'users', string $key = 'id', string $identifier = 'email', string $secret = 'password', string $verified = 'email_verified_at')
```

Cria o store de credenciais sobre uma conexão SQL do ADI. Nomes de tabela e
colunas são configuráveis; os defaults casam com as migrations do demo Auth.

Os três stores de segurança apoiados em SQL mantêm problemas de infraestrutura
distinguíveis de fatos de credencial. O store de credenciais (`Users`) lança uma
`RuntimeException` carregando a causa real do driver para qualquer falha de banco —
registrada na `Operation` ou lançada pela espera — de modo que uma indisponibilidade nunca
responde como "senha errada", "conta inexistente" ou "já registrado". Os stores de token
(`Tokens`, `Trust`) preservam os resultados de falha por método documentados abaixo
(`null` onde indicado) para uma falha já registrada na `Operation`; uma `RuntimeException`
não registrada vinda de `await()` é propagada, e outros throwables de infraestrutura
também continuam sendo exceções — nenhum deles pode se passar por credencial errada, zero
linhas afetadas ou token emitido com sucesso. Um `stream_select()` interrompido é repetido
com a mesma operação até ela resolver ou até seu deadline configurado ou outra falha
decidir o resultado.

```php
public function enroll (string $email, #[\SensitiveParameter] string $password): null|string
```

Registra credenciais e retorna o id da nova conta. Retorna `null` apenas em
identificador duplicado — o índice único é o único gate (sem corrida
read-then-write), e a violação é reconhecida pelo código de máquina do driver,
nunca inferida de uma falha arbitrária. Dentro de uma `Transaction` o insert é
cercado por um savepoint, então uma duplicata não aborta a unidade de trabalho
do caller no PostgreSQL. Qualquer outra falha de banco lança uma
`RuntimeException`.

```php
public function verify (string $email, #[\SensitiveParameter] string $password): null|Identity
```

Verifica credenciais com timing uniforme e rehash-on-verify: um identificador
desconhecido custa uma verificação contra um decoy da política atual, e hashes
legados — os que o PHP lê e os que um verificador do `Password` lê — migram para a
política argon2id atual de forma transparente. Retorna uma
`Identity` com claims `email` e `verified`, ou `null`. A persistência do rehash
é best-effort e compare-and-set sobre o hash recém-verificado: um reset ou troca
de senha gravado durante o login vence — a senha antiga nunca volta, esse login
retorna `null` (como quando a conta é removida nesse meio-tempo) e nada é
anunciado; o upgrade da mesma senha por um login concorrente o mantém de pé, com
os claims que a conta tem depois dele. Um write de upgrade que o banco rejeita (um
erro registrado), ou que não atinge nenhuma linha enquanto o hash verificado
continua armazenado, nunca falha o login e é anunciado pelo evento
`Bootgly\ADI\Databases\SQL\Events::Failed` (custo zero sem listener anexado).
Uma falha de infraestrutura sem resultado registrado se propaga como
`RuntimeException` — assim como uma releitura da conta que falha depois de um
upgrade que não atingiu nenhuma linha (anunciada antes), já que um reset pode ter
vencido.

```php
public function check (string $user, #[\SensitiveParameter] string $password): bool
```

Gate de senha atual por id de conta — usado pelo formulário de troca de senha.

```php
public function fetch (string $email): null|Identity
```

Busca uma conta pelo identificador sem credenciais (fluxo de pedido de reset).

```php
public function rotate (string $user, #[\SensitiveParameter] string $password): bool
```

Substitui o hash armazenado; um login que verifica o antigo no mesmo instante
não consegue regravá-lo. Quem chama DEVE seguir uma rotação bem-sucedida
com `Tokens->revoke()`, `Trust->revoke()` e regeneração de sessão.

```php
public function confirm (string $user): bool
```

Marca o e-mail da conta como verificado (epoch em segundos). Idempotente.

### `Bootgly\API\Security\Tokens`

```php
public function __construct (SQLDatabase|Transaction $Database, string $table = 'tokens')
```

Cria o store de tokens de ação de uso único. A tabela precisa impor
`UNIQUE (user_id, purpose)`; veja **Upgrade do store de tokens de ação** acima.

```php
public function mint (string $user, Purposes $Purpose, int $ttl = 3600): Token
```

Minta um token e substitui atomicamente qualquer token vivo do mesmo usuário +
propósito. Duas chamadas concorrentes podem ambas retornar um `Token`, mas
somente o valor do upsert vencedor permanece válido. O `Token->value` retornado
(`selector.verifier`) é a única exposição do segredo raw. Propósitos:
`Purposes::Recovery`, `Purposes::Verification`.

```php
public function redeem (string $token, Purposes $Purpose): null|string
```

Consome um token exatamente uma vez e retorna o id do dono. Verifiers
adulterados nunca consomem a linha; linhas expiradas são purgadas no contato.

```php
public function check (string $token, Purposes $Purpose): bool
```

Valida sem consumir — para renderizar um formulário de reset a partir do link
GET.

```php
public function revoke (string $user, null|Purposes $Purpose = null): null|int
```

Derruba tokens vivos de um usuário, opcionalmente restrito a um propósito.
Retorna a contagem de linhas afetadas (`0` significa nenhuma correspondência)
ou `null` em uma falha de banco registrada. Trate `null` como falha de
infraestrutura; ele nunca prova que a revogação teve sucesso.

```php
public function sweep (): int
```

Derruba tokens expirados.

```php
public Clock $Clock
```

O `Bootgly\ABI\Clock` de onde a hora dos tokens é lida (segundos inteiros), o Clock do sistema
até que um seja atribuído. `Users` e `Trust` têm a mesma propriedade. Desde a 1.1.0.

### `Bootgly\API\Security\Tokens\Trust`

```php
public function __construct (SQLDatabase|Transaction $Database, string $table = 'trusts')
```

Cria o store de tokens de dispositivo confiável (remember-me). A tabela deve
incluir as colunas nullable `previous` (digest sha256 de 64 caracteres) e
`rotated` (segundos desde epoch); veja **Upgrade do store remember** acima.

```php
public function issue (string $user, int $ttl = 2592000): Token
```

Inicia uma nova série de dispositivo.

```php
public function rotate (string $token, int $ttl = 2592000): null|Theft|Token
```

Valida e rotaciona o validator (a série fica estável). O update bem-sucedido
registra atomicamente o digest anterior em `previous`, registra `rotated` e
instala o novo digest. O validator imediatamente anterior exato é aceito como
duplicata benigna por cinco segundos inclusive: `rotate()` retorna `null` sem
autenticar, escrever nem revogar. Um replay depois dessa janela, ou qualquer
validator errado não relacionado para uma série conhecida, revoga TODOS os
dispositivos do usuário e retorna `Theft` somente depois que todos forem
revogados com sucesso. Se essa revogação falhar, `rotate()` retorna `null`, em
vez de fabricar um incidente de roubo. Uma rotação concorrente que perde a
corrida do update atômico também retorna `null`.

```php
public function forget (string $token): bool
```

Derruba a série do dispositivo apresentado (logout de um dispositivo). Exige o
validator correspondente, então não serve como oráculo de revogação.

```php
public function revoke (string $user): null|int
```

Derruba todas as séries de dispositivo de um usuário (logout em todo lugar /
troca de senha). Retorna a contagem de linhas afetadas (`0` significa nenhuma
correspondência) ou `null` em uma falha de banco registrada.

```php
public function sweep (): int
```

Derruba séries expiradas.

### `Authentication\Remember` (guard WPI)

```php
public function __construct (Trust $Trust, string $key = 'identity', string $realm = 'Protected area')
```

Guard de login persistente. Política estática de cookie (do framework):
`Remember::$name` (`remember`), `$lifetime` (2592000), `$path`, `$domain`,
`$secure` (true), `$httpOnly` (true), `$sameSite` (`Lax`).

```php
public function authenticate (object $Request): bool
```

Revive uma sessão a partir do cookie remember: rotaciona o token de confiança,
regenera o id de sessão, instala a identity e reemite o cookie rotacionado. Uma
duplicata benigna dentro da janela de cinco segundos é recusada sem autenticar
nem limpar o cookie. Em roubo, o guard limpa o cookie e recusa.

```php
public function emit (Token $Token): void
```

Anexa o `Set-Cookie` remember de um token de dispositivo confiável — os fluxos
de login o chamam após `Trust->issue()`. Um único dono canônico do cookie.

```php
public function forget (): void
```

Anexa um `Set-Cookie` expirado (`Max-Age=0`) — logout e tratamento de roubo.
