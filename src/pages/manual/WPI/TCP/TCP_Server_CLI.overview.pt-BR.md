# TCP Server CLI

O TCP Server CLI é a base de servidor TCP de baixo nível do Bootgly PHP Framework. Ele expõe um runtime non-blocking, multi-worker, para protocolos customizados, serviços raw socket e camadas mais altas construídas sobre TCP — incluindo a própria pilha HTTP do Bootgly.

## Recursos

| Recurso | Descrição |
|---|---|
| **Runtime multi-worker** | Cria múltiplos workers para que cada processo aceite e trate conexões de forma independente. |
| **Sockets non-blocking** | Usa um event loop baseado em `stream_select()` para operações de leitura, escrita e aceite. |
| **Modos de operação** | Suporta `Daemon`, `Interactive`, `Monitor` e `Test`. |
| **Handler raw de pacotes** | Registre um único `on(Events::DataReceive, Closure $Callback)` que recebe entrada bruta e retorna saída bruta. |
| **Sinais e controle** | Pause, retome, recarregue, pare, inspecione conexões e veja estatísticas com sinais POSIX e comandos CLI. |
| **SSL/TLS** | Aceita conexões criptografadas por meio de opções SSL em stream contexts do PHP. |
| **Recuperação de workers** | O master recria um worker que morre a partir do próprio loop (nunca dentro do handler de `SIGCHLD`). Um slot cujos workers morrem antes de entrar no loop de eventos três vezes seguidas (um boot que sempre falha) é recriado após 0,5 s, dobrando até 5 s, enquanto um worker que já serviu é sempre recriado na hora. Um slot em espera mantém sua parte do socket de escuta, então cerca de uma em cada N conexões novas espera a próxima tentativa. Um fork recusado (um limite de processos atingido) mantém o master e o slot e é tentado de novo a cada segundo. |
| **Reciclagem de workers** | Um worker acima de `maxRequests` despachos (cada worker dentro de ±`jitter`) ou de `maxMemory` bytes é substituído na hora — o substituto aceita no mesmo socket de escuta enquanto ele drena como num reload, um worker drenando por slot (a próxima reciclagem do slot espera por ele), encerrado após o seu prazo — registrado como reciclagem, nunca como crash, sem espera crescente. |
| **Rebaixamento de privilégios** | Faça bind como root quando necessário e depois reduza para um usuário/grupo POSIX menos privilegiado. |
| **Estatísticas de conexão** | Acompanha leituras, escritas, bytes transferidos, erros e metadados de conexões ativas. |

## Bootstrapping com Projects

No Bootgly, servidores normalmente são iniciados por Projects. Um arquivo de projeto instancia o servidor, configura o socket e registra o handler de pacotes antes de chamar `start()`.

```php
use Bootgly\API\Projects\Project;
use Bootgly\API\Endpoints\Server\Modes;
use Bootgly\WPI\Interfaces\TCP_Server_CLI;
use Bootgly\WPI\Interfaces\TCP_Server_CLI\Configs;
use Bootgly\WPI\Interfaces\TCP_Server_CLI\Events;


return new Project(
	name: 'Demo TCP Server CLI',
	description: 'Demonstration project for Bootgly TCP Server CLI',
	version: '1.0.0',
	author: 'Bootgly',
	exportable: true,

	boot: function (array $arguments = [], array $options = []): void
	{
		$Server = new TCP_Server_CLI(Mode: match (true) {
			isset($options['f']) => Modes::Foreground,
			isset($options['i']) => Modes::Interactive,
			isset($options['m']) => Modes::Monitor,
			default => Modes::Daemon
		});

		$Server->configure(
			new Configs(
				host: '0.0.0.0',
				port: getenv('PORT') ? (int) getenv('PORT') : 8080,
				workers: 12
			)
		);

		$Server->on(
			Events::DataReceive,
			static fn ($input) => "HTTP/1.1 200 OK\r\nServer: Bootgly\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Length: 13\r\n\r\nHello, World!"
		);

		$Server->start();
	}
);
```

## Quick Start

O menor contrato público é simples: configure um socket de escuta, registre um callback de dados e retorne uma string para ser escrita de volta ao peer.

```php
use Bootgly\API\Endpoints\Server\Modes;
use Bootgly\WPI\Interfaces\TCP_Server_CLI;
use Bootgly\WPI\Interfaces\TCP_Server_CLI\Configs;
use Bootgly\WPI\Interfaces\TCP_Server_CLI\Events;


$Server = new TCP_Server_CLI(Modes::Monitor);

$Server->configure(
	new Configs(
		host: '0.0.0.0',
		port: 8080,
		workers: 4
	)
);

$Server->on(
	Events::DataReceive,
	static function (string $input): string {
		return "PONG\r\n";
	}
);

$Server->start();
```

O projeto demo retorna uma resposta HTTP crua diretamente da camada TCP:

```php
return static function ($input) {
	return <<<HTTP_RAW
	HTTP/1.1 200 OK
	Server: Bootgly
	Content-Type: text/plain; charset=UTF-8
	Content-Length: 13

	Hello, World!
	HTTP_RAW;
};
```

> [!IMPORTANT]
> Por padrão, `TCP_Server_CLI` trabalha com bytes / strings brutas. Framing de protocolo, parsing e formatação de resposta são responsabilidades da aplicação, a menos que você acople uma camada de encoder/decoder por cima.

## Modos de Operação

