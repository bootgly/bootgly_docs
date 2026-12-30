# HTTP Server CLI — Response

## Visão Geral

O objeto `Response` está automaticamente disponível em todo handler de rota do HTTP Server CLI. Ele fornece uma API fácil de usar para gerenciar respostas HTTP — configurando status, cabeçalhos e conteúdo do corpo, além de facilitar renderização de views, uploads de arquivos, autenticação e redirecionamentos.

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
```

## Uso

A seguir estão os métodos fornecidos pelo objeto `Response` com exemplos demonstrando seu uso.

### Invocação

```php
public function __invoke (int $code = 200, array $headers = [], string $body = '') : self;
```

**Descrição:**

Este método mágico permite que o objeto Response seja invocado como uma função, redefinindo a resposta com os parâmetros fornecidos.

**Exemplo:**

```php
return $Response(404, ['Content-Type' => 'text/plain'], 'Não encontrado');
```

### Acrescentar dados ao corpo

```php
public function append ($body);
```

**Descrição:**

Anexa dados ao corpo da resposta. Depois de um `upgrade()` aceito, lança `LogicException`: a conexão deixa o HTTP, então nenhum body poderia seguir o `101`.

**Parâmetros:**

- `$body` (mixed): Dados para anexar ao corpo da resposta.

**Exemplo:**

```php
return $Response->append('Informação adicional');
```

### Renderizar uma view :updated="v1.7.0";

```php
$Response->View->render (string $view, null|array $data = null, null|Closure $callback = null, null|string|false $layout = null): Response
```

**Descrição:**

Renderiza uma view do projeto pelo response resource built-in `View` e anexa o resultado ao
corpo da resposta. `$Response->View->layout` e `$Response->View->shared`
(`$Response->View->share(array ...$variables): static`) persistem no worker entre requisições e
são propagados de forma lazy para forks de `$Response->defer()`, enquanto `export()` por
requisição é limpo entre requisições. A precedência de variáveis é `'Route'` → `$data` →
`export()` → `share()`. `send(mixed $view = null, null|array $data = null, null|Closure $callback = null, null|string|false $layout = null): Response`
renderiza e envia em uma chamada.

> [!IMPORTANT]
> **Atualizando para `v1.7.0`:** Rotas deferidas sob um `$Response->View->layout` configurado
> (incluindo `layouts/main` do `Web\App`) agora herdam esse layout dentro de `$Response->defer()`.
> Passe `layout: false` ao renderizar um fragmento HTML sem layout.

**Parâmetros:**

- `$view` (string): A visualização a ser renderizada.
- `$data` (array|null, opcional): Dados para passar para a visualização.
- `$callback` (Closure|null, opcional): Um callback adicional executado após a renderização da visualização.
- `$layout` (string|false|null, opcional): Sobrescrita de layout (`null` usa `$View->layout`, um nome escolhe outro layout, `false`/`''` renderiza sem layout).

**Exemplo:**

```php
return $Response->View->render('welcome', ['title' => 'Welcome Page']);
```

### Enviar conteúdo

```php
public function send ($body = null, ...$options) : self;
```

**Descrição:**

Finaliza a resposta configurando o conteúdo do corpo e enviando a resposta para o cliente.

**Parâmetros:**

- `$body` (mixed|null, opcional): Conteúdo opcional do corpo para enviar.
- `...$options` (mixed): Opções adicionais que podem ser passadas, especificidades dependem da implementação.

**Exemplos:**

```php
return $Response->send('{"status":"sucesso"}');
```

```php
return $Response->JSON->send(['Olá' => 'Mundo!']);
```

### Resources para I/O deferido

Use `defer()` para trabalho de resposta que precisa aguardar I/O externo. Response Resources
carregados com `Response\Configs(Resources:)` podem conectar esse I/O ao scheduler da resposta, mas a
resposta ainda é finalizada pelo fluxo normal de `send()`.

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;

return $Response->defer(function (Response $Response): void {
   $Database = $Response->Database;
   $Result = $Database->fetch('SELECT 1 AS ok');

   $Response->JSON->send([
      'rows' => $Result->rows,
   ]);
});
```

Veja **[Response Resources](/manual/WPI/HTTP/HTTP_Server_CLI/Response/Resources/overview/)** para resources built-in e a ponte com o DBAL.

### Enviando arquivos

```php
public function upload (string $file, int $offset = 0, null|int $length = null, bool $close = true) : self;
```

**Descrição:**

Envia o conteúdo de um arquivo para o cliente HTTP **como download**. O arquivo é transmitido do disco em blocos — nunca é carregado inteiro na memória —, então `upload()` é o método para arquivos de qualquer tamanho. (O nome "upload" é do ponto de vista do servidor: o servidor faz o upload do arquivo para o cliente.)

