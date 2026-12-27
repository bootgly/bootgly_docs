# Performance

O Bootgly foi desenhado para manter o caminho do framework pequeno, mas performance ainda depende da configuração do projeto, do trabalho feito por cada rota e do comportamento dos serviços externos.

Use este guia como checklist antes de tratar um resultado de benchmark como limite do framework.

## Comece pelo baseline correto

Meça pelo menos duas rotas:

1. Uma rota estática que retorna um corpo pequeno e fixo.
2. A rota real que está sendo otimizada.

A rota estática mostra o teto do servidor HTTP para a máquina, build do PHP, quantidade de workers e cliente de benchmark atuais. Uma rota com banco, arquivo, rede ou template sempre será menor porque cada request executa trabalho adicional.

```bash
bootgly test benchmark HTTP_Server_CLI \
  --opponents=bootgly \
  --runner=tcp_client \
  --loads=benchmark:1 \
  --server-workers=13
```

Para famílias de rotas específicas, mantenha um router de benchmark dedicado e um conjunto de cenários próprio. Isso evita misturar overhead de roteamento, trabalho de aplicação e mudanças no setup do benchmark no mesmo número.

## Ajuste concorrência de forma deliberada

Throughput é limitado por concorrência e latência:

```text
maximum throughput ~= concurrent in-flight requests / average latency
```

Se uma rota de banco tem cerca de `2ms` de latência média e o cliente mantém só `128` requests em voo, o teto prático fica perto de `64k req/s` antes de considerar CPU e overhead de scheduler. Aumentar conexões do cliente pode expor mais capacidade, mas também aumenta latência.

Ordem recomendada de varredura:

1. Conexões do cliente de benchmark: `64`, `128`, `256`, `512`.
2. Workers do servidor: perto dos núcleos de CPU primeiro, depois acima e abaixo.
3. Recursos por rota, como tamanho do pool de banco.
4. Configurações de serviços externos.

Compare apenas execuções com o mesmo cenário, duração, warmup e carga da máquina.

## Workers do servidor HTTP

O `HTTP_Server_CLI` usa processos worker. Mais workers podem aumentar throughput até CPU, overhead do scheduler ou dependências compartilhadas virarem o gargalo.

Comece perto do número de cores físicos ou de um ótimo já conhecido em rota
estática, depois faça a varredura — `--server-workers` aceita valores de sweep
(`A..B`, `A..B:passo`, `N,N,...`) que executam um round por valor em um único
comando:

```bash
bootgly test benchmark HTTP_Server_CLI \
  --opponents=bootgly \
  --runner=tcp_client \
  --loads=benchmark:1 \
  --connections=256 \
  --server-workers=8..24:4
```

Cada round grava seu próprio arquivo `.bench.marks` e a execução termina com um
rodapé **Artifacts** apontando para todos os arquivos. Três opções globais
moldam a saída:

- `--output=full|compact` — estilo da saída (auto: compact ao fazer sweep — o
  banner do sistema e a lista de opponents imprimem uma vez, cada round ganha um
  header curto).
- `--format=text|json` — com `json`, a execução imprime **apenas** um documento
  JSON legível por máquina (todos os rounds, resultados e paths dos artefatos);
  toda a saída legível por humanos é suprimida, então a saída encadeia direto
  no `jq`.
- `--results=marks|report|charts` — níveis de artefatos: `report` também grava um
  `RESULTS-<set>-<timestamp>.md`; `charts` adiciona gráficos SVG nativos
  (throughput, ratio, latência) — sem tooling externo. Os reports ficam em
  `bootgly/storage/tests/benchmarks/<case>/results/`.

## OPcache e o JIT

O PHP deixa os dois desligados no CLI, que é onde o Bootgly roda. O que você recebe depende de como o
Bootgly inicia e, no caso do JIT, da versão do PHP:

| Como o Bootgly inicia | OPcache | JIT no PHP 8.5 | JIT no PHP 8.6 ou posterior |
|---|---|---|---|
| O comando global `bootgly` | ligado | desligado | ligado (`opcache.jit=1054`) |
| As imagens Docker, que trazem o PHP 8.6 desde a v1.6.0 | ligado | desligado | ligado (`opcache.jit=1054`) |
| `php bootgly …` | o seu `php.ini` | o seu `php.ini` | o seu `php.ini` |

