# Projetos

O Bootgly organiza aplicações como **projetos** — diretórios autocontidos dentro de `projects/` que contêm um arquivo de boot. Cada projeto declara seus metadados (nome, descrição, versão, autor) e uma Closure de boot que inicializa a aplicação.

Um projeto pode ficar em **qualquer profundidade** dentro de `projects/`. Um diretório como `Demo/` pode agrupar vários **subprojetos** (`Demo/HTTP_Server_CLI`, `Demo/TCP_Server_CLI`, …), cada um iniciado de forma independente pelo seu caminho. Os projetos são gerenciados inteiramente pelo comando CLI `project`, que lista, executa, para, inspeciona e recarrega a quente.

## Estrutura do projeto

Um projeto é um diretório dentro de `projects/` (em qualquer profundidade) contendo um arquivo de boot nomeado pela **folha** (leaf) da pasta — a convenção é `{folha}.Project.php`. O nome do arquivo corresponde ao último segmento do caminho, não ao caminho completo.

```
projects/
├── Bootgly.projects.php          ← the registry (allow-list)
├── Site/                         ← a flat project (one path segment)
│   └── Site.Project.php
└── Demo/                         ← a grouping folder (not a project itself)
    ├── HTTP_Server_CLI/
    │   └── HTTP_Server_CLI.Project.php
    └── TCP_Server_CLI/
        └── TCP_Server_CLI.Project.php
```

Aqui `Demo/HTTP_Server_CLI` e `Demo/TCP_Server_CLI` são dois subprojetos agrupados sob `Demo/`. O próprio `Demo/` não tem `.Project.php` — é apenas um contêiner.

### Exemplo de arquivo de boot

Cada arquivo de boot retorna uma instância `Project` com metadados e uma Closure de boot:

```php
use Bootgly\API\Projects\Project;

return new Project(
   name: 'Generic Project',
   description: 'A generic Bootgly project example',
   version: '1.0.0',
   author: 'Your Name',
   exportable: true,

   boot: function (array $arguments = [], array $options = []): void
   {
      // Initialize and run your application here
   }
);
```

O construtor deriva `path` (o diretório absoluto do projeto) e `folder` (o caminho do projeto **relativo a** `projects/`, ex.: `Demo/HTTP_Server_CLI`) automaticamente a partir da localização do arquivo de boot — `folder` é o identificador canônico do projeto.

## O registro de projetos

Um único arquivo na raiz de `projects/` — **`Bootgly.projects.php`** — declara todos os projetos registrados. Ele é ao mesmo tempo o mapa de interfaces (quais projetos pertencem a CLI e/ou WPI) **e a fronteira de segurança**: apenas os caminhos listados aqui podem ser iniciados.

Ele retorna um mapa indexado por projeto, mantido em **ordem alfabética por caminho**. Cada chave é o caminho canônico de um projeto (relativo a `projects/`); cada valor lista as `interfaces` que ele serve:

```php
<?php
return [
   'Demo/CLI'             => ['interfaces' => ['CLI']],
   'Demo/HTTP_Server_CLI' => ['interfaces' => ['WPI']],
   'Demo/TCP_Server_CLI'  => ['interfaces' => ['WPI']],
   'Site'                 => ['interfaces' => ['CLI']],
];
```

Um projeto que serve ambas as interfaces lista as duas: `['interfaces' => ['CLI', 'WPI']]`. Projetos Web são servidos pelo próprio servidor HTTP CLI do Bootgly e sempre iniciados pelo nome (`bootgly project <path> start`) — não existe modo SAPI web nem default de autoboot.

### Por que uma allow-list

Como os projetos podem aninhar arbitrariamente, um atacante que comprometesse a sua árvore de projetos poderia esconder um `.Project.php` aninhado malicioso e fazê-lo executar. O registro fecha essa porta: `bootgly project <caminho> start` executa **apenas** caminhos que sejam chaves exatas de `Bootgly.projects.php`. Qualquer outra coisa — um caminho não registrado, uma pasta de agrupamento (`Demo`), path traversal (`..`), um caminho absoluto, uma barra invertida ou um null byte — é rejeitada, e o diretório resolvido é ainda enjaulado sob a base `projects/`.

Para tornar um novo projeto executável, use `bootgly projects create` — ele gera o diretório, o arquivo de boot e a entrada do registro em um único passo. O arquivo de registro é gerenciado por máquina pelo `create`/`import` (as entradas são re-emitidas ordenadas; comentários adicionados à mão dentro do array não são preservados).

Todo valor é re-emitido como um literal PHP escapado, o arquivo é verificado pelo parser antes de ser instalado e a escrita é atômica — então nenhum nome de projeto ou metadado consegue deixar o registro sem parse. Os caminhos criados por `create`/`import` seguem um alfabeto de nomes: cada segmento começa com maiúscula e usa apenas letras, números, `_` ou `-` (ex.: `App` ou `App/API`). Um caminho registrado à mão antes dessa regra continua funcionando — a fronteira é a verificação no allow-list, não o alfabeto.

## Criando um projeto

`bootgly projects create` é a maneira canônica de iniciar um novo projeto. Em terminais interativos, ele abre um **wizard**:

```bash :toolbar="true";
php bootgly projects create
```

O wizard prepara o kit na primeira execução — todos os submodules de plataforma (`Console` e `Web`), os recursos via `bootgly kit boot` e os exemplos embarcados, nada disso perguntado —, depois pergunta o modo de criação:

- **Usar o que já foi importado** — o primeiro modo não cria nada. Um kit preparado já carrega todos os projetos exportáveis das plataformas, então ficar como está e abrir um deles é uma forma legítima de começar; a opção informa quantos o kit tem;
- **Do zero (from scratch)** — um projeto `CLI` ou `WPI` mínimo gerado a partir dos stubs do framework: ele pergunta o caminho do projeto, interface, porta e metadados, mostra um resumo e confirma;
- **Importando de um remoto Git** — ele pergunta a URL do repositório (verificada no prompt, veja *Importando um projeto*), o caminho de destino e a interface, e então delega ao `bootgly projects import`: o repositório é clonado, validado contra a assinatura `*.Project.php` e registrado.

Apenas projetos declarados com `exportable: true` — escrito como o literal `true` — na assinatura `new Project(...)` são estocados como exemplos e oferecidos pelo wizard; `--from=<origem>` copia o projeto de plataforma que você nomear.

Não-interativamente (CI, scripts, agentes de IA), tudo vem das flags:

```bash
php bootgly projects create App/API --from=scratch --interfaces=WPI --port=8080 --yes
php bootgly projects create --from=Demo/HTTP_Server_CLI --yes
```

**Todo projeto que você cria é bootado — um repositório git próprio.** O
`create` roda o hook `bootgly project <Name> boot`: o scaffold — a assinatura
do projeto, um registro `tests/` com uma suíte de exemplo e um `.gitignore`
(ignorando `/vendor/` e os segredos `configs/**/.env`) — chega como um commit inicial, então `git log`,
branches e um remote da sua escolha funcionam desde o primeiro minuto.
`--no-git` pula o hook; numa máquina sem identidade git configurada, o
repositório fica inicializado com o scaffold em stage e nada é commitado em
seu nome. Um projeto aninhado (ex.: `App/API` dentro de `App`) entra no
repositório do pai em vez de aninhar outro.

