# Storage

O Bootgly traz uma camada de storage nativa e sem dependências em
`Bootgly\ABI\Resources\Storage`. Um facade, **disks** nomeados e **drivers** plugáveis —
**Local** (sistema de arquivos), **Memory** (em processo) e **S3** (remoto) já inclusos —
atrás de uma única API de arquivos: `write`, `read`, `check`, `list`, `copy`, `move`,
`delete` e mais.

**`write` e `read` trabalham com streams.** O `write` recebe um stream *legível* como origem
e o `read` despeja o arquivo armazenado em um stream *gravável* que você fornece. Os bytes
trafegam em pedaços limitados, então mesmo um arquivo de vários gigabytes nunca cai inteiro na
memória do PHP.

> [!NOTE]
> A pasta de dados de runtime do Bootgly é `storage/` (renomeada de `workdata/`). Seu caminho
> absoluto é a constante `BOOTGLY_STORAGE_DIR`. Para movê-la (por exemplo, para um volume
> montado), defina a variável de ambiente `BOOTGLY_STORAGE_DIR` — validada no boot, veja
> **[Mover o diretório de storage](/guide/docker/overview/#mover-o-diretório-de-storage)** —
> ou pré-defina a constante num launcher seu. Dentro de um projeto montado (`Bootgly\ABI\Context`),
> o disk **local** padrão é isolado em `projects/<Name>/storage/files`
> (`Context::locate('files')`) por padrão, ou em `<BOOTGLY_STORAGE_DIR>/projects/<slug>/files`
> quando `BOOTGLY_STORAGE_DIR` é definida explicitamente no ambiente (caindo para
> `BOOTGLY_STORAGE_DIR` diretamente fora de projeto). Os uploads HTTP são gravados em
> `Context::upload()` — `projects/<Name>/storage/temp/files/downloaded/` (ou
> `<BOOTGLY_STORAGE_DIR>/projects/<slug>/temp/files/downloaded/` quando `BOOTGLY_STORAGE_DIR` vem
> do ambiente) quando montado, ou `BOOTGLY_UPLOADS_DIR` (`BOOTGLY_STORAGE_DIR . 'temp/files/downloaded/'`)
> fora de projeto: cada servidor limpa apenas o próprio diretório de staging ao iniciar, de modo que
> subir um projeto nunca remove uploads em andamento de outro (`BOOTGLY_UPLOADS_DIR` acompanha
> `BOOTGLY_STORAGE_DIR` e não pode ser pré-definida — o boot lança uma `LogicException`). Adicione
> `/storage/` ao `.gitignore` de cada projeto para nunca versionar arquivos de runtime, e guarde seus
> próprios arquivos em um disk, nunca no staging de uploads. Em ancestrais compartilhados graváveis
> pelo grupo, defina o sticky bit (`chmod +t <dir>`, modo `1775`) — a validação recusa ancestrais
> graváveis pelo grupo sem sticky bit. POSIX ACLs padrão permissivas (`setfacl -d`) sobrescrevem o
> `umask(0077)` durante a criação de arquivos — razão pela qual o Bootgly restringe explicitamente
> arquivos sensíveis recém-criados a `0600` — portanto, qualquer ACL padrão aplicada a diretórios
> compartilhados deve evitar explicitamente conceder acesso de leitura ou escrita a usuários ou
> grupos não relacionados.

## Pastas em que outros podem escrever

Um projeto guarda sessões, uploads, logs, filas e agenda em `projects/<Name>/storage/`, e se
recusa a isso quando outra conta poderia trocar essa pasta: quando ela, ou qualquer pasta acima
dela até `/`, é gravável pelo grupo (sem o sticky bit) ou por todos. É o que um `mkdir` ou
`git clone` comum cria onde o umask é `0002`, o padrão de login do Ubuntu 24.04.

Desde a v1.5.8 o instalador, `projects create`, `projects import` e `project <Name> migrate` nunca
deixam essas pastas graváveis pelo grupo ou por todos, qualquer que seja o umask (`0755` com
`0002`). O que uma versão anterior criou continua como estava: uma requisição que usa a sessão
responde `500`, e `project <Name> schedule run` não inicia. Os arquivos de log só continuam sendo
escritos onde `storage/logs/` já existe. A mensagem nomeia cada pasta a corrigir e o comando de cada
uma: no terminal, quando um servidor inicia em modo Daemon ou Foreground, e no próprio erro nos demais casos.
Quando um ancestral fora do seu controle não pode ser corrigido (por exemplo, uma pasta pai compartilhada de outro dono),
defina `BOOTGLY_STORAGE_DIR` no ambiente apontando para um diretório seguro (`0700`/`0755`) para que projetos montados
guardem seu estado em `<BOOTGLY_STORAGE_DIR>/projects/<slug>/`. Para
corrigir um kit de uma vez, a partir da pasta dele:

```bash :toolbar="true";
chmod g-w . storage projects projects/<Name> projects/<Name>/storage
```

Deixe de fora o que ainda não existe. Num projeto aninhado (`Shop/API`), inclua a pasta
intermediária (`projects/Shop`). Uma pasta acima do kit também conta, como um `~/sites` criado à
mão: rodar o instalador de novo, a partir da pasta que contém o kit, lista todas elas. Numa pasta
compartilhada por uma equipe, use o sticky bit (`chmod +t <dir>`), exceto na `storage/` do próprio
projeto, em que só o dono pode escrever. O sticky bit não basta numa pasta em que todos podem
escrever (`1777`), exceto `/tmp`, `/var/tmp` e `/dev/shm`: nela, rode `chmod o-w <dir>`. Abaixo da
`storage/`, as pastas dos locks de migração e dos snapshots de métricas seguem o umask: com `0002`,
as contas de um grupo as compartilham, desde que possam entrar na `storage/`. Quando um servidor ou
uma sessão cria a `storage/` antes, só o dono entra: essa conta a abre ao grupo com
`chmod 750 projects/<Name>/storage`.

No seu código, crie suas pastas por um **disk** (abaixo), ou com `Context::share($path)`, que segue
o umask abaixo da `storage/` e mantém a própria `storage/` fechada ao grupo: um
`mkdir($path, 0775, true)` comum que cria a `storage/` no caminho a deixa gravável pelo grupo com
esse umask.

## Armazenar e buscar arquivos

`write(path, $source)` copia um **stream legível** para o storage; `read(path, $sink)` copia
o arquivo armazenado para um **stream gravável**. As origens e destinos naturais são os que
você já tem em mãos — um upload, um arquivo aberto, o corpo da requisição ou da resposta:

```php
use Bootgly\ABI\Resources\Storage;

$Storage = new Storage();   // disk 'local' padrão (projects/<Name>/storage/files quando montado, senão storage/)

// armazena o corpo bruto da requisição sem bufferizá-lo na memória
$Storage->write('uploads/avatar.png', fopen('php://input', 'r'));

// transmite um arquivo armazenado direto para a resposta (ou qualquer stream gravável)
$Storage->read('uploads/avatar.png', fopen('php://output', 'w'));

$Storage->check('uploads/avatar.png');   // true enquanto o caminho existir
$Storage->delete('uploads/avatar.png');
```

`write()` retorna `true` em caso de sucesso e é atômico no disk local (arquivo temporário +
rename), então leitores nunca veem um arquivo escrito pela metade. `read()` retorna `false`
quando o caminho está ausente ou ilegível (e nada é escrito no sink).

### Strings pequenas

Quando você só tem uma string, envolva-a em um stream em memória; para capturar um arquivo
pequeno, leia para dentro de um e rebobine:

```php
// escrever uma string
$source = fopen('php://temp', 'r+');
fwrite($source, 'olá');
rewind($source);
$Storage->write('reports/daily.txt', $source);

// ler de volta para uma string
$sink = fopen('php://temp', 'r+');
$Storage->read('reports/daily.txt', $sink);
rewind($sink);
$body = stream_get_contents($sink);   // 'olá'
```

Por brevidade, os exemplos abaixo geram strings com este pequeno helper:

```php
function stream (string $contents) {
   $Stream = fopen('php://temp', 'r+');
   fwrite($Stream, $contents);
   rewind($Stream);
   return $Stream;
}
```

## Listar, copiar, mover

```php
$Storage->write('a.txt', stream('1'));
$Storage->write('logs/app.log', stream('...'));

$Storage->list();          // ['a.txt']                  — apenas arquivos imediatos
$Storage->list('', true);  // ['a.txt', 'logs/app.log']  — recursivo, relativo ao disk

$Storage->copy('a.txt', 'backup/a.txt');
$Storage->move('a.txt', 'archive/a.txt');   // origem removida
```

`list()` retorna caminhos relativos ao disk. Passe `recursive: true` para percorrer
subdiretórios.

## Inspecionar e gerenciar

```php
$Storage->measure('archive/a.txt');     // bytes, ou false quando ausente
$Storage->inspect('archive/a.txt');     // ['size' => …, 'modified' => …] ou false (o S3 inclui type, etag, meta)

$Storage->make('exports');             // cria um diretório (recursivamente)
$Storage->clear('exports');            // esvazia um diretório, mantendo-o
$Storage->clear();                     // esvazia o disk inteiro
```

## Arquivos grandes

Como `write`/`read` trabalham com streams por design, o pico de memória é limitado pelo
tamanho do pedaço, não pelo tamanho do arquivo:

- **Local** copia via `stream_copy_to_stream` com um buffer de tamanho fixo.
- **S3** envia um objeto pequeno em uma única requisição e troca automaticamente para um
  **Multipart Upload** quando o objeto é grande — partes de ~16 MiB, então o pico de memória
  fica em torno de uma parte, independente do total. Downloads transmitem a resposta direto
  para o seu sink.

```php
// envia um export de vários GB para o S3 sem bufferizá-lo
$Storage->open('cdn')->write('exports/2026.csv', fopen('/data/2026.csv', 'r'));

// transmite de volta para um arquivo local
$Storage->open('cdn')->read('exports/2026.csv', fopen('/data/restore.csv', 'w'));
```

> [!NOTE]
> O driver **Memory** mantém os objetos em um array PHP, então ele bufferiza valores inteiros
> por natureza — use-o para testes e dados pequenos por requisição, não para arquivos grandes.

## Persistir um upload HTTP

No servidor HTTP um upload `multipart/form-data` é transmitido para um arquivo temporário conforme
chega (um input de arquivo vazio — `filename=""`, nenhum arquivo escolhido — não cria arquivo
temporário e é reportado como `UPLOAD_ERR_NO_FILE`); o `$Request->store()` então move esse arquivo
temporário para um disco do Storage — Local, S3 ou qualquer driver registrado — transmitindo os
bytes (memória constante) e removendo o temporário em caso de sucesso:

```php
use Bootgly\ABI\Resources\Storage;

$Storage = new Storage([
   'disks' => ['uploads' => ['driver' => 's3', 'bucket' => 'assets', /* … */]],
]);

// em um handler de rota
$Request->download();
$path = $Request->store('avatar', 'users/1/avatar.png', $Storage->open('uploads'));
// o caminho armazenado em caso de sucesso, false caso contrário — o motivo fica no `error` do disk
```

O `store()` repassa as mesmas opções de escrita do driver (`type`/`meta` do S3), e um upload grande
para o S3 usa o caminho multipart automático, então a memória do worker permanece limitada
independentemente do tamanho do arquivo. Veja a
[referência do Request](/manual/WPI/HTTP/HTTP_Server_CLI/Request/overview/) para a assinatura completa.

## Múltiplos disks

Um disk é um driver nomeado mais suas opções. Configure quantos precisar e acesse-os pelo
nome com `open()`; o disk padrão é o que sustenta os próprios métodos do facade:

```php
$Storage = new Storage([
   'default' => 'local',
   'disks' => [
      'local'   => ['driver' => 'local', 'root' => BOOTGLY_STORAGE_DIR],
      'uploads' => ['driver' => 'local', 'root' => BOOTGLY_STORAGE_DIR . 'uploads'],
      'scratch' => ['driver' => 'memory'],
   ],
]);

$Storage->write('x.txt', stream('...'));            // → disk 'local' padrão
$Storage->open('uploads')->write('y.txt', stream('...'));
$Storage->open('scratch')->write('z.txt', stream('...'));   // em processo, sem sistema de arquivos
```

O driver de cada disk é construído uma vez, sob demanda, no primeiro acesso e fica preso
(jailed) dentro do seu próprio `root`: travessias como `../` são normalizadas e fixadas, e um
check de `realpath()` rejeita symlinks que escapariam do root. No disk local esse check roda
antes de qualquer criação, então um `write()`, `copy()`, `move()` ou `make()` recusado não deixa
diretório para trás; symlinks que ficam dentro do root — inclusive um link para o próprio root
— funcionam como caminhos comuns.

## Escolher um driver

| Driver | `driver` | Escopo | Use para |
|---|---|---|---|
| Local  | `local` (padrão) | Por host, em disco | Sempre disponível; padrão seguro |
| Memory | `memory` | Por processo, efêmero | Testes e espaço temporário por requisição |
| S3     | `s3` | Remoto (AWS / compatível com S3) | Object storage, CDNs, arquivos duráveis entre hosts |

### Amazon S3 (e compatíveis com S3)

O driver `s3` é **embutido** — fala a API REST do S3 sobre um socket bloqueante, assinado
com SigV4 nativo (sem SDK). Basta configurar um disk:

```php
use Bootgly\ABI\Resources\Storage;

$Storage = new Storage([
   'disks' => [
      'cdn' => [
         'driver' => 's3',
         'bucket' => 'assets',
         'region' => 'us-east-1',
         'key'    => '…',
         'secret' => '…',
         // Compatível com S3 (MinIO / Cloudflare R2 / Wasabi): aponte um endpoint próprio
         // 'endpoint'   => 'https://…',
         // 'path_style' => true,
         // 'insecure'   => true,   // exigido para permitir http:// ou verify => false (teste/MinIO)
         // 'timeout'    => 30,     // segundos de espera pelo serviço (uma conclusão ou cópia espera ao menos 120)
      ],
   ],
]);

$Storage->open('cdn')->write('logo.png', fopen('logo.png', 'r'), ['type' => 'image/png']);
$Storage->open('cdn')->read('logo.png', fopen('php://output', 'w'));
```

As opções de um disk `s3`:

| Opção | Padrão | O que define |
|---|---|---|
| `bucket` | — | O bucket em que ficam todos os caminhos. |
| `region` | `us-east-1` | A região da assinatura (e do host da AWS). |
| `key`, `secret` | — | O par de chaves de acesso. |
| `token` | — | O token de sessão de credenciais temporárias. |
| `endpoint` | o host da AWS | A URL de um serviço compatível com S3 (MinIO, R2, Wasabi). |
| `path_style` | `false` (`true` com um `endpoint`) | Endereça o bucket no caminho (`/bucket/key`) em vez do host. |
| `service` | `s3` | O serviço da assinatura. |
| `verify` | `true` | Verifica o certificado TLS do serviço. |
| `insecure` | `false` | Permite `http://` ou `verify => false` (só em desenvolvimento). |
| `timeout` | `30` | Segundos (`int` ou `float`, a partir de 0.001) que o disk espera para conectar e por cada leitura ou escrita do socket; a conclusão de um Multipart Upload e uma cópia esperam ao menos 120. |

Aumente o `timeout` para um serviço que responde devagar; um valor que não é um número de
segundos de 0.001 a 2147483647 é recusado ao abrir o disk (`InvalidArgumentException`).

Passe `type` (Content-Type) e `meta` (um mapa `x-amz-meta-*`) como opções de escrita para o
objeto ser servido corretamente; Local/Memory ignoram. Quando uma operação retorna `false`, o
motivo fica no driver — `$Storage->open('cdn')->error` (drivers não logam direto; a ABI não
pode depender do logger da ACI, então a falha é exposta para uma camada superior logar).

```php
$Storage->open('cdn')->write('report.csv', $source, ['type' => 'text/csv', 'meta' => ['owner' => 'reports']]);
```

O `root` de um disk funciona como prefixo de chave.

Um dump de debug de um disk mostra para onde ele aponta, nunca o seu `secret` nem o `token`
de sessão, e as opções do disk ficam fora dos argumentos de stack traces. Veja [Redação](/manual/Bootgly/essential/debugging/overview/#redação).

#### Transferências diretas

O driver S3 também consegue manter os bytes fora do seu servidor: uma URL pré-assinada deixa
alguém baixar ou enviar um objeto por um tempo limitado, o handle `Uploads` deixa o navegador
enviar um arquivo grande direto para o bucket em partes, e o `read()` recebe um offset e um
tamanho para buscar uma janela de um objeto. Eles pertencem ao driver, não ao facade:

```php
/** @var Storage\Drivers\S3 $S3 */
$S3 = $Storage->open('cdn');

$URL = $S3->presign('GET', 'report.csv', 300);                      // um link válido por 5 minutos
$id = $S3->Uploads->create('videos/source.mp4', ['type' => 'video/mp4']);
$S3->read('videos/source.mp4', $Sink, 0, 1024);                     // os primeiros 1024 bytes
```

Um upload pelo navegador também pode levar uma parte do servidor — uma que a sua aplicação monta,
como um trailer escrito depois que o navegador termina. O servidor abre o upload, o navegador
envia as partes dele por URLs assinadas, o servidor envia a sua, e o `complete()` junta o que o
serviço guardou:

```php
$path = 'videos/source.mp4';
$id = $S3->Uploads->create($path, ['type' => 'video/mp4']);

// o navegador faz PUT das partes 1..n-1 nas URLs de $S3->Uploads->sign($path, $id, $part, 900);
// o servidor envia a última parte por conta própria — a única que pode ter menos de 5 MiB
$ETag = $S3->Uploads->put($path, $id, $last, $trailer);

$Parts = $ETag !== false ? $S3->Uploads->list($path, $id) : false;
if (
   $Parts === false
   || array_keys($Parts) !== range(1, $last)                // uma parte nunca chegou
   || $S3->Uploads->complete($path, $id, $Parts) === false
) {
   // uma chamada que falhou deixou o motivo em $S3->Failure: o código do serviço
   // (EntityTooSmall, NoSuchUpload, …), o status e o tipo
   $S3->Uploads->abort($path, $id);
}
```

Confira cada resultado: uma parte que falhou simplesmente não aparece no `list()`, e o
`complete()` juntaria as outras sem ela. Toda parte, menos a última, precisa ter pelo menos
5 MiB, seja quem for que a envia. Quando uma chamada falha, o `$S3->Failure` guarda o que deu
errado como dado — o status, o código do serviço, se o serviço estava inacessível ou disse não —
para o código tentar de novo ou desistir sem interpretar o `error`.

O [manual do S3](/manual/ABI/Resources/Storage/Drivers/S3/overview/) traz o fluxo inteiro — o que
uma URL pré-assinada autoriza, o upload pelo navegador passo a passo, uma parte enviada pelo servidor, como decidir a partir de uma falha, e as notas para serviços
compatíveis com S3.

#### S3 dentro de um handler de request

O driver bloqueia o worker enquanto o store responde — tudo bem num comando ou num job, mas dentro
de um servidor HTTP toda outra conexão daquele worker espera junto. Num handler, registre o
[resource de resposta S3](/manual/WPI/HTTP/HTTP_Server_CLI/Response/Resources/overview/#registrar-o-resource-s3)
para o mesmo disco e chame-o de `defer()`: ele envia os mesmos requests assinados pelo reactor do
worker, então o request deferido estaciona e o worker continua respondendo.

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Configs as ResponseConfigs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Resources\S3;

$HTTP_Server_CLI->configure(new ResponseConfigs(Resources: [
   'S3' => S3::provide($Storage, 'cdn'),
]));

// numa rota
return $Response->defer(function (Response $Response) use ($bytes): void {
   $saved = $Response->S3->write('logo.png', $bytes, ['type' => 'image/png']);

   $Response->JSON->send(['saved' => $saved, 'code' => $Response->S3->Failure?->code]);
});
```

Ele grava, lê, verifica e apaga objetos e tem o mesmo handle `Uploads`, e falha do mesmo jeito —
`false`, `$error` e `$Failure`. Cada worker limita os bytes que suas escritas têm em voo (32 MiB
por padrão): uma escrita que não cabe é recusada pelo nome, nunca cortada.

### Registre seu próprio driver

```php
$Storage->Drivers->register('custom', MyDriver::class);   // classe estende Storage\Driver
$Storage->Config->disks['x'] = ['driver' => 'custom'];
```

## Eventos

O facade emite eventos de domínio através do `Emitter::$Instance` compartilhado, então um
write/read/delete é observável com zero alocação quando ninguém está escutando:

```php
use Bootgly\ABI\Events\Emission;
use Bootgly\ABI\Events\Emitter;
use Bootgly\ABI\Resources\Storage\Events;

Emitter::$Instance->listen(Events::Written, function (Emission $Emission) {
   [$path, $written] = $Emission->payload;
});
Emitter::$Instance->listen(Events::Read, function (Emission $Emission) {
   [$path, $found] = $Emission->payload;
});
```

`Events::Written` carrega `[path, written]`, `Events::Read` carrega `[path, found]` e
`Events::Deleted` carrega `[path, deleted]`.

Um listener pode usar o mesmo disk — conferir o arquivo de que foi avisado, gravar uma entrada de
auditoria. As chamadas dele não mexem no que quem chamou lê depois: o facade roda os listeners
pelo `preserve()` do disk, então depois que `$Storage->write()` retorna `false`, o `error` do disk
(e o `Failure` de um disk S3) ainda dizem por que aquela escrita falhou.

## Referência

### Facade

```php
public function open (string $name = ''): Driver
```

Abre um disk pelo nome, construindo o seu driver uma vez no primeiro acesso. Sem
argumento, retorna o disk padrão. Os próprios métodos de arquivo do facade (abaixo) delegam
ao disk padrão.

Ele lança uma `InvalidArgumentException` para um disk que não está configurado ou que nomeia
um driver não registrado, e quando o driver recusa as opções dele ao ser construído: um disk
`s3` cujo `key`, `region`, `service` ou `token` tem um espaço ou um caractere de controle — uma
quebra de linha no fim, lida de um arquivo de segredo, por exemplo — ou que pede `http://` ou
`verify => false` sem `'insecure' => true`. Os próprios métodos de arquivo do facade abrem o
disk padrão do mesmo jeito, então também a lançam.

### Contrato do Driver

Drivers concretos estendem `Bootgly\ABI\Resources\Storage\Driver`. Todo caminho é relativo ao
disk e resolvido contra o `root` do driver. `$source`/`$sink` são resources de stream do PHP.
No disk local, um caminho com um byte NUL é recusado por todo método: `false` (`[]` no
`list()`) com o motivo em `error`.

```php
public function write (string $path, $source, array $options = []): bool
```

Transmite o resource legível `$source` para `$path`, criando diretórios pai conforme
necessário — no disk local, só dentro do root: um pai que resolveria para fora dele é recusado
antes de qualquer criação. No S3 é um único PUT para objetos pequenos e um Multipart Upload automático
(partes em paralelo) para objetos grandes. `$options` são específicas do driver — o S3 lê
`type` (Content-Type) e `meta` (mapa `x-amz-meta-*`); Local/Memory ignoram. Retorna `true` em
caso de sucesso; em `false`, o motivo fica no driver (`$Storage->open()->error`).

```php
public function read (string $path, $sink): bool
```

Transmite o arquivo em `$path` para o resource gravável `$sink`. Retorna `false` quando o
caminho está ausente ou ilegível (nada é escrito em `$sink`), `true` caso contrário.
No S3, o `read()` também recebe um offset e um tamanho — veja o
[manual do S3](/manual/ABI/Resources/Storage/Drivers/S3/overview/).

```php
public function delete (string $path): bool
```

Remove um arquivo. Retorna `true` quando o caminho não existe mais (um caminho ausente é um
sucesso no-op).

```php
public function check (string $path): bool
```

Se um arquivo ou diretório existe no caminho.

```php
public function list (string $path = '', bool $recursive = false): array
```

Lista caminhos de arquivo (relativos ao disk) sob um diretório. Com `recursive: true`,
percorre subdiretórios; caso contrário, retorna apenas os arquivos imediatos.

```php
public function copy (string $from, string $to): bool
```

Copia um arquivo dentro do disk, criando os diretórios pai do destino (dentro do root, como o
`write()`). Retorna `false` quando a origem está ausente ou quando o pai do destino resolveria
para fora do root.

```php
public function move (string $from, string $to): bool
```

Move (renomeia) um arquivo dentro do disk, criando os diretórios pai do destino (dentro do
root, como o `write()`). Retorna `false` quando a origem está ausente ou quando o pai do destino
resolveria para fora do root.

```php
public function measure (string $path): int|false
```

Tamanho do arquivo em bytes, ou `false` quando o caminho está ausente.

```php
public function inspect (string $path): array|false
```

Metadados do arquivo — `['size' => int, 'modified' => int]` (bytes e mtime Unix), ou `false`
quando o caminho está ausente. Num disk S3 ele também traz `type`, `etag` e `meta` — veja o
[manual do S3](/manual/ABI/Resources/Storage/Drivers/S3/overview/).

```php
public function make (string $path): bool
```

Cria um diretório, e qualquer pai ausente, dentro do root do disk. Retorna `true` quando ele
existe ali ao final; `false` quando resolveria para fora do root — inclusive um diretório
existente alcançado por um symlink que escapa — ou não pode ser criado. No disk local cada chamada
reverifica a árvore e esvazia o cache de realpath do PHP, então crie um diretório uma vez no
setup, não a cada request.

```php
public function clear (string $path = ''): bool
```

Remove toda entrada sob um diretório, mantendo o diretório em si. Sem argumento, esvazia o
disk inteiro.

```php
public function preserve (Closure $Work): void
```

Roda `$Work` — código que pode chamar este disk de novo, como os listeners de eventos do facade —
e depois devolve ao disk o resultado da chamada feita antes dele: o `error` lê o que lia antes do
`$Work`, seja o que for que as chamadas dentro dele deixaram. Um driver que guarda mais do
resultado de uma chamada (o `Failure` do driver S3) restaura isso também. O `error` é um por disk,
compartilhado por todas as Fibers que o usam: código que divide um disk entre Fibers lê o valor de
retorno (ou o `Failure` do S3, guardado por Fiber).

### Camadas

- **Facade vs driver** — `Storage` expõe o registry `Drivers`
  (`$Storage->Drivers->register('name', MyDriver::class)`) e o cache de drivers por disk. Os
  drivers embutidos são `local`, `memory` e `s3`.
- **Componente ABI** — storage é um recurso da ABI, então o driver Local é bloqueante. Os
  caminhos internos de runtime do Bootgly são resolvidos via `Bootgly\ABI\Context::locate()`
  (`projects/<Name>/storage/` para projetos montados por padrão, ou `<BOOTGLY_STORAGE_DIR>/projects/<slug>/`
  quando `BOOTGLY_STORAGE_DIR` é definida no ambiente; e `BOOTGLY_STORAGE_DIR` para `pids/` global
  e processos desmontados), e não por este facade,
  mantendo caminhos quentes e baseados em lock sem overhead.

## Próximas referências

- **[Driver S3](/manual/ABI/Resources/Storage/Drivers/S3/overview/)** — URLs pré-assinadas, uploads do navegador direto para o bucket, partes enviadas pelo servidor, falhas para decidir, leituras por faixa.
- **[Cache](/guide/cache/overview/)** — o facade de recurso ABI irmão (TTL, tags, drivers).
- **[Configuração](/guide/configuration/overview/)** — carregue configs com escopo e valores `.env`.
- **[Docker](/guide/docker/overview/)** — persista `storage/` entre containers com um volume.