Uma resposta do arquivo inteiro (ou de um único range) leva `Content-Type: application/octet-stream` e `Content-Disposition: attachment; filename="<basename>"`, então o navegador salva o arquivo em vez de exibi-lo. Para exibir o conteúdo de um arquivo no navegador, veja [Enviar o conteúdo de um arquivo inline](#enviar-o-conteúdo-de-um-arquivo-inline) abaixo. Toda resposta de `upload()` também leva `Last-Modified`, `Cache-Control: no-cache, must-revalidate` e `Expires: 0` — e `Accept-Ranges: bytes` quando o arquivo inteiro é enviado.

**Como os bytes trafegam:** cada fatia é lida pelo PHP e escrita na conexão não bloqueante — até 1 MiB por vez no HTTP/1.1, dimensionada pela janela de controle de fluxo do stream no HTTP/2 — e o worker continua atendendo as suas outras conexões enquanto um cliente lento esvazia o buffer. Não há um caminho zero-copy com `sendfile(2)`: o PHP não tem binding para essa system call. A seção [Arquivos Estáticos](/manual/WPI/HTTP/HTTP_Server_CLI/overview/#arquivos-estáticos) do manual do HTTP Server CLI explica quando colocar um CDN ou um proxy reverso na frente.

**Parâmetros:**

- `$file` (string): O caminho do arquivo, **relativo ao diretório do projeto** (`BOOTGLY_PROJECT->path`). Uma `/` inicial continua sendo lida a partir do diretório do projeto, e um caminho que resolve para fora dele responde `403 Forbidden`.
- `$offset` (int): O deslocamento, em bytes, onde os dados começam.
- `$length` (int|null): Quantos bytes enviar (`null` = até o fim do arquivo).
- `$close` (bool): Fechar a conexão assim que o arquivo é enviado (o padrão). A resposta diz `Connection: close` no HTTP/1.1, e uma requisição que o cliente encadeou atrás dela nunca é tratada, como atrás de qualquer resposta que encerra a conexão. Isso vale só para HTTP/1.x: no HTTP/2 o arquivo encerra o seu stream, nunca a conexão que os outros streams compartilham, e uma resposta a `HEAD` não envia arquivo, então mantém a conexão aberta. Passe `false` para manter a conexão aberta para a próxima requisição.

**Exemplo 1 — o arquivo inteiro:**

```php
return $Response->upload('storage/files/report.pdf');
```

**Exemplo 2 — uma janela do arquivo (os 2 primeiros bytes, respondidos como `206 Partial Content`):**

```php
return $Response->upload('statics/alphanumeric.txt', offset: 0, length: 2);
```

**Byte-ranges:**

Um cabeçalho `Range` do cliente sobrepõe `$offset` / `$length`. O conjunto aceito é coalescido — ranges sobrepostos e adjacentes são fundidos — e um conjunto maior que [`Request::$maxRanges`](/manual/WPI/HTTP/HTTP_Server_CLI/Request/overview/#limite-de-byte-ranges) (16 por padrão) é rejeitado com `416 Range Not Satisfiable`. Um valor de `Range` que nem chega a ser um ranges-specifier — sem o separador `=`, ex. `Range: bytes 0-1` — é rejeitado com `400 Bad Request` (a RFC 9110 §14.2 permite ao servidor ignorar ou rejeitar; o Bootgly rejeita).

**Identidade da representação:**

O `upload()` resolve o caminho, abre uma vez e registra a identidade do que abriu — device, inode, mode, tamanho, data de modificação e data de mudança — e então fecha o descritor. Nada fica aberto enquanto a resposta espera por um cliente lento, então o servidor reabre o arquivo a cada pedaço que escreve e confere essa identidade de novo toda vez, tanto em HTTP/1 quanto em HTTP/2.

Se o arquivo não corresponder mais, a resposta é recusada em vez de completada com os bytes errados: em HTTP/1 a conexão é fechada (não há como retirar um `Content-Length` já enviado), e em HTTP/2 o stream é resetado. Um aviso nomeando o caminho e o campo que mudou vai para o log.

Duas consequências ficam por sua conta:

- **Não sirva um arquivo enquanto ele está sendo escrito.** Qualquer mudança — um append, uma reescrita, um redeploy atômico, até um `chmod` ou `chown` que só mexe na data de mudança — aborta uma transferência já em andamento. O `stat` não distingue um append inofensivo de uma substituição, então a checagem não tem como abrir exceção para um deles. Tire um snapshot antes:

```php
$Router->route('/logs/download', function ($Request, $Response) {
   $snapshot = 'storage/snapshots/' . bin2hex(random_bytes(8)) . '.log';
   copy(BOOTGLY_PROJECT->path . 'storage/logs/app.log', BOOTGLY_PROJECT->path . $snapshot);

   return $Response->upload($snapshot);
});
```

- **Sirva de um filesystem com inodes estáveis.** Montagens que regeneram `st_dev` / `st_ino` entre duas aberturas do mesmo caminho — alguns filesystems remotos via FUSE, um copy-up de overlay disparado no meio da transferência — são indistinguíveis de uma substituição e vão abortar. Filesystems locais (ext4, XFS, Btrfs, tmpfs) não têm esse problema.

Links simbólicos são suportados: o link é resolvido uma vez, enquanto o caminho é conferido contra o jail do projeto, e o arquivo para o qual ele apontava naquele momento é o que será servido. Reapontar o link depois não redireciona uma resposta já em curso.

**O jail confina caminhos, não inodes:**

O `upload()` recusa qualquer caminho que resolva para fora de `BOOTGLY_PROJECT->path`. Essa checagem é sobre *nomes*. Um hard link não tem alvo a resolver — ele é simplesmente um segundo nome para um inode — então um hard link criado dentro da árvore servida resolve para um caminho dentro do jail e é servido, aponte o outro nome dele para onde apontar:

```sh
ln /srv/app/.env  /srv/app/public/uploads/notas.txt   # agora é servível
```

O Linux bloqueia a metade interessante disso por padrão: com `fs.protected_hardlinks=1` (padrão nos kernels atuais) só é possível criar hard link para arquivo que você possui ou já consegue ler, então isso não serve para alcançar um arquivo que lhe foi negado. O que sobra é mudança de *exposição* — código rodando como a aplicação transforma um arquivo que ele já lia localmente em um que o mundo pode baixar.

Portanto: **não deixe código menos confiável escrever numa árvore servida.** Um diretório que recebe uploads não deve ser o mesmo que uma rota devolve, e nenhum dos dois deve ficar ao lado dos segredos da aplicação. Se não der para separar, sirva os uploads por um handler que leia e devolva os bytes ele mesmo, em vez de usar o `upload()`.

### Enviar o conteúdo de um arquivo inline

O `upload()` marca o arquivo como download. Para o navegador exibi-lo — um PDF, uma imagem, um arquivo de texto —, chame `upload()` e depois substitua os dois headers que ele definiu. O arquivo continua sendo transmitido do disco, sem ser carregado na memória:

```php
$Router->route('/terms', function (Request $Request, Response $Response) {
   $Response->upload('statics/terms.txt');

   // ? Só uma resposta de corpo único (o arquivo inteiro ou um range) leva esses headers
   if ($Response->Header->get('Content-Disposition') !== '') {
      $Response->Header->set('Content-Type', 'text/plain; charset=utf-8');
      $Response->Header->set('Content-Disposition', 'inline');
   }

   return $Response;
}, GET);
```

Os headers só são serializados depois que o handler retorna, então os valores definidos depois do `upload()` substituem os que ele escreveu. Mantenha a verificação de `Content-Disposition`: quando um cliente pede vários ranges de uma vez, o `upload()` responde `206` com `Content-Type: multipart/byteranges; boundary=…` e não define `Content-Disposition`. Sobrescrever esse `Content-Type` quebraria o corpo multipart. A verificação também ignora respostas de erro (`403`, `416`, …), que não definem nenhum dos dois headers.

Em um projeto da plataforma Web, o [`Statics`](/manual/Web/App/overview/) serve inline uma pasta inteira de assets, com o media type mapeado a partir da extensão — ele lê cada arquivo para a memória, então mantenha esta receita para arquivos grandes. A seção [Arquivos Estáticos](/manual/WPI/HTTP/HTTP_Server_CLI/overview/#arquivos-estáticos) do manual do HTTP Server CLI compara os dois caminhos.

> Procurando o `serve()`? Ele não é um método do Response e não lê arquivos: o [`Router::serve()`](/manual/WPI/HTTP/HTTP_Server_CLI/Router/overview/#rotas-de-corpo-fixo) registra uma rota que sempre responde com uma string fixa, passada no registro.

### HTTP Authentication

```php
public function authenticate (Authentication $Method) : self;
```

**Descrição:**

Envia um desafio de autenticação para o cliente, normalmente em resposta a um recurso protegido sendo acessado sem as credenciais adequadas.

**Parâmetros:**

- `$Method` (Authentication): O Método de Autenticação HTTP.
- Método suportado: Basic.

**Exemplo Basic:**

```php
use Bootgly\WPI\Modules\HTTP\Server\Response\Authentication;

return $Response
   ->authenticate(new Authentication\Basic(realm: "Bootgly Protected Area"));
```

Challenges Bearer são emitidos por `Router\Middlewares\Authentication\Bearer` e `Router\Middlewares\Authentication\JWT`. Veja [Authentication](/manual/WPI/HTTP/HTTP_Server_CLI/Authentication/overview/) para detalhes de guards e challenges.

### Redirecionar

```php
public function redirect (string $URI, int|null $code = null, bool $allowExternal = false) : self;
```

**Descrição:**

Redireciona o cliente para um novo URI.

Por padrão, **URLs externas são bloqueadas** para prevenir vulnerabilidades de redirecionamento aberto (open redirect). Se a `$URI` começa com `http://`, `https://` ou `//`, ela é substituída por `/` a menos que `$allowExternal` seja explicitamente definido como `true`.

**Parâmetros:**

- `$URI` (string): O URI para o qual redirecionar.
- `$code` (int|null, opcional): Código de status HTTP para o redirecionamento. Padrão é 307 para redirecionamentos GET ou 303 para POST.
- `$allowExternal` (bool, padrão `false`): Se permite redirecionamentos para URLs externas. Quando `false`, URLs absolutas com scheme são rejeitadas e substituídas por `/`.

**Exemplos:**

Redirecionamento interno (URI relativa):

```php
return $Response->redirect('/dashboard');
```

Redirecionamento interno com código de status específico:

```php
return $Response->redirect('/nova-localizacao', 301);
```

Redirecionamento externo (é necessário optar com `allowExternal: true`):

```php
return $Response->redirect('https://docs.bootgly.com/', allowExternal: true);
```

Redirecionamento externo com código de status específico:

```php
return $Response->redirect('https://docs.bootgly.com/', 302, allowExternal: true);
```

> ⚠️ **Segurança:** Nunca passe entrada do usuário diretamente para `redirect()` sem validação. Se o destino do redirecionamento pode ser controlado pelo usuário (ex: um parâmetro `?next=`), valide que a URI é relativa ou corresponde a um host permitido antes de chamar `redirect()`.

### Encerrar

```php
public function end (null|int $code = null, null|string $context = null) : self;
```

**Descrição:**

Encerra definitivamente a resposta HTTP. Quando `$code` é informado, ele é definido como o status da resposta exatamente como passado — headers e body já definidos pelo handler são mantidos como estão.

`416 Range Not Satisfiable` é o único código com preset: `end(416, (string) $size)` limpa os headers já definidos, envia um body mínimo de um espaço e — quando `$context` é informado — emite `Content-Range: bytes */{$context}`.

**Parâmetros:**

- `$code` (int|null, opcional): O código de status para enviar antes de encerrar a resposta.
- `$context` (string|null, opcional): Contexto para códigos com preset — para `416`, o tamanho da representação usado para construir o header `Content-Range`. Ignorado para qualquer outro código.

## Respostas Assíncronas (Defer)

```php
public function defer (Closure $work, int|float $timeout = 0, null|bool $evict = null): Response;
```

Executa `$work` de forma assíncrona via PHP Fiber, permitindo que o event loop processe outras conexões enquanto esta resposta está sendo preparada.

Dentro de `$work()`, chame `$Response->wait()` para ceder o controle ao event loop:

- **Wait com `null`** → a Fiber retoma no próximo tick do event loop (agendamento por tick).
- **Wait com um `resource`** → a Fiber retoma quando `stream_select()` detecta I/O pronto naquele recurso (agendamento por I/O).

Para pausar por um tempo, chame `$Response->sleep($seconds)`: a Fiber retoma depois que esse tempo passa, e o worker atende todas as outras conexões enquanto isso (agendamento por timer).

A resposta é enviada automaticamente quando `$work()` retorna. Se o trabalho lançar, os middlewares da rota que implementam `Recovering` são chamados para responder — do mais interno para o mais externo, depois o pipeline global (veja *Fronteiras de Erro e Trabalho Deferred* na página [Middlewares](/manual/WPI/HTTP/HTTP_Server_CLI/Middlewares/overview/)); quando nenhum responde, um `500 Internal Server Error` é retornado (`503 Service Unavailable` para um `Response\Timeout` ou um `Decoders\Bodies\Refusal`). As fronteiras são a cadeia da rota com que este request foi despachado; um deferral iniciado depois de o pipeline retornar (um listener `Request\Events::Handled`, um middleware global depois do seu `$next()`) só alcança o pipeline global, e trabalho que já fez handoff (um stream SSE aberto, um `defer()` aninhado) não alcança fronteira nenhuma.

**O que o work enxerga.** `defer()` chama a sua closure como `function (Response $Response, Request $Request)`: o `Response` é um clone privado deste deferral e o `Request` é um *snapshot* do request tirado no momento da chamada — o mesmo objeto que `$Response->Request`, que é como você o alcança de qualquer ponto que só tem o `Response` (um `defer()` aninhado, um resource). O snapshot só é entregue a um segundo parâmetro que aceite um `Request` (tipado `Request`, ou sem tipo e obrigatório); uma closure que declara um segundo parâmetro opcional de outro tipo mantém o default desse parâmetro. Método, URI, fields, arquivos enviados, autenticação, identity, claims, attributes e a Session sobrevivem a todo `wait()`. Parâmetros de rota vivem na Route, não no request: `defer()` religa a Route casada a cada segmento do trabalho, então `WPI->Router->Route->Params` continua respondendo por este request. Leia o request só pelos parâmetros da closure — nunca por uma cópia do `$Response` da rota guardada num `use ()` ou em `$this`: esse objeto é a resposta compartilhada do worker e, assim que o seu trabalho estaciona, o `$Request` dele é o request que o worker estiver servindo agora, cookies e Session inclusos. O `$Request` que a sua rota recebeu é o objeto vivo da conexão: o servidor esvazia o corpo, os fields, os headers, os cookies, a URI, a query e as credenciais decodificadas dele assim que o ciclo síncrono termina e o reutiliza no próximo request daquela conexão depois que o seu deferral responder, então um `use ($Request)` dentro do trabalho deferred lê valores vazios depois do primeiro `wait()`, e a Session dele não é esvaziada. Headers que um middleware define depois de `$next()` não se aplicam a uma resposta deferred — nesse ponto o pipeline já retornou; defina-os dentro do trabalho.

Uma Session escrita dentro do trabalho deferred é persistida quando o deferral responde — no sucesso, no erro, quando ele faz handoff para SSE (logo antes de o wire sair) e quando faz handoff para um `defer()` aninhado (no próprio handoff, respondendo o filho ou não) — e uma sessão tocada pela primeira vez depois de um `wait()` define o cookie na resposta deferred quando o trabalho retorna normalmente. A resposta de erro do próprio servidor nunca carrega esse cookie: o `Catcher` monta o `500`/`503` num `Response` novo, exatamente como faz para uma rota que lança síncrona, então uma sessão criada por um request que falha é persistida sob um ID que o cliente nunca recebe — um middleware `Recovering` que responde no próprio `Response` deferred o mantém. Um deferral cancelado (o cliente saiu enquanto ele estava estacionado) não ganha ponto de gravação próprio — o servidor não o persiste. Não leia isso como descarte: o destrutor da própria Session é uma rede de segurança, então uma escrita feita antes de o cliente sair ainda pode chegar ao armazenamento depois, quando o coletor de ciclos recuperar a geração abandonada; quando um request abandonado não puder deixar nada para trás, escreva a Session no último segmento do trabalho — depois do último `wait()` e depois de qualquer handoff: uma escrita feita antes de um `defer()` aninhado é persistida naquele handoff, então ela precisa ir para dentro do filho.

`$timeout` limita, em segundos, quanto tempo o trabalho pode ficar estacionado (`0` usa o `deferredTimeout` global do servidor, onde `0` significa sem teto): quando estoura, um `Response\Timeout` é lançado no ponto de espera — capture-o para responder você mesmo, deixe um middleware `Recovering` respondê-lo, ou deixe-o responder `503 Service Unavailable`. O orçamento se rearma a cada estouro: um trabalho que captura o `Timeout` e estaciona de novo é interrompido de novo um orçamento depois. `$evict` controla o que acontece quando o cliente sai enquanto o trabalho está estacionado: `null` herda `Response\Configs(deferredEviction:)` (`false` por padrão na 1.x), `true` acorda a espera com `Response\Eviction` para que limpezas em `finally` aguardem assincronamente sem prender o worker, e `false` mantém o comportamento padrão da v1.5 de destruir na desconexão para esta chamada. Um deferral estacionado nunca é cortado pelo reaper de ociosidade da conexão. `defer()` precisa da Response que o handler recebeu: numa que você mesmo construiu (`new Response`), sem request, ele lança uma `LogicException` e não roda nada. Veja *Ciclo de vida da resposta deferred* na página [HTTP Server CLI](/manual/WPI/HTTP/HTTP_Server_CLI/overview/).

**Um deferral estacionado por conexão, respondido em ordem.** O HTTP/1.1 casa respostas com requisições pela ordem, então as requisições que um cliente encadeia (pipelining) atrás de um deferral estacionado esperam — sem decodificar, no buffer de recepção da conexão — até a resposta dele ser escrita, e então são respondidas na ordem em que chegaram. Um cliente que faz *half-close* (fecha o seu lado de envio) conta como saída: quando as respostas já enfileiradas saem, a conexão fecha, cancelando um deferral ainda estacionado, e as requisições seguradas atrás dele não são respondidas. Uma conexão estaciona, portanto, um deferral por vez; mais de uma leitura de transporte (64 KiB) encadeada atrás dele fecha a conexão, o que também cancela o trabalho estacionado. Streams HTTP/2 são independentes e não são segurados. Uma requisição segurada assim é carimbada, admitida e medida (`$Request->time`, listeners `Received`, logs de acesso) quando é decodificada, não quando seus bytes chegaram. Cada deferral estacionado é cobrado do orçamento de memória do worker — o snapshot da requisição mais cerca de 36 KiB pela geração estacionada em volta dele (o clone da Response, a Fiber e a pilha dela) — então um worker responde novos deferrals com `503 Service Unavailable` quando essa cota enche (um `Decoders\Bodies\Refusal`, nunca reportado como erro); dê um `$timeout` aos long-polls para que um cliente silencioso não segure a sua cota para sempre. Uma requisição que pede para fechar — `Connection: close`, uma requisição HTTP/1.0 sem keep-alive, ou qualquer requisição que um worker em reciclagem atende — encerra a conexão depois da resposta deferred, como uma síncrona: a resposta diz `Connection: close` (HTTP/1.1), a conexão termina assim que ela é escrita — com um fechamento gradual (lingering close), veja o manual do [HTTP Server CLI](/manual/WPI/HTTP/HTTP_Server_CLI/overview/) — e nada encadeado atrás dela é respondido, tenha o trabalho estacionado ou terminado sem esperar.

### Exemplo tick-based

Útil para trabalho CPU-bound que não deve bloquear outras conexões:

```php
yield $Router->route('/defer/tick', function ($Request, Response $Response) {
   return $Response->defer(function (Response $Response): void {
      $partial = '';
      for ($i = 1; $i <= 5; $i++) {
         $partial .= "chunk {$i}\n";
         $Response->wait(); // Retoma no próximo tick
      }
      $Response->send($partial);
   });
}, GET);
```

### Exemplo I/O-aware

Útil para aguardar recursos externos (bancos de dados, APIs, sockets):

```php
yield $Router->route('/defer/io', function ($Request, Response $Response) {
   return $Response->defer(function (Response $Response): void {
      [$read, $write] = stream_socket_pair(STREAM_PF_UNIX, STREAM_SOCK_STREAM, STREAM_IPPROTO_IP);
      stream_set_blocking($read, false);

      // Simula I/O assíncrono: escreve de forma não-bloqueante
      fwrite($write, 'Hello from async I/O!');
      fclose($write);

      // Suspende até o socket de leitura ter dados
      $Response->wait($read);

      $data = stream_get_contents($read);
      fclose($read);

      $Response->send($data);
   });
}, GET);
```

### Exemplo com timer

Útil para uma espera que não pode prender o worker — um back-off de retry, um upstream com rate limit, uma latência artificial:

```php
yield $Router->route('/delay/:ms<int>', function ($Request, Response $Response) {
   $ms = (int) $this->Params->ms;
   // Uma duração vinda do request é limitada: um request estacionado mantém a conexão
   if ($ms > 10_000) {
      return $Response(code: 400, body: 'Bad Request');
   }

   return $Response->defer(function (Response $Response) use ($ms): void {
      // Estaciona só este request: o worker atende as outras conexões enquanto isso
      $Response->sleep($ms / 1000);

      $Response->send("slept {$ms} ms");
   });
}, GET);
```

Mil clientes dormindo ao mesmo tempo custam um timer cada, não um worker bloqueado cada. O orçamento do deferral (`$timeout`) continua correndo enquanto o trabalho dorme: quando ele vence antes, `sleep()` lança o `Response\Timeout` naquela linha. Um cliente que sai enquanto o trabalho dorme encerra o trabalho ali — desenrolando só os blocos `finally` por padrão, ou lançando `Response\Eviction` quando o despejo está habilitado.

Limite toda duração que vem do request: um deferral estacionado fica isento do idle timeout da conexão e da recuperação de capacidade, então um `ms` sem limite deixa um cliente prender a conexão pelo tempo que quiser. Um trabalho que também espera algo sem fim definido recebe um `timeout:` além disso.

### Quando o cliente sai :version="v1.6.0";

Por padrão na 1.x (`deferredEviction: false`), um cliente que desconecta enquanto o trabalho deferred está estacionado destrói a Fiber sem retomá-la: nenhum `catch` roda, e apenas os blocos `finally` pendentes executam (de forma síncrona para `Database` e `KV`).

Quando você opta por habilitar — no servidor inteiro via `Response\Configs(deferredEviction: true)` ou por chamada via `$Response->defer($work, evict: true)` — a chamada estacionada de `wait()`, `sleep()` ou de um resource lança uma única `Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Eviction` (`extends Error`). Como `Eviction` é um `Throwable`, **sempre a relance antes de qualquer `catch (Throwable)` amplo**; um laço de retry com `catch (RuntimeException)` para automaticamente porque `Eviction` estende `Error`:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Eviction;

yield $Router->route('/report', function ($Request, Response $Response) {
   return $Response->defer(function (Response $Response): void {
      try {
         $report = $Response->Database->fetch('SELECT build_report()')->rows;
         $Response->JSON->send($report);
      }
      catch (Eviction $Eviction) {
         throw $Eviction;
      }
      catch (Throwable $Throwable) {
         $Response(code: 500, body: 'Report failed');
      }
      finally {
         // Aguarda assincronamente sem bloquear outras requisições neste worker
         $Response->Database->fetch('INSERT INTO audit (event) VALUES ($1)', ['finished']);
      }
   }, evict: true);
}, GET);
```

- **Leia os uploads antes da espera:** os arquivos temporários deles são apagados quando o cliente sai (`$Request->fields` continuam legíveis).
- **Janela de graça (`Evictions::$grace`, padrão de 10 s):** blocos `finally` despejados continuam aguardando de forma assíncrona por até 10 segundos, mesmo quando `defer(timeout:)` era menor, contabilizados na parcela de entrada do worker (metade de `maxWorkerPendingBytes`, compartilhada com corpos de requisições deferidas ativas), e são aguardados durante reload gracioso (`SIGUSR2`), reciclagem e parada (`SIGTERM`) dentro de `$drainTimeout` / `$stopTimeout`. Se a parcela de entrada já estiver cheia na desconexão, nenhuma `Eviction` é lançada e a Fiber é destruída imediatamente na sua espera (os blocos `finally` desenrolam de forma síncrona). Passado `$grace`, uma Fiber admitida é destruída: o bloco `finally` que estiver aguardando é abandonado naquela espera, e quaisquer blocos `finally` externos restantes ainda desenrolam.
- **`defer()` aninhado:** omitir `evict:` (ou passar `null`) em um `$Response->defer()` aninhado herda o padrão do servidor `Response::$deferredEviction`, e não o override por chamada do deferral pai; passe `evict:` explicitamente quando o filho precisar de outro modo.
- **Sem fronteira de erro nem escrita tardia:** middlewares `Recovering` não são acionados para `Eviction`, e enviar uma resposta ou iniciar um `defer()` aninhado depois que o cliente saiu não escreve nada no wire.

### wait()

```php
public function wait (mixed $value = null): Response;
```

Cede o controle ao event loop de dentro de uma closure `defer()`. O comportamento depende do valor passado:

- **`$Response->wait()`** — tick-based: a Fiber retoma na próxima iteração do event loop.
- **`$Response->wait($stream)`** — I/O-bound: a Fiber retoma quando `stream_select()` detecta prontidão no stream resource passado.
- **`$Response->wait($Readiness)`** — agendamento I/O-bound explícito por um objeto de readiness do DBAL ou do event loop.

Quando o despejo está habilitado e o cliente saiu, `wait()` lança `Response\Eviction` uma vez. Se chamado fora de um contexto deferred (`$this->deferred === false`), o método retorna imediatamente sem efeito, e `$Response->parked` fica `false`; dentro de uma Fiber cancelada e que não pode estacionar, chamadas diretas lançam `Response\Eviction` após `256` recusas para que um laço de retry descontrolado não trave o worker. `Database` e `KV` aguardam de forma síncrona ali: veja [Aguardar fora do `defer()`](/manual/WPI/HTTP/HTTP_Server_CLI/Response/Resources/overview/#aguardar-fora-do-defer). Qualquer outro valor lança uma `InvalidArgumentException` — uma pausa por tempo é `sleep()`.

**Parâmetros:**

- `$value` (Readiness|resource|null, padrão `null`): Uma solicitação de readiness, stream resource PHP, ou `null` para agendamento tick-based.

### sleep()

```php
public function sleep (int|float $seconds): Response;
```

Pausa o trabalho de uma closure `defer()` por `$seconds` sem bloquear o worker: a Fiber estaciona em um timer monotônico de disparo único do event loop (um `Bootgly\ACI\Events\Delay`) e a chamada retorna quando ele dispara. Em HTTP/2 cada stream dorme por conta própria. Enquanto dorme:

- o orçamento do deferral continua correndo — quando `$timeout` (ou `deferredTimeout`) vence antes, o `Response\Timeout` é lançado desta chamada;
- um cliente que vai embora cancela o trabalho nesta chamada — desenrolando só os blocos `finally` por padrão, ou lançando `Response\Eviction` quando o despejo está habilitado;
- a conexão dele fica isenta do idle timeout e da recuperação de capacidade — limite qualquer duração vinda do request.

Retorna na hora para `0` (sem contar para o limite de `256` recusas) e fora de um trabalho iniciado por `defer()` (lançando `Response\Eviction` após `256` chamadas positivas dentro de uma Fiber cancelada que não pode estacionar).

**Parâmetros:**

- `$seconds` (int|float): Segundos de pausa — finito, zero ou mais. Um valor negativo, `NAN` ou infinito lança uma `InvalidArgumentException`.

## Respostas em Streaming (`open()`) :version="v1.6.0";

Dentro de `Response::defer()`, chame `$Response->open()` para comprometer o status e os cabeçalhos
imediatamente e transmitir chunks do corpo de forma incremental com contrapressão e trailers
opcionais — tanto em **HTTP/2** (`HEADERS` + `DATA` + `HEADERS(END_STREAM)` de trailer opcional)
quanto em **HTTP/1.1** (`Transfer-Encoding: chunked` + trailers chunked opcionais):

```php
yield $Router->route('/stream/report', function (Request $Request, Response $Response) {
   return $Response->defer(function (Response $Response): void {
      $Writer = $Response->open(
         code: 200,
         headers: ['Content-Type' => 'text/plain; charset=UTF-8'],
         watermark: 65_536
      );

      for ($i = 1; $i <= 5; $i++) {
         if ($Writer->write("line {$i}\n") === false) {
            return; // Stream resetado ou cliente desconectou
         }
         $Response->sleep(0.1);
      }

      $Writer->close(['x-lines' => '5']);
   });
}, GET);
```

- **Contrapressão:** `$Writer->write()` estaciona a Fiber deferred sempre que os bytes pendentes de
  saída atingirem `$watermark` (respeitando as janelas HTTP/2 de stream/conexão e o backlog de
  escrita TCP) e retoma automaticamente quando o cliente drena.
- **HTTP/2 full-duplex:** em rotas com opt-in em `Router::route(..., stream: true)`, `$Response->open()` e
  `$Writer->write()` podem emitir frames de resposta antes de o corpo da requisição chegar a
  `END_STREAM`.
- **Guarda `committed`:** após `$Response->open()`, `$Response->committed` passa a `true` — chamar
  `open()`, `send()`, `append()`, `upload()`, `code()`, `end()`, `defer()`, `upgrade()` ou
  `$Response->SSE->open()` lança `LogicException` (chamar `hint()` retorna `$this` sem emitir
  cabeçalhos interinos). `Session::regenerate()` e iniciar uma sessão nova (não carregada) via
  `set()`, `put()`, `delete()`, `pull()`, `forget()` ou `flush()` também lançam `LogicException`
  depois que os cabeçalhos são comprometidos (`$Response->open()` ou `$Response->SSE->open()`),
  enquanto mutações numa sessão já carregada são persistidas ao término sem emitir `Set-Cookie`.
- **Encerramento e erros:** retornar normalmente do `defer()` fecha automaticamente um writer
  aberto; lançar exceção após `open()` aborta o stream (`RST_STREAM(CANCEL)` em HTTP/2, fechamento
  da conexão sem `0\r\n\r\n` em HTTP/1.1) em vez de emitir um segundo cabeçalho.

Veja [HTTP/2 — Streaming de corpos de requisição e respostas full-duplex](/manual/WPI/HTTP/HTTP_Server_CLI/HTTP2/overview/#streaming-de-corpos-de-requisição-e-respostas-full-duplex)
para a referência completa de `Response\Writer`.

## Upgrade para WebSocket

Desde a v1.4.9 uma rota pode trocar a sua conexão para WebSocket com `upgrade()`, e assim o router e o endpoint WebSocket dividem a porta do servidor. O endpoint é um [`WS_Server_CLI\Upgrade`](/manual/WPI/WS/WS_Server_CLI/Upgrade/overview/): construa-o uma vez, no nível superior do arquivo de rotas — antes do fork dos workers — e capture-o na rota:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router;
use Bootgly\WPI\Nodes\WS_Server_CLI\Events;
use Bootgly\WPI\Nodes\WS_Server_CLI\Message;
use Bootgly\WPI\Nodes\WS_Server_CLI\Session;
use Bootgly\WPI\Nodes\WS_Server_CLI\Upgrade;

// ! Construído uma vez, no nível superior do arquivo de rotas
$Echo = new Upgrade(anonymous: true);
$Echo->on(Events::MessageReceived, fn (Session $Session, Message $Message): string => $Message->payload);

return static function
(Request $Request, Response $Response, Router $Router) use ($Echo): Generator
{
   yield $Router->route('/ws', fn (Request $Request, Response $Response) => $Response->upgrade($Echo), GET);
};
```

Teste o handshake:

```bash :toolbar="true";
curl -i -N http://localhost:8082/ws \
   -H 'Connection: Upgrade' -H 'Upgrade: websocket' \
   -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ=='
```

O servidor responde `HTTP/1.1 101 Switching Protocols` com `Upgrade: websocket`, `Connection: Upgrade` e `Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo=`, e a partir daí a conexão fala WebSocket.

`anonymous: true` aceita um handshake que nenhum middleware autenticou. Sem ele, o endpoint recusa com `403` toda requisição que chega com `$Request->identity` ainda `null`: autentique a rota com os seus middlewares, como qualquer outra rota (veja [Authentication](/manual/WPI/HTTP/HTTP_Server_CLI/Authentication/overview/)). O endpoint também confere o `Origin` (mesma origem por padrão); as suas opções, handlers e regras estão na página [Upgrade](/manual/WPI/WS/WS_Server_CLI/Upgrade/overview/).

**Como a troca acontece.** `upgrade()` não escreve nada. Os middlewares da rota rodam antes, como em toda rota, e o endpoint decide enquanto a rota roda:

- **Aceito** — o status passa a ser `101`, e a troca acontece quando a resposta é emitida, depois de todos os middlewares e do evento `Request\Events::Handled` (os seus listeners veem `101`). O `101` leva os campos do handshake e as linhas `Set-Cookie` que a resposta leva — definidas pela rota ou pelos middlewares dela, enfileiradas por `Cookies`, definidas como campo de header ou preset, como uma resposta comum as levaria — e nada mais: `Server`, `Date` e todo outro header não chegam até ele.
- **Recusado** — uma resposta normal com o status e os campos de header do endpoint: `400` para um handshake malformado ou que pede `Connection: close`, `426` com `Sec-WebSocket-Version: 13` para uma versão não suportada, `417` quando ele traz `Expect`, `403` para um `Origin` recusado ou uma identidade ausente. A rota e os seus middlewares ainda podem alterá-la.

Recusados antes de o endpoint ser consultado: uma requisição num stream HTTP/2 (`400` — WebSocket sobre HTTP/2 não é suportado), uma requisição com body ou com `Transfer-Encoding` (`400`) e um worker que está drenando ou sendo reciclado (`503`).

**Depois de um `upgrade()` aceito:**

- `hint()` não envia nada, e `defer()`, `send()`, `append()`, `upload()` (e os resources que enviam por eles, como `JSON->send()`), `View->render()` e a abertura de um stream SSE lançam `LogicException`: a conexão deixa o HTTP, então nenhum body poderia seguir o `101`;
- um status definido depois — `$Response->code(500)`, `$Response(...)`, `redirect()` ou um middleware que substitui a resposta — cancela a troca: essa resposta é enviada como está, sem `101`;
- `code(101)` continua lançando `InvalidArgumentException`, e `$Response(code: 101, ...)` também — inclusive numa cópia (`clone`) de uma Response que passou por upgrade: só `upgrade()` define `101`;
- se a troca não vale mais quando a resposta é emitida — a conexão está fechando, ou o worker começou a drenar —, o cliente recebe `503` com `Connection: close`, nunca um `101`;
- um `Response\Protocol` seu que lança uma exceção enquanto assume a conexão é reportado (o canal de log `exceptions`) e essa conexão é fechada: nada pode ser respondido depois que a troca começou, e o worker segue atendendo.

Quando o worker drena (um reload, um stop, uma reciclagem), toda sessão WebSocket que ele mantém é fechada com `1001 Going Away`.

## Referência

```php
public function open (null|int $code = null, array $headers = [], int $watermark = 65_536, null|int|float $idleTimeout = null): Writer
```

Compromete o cabeçalho da resposta imediatamente dentro de uma Fiber `Response::defer()` ativa e
retorna um `Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Writer` para streaming incremental com
contrapressão (`$watermark >= 1`), limite opcional de ociosidade do produtor (`$idleTimeout` em
segundos; `null` ou `0` = desativado, exposto em `Writer::$idleTimeout`) e trailers opcionais
validados pela RFC 9113/9110 em HTTP/2 e HTTP/1.1. Define `public private(set) bool $committed = true`
e encerra o `deferredTimeout` pré-head em streams vivos (não-`HEAD`). Lança `LogicException` fora de
`defer()`, para status sem corpo (`204`, `304`) ou quando a resposta já foi comprometida,
enviada, atualizada para WebSocket ou entregue ao SSE; lança `InvalidArgumentException` para
`$watermark < 1`, `$idleTimeout` negativo/não finito, códigos informacionais (`1xx`) ou inválidos;
lança `Decoders\Bodies\Refusal` (`503`) antes de emitir bytes quando o teto de streams ativos do
worker (`Response\Configs(maxStreams:)`) ou a margem de `memory_limit` é atingida.

```php
public function upgrade (Protocol $Protocol): self
```

Troca a conexão desta requisição para outro protocolo com `101 Switching Protocols` — `$Protocol` é um endpoint WebSocket (`Bootgly\WPI\Nodes\WS_Server_CLI\Upgrade`), que implementa `Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Protocol`. A chamada não escreve nada: o endpoint aceita (o status passa a ser `101` e a troca acontece quando a resposta é emitida) ou recusa (uma resposta normal com o seu status e os seus campos de header). Uma requisição num stream HTTP/2 ou com body é respondida com `400`, e um worker drenando ou sendo reciclado com `503`, antes de o endpoint ser consultado. Um upgrade aceito abre o ciclo de vida da requisição, como `defer()` faz, então o que o observa — o middleware [AccessLog](/manual/WPI/HTTP/HTTP_Server_CLI/Middlewares/overview/#accesslog), a telemetria — registra o desfecho da troca: `101`, nenhum quando o protocolo não consegue assumir a conexão, ou o `503` de uma troca que já não vale. Retorna a Response, para encadeamento. Lança `LogicException` quando a Response não está ligada a nenhuma requisição (uma que você mesmo construiu), já passou por upgrade, já foi enviada, transmitida em stream ou deferida, já enviou um `103` com `hint()`, ou responde a uma requisição que já terminou.