Os **exemplos de plataforma embarcados** — os Demos, os jogos do Console e os
apps Web — são importados automaticamente quando o kit é preparado (primeiro
boot, e sempre que uma plataforma é inicializada), então um kit recém-criado
sempre carrega guias vivos para pessoas e agentes de IA. Eles chegam **sem
boot** — são guias, não trabalho seu; adote um com
`php bootgly project <Name> boot`. Um exemplo que você apagar continua
apagado. O kit em si nunca rastreia `projects/` — cada projeto é a unidade de
versionamento, e o **Composer também é por projeto**: rode `composer require`
dentro de `projects/<Name>/`, e o framework carrega o `vendor/autoload.php`
daquele projeto quando ele sobe.

## Importando um projeto

Qualquer diretório que carregue a **assinatura de projeto Bootgly** — um arquivo `*.Project.php` na raiz — é um projeto importável. O `bootgly projects import` busca um a partir de uma URL de repositório git:

```bash :toolbar="true";
php bootgly projects import https://github.com/foo/project1 Project1
```

O repositório é clonado (git do sistema) com o **histórico completo**, validado contra a assinatura, colocado em `projects/Project1/` — `.git`, remote `origin` e tudo, então você continua commitando e dando push de lá — e registrado na allow-list. Quando o nome de destino difere do da origem, o arquivo de assinatura é renomeado para o novo leaf e deixado **sem commit** para você revisar. Toda regra que o registro impõe é verificada antes da cópia, então uma importação recusada não deixa nada para trás.

A URL é verificada antes de qualquer coisa ser escrita ou executada. Aceitas: `https://` sem credenciais, SSH (`git@host:dono/repo.git` ou `ssh://git@host/dono/repo.git`), `file://` sem credenciais e um caminho local. Recusadas, cada uma com sua solução:

- **credenciais na URL** — `https://usuario:token@…`, um token como nome de usuário, qualquer parte de usuário numa URL `file://`, ou um endereço SSH `usuario:senha@host:caminho`: deixe o git fornecê-las por um credential helper (`git help credentials`) ou use SSH;
- **um remote helper** — `ext::` (executa um comando), `fd::` ou qualquer `<name>::`: clone o repositório você mesmo e importe o caminho local;
- **um transporte em texto puro** — `http://`, `git://`, `ftp://`: use `https://` ou SSH;
- **um transporte não suportado** — qualquer outro esquema (`rsync://`, `ssh+git://` — escreva `ssh://` ou `git+ssh://`);
- **uma URL malformada** — vazia, que começa com hífen, carrega um caractere de controle ou espaços nas pontas, tem texto antes do `esquema://`, uma terceira barra depois dele ou uma barra a menos (`https:/…`), ou tem `?`, `#`, `\` ou um espaço na parte do host.

O clone roda sem shell e sem prompts no terminal (o git não pede usuário nem senha — use um credential helper ou SSH), sob o prazo de rede e `GIT_ALLOW_PROTOCOL=file:https:ssh`, então uma reescrita `insteadOf` para outro transporte também falha. Um `GIT_ALLOW_PROTOCOL` que você já exporta estreita essa lista (só os transportes que os dois nomeiam), nunca a amplia. O clone é preparado em um diretório temporário privado (nome aleatório, modo `0700`) que é removido quando a importação dá certo, é recusada — Ctrl+C no prompt incluído — ou falha, e nenhuma saída mostra as credenciais da URL. Desde a 1.0.10.

As linhas que o git imprime durante o clone aparecem como texto: um carriage return (o repaint de progresso do git) é descartado, e todo outro caractere de controle exceto o TAB — nas mensagens `remote:` de um remoto, num caminho, num nome de tag — vira um escape visível (`\u001b`, `\u009b`) em vez de chegar ao terminal; um byte que não é UTF-8 vira `?`. Isso vale para um terminal UTF-8. Desde a 1.0.12.

> [!WARNING]
> Projetos importados executam código de terceiros ao serem iniciados (`start`, `restart`, uma unidade `startup`), no seu `migrate`, `seed` e `schedule`, e quando seus testes ou filas rodam — o comando pede confirmação (pule com `--yes`). `projects list` e `project <caminho> info` só leem a assinatura. Um repositório cujo `*.Project.php` é um link simbólico, ou que carrega um launcher `bootgly` ou um link simbólico chamado `bootgly` (o comando global `bootgly` o executaria de dentro do projeto), é recusado. Desde a 1.0.10.

## Os comandos `projects` e `project`

Dois comandos dividem o trabalho pelo que endereçam. `projects` é o kit como um todo — o registro (`create`, `import`, `list`) e o que está rodando nele (`show`); `project <Name>` é um projeto que você nomeia. Rode `php bootgly projects` ou `php bootgly project` para ver os subcomandos de cada um:

```mermaid
graph LR
  projects["php bootgly projects"]
  projects --> create["create"]
  projects --> import["import"]
  projects --> list["list"]
  projects --> ps["show"]
  project["php bootgly project &lt;Name&gt;"]
  project --> boot["boot"]
  project --> start["start"]
  project --> stop["stop"]
  project --> show["show"]
  project --> reload["reload"]
  project --> restart["restart"]
  project --> info["info"]
  project --> migrate["migrate"]
  project --> seed["seed"]
  project --> proto["proto"]
  project --> logs["logs"]
  project --> schedule["schedule"]
  project --> queue["queue"]
  project --> startup["startup"]
  project --> unstartup["unstartup"]
  project --> status["status"]
```

### `projects create`

Cria um novo projeto — wizard em terminais interativos, flags caso contrário:

```bash
php bootgly projects create [<Name>] [--platform=console,web] [--from=scratch|<source>] \
   [--interfaces=CLI|WPI] [--port=] [--description=] [--version=] [--author=] [--yes]
