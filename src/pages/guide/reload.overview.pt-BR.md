# Reload

O `project reload` faz um **hot-reload gracioso** de um servidor em execução: ele drena as
requisições em andamento e então re-executa o processo master em uma imagem PHP nova, de modo
que toda a sua aplicação — closures de rota **e** classes autocarregadas — é recarregada do
disco. O master mantém o mesmo PID, e nenhuma requisição em andamento é descartada.

Use-o para publicar uma mudança de código em um servidor em execução sem um stop/start completo
e sem perder nenhuma requisição.

## Recarregar um servidor em execução

Inicie um servidor e recarregue-o após editar seu código:

```bash
# Inicie o projeto (daemon por padrão; -f foreground, -m monitor)
bootgly project Demo/HTTP_Server_CLI start

# ...edite seus handlers de rota / código do projeto...

# Reload gracioso — código novo no ar, mesmo PID do master, sem requisições perdidas
bootgly project Demo/HTTP_Server_CLI reload
```

O servidor responde `HTTP 200` antes, durante (para as requisições já em andamento) e depois do
reload. Enquanto isso, uma conexão **nova** não é recusada: ela espera na fila de escuta, e os
workers novos a respondem. Ela espera o tempo que o último worker antigo leva para sair — cerca de
meio segundo quando não há requisição em andamento (veja
[O que acontece com as conexões abertas](#o-que-acontece-com-as-conexões-abertas)).

Dentro de uma sessão interativa (`start -i`), digite o comando diretamente:

```text
reload
```

## O que acontece no reload

1. O master recebe o sinal de reload (`SIGUSR2`).
2. **Checagem de preflight (desde a v1.6.0).** Antes de drenar qualquer worker (TCP), parar os
   workers (UDP) ou encerrar o certificador do Auto-TLS, o master sobe a nova imagem em disco
   dentro de um processo filho isolado e somente-leitura até a entrada de `Server::start()` (limite
   configurável em `TCP_Server_CLI::$preflightTimeout` ou `UDP_Server_CLI::$preflightTimeout`,
   padrão `10` segundos). Isso valida sintaxe PHP, configuração, listeners duplicados, arquivos
   estáticos `secure:` de certificado/chave TLS, opções (`options`) do Auto-TLS (em modo
   somente-leitura — usando o certificado guardado quando existe, ou um certificado autoassinado
   descartável fora do store quando ainda não há certificado, tentando uma segunda vez com 3072 bits
   quando a chave configurada do Auto-TLS tem 3072 bits ou mais), permissão de escrita do `path` e
   de um `challenges` externo do Auto-TLS sem criar diretórios, e consistência e permissão de
   escrita da pasta de estado sem abrir portas, sem disparar `Project.Shutdown` e **sem executar
   callbacks `register_shutdown_function()` da aplicação** enquanto o servidor no ar atende. Se
   algum arquivo PHP carregado for modificado durante a própria janela do preflight, o preflight é
   repetido automaticamente uma vez antes de drenar os workers. Durante a espera do preflight, o
   master continua supervisionando e repondo workers que morram. Se o preflight falhar, o reload é
   abortado com o motivo no log (priorizando um canal de erro dedicado para que saídas verbosas na
   partida não escondam erros de sintaxe) enquanto o servidor em execução continua atendendo
   normalmente.
3. Cada worker para de aceitar novas conexões, fecha as que ninguém está usando, **conclui suas
   requisições em andamento** (drain gracioso) e depois sai. Novas conexões esperam na fila de
   escuta até o último worker antigo sair. Após `drainTimeout` segundos (padrão `30`), os workers
   saem e qualquer requisição ainda em andamento é cortada; um worker travado que não tenha saído é
   encerrado à força 5 segundos depois.
4. Nos servidores TCP, se algum arquivo carregado durante o preflight mudou no disco enquanto os
   workers drenavam, o master executa uma nova checagem rápida antes de trocar a imagem; se a
   versão alterada falhar, o reload é abortado e o master sobe de volta os workers a partir da
   imagem atual em memória para que a versão anterior continue atendendo. Caso contrário, o master
   substitui a própria imagem de processo por uma nova (`pcntl_exec`) usando o comando com que foi
   iniciado, inclusive as opções do PHP (`-d`, `-c`, `-n`). Como a imagem de processo é
   substituída, o PHP relê cada arquivo do disco — é por isso que as classes recarregam, o que um
   reboot in-place não consegue fazer — e lê o `php.ini` de novo.
5. O master novo assume os sockets de escuta do antigo, aplica a configuração como ela está agora e
   cria por fork novos workers rodando o código novo.

O PID do master nunca muda, então arquivos de PID, `project status` e qualquer supervisor
continuam válidos.

## O que um reload aplica, e o que pede um restart

O master novo executa de novo o `configure()` do seu projeto, então um reload também aplica uma
configuração alterada. Desde a v1.5.9 isso inclui os listeners — antes, um reload depois de qualquer
mudança neles encerrava o servidor:

| Mudança | Em um reload |
|---|---|
| Código, `php.ini`, número de workers, limites, opções de TLS | Aplicada |
| Um listener adicionado, removido ou em outra posição | Aplicada. Um listener cujo host e porta não mudaram mantém o seu socket e os clientes que esperam na sua fila |
| O host ou a porta de um listener | Aplicada: o endereço antigo é fechado e o novo é aberto |
| O host ou a porta do listener primário | Aplicada. A porta dá nome à instância: daí em diante é `project reload <nome> <porta nova>` |
| A porta do primário, em um servidor iniciado como root com um `user` | Atendida, mas só um **restart** completa a mudança: veja [quando o endereço primário não pode ser assumido](#quando-o-endereço-primário-não-pode-ser-assumido) |
| Um endereço novo abaixo da porta 1024, em um servidor iniciado como root com um `user` | **Restart.** Só o root faz o bind, e o master em execução não é mais root |
| Auto-TLS adicionado, removido, a sua porta de validação ou o host dos seus listeners | Aplicada: a porta de validação os acompanha. Em um servidor iniciado como root com um `user`, **adicionar** o Auto-TLS pede um restart: o reload não consegue criar o diretório do certificado, e encerra o servidor. Um host novo para uma porta de validação abaixo de 1024 também pede: ela fica no host anterior, com um registro crítico |
| `user` ou `group` | **Restart.** Um servidor que abriu mão dos privilégios não consegue assumir outra identidade: ele segue com a que tem e registra um aviso a cada reload enquanto a configuração pedir outra |
| Opções do PHP do comando de início (`-d`) e as suas variáveis de ambiente | **Restart**: o reload mantém as do início |

Um listener adicional em que o bind falha — inclusive uma porta já ocupada por outro servidor Bootgly,
testada de forma exclusiva sem `SO_REUSEPORT` desde a v1.6.0 — fica de fora, e os outros respondem. O servidor
avisa com um registro crítico: `Reloaded without the listener 0.0.0.0:8443: it could not be bound.` Um Auto-TLS
que só esse listener usa pausa junto com ele.

O próximo reload tenta o endereço de novo. Depois de mudar um endereço, leia o log ou consulte o
endereço novo antes de apontar clientes para ele: o `project reload` informa que o sinal foi enviado,
não o que resultou dele.

### Quando o endereço primário não pode ser assumido

A porta do primário dá nome à instância: aos seus arquivos de estado e ao seu lock. O servidor fica no
endereço primário anterior quando outro processo ocupa o novo, quando só o root faz o bind nele, quando
outra instância tem a porta, ou quando o servidor foi iniciado como root com um `user` e a porta mudou —
ele não consegue mais criar os arquivos de outra instância.

Nenhum endereço é atendido com as opções de outro:

| Endereço | Depois do reload |
|---|---|
| O primário anterior, que a configuração nova traz como listener adicional | Responde com as opções configuradas para ele agora |
| O primário anterior, que a configuração nova não traz | Segue como antes: as mesmas opções de TLS, certificado e protocolo — com o código novo |
| O primário novo, quando o bind é possível | Responde como configurado, como listener adicional |
| O primário novo, quando outro processo ou outra instância o tem, ou só o root faz o bind nele | Não responde |
| Os outros listeners | Respondem como configurado |

O log diz qual é o caso e como cada endereço responde:

```text
Reloaded on the former address 0.0.0.0:443, not on 0.0.0.0:80: it could not be bound. 0.0.0.0:443 answers
over TLS, as before the reload; 0.0.0.0:80 has no listener. The next reload tries it again; a server
launched as root takes a restart.
```

Esse registro é crítico. Ele é um aviso (`Reloaded with … still the primary listener`) quando todos os
endereços respondem como configurado e só o nome da instância não mudou — dois listeners que trocaram de
lugar, por exemplo. Até um restart, use a porta anterior nos comandos: `project reload <nome> <porta>`.

Três casos encerram o servidor, com um registro crítico (`Server ended by the reload`), porque seguir
poderia expor um endereço:

- o primário anterior responderia em texto puro por um endereço que a configuração nova protege com TLS —
  de `0.0.0.0:80` em texto puro para `127.0.0.1:80` com TLS, em um servidor que não consegue fazer o bind;
- ele responderia com TLS por um endereço que a configuração nova protege com outras opções de TLS — um que
  agora pede certificado de cliente, por exemplo. Os arquivos do certificado e os protocolos não contam;
- o servidor rodava uma versão anterior à v1.5.9, que não informa o que o seu endereço primário atendia, e
  a configuração nova não traz esse endereço.

Nos dois primeiros casos, dois endereços na mesma porta contam como o mesmo quando um deles é um nome de host.

Um servidor iniciado como root com um `user` precisa de um restart para fechar o seu endereço primário:
quando você o remove da configuração e outra porta passa a ser a primária, o endereço anterior continua
aberto, com o registro crítico acima.

Um endereço anterior que manteve um certificado do Auto-TLS só continua a renová-lo quando a configuração
nova tem Auto-TLS com os mesmos domínios e opções. Caso contrário, o certificado fica como está até expirar.

Um reload também devolve o console ao modo com que o servidor foi iniciado: um servidor iniciado com
`-i` e trocado com `monitor` volta a ser interativo.

## O que acontece com as conexões abertas

Um servidor HTTP ou WebSocket espera o trabalho em andamento, nunca uma conexão que não carrega
nenhum. Um servidor TCP raw não consegue distinguir as duas, então espera por ambas:

| Conexão aberta | Em um reload |
|---|---|
| HTTP/1.1, ociosa entre duas requisições | Fechada na hora; o cliente reconecta aos workers novos |
| HTTP/1.1, aberta e nunca usada (o preconnect de um navegador, o pool de um proxy) | Fechada na hora, também sobre TLS depois de concluído o handshake |
| HTTP/1.1, com uma requisição em andamento — recebida pela metade, no handler, adiada, um upload, um download | A requisição é concluída, e então a conexão termina. Uma requisição que chega ao handler durante o drain é respondida com `Connection: close`, então um cliente que nunca para de pedir (um proxy reverso ocupado) recebe a sua resposta e reconecta |
| HTTP/2 | Um `GOAWAY` na hora. Os streams abertos terminam; um stream aberto depois é recusado (`REFUSED_STREAM`: o cliente o repete em uma conexão nova); a conexão fecha com o seu último stream |
| Server-Sent Events e outros streams sem fim definido | Continuam até o `drainTimeout` cortá-los; o `EventSource` do navegador reconecta sozinho |
| Sessão WebSocket | Fechada na hora com `1001 Going Away` |
| Servidor WebSocket (`WS_Server_CLI`), aberta sem nunca ter iniciado o handshake | Fechada na hora |
| Servidor WebSocket, no meio do handshake | O handshake é concluído, e então a sessão é fechada com `1001 Going Away` |
| Servidor TCP raw | Mantida até o par fechá-la, ou até o `drainTimeout`: o servidor não consegue distinguir um stream ocioso de um prestes a falar |

"Na hora" deixa espaço para uma requisição que já está a caminho: uma conexão aberta ou usada há um
instante recebe um quarto de segundo para falar. Uma requisição que já começou a chegar é esperada,
também sobre TLS.

Portanto um reload dura o que durar o trabalho em andamento mais longo, no máximo `drainTimeout`, e os
clientes novos esperam esse tempo. Um stream de eventos não termina sozinho: ele segura **todo** reload
pelo `drainTimeout` inteiro. Se o seu projeto mantém streams abertos, dê ao drain um limite menor, em
segundos, antes de o servidor iniciar:

```php
use Bootgly\WPI\Interfaces\TCP_Server_CLI;

TCP_Server_CLI::$drainTimeout = 5;
```

### Prazo da checagem de preflight :version="v1.6.0";

Se a sua aplicação aquece caches ou executa uma inicialização mais demorada antes de chamar
`Server::start()` e leva mais do que o padrão de 10 segundos do preflight, aumente
`$preflightTimeout` (em segundos) antes de iniciar o servidor:

```php
use Bootgly\WPI\Interfaces\TCP_Server_CLI;

TCP_Server_CLI::$preflightTimeout = 20;
```

Em um servidor UDP (`UDP_Server_CLI`), configure a propriedade correspondente antes de chamar
`start()`:

```php
use Bootgly\WPI\Interfaces\UDP_Server_CLI;

UDP_Server_CLI::$preflightTimeout = 20;
```

O master em execução aplica o seu próprio `$preflightTimeout` durante um reload, então alterar esse
valor exige parar e iniciar o servidor uma vez antes de reloads posteriores usarem o novo prazo.

## Reload vs restart

```bash
bootgly project <nome> reload    # gracioso: drena em andamento, re-exec, sem requisições perdidas
bootgly project <nome> restart   # bruto: stop e start (derruba conexões, breve downtime total)
```

Prefira `reload` para publicar código em um servidor no ar. Use `restart` apenas quando quiser
um cold start limpo.

## Ressalvas

- **Uma janela sem respostas (espera e corte no drain).** As requisições em andamento são
  concluídas e as novas conexões esperam na fila de escuta em vez de serem recusadas, mas nenhuma
  porta do servidor responde a um cliente novo até o último worker antigo sair e os workers novos
  subirem. Isso não é zero-downtime com sobreposição: uma requisição lenta, um download, um upload
  ou um stream longo faz todo cliente novo esperar por ele até o `drainTimeout` (padrão `30`
  segundos), e qualquer requisição ainda em andamento quando o `drainTimeout` vence é cortada (com
  teto de encerramento forçado 5 segundos depois para workers bloqueados).
- **Um cliente que abre uma porta TLS e não diz nada** — uma conexão TCP que nunca inicia o seu
  handshake — segura o reload até o `TCP_Server_CLI::$handshakeTimeout` (10 segundos) fechá-la.
- **Escopo do preflight e boot duplo.** Desde a v1.6.0, tanto reloads TCP (`HTTP_Server_CLI`,
  `WS_Server_CLI`, `TCP_Server_CLI`) quanto UDP (`UDP_Server_CLI`) passam pelo preflight: um erro
  de sintaxe, uma classe que falta, uma configuração que lança exceção, um listener duplicado, um
  `die()`/`exit()` precoce, uma pasta de estado sem escrita, um arquivo estático `secure:` de
  certificado/chave TLS inválido, opções (`options`) inválidas no Auto-TLS (mesmo antes de existir
  certificado guardado), um `path` ou `challenges` externo do Auto-TLS sem escrita, ou uma versão
  nova cuja pasta de estado difira da do servidor em execução abortam o reload mantendo o servidor
  no ar. Funções `register_shutdown_function()` da aplicação não executam no processo de preflight
  em si (nem no reload aceito nem no recusado); fluxos `tmpfile()` e `php://temp` em disco abertos
  na partida são fechados antes do encerramento do preflight para que sejam removidos de `TMPDIR`,
  enquanto um `SplTempFileObject` ou um preflight interrompido por exceder `$preflightTimeout`
  podem deixar o arquivo temporário para trás. Se o código de boot criar um filho com
  `pcntl_fork()`, esse filho sai normalmente e executa os callbacks de encerramento que herdou,
  como em qualquer partida. Arquivos PHP carregados que mudem durante o próprio preflight
  disparam no máximo uma nova checagem automática antes de drenar os workers (limite de 1 para que
  aplicações que regravam cache não entrem em loop), e arquivos modificados no disco durante a
  drenagem dos workers TCP disparam uma nova checagem pós-drenagem com retorno dos workers da
  imagem em memória se a versão alterada falhar. Tenha três cuidados em mente: (1) o código de boot
  antes de `Server::start()` executa **duas vezes** por reload (uma no preflight e outra no re-exec
  real), então mantenha a inicialização sem efeitos colaterais ou proteja-os quando
  `getenv('BOOTGLY_RELOAD_PREFLIGHT') !== false`; (2) o preflight é limitado por `$preflightTimeout`
  (padrão `10` segundos) e não enxerga código carregado sob demanda após `Server::start()` (por
  exemplo, na primeira requisição); (3) as checagens de alteração de arquivo vigiam apenas arquivos
  PHP carregados via `include`/`require` (`get_included_files()`) — arquivos de dados lidos direto
  do disco (como configurações JSON ou `.env`) não são vigiados nem durante o preflight nem durante
  a drenagem.
- **Deploy por link simbólico.** O `reload` preserva tanto o diretório de partida invocado (`PWD`
  ou, sob `WorkingDirectory` do systemd sem `PWD`, o diretório ancestral correspondente de um
  `argv[0]` absoluto) quanto o caminho de entrada invocado (`argv[0]`) sem resolver links
  simbólicos, e o comando `bootgly` aceita invocações por link (incluindo
  `cd atual && php bootgly project <Nome> start`, `php atual/bootgly project <Nome> start`, um link
  em outra pasta apontando para `atual/bootgly` e unidades `systemd` com
  `WorkingDirectory=/caminho/para/atual` e `require` relativos). Deploys atômicos por troca de link
  em que `atual` passa a apontar de `versoes/1` para `versoes/2` carregam a versão nova no `reload`
  e fecham o descritor do script anterior. Quando cada versão carrega a própria cópia do Bootgly (e
  portanto a própria pasta `storage/` padrão), defina `BOOTGLY_STORAGE_DIR` apontando para uma pasta
  compartilhada **fora** das versões antes de iniciar o servidor: o master em execução entrega a sua
  trava de estado ao processo recarregado, então o preflight aborta qualquer reload cuja nova versão
  aponte para outra pasta de estado em vez de derrubar o servidor no ar.
- **Opções do PHP.** Desde a v1.5.6, um reload mantém as opções do PHP com que o servidor foi iniciado:
  as de `php -d … bootgly project <nome> start` e as que o comando global `bootgly` acrescenta para o
  OPcache e o JIT. Um valor definido ali vence o `php.ini`, então um valor novo pede um `restart`, que usa
  as opções do comando com que você o executa. O reload que leva a v1.5.6 a um servidor iniciado por uma
  versão anterior ainda as perde: nesse servidor, use `restart`. Onde o PHP não consegue ler o `/proc` —
  no macOS, ou com um `open_basedir` que deixa `/proc` de fora —, o Bootgly recorre uma vez no início a
  `ps -ww -o args= -p <PID>` desde que nenhuma opção contenha espaço; quando o `ps` não está disponível
  ou uma opção contém espaço, defina essas opções no `php.ini`.
- **OPcache em produção.** O reload re-executa em um novo processo, que normalmente relê os
  arquivos do disco. Se você roda OPcache com `opcache.validate_timestamps=0` (comum em
  produção), o novo processo pode ainda servir bytecode em cache — resete o OPcache no deploy,
  ou mantenha a validação de timestamps ligada, para que o reload realmente pegue o código novo.
- **Reload automático em mudança de arquivo** (observar o projeto no disco e recarregar quando
  ele muda) ainda não está ligado; `reload` é o gatilho explícito e canônico.

## Referência

```bash
bootgly project <nome> reload
```

Envia `SIGUSR2` ao processo master do projeto, que executa o re-exec gracioso descrito acima.
Exige que o projeto esteja em execução; imprime um erro caso não esteja.

```text
reload
```

O comando de modo interativo (disponível sob `start -i`). Sinaliza o master do servidor atual
para recarregar — comportamento idêntico ao `project <nome> reload`.

```php
\Bootgly\WPI\Interfaces\TCP_Server_CLI::$preflightTimeout = 10;
```

Segundos que o master aguarda o processo filho de preflight do reload subir a nova imagem até
`Server::start()` (limitado entre `1` e `86400` segundos). Se o prazo expirar, o reload é abortado com
uma mensagem de log citando esta propriedade e o servidor em execução segue atendendo. Vale o valor
do master em execução durante o reload, então aumentá-lo exige parar e iniciar uma vez antes de
reloads posteriores usarem o novo prazo. Aplica-se a `TCP_Server_CLI`, `HTTP_Server_CLI` e
`WS_Server_CLI`. Desde a v1.6.0.

```php
\Bootgly\WPI\Interfaces\UDP_Server_CLI::$preflightTimeout = 10;
```

Segundos que o master de `UDP_Server_CLI` aguarda o processo filho de preflight do reload subir a
nova imagem até `Server::start()` (limitado entre `1` e `86400` segundos). Se o preflight falhar ou
estourar o prazo, o reload é abortado e os workers UDP em execução continuam atendendo sem
interrupção. Vale o valor do master em execução durante o reload, então aumentá-lo exige parar e
iniciar uma vez antes de reloads posteriores usarem o novo prazo. Desde a v1.6.0.

```php
\Bootgly\WPI\Interfaces\TCP_Server_CLI::$stopTimeout = 5;
```

Segundos que cada worker recebe para concluir suas requisições em andamento no `SIGTERM` (enviado
só ao master, como faz o `docker stop`, ou ao grupo de processos inteiro, como faz o `systemctl stop`
com `KillMode=control-group`). Os listeners fecham na hora para que conexões novas sejam recusadas
imediatamente; conexões ociosas são fechadas com o mesmo drain do `reload`, e workers restantes são
encerrados à força ao fim do limite (mantendo folga abaixo dos 10 segundos do `SIGKILL` do
`docker stop`). Um segundo `SIGTERM` ou um `SIGINT` corta o drain na hora; definir `0` restaura a
parada imediata. Aplica-se aos servidores HTTP, WebSocket e TCP raw.

```php
\Bootgly\WPI\Interfaces\TCP_Server_CLI::$drainTimeout = 30;
```

Segundos que cada worker recebe para concluir suas requisições em andamento durante um reload.
Quando eles acabam, o worker sai e o que ainda estiver aberto é cortado; o master encerra à força um
worker que não tiver saído 5 segundos depois. Aumente para requisições longas; diminua para um reload
mais rápido e agressivo. Aplica-se aos servidores HTTP, WebSocket e TCP raw. (UDP é sem conexão
e não tem fase de drain.)

A mesma drenagem aposenta um único worker quando a [reciclagem de workers](/manual/WPI/HTTP/HTTP_Server_CLI/overview/#reciclagem-de-workers)
(`maxRequests`, `maxMemory`) o substitui, então o `drainTimeout` também limita uma reciclagem —
embora o substituto já esteja servindo então: o master o cria por fork quando a reciclagem começa, e,
nos servidores HTTP e WebSocket, o worker antigo devolve as suas conexões ociosas na hora (o TCP raw
mantém cada conexão até o par fechá-la). Como o substituto atende todos os outros, uma reciclagem difere
de um reload em dois pontos: deixa com o worker antigo uma conexão aberta e nunca usada, e não dá a uma
conexão usada há um instante o quarto de segundo acima. Nada encurta essa drenagem: um slot drena um worker por vez,
então um substituto que atinge o seu próprio limite nesse meio-tempo continua servindo até o worker
antigo sair. Como num reload, o master encerra um worker em reciclagem que ainda drena
`drainTimeout` + 5 s após o início da sua reciclagem. Uma reciclagem só substitui esse worker, criado
por fork do master em execução: nunca recarrega código.
