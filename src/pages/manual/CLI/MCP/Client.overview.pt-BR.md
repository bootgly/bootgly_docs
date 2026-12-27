# Cliente MCP via stdio

`Bootgly\CLI\MCP\Client` é o transporte **stdio** do
**[cliente MCP](/manual/API/RPC/MCP_Client/overview/)**: ele inicia um servidor MCP como processo
filho e fala JSON-RPC delimitado por linha com ele — uma mensagem por linha no stdin do filho, as
respostas lidas do stdout dele. É o outro lado de **[MCP via stdio](/manual/CLI/MCP/overview/)**, o
transporte que um servidor Bootgly usa quando um cliente MCP o inicia.

## Iniciar um servidor e chamar uma tool

Muitos servidores MCP são distribuídos como comando. Dê ao transporte o comando como uma lista
argv, ao cliente o nome e a versão da sua aplicação, e chame:

```php
use Bootgly\API\RPC\MCP_Client;
use Bootgly\CLI\MCP\Client;

$Client = new MCP_Client(
   new Client(
      ['npx', '-y', 'some-mcp-server'],
      environment: ['ENGINE_API_KEY' => $key]
   ),
   name: 'App',
   version: '1.0.0'
);

$result = $Client->call('search', ['query' => 'bootgly']);
$Client->close();
```

O filho é iniciado na primeira mensagem, não pelo construtor. O transporte **bloqueia quem chama**
enquanto o servidor responde: use em **[comandos](/manual/CLI/Commands/overview/)** e jobs, nunca
num handler de requisição. O que `call()` devolve, e como o cliente acerta uma era do protocolo, é
igual em todo transporte: veja o **[cliente MCP](/manual/API/RPC/MCP_Client/overview/)**.

## O comando e o ambiente dele

- **O comando** é uma lista argv de strings, executada sem shell, em `directory` (o do pai quando
  null). O primeiro item (o programa) não pode ser vazio. Nenhum argumento, nem `directory`, nem
  um nome ou valor de `environment` pode conter um byte NUL, e o `environment` mapeia nomes string
  para valores string. O construtor recusa todo o resto (`InvalidArgumentException`, sem citar
  nenhum valor). Se o PHP ainda assim recusar o início, a mensagem falha como `Transport` só com o
  motivo do PHP: o ambiente nunca chega ao trace de uma exceção.
- **O ambiente** é uma allowlist do ambiente do pai (`Client::ENVIRONMENT`: `PATH`, `HOME`,
  `USER`, `LOGNAME`, `SHELL`, `TERM`, `LANG`, `TMPDIR`) mais o `environment` que você passar — as
  credenciais vão aí. `inherit: true` passa o ambiente inteiro do pai. As variáveis que você
  passa prevalecem sobre as do pai.
- **Os descritores** que o pai mantém (os sockets, os arquivos dele) nunca chegam ao filho: cada
  um que ele herdaria vira `/dev/null` lá. Eles são lidos de `/proc/self/fd` no Linux e de
  `/dev/fd` nos outros sistemas. Iniciar o filho toma um descritor a mais para cada um mapeado,
  então o limite soft de arquivos abertos sobe exatamente isso nesse momento (dentro do limite
  hard) e volta logo depois (o filho fica com o limite elevado). Quando isso não abre espaço para
  o mapeamento (o soft já é igual ao hard, como o `ulimit -n` define, o hard corta a elevação, ou
  falta a ext-posix — em qualquer idioma que o sistema fale), ou quando os descritores não podem
  ser listados (um `open_basedir` que deixa `/proc` e `/dev` de fora), eles são fechados no filho:
  um shell (`/bin/sh`, senão `/bin/bash --posix`) fecha todo descritor acima de 2 que achar aberto
  e faz `exec` do seu comando, o que mantém o id do processo. Um programa nomeado sem `/` é achado
  no `PATH` do pai como um início direto o acha: entradas relativas são lidas a partir de
  `directory`. Nesse caminho, o ambiente do servidor ganha `PWD` e `SHLVL` e perde `SHELLOPTS`,
  `BASHOPTS`, as funções `BASH_FUNC_*` e qualquer variável `BOOTGLY_L_*` (os nomes do
  próprio launcher), e um programa que não pode ser executado falha a mensagem
  como uma saída do servidor (o motivo do shell vai para o `Sink`) — assim como um shell que também
  não consegue listar os descritores (sem `/proc/self/fd`, sem `/dev/fd`): ele não executa nada em
  vez de deixá-los passar. Quando nem os três pipes acham
  descritores livres, o início falha (`Transport`, nomeando o limite a elevar). Um host cujo único
  shell não consegue fechar descritores acima de 9 (`dash` sem `bash`) não tem esse caminho: lá o
  início também falha, dizendo por quê.