```

- `--platform` — restringe o que a primeira execução do kit configura, separado por vírgula. Todas as plataformas são configuradas por padrão (submodules `Console` e `Web` inicializados, `bootgly kit boot` executado, exemplos embarcados importados), então essa flag só importa quando você quer menos: `--platform=console` para uma delas, `--platform=none` para ficar só com a plataforma base. Uma execução posterior configura apenas o que ela nomear — uma plataforma que você removeu continua removida;
- `--from` — `scratch` (padrão) ou o caminho de um projeto de plataforma (ex.: `Demo/HTTP_Server_CLI`). Importações de plataforma mantêm o próprio caminho (`<Name>` é opcional) e atualizam uma cópia existente — a cópia nova é construída ao lado da antiga e trocada só depois de completa. Só uma cópia de projeto (um diretório com `*.Project.php` na raiz) é atualizada; um grupo de projetos ou um diretório feito à mão nesse caminho é recusado, nunca substituído;
- `--interfaces` — interface vinculada a um projeto do zero (`CLI` por padrão);
- `--port` — porta HTTP escrita no arquivo de um projeto WPI do zero (`8080` por padrão); um número entre 1 e 65535, recusada caso contrário;
- `--description`, `--version`, `--author` — metadados escritos no arquivo do projeto; aspas e barras invertidas são armazenadas com segurança, caracteres de controle são recusados;
- `--yes` — pula confirmações;
- `--no-git` — pula o hook de boot (o repositório git próprio do projeto, criado e commitado por padrão nos creates from-scratch);
- `--refresh` — com `--from=<origem>`, substitui um destino que já é um repositório git. Sem ela o comando recusa: um repositório em `projects/` é a sua única cópia daquele histórico.

O nome que você passa para o `create` é seu: um exemplo de **plataforma** que tomaria o mesmo caminho não é estocado, então o primeiro comando num kit novo nunca perde para um nome que você nunca viu. Nomes que o **framework** embarca (`Demo/*`) são a exceção — esses são recusados de saída, antes de qualquer estocagem, porque a prateleira de onde seriam tirados é onde a cópia mora.

Um valor de `--platform` não implementado também é recusado, em qualquer layout: antes ele era aceito e descartado num checkout do framework e num kit sem `.gitmodules`.

Configurar uma plataforma inicializa o submodule dela — e, quando o kit a fixa num commit posterior a uma release, a traz de volta para essa release (`Console: pinned past a release — using v1.0.1.`) — pelo engine git do Bootgly: sem shell, mensagens do git em inglês, sem prompt de credenciais, sob o prazo de rede. As linhas que o git imprime aparecem como texto — um carriage return descartado, todo outro caractere de controle exceto o TAB como um escape visível (`\u001b`, `\u009b`), um byte que não é UTF-8 como `?` — e o nome da release também. Desde a 1.0.12.

### `project boot`

Boota um projeto — inicializa os recursos que um projeto seu carrega. Hoje isso é o controle de versão (um repositório git próprio, com a árvore atual como commit inicial); mais responsabilidades chegarão aqui conforme o ciclo de vida do projeto crescer:

```bash
php bootgly project <Name> boot
```

O `projects create` roda o mesmo hook para todo projeto from-scratch. Os exemplos de plataforma embarcados chegam sem boot; este subcomando é como você adota um. Uma importação por URL já traz repositório e histórico próprios. Best-effort por design: shell desabilitado, git ausente ou identidade não configurada degradam para uma nota, nunca para uma falha.

### `projects import`

Importa um projeto de uma URL de repositório git (`https://`, SSH, `file://` ou um caminho local — veja *Importando um projeto* para o que é recusado) que carregue a assinatura `*.Project.php`. Sem argumentos, terminais interativos escolhem antes a fonte da importação — as Plataformas (uma multi-seleção mostrando quantos projetos exportáveis estão disponíveis) ou um remoto Git (pergunta a URL):

```bash
php bootgly projects import <url> [<Name>] [--interfaces=CLI|WPI] [--yes]
```

### `projects list`

Lista todos os projetos registrados — uma linha para cada, com as interfaces que o registro vincula a ele e a descrição que a assinatura carrega. A descrição é cortada na largura do terminal, nunca quebrada em linhas. A assinatura é lida, nunca executada: a descrição vem de um literal de string simples em `return new Project(...)` (um valor calculado aparece como `(dynamic)`), uma assinatura ausente, que é um link simbólico, maior que 256 KiB, que não faz parse ou não faz `return new Project(...)` é listada como `(invalid signature: <motivo>)` enquanto o resto da listagem é impresso. Os metadados aparecem como texto: um caractere de controle neles vira um escape visível (`\u001b`, `\u009b`) e um byte que não é UTF-8 vira `?`, marcas bidi e de largura zero são removidas, e markup de Output não é renderizado. Desde a 1.0.12 — antes, caracteres de controle eram removidos.

Um projeto cujo nome foi reservado depois de criado recebe um aviso abaixo da tabela: ele continua rodando, mas pode colidir com a plataforma desse nome (desde a v1.6.0).

```bash :toolbar="true";
php bootgly projects list
```

Exemplo de saída:

```
╔═════╤══════════════════════╤════════════╤═══════════════════════════════════════════════════════╗
║ #   │ Project              │ Interface  │ Description                                           ║
╟─────┼──────────────────────┼────────────┼───────────────────────────────────────────────────────╢
║ 1   │ App/API              │ WPI        │ Orders API                                            ║
║ 2   │ Demo/CLI             │ CLI        │ Demonstration project for Bootgly CLI features        ║
║ 3   │ Demo/HTTP_Server_CLI │ WPI        │ Demonstration project for Bootgly HTTP Server CLI     ║
╚═════╧══════════════════════╧════════════╧═══════════════════════════════════════════════════════╝
```

### `projects show`

Mostra toda **instância em execução** entre os projetos registrados — o `ps` do kit. Uma linha por instância, nunca por projeto: um projeto pode ter várias (uma por porta vinculada nos servidores, uma por PID do master nos workers de console e de schedule), e a instância é o que você endereça por porta em `stop`/`reload` ou com `--instance` em `logs`:

```bash :toolbar="true";
php bootgly projects show
```

Exemplo de saída:

```
╔══════════════════════╤══════════╤═══════════╤═════════╤════════╤═════════╤════════╤══════════════╤═════╗
║ Project              │ Instance │ Interface │ Status  │ Master │ Workers │ Uptime │ Address      │ Tap ║
╟──────────────────────┼──────────┼───────────┼─────────┼────────┼─────────┼────────┼──────────────┼─────╢
║ Demo/HTTP_Server_CLI │ 8080     │ WPI       │ running │ 41230  │ 4       │ 2h 15m │ 0.0.0.0:8080 │ yes ║
║ App/API              │ 8443     │ WPI       │ paused  │ 41301  │ 4       │ 2h 14m │ 0.0.0.0:8443 │ yes ║
║ App/API              │ 41988    │ CLI       │ running │ 41988  │ -       │ 5m 12s │ -            │ -   ║
╚══════════════════════╧══════════╧═══════════╧═════════╧════════╧═════════╧════════╧══════════════╧═════╝
```

A vivacidade vem do lock da instância — a mesma prova que `project <Name> show` usa —, então um arquivo de estado deixado por um crash nunca aparece como running. `Tap` diz se a instância publica o socket de log ao vivo ao qual o `logs -f` se conecta. Num terminal estreito a tabela abre mão das colunas secundárias primeiro — `Tap`, `Workers`, `Master`, `Interface`, depois `Address` e `Uptime` —, como o `pm2 ps` faz; `Project`, `Instance` e `Status` ficam sempre, e o `--json` carrega todos os campos sempre. Duas flags:

- `--all` — lista também o que ainda está registrado mas não roda mais (`stopped`): o tombstone que um stop limpo deixa, ou um documento cujo master se foi;
- `--json` — um documento JSON com as mesmas linhas (`project`, `instance`, `interface`, `status`, `master`, `workers`, `uptime` em segundos, `address`, `tap`), para scripts e agentes.

Sem nada rodando, imprime `No running instance found.` — e, quando existem arquivos de estado que este usuário não consegue verificar, uma dica nomeando a conta de serviço que os iniciou.

### `project start`

Boota um projeto pelo seu caminho:

```bash
# Run a subproject by its path
php bootgly project Demo/HTTP_Server_CLI start

# Run in interactive mode
php bootgly project Demo/HTTP_Server_CLI start -i

# Run in monitor mode
php bootgly project Demo/HTTP_Server_CLI start -m
```

Você pode inverter a ordem dos argumentos (subcomando primeiro):

```bash
php bootgly project start Demo/HTTP_Server_CLI
php bootgly project stop Demo/HTTP_Server_CLI
```

Opções disponíveis:

| Opção | Descrição |
|-------|-----------|
| `-d` | Executa em modo daemon (padrão) |
| `-i` | Executa em modo interativo |
| `-m` | Executa em modo monitor |

#### Múltiplas instâncias

Um projeto servidor pode rodar **múltiplas instâncias ao mesmo tempo** — uma por porta. A porta bound é o qualificador de instância, então inicie instâncias extras sobrescrevendo a variável de ambiente `PORT`:

```bash
php bootgly project start Blog             # instance on the project's default port (8080)
PORT=8081 php bootgly project start Blog   # second instance on 8081
```

Iniciar uma segunda instância em uma porta já em uso pelo mesmo setup falha com um erro limpo — o servidor obtém um lock não-bloqueante nos arquivos de estado qualificados por porta antes de subir os workers.

O comando `start` também aceita opções de espera por prontidão (implementadas em `Bootgly\ACI\Process\Waiter`, compartilhadas com `schedule run`, `queue run` e `startup`):

- `--wait[=auto|targets]` — aguarda antes de subir os endpoints descobertos via `auto` (primário e réplicas não-SQLite em `configs/database/`, `configs/kv/` habilitado e `queues.php` com Redis) ou alvos `host:port`, `[ipv6]:port` e `unix:///path` separados por vírgula;
- `--wait-timeout=<seconds>` — tempo máximo de espera em segundos (padrão: `60`, backoff exponencial de `0.25s` com teto de `5.0s`, cancelado de forma limpa em `SIGTERM`/`SIGINT`/`SIGQUIT`);
- `--no-wait` — pula a espera por prontidão (não pode ser combinado com `--wait`).

### `project stop`

Para um projeto em execução enviando SIGTERM ao processo master. Se o processo não terminar em 5 segundos, envia SIGKILL:

```bash :toolbar="true";
php bootgly project Demo/HTTP_Server_CLI stop
```

Isso para **todas as instâncias em execução** do projeto. Para parar uma única instância, passe o qualificador dela — a porta bound para servidores (ou o PID do master para projetos TUI):

```bash :toolbar="true";
php bootgly project stop Blog 8081   # stops only the instance on port 8081
```

### `project show`

Mostra o status atual de um projeto em execução — um card de status por instância — incluindo PID, workers, endereço e uptime:

```bash :toolbar="true";
php bootgly project Demo/HTTP_Server_CLI show
```

Exemplo de saída:

```
┌─ Project Status ────────────────────┐
│ Project        Demo/HTTP_Server_CLI │
│ Type           WPI                  │
│ Status         running              │
│ Master PID     12345                │
│ Workers        11/11                │
│ Address        0.0.0.0:8082         │
│ Uptime         2h 15m 30s           │
└─────────────────────────────────────┘
```

### `project logs`

Lê o backlog de logs persistido de um projeto e, com `-f`, o segue **ao vivo** — em qualquer modo
de servidor, Daemon incluído. Endereçado pelo nome, nunca pela porta; `--instance` restringe a uma
instância — no backlog pelo campo `instance` dos records, e ao vivo escolhendo qual tap seguir (com
várias vivas e sem `--instance`, o `-f` as lista e recusa). Veja o
**[guia do CLI de Logs](/guide/logs/overview/)** para o fluxo completo e os filtros:

```bash :toolbar="true";
php bootgly project Demo/HTTP_Server_CLI logs -f
php bootgly project Demo/HTTP_Server_CLI logs --since=15m --level=warning --json
```

### `project schedule`

Roda os jobs cron-style de um projeto (o seu `schedule.php`) — o comando **monta** o
ambiente do projeto (configs, catálogos, autoloader, procedência de logs, storage de runtime
isolado do projeto) sem rodar sua entrada de boot, então o servidor de um projeto WPI nunca sobe.
O worker registra uma instância qualificada por PID, então `show`/`stop`/`logs` o endereçam, e
recarrega `schedule.php` ao vivo via `SIGUSR2`/`SIGHUP` (`systemctl reload`). Veja o
**[guia do Scheduler](/guide/scheduler/overview/)**:

```bash :toolbar="true";
php bootgly project App schedule run                     # worker loop (minute boundary for 5-field; earliest second for 6-field; SIGTERM stops it)
php bootgly project App schedule run --wait=auto         # wait for DB/KV/Redis before starting
php bootgly project App schedule list                    # registered jobs and their next run
```

`project schedule run` também aceita `--wait[=auto|targets]`, `--wait-timeout=<seconds>` e `--no-wait`.

### `project queue`

Executa ou inspeciona os workers de fila em segundo plano de um projeto (o seu `queues.php`) —
assim como `project schedule`, o comando **monta** o ambiente do projeto (`ABI\Context`, configs,
catálogos, autoloader, procedência de logs) sem rodar sua entrada de boot, então o servidor de um
projeto WPI nunca sobe. O worker `run` registra uma instância qualificada por PID (`show`/`stop`/`logs`
o endereçam) e aceita `--workers=`, `--memory=`, `--stop-when-empty`, `--drain=`, `--sleep=`,
`--wait[=auto|targets]`, `--wait-timeout=<seconds>` e `--no-wait`.
Veja o **[guia de Filas](/guide/queues/overview/)**:

```bash :toolbar="true";
php bootgly project App queue run                   # consome a fila default
php bootgly project App queue run emails --workers=4
php bootgly project App queue list                  # imprime as filas conhecidas e contagens prontas
```

### Storage de runtime por projeto

Quando um projeto é montado (`project start`, `project schedule`, `project queue`, `project migrate`,
`project seed`, …), o Bootgly vincula o escopo codificado dele (`Projects::encode()` — `/` codificado
como `~`, ex.: `App~API`) **e** a raiz de storage local do projeto (`projects/<Name>/storage/`) em
`Bootgly\ABI\Context`. Cada subsistema de runtime isola automaticamente seus arquivos sob
`projects/<Name>/storage/` por padrão, ou sob `<BOOTGLY_STORAGE_DIR>/projects/<slug>/` quando
`BOOTGLY_STORAGE_DIR` é definida explicitamente no ambiente:

```
projects/<Name>/storage/
├── sessions/                ← registros File/Cache de sessão, .secret e .cache.key
├── queues/                  ← fila File <name>/{ready,reserved,failed}/
├── schedule/                ← state.json, state.json.bak, state.json.lock, locks de jobs
├── cache/                   ← cache File padrão e templates compilados (CLI / mesmo usuário)
├── cache-<euid>/            ← cache File e templates compilados por usuário (workers rebaixados)
├── temp/files/downloaded/   ← staging de uploads HTTP multipart (Context::upload())
├── observability/           ← snapshots de métricas Prometheus por worker
├── logs/                    ← sink de arquivo padrão no modo Daemon ({channel}.log)
├── locks/
│   ├── migrations/          ← <scope>.lock (project migrate)
│   └── seeders/             ← <scope>.lock (project seed)
├── security/
│   ├── jwt/                 ← .secret HMAC do JWT\Vault
│   └── tls/                 ← chaves de conta ACME e certificados do Auto-TLS
├── files/                   ← disco local padrão do Storage
└── systemd/                 ← staging de units do `project startup` fora de root (0700)
```

O rastreamento de processos permanece **global** na raiz do kit (`storage/pids/` — acompanhando
`BOOTGLY_STORAGE_DIR` quando definido) para que `show`, `stop`, `reload`, `restart` e `projects show`
mantenham um único registro unificado entre todos os projetos.

> [!NOTE]
> **Git ignore.** Adicione `/storage/` ao `.gitignore` de cada projeto (já incluído em projetos
> recém-criados) para que o estado de runtime nunca seja commitado. O `.gitignore` da raiz do
> framework também ignora `projects/**/storage/`.

> [!WARNING]
> **Renomear ou mover um projeto rotaciona identificadores derivados.** Como `Context::identify()`
> incorpora tanto a raiz de storage local do projeto quanto o slug codificado, renomear ou mover o
> diretório do projeto altera o nome padrão do cookie de sessão (`PHPSID_<hash8>`), prefixos de
> cache/fila, contextos HMAC e chaves padrão de segmento SysV (e deixa de apontar para os arquivos
> `.secret` / `.cache.key` do diretório antigo). Planeje uma mudança de caminho como uma troca de
> segredos/sessões ou migre os arquivos e defina sobrescritas explícitas (por exemplo `Session::$name`)
> quando precisar de continuidade.

Como cada projeto possui sua própria subárvore, **múltiplos projetos — inclusive rodando sob
usuários Linux de runtime distintos — coexistem sem conflito em um único kit**, sem disputas por
posse de diretórios, caches, sessões, uploads, filas, estado de agendamento ou segmentos SysV.
Implantações com ACL POSIX de grupo compartilhado (como `/var/www`) exigem o **sticky bit (`1775` /
`chmod +t`)** nos diretórios ancestrais graváveis pelo grupo (mantendo `Process\State`, `Session`,
`Cache`, `Demotable` e o staging do `ProjectCommand` alinhados); verificações estritas de dono e
ausência de escrita para grupo/outros permanecem aplicadas em `projects/<Name>/storage/` e no
`storage/pids/` global (links simbólicos, diretórios graváveis por todos e ancestrais graváveis pelo
grupo sem sticky bit são sempre recusados). Servidores iniciados como root que rebaixam privilégios
para um `user`/`group` de runtime provisionam suavemente os diretórios por projeto `files/`,
`queues/`, `schedule/` e `security/jwt/` junto de `sessions/`, `temp/files/downloaded/`,
`cache-<uid>/`, `logs/` e `observability/`. Fora de root, `project startup` faz staging dos units
em `projects/<Name>/storage/systemd/` quando os ancestrais não podem ser substituídos e recua para
um diretório `0700` verificado em `/tmp/bootgly-<euid>/` caso algum ancestral possa ser substituído.

> [!TIP]
> **Upgrade a partir de `storage/projects/<scope>/`.** Versões anteriores mantinham os dados de
> projetos montados sob `storage/projects/<scope>/`. Os arquivos existentes lá **não** são movidos
> automaticamente: `project logs` e a descoberta de processos (`show`, `stop`, `reload`, `restart`)
> continuam varrendo o legado `storage/projects/<scope>/{logs,pids}/` junto dos novos caminhos,
> enquanto sessões, filas, estado de agendamento, caches, arquivos locais de storage, locks e
> segredos JWT passam a ler de `projects/<Name>/storage/`. Antes de iniciar a versão atualizada,
> drene ou mova os diretórios com estado (`files/`, `queues/`, `schedule/`, `security/jwt/`,
> `security/tls/`, `sessions/` se quiser preservar logins) para `projects/<Name>/storage/` com posse
> e permissões equivalentes e remova a subárvore legada vazia após confirmar.

Scripts e testes executados fora de um projeto montado continuam usando os caminhos de topo em
`storage/` (`storage/pids/`, `storage/sessions/`, `storage/queues/`, …).

### Estado de processo (arquivos PID)

Quando um servidor ou processo de console inicia, ele salva o estado do processo (PID do master, PIDs dos workers, tipo, etc.) em um arquivo JSON sob o diretório **global** `storage/pids/` na raiz do kit. O arquivo é nomeado pelo caminho canônico codificado do projeto (`/` codificado como `~`), mais um **qualificador de instância**: a porta bound para servidores, o PID do processo para projetos TUI, workers de schedule/queue e clients WPI. Executar `Demo/HTTP_Server_CLI` na porta 8082 cria `storage/pids/Demo~HTTP_Server_CLI.8082.json`. Um **projeto só de Console** iniciado com `project start` também registra uma instância, qualificada pelo PID do master — assim `show`, `stop` e `logs` conseguem endereçá-lo. Instâncias de servidor publicam ainda um irmão `.logs.sock`: o socket do tap de logs ao vivo ao qual o `logs -f` se anexa. Instâncias de servidor e de Console também estampam esse qualificador em todo record que escrevem — o campo `instance` pelo qual o `logs --instance` filtra; records de clients não carregam nenhum.

Como clients qualificam por PID, qualquer número de processos client do mesmo projeto pode rodar ao mesmo tempo — incluindo geradores de carga com fork, onde cada filho forkado constrói sua própria instância de client.

Os comandos `project stop`, `project show`, `project reload`, `project restart` e `projects show` varrem primeiro o `storage/pids/` global e ainda descobrem entradas legadas em `storage/projects/<scope>/pids/` (arquivos legados sem qualificador, `<project>.json`, ainda são reconhecidos).

### `project reload`

Envia um sinal de hot-reload (`SIGUSR2`) a todas as instâncias recarregáveis em execução de um projeto — servidores e workers do scheduler, sem sinalizar supervisores de fila —, permitindo recarregar código ou agendamentos sem um restart completo, ou a uma única instância quando um qualificador é passado:

```bash
php bootgly project Demo/HTTP_Server_CLI reload
php bootgly project reload Blog 8081   # reloads only the instance on port 8081
```

### `project restart`

Para e então inicia o projeto novamente, preservando a porta da instância. Com uma única instância em execução a porta é derivada automaticamente; com múltiplas instâncias, passe a porta da que deve reiniciar:

```bash
php bootgly project Demo/HTTP_Server_CLI restart
php bootgly project restart Blog 8081   # restarts only the instance on port 8081
```

### `project startup`

Instala o serviço do SO que sobe o projeto no boot — o `pm2 startup` de um projeto. Só systemd, por enquanto: numa máquina iniciada por qualquer outro init (OpenRC, runit, um container cujo PID 1 é a própria aplicação, macOS) o comando nomeia a plataforma, imprime o comando que um serviço escrito à mão precisa rodar e para.

```bash
php bootgly project Demo/HTTP_Server_CLI startup
```

Rodado como uma conta não-root, o comando prepara os units em `projects/<Name>/storage/systemd/` (um diretório `0700` que só essa conta consegue entrar ou escrever — permitindo que usuários distintos no mesmo kit façam staging dos próprios projetos sem conflito; se algum ancestral puder ser substituído, ele recua para um diretório `0700` verificado em `/tmp/bootgly-<euid>/`) e imprime os comandos `sudo` exatos que os instalam, habilitam e iniciam — root só instala um arquivo que consegue ler, nunca roda o kit. Rodado como root (`sudo php bootgly … startup --now`, adequado num kit que o root possui), ele instala em `/etc/systemd/system`, recarrega o systemd e, com `--now`, habilita e inicia na hora, recusando-se a dizer "iniciado" a menos que o unit esteja ativo um instante depois. Uma instância que você iniciou à mão segura a porta e o registro de estado que o unit tomaria, então `--now` recusa até você pará-la.

O comando compõe todos os units de que o projeto precisa (via `Bootgly\ACI\Process\Service`), rodando a partir do diretório do kit como `--user` (a conta que invocou, por padrão), sempre reiniciando quando o processo sai (`Restart=always`):

- **Unit do servidor** (`bootgly-<Name>.service`, para projetos WPI) — executa `php bootgly project <Name> start -f` em foreground para que o systemd segure o processo e o journal guarde a saída, com `ExecReload=/bin/kill -USR2 $MAINPID` para hot reloads graciosos (`systemctl reload`);
- **Unit do scheduler** (`bootgly-<Name>.schedule.service`, sempre que `<projeto>/schedule.php` existe) — executa `php bootgly project <Name> schedule run`, também com `ExecReload=/bin/kill -USR2 $MAINPID` para recarregar `schedule.php` ao vivo sem parar o worker;
- **Unit de filas** (`bootgly-<Name>.queue.service`, sempre que `<projeto>/queues.php` existe) — executa `php bootgly project <Name> queue run` como serviço dedicado de worker em segundo plano.

Nos nomes de unit, `/` vira `-`, a caixa é mantida e qualquer outro caractere que um nome não carrega (`-` incluso) é codificado em hex como `:XX`. A ordenação é derivada automaticamente: um projeto com `configs/database/` inicia `After=` `postgresql.service`, `mysql.service`, `mysqld.service` e `mariadb.service`; um projeto com `queues.php`, `configs/kv/` ou `configs/cache/` também inicia `After=` `redis.service`, `redis-server.service` e `valkey.service` quando esses serviços existem. Sempre que `configs/database/`, `configs/kv/` ou um `queues.php` não simbólico existe, os units gerados adicionam `--wait=auto` automaticamente, a menos que `--no-wait` seja informado (adiando a detecção de Redis para o boot). Todo unit é carimbado com o projeto e o kit a que pertence (`X-Bootgly-Project`, `X-Bootgly-Kit`), e `startup`, `unstartup` e `status` recusam tocar um unit carimbado por outro projeto ou por outro kit na mesma máquina. Um arquivo de projeto seu precisa mapear `-f` para `Modes::Foreground` como os embarcados fazem — o comando avisa quando não enxerga esse mapeamento.

- `--now` — habilita o unit e o inicia na hora (`systemctl enable --now`). Sem ela o unit é instalado e o systemd recarregado, e o comando imprime como habilitar;
- `--user=<name>` — a conta com que o serviço roda. Portas abaixo de 1024 e Auto-TLS precisam de `--user=root`: o servidor então rebaixa a si mesmo para o `user`/`group` do próprio `Configs` do servidor;
- `--wait[=auto|targets]` — inclui explicitamente `--wait=auto` ou alvos `host:port` / `[ipv6]:port` / `unix:///path` separados por vírgula nas linhas `ExecStart=` geradas;
- `--wait-timeout=<seconds>` — adiciona `--wait-timeout=<seconds>` quando a espera está habilitada (padrão: `60`);
- `--no-wait` — omite `--wait` dos units systemd gerados (não pode ser combinado com `--wait`).

