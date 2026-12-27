# Versionamento

O Bootgly segue o [Semantic Versioning 2.0.0](https://semver.org/). Esta página é a promessa de
compatibilidade por trás de um número de versão: o que uma atualização pode mudar, o que não
pode, por quanto tempo uma release é suportada e como uma API descontinuada sai do framework.

## O que um número de versão promete

| Incremento | Exemplo | O que pode mudar |
| --- | --- | --- |
| **Patch** | `1.2.3` → `1.2.4` | Reparos de comportamento existente. Nada documentado muda de significado. |
| **Minor** | `1.2.4` → `1.3.0` | Novas capacidades. Tudo que funcionava e estava documentado continua funcionando igual. |
| **Major** | `1.3.0` → `2.0.0` | Remoções, renomeações, semântica alterada — qualquer coisa que possa quebrar uma aplicação. |

Concretamente, as mudanças a seguir são **major** e nunca saem numa release `1.x`:

- Remover ou renomear uma classe, método, propriedade, chave de config, comando ou opção de CLI
  públicos.
- Mudar a semântica estabelecida de uma API pública — outro retorno, outro default, outro efeito
  colateral para a mesma chamada documentada.
- Adicionar um método obrigatório a uma interface que aplicações implementam (um handler, um
  driver, um contrato de middleware).
- Quebrar compatibilidade de wire ou de storage: um registro de cache, uma sessão, um job de fila
  ou um arquivo de PID/estado escrito por uma `1.x` é legível por qualquer `1.x` posterior.

E estas **não** são mudanças que quebram — uma minor ou uma patch pode fazê-las:

- Adicionar métodos, propriedades, chaves de config, comandos ou parâmetros opcionais.
- Apertar a validação de uma entrada que a documentação já declarava inválida.
- Corrigir um comportamento que contradizia a documentação (a documentação é o contrato).
- Mudar qualquer coisa não documentada ou marcada `@internal`.

## Atualizando

Entre minors `1.x`, atualizar é trocar o número da versão, não fazer uma migração:

```bash
composer require bootgly/bootgly:^1.3
bootgly test <suite>      # as suas próprias suítes
```

Leia as notas na [release do GitHub](https://github.com/bootgly/bootgly/releases) — elas são o
changelog — e aja sobre qualquer aviso de descontinuação que elas tragam. Uma plataforma baseada
no kit atualiza o framework pinado com `bootgly kit upgrade`.

### Atualizando para a v1.6.0 :version="v1.6.0";

- **Imagem base Docker (`php:8.6-nts-bookworm`)**: Tanto `bootgly/bootgly` quanto `bootgly/bootgly.kit` passam a usar PHP 8.6 NTS por padrão, com o loop nativo `Io\Poll` (`epoll`) e `opcache.jit=1054` ativos. Passe `--build-arg PHP_IMAGE=php:8.5-cli-bookworm` para voltar ao PHP 8.5; imagens customizadas que compilam extensões nativas precisam compilá-las contra o PHP 8.6 NTS. A compatibilidade no host continua PHP 8.5+. Veja [Docker — Volte para o PHP 8.5](/guide/docker/overview/#volte-para-o-php-85).
- **Requisito de `ext-shmop`**: `Cache\Drivers\Shared` (e componentes apoiados nele, como `RateLimit` e `Router\MCP`) agora armazenam bytes crus em `ext-shmop` decodificados sob uma allow-list explícita em vez da serialização de `ext-sysvshm`. Garanta que `ext-shmop` esteja habilitada na instalação do PHP; segmentos de memória compartilhada da `v1.5` nunca são sobrescritos no lugar.
- **Dreno gracioso no `SIGTERM` e prazos de TLS**: `TCP_Server_CLI::$stopTimeout` agora tem padrão de `5` segundos para drenar requisições em andamento no `SIGTERM` antes de encerrar (defina `0` para parada imediata); registros TLS truncados expiram em `5` segundos mesmo com `connectionIdleTimeout === 0`; deferrals estacionados contabilizam `27.648 B` (`Request::GENERATION`).
- **Assinatura de `Router::route()`**: `Router::route()` aceita um novo parâmetro opcional ao final (`null|bool $stream = null`) para declarar rotas HTTP/2 em streaming; subclasses customizadas que sobrescrevem `Router::route()` devem adicioná-lo.
- **Validações estritas e guardas de sessão, fila e DDL**: Expressões `Cron` inválidas (faixas invertidas, campos fora do intervalo, steps sobre valor único, tokens desconhecidos), limites não positivos em `migrate up [N]`, colisões de slug de migração no mesmo segundo, payloads de fila fora de escalares/arrays e valores em `Session::save()` contendo objetos/enums/referências (ou `Session::regenerate()` e mutações de sessão não carregada após o envio do head) passam a lançar exceção em vez de seguir silenciosamente. Leases de fila em banco perdidos emitem `Events::Failed` mantendo o worker ativo, chaves raiz numéricas em sessão fazem round-trip sem rotacionar o ID e defaults string de DDL no MySQL contendo `\` agora são escapados corretamente.
- **Regras de relaxamento e guarda de caminho no `bootgly lint check`**: `bootgly lint check` agora aceita no máximo um argumento de caminho e reporta chamadas que relaxam padrões de segurança marcados com `#[Relaxation]` (como `WS_Server_CLI\Upgrade` com `anonymous: true` ou `origins:` customizado) salvo quando registradas com uma `Exemption` justificada em `bootgly.Lint.php`. Veja [Linter](/guide/linter/overview/).
- **Nomes de projeto reservados**: `AI` e `Desktop` entram na lista de nomes com que o caminho de um projeto não pode começar. Um projeto existente continua funcionando e o `bootgly projects list` avisa sobre ele; criar ou importar um é recusado. Veja em [Nomes reservados](/guide/getting-started/overview/) os passos para renomear.
- **Sobrescrita de `BOOTGLY_STORAGE_DIR` para projetos montados**: Projetos montados continuam usando `projects/<Name>/storage/` por padrão, e agora honram `BOOTGLY_STORAGE_DIR` quando definida explicitamente no ambiente (`<BOOTGLY_STORAGE_DIR>/projects/<slug>/`) em `migrate`, `seed`, `startup`, sessões, filas, agendamento, cache, storage e uploads, mantendo as mesmas checagens de posse e permissão (`0775`) na raiz escolhida. **Implantações que já exportam `BOOTGLY_STORAGE_DIR` devem mover o estado existente de `projects/<Name>/storage/`** (sessões, filas em arquivo, estado de agendamento, uploads, chaves JWT e certificados TLS) para `<BOOTGLY_STORAGE_DIR>/projects/<slug>/` antes de reiniciar para não deixar dados persistidos para trás. Veja [Storage](/guide/storage/overview/).
- **Paridade de precisão no protocolo binário do MySQL**: Consultas parametrizadas no MySQL/MariaDB agora respeitam o metadado `decimals` das colunas para que `FLOAT`, `FLOAT(M,D)`, `TIME(fsp)`, `DATE` zero (`'0000-00-00'`) e `DATETIME(fsp)`/`TIMESTAMP(fsp)` zero (`'0000-00-00 00:00:00.000…'`) retornem exatamente os mesmos valores que consultas sem parâmetros no protocolo de texto. Código que antes contornava `1.100000023841858`, `'0000-00-00 00:00:00'` em `DATE` zero ou `TIME(fsp)` com 6 casas em linhas binárias deve ser revisado. Veja [Tipos dos Drivers SQL](/manual/ADI/Databases/SQL/Drivers/Types/overview/).
- **Aquecimento de handler HTTP com `yield`**: Um handler do `HTTP_Server_CLI` que usa `yield` agora executa uma vez por worker na partida com um `Request` vazio (`method` e `URI` em branco) antes da primeira requisição real (na v1.5.x essa primeira execução acontecia apenas no primeiro pedido). Evite efeitos colaterais ou código dependente da requisição antes do primeiro `yield` ou casamento de rota.
- **Respostas HTTPS HTTP/1.1 delimitadas por fechamento sem `close_notify`**: O `HTTP_Client_CLI` agora reporta uma resposta HTTPS HTTP/1.1 sem `Content-Length` nem `Transfer-Encoding: chunked` cujo servidor fecha apenas o TCP sem alerta TLS `close_notify` como `0 Connection Lost` (preservando os bytes recebidos em `$Response->Body->raw`) conforme a RFC 9112 §9.8, em vez de `200`.
- **Validação de caracteres de controle em cabeçalhos do cliente HTTP**: Definir um valor de cabeçalho no `HTTP_Client_CLI` contendo qualquer caractere de controle ASCII além de TAB (`0x09`) agora lança `InvalidArgumentException` (antes apenas `CR` e `LF` lançavam).
- **Limite de respostas provisórias (`1xx`) no HTTP/2**: O `HTTP_Client_CLI` sobre HTTP/2 agora limita a `64` o número de respostas `1xx` antes da resposta final (`INTERIM_LIMIT`), falhando com `0 Invalid Response` se excedido.

### Atualizando para a v1.5.0

- **Servidores WebSocket dedicados (`WS_Server_CLI`)**: `WS_Server_CLI\Configs` agora aceita uma allowlist `origins:` verificada com `403` antes dos guards de autenticação (clientes que não enviam `Origin` continuam admitidos). O padrão permanece `[]` para manter implantações cross-origin funcionando, e um aviso na inicialização sinaliza `Guards` configurado com `origins` vazia. **Todo endpoint WebSocket dedicado autenticado por cookie ou confiado por posição de rede deve listar as origens das suas páginas em `origins:`** — veja [WS Server CLI — Origens permitidas](/manual/WPI/WS/WS_Server_CLI/overview/#origens-permitidas-proteção-contra-cswsh).
- **Layout de storage de runtime por projeto**: Projetos montados agora isolam seu estado de runtime dentro de `projects/<Name>/storage/` (`sessions/`, `queues/`, `schedule/`, `cache[-<euid>]/`, `temp/files/downloaded/`, `observability/`, `logs/`, `security/{jwt,tls}/`, `files/`, `systemd/`, `locks/`) via `Bootgly\ABI\Context`, **sempre ignorando `BOOTGLY_STORAGE_DIR`** (mesmo em containers somente leitura). Adicione `/storage/` ao `.gitignore` de cada projeto para nunca versionar arquivos de runtime. O rastreamento de processos (`storage/pids/`) permanece global na raiz do kit. A inspeção de processos (`States::list()`) e `bootgly logs` continuam descobrindo automaticamente `storage/projects/<scope>/{pids,logs}/` legado; ao atualizar uma implantação existente vinda de `storage/projects/<scope>/`, mova ou deixe recriar o estado persistido de `sessions/`, `queues/`, `schedule/`, `security/jwt/` e `security/tls/` para `projects/<Name>/storage/` e rode novamente `bootgly project <Name> startup` para regenerar as units do systemd.
- **Chaves derivadas, cookies e segredos**: Como `Context::identify()` ancora projetos montados em `projects/<Name>/storage/` (sem arquivo UUID), chaves derivadas, cookies e segredos rotacionam caso a pasta do projeto seja renomeada. Projetos montados usando o cookie de sessão padrão `'PHPSID'` agora recebem um nome determinístico por projeto `PHPSID_<hash8>` via `Request\Session::resolve()` (sobrescreva `Session::$name` explicitamente apenas quando apps irmãos precisarem compartilhar um cookie de sessão).
- **Reinício do systemd e readiness no startup**: As units systemd geradas agora usam `Restart=always` (em vez de `Restart=on-failure`) e adotam `--wait=auto` por padrão quando existem `configs/database/`, `configs/kv/` ou um `queues.php` não simbólico (adiando a detecção de Redis para o boot; controlável via `--wait=auto|targets`, `--wait-timeout=<seconds>` e `--no-wait`). Rode novamente `bootgly project <Name> startup` para atualizar units existentes.
- **Agendamento sub-minuto**: `Bootgly\ACI\Schedule\Cron` agora aceita expressões de 6 campos (`s m h dom mon dow`) além das de 5 campos, `Frequencies::Secondly` foi adicionado e `$at` aceita precisão opcional `HH:MM:SS`.
- **SQL Schema `Types::Decimal` e busca literal no MySQL**: `Types::Decimal` agora exige `->size(precision, scale)` explícito de forma uniforme em **SQLite, MySQL e PostgreSQL** tanto em `create()` quanto em `alter()`/`change()` (precisão/escala ausente ou inválida lança `InvalidArgumentException` nomeando a coluna) e compila para `TEXT` no SQLite para que strings decimais exatas não sofram arredondamento IEEE-754 (unidades menores em `Types::BigInteger` continuam sendo uma boa escolha para aritmética monetária inteira). No MySQL, as variantes `*Insensitive` de `Matches` preservam o uso de índices baseados na collation sem envolver colunas em `LOWER()` (em collations binárias, `LIKE` permanece sensível a maiúsculas/minúsculas salvo com `COLLATE` explícito ou expressão em minúsculas). Veja [Schema Blueprint](/manual/ADI/Databases/SQL/Schema/Blueprint/overview/).
- **Despacho e preparação de diretórios de fila fail-loud**: `WPI\Queues::dispatch()` e `WPI\Services\Mail::dispatch()` agora lançam `RuntimeException` quando `enqueue()`/`push()` retorna `false` (`Queues::push(): bool` permanece inalterado), e `ACI\Queues\Drivers\File::prepare()` lança `RuntimeException` (incluindo `Context::$reason` em ancestrais inseguros) quando a criação do diretório falha.
- **Permissões de diretórios compartilhados e POSIX ACLs**: Ancestrais graváveis pelo grupo sem o sticky bit são recusados pela validação do storage de projeto (defina `chmod +t <dir>`, modo `1775`), e arquivos sensíveis recém-criados (`ACME_Client\Account`, `ACME_Client\Challenges`, lock e arquivos `.seal-<nonce>` de `Schedule\State`) são restringidos explicitamente para `0600` para neutralizar POSIX ACLs padrão.

## O que é API pública

A API pública é **o que a documentação descreve**: os guias e o manual deste site, o PHPDoc dos
membros públicos, a saída de `--help` da CLI e as chaves de configuração documentadas. Uma classe
ou método ser `public` em PHP não a torna API pública por si só — se não está documentada, ou
está marcada `@internal`, pode mudar em qualquer release.

## Política de descontinuação

- Uma API substituída é **descontinuada na minor que traz a substituta**: o PHPDoc dela ganha
  uma tag `@deprecated`, a doc diz isso e as notas de release listam. Usá-la não emite aviso em
  runtime — sob o handler de erros do framework, um aviso `E_USER_DEPRECATED` é lançado como
  `ErrorException`, o que quebraria toda aplicação que ainda a chama.
- **Uma descontinuação nunca autoriza uma remoção na minor seguinte.** O jeito descontinuado
  continua funcionando, inalterado, até a próxima major.
- A próxima major (`2.0.0`) remove o que foi descontinuado durante a `1.x` — nada que não tenha
  sido descontinuado antes é removido.

## Política de suporte

| Versão | Correções de bug | Correções de segurança |
| --- | --- | --- |
| Minor `1.x` mais recente | ✅ | ✅ |
| Minors `1.x` anteriores | ❌ | ❌ — atualize para a minor mais recente |
| Pré-releases `-alpha` / `-beta` / `-rc` | até sair a release que precedem | até sair a release que precedem |
| `0.x` | ❌ | ❌ |

As correções saem como **patches da minor mais recente**; não há backports. Como uma atualização
de minor é desenhada para ser só uma troca de versão, manter-se atualizado é o caminho suportado.
A `1.0` **não** é uma linha de suporte de longo prazo (LTS): uma linha LTS pode ser declarada para
uma minor posterior, e seria anunciada nas notas de release e listada aqui; ela não é prometida.

Cada minor `1.x` acompanha as **duas minors mais novas do PHP** (`8.4+` na `1.0`, `8.5+` a partir da `1.5`). Avançar essa
janela de duas versões quando sai uma nova minor do PHP acontece em uma minor; deixar de suportar
antes da hora qualquer uma das duas minors acompanhadas é uma mudança major.

## Pré-releases

Pré-releases seguem o [Semantic Versioning 2.0.0 §9](https://semver.org/#spec-item-9) e precedem
uma release MINOR (`X.Y.0`) ou MAJOR (`X.0.0`) — releases PATCH nunca têm pré-releases. São sempre
numeradas (`N >= 1`) em três estágios:

| Estágio | Exemplo | Escopo e expectativas |
| --- | --- | --- |
| **Alpha** | `1.5.0-alpha.1` | Escopo parcial da milestone para validação antecipada e feedback. APIs novas introduzidas na milestone podem mudar sem aviso entre alphas. |
| **Beta** | `1.5.0-beta.1` | Capacidades principais implementadas e em estabilização. Ajustes pontuais de API ainda são possíveis antes do congelamento de escopo. |
| **Release Candidate** | `1.5.0-rc.1` | Escopo da milestone congelado. Apenas correções críticas de bugs e regressões antes de promover para a release estável. |

Pré-releases não carregam promessa de compatibilidade entre si e só são suportadas até sair a
release estável que precedem. No Docker Hub uma pré-release nunca move `latest` nem os aliases
`1`/`1.x` — só a tag exata e o alias de canal `alpha`/`beta`/`rc`.

Os repositórios de plataforma (`bootgly-console`, `bootgly-web`) e o kit inicial (`bootgly.kit`)
são tagueados em sincronia com o framework e seguem as mesmas regras.

## Referência

### String de versão

```text
{MAJOR}.{MINOR}.{PATCH}                     # release estável (ex.: 1.4.14, 1.5.0, 2.0.0)
{MAJOR}.{MINOR}.0-{alpha|beta|rc}.{N}       # pré-release MINOR / MAJOR (N >= 1; ex.: 1.5.0-alpha.1, 2.0.0-rc.1)
```

A tag git carrega o prefixo `v` (`v1.2.3`, `v1.5.0-alpha.1`); `BOOTGLY_VERSION` e as tags Docker
não. Entre releases a `dev` reporta o próximo alvo com o sufixo `-dev` (`1.5.0-dev`); essa string
nunca é tagueada nem publicada, e a `main` acompanha sempre a última release estável.

### Convenção de commits

```text
<type>(<scope>): <description>
```

[Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/). `feat` sai numa
minor, `fix` numa patch, `!` ou um rodapé `BREAKING CHANGE:` numa major.

### Política de segurança

```text
https://github.com/bootgly/bootgly/blob/main/.github/SECURITY.md
```

Versões suportadas para correções de segurança, os canais privados de report e o histórico de
auditorias. Veja também o [guia de Segurança](/guide/security/overview/).