O `environment` nunca chega a um dump: `var_dump()`, `print_r()` e o `Dumper` do Bootgly o mostram
redigido.

## O stderr e o que é pulado

Um servidor escreve os diagnósticos dele no stderr. Dê ao transporte uma closure `Sink` para
guardá-los; sem ela eles são lidos e descartados, então um servidor falante nunca enche o pipe e
trava. O que um servidor escreve ao sair (as últimas palavras dele, o rastro de um erro fatal)
também chega ao `Sink`. Uma closure `Reporter` é avisada das linhas que o transporte pula:

```php
use Bootgly\API\RPC\MCP_Client\Failure;
use Bootgly\CLI\MCP\Client;

$Transport = new Client(
   ['some-mcp-server', '--stdio'],
   Sink: static function (string $chunk) use ($Log): void {
      $Log->write($chunk);
   },
   Reporter: static function (Failure $Failure) use ($Log): void {
      $Log->write($Failure->getMessage());
   }
);
```

Cada linha que o filho escreve no stdout é uma destas:

- **A resposta esperada** — a resposta com o id da requisição: devolvida ao cliente.
- **Uma recusa que não nomeia nenhuma requisição** — `id: null` com Parse error (`-32700`) ou
  Invalid Request (`-32600`). Um servidor responde isso para uma linha que não conseguiu ler; o
  servidor Bootgly responde isso para uma linha além do limite dele. Depois que alguma parte da
  requisição esperada foi escrita, é a recusa dela, e a chamada falha na hora com uma `Rejection`
  — e se apenas parte da requisição havia sido escrita no stdin, o filho é encerrado imediatamente
  para que a próxima mensagem não possa concluir e executar a requisição recusada. Uma que já
  esperava antes disso recusa algo mais antigo: é descartada, e a requisição é enviada. Enquanto
  uma requisição abandonada — depois do timeout dela, ou por uma linha de resposta além de `line` —
  não viu nem a própria resposta nem a de uma requisição posterior, a recusa pode ser dela:
  é descartada, e a requisição esperada aguarda a própria resposta.
- **Uma notificação** — pulada.
- **Uma requisição do servidor** — na era com sessão um `ping` é respondido `{}` e qualquer outra
  requisição recebe Method not found (sampling, elicitation e roots incluídos: o cliente não
  declara capacidades); respostas enfileiradas a requisições do servidor são limitadas (por `line`,
  com piso de 512 bytes), e uma enxurrada além desse teto encerra o filho e falha a chamada
  (`Protocol`). Na era stateless uma requisição do servidor quebra o protocolo: pulada e avisada.
- **Uma resposta a uma requisição anterior** — uma que chega atrasada, depois de um timeout:
  descartada.
- **Uma linha que não é JSON** — pulada e avisada (`Protocol`).

O que `Sink` ou `Reporter` lançar é descartado: a conversa continua.

## A era de um servidor iniciado

A primeira mensagem sonda a era com `server/discover`, como no HTTP — mas a sondagem espera no
máximo `MCP_Client::PROBE` segundos (`5`), e um erro, o silêncio ou a saída do processo significam
a era legada: o cliente envia `initialize` em seguida (para um processo novo quando o primeiro
saiu). Um servidor que responde na hora a métodos desconhecidos não custa espera nenhuma.

O veredito fica guardado por processo pelo comando, pelo diretório, pelo ambiente e por
`inherit` — mantidos como um digest com chave, então o digest de uma credencial no ambiente não
pode ser conferido contra palpites. Um cliente montado a cada job não sonda o mesmo servidor toda
vez.

## Timeouts e o limite de linha

- **`timeout`** (30 segundos) é quanto uma requisição espera pela resposta, a partir do momento em
  que é enviada, incluindo a partida de um processo filho de que precise. Um intervalo além do
  alcance do relógio monotônico (`INF`, `PHP_INT_MAX`) espera sem deadline, como no HTTP. Um
  timeout que não é um número positivo (`NAN`) é recusado quando o transporte é montado. Além do
  timeout a chamada falha (`Timeout`) — a tool **pode ter rodado** — e o cliente avisa o servidor
  com `notifications/cancelled`, por melhor esforço e dentro de `MCP_Client::CANCEL` segundos. O
  processo continua rodando; a resposta atrasada dele é descartada.
- **`line`** (4 MiB, o limite do próprio servidor Bootgly) é a linha mais longa lida, em bytes, sem
  contar a quebra de linha. Uma linha de resposta além dele falha a requisição (`Protocol`); o
  resto dessa linha é pulado e o processo continua rodando. Só quando parte da requisição foi
  escrita, e não ela toda, o processo é encerrado, para que nunca a execute: a próxima mensagem
  inicia um novo. O dreno de stdout antes da escrita também é limitado (64 KiB) para que um
  servidor falante inundando notificações não impeça o envio das requisições dentro do prazo.