O unit do servidor que ele escreve (no systemd ≥ 254):

```ini
[Unit]
Description=Bootgly project Demo/HTTP_Server_CLI
X-Bootgly-Project=Demo/HTTP_Server_CLI
X-Bootgly-Kit=/srv/bootgly
After=network-online.target postgresql.service mysql.service mysqld.service mariadb.service redis.service redis-server.service valkey.service
Wants=network-online.target
StartLimitIntervalSec=0

[Service]
Type=simple
User=deploy
WorkingDirectory=/srv/bootgly
ExecStart=/usr/bin/php /srv/bootgly/bootgly project Demo/HTTP_Server_CLI start -f --wait=auto
ExecReload=/bin/kill -USR2 $MAINPID
Restart=always
RestartSec=5
RestartSteps=5
RestartMaxDelaySec=60
KillMode=mixed
TimeoutStopSec=30

[Install]
WantedBy=multi-user.target
```

`StartLimitIntervalSec=0` desativa o corte por rajada de reinícios do systemd para que uma indisponibilidade temporária de banco ou Redis maior que cerca de um minuto nunca trave o serviço permanentemente em `failed` (`start-limit-hit`). Em vez disso, os reinícios são cadenciados por `Restart=always` e `RestartSec=5` (assim até uma saída limpa inesperada traz o serviço de volta), combinados no systemd ≥ 254 com backoff crescente (`RestartSteps=5`, `RestartMaxDelaySec=60`, autodetectado via `systemctl --version` e omitido em gerenciadores mais antigos para evitar avisos de chave desconhecida).

