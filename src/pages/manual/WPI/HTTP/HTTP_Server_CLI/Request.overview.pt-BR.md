# HTTP Server CLI — Request

O objeto `Request` está automaticamente disponível em todo handler de rota do HTTP Server CLI. Ele fornece uma estrutura concisa para acessar parâmetros comuns de requisição, tais como cabeçalhos, URI, strings de consulta e conteúdo do corpo.

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
```

## Conexão

`address`: O endereço IP de onde a requisição se originou.

```php
$Request->address; // '127.0.0.1'
```

`port`: O número da porta do cliente remoto que abriu a conexão.

```php
$Request->port; // 52252
```

`serverPort` :version="v1.6.0";: A porta local do listener do servidor que aceitou a conexão (`0` em requisições sintéticas sem socket). Derivada do socket que aceitou a conexão — nunca do cabeçalho `Host` enviado pelo cliente — para que handlers com múltiplos listeners distingam portas públicas e internas com segurança tanto em HTTP/1.1 quanto em HTTP/2.

```php
$Request->serverPort; // 8080
```

`listener` :version="v1.6.0";: O índice (iniciando em `0`) do listener que aceitou a conexão (`0` = listener primário em `Configs`, `1+` = entradas de `Configs::$Listeners` na ordem). Somente leitura fora de `Request`.

```php
$Request->listener; // 0
```

`scheme`: O esquema de protocolo, seja `http` ou `https`.

```php
$Request->scheme; // 'https'
```

## HTTP

`method`: O método HTTP usado para a requisição. Os métodos implementados são `GET`, `HEAD`, `POST`, `PUT`, `PATCH`, `DELETE` e `OPTIONS`; qualquer outro token HTTP válido é recusado com `501 Not Implemented` (tanto em HTTP/1.1 quanto em HTTP/2), enquanto tokens de método malformados recebem `400 Bad Request` (HTTP/1.1) ou `PROTOCOL_ERROR` (HTTP/2).

```php
$Request->method; // 'GET'
```

`URI`: O Identificador Uniforme de Recursos da requisição. O Bootgly aceita `origin-form` (`/...`), `OPTIONS *` em escopo de servidor (respondido diretamente com `200 OK`, `Allow` e `Content-Length: 0` antes de middlewares e roteamento) e `absolute-form` (`http://...` em texto claro ou `https://...` sobre TLS — normalizado para caminho e query, com caminho vazio virando `/`, e cuja autoridade prevalece sobre `Host`) conforme a RFC 9112 §3.2. Alvos contendo bytes fora do alfabeto URI da RFC 3986 (como espaços, `#`, `\`, bytes de controle ou bytes não-ASCII brutos) ou `*` com método diferente de `OPTIONS` são recusados com `400 Bad Request`:

```php
$Request->URI; // '/test/foo?query=abc&query2=xyz'
```

`protocol`: A versão do protocolo usada na requisição (`HTTP/1.1` ou `HTTP/1.0`). Versões sintaticamente válidas porém não suportadas (`HTTP/DIGIT.DIGIT`) recebem `505 HTTP Version Not Supported`; tokens de versão malformados recebem `400 Bad Request`. Em `HTTP/1.0`, `Expect: 100-continue` é ignorado e nenhuma resposta provisória `1xx` é enviada (RFC 9110 §15.2):

```php
$Request->protocol; // 'HTTP/1.1'
```

### Resource

`URL`: A parte do caminho da URL da URI. Ainda baseado no contexto acima de uma URI em Servidores HTTP no Bootgly e como uma URL é um subconjunto de uma URI, no Bootgly uma URL (localizador) é o caminho onde o recurso está localizado, sem a string de consulta:

```php
$Request->URL; // '/test/foo'
```

`URN`: A última parte do caminho da URL do URN. Baseado no contexto acima de uma URL, um URN (nome) é a última parte (nó) de um caminho de URL e identifica o nome do recurso. Obviamente, essa semântica só permanece se seu uso na prática seguir esse mesmo padrão.

```php
$Request->URN; // 'foo'
```

### Query

`query`: A parte da string de consulta da URI.

```php
$Request->query; // 'query=abc&query2=xyz'
```

`queries`: Um array associativo da string de consulta analisada.

```php
$Request->queries; // Array ( [query] => abc [query2] => xyz )
```

## Cabeçalho HTTP

`Header`: A classe Header da Requisição.

```php
$Request->Header->get('X-Requested-With'); // Get value of X-Requested-With Header
```

`Header->remove()` remove um campo de `Header->get()` e de `headers` pelo resto da requisição — `true` quando ele existia. Os cookies já lidos continuam lidos (e pagos), a menos que o campo removido seja o próprio `Cookie` — então são descartados, e num trabalho diferido o que foi cobrado por eles continua cobrado até a requisição ser limpa. O bloco bruto de cabeçalhos não é reescrito — no HTTP/1 o `$Request->raw` continua mostrando o campo, no HTTP/2 (sem bloco raw: o `raw` é montado dos campos atuais) não — e valores já lidos do campo continuam como estavam: remover `Authorization` depois de ler `$Request->token` deixa esse token legível.

```php
$Request->Header->remove('X-Debug'); // true; Header->get('X-Debug') é null daqui em diante
```

`Header->append()` adiciona um campo que `Header->get()` e `headers` passam a ver — `true` quando foi adicionado. Retorna `false`, sem adicionar nada, quando já existe um campo com esse nome, ou quando o campo é um que nenhum decodificador de requisição aceitaria: um nome que não é um token HTTP, ou um valor com um caractere de controle que não seja tab (CR e LF incluídos). Como o `remove()`, ele deixa o bloco raw de cabeçalhos como recebido: o campo aparece no `$Request->raw` só no HTTP/2.

```php
$Request->Header->append('X-Trace', 'abc');        // true
$Request->Header->append('X-Note', "v\r\nX-A: 1"); // false: CR/LF no valor
```

`headers`: Cabeçalhos HTTP em Array.

```php
$Request->headers;
/*
Array (
  User-Agent] => BootglyHTTPClient/1.0
  [Accept] => */*,
  [Set-Cookie] => Array (
    [0] => user_id=123; Expires=Wed, 21 Oct 2024 07:28:00 GMT
    [1] => session_token=abc; HttpOnly
  )
)
*/
```

### Informações do Host

`host`: O nome de domínio totalmente qualificado do servidor.

```php
$Request->host; // 'v1.docs.bootgly.com'
```

`domain`: A parte do domínio do host.

```php
$Request->domain; // 'bootgly.com'
```

`subdomain`: A parte do subdomínio do host.

```php
$Request->subdomain; // 'v1.docs'
```

`subdomains`: Um array contendo componentes individuais de subdomínios.

```php
$Request->subdomains; // Array ( [0] => 'docs' [1] => 'v1' )
```

### Cookies

`Cookies`: A classe que representa os Cookies de cabeçalho HTTP da solicitação.

```php
$Request->Header->Cookies;
```

`cookies`: Um array de cookies enviados com a requisição.

```php
$Request->cookies; // Array ( [cookie_name] => cookie_value )
```

## Corpo HTTP

`Body`: A classe que representa o corpo da Requisição HTTP.

```php
$Request->Body;
```

### Corpos de requisição em streaming (`Body->read()`) :version="v1.6.0";