## A vida do filho

- **Uma saída do processo** falha a mensagem em andamento (`Transport`); a próxima mensagem inicia
  um processo novo. Um servidor que saiu ocioso é iniciado de novo para a próxima mensagem (na era
  legada, depois de um novo `initialize`). Um servidor que fecha o próprio stdin falha a mensagem
  (`Transport`) do mesmo jeito.
- **A espera** nos pipes é `stream_select`, então eles precisam ter número abaixo de `FD_SETSIZE`
  (1024 por padrão): um processo que já tem tantos descritores recebe na hora uma falha
  `Transport` que o nomeia. Um sinal que interrompe a espera não a encerra: o cliente espera de novo.
- **`close()`** (e a destruição) fecha o stdin, espera `Client::GRACE` segundos, depois envia
  `SIGTERM`, espera de novo, depois `SIGKILL`. Pode ser chamado duas vezes; a próxima mensagem
  inicia um filho novo. `$Transport->pid` é o id do processo do filho em execução, `0` quando
  nenhum roda.

## Limites

- **Só POSIX:** o construtor lança `RuntimeException` no Windows (`stream_select` não consegue
  esperar em pipes de processo lá).
- **Ele bloqueia quem chama:** uma requisição por vez, em comandos e jobs.
- **Netos.** `close()` para o filho direto; um wrapper que inicia outro processo (`npx`, `uvx`, um
  script shell) pode deixá-lo rodando.

## Referência

```php
public function __construct (
   array $command,
   null|string $directory = null,
   array $environment = [],
   bool $inherit = false,
   int|float $timeout = 30,
   int $line = 4_194_304,
   null|Closure $Sink = null,
   null|Closure $Reporter = null
)
```

Cria o transporte para um comando de servidor. `$command` é a lista argv (strings, sem shell);
`$directory` o diretório de trabalho do filho (null: o do pai); `$environment` as variáveis por
cima da allowlist; `$inherit` passa o ambiente inteiro do pai em vez da allowlist; `$timeout` os
segundos que uma requisição espera; `$line` a linha mais longa lida, em bytes; `$Sink`
(`fn (string $chunk): void`) recebe o stderr do filho; `$Reporter`
(`fn (Failure $Failure): void`) é avisado do que o transporte pula. Lança `RuntimeException` no
Windows, e `InvalidArgumentException` para: um comando ou programa vazio; um comando que não é
lista ou tem um item que não é string; um argumento, `$directory` ou nome ou valor de
`$environment` com um byte NUL; um nome ou valor de `$environment` que não é string; um `$timeout`
que não é um número positivo (`NAN`); ou um `$line` abaixo de `1`. Um `$timeout` além do alcance
do relógio (`INF`) espera sem deadline.

```php
public function send (Exchange $Exchange): Reply
```

Escreve uma mensagem no filho — iniciando-o antes quando nenhum roda — e, para uma requisição, lê
até a resposta com o id dela chegar, ou uma recusa que não nomeia nenhuma requisição (`id: null`,
Parse error ou Invalid Request) e só pode ser dela. Chamado pelo cliente, não pelo seu código.
Lança `Failure` do tipo `Transport` (o filho saiu, fechou o stdin ou não pode iniciar — este
último só com o motivo do PHP), `Timeout` (além do prazo) ou `Protocol` (uma linha de resposta
além de `$line`).

```php
public function prepare (): void
```

Libera um filho que saiu ocioso, para que a próxima mensagem inicie outro (e, na era legada, o
cliente abra uma sessão nova antes).

```php
public function close (): void
```

Para o filho: fecha o stdin dele, espera, `SIGTERM`, espera, `SIGKILL`. Pode ser chamado duas
vezes.

```php
public private(set) array $command;
```

A lista argv.

```php
public private(set) null|string $directory;
```

O diretório de trabalho do filho; null: o do pai.

```php
public private(set) bool $inherit;
```

Se o filho recebe o ambiente inteiro do pai em vez da allowlist.

```php
public private(set) int|float $timeout;
```

Os segundos que uma requisição espera pela resposta; `INF` (qualquer intervalo além do alcance do
relógio monotônico) significa sem deadline.

```php
public private(set) int $line;
```

A linha mais longa lida do filho, em bytes (sem a quebra de linha).

```php
public private(set) int $pid;
```

O id do processo do filho em execução; `0` quando nenhum roda.

```php
Client::ENVIRONMENT
```

As variáveis do pai que o filho recebe por padrão: `PATH`, `HOME`, `USER`, `LOGNAME`, `SHELL`,
`TERM`, `LANG`, `TMPDIR`.

```php
Client::GRACE
```

Os segundos (`1`) que o filho tem para sair depois que o stdin fecha, e de novo depois do
`SIGTERM`.