Um serviço inicia sem nenhuma variável do seu shell. Quando o próprio `startup` iniciou com o diretório de storage movido pela variável de ambiente `BOOTGLY_STORAGE_DIR`, o unit a carrega — `Environment="BOOTGLY_STORAGE_DIR=/data/storage"`, logo antes de `ExecStart=` — para que o `storage/pids/` global e o estado de runtime do projeto montado (`<BOOTGLY_STORAGE_DIR>/projects/<slug>/`) continuem onde os comandos rodados à mão os procuram. Rode `startup` de novo depois de mudar o valor: o unit mantém aquele com que foi escrito. A pasta de staging fica dentro do projeto (`projects/<Name>/storage/systemd/`, ou `<BOOTGLY_STORAGE_DIR>/projects/<slug>/systemd/` quando `BOOTGLY_STORAGE_DIR` vem do ambiente), e os caminhos que o comando imprime são sempre absolutos. Rode `startup` como a conta com que o serviço roda e instale com os comandos `sudo` que ele imprime: o `sudo` descarta a variável, então `sudo php bootgly … startup` grava um unit sem ela, e um boot como root que recebe a variável recusa um diretório de storage que é de outra conta. Num kit cujo storage do projeto pertence ao root, o `startup` não-root não consegue criar `systemd/` ali e recua para `/tmp/bootgly-<euid>/` ou recusa se for inseguro: crie-a para a conta antes (`sudo install -d -m 0700 -o deploy projects/<Name>/storage/systemd`) ou, num kit que o root possui, informe a variável no próprio comando — `sudo env BOOTGLY_STORAGE_DIR=/data/storage php bootgly project <Name> startup` — e o root instala o unit ele mesmo.