Esta é a regra desde a v1.5.6. O comando global é uma cópia: rode `php bootgly setup` de novo para
atualizar [o que você instalou](/guide/getting-started/overview/#instale-a-cli-do-bootgly-globalmente).

Um servidor em execução mantém o que recebeu ao iniciar: desde a v1.5.6, um
[reload](/guide/reload/overview/#ressalvas) leva adiante as opções do comando global. Depois de mudar o
`BOOTGLY_JIT`, a versão do PHP ou o comando instalado, rode `bootgly project <nome> restart`. Uma mudança
no `php.ini` só pede um reload.

### Por que o JIT fica desligado no PHP 8.5

Até o PHP 8.5.14, o JIT tracing pode derrubar um worker, e com ele o servidor inteiro: os workers
compartilham o código compilado, então cada substituto cai no mesmo ponto. Código comum basta. Nesta
rota, `queries` é uma propriedade com hook `get`, e ela é lida dentro da chamada de um método de outro
arquivo:

```php
$Service->find($Request->queries['name']);
```

Depois de umas cem requests os workers caem um após o outro, e a partir daí o servidor perde a maioria
das requests ou todas. O PHP já corrigiu isso para a 8.5.15
([php/php-src#26048](https://github.com/php/php-src/issues/26048)). Não testamos o Bootgly com essa
versão, então o JIT fica desligado em todo PHP 8.5.

Desligar tem um custo. Numa máquina com PHP 8.5.14, respostas HTTP pequenas saíram a 71% a 81% das
requests por segundo do JIT tracing. Os modos do JIT que não caem não serviram HTTP mais rápido que o
JIT desligado.

### Ligue ou desligue

`BOOTGLY_JIT=1` liga o JIT no comando global, também no PHP 8.5:

```bash
BOOTGLY_JIT=1 bootgly project MyApp start
```

No PHP 8.5 você aceita a queda descrita acima. No seu próprio código, leia uma propriedade dessas em
uma variável antes da chamada:

```php
$queries = $Request->queries;
$Service->find($queries['name']);
```

Isso cobre só o seu código: uma biblioteca, ou uma parte do framework onde não reproduzimos a queda,
ainda pode fazer a mesma chamada.

`BOOTGLY_JIT=0` desliga o JIT em qualquer versão e deixa o OPcache por conta do seu `php.ini`.

`php bootgly …` não lê a variável nem a regra: configure os dois no seu `php.ini`. No PHP 8.5, deixe de
fora as duas linhas do JIT.

```ini
opcache.enable_cli=1
opcache.jit=1054
opcache.jit_buffer_size=128M
```

128M é o máximo que o PHP aceita em arm64: acima disso, o JIT fica desligado lá e todo comando mostra um aviso.

As imagens não leem `BOOTGLY_JIT`. Para desligar o JIT nelas, monte um arquivo ini que é carregado por
último:

```bash
echo 'opcache.jit=disable' > jit.ini
docker run --rm -it -v "$PWD/jit.ini:/usr/local/etc/php/conf.d/zzz-jit.ini:ro" bootgly/bootgly.kit:<version>
```

Não use `opcache.jit=tracing` (`1254`) em nenhum desses lugares. Até o PHP 8.5.14 e o 8.6.1 ele também
pode perder uma variável local quando uma função interna lança uma exceção, então um `catch` em uma
função quente pode lê-la como indefinida, ou ler um valor antigo sem nenhum aviso
([php/php-src#24445](https://github.com/php/php-src/issues/24445)). `1054` é o mesmo JIT sem alocação
de registradores, e não tem esse defeito.

## Dimensionamento do pool de banco

No ADI Database, os limites de pool são por processo worker HTTP.

```text
total possible PostgreSQL sessions = server workers * DB_POOL_MAX
```

Por exemplo, `24` workers e `DB_POOL_MAX=4` podem abrir até `96` sessões PostgreSQL.

Comece baixo:

- `DB_POOL_MAX=1` para uma sessão de banco por worker: operações concorrentes fazem pipeline
  nela (PostgreSQL) ou entram na fila uma atrás da outra (MySQL), e uma transação espera por ela
  e a mantém até o commit ou o rollback, então as outras queries do worker nesse pool também
  esperam — inclusive uma query que a mesma rota envia fora da própria transação aberta, que
  espera por um commit que a rota nunca alcança até o timeout da query fazê-la falhar.
- `DB_POOL_MAX=2` quando as rotas frequentemente sobrepõem mais de uma query por worker.
- `DB_POOL_MAX=4` para trabalho moderado e paralelo no banco.
- Valores maiores só depois de medir ganho claro.

Sessões idle no PostgreSQL são esperadas com pool. Elas já estão conectadas e aguardando trabalho. Idle demais desperdiça memória e pode aumentar overhead de agendamento no PostgreSQL sem melhorar throughput.

Um pool grande demais pode ser mais lento que um pequeno, especialmente em rotas simples no estilo `SELECT 1`, onde o trabalho no banco é menor que o overhead de conexão, pool e scheduling.

## Configurações do PostgreSQL

O tuning do PostgreSQL precisa acompanhar o workload. Para queries minúsculas e read-only, buffers grandes e opções de durabilidade de escrita normalmente têm pouco efeito.

Checks úteis:

```sql
SHOW max_connections;
SHOW shared_buffers;
SHOW effective_cache_size;
SHOW work_mem;
SHOW jit;
SHOW synchronous_commit;
SHOW fsync;
```

Orientação prática:

- Configure `max_connections` acima do máximo esperado de sessões do pool mais conexões administrativas.
- Mantenha `shared_buffers` razoável para a máquina; aumentar isso não melhora automaticamente queries pequenas e quentes.
- `effective_cache_size` orienta o planner, mas não aloca memória diretamente.
- `jit=off` pode ajudar queries muito pequenas a evitar overhead desnecessário de planejamento.
- `synchronous_commit=off` importa para escritas, não para leituras simples.
- Evite `fsync=off` com dados reais. É inseguro e normalmente irrelevante para benchmarks read-only de rota.

## Mantenha rotas de banco assíncronas

Use o cliente nativo ADI Database ou um helper WPI que espere pelo scheduler da resposta HTTP. Não execute clientes de banco bloqueantes dentro de caminhos de event loop, a menos que a rota esteja intencionalmente isolada.

Uma chamada bloqueante pode parar um worker. Uma operação assíncrona de banco permite que o worker continue tratando eventos de prontidão enquanto o PostgreSQL processa a query.

## Dicas de query e resultado

- Prefira queries parametrizadas.
- Reutilize prepared statements quando fizer sentido.
- Selecione apenas as colunas necessárias para a resposta.
- Mantenha a serialização da resposta pequena em rotas quentes.
- Adicione índices para predicados reais antes de aumentar pool.
- Meça a rota com tamanhos de resultado realistas; `SELECT 1` testa protocolo e scheduling, não acesso a dados de aplicação.

## Faça preload de assets com 103 Early Hints

Enquanto um handler ainda produz sua resposta — esperando um banco, renderizando um
template — o navegador já pode estar baixando o CSS e o JS da página. Envie uma resposta
interim `103 Early Hints` (RFC 8297) com `Response->hint()` antes do trabalho pesado:

```php
$Router->route('/page', function (Request $Request, Response $Response): Response {
   $Response->hint([
      '</assets/app.css>; rel=preload; as=style',
      '</assets/app.js>; rel=preload; as=script'
   ]);

   // ...expensive work: queries, rendering...

   return $Response->send($HTML);
}, GET);
```

A resposta interim sai no fio imediatamente — antes de o status final ser conhecido — e
a resposta final segue intocada. `hint()` é repetível (cada chamada é uma resposta
interim), funciona em HTTP/1.1 e HTTP/2, e é um no-op seguro para clientes HTTP/1.0 ou
depois que a resposta foi enviada.

O ganho escala com o intervalo entre "requisição chegou" e "head da resposta pronto":
uma rota que gasta 50ms em banco dá ao navegador 50ms de preload de graça.

### Reference

```php
public function hint (string|array $links = []): self
```

Envia uma resposta interim `103 Early Hints` carregando o(s) valor(es) do header `Link`
diretamente no transporte. CR/LF nos valores é removido (guarda contra response
splitting). No-op quando não há transporte vinculado, a resposta final já foi enviada, o
cliente fala HTTP/1.0 ou o stream HTTP/2 foi resetado.

## Leia os números de benchmark com cuidado

Um número alto em rota estática e um número menor em rota de banco podem estar ambos corretos. Rotas estáticas medem principalmente parsing HTTP, roteamento e escrita da resposta. Rotas de banco adicionam pelo menos um round-trip de rede, execução no PostgreSQL, decodificação do resultado e serialização JSON.

Quando uma rota de banco estabilizar em um teto:

1. Confira a concorrência do cliente.
2. Confira workers do servidor.
3. Confira o total de sessões de banco.
4. Inspecione sessões ativas versus idle no PostgreSQL.
5. Compare código native low-level com helper.
6. Só então ajuste memória e durabilidade do PostgreSQL.

Para muitas rotas, reduzir o pool melhora a estabilidade mesmo quando o maior número isolado de benchmark fica um pouco menor.