Quando uma rota faz opt-in via `Router::route(..., stream: true)`, o HTTP/2 despacha a
requisição nos `HEADERS` sem bufferizar o corpo antes. Leia os chunks dentro de `Response::defer()`
com `$Request->Body->read()`, leia `$Request->Body->trailers` após o EOF (`null`), e configure os
limites dedicados em `Request\Configs(maxStreamBodySize:, maxStreamIdleTime:, maxStreamWallTime:)`:

```php
return $Response->defer(function (Response $Response, Request $Request): void {
   $total = 0;
   while (($chunk = $Request->Body->read()) !== null) {
      $total += strlen($chunk);
   }

   $Response->send("received {$total} bytes");
});
```

Em HTTP/1.1, `$Request->Body->read()` dentro de `defer()` retorna o corpo bufferizado como um único
chunk seguido de `null`, mantendo o handler portável entre os protocolos.

Em uma requisição HTTP/2 em streaming (`$Request->Body->streamed === true`):

- Chamar `$Request->Body->read()` fora de uma Fiber `Response::defer()` ativa lança `LogicException`.
- Ler acessores bufferizados (`$Request->input`, `$Request->fields`, `$Request->files`,
  `$Request->Body->raw`, `$Request->raw`, `$Request->input()`, `$Request->receive()` e
  `$Request->download()`) lança `LogicException` em vez de devolver dados vazios silenciosamente.
- Falhas de integridade, limite, timeout e reset do cliente lançam `Request\Raw\Body\Failure` com
  um caso de `Request\Raw\Body\Causes`, nunca retornam `null`.