### `project unstartup`

Remove o que o `startup` instalou: os units são desabilitados e parados, os arquivos apagados, o systemd recarregado. Só root — qualquer outro usuário recebe os comandos:

```bash
sudo php bootgly project Demo/HTTP_Server_CLI unstartup
```

O unit sobrevive ao projeto de propósito: um projeto removido do registro, ou cujo diretório sumiu, continua sendo gerenciado pelo caminho, então nada fica subindo no boot um projeto que não existe mais. Um unit nesse caminho que o `startup` não escreveu — carimbado para outro projeto ou kit, sem carimbo, ou mascarado (um link para `/dev/null`) — é nomeado e deixado em paz.

### `project status`

Mostra o serviço do SO do projeto como o systemd o vê — o unit, o arquivo, se está habilitado no boot e se está ativo agora. As instâncias em execução são do `show`:

```bash
php bootgly project Demo/HTTP_Server_CLI status
```

### `project info`

Exibe metadados detalhados de um projeto em um Fieldset — lidos da assinatura sem executá-la (as mesmas regras de literal, `(dynamic)` e escapes visíveis do `projects list`; uma assinatura inválida acrescenta uma linha `Signature` com o motivo), com as interfaces que o registro vincula:

```bash :toolbar="true";
php bootgly project Demo/HTTP_Server_CLI info
```

