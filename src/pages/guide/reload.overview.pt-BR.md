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
2. Cada worker para de aceitar novas conexões, fecha as que ninguém está usando, **conclui suas
   requisições em andamento** (drain gracioso) e depois sai. Após `drainTimeout` segundos (padrão
   `30`) ele sai com o que ainda estiver aberto, e um worker travado é encerrado à força.
3. O master substitui a própria imagem de processo por uma nova (`pcntl_exec`) usando o comando
   com que foi iniciado, inclusive as opções do PHP (`-d`, `-c`, `-n`). Como a imagem de processo é
   substituída, o PHP relê cada arquivo do disco — é por isso que as classes recarregam, o que um
   reboot in-place não consegue fazer — e lê o `php.ini` de novo.
4. O master novo refaz o bind (via `SO_REUSEPORT`) e forka novos workers rodando o código novo.

O PID do master nunca muda, então arquivos de PID, `project status` e qualquer supervisor
continuam válidos.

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

## Reload vs restart

```bash
bootgly project <nome> reload    # gracioso: drena em andamento, re-exec, sem requisições perdidas
bootgly project <nome> restart   # bruto: stop e start (derruba conexões, breve downtime total)
```

Prefira `reload` para publicar código em um servidor no ar. Use `restart` apenas quando quiser
um cold start limpo.

## Ressalvas

- **Uma janela sem respostas.** As requisições em andamento são concluídas e as novas conexões
  esperam em vez de serem recusadas, mas nenhuma porta do servidor responde a um cliente novo até o
  último worker antigo sair. Isso não é zero-downtime: um download, um upload ou um stream longo faz
  todo cliente novo esperar por ele, até o `drainTimeout`.
- **Um cliente que abre uma porta TLS e não diz nada** — uma conexão TCP que nunca inicia o seu
  handshake — segura o reload até o `TCP_Server_CLI::$handshakeTimeout` (10 segundos) fechá-la.
- **Opções do PHP.** Desde a v1.5.6, um reload mantém as opções do PHP com que o servidor foi iniciado:
  as de `php -d … bootgly project <nome> start` e as que o comando global `bootgly` acrescenta para o
  OPcache e o JIT. Um valor definido ali vence o `php.ini`, então um valor novo pede um `restart`, que usa
  as opções do comando com que você o executa. O reload que leva a v1.5.6 a um servidor iniciado por uma
  versão anterior ainda as perde: nesse servidor, use `restart`. Onde o PHP não consegue ler o `/proc` — no
  macOS, ou com um `open_basedir` que o deixa de fora —, nenhum reload as mantém; lá, defina-as no `php.ini`.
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