Veja [HTTP/2 — Streaming de corpos de requisição e respostas full-duplex](/manual/WPI/HTTP/HTTP_Server_CLI/HTTP2/overview/#streaming-de-corpos-de-requisição-e-respostas-full-duplex)
para exemplos full-duplex, controle de fluxo, comportamento dos middlewares e a Referência completa.

### Entrada

`input`: Os dados brutos do conteúdo de entrada da requisição.

```php
$Request->input; // Raw input content data as string
```

Um corpo `multipart/form-data` é a única exceção: ele nunca chega ao `input`, que fica vazio
nesse caso. Esse corpo vai direto para `fields` e `files` enquanto é recebido, então ler
`input` num upload devolve `''` mesmo — leia `fields` e `files`.

### Campos

`fields`: O corpo decodificado da requisição, como um array associativo.

O parsing é despachado pelo `Content-Type`, nunca pelo método da requisição — `POST`, `PUT`,
`PATCH` e `DELETE` produzem os mesmos campos para os mesmos bytes:

- `application/json` — o array decodificado do JSON;
- `application/x-www-form-urlencoded` — os campos do formulário já parseados;
- `multipart/form-data` — as partes de texto (as partes de arquivo vão para `files`).

Qualquer outro media type resulta em `[]`: o Bootgly nunca adivinha como parsear um corpo
cujo tipo não lhe foi informado. Uma requisição sem corpo também resulta em `[]`, sem
sequer acionar o parser.

```php
$Request->fields; // Array ( [field_name] => field_value )
```

### Arquivos

`files`: Um array associativo de arquivos enviados através da requisição. Substitui a
superglobal legada `$_FILES`, e cada registro carrega as mesmas chaves: `name` (o nome
de arquivo sanitizado — preservando letras UTF-8 válidas e marcas combinantes como
acentos enquanto remove travessia de diretório, pontos iniciais, bytes de controle e
símbolos inseguros, recorrendo a ASCII quando o nome não é UTF-8 válido), `type`, `size`,
`error` (uma constante `UPLOAD_ERR_*`) e `tmp_name` (o arquivo temporário que o decoder
de streaming escreveu em disco).

```php
$Request->files; // Array ( [file_name] => file_attributes )
```

`type` é o `Content-Type` da part como o cliente o enviou (sem os espaços das pontas) — uma
dica, nunca uma prova: qualquer coisa pode se declarar `image/png`. Para aceitar um arquivo pelo que ele
realmente é, valide-o com a [regra `MIME`](/manual/ADI/Validators/overview/#mime), que
inspeciona os bytes. `tmp_name` fica em `Context::upload()` — `projects/<Name>/storage/temp/files/downloaded/`
quando um projeto está montado (ou `<BOOTGLY_STORAGE_DIR>/projects/<slug>/...` quando `BOOTGLY_STORAGE_DIR` é definida no ambiente), ou `BOOTGLY_UPLOADS_DIR` (`BOOTGLY_STORAGE_DIR . 'temp/files/downloaded/'`)
fora de projeto — uma pasta que pertence ao servidor daquele projeto (subir outro projeto limpa
apenas o próprio diretório de staging): persista o upload com `store()`
antes de a requisição terminar. Numa inicialização como root com um `user` de runtime, o servidor
entrega essa pasta ao `user` antes do fork dos workers, ou diz por que não consegue (veja o
[Rebaixamento de privilégios](/manual/WPI/TCP/TCP_Server_CLI/overview/#rebaixamento-de-privilégios)).

O bloco de cabeçalhos de cada part é interpretado pela gramática multipart (RFC 7578): os
parâmetros do `Content-Disposition` podem vir em qualquer ordem, com ou sem aspas, com ou sem
espaço depois de `:` e `;`, e o `Content-Type` pode vir antes ou depois dele. A lista de
parâmetros do cabeçalho `Content-Type: multipart/form-data` segue rigorosamente a RFC 9110 §5.6.6
e a RFC 2046 §5.1.1: `boundary` é reconhecido sem distinção de maiúsculas/minúsculas em qualquer
posição (com ou sem aspas, aceitando espaços internos quando entre aspas), enquanto aspas não
fechadas ou avulsas, parâmetros `boundary` duplicados, espaços finais e parâmetros malformados
são recusados com **`400 Bad Request`**. Uma part que
quebra a gramática transforma a requisição inteira em **`400 Bad Request`**, antes de qualquer
arquivo temporário ser escrito para ela:

- sem `Content-Disposition`, ou com um cujo tipo não é `form-data`;
- um `name` ausente ou vazio;
- um `Content-Disposition`, `Content-Type`, `name` ou `filename` repetido;
- um parâmetro que quebra a lista: espaço em volta do `=`, sem valor, ou texto depois do valor;
- uma linha de cabeçalho que não é um campo (dobrada, sem `:`, ou com um nome de campo
  inválido);
- um byte de controle em um valor de cabeçalho, ou uma string entre aspas não terminada.

Dentro de um valor entre aspas, `\"` e `\\` são escapes (a gramática de quoted-string) e toda
outra barra invertida é mantida, então um caminho do Windows chega inteiro. Navegadores não
escapam `\`: um name ou filename que *termina* em `\` é lido como uma string não terminada e é
recusado.

`filename*` (a forma da RFC 5987) é ignorado: uma part que carrega apenas `filename*` é um
campo de texto.

Um **input de arquivo vazio** — um formulário enviado sem nenhum arquivo escolhido —
ainda chega como uma part multipart (`filename=""`) e decodifica exatamente como o
parser nativo do PHP faria: o registro carrega `error` = `UPLOAD_ERR_NO_FILE` (4) com
`name`, `type` e `tmp_name` vazios, e **nenhum arquivo temporário é criado** para ele.
Verifique `$file['error'] === UPLOAD_ERR_OK` antes de tratar um registro como um
upload de verdade.

Quando um nome repetido junta um input de arquivo vazio a um upload de verdade — dois campos
`<input type="file" name="doc">`, só um deles preenchido — o upload de verdade fica com o
nome, seja qual for a part que vem primeiro; entre inputs vazios apenas, o último é mantido,
como no PHP. Dois uploads de verdade sob um mesmo nome simples são recusados com
**`400 Bad Request`**; um nome com um segmento `[]` (`docs[]`, `rows[][doc]`) acrescenta
todas as parts, inputs vazios inclusive, e cada linha mantém a sua posição.

Um corpo multipart também pode chegar com `Transfer-Encoding: chunked` — um cliente que envia
um upload em streaming sem saber o tamanho. As parts chegam a `files` e `fields` exatamente
como com `Content-Length`. O limite é outro: um corpo chunked é reunido em memória até
`maxBodySize` antes de as parts serem gravadas, enquanto um corpo com `Content-Length` vai
em streaming para o disco até `maxFileSize`. No HTTP/2, um corpo multipart sempre vai em streaming
para o disco até `maxFileSize`, com ou sem `Content-Length`.

### Persistir um upload (store)

`store()` move um upload finalizado do seu arquivo temporário para um disco do
[Storage](/guide/storage/overview/) — Local, S3 ou qualquer driver registrado — transmitindo os
bytes (memória constante) e removendo o arquivo temporário em caso de sucesso.

```php
use Bootgly\ABI\Resources\Storage;

$Storage = new Storage([
   'disks' => ['uploads' => ['driver' => 's3', 'bucket' => 'assets', /* … */]],
]);

$Request->download();
$path = $Request->store('avatar', 'users/1/avatar.png', $Storage->open('uploads'));
// $path === 'users/1/avatar.png' on success, false otherwise ($Disk->error has the reason)
```

```php
public function store (string $key, string $path, Driver $Disk, array $options = []): string|false
```

Persiste o arquivo enviado em `$key` no `$Disk` em `$path` (um `$path` vazio, ou terminado em `/`,
usa o nome do arquivo enviado). `$options` são repassados ao `write()` do driver (ex.: `type`/`meta`
do S3). Retorna o caminho armazenado, ou `false` quando a chave não existe, a parte falhou no
upload, ou a escrita no disco falhou — nesse caso o arquivo temporário é mantido para o `clean()`
recuperá-lo e o motivo fica em `$Disk->error`.

## Metadados

`raw`: Os dados brutos da requisição HTTP — a linha da requisição, o bloco de cabeçalhos e o corpo,
tenha o `input` sido lido ou não. Não são os bytes da rede, então nunca o encaminhe como uma
requisição: um corpo chunked fica decodificado sob o cabeçalho `Transfer-Encoding: chunked`, um
corpo multipart gravado em arquivos não aparece, e um cabeçalho HTTP/2 é montado a partir dos
campos decodificados.

```php
$Request->raw; // HTTP request data as string
```

No HTTP/1 o bloco de cabeçalhos é o recebido (`Header->raw`). Uma requisição HTTP/2 não tem bloco
raw de cabeçalhos — o HPACK não carrega nenhum, então `Header->raw` é `''` e `Header->length` é
`0` — e `raw` monta as linhas dos campos a partir dos campos atuais a cada leitura, uma linha por
valor de um campo repetido. Um campo removido (ou acrescentado) antes da leitura aparece como está
agora no HTTP/2, enquanto o HTTP/1 mantém o bloco como recebido:

```php
$Request->Header->remove('X-Debug');
$Request->raw; // HTTP/2: sem a linha "x-debug" · HTTP/1: "X-Debug: …" continua lá
$Request->Header->raw; // HTTP/2: '' · HTTP/1: o bloco de cabeçalhos como recebido
```

`on`: A data na qual a requisição foi criada.

```php
$Request->on; // '2020-03-10'
```

`at`: A hora na qual a requisição foi criada.

```php
$Request->at; // '17:16:18'
```

`time`: Um timestamp Unix representando o tempo da requisição.

```php
$Request->time; // 1586496524
```

`secure`: Indica se a requisição foi feita por HTTPS.

```php
$Request->secure; // true
```

## HTTP Authentication

```php
public function authenticate () : Basic|null;
```

Este método extrai credenciais Basic de autorização de uma Requisição HTTP. A comparação do esquema Basic é case-insensitive como exige a RFC 7235, então `Basic` e `basic` são aceitos. Ele apenas faz o parse das credenciais; a verificação pertence aos guards de autenticação e aos resolvers da aplicação. O transporte Bearer é exposto por `$Request->token` e tratado pelos guards de autenticação do router. O parsing de autenticação é cacheado por request e resetado quando o request é clonado ou reinicializado.

### Exemplo de uso

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request\Authentications\Basic;

$Credentials = $Request->authenticate();

if ($Credentials instanceof Basic) {
   $username = $Credentials->username;
   $password = $Credentials->password;

   // Verify username and password...
}

$token = $Request->token; // Bearer token for Router\Middlewares\Authentication\Bearer/JWT
```

### Metadados gerados

`username`: O nome de usuário fornecido na autenticação básica.

```php
$Request->username; // 'bootgly'
```

`password`: A senha fornecida na autenticação básica.

```php
$Request->password; // 'example123'
```

`token`: O token fornecido na autenticação Bearer.

```php
$Request->token; // 'eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9...'
```

`identity`: O principal autenticado exposto pelos guards de autenticação.

```php
$Request->identity; // Bootgly\API\Security\Identity|string|null
```

`claims`: Claims verificados expostos por guards baseados em token.

```php
$Request->claims; // ['sub' => 'user-1', 'scope' => 'demo:read']
```

> Um dump de debug da requisição (`var_dump`, `print_r`, `Dumper`) mascara o password Basic, o token Bearer, os campos de header de credencial, o bloco raw de headers e os cookies. Ler `$Request->password`, `$Request->token` ou um header continua retornando o valor real. Veja [Redação](/manual/Bootgly/essential/debugging/overview/#redação).

Veja [Authentication](/manual/WPI/HTTP/HTTP_Server_CLI/Authentication/overview/) para exemplos com guards Basic, Bearer, JWT e Session.

## HTTP Content Negotiation

```php
public function negotiate (int $with = self::ACCEPTS_TYPES) : array;
```

O método negotiate é responsável por analisar os cabeçalhos de Requisição HTTP do Cliente e negociar as preferências em relação a tipos de mídia, idiomas, conjuntos de caracteres e codificações.

Este método verifica o cabeçalho de requisição HTTP relevante (como `Accept`, `Accept-Language`, `Accept-Charset`, ou `Accept-Encoding`) para obter as preferências do cliente. Em seguida, analisa os valores usando expressões regulares para extrair os itens e suas respectivas qualidades (se especificadas). Os resultados são classificados de acordo com a qualidade e retornados como um array.

Se o cabeçalho de requisição estiver vazio ou não puder ser analisado, o método retornará um array vazio.

### Exemplos de uso

```php
// Assume a client makes a request to the server
// and the server receives the request object

// Negotiate the client's preferred language
$preferred_languages = $Request->negotiate(Request::ACCEPTS_LANGUAGES);

// Determine the best language to use based on server-supported languages
$available_languages = ['en', 'fr', 'de']; // Assume these are the languages the server supports

$selected_language = '';
foreach ($preferred_languages as $language => $quality) {
  if ( in_array($language, $available_languages) ) {
    $selected_language = $language;
    break;
  }
}

// Set the response language
if ( ! empty($selected_language) ) {
  // Set the response headers to indicate the selected language
  $Response->Header->set('Content-Language', $selected_language);
}

// Now, the server can generate a response in the selected language
// and send it back to the client
// ...
```

### Parâmetros

#### $with (opcional)

Um inteiro que indica o tipo de negociação a ser realizada. Os valores possíveis são:

- `self::ACCEPTS_TYPES`: Negociar tipos de mídia (padrão).
- `self::ACCEPTS_LANGUAGES`: Negociar idiomas.
- `self::ACCEPTS_CHARSETS`: Negociar conjuntos de caracteres.
- `self::ACCEPTS_ENCODINGS`: Negociar codificações.

### Metadados gerados / acessíveis

`types`: Os MIME types preferidos pelo Cliente HTTP em ordem de relevância.

```php
$Request->types; // Array ( [0] => 'text/html' [1] => 'text/plain' )
```

`type`: O MIME type mais preferido pelo Cliente HTTP.

```php
$Request->type; // 'text/html'
```

`languages`: Os idiomas preferidos pelo Cliente HTTP em ordem de relevância.

```php
$Request->languages; // Array ( [0] => 'en-US' [1] => 'pt-BR' )
```

`language`: O idioma mais preferido pelo Cliente HTTP.

```php
$Request->language; // 'en-US'
```

`charsets`: Os charsets preferidos pelo Cliente HTTP em ordem de relevância.

```php
$Request->charsets; // Array ( [0] => 'UTF-8' [1] => 'ISO-8859-15' )
```

`charset`: O charset mais preferido pelo Cliente HTTP.

```php
$Request->charset; // 'UTF-8'
```

`encodings`: Os encodings preferidos pelo Cliente HTTP em ordem de relevância.

```php
$Request->encodings; // Array ( [0] => 'gzip' [1] => 'deflate' )
```

`encoding`: O encoding mais preferido pelo Cliente HTTP.

```php
$Request->encoding; // 'gzip'
```

### Observações

- Este método é útil para servidores que desejam fornecer conteúdo adaptado às preferências do cliente, como enviar a versão correta de um arquivo de imagem com base no formato aceito pelo navegador do usuário.
- Certifique-se de usar os valores de retorno deste método de acordo com a lógica de negócios de sua aplicação, como selecionar o melhor formato de resposta com base nas preferências do cliente.

## HTTP Caching

```php
public function freshen () : bool;
```

O método freshen é responsável por determinar se uma requisição do cliente é considerada "fresca" ou não, com base em determinados cabeçalhos e configurações de cache. Isso é útil para decidir se é necessário fornecer uma resposta completamente nova ou se uma resposta em cache pode ser utilizada.

### Retorno

- Retorna `true` se a requisição é considerada fresca e pode ser atendida com uma resposta em `cache`.
- Retorna `false` se a requisição não é considerada fresca e `uma nova resposta` deve ser gerada.

### Critérios de avaliação

- A requisição deve ser do tipo `GET` ou `HEAD`. Outros tipos de requisição não são considerados frescos.
- O cabeçalho `Cache-Control` não deve conter a diretiva `no-cache`, indicando que a resposta não deve ser servida a partir do cache.
- O cabeçalho `If-None-Match` (ETag) é verificado em relação ao ETag da resposta armazenada em cache. Se os ETags coincidirem, a resposta em cache é considerada válida.
- O cabeçalho `If-Modified-Since` é comparado com o cabeçalho `Last-Modified` da resposta em cache. Se a data de modificação da resposta não for mais recente do que a data especificada no cabeçalho `If-Modified-Since` (for igual ou anterior a ela), a resposta em cache é considerada válida.

### Exemplo com Last-Modified

```php
// Suppose the HTTP client request arrives like this...:

/*
GET / HTTP/1.1
Host: lab.bootgly.com:8080
User-Agent: insomnia/2023.4.0
If-Modified-Since: Fri, 14 Jul 2023 09:00:00 GMT
Accept: text/html

...
*/

$Response->Header->set('Last-Modified', 'Fri, 14 Jul 2023 08:00:00 GMT');

if ($Request->fresh) {
   return $Response(code: 304); // From the second response on, the return is here
}
else {
   return $Response(body: 'test')->send(); // On the first response, the return is here
}
```

### Metadados gerados

`fresh`: Sinalizador indicando se a requisição deve ser considerada fresca.

```php
$Request->fresh; // true
```

`stale`: Sinalizador indicando se a requisição deve ser considerada obsoleta.

```php
$Request->stale; // false
```

## Configuração de Segurança

### Allowlist de Host

```php
public static array $allowedHosts = [];
```

Quando não vazio, qualquer requisição cujo cabeçalho `Host` (case-insensitive, sem considerar porta) não corresponda a uma entrada da lista é rejeitada com `400 Bad Request` no momento da decodificação — antes de qualquer handler ou middleware ser executado. Em requisições `absolute-form` (RFC 9112 §3.2.2), a autoridade do request-target substitui o cabeçalho `Host` recebido e é o valor verificado contra `$allowedHosts`.

Isso bloqueia ataques de spoofing do cabeçalho Host, como envenenamento de cache e envenenamento de reset de senha em aplicações multi-tenant (RFC 9112 §3.2 / §7.2).

Cada entrada é um **hostname em minúsculas sem porta**. O prefixo wildcard `*.example.com` corresponde a qualquer subdomínio de um único nível (`api.example.com`), mas NÃO ao domínio apex (`example.com`) e NÃO a subdomínios de múltiplos níveis (`a.b.example.com`). Uma lista vazia (o padrão) desabilita a aplicação por compatibilidade retroativa — zero overhead no hot path.

#### Exemplo

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;

// ? Allow only known hosts
Request::$allowedHosts = [
   'example.com',
   '*.example.com',  // matches api.example.com, app.example.com, etc.
   'localhost',
];
// @ Any request with a Host header not in this list receives 400 Bad Request
```

#### Suporte a IPv6

Literais IPv6 entre colchetes são tratados corretamente — a porção da porta após o `]` de fechamento é removida antes da comparação:

```php
Request::$allowedHosts = [
   '[::1]',
   'localhost',
];
```

#### Desabilitando a validação

```php
// : Reset to default — no enforcement
Request::$allowedHosts = [];
```

> **Nota:** Defina `$allowedHosts` antes do servidor iniciar (ex: no seu bootstrap ou arquivo de projeto). O valor é herdado por todos os processos worker.

### Conformidade de Cabeçalho e Framing

O parser de cabeçalho HTTP/1.1 e o decodificador chunked aplicam os limites e regras das RFCs 9110 e 9112 antes de qualquer middleware ou rota executar:

- **Limites de cabeçalho (16 KiB no head total, 8 KiB no alvo, `Request::$maxHeaderFields` campos):** exceder um limite devolve o status específico da parte afetada, esteja o head completo ou fragmentado — `414 URI Too Long` para alvos longos, `431 Request Header Fields Too Large` para cabeçalhos longos ou em excesso, `501 Not Implemented` para tokens de método válidos não reconhecidos/longos e `400 Bad Request` para sintaxe malformada.
- **Parser de lista `Transfer-Encoding`:** valores separados por vírgula seguem a RFC 9110 §5.6.1.2 (elementos vazios ignorados até 16). Apenas `chunked` como codificação final é aceito: valores vazios, `chunked` repetido, parametrizado ou não-final, `obs-fold` ou conflito de `Transfer-Encoding` com `Content-Length` retornam `400 Bad Request`; codificações não suportadas antes de um `chunked` final (como `gzip, chunked`) retornam `501 Not Implemented`.
- **Framing de corpo chunked:** quebras de linha com LF isolado (`\n` sem `\r`) no tamanho do chunk, nos dados ou nos trailers são rejeitadas imediatamente com `400 Bad Request`. Tamanhos de chunk que estouram inteiro 64-bit com sinal (`> PHP_INT_MAX`) retornam `400 Bad Request`, enquanto tamanhos válidos acima de `Request::$maxBodySize` retornam `413 Request Entity Too Large`.
- **Deadlines de requisição:** cabeçalhos HTTP/1.1 incompletos expiram após `5 s` (conexão fechada silenciosamente). A decodificação de corpo é limitada por deadlines absolutos ancorados no início da decodificação (nunca renovados por pacote): `30 s` para corpos `chunked` (`5 s` para trailers após a chegada do chunk zero terminal) e `60 s` para corpos `Content-Length` e `multipart/form-data`. Quando um deadline de corpo vence, o servidor responde `408 Request Timeout` e libera imediatamente a memória de corpos do worker (além da cota em disco de uploads em spool, file handles e arquivos temporários no caso de multipart), mesmo que o cliente pare de enviar bytes ou que `connectionIdleTimeout` seja `0`.

### Limite de Byte-ranges

```php
public static int $maxRanges = 16;
```

Número máximo de membros aceitos em um único cabeçalho `Range`. Uma requisição cujo conjunto de ranges excede o limite é respondida com `416 Range Not Satisfiable` (`Content-Range: bytes */<tamanho>`) — o arquivo nunca é lido e nenhum corpo é produzido.

Isso limita a amplificação de resposta: sem ele, algumas centenas de bytes de cabeçalho `Range` repetindo o mesmo range se transformariam em uma leitura de arquivo e uma cópia do corpo **por membro** (RFC 9110 §14.2). Um conjunto de 32 membros contra um arquivo de 82 KB já é uma resposta de ~2,6 MB a partir de um cabeçalho de 261 bytes.

O limite é aplicado antes de o conjunto ser interpretado — o cabeçalho é dividido no máximo `$maxRanges + 1` vezes — então um conjunto excessivo não custa nada além da própria verificação.

#### Exemplo

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;

// ? Tighten the limit on a static-file server
Request::$maxRanges = 4;
// @ `Range: bytes=0-9,20-29,40-49,60-69,80-89` (5 members) now receives 416 Range Not Satisfiable
```

#### Coalescência

Dentro do limite, `Response::upload()` combina o conjunto aceito: ranges sobrepostos e adjacentes são fundidos em uma única parte, mantendo cada parte fundida na sua posição de requisição mais antiga. Ranges duplicados, portanto, não podem multiplicar o corpo da resposta.

```php
// @ `Range: bytes=0-9,5-14,15-19` → one part: `Content-Range: bytes 0-19/<size>`
```

Quando a coalescência resulta em um único range, a resposta é um `206 Partial Content` simples com o cabeçalho `Content-Range`, em vez de um corpo `multipart/byteranges`.

#### Desabilitando byte-ranges

Qualquer valor abaixo de `1` rejeita todo cabeçalho `Range` com `416`:

```php
// : Refuse all range requests
Request::$maxRanges = 0;
```

> **Nota:** Defina `$maxRanges` antes do servidor iniciar (ex: no seu bootstrap ou arquivo de projeto). O valor é herdado por todos os processos worker.

## Sessão

`Session`: o objeto de sessão, inicializado sob demanda e persistido pelo handler configurado (baseado em cache, driver `file` por padrão).

Por padrão, projetos montados isolam seu armazenamento de sessões sob `projects/<Name>/storage/sessions/`
(`Context::locate('sessions')` — ou `<BOOTGLY_STORAGE_DIR>/projects/<slug>/...` quando `BOOTGLY_STORAGE_DIR` é definida no ambiente) — registros em `sessions/cache` ao lado da chave de sessão
`sessions/.cache.key` (ou `sessions/.secret` no handler File), com o contexto HMAC e qualquer
segmento SysV padrão derivados de `Context::identify()` para que projetos no mesmo kit nunca
compartilhem chaves nem registros de sessão. Fora de um projeto montado os caminhos resolvem para
`storage/sessions/cache` e `storage/sessions/.cache.key`. Os dois diretórios são criados só para o dono (`0700`), e nenhum deles pode ser um link, gravável pelo grupo ou por todos, ou pertencer a outro usuário — seja a chave gerenciada ou um `secret` explícito —, então um processo que não é dono deles (o root, sobre o diretório que uma inicialização como root entregou ao usuário de runtime dos workers) recusa o armazenamento em vez de ler ou escrever por ele. Versões anteriores guardavam os registros em `storage/cache` (e depois em `storage/projects/<scope>/sessions/`): uma atualização começa com o armazenamento vazio, então cada visitante entra de novo uma vez, e as entradas `session:` antigas que ficam em `storage/cache` podem ser apagadas. Para manter os registros em outro lugar, informe um `path` próprio ao handler.

```php
$Request->Session; // Session object
```

Leia e escreva nele pela API de instância — `get()`/`set()`, os bulk `put()`/`forget()`, `pull()`, `has()`/`check()`, `list()`, `flush()` e `regenerate()` logo após uma mudança de privilégio. Todas as assinaturas estão na [Referência](#referência) ao final desta página.

O servidor persiste a sessão por você: uma vez no fim do ciclo síncrono, logo antes de a resposta ser codificada, e — quando a rota deferiu a resposta — de novo quando o trabalho deferred termina — no sucesso, no erro, num handoff para SSE (antes de o wire ser montado) e num handoff para um `defer()` aninhado (no próprio handoff). Depois que os cabeçalhos da resposta são comprometidos (`$Response->open()` em streaming deferral ou `$Response->SSE->open()`), não é mais possível enviar `Set-Cookie`: chamar `regenerate()` ou alterar uma sessão nova (não carregada) via `set()`, `put()`, `delete()`, `pull()`, `forget()` ou `flush()` lança `LogicException` sem mutar os dados da sessão nem criar registro órfão; escritas numa sessão já carregada continuam válidas e são persistidas sincronamente quando o trabalho deferred termina (sem emitir `Set-Cookie`). Um deferral cancelado (o cliente saiu enquanto ele estava estacionado) não ganha ponto de gravação próprio — o servidor não o persiste; o destrutor da própria Session é uma rede de segurança, porém, então uma escrita feita antes de o cliente sair ainda pode chegar ao armazenamento depois, quando o coletor de ciclos recuperar a geração abandonada. Dentro do trabalho deferred, alcance a sessão pelo snapshot — o segundo argumento da closure, o mesmo objeto que `$Response->Request` — como `$Request->Session`; uma sessão tocada pela primeira vez depois do primeiro `wait()` ainda emite o `Set-Cookie` na resposta deferred quando o trabalho retorna normalmente (antes de os cabeçalhos serem comprometidos), nunca numa resposta de erro.

Quando a rota tocou a Session antes do `defer()`, o deferral compartilha esse objeto Session com o request vivo. Se outro request apresentando o mesmo cookie escrever enquanto o deferral ainda está estacionado, o save deferred encontra uma revisão obsoleta e é descartado em vez de sobrescrever silenciosamente a escrita mais nova: a resposta deferred ainda responde, a escrita de Session dela simplesmente se perde, e o cliente mantém o cookie e os dados mais novos — mantenha as escritas de uma sessão de um só lado de um deferral estacionado.

### Configuração

A política de sessão vive nos statics de `Session`. Declare-a no boot, antes de o servidor subir — os workers herdam os valores:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request\Session;

Session::$name = 'SID';                // explicit cookie name override (default `'PHPSID'`; mounted projects resolve to `PHPSID_<hash8>`)
Session::$lifetime = 604800;           // seconds a record may stay idle before GC purges it
Session::$cookieLifetime = 604800;     // cookie Max-Age in seconds; 0 = browser-session cookie
Session::$cookiePath = '/';
Session::$domain = '';
Session::$autoUpdateTimestamp = true;  // sliding expiration: a read refreshes the record
Session::$gcProbability = [1, 20000];  // purge odds per finished request
Session::$secure = true;               // false only for HTTP-only development
Session::$httpOnly = true;
Session::$sameSite = 'Lax';            // or 'Strict'
```

Quando `Session::$name` fica no padrão `'PHPSID'`, `Session::resolve()` acrescenta um sufixo SHA-256 determinístico de 8 caracteres hexadecimais derivado de `Context::identify()` em projetos montados (`PHPSID_<hash8>`) para que projetos irmãos no mesmo host nunca sobrescrevam o cookie de sessão um do outro. Uma sobrescrita explícita de `Session::$name` é preservada intacta, e processos sem projeto montado mantêm `'PHPSID'`. Renomear ou mover um projeto altera `Context::identify()` e, portanto, rotaciona o nome padrão do cookie.

Com o handler Cache ou Database, `Session::$lifetime` também é o TTL de cada registro e precisa ser de pelo menos 1 segundo: um valor menor faz todo save (`write()` / `commit()`) lançar `InvalidArgumentException` em vez de gravar uma sessão que nunca expira; `touch()` lança `InvalidArgumentException` no `Cache` e retorna `false` sem lançar exceção no `Database`.

Um valor que você atribui vence. O `php.ini` — `session.gc_maxlifetime`, `session.gc_probability`/`session.gc_divisor` e os parâmetros do cookie — preenche só os statics que ainda estão no padrão declarado, então uma política escrita no boot nunca é substituída quando a primeira sessão inicializa; com um `php.ini` intocado isso faz o cookie ser de sessão do navegador e adota a chance de GC do PHP. `$secure`, `$httpOnly` e `$sameSite` nunca são lidos do `php.ini`. Um static atribuído depois da primeira sessão vale no próximo cookie ou purga.

### Sessões em banco de dados :version="v1.6.0";

Para compartilhar sessões entre vários hosts usando o banco SQL existente (PostgreSQL, MySQL 5.7/8.4 ou SQLite), gere a migração portável da tabela `bootgly_sessions` e aponte `Session\Handler` para `Handlers\Database` antes de o servidor subir:

```bash :toolbar="true";
php bootgly project <name> migrate create --template=sessions
php bootgly project <name> migrate up
```

Depois configure o handler no boot (antes do fork dos workers):

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request\Session;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request\Session\Handler;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request\Session\Handlers;

Session::$lifetime = 604800;
Session::$autoUpdateTimestamp = true;

Handler::$class = Handlers::Database->value;
Handler::$config = [
   'driver' => 'pgsql',          // 'pgsql', 'mysql', or 'sqlite'
   'host' => '127.0.0.1',
   'port' => 5432,
   'database' => 'app',
   'username' => 'app',
   'password' => getenv('DB_PASS'),
   'table' => 'bootgly_sessions',
   'timeout' => 3.0,             // short dedicated timeout (seconds)
   'touchInterval' => 60,        // throttle touch() writes in SQL (0 disables)
   // Optional authenticated encryption at rest (choose secret OR secret_path):
   'secret' => getenv('SESSION_SECRET'), // >= 32 bytes
];
```

Você pode passar um array de configuração de banco ou uma instância de `Bootgly\ADI\Databases\SQL\Config` (por exemplo `'config' => $SQLConfig`), nunca a facade `SQL` da aplicação:

- **Conexão primária isolada:** o handler sempre força `replicas: []` e `pool: ['min' => 0, 'max' => 1]`, abrindo sua própria conexão sob demanda no primeiro uso dentro de cada worker (nunca antes do `pcntl_fork()`). Mesmo que todas as conexões do pool `SQL` da aplicação estejam ocupadas em transações abertas, as sessões continuam carregando e salvando normalmente.
- **IDs em hash, revisões atômicas e selagem opcional:** IDs de sessão brutos nunca são gravados no banco (`id` guarda `hash('sha256', $sessionId)`). Toda atualização e revogação verifica uma `revision` aleatória de 256 bits e a expiração de forma atômica na mesma instrução SQL (`WHERE id = ? AND revision = ? AND expires_at > ?`), garantindo que dois workers salvando o mesmo snapshot tenham exatamente um vencedor e que sessões revogadas ou expiradas nunca voltem à vida. Os payloads são codificados em base64 por padrão (compatíveis com tabelas `latin1` do MySQL 5.7 e bytes binários arbitrários) ou selados com AES-256-GCM vinculado ao ID da sessão e ao contexto do projeto quando `secret` ou `secret_path` é informado.
- **Expiração deslizante com throttle e contenção de falhas:** `touch()` atualiza `expires_at` apenas quando `updated_at <= now - touchInterval`, sem alterar `revision`. Tanto `touch()` quanto `purge()` capturam erros do banco e retornam `false` em vez de lançar exceção.
- **Round trip bloqueante:** cada chamada de sessão no banco bloqueia o event loop do worker por um round trip curto contra o banco primário (limitado por `timeout`, padrão `3.0` s). Uma variante assíncrona/awaiting do handler de sessão está planejada para um release minor futuro.

### Regras de payload

Payloads de sessão aceitam apenas escalares (`int`, `float`, `string`, `bool`), `null` e arrays — até profundidade `64` e `10 000` nós, sem ciclos ou referências compartilhadas. `save()` valida o payload antes de gravar e lança `InvalidArgumentException` se houver objeto, enum, resource, grafo de referências ou estrutura acima dos limites, preservando o registro persistido anterior intacto. Chaves raiz numéricas em string (como `$Session->set('123', 2)`) fazem round-trip intactas nos handlers File, Cache e Database.

<span id="request-validation"></span>

## Validação de Requisição

O Bootgly valida os dados da requisição com objetos de regra combináveis antes do seu handler executar. Ele gira em torno de três peças:

- [`Bootgly\ADI\Validation`](/manual/ADI/Validation/overview/) — a engine standalone: executa um conjunto de regras contra um array de dados de entrada, acumulando erros por campo. Ela vive na camada ADI, então as mesmas regras validam input de CLI, jobs e seeders.
- [`Bootgly\ADI\Validators\*`](/manual/ADI/Validators/overview/) — classes de regra built-in (`Required`, `Boolean`, `Integer`, `Minimum`, `Maximum`, `In`, `Email`, `URL`, `Date`, `Confirmed`, `Regex`, `Size`, `MIME`, `Extension`).
- Middleware `Validator` — aplica validação a uma fonte do Request e falha rapidamente (padrão `422 Unprocessable Entity`) se inválido. Veja [Middlewares → Validator](/manual/WPI/HTTP/HTTP_Server_CLI/Middlewares/overview/#validator).

### Validação Standalone

Execute validação diretamente em qualquer array associativo — útil quando você precisa do resultado da validação dentro do handler:

```php
use Bootgly\ADI\Validation;
use Bootgly\ADI\Validators\Email;
use Bootgly\ADI\Validators\Integer;
use Bootgly\ADI\Validators\Maximum;
use Bootgly\ADI\Validators\Minimum;
use Bootgly\ADI\Validators\Required;

$Validation = new Validation(
   source: $Request->fields,
   rules: [
      'email' => [new Required, new Email],
      'age'   => [new Required, new Integer, new Minimum(18), new Maximum(120)],
   ]
);

$Validation->valid;  // true | false
$Validation->errors; // ['email' => ['email must be a valid email address.'], ...]
```

Os erros são armazenados como `array<campo, array<string>>` — um único campo pode acumular múltiplas mensagens (uma por regra falhada). Como a engine trata valores em branco, regras implícitas e mensagens está em [Validação](/manual/ADI/Validation/overview/); o [guia de Validation](/guide/validation/overview/) percorre tudo isso, com receitas fora do HTTP.

### Fontes Disponíveis

O middleware `Validator` lê uma fonte da requisição, escolhida com a enum `Sources`: `Fields`, `Queries`, `Headers`, `Cookies` ou `Files`. Qual propriedade do `Request` cada caso lê, e como ele casa as chaves das regras, está na [Referência de `Sources`](/manual/WPI/HTTP/HTTP_Server_CLI/Middlewares/overview/#bootglywpinodeshttp_server_cliroutermiddlewaresvalidatorsources) de Middlewares.

### Validadores Built-in

Os argumentos de cada regra built-in, os valores que ela aceita e rejeita e a sua mensagem padrão estão em [Validadores](/manual/ADI/Validators/overview/). Toda regra também aceita uma `message` opcional como último argumento do construtor, que substitui esse padrão — veja [Mensagens](/manual/ADI/Validation/overview/#mensagens).

### Regras Customizadas

Estenda `Bootgly\ADI\Validators`, defina a mensagem de erro padrão em `$template` e implemente `validate()` (retorna `true` se válido):

```php
use Bootgly\ADI\Validators;

$InviteCode = new class extends Validators {
   protected string $template = '{field} must match the demo invite code.';

   public function validate (string $field, mixed $value, array $data): bool
   {
      return is_string($value) && $value === 'bootgly';
   }
};
```

Liste-a como uma regra built-in — `'code' => [new Required, $InviteCode]`. Como dar placeholders a ela, fazê-la rodar em campos em branco ou ler outros campos — e por que não sobrescrever `format()` — está em [Escreva uma regra customizada](/manual/ADI/Validation/overview/#escreva-uma-regra-customizada).

### Middleware Validator

Para plugar validação diretamente em uma rota, use o middleware `Validator`. O handler é pulado se alguma regra falhar:

```php
use Bootgly\ADI\Validators\Email;
use Bootgly\ADI\Validators\Required;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\BodyParser;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Validator;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Validator\Sources;

yield $Router->route('/users', function (Request $Request, Response $Response) {
   return $Response->JSON->send(['created' => true, 'user' => $Request->fields]);
}, POST, middlewares: [
   new BodyParser,
   new Validator(rules: [
      'email' => [new Required, new Email],
   ], Source: Sources::Fields),
]);
```

Veja [Middlewares → Validator](/manual/WPI/HTTP/HTTP_Server_CLI/Middlewares/overview/#validator) para a referência completa do middleware (status code, erros em JSON, fallback closure).

### Exemplo End-to-End

Um router completo demonstrando todos os modos de validação — corpo, query string, upload de arquivo, regra customizada e resposta de falha customizada:

```php
use Bootgly\ADI\Validation;
use Bootgly\ADI\Validators;
use Bootgly\ADI\Validators\Email;
use Bootgly\ADI\Validators\Extension;
use Bootgly\ADI\Validators\Integer;
use Bootgly\ADI\Validators\Maximum;
use Bootgly\ADI\Validators\MIME;
use Bootgly\ADI\Validators\Minimum;
use Bootgly\ADI\Validators\Regex;
use Bootgly\ADI\Validators\Required;
use Bootgly\ADI\Validators\Size;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\BodyParser;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Validator;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Validator\Sources;

$Custom = new class extends Validators {
   protected string $template = '{field} must match the demo invite code.';

   public function validate (string $field, mixed $value, array $data): bool
   {
      return is_string($value) && $value === 'bootgly';
   }
};

// Fail-closed body validation
yield $Router->route('/validation/middleware', function (Request $Request, Response $Response) {
   return $Response->JSON->send(['created' => true, 'fields' => $Request->fields]);
}, POST, middlewares: [
   new BodyParser,
   new Validator(rules: [
      'email' => [new Required, new Email],
      'age'   => [new Required, new Integer, new Minimum(18), new Maximum(120)],
   ], Source: Sources::Fields),
]);

// Custom failure response
yield $Router->route('/validation/fallback', function (Request $Request, Response $Response) {
   return $Response->JSON->send(['created' => true]);
}, POST, middlewares: [
   new BodyParser,
   new Validator(
      rules: ['email' => [new Required, new Email]],
      Source: Sources::Fields,
      fallback: function (Request $Request, Response $Response, Validation $Validation): Response {
         $Response->code(400);
         return $Response->JSON->send([
            'created' => false,
            'fields'  => $Request->fields,
            'errors'  => $Validation->errors,
         ]);
      }
   ),
]);

// Query validation
yield $Router->route('/validation/query', function (Request $Request, Response $Response) {
   return $Response->JSON->send(['queries' => $Request->queries]);
}, GET, middlewares: [
   new Validator(rules: [
      'page'   => [new Integer, new Minimum(1)],
      'filter' => [new Regex('/\A[a-z0-9_-]+\z/')],
   ], Source: Sources::Queries),
]);

// File upload validation
yield $Router->route('/validation/files', function (Request $Request, Response $Response) {
   return $Response->JSON->send(['files' => $Request->files]);
}, POST, middlewares: [
   new BodyParser(maxSize: 3 * 1024 * 1024),
   new Validator(rules: [
      'avatar' => [
         new Required,
         new Size(2 * 1024 * 1024),
         new MIME(['image/jpeg', 'image/png']),
         new Extension(['jpg', 'jpeg', 'png']),
      ],
   ], Source: Sources::Files),
]);

// Custom rule
yield $Router->route('/validation/custom', function (Request $Request, Response $Response) {
   return $Response->JSON->send(['accepted' => true]);
}, POST, middlewares: [
   new BodyParser,
   new Validator(rules: [
      'code' => [new Required, $Custom],
   ], Source: Sources::Fields),
]);
```

Na rota de upload, o `BodyParser` recebe um `maxSize` acima do limite de `Size`, porque o corpo multipart também carrega os boundaries e os headers das parts. Com o padrão de 1 MiB, ele responderia `413` a qualquer upload acima de 1 MiB antes que `Size` pudesse rodar — veja [Middlewares → BodyParser](/manual/WPI/HTTP/HTTP_Server_CLI/Middlewares/overview/#bodyparser).

## Referência

### API de instância da Session

`$Request->Session` é um `Bootgly\WPI\Nodes\HTTP_Server_CLI\Request\Session`. O payload dele vive no objeto, nunca em `$_SESSION`, e o servidor o persiste por você (veja [Sessão](#sessão)) — um handler apenas lê e escreve. Duas propriedades são publicamente legíveis: `$id`, o ID da sessão atual, e `$loaded`, `true` apenas quando o ID apresentado pelo cookie casou com um registro emitido pelo servidor e ele foi lido de volta. Todo mutador abaixo também acrescenta o `Set-Cookie` da sessão à resposta atual, uma única vez; ler nunca acrescenta.

```php
public function get (string $name, mixed $default = null): mixed
```

Lê um valor, ou `$default` quando a chave não existe. A busca é feita com `??`, então um `null` armazenado também devolve `$default`.

```php
public function set (string $name, mixed $value): void
```

Armazena um valor e marca a sessão como suja para a próxima gravação.

```php
public function put (array|string $key, mixed $value = null): void
```

Armazenamento em lote. Um `array<array-key, mixed>` mescla todos os pares numa só chamada; uma chave `string` delega para `set()` com `$value`.

```php
public function pull (string $name, mixed $default = null): mixed
```

Lê um valor e o apaga na mesma chamada — um `get()` seguido de um `delete()`. Devolve `$default` quando a chave não existe.

```php
public function delete (string $name): void
```

Remove uma chave.

```php
public function forget (array|string $name): void
```

Remoção em lote. Um `array<int, array-key>` apaga todas as chaves listadas numa só chamada; uma chave `string` delega para `delete()`.

```php
public function has (string $name): bool
```

`true` quando a chave existe **e** seu valor não é `null` — é um `isset()`.

```php
public function check (string $name): bool
```

`true` quando a chave existe, mesmo que seu valor seja `null` — é um `array_key_exists()`. Use-o para distinguir um `null` armazenado de uma chave que nunca foi escrita.

```php
public function list (): array
```

Devolve todo o payload como um `array<array-key, mixed>`.

```php
public function flush (): void
```

Apaga todas as chaves. Uma sessão esvaziada é destruída na próxima gravação em vez de ser regravada vazia.

```php
public function regenerate (): void
```

Rotaciona o ID da sessão — chame-o imediatamente após autenticar um usuário ou elevar privilégios. O registro antigo é destruído, um novo ID criptograficamente aleatório é gerado, o payload é migrado e o `Set-Cookie` da resposta atual é atualizado. Quando outro request já alterou ou revogou o snapshot carregado, o payload obsoleto é descartado em vez de migrado para o novo ID. Lança `RuntimeException` quando o handler de uma sessão carregada não implementa o contrato atômico de commit/revoke.

```php
public function save (): void
```

Persiste a sessão pelo handler configurado, ou destrói o registro quando `flush()` a esvaziou. Valida que o payload contém apenas escalares, `null` e arrays dentro dos limites de profundidade (`64`) e nós (`10 000`) sem referências compartilhadas ou cíclicas, lançando `InvalidArgumentException` antes de gravar caso contrário. O servidor já o chama em todos os pontos de gravação do ciclo do request, então um handler raramente precisa; ele retorna de imediato quando nada mudou ou quando não há handler configurado.

```php
public static function resolve (): string
```

Resolve o nome ativo do cookie de sessão. Retorna `PHPSID_<hash8>` (os 8 primeiros caracteres hexadecimais de `hash('sha256', Context::identify())`) quando um projeto está montado e `Session::$name` continua sendo `'PHPSID'`, preservando sobrescritas explícitas de `Session::$name` e retornando `'PHPSID'` fora de projeto.

### Handler de sessão em banco de dados

`Bootgly\WPI\Nodes\HTTP_Server_CLI\Request\Session\Handlers\Database` implementa `Bootgly\WPI\Nodes\HTTP_Server_CLI\Request\Session\Committing` e é registrado em `Bootgly\WPI\Nodes\HTTP_Server_CLI\Request\Session\Handlers::Database`.

```php
public function __construct (array|SQLConfig $config = [])
```

Aceita um array de configuração de banco ou uma instância de `ADI\Databases\SQL\Config` (nunca uma facade `SQL`). Chaves desconhecidas, drivers não suportados (fora `pgsql`, `mysql` ou `sqlite`), identificadores `[schema.]table` inválidos, timeouts não positivos/não finitos, `touchInterval` negativo ou informar `secret` e `secret_path` juntos lançam `InvalidArgumentException`. Propriedades somente leitura expostas após a construção: `$table`, `$touchInterval`, `$timeout` e `$Clock`.

| Opção | Padrão | Descrição |
|-------|--------|-----------|
| `config` | `null` | Instância base de `Bootgly\ADI\Databases\SQL\Config` (chaves explícitas sobrescrevem; `replicas` e `pool` são sempre substituídos) |
| `driver` | `'pgsql'` | Dialeto primário: `'pgsql'`, `'mysql'` ou `'sqlite'` |
| `host`, `port`, `database`, `username`, `password`, `secure`, `statements`, `parameters`, `routing`, `migrations`, `datetime` | Padrões do driver | Opções primárias de `SQL\Config` (credenciais mascaradas em dumps de debug e stack traces) |
| `replicas`, `pool` | Forçado | Aceitos para permitir repassar um array de config existente diretamente, mas sempre forçados para `replicas: []` e `pool: ['min' => 0, 'max' => 1]` |
| `table` | `'bootgly_sessions'` | Tabela (ou `schema.table`) compatível com o template de migração `sessions` |
| `timeout` | `3.0` | Timeout dedicado para consultas no primário em segundos (deve ser positivo e finito; quando `config` é informado sem `timeout` explícito, limitado a `min($Base->timeout, 3.0)`) |
| `touchInterval` | `60` | Intervalo mínimo em segundos entre atualizações de `touch()` no SQL (`0` atualiza em toda chamada) |
| `secret` | `null` | Segredo explícito de selagem (>= 32 bytes) para AES-256-GCM em repouso; mutuamente exclusivo com `secret_path` |
| `secret_path` | `null` | Caminho de arquivo de chave exclusivo do dono (`0600`) criado/importado com segurança (symlinks e diretórios ancestrais graváveis por grupo/outros são recusados); mutuamente exclusivo com `secret` |
| `clock` | `new Clock` | Instância opcional de `Bootgly\ABI\Clock` ou `Closure` para tempo determinístico em testes |

```php
public function fetch (string $sessionId, null|string &$revision = null): string|false
```

Lê um registro de sessão não expirado por `hash('sha256', $sessionId)`, decodifica base64 (ou autentica e descriptografa o envelope AES-256-GCM quando a selagem está ativa), atribui a revisão hexadecimal de 64 caracteres a `$revision` em caso de acerto e retorna `false` em ausência, expiração ou corrupção/adulteração.

```php
public function commit (string $sessionId, string $sessionData, null|string &$revision): bool
```

Cria atomicamente um registro quando `$revision === null` (somente se ausente ou expirado) ou atualiza um registro vivo cujo `$revision` confere (`WHERE id = ? AND revision = ? AND expires_at > ?`), rotacionando `$revision` para um novo token hexadecimal de 256 bits no sucesso e retornando `false` em conflito, expiração ou revogação.

```php
public function revoke (string $sessionId, string $revision): bool
```

Remove atomicamente um registro vivo cujo `id` e `$revision` conferem, retornando `true` somente quando aquele snapshot exato foi revogado.

```php
public function read (string $sessionId): string|false
```

Delega para `fetch()` sem retornar a revisão.

```php
public function write (string $sessionId, string $sessionData): bool
```

Executa upsert incondicional de um registro de sessão com nova revisão e TTL (`Session::$lifetime >= 1`).

```php
public function touch (string $sessionId): bool
```

Estende `expires_at` (e `updated_at`) de um registro vivo quando `updated_at <= now - $touchInterval`, sem alterar `revision` nem reviver registros expirados ou revogados. Captura falhas e retorna `false` em vez de lançar exceção.

```php
public function destroy (string $sessionId): bool
```

Remove o registro de sessão pelo ID em hash, retornando `true` mesmo quando ausente.

```php
public function purge (int $maxLifetime): bool
```

Remove registros expirados (`expires_at <= now`). Captura falhas e retorna `false` em vez de lançar exceção.