Exemplo de saída:

```
┌─ Project Info ──────────────────────────────────────────────────────┐
│ Name           Demo HTTP Server CLI                                │
│ Folder         Demo/HTTP_Server_CLI                                │
│ Description    Demonstration project for Bootgly HTTP Server CLI   │
│ Version        1.0.0                                               │
│ Author         Bootgly                                             │
│ Interfaces     WPI                                                 │
│ Path           /path/to/projects/Demo/HTTP_Server_CLI             │
└─────────────────────────────────────────────────────────────────────┘
```

### `project migrate`

Aplica, reverte e inspeciona as migrations de banco de um projeto — os arquivos em
`database/migrations/` — no banco que o escopo de config `database` dele declara. Sem ação, mostra
o status. O guia **[Migrations de banco](/guide/database-migrations/overview/)** percorre o fluxo,
e **[Migrations](/manual/ADI/Databases/SQL/Schema/Migrations/overview/)** explica os arquivos e o
runner:

```bash
php bootgly project App migrate                               # status — the default action
php bootgly project App migrate create "Create Users Table"   # write a new migration file
php bootgly project App migrate up                            # apply every pending migration
php bootgly project App migrate up 2                          # apply at most 2
php bootgly project App migrate down 1                        # revert the last applied one
php bootgly project App migrate sync                          # reconcile the history (asks first)
```