O construtor recebe um enum `Bootgly\API\Endpoints\Server\Modes`.

| Modo | Descrição |
|---|---|
| `Modes::Daemon` | Faz fork para segundo plano e mantém o processo master vivo sem interface. Quando `Logger::$Sinks` não está definido, instala o sink de arquivo padrão (`projects/<Name>/storage/logs/{channel}.log` quando um projeto está montado — ou `<BOOTGLY_STORAGE_DIR>/projects/<slug>/...` quando `BOOTGLY_STORAGE_DIR` é definida no ambiente — ou `storage/logs/{channel}.log` fora de projeto) para um daemon nunca ficar sem log; um sink registrado antes do `start()` toma o lugar dele. |
| `Modes::Interactive` | Executa um loop CLI estilo REPL com comandos como `status`, `stop`, `pause` e `reload`. O prompt não bloqueia a supervisão: workers são recriados e sinais são tratados enquanto você digita (no libedit, um ESC, ^V ou ^R inacabado segura as recriações agendadas até a próxima tecla). Ctrl-D numa linha vazia para o servidor; uma entrada que não é um terminal (um pipe, `/dev/null`) é lida linha a linha e, quando termina, o master segue supervisionando até ser parado. |
| `Modes::Monitor` | Exibe uma tela de status em tempo real e faz hot-reload da camada de aplicação. |
| `Modes::Test` | Usa uma instância separada de estado de processo voltada para testes automatizados do servidor. |

Em todo modo exceto Test, o master também publica um **tap de logs ao vivo** por instância — um
socket unix ao lado dos arquivos PID ao qual o [`bootgly logs -f`](/guide/logs/overview/) se
anexa. Anexar arma o `Logger::$Tap` no master e em todos os workers; desanexar desarma, então um
servidor que ninguém olha não paga nada. Todo record que o master e seus workers escrevem carrega a
porta vinculada como campo `instance` (estampado em todo modo, Test incluído), então
`bootgly logs --instance=<porta>` isola um servidor tanto no backlog quanto ao vivo.

## Configuração

O `configure()` é variádico sobre value objects **Configs** — um por concern, aplicados em qualquer ordem antes da inicialização.
O transporte vive em `TCP_Server_CLI\Configs`:

| Parâmetro | Tipo | Padrão | Descrição |
|---|---|---|---|
| `host` | `string` | — | Host ou IP em que o socket de escuta será vinculado. |
| `port` | `int` | — | Porta TCP de escuta. |
| `workers` | `int` | — | Número de processos filhos criados via fork. |
| `secure` | `null\|array` | `null` | Opções seguras SSL/TLS de stream context do PHP para sockets TLS. |
| `user` | `null\|string` | `null` | Usuário POSIX para o qual o processo será rebaixado após o bind. |
| `group` | `null\|string` | `null` | Grupo POSIX para o qual o processo será rebaixado após o bind. |
| `maxRequests` | `int` | `0` (= desligado) | Despachos após os quais um worker é reciclado — neste servidor, conexões aceitas. Veja [Reciclagem de workers](#reciclagem-de-workers). |
| `jitter` | `float` | `0.1` | Dispersão do limite próprio de cada worker em torno de `maxRequests`, uma fração de `0` a `1` (`0.1` = ±10%). |
| `maxMemory` | `int\|string` | `0` (= desligado) | Memória real (`memory_get_usage(true)`) acima da qual um worker é reciclado: bytes, ou um tamanho em texto como `'512M'` (lido por `Bytes::parse()`). Precisa ficar abaixo do `memory_limit` — o `start()` recusa um que nenhum worker consegue respeitar (veja [Reciclagem de workers](#reciclagem-de-workers)). |
| `collectors` | `bool` | `false` | Registra as métricas de transporte e de atraso do loop de eventos de cada worker em `Observability::$Instance`. Veja [Métricas](#metricas). |
| `Listeners` | `list<Listener>` | `[]` | Listeners TCP adicionais (`Bootgly\WPI\Interfaces\TCP_Server_CLI\Configs\Listener`) servidos sob o mesmo master e pool de workers. |

```php
use Bootgly\WPI\Interfaces\TCP_Server_CLI\Configs;


$Server->configure(
	new Configs(
		host: '0.0.0.0',
		port: 443,
		workers: 8,
		secure: [
			'local_cert'  => BOOTGLY_ROOT_DIR . '@/certificates/localhost.cert.pem',
			'local_pk'    => BOOTGLY_ROOT_DIR . '@/certificates/localhost.key.pem',
			'verify_peer' => false,
		],
		user: 'www-data',
		group: 'www-data'
	)
);
```

> [!IMPORTANT]
> Todo Configs aceita **apenas named arguments**. Seu primeiro parâmetro é um guard slot que você nunca preenche, então
> um `new Configs('0.0.0.0', 443, 8)` posicional levanta um `TypeError` em vez de vincular silenciosamente os valores errados.

Passar duas instâncias da mesma classe de Configs em uma mesma chamada de `configure()` lança `InvalidArgumentException`, e um
`configure()` que nunca carregou `host`, `port` e `workers` lança `ArgumentCountError`.

### Múltiplos listeners

Passe endpoints extras em `Listeners:` usando `TCP_Server_CLI\Configs\Listener` para servir TCP plano e TLS (ou múltiplas portas/interfaces) a partir de um único master e um único pool de workers:

```php
use Bootgly\WPI\Interfaces\TCP_Server_CLI\Configs;
use Bootgly\WPI\Interfaces\TCP_Server_CLI\Configs\Listener;

$Server->configure(
	new Configs(
		host: '0.0.0.0',
		port: 8080,
		workers: 4,
		Listeners: [
			new Listener(
				port: 8443,
				secure: [
					'local_cert' => BOOTGLY_ROOT_DIR . '@/certificates/localhost.cert.pem',
					'local_pk'   => BOOTGLY_ROOT_DIR . '@/certificates/localhost.key.pem',
				]
			)
		]
	)
);
```

Omitir `host:` em um `Listener` herda o `Configs::$host` primário. Combinações `(host, port)` duplicadas ou sobrepostas por wildcard lançam `InvalidArgumentException` na construção (`port: 0` pode ser repetido para portas efêmeras). Cada `Connection` aceita expõe o índice zero-based `$Connection->listener` (`0` = primário), executa TLS apenas quando o listener que a aceitou define `secure`, e todos os listeners sobrevivem a reload gracioso (`SIGUSR2`, fatiado em lotes `SCM_RIGHTS` quando o total de descritores excede 200), reciclagem de workers, pause/resume e recuperação de workers. Desde a v1.5.9 um reload também adiciona, remove e move listeners: veja [o que um reload aplica](/guide/reload/overview/#o-que-um-reload-aplica-e-o-que-pede-um-restart).

```php
new Bootgly\WPI\Interfaces\TCP_Server_CLI\Configs\Listener (
	Argument $Named = Argument::Undefined, // guard slot — nunca passe
	null|string $host = null,
	null|int $port = null,
	null|array $secure = null
)
```

Somente argumentos nomeados (`port` é obrigatório, `0`–`65535`). Qualquer `passphrase` dentro de `secure` é redigido em dumps de debug e stack traces.

### SSL/TLS

Quando `secure` não está vazio, o servidor armazena o contexto seguro SSL/TLS e executa um handshake TLS para cada conexão aceita. O socket principal de escuta permanece com crypto desabilitado; o handshake acontece em cada objeto de conexão.

> [!NOTE]
> O handshake é executado durante a criação da conexão. Se você espera um volume alto de tráfego TLS, vale medir o custo desse passo no seu workload.

### Rebaixamento de privilégios

Se você fizer bind em portas privilegiadas, pode iniciar como root e depois rebaixar o processo após a criação do socket:

```php
$Server->configure(
	new Configs(
		host: '0.0.0.0',
		port: 443,
		workers: 4,
		secure: [/* ... */],
		user: 'www-data',
		group: 'www-data'
	)
);
```

O Bootgly resolve o UID/GID de destino, inicializa grupos suplementares e então aplica `setgid()` / `setuid()` nessa ordem.

Os workers rodam como esse usuário desde a primeira requisição, então o que eles escrevem no diretório de storage já precisa ser deles. Antes do fork, uma inicialização como root com `user` prepara os diretórios de storage que os workers do nó escrevem — isolados sob `projects/<Name>/storage/` quando um projeto está montado por padrão (ou `<BOOTGLY_STORAGE_DIR>/projects/<slug>/` quando `BOOTGLY_STORAGE_DIR` é definida no ambiente; projetos distintos no mesmo kit seguem isolados em seu próprio diretório) ou diretamente sob `storage/` fora de projeto; o estado de processo (`storage/pids/`) permanece global na raiz do kit. No `HTTP_Server_CLI`, são `sessions` (a chave e os registros de sessão, só para o dono) e `temp/files/downloaded` (os uploads multipart, `Context::upload()` / `BOOTGLY_UPLOADS_DIR`, só para o dono); em todo nó, a árvore de cache própria dos workers, `cache-<uid>` (templates compilados, caches de arquivo padrão), cujos problemas só geram aviso — os workers passam a usar um diretório temporário privado:

| Encontrado | O que acontece |
| --- | --- |
| Ausente | Criado com o modo do nó (`0700` para os três) e entregue ao `user`. |
| Já é do `user`, sem permissão de escrita para grupo ou outros além desse modo | Usado como está — nunca recebe chown de novo. |
| Um diretório de outro dono | O servidor não inicia: registra `Server not started: storage/<nome> is not <user>'s …` com o `chown -R` a rodar e sai com status 1. |
| Do `user`, mas gravável pelo grupo ou por todos | O servidor não inicia e indica o `chmod` a rodar. |
| Um link simbólico, ou algo que não é diretório | O servidor não inicia: o diretório de um worker nunca é um destino escolhido por outra pessoa. |

Um diretório aninhado, como `storage/temp/files/downloaded`, é alcançado primeiro pelos seus ancestrais. O root cria um ancestral ausente como seu (`0755`, qualquer que seja o umask) e entra em cada ancestral pelo inode antes de criar qualquer coisa dentro dele. Um ancestral que já pertence ao `user` encerra o percurso: o root não cria nada abaixo dele, e o que o `user` guarda ali — um link simbólico inclusive — fica com ele; só uma entrada de outro dono abaixo dele impede o servidor de subir, porque os workers não poderiam usá-la. Um ancestral de outro dono, ou um do root gravável pelo grupo ou por outros (tipicamente um `temp/` de uma conta do host montado por bind mount), gera um aviso em vez disso, uma vez: o root não cria nada abaixo dele, e o servidor sobe mesmo assim — os workers não conseguem escrever nesse diretório até o remédio ser aplicado. O aviso o nomeia: o `chown -R` de um ancestral de outro dono, o `chmod go-w` de um do root aberto. Um diretório compartilhado de propósito (um `1777` com sticky bit) pode manter seu modo: entregue o próprio diretório ao `user` à mão — com cada diretório acima dele um em que o `user` consiga entrar — e nada é dito. Um ancestral que é um link simbólico impede o servidor de subir, nomeando o link a trocar por um diretório. Um ancestral do root em que o `user` não consegue entrar (como os diretórios `0700` do root que um servidor com workers como root deixa para trás) também o impede, e essa mensagem dá um remédio único para todos eles — o `chmod 755` de cada ancestral assim, e o `chown -R` do próprio diretório quando ele não é do `user`.

O `storage/cache` não é entregue: código executado como root — um comando de CLI, o runner de testes — lê o que ele guarda. Um ancestral de um diretório de worker que outra conta poderia substituir — um link, que não é do root nem do `user`, ou gravável pelo grupo ou por todos sem o sticky bit — é informado num aviso com o ancestral, a causa e o remédio (`chmod +t <dir>` (`1775`) ou `chmod g-w <dir>` para ancestrais graváveis pelo grupo sem sticky bit; `chmod o-w <dir>` para graváveis por outros; o armazenamento de sessões padrão recusa esse caminho; os caches dos workers vão para um diretório temporário privado; para qualquer outro diretório, quem pode substituir esse ancestral escolhe onde os workers escrevem), uma vez por diretório, mas não impede o servidor de subir. Para `cache-<uid>`, um link que pertence ao root ou ao `user` não é informado por si só: o cache resolve a sua raiz de storage, então o aviso verifica para onde o link leva.

O master se rebaixa logo após o fork; cada worker se rebaixa assim que seu listener está pronto. O master espera até conseguir sinalizar todos os workers (até 5 segundos) antes de o `start()` seguir, então um comando ou um stop enviado logo após o servidor subir chega a todos os workers.

### Reciclagem de workers

Um worker pode ser substituído de propósito, para limitar o que ele acumula numa vida longa — um
vazamento, um cache que só cresce, um heap fragmentado. Dois gatilhos, ambos desligados por padrão:

```php
use Bootgly\WPI\Interfaces\TCP_Server_CLI\Configs;


$Server->configure(
	new Configs(
		host: '0.0.0.0',
		port: 8080,
		workers: 4,
		maxRequests: 5_000, // recicla um worker após cerca de 5 000 conexões...
		jitter: 0.1,        // ...cada worker no seu próprio limite, dentro de ±10% (o padrão)
		maxMemory: '96M'    // ...ou quando sua memória real passar de 96 MiB
	)
);
```

O `maxMemory` precisa ficar abaixo do `memory_limit` do PHP (`128M` por padrão): além desse limite um
worker morre com um erro fatal antes de conseguir reciclar. Aumente o `memory_limit` para usar um teto
maior.

**O que conta é o despacho do nó.** Este servidor conta cada conexão que aceita — TCP puro não tem
fronteira de requisição. O [servidor HTTP](/manual/WPI/HTTP/HTTP_Server_CLI/overview/#reciclagem-de-workers)
conta requisições (cada requisição que uma conexão keep-alive carrega), e o
[servidor WebSocket](/manual/WPI/WS/WS_Server_CLI/overview/) conta conexões. Um único contador vive no
transporte; um nó que conta outra coisa chama `TCP_Server_CLI::count()` uma vez por despacho e o
declara em `DISPATCH`.

**Cada worker sorteia o seu próprio limite** ao subir: a faixa `maxRequests ± jitter` é dividida em
uma banda por worker e cada worker sorteia dentro da sua, então os workers nunca reciclam juntos; um
substituto sorteia de novo. **`maxMemory`** é comparado com `memory_get_usage(true)` a cada despacho —
neste servidor, quando uma conexão é aceita: uma conexão longa que faz a memória do worker crescer não
dispara nada até a próxima chegar. `0` desliga um gatilho; um valor negativo, um `jitter` fora de `0`–`1` ou um tamanho que não é
interpretável lança `InvalidArgumentException` ao construir a Configs.

Quando um gatilho dispara, **o worker antigo e o seu substituto se sobrepõem**: o worker avisa o master
na hora, e o master cria o substituto por fork, no próprio socket de escuta pré-vinculado do slot, de
imediato — o slot nunca fica sem um worker aceitando. Enquanto isso o worker antigo **drena como na
drenagem de um reload**: sai do conjunto de accept, serve as conexões que segura até elas fecharem (no
máximo `drainTimeout`, 30 s, quando as restantes são fechadas) e sai com o status
`TCP_Server_CLI::RECYCLE` (75). O master o recolhe como o worker reciclado que já substituiu — sem um
segundo fork:

```text
NOTICE: Worker (PID: 50609) recycling: 4877 connections reached its limit of 4877; draining...
NOTICE: Worker #2 (PID: 50609) recycling, forking its replacement...
NOTICE: Worker #2 recovered (new PID: 51400)
NOTICE: Worker #2 (PID: 50609) recycled.
```

Quão cedo o master ouve o aviso depende do modo: nos modos Foreground e Daemon ele acorda com o aviso na
hora, no modo Monitor dentro do seu turno de 30 ms, e no modo Interactive — cujo prompt não consegue
esperar por ele — em até 50 ms enquanto a reciclagem está ligada. Um worker que sai antes de o master
ouvi-lo (um sem nada para drenar, por exemplo) é recolhido primeiro e registrado como
`Worker #2 (PID: 50609) recycled, reforking...` — uma reciclagem do mesmo jeito, recriada na hora. Dentro da
barreira de inicialização de um nó (a [inicialização com Auto-TLS do servidor HTTP](/manual/WPI/HTTP/HTTP_Server_CLI/overview/#reciclagem-de-workers)),
o substituto espera a inicialização terminar.

O que o worker antigo devolve antes depende do nó: o [servidor HTTP](/manual/WPI/HTTP/HTTP_Server_CLI/overview/#reciclagem-de-workers)
fecha na hora as suas conexões keep-alive ociosas e manda um GOAWAY ao HTTP/2, o
[servidor WebSocket](/manual/WPI/WS/WS_Server_CLI/overview/) fecha as suas sessões com `1001 Going Away`.
TCP puro não distingue um fluxo ocioso de um prestes a falar, então este servidor mantém cada conexão
até o par fechá-la ou o `drainTimeout` encerrar a drenagem — conexões novas chegam ao substituto
enquanto isso.

**Uma reciclagem nunca multiplica os processos, nem encurta uma drenagem.** Um slot drena um worker
por vez: um substituto criado enquanto o worker anterior do seu slot ainda drena — um download lento, um
stream, um cliente que mantém uma conexão aberta — e que atinge o seu próprio limite nesse meio-tempo
**segura a sua reciclagem**. Ele continua servindo, ainda aceitando, além de `maxRequests` (e além de
`maxMemory`: um teto pode ser ultrapassado por até uma drenagem), até o master avisar que o worker
antigo saiu; então ele recicla na hora, e diz isso. O trabalho em andamento do worker antigo mantém todo
o seu `drainTimeout`:

```text
NOTICE: Worker #2 (PID: 50609) recycled.
NOTICE: Worker (PID: 51400) held its recycle while its slot's previous worker drained; recycling now.
NOTICE: Worker (PID: 51400) recycling: 4919 connections reached its limit of 4919; draining...
```

O worker lê o aviso do master uma vez por segundo. Um aposentado que ainda drena `drainTimeout` + 5 s
após o início da sua reciclagem é encerrado, como um reload limita a sua própria drenagem — um handler
que bloqueia (um sleep, uma chamada sem timeout) impede que o próprio timer de drenagem do aposentado
dispare — e isso também libera a próxima reciclagem do seu slot. Assim um servidor nunca roda mais que
2 × `workers` processos de worker, e um cliente que prende um aposentado só atrasa a próxima reciclagem
do seu slot, em no máximo uma drenagem:

```text
WARNING: Worker #2 (PID: 50609) killed, still draining past its deadline (drainTimeout + 5 s); its replacement serves the slot.
```

Um aposentado continua sendo um dos processos do servidor: os comandos, o `logs -f`, o `stats` e o
`connections` o alcançam, o `status` o conta (`+1 retiring`), o `stop` — e o `project stop`, caso o
master não responda — o encerra, e o estado persistido o lista em `retirees` até ele sair. Uma pausa o
deixa em paz (ele já não aceita nada), e um substituto criado enquanto o servidor está pausado sobe
pausado, até o `resume` — alternar entre os consoles Monitor e Interactive mantém o servidor pausado.

Uma reciclagem nunca é registrada como crash e nunca prolonga a espera crescente do seu slot — ela
encerra uma sequência de crashes, como qualquer worker que serviu. A prova é o aviso, não o status de
saída: um worker que sai com 75 sem ter avisado uma reciclagem (no boot, por exemplo) é um crash como
qualquer outro, com espera crescente se continuar morrendo antes de servir. Uma reciclagem substitui
um worker criado por fork do master em execução; mudanças de código ainda pedem o `reload`. Um
servidor em `Modes::Test` nunca recicla, já que o seu master nunca recria workers.

**Um teto de memória que nenhum worker consegue respeitar é recusado.** O `start()` sai com
`Server not started: maxMemory (…) …` quando `maxMemory` não está acima da memória com que um worker
começa (todo worker reciclaria no primeiro despacho, e cada substituto depois dele), ou não está abaixo
do `memory_limit` (o erro fatal do PHP viria primeiro). Um `reload` nunca derruba uma instância em
serviço por isso — os seus workers antigos já foram drenados: o master novo registra
`Reloaded without a memory ceiling: …` e continua servindo com o teto desligado até o próximo start. Um
worker que o próprio boot — um listener de `Worker::Boot`, por exemplo — leva além de `maxMemory`
continua servindo com o seu teto de memória desligado e registra um erro dizendo isso: nunca um fork
por despacho. E um worker cujo canal de aviso o master não conseguiu criar (faltaram descritores) não
consegue avisar uma reciclagem, nem ouvir o aviso do master: ele registra um aviso e não recicla, em vez
de drenar sem substituto.

### Métricas

`collectors: true` faz cada worker registrar suas métricas de transporte — conexões aceitas,
fechadas, abertas e recusadas por motivo, bytes recebidos e enviados — e o atraso do seu loop
de eventos no registro de observabilidade (`Observability::$Instance`, criado no worker quando nenhum
foi definido):

```php
use Bootgly\ACI\Observability;
use Bootgly\WPI\Interfaces\TCP_Server_CLI\Configs;


Observability::$Instance = new Observability;   // antes do start(): todo worker o herda

$Server->configure(
	new Configs(
		host: '0.0.0.0',
		port: 8080,
		workers: 4,
		collectors: true
	)
);
```

As séries se chamam `server_*` com `transport="tcp"`, mais `event_loop_lag_seconds`; cada worker
mantém os próprios totais e `stats reset` nunca os zera. Com `collectors: false` (o padrão) nada é
registrado e nenhum timer é armado. Veja [Colete métricas de transporte e de atraso do loop](/guide/observability/overview/#colete-metricas-de-transporte-e-de-atraso-do-loop)
para todas as séries e motivos de recusa.

## Handler de Dados

`TCP_Server_CLI` expõe um único método público para registrar o handler:

```php
$Server->on(
	Events::DataReceive,
	function (string $input): string {
		return strtoupper($input);
	}
);
```

O callback é armazenado como handler de dados do lado do servidor e executado pelos workers quando há dados prontos para processamento.

### Contrato de entrada e saída

| Lado | Contrato padrão |
|---|---|
| Entrada | Bytes brutos lidos do socket do cliente. |
| Saída | Bytes brutos escritos de volta no mesmo socket. |
| Contexto de execução | Roda dentro do processo worker que está tratando a conexão. |

Se uma camada de decoder/encoder for instalada, ela pode pré-processar a entrada ou modelar a saída antes do handler. Para a API pública, porém, o modelo mental mais seguro continua sendo “entrada bruta entra, saída bruta sai”.

## Ciclo de Vida do Servidor

O status do runtime segue o ciclo de vida do enum do servidor:

```text
Booting → Configuring → Starting → Running → Paused → Stopping
```

- **Booting** inicializa logger, conexões, event loop e estado do processo.
- **Configuring** armazena host, port, workers e SSL.
- **Starting** inicializa a aplicação, instala sinais e cria os workers.
- **Running** aceita conexões e dirige o event loop.
- **Paused** remove temporariamente o socket de escuta do event loop do worker.
- **Stopping** encerra workers e limpa arquivos de estado do processo.

## Sinais e Comandos CLI

O processo master do servidor expõe uma superfície rica de controle.

| Sinal / comando | Efeito |
|---|---|
| `SIGINT`, `SIGTERM`, `stop` | Para o servidor e encerra os workers. |
| Ctrl-D (Interactive) | Numa linha vazia, para o servidor como `stop`. |
| `SIGTSTP`, `pause` | Só no modo Interactive — `Daemon` e `Foreground` ignoram `SIGTSTP`. Pausa o serving: os workers saem do accept enquanto o master continua supervisionando (workers que morrem seguem sendo reforkados) e o console permanece interativo. `bootgly project show` reporta a instância como `paused`. No modo Monitor, SIGTSTP troca para Interactive. |
| `SIGCONT`, `resume` | Retoma um servidor pausado: os workers voltam ao accept e o status retorna a Running. Um worker cujo socket de escuta não consegue voltar ao selector (as entradas estão ocupadas por esperas de dependências) registra uma mensagem crítica, continua Paused e tenta de novo a cada segundo até entrar — ele nunca reporta Running sem aceitar nada. Um `pause` cancela uma nova tentativa pendente e o worker continua Paused; um `resume` bem-sucedido também a cancela. |
| `SIGUSR2`, `reload` | [Recarrega](/guide/reload/overview/) de forma graciosa o código e a configuração, inclusive listeners alterados (desde a v1.5.9). |
| `SIGIOT`, `connections` | Imprime informações das conexões ativas. |
| `SIGIO`, `stats` | Imprime estatísticas de conexões e tráfego; `stats reset` as zera. |
| `status` | Renderiza uma visão geral do estado do servidor no terminal. |
| `monitor` | Entra no modo de monitoramento em tempo real. |
| `check jit`, `error on/off` | Utilidades operacionais e de debugging. |

> [!NOTE]
> Os comandos interativos são, principalmente, recursos do processo master. Os workers continuam focados em I/O e tratamento de conexões.

## Arquitetura Master / Worker

O servidor usa uma arquitetura clássica baseada em `fork()`:

```text
Processo master
├── Worker #1 → bind do socket → event loop
├── Worker #2 → bind do socket → event loop
├── …
└── Worker #N → bind do socket → event loop
```

- O **master** instala sinais, salva o estado do processo, monitora workers e recria um substituto se algum cair — com espera crescente para um slot cujos workers continuam morrendo no boot — ou reciclar — criando o substituto assim que o worker avisa a reciclagem, enquanto o antigo drena (um aposentado por slot: a próxima reciclagem do slot espera por ele, e ele é encerrado após o seu prazo) — registrado como reciclagem. Um reload cujo fork do relay é recusado é abortado, e o servidor continua servindo.
- Cada **worker** cria seu próprio socket de servidor com `SO_REUSEPORT` e entra no event loop compartilhado — [Poll](/manual/WPI/Events/Poll/overview/) automaticamente no PHP 8.6+ (`Io\Poll`), ou [Select](/manual/WPI/Events/Select/overview/) no PHP 8.5. O worker entrega os sinais do servidor a esse loop, que executa os handlers entre callbacks.
- Os sockets aceitos são encapsulados em objetos de conexão que acompanham peer remoto, timers, escritas e status da conexão.

As opções de socket configuradas por padrão incluem:

- `backlog: 102400`
- `so_reuseport: true`
- `ipv6_v6only: false`
- `SO_KEEPALIVE`
- `TCP_NODELAY`

Dados urgentes do TCP (`MSG_OOB`) não têm suporte: o data handler em geral não recebe o byte urgente, mas o
recebe como dado comum quando outro byte urgente chega depois dele antes de o servidor ler. No PHP
8.6+ os bytes atrás dele [podem esperar pelos próximos do peer](/manual/WPI/Events/Poll/overview/#prontidao-edge-triggered-no-epoll).

## Event Loop e Conexões

Cada worker adiciona o socket principal de escuta ao event loop com um evento de aceite/conexão. Os peers aceitos passam então a ser monitorados para leitura e escrita.

O loop ativo informa sua capacidade de admissão via `$Event->capacity` (`Bootgly\WPI\Events\Capacity`): `Select::CAPACITY` (`1000` entradas por tabela) no `Select` (PHP 8.5), ou o orçamento restante de `RLIMIT_NOFILE` do processo (sem teto `FD_SETSIZE`) no `Poll` (PHP 8.6+), compartilhado entre os sockets de clientes e o próprio I/O de dependências do worker — esperas deferred de banco/KV, o cliente HTTP embarcado. `TCP_Server_CLI::$headroom` (padrão `32`; os servidores HTTP e WebSocket o expõem como `headroom:` nas suas Configs) mantém essa quantidade de entradas livre descartando clientes quando um worker já segura `$Event->capacity − headroom` conexões (`968` no `Select`), antes de `$maxConnections` quando este é maior. O socket de escuta do worker ocupa uma dessas entradas (o relay de broadcast de um worker WebSocket, mais uma), então dimensione-o para pelo menos a soma dos `pool.max` dos resources do worker mais uma para o socket de escuta (e mais uma para o relay); `0` o desativa, e ele é limitado para que um worker sempre admita clientes. Um descriptor fechado enquanto ainda registrado — uma sessão de dependência derrubada enquanto outro Fiber aguarda o socket dela — é removido do loop e quem o aguardava é retomado para observar o fechamento, em vez de derrubar o worker.

Na camada de conexão, o Bootgly acompanha:

- IP e porta remotos
- instante de criação e último uso
- estado do handshake TLS
- contadores de escrita e estatísticas globais de leitura/escrita
- expiração por ociosidade, semeada por `TCP_Server_CLI::$connectionIdleTimeout` (padrão `15` segundos; `0` desativa a expiração por ociosidade; o servidor HTTP o expõe como `new HTTP_Server_CLI\Configs(connectionIdleTimeout: ...)`) — fecha uma conexão estabelecida após essa janela sem escrita concluída do servidor, sem progresso de entrada `>= 4 KiB` (excluindo cabeçalhos HTTP/1.1 incompletos e decoders de descarte/ociosos — gotejamentos abaixo de `4 KiB` por intervalo não renovam o lease) e sem trabalho pendente retido nela (`Ownership`, como um `Response::defer()` estacionado ou SSE); desde a v1.3.0 ela roda na varredura de supervisão do worker, sem um timer por conexão (veja [Supervisão de conexões](#supervisão-de-conexões))
- verificações opcionais de blacklist

A saída que um peer ainda não leu fica em memória até o socket drenar, cobrada pelo que o alocador do PHP gasta para mantê-la (uma string acima de cerca de 680 KiB é cobrada como um chunk inteiro de 2 MiB), contra dois tetos: `TCP_Server_CLI::$maxPendingBytes` (12 MiB) por conexão e `TCP_Server_CLI::$maxWorkerPendingBytes` (64 MiB) por worker — o orçamento de memória do worker, no qual os servidores HTTP e WebSocket também cobram os seus corpos de requisição, mensagens inacabadas e cache de rotas. Uma escrita que não cabe derruba aquela conexão. Na partida, o orçamento do worker é reduzido para metade do `memory_limit`, com um aviso, quando é maior; `memory_limit = -1` o mantém.

Desde a v1.5.0, quando uma leitura traz várias requisições completas — requisições HTTP/1.1 que um cliente envia em pipeline, vários streams HTTP/2, vários frames WebSocket — o servidor **agrupa** as respostas a elas e as escreve juntas ao fim da leitura, na ordem das requisições, em vez de uma escrita por resposta. Uma leitura que traz uma só requisição escreve a resposta na hora, como antes. Uma resposta entra no grupo só enquanto os bytes retidos ficam dentro de 64 KiB e menos de 1 ms se passou desde que a primeira foi retida; a resposta que passa de um desses limites é escrita na hora, atrás das retidas (uma maior que 64 KiB numa escrita própria, então nunca é copiada). Também não é retida uma resposta que um peer que para de ler não poderia deixar pendente, junto com as respostas retidas antes dela, sob os dois tetos acima: ela é escrita na hora e, se essa escrita não couber, a conexão cai antes de as requisições seguintes serem decodificadas. Nenhum timer envia uma resposta retida: ela espera as requisições seguintes da mesma leitura serem respondidas (ou adiadas), então um handler lento para uma delas atrasa as respostas anteriores pelo próprio tempo. Uma resposta retida também não avisa o servidor de que o peer foi embora: um cliente que fecha ou reseta a conexão é notado pela escrita das respostas retidas (ou pela leitura seguinte), então as requisições daquela leitura ainda são respondidas — no máximo uma leitura de trabalho para um peer que saiu. Os contadores de `stats` contam operações de escrita: um lote agrupado é uma escrita.

### Supervisão de conexões

Desde a v1.3.0 as verificações periódicas das conexões de um worker rodam em uma única **varredura de supervisão**: o ticker de um segundo do loop do worker a executa, e ela roda a verificação de toda conexão cuja vez chegou — um despertar para o worker inteiro, seja qual for o número de conexões. A expiração por ociosidade é essa verificação por padrão. Uma verificação customizada a cada `N` segundos cai entre `N` e `N+1` segundos depois da anterior; a expiração por ociosidade padrão acompanha escritas concluídas e progresso de entrada `>= 4 KiB` em cada varredura de um segundo, de modo que o corte cai entre `N` e `N+1` segundos após a última atividade observada. Deadlines de protocolo (como os deadlines HTTP/1.1 de `5 s` para cabeçalhos, `30 s` para chunked / `5 s` para trailers e `60 s` para corpos `Content-Length` / `multipart/form-data`) também são verificados nessa varredura e continuam aplicados mesmo quando `connectionIdleTimeout` é `0`.

Um protocolo com a sua própria regra para saber se o peer continua vivo coloca a sua verificação no lugar da expiração por ociosidade com `Connection::watch()` — o servidor WebSocket faz isso para o seu supervisor de ping/pong:

```php
// $Connection — a conexão que o seu protocolo atende (um decoder a lê de `$Package->Connection`)
$Check = static function () use ($Connection): void {
   // roda a cada 20 segundos (20 a 21; a primeira de 19 a 21 a partir de agora) até a conexão fechar:
   // chame $Connection->close() quando a sua regra falhar
};

if ($Connection->watch(20, $Check) === false) {
   // um loop sem timers recorrentes: nada foi instalado — agende a verificação você mesmo
}

// Quando o seu protocolo não precisar mais dela
$Connection->watch(0);
```

Sem uma verificação, `watch()` roda a expiração por ociosidade — `$Connection->watch($Connection->expiration)` devolve a configurada — e `watch(0)` para a verificação periódica; fechar a conexão também a para. `$Connection->due` é o segundo de relógio da próxima verificação, `0` enquanto a conexão não tem nenhuma na varredura. Em uma event loop customizada sem [timers recorrentes](/guide/timers/overview/) não há varredura: pedida uma verificação, `watch()` responde `false` e não instala nada, e a expiração por ociosidade volta a uma tarefa estática do `Timer` por conexão, como antes da v1.3.0.

`Connections::supervise()`, `Connections::release()`, `Connections::sweep()` e `Connection::inspect()` são a engrenagem da própria varredura — `watch()` e o worker os chamam; o código da aplicação, não.

Veja `Connection` e `Packages` para os detalhes de nível mais baixo.

## Exemplo Completo

```php
use Bootgly\API\Projects\Project;
use Bootgly\API\Endpoints\Server\Modes;
use Bootgly\WPI\Interfaces\TCP_Server_CLI;
use Bootgly\WPI\Interfaces\TCP_Server_CLI\Configs;
use Bootgly\WPI\Interfaces\TCP_Server_CLI\Events;


return new Project(
	name: 'Demo TCP Server CLI',
	description: 'Demonstration project for Bootgly TCP Server CLI',
	version: '1.0.0',
	author: 'Bootgly',
	exportable: true,

	boot: function (array $arguments = [], array $options = []): void
	{
		$Server = new TCP_Server_CLI(Mode: match (true) {
			isset($options['f']) => Modes::Foreground,
			isset($options['i']) => Modes::Interactive,
			isset($options['m']) => Modes::Monitor,
			default => Modes::Daemon
		});

		$Server->configure(
			new Configs(
				host: '0.0.0.0',
				port: getenv('PORT') ? (int) getenv('PORT') : 8080,
				workers: 12
			)
		);

		$Server->on(
			Events::DataReceive,
			static fn ($input) => "HTTP/1.1 200 OK\r\nServer: Bootgly\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Length: 13\r\n\r\nHello, World!"
		);

		$Server->start();
	}
);
```

## Referência

### Connection

`Bootgly\WPI\Interfaces\TCP_Server_CLI\Connections\Connection` — uma conexão aceita.

```php
watch (int $interval, null|Closure $Check = null) : bool
```

Roda uma verificação periódica da conexão na varredura de supervisão do worker, a cada `$interval` segundos inteiros — a primeira entre `$interval - 1` e `$interval + 1` segundos a partir de agora, já que o segundo em que vence é contado no relógio de parede — no lugar da verificação em vigor. Sem `$Check`, a verificação é a expiração por ociosidade. A varredura roda uma vez por segundo, então uma verificação cai entre `$interval` e `$interval + 1` segundos depois da anterior. Um `$interval` não positivo, ou uma conexão que está fechando ou fechada, para a verificação periódica e responde `true`, em qualquer loop. Fora isso, retorna `true` quando a verificação fica instalada, e `false` quando o loop do worker não tem timers recorrentes: nada foi instalado, e quem chamou mantém um `Timer` estático no lugar.

```php
public private(set) int $due
```

O segundo de relógio (um valor de `time()`) da próxima verificação periódica da conexão na varredura; `0` enquanto ela não tem nenhuma ali.