Toda ação exceto `create` carrega o arquivo do projeto — sem bootá-lo — e abre o banco a partir
de `configs/database/database.Config.php` (veja
**[Configurar o banco](/guide/database-dbal/overview/#configurar-o-banco)**). Sem esse escopo o
comando para com `Project has no configs directory: <name>` ou
`Project has no database config scope: <name>`. Os arquivos ficam no projeto; os locks, no
storage do kit:

```
projects/App/
├── App.Project.php
├── configs/database/database.Config.php   ← migrate, seed run
├── database/
│   ├── migrations/                        ← migrate
│   └── seeders/                           ← seed
└── storage/locks/
    ├── migrations/App.lock                ← migrate up, down, sync
    └── seeders/App.lock                   ← seed run
```

O lock de um projeto aninhado leva o caminho dele com cada `/` escrita como `~`
(`App~API.lock`). As ações:

- `status` (padrão) — conta as migrations `Applied`, `Local only` (pendentes) e `DB only`
  (registradas no histórico, arquivo sumido), e nomeia o próximo arquivo pendente (`Next`) e o
  primeiro só no banco a remover (`Remove`). Hoje ele cria a tabela de histórico
  `_bootgly_migrations` quando ela falta, fora do lock: precisa de um usuário de banco com
  permissão para criar tabelas, e num banco PostgreSQL novo não pode se sobrepor a um
  `migrate up`;
- `up [N]` — aplica as migrations pendentes em ordem de nome de arquivo, como um novo batch; com
  `N`, no máximo `N` delas. Imprime `Migrations applied: <count>`. Hoje o `N` é truncado para um
  número inteiro (`2.5` aplica duas), e um valor que não é número (`2x`) ou que fica abaixo de 1
  (`0`, `0.5`, ou um negativo, que a CLI lê como opção) aplica todas as migrations pendentes;
- `down <N>` — reverte as últimas `N` migrations aplicadas, da mais nova para a mais antiga, e
  imprime `Migrations reverted: <count>`. A contagem é obrigatória e truncada do mesmo jeito
  (`1.9` reverte uma): sem um número — nenhum, `2x`, ou um negativo, lido como opção — o comando
  para com `Migration down requires a numeric step count.`, e abaixo de 1 (`0`, `0.5`) com
  `Migration down requires a positive step count.`;
- `sync` — faz o histórico bater com os arquivos sem rodar nenhuma migration: apaga as linhas
  cujo arquivo sumiu e registra todo arquivo pendente como aplicado. Antes imprime um
  `Migration Sync Check` (`Add`, `Delete`, `Add first`, `Delete first`), depois pergunta
  `Apply migration sync to _bootgly_migrations?` — hoje o prompt mostra a dica `[y/N]` duas
  vezes. `y` ou `yes`, em maiúsculas ou minúsculas, aplica e imprime `Migration Sync Applied` com
  as contagens `Added` e `Deleted`; `n`, `no`, Enter ou o fim da entrada cancelam com
  `Migration sync cancelled.`; qualquer outra resposta pergunta de novo em um terminal e cancela
  sem um. Um script responde pela entrada (`echo y | php bootgly project App migrate sync`). Sem
  nada a reconciliar, imprime `Migration history is already synchronized.` e não pergunta nada.
  Como o `status`, a verificação cria a tabela de histórico que falta, mesmo quando você recusa
  depois;
- `create <migration>` — escreve `database/migrations/<YmdHis>_<slug>.php`, com o slug feito a
  partir de `<migration>`, criando o diretório, e imprime o caminho. Não precisa de banco. Sem um
  nome, o comando imprime a ajuda e falha.

O `--help` do próprio comando ainda não menciona o limite do `up` nem a ação padrão.

`up`, `down` e `sync` pegam o arquivo de lock mais um lock advisory no PostgreSQL e no MySQL, e
uma segunda execução falha na hora em vez de esperar (veja
**[Locks](/manual/ADI/Databases/SQL/Schema/Migrations/overview/#locks)**). Um erro do runner —
uma instrução que falha, um lock já ocupado — ou uma ação desconhecida
(`Invalid migration action: <action>`) imprime a sua mensagem e sai com status 1. O que falha
fora do runner não é capturado: uma config de banco inválida, ou um `create` que não consegue
escrever o arquivo, imprime a exceção não capturada e sai com status 255.

### `project seed`

Roda os seeders de um projeto — os arquivos em `database/seeders/` — no banco que o escopo de
config `database` dele declara. Sem ação, lista os seeders. O guia
**[Seeders de banco](/guide/database-seeders/overview/)** percorre o fluxo, e
**[Seeders](/manual/ADI/Databases/SQL/Seed/overview/)** explica os arquivos e o runner:

```bash
php bootgly project App seed                       # list — the default action
php bootgly project App seed create "Demo Users"   # write database/seeders/demo_users.php
php bootgly project App seed run                   # run every seeder, in filename order
php bootgly project App seed run demo_users        # run one
php bootgly project App seed run --dry-run         # print the SQL instead of running it
```

`list` e `create` trabalham só com os arquivos. `run`, com ou sem `--dry-run`, precisa do mesmo
escopo `configs/database/` que o `migrate`, e para com as mesmas duas mensagens sem ele. As ações
e a opção:

- `list` (padrão) — uma `Seeder List` com o `Count` e uma linha `Seeder` por arquivo;
- `run [seeder]` — roda todos os seeders em ordem de nome de arquivo, ou o nomeado, e imprime
  `Seeders run: <count>`. No PostgreSQL e no SQLite as queries que cada seeder retorna rodam em
  uma transação própria; o primeiro seeder que falha para a execução. Um nome desconhecido para
  com `Seeder file not found: <seeder>.`;
- `--dry-run` — com `run`, imprime um `Seeder Dry Run` com o SQL e os parâmetros que cada seeder
  enviaria, e então `Dry run only; no seeder SQL was executed.` Não pega lock, mas ainda chama os
  seeders, então uma instrução que um seeder executa por conta própria ainda roda;
- `create <seeder>` — escreve `database/seeders/<slug>.php`, com o slug feito a partir de
  `<seeder>`, criando o diretório, e imprime o caminho; um slug já usado para com
  `Seeder already exists: <slug>.` Sem um nome, o comando imprime a ajuda e falha.

O `--help` do próprio comando ainda não menciona a ação padrão.

Uma execução real pega `projects/<Name>/storage/locks/seeders/<scope>.lock` mais um lock advisory no PostgreSQL e
no MySQL, e falha na hora — `Seeder lock is already active.` ou
`Seeder advisory lock is already active.` — quando outra execução segura um deles (veja
**[Locks](/manual/ADI/Databases/SQL/Schema/Migrations/overview/#locks)**). Qualquer erro imprime a
sua mensagem e sai com status 1; uma ação desconhecida imprime `Invalid seeder action: <action>`.

### `project proto`

Faz o parse de schemas `proto3` e gera arquivos PHP determinísticos, limpos no
`bootgly lint check` e no PHPStan Level 9 (mensagens, enums, descritores `Service` gRPC e
clientes tipados `RPC_Client_CLI`) para um projeto registrado — sem binário `protoc` e sem
dependências de terceiros. Veja o **[guia de gRPC](/guide/grpc/overview/)** e o
**[manual de Protobuf](/manual/ABI/Data/Protobuf/overview/)**:

```bash
php bootgly project App proto check
php bootgly project App proto generate
php bootgly project App proto generate proto/greeter.proto --include=proto/shared --out=Proto
php bootgly project App proto generate --dry-run
php bootgly project App proto generate --check
```

Ações e opções:

- `check [entry.proto]` — faz o parse e resolve `[entry.proto]` (e seus imports transitivos) sem
  gravar nenhum arquivo. Quando `[entry.proto]` é omitido, descobre automaticamente o único
  arquivo `proto/*.proto` dentro do projeto (recusando quando `proto/` não existe, está vazio ou
  possui mais de um `.proto`);
- `generate [entry.proto]` — faz o parse, resolve e grava atomicamente os arquivos PHP gerados
  (preflight em duas fases + rename de temporário irmão com `O_EXCL`, recusando sobrescrever
  arquivos PHP escritos à mão que não carreguem o cabeçalho do compilador do Bootgly). Quando
  `--out` é omitido, a saída permanece estritamente em `projects/<Name>/Proto/`: schemas sob
  `<Name>\Proto` são rebatidos diretamente em `projects/<Name>/Proto/...` (alinhado ao autoloader
  PSR-4 de projetos do Bootgly), pacotes externos vão para
  `projects/<Name>/Proto/<Pacote>/...`, e namespaces mistos ou fora de `<Name>\Proto` falham de
  forma segura (passe `--namespace=<Name>\\Proto` ou um `--out=<dir>` explícito);
- `--out=<dir>` — diretório de saída explícito (relativo à raiz do projeto ou absoluto),
  estritamente confinado dentro de `projects/<Name>/` com recusa de symlinks em qualquer segmento
  e de arquivos não regulares;
- `--include=<dir>` — diretório raiz de busca para imports (repetível; relativo à raiz do projeto
  ou absoluto), confinado contra escapes por symlink e leituras limitadas de arquivos regulares
  (`S_IFREG`, `1 MiB`);
- `--namespace=<Ns>` — sobrescreve o namespace PHP de destino;
- `--dry-run` — pré-visualiza contagens de `create`, `update` e `unchanged` sem tocar no disco;
- `--check` — verifica byte a byte se os arquivos existentes batem com a saída gerada (sai com
  status `1` em arquivos ausentes ou divergentes; não pode ser combinado com `--dry-run`).

## Ciclo de vida do projeto

O ciclo de vida típico de um projeto segue este fluxo:

```mermaid
graph TB
  Create["Crie o diretório do projeto\ncom o arquivo de boot da folha"] --> Register["Registre o caminho em\nBootgly.projects.php"]
  Register --> Start["Inicie o projeto"]
  Start --> Show["Monitore o status"]
  Show --> Reload["Recarregue mudanças a quente"]
  Reload --> Show
  Show --> Restart["Reinicie se necessário"]
  Restart --> Show
  Show --> Stop["Pare o projeto"]
```

1. **Crie** um diretório em `projects/` (em qualquer profundidade) com um arquivo de boot `{folha}.Project.php`;
2. **Registre** o caminho dele em `Bootgly.projects.php` sob a(s) interface(s) certa(s);
3. **Execute** com `project start`;
4. **Monitore** o status com `project show`;
5. **Recarregue** mudanças de código com `project reload` (envia SIGUSR2);
6. **Reinicie** completamente se necessário com `project restart`;
7. **Pare** com `project stop`.

## Projetos integrados

O Bootgly traz projetos de exemplo sob `projects/`:

| Projeto | Interface | Descrição |
|---------|-----------|-----------|
| `Demo/CLI` | CLI | Demo CLI interativo dos componentes de terminal |
| `Demo/HTTP_Server_CLI` | WPI | Demo de servidor HTTP com rotas, ORM e observabilidade |
| `Demo/HTTPS_Server_CLI` | WPI | Demo de servidor HTTPS |
| `Demo/TCP_Server_CLI` | WPI | Servidor TCP raw com workers configuráveis |
| `Demo/Queue-HTTP_Server_CLI` | WPI | Servidor HTTP que enfileira jobs em background |
| `Benchmark/HTTP_Server_CLI` | WPI | Benchmark de servidor HTTP (routers simple/techempower/bootgly) |
| `Benchmark/TCP_Server_CLI` | WPI | Benchmark de servidor TCP raw (HTTP ou echo) |
| `Benchmark/UDP_Server_CLI` | WPI | Benchmark de servidor UDP echo |
