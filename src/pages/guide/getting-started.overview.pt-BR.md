# Começando

O Bootgly tem **uma única maneira canônica** de começar: um único comando que instala tudo e abre o **wizard de projetos**.

```bash :toolbar="true";
curl -fsSL https://bootgly.com/install | bash
```

O instalador:

1. Verifica seu ambiente (`git` + PHP **8.5+**);
2. Clona o template inicial [bootgly.kit](https://github.com/bootgly/bootgly.kit) em `./bootgly.kit` (passe outro nome com `curl -fsSL https://bootgly.com/install | bash -s -- meudir`);
3. Inicializa a **plataforma Bootgly** (git submodule);
4. Faz "boot" de [diretórios recurso](/manual/Bootgly/basic/directory_structure/overview/#resource-dirs) (`bootgly kit boot`);
5. Opcionalmente instala a **CLI do Bootgly globalmente** (`php bootgly setup`) — assim todo comando funciona como `bootgly ...` em vez de `php bootgly ...`;
6. Abre o **wizard de projetos** (`php bootgly projects create`).

> [!WARNING]
> **macOS: instale num volume case-sensitive.** O kit mantém o arquivo launcher `bootgly` ao lado da pasta de plataforma `Bootgly/` — dois nomes que só diferem em maiúsculas. O volume padrão do macOS (APFS) ignora maiúsculas e faz o checkout de apenas um deles, então `php bootgly` não consegue iniciar. Crie um volume case-sensitive uma vez e instale o kit dentro dele:
>
> ```bash
> diskutil list                     # anote o seu "APFS Container" (disk3 no Apple Silicon, disk1 no Intel)
> diskutil apfs addVolume disk3 'Case-sensitive APFS' Code
> cd /Volumes/Code && curl -fsSL https://bootgly.com/install | bash
> ```
>
> O volume compartilha o espaço livre do container, então não precisa de tamanho fixo. O Windows (fora do WSL2) tem a mesma limitação; use WSL2 ou Docker lá.

> **Rodar de novo é seguro.** Se a instalação foi interrompida em qualquer etapa, execute o mesmo comando novamente: quando o diretório alvo já é um checkout do Bootgly Kit, o instalador **retoma** — imprime um checklist do que já foi feito, inicializa o que falta (submodules, resources) e reabre o wizard (pulando-o quando um projeto já está registrado).

Um kit recém-clonado (`git clone`) contém apenas os arquivos do kit — todos os submodules de plataforma ficam **vazios** até serem instalados:

```text
bootgly.kit/
├── Bootgly/            ← plataforma base (git submodule OBRIGATÓRIO — vazio, ainda não instalado)
├── Console/            ← plataforma Console (git submodule — vazio)
├── Web/                ← plataforma Web (git submodule — vazio)
├── .gitignore
├── .gitmodules         ← Bootgly (obrigatório) + Console e Web (plataformas)
├── LICENSE
├── README.md
├── bootgly             ← o launcher da CLI (autoboota o Bootgly + as plataformas)
└── index.php           ← o front controller Web
```

O instalador inicializa a plataforma base obrigatória (`git submodule update --init Bootgly`); a primeira execução do wizard inicializa os submodules de todas as plataformas (sem perguntar) e roda o `bootgly kit boot` para instalar as suas próprias pastas de recursos:

> **As plataformas caem em um release, não em um commit.** Depois de inicializar um submodule, o instalador o move para a tag mais nova alcançável a partir do pin do kit — um release estável quando existe, senão o pre-release mais novo. Ele nunca avança *além* do pin, então você nunca recebe uma plataforma com a qual o kit não foi construído. Quando um pin saiu de um release, a execução avisa (`Bootgly was pinned 1 commit past v1.0.0 — checked out the release`), e o `git status` passa a mostrar aquele submodule como modificado: esse é o pin corrigido, não uma alteração sua — deixe como está. O kit não é seu para commitar; um `git submodule update` posterior devolve o submodule ao que o kit registra, e a próxima execução do instalador reaplica a correção.

```text
bootgly.kit/
├── Bootgly/            ← plataforma base (submodule instalado)
│   ├── @/              ← meta recursos do framework (certificados, análise estática, ...)
│   ├── Bootgly/        ← o framework em si — as interfaces I2P, em ordem de dependência:
│   │   ├── ABI/        ← Clock/ Code/ Configs/ Data/ Debugging/ Differ/ Events/ IO/ Resources/ Syntax/ Templates/
│   │   ├── ACI/        ← Events/ Fakers/ Logs/ Mail/ Observability/ Process/ Queues/ Schedule/ Tests/ VCS/
│   │   ├── ADI/        ← Casters/ Database/ Databases/ Table/ Validation/ Validators/
│   │   ├── API/        ← Endpoints/ Environment/ Platform/ Projects/ RPC/ Security/ Workables/
│   │   ├── CLI/        ← Commands/ MCP/ Terminal/ UI/ UX/
│   │   ├── WPI/        ← Connections/ Endpoints/ Events/ Interfaces/ Modules/ Nodes/ Queues/ Services/
│   │   └── commands/   ← comandos built-in da CLI (demo, kit, projects, project, test, ...)
│   ├── configs/        ← configs do framework
│   ├── projects/       ← projects a nível de author (Benchmark/, Demo/) — o Demo/ guarda as fontes do import
│   ├── scripts/        ← template de recursos usado pelo `bootgly kit boot`
│   ├── Bootgly.php     ← a entity raiz do framework
│   ├── autoboot.php    ← autoboot do framework (requerido pelo launcher do kit)
│   ├── bootgly         ← o launcher da CLI do próprio framework
│   └── composer.json
├── Console/            ← plataforma Console (instalada pelo wizard)
├── Web/                ← plataforma Web (instalada pelo wizard)
├── projects/           ← 🏁 os SEUS projetos — cada um um repositório git próprio (registrados em `Bootgly.projects.php`)
├── scripts/            ← instalado pelo `bootgly kit boot`
├── storage/            ← criado pelo `bootgly kit boot` (cache/, locks/, logs/, pids/, queues/, schedule/, temp/, tests/)
├── .gitignore
├── .gitmodules
├── LICENSE
├── README.md
├── bootgly             ← agora autoboota Console + Web, depois o Bootgly
└── index.php
```

Tudo o que é seu vive no nível do workspace — `projects/`, `storage/` — enquanto as plataformas permanecem intocadas dentro dos seus submodules. Quando um projeto existe tanto no seu `projects/` quanto no de uma plataforma, **a sua cópia vence no carregamento**: por isso re-importar um projeto de plataforma simplesmente atualiza a sua cópia.

> **O kit é um veículo de entrega — os seus projetos são os repositórios.** Você nunca commita no kit: tudo o que os comandos do Bootgly escrevem na raiz dele (`projects/`, `scripts/`, `storage/`) é ignorado por ele, então o `git status` ali fica limpo e atualizar é `bootgly kit upgrade` (`bootgly kit downgrade` volta). Todo projeto que você cria **do zero** é **bootado** — nasce um repositório git próprio, com o scaffold como commit inicial; uma cópia de um exemplo embarcado chega sem boot, e `bootgly project <Name> boot` é o mesmo hook, sob demanda — e o **Composer é por projeto**: rode `composer require` dentro de `projects/<Name>/`; o framework carrega o `vendor/autoload.php` daquele projeto quando ele sobe. Os exemplos embarcados — os Demos do framework e os projetos de cada plataforma — são importados automaticamente quando o kit é preparado, como guias vivos para pessoas e agentes de IA; eles chegam sem boot (adote um com `project <Name> boot`), e um que você apagar continua apagado.

## O wizard de projetos

O cabeçalho dele nomeia o build que você está instalando — a versão do framework mais o commit de onde ela veio:

```text
Bootgly — New project wizard v1.0.0 (39f53a89)
```

Toda instalação do mesmo release reporta a mesma versão, então é o **commit** que distingue duas instalações. Cite essa linha em relatórios de bug; quando uma tela parecer mais antiga do que a documentação descreve, é a primeira coisa a conferir (um kit com o pin do submodule atrasado instala um framework mais antigo — busque as tags dentro da plataforma, `git -C Bootgly fetch --tags`, e faça checkout do release mais novo para avançá-lo; evite o `--remote`, que salta para a ponta do branch e deixa você em trabalho de desenvolvimento não lançado). O commit é lido da própria instalação: os metadados git do checkout, ou a referência que o Composer resolveu. Fontes que não têm nenhum dos dois (um arquivo de release) mostram só a versão.

O wizard te guia de um kit vazio até um projeto rodando:

1. **Plataformas** — nada é perguntado: **todas as plataformas são configuradas**. A **plataforma base Bootgly** (não opinativa, traz as interfaces `CLI` e `WPI`) chega junto com as opinativas — `Console` (extras de CLI — apps TUI) e `Web` (extras de WPI) — e o wizard inicializa os submodules delas (`Console/`, `Web/`). Decidir o que usar fica para depois: o que você não quiser, apague; o que talvez queira, deixe parado;
2. **Recursos** — ele executa o `bootgly kit boot` para instalar as pastas de recursos (`projects/`, `scripts/`, `storage/`) no seu kit, e **todos os exemplos embarcados são importados automaticamente** — os Demos do framework mais os projetos de cada plataforma. Eles são os guias vivos do kit: `projects/Demo/` é onde você (e um agente de IA lendo o seu kit) consulta como se monta um projeto Bootgly;
3. **Modo** — três formas de começar, e a primeira não cria nada: **usar os projetos já importados das Plataformas** — o padrão, para ler, rodar ou copiar um deles —, **criar do zero (from scratch)** ou **importar de um remoto Git** (qualquer repositório com a assinatura de projeto Bootgly);
4. **Projeto** — do zero: escolha o caminho do projeto (ex.: `App` ou `App/API`), a interface (`CLI` ou `WPI`), porta, descrição, versão e autor. De um remoto Git: informe a URL do repositório, o caminho de destino e a interface — o repositório é clonado com o histórico completo e validado (assinatura `*.Project.php`);
5. **Confirmação** — revise o resumo e confirme. Os projetos ficam em `projects/<Caminho>/`, são registrados em `projects/Bootgly.projects.php`, e um projeto do zero é **bootado** — um repositório git próprio, com o scaffold como commit inicial.

Comece como começar, o wizard termina com um resumo e os comandos seguintes: o projeto que ele criou (caminho, interface, metadados e, quando você importou, de onde ele veio) nomeado em todas as dicas, ou — quando você escolheu ficar com o que já está lá — os projetos que o kit já tem, agrupados pela plataforma que os entrega.

Depois, inicie:

```bash
php bootgly projects list
php bootgly project MyApp start
```

Você pode rodar o wizard novamente a qualquer momento com `php bootgly projects create` — tudo que já estiver configurado é pulado.

### Não-interativo (CI / scripts / agentes de IA)

Todas as entradas do wizard existem como flags — com `--yes` (ou entrada via pipe) nada é perguntado:

```bash :toolbar="true";
php bootgly projects create App/API --platform=web --from=scratch --interfaces=WPI --port=8080 --yes
```

Use `--from=Demo/HTTP_Server_CLI` para partir de um projeto de plataforma em vez de começar do zero. Veja [Projetos → `projects create`](/manual/Bootgly/essential/projects/overview/) com todas as flags.

## Execute a CLI do Bootgly

Para garantir que tudo foi carregado corretamente, execute a tela inicial da CLI do Bootgly a partir do diretório do seu kit:

```bash :toolbar="true";
php bootgly
```

`php bootgly --version` (ou `-V`) imprime só as versões do framework e do PHP — a linha que
um script consegue ler.

## Instale a CLI do Bootgly globalmente

Para usar `bootgly` como um comando global, execute o setup como seu usuário comum a partir do diretório do Kit:

```bash :toolbar="true";
php bootgly setup
```

Isso cria um script wrapper em `/usr/local/bin/bootgly` com o caminho absoluto do seu binário PHP. O PHP e o código do Bootgly permanecem sem privilégios; o setup transmite o wrapper composto por um descritor privado já aberto e delega somente `install -m 0755 /dev/stdin /usr/local/bin/bootgly` via sudo quando necessário. Nenhum processo privilegiado reabre um caminho temporário controlado pelo chamador.

Em uma execução sem privilégios, o wrapper resolve o **launcher Bootgly confiável mais próximo acima do diretório de trabalho** e aceita um launcher do usuário atual ou do root, desde que seu caminho não possa ser substituído por outro usuário. Se nenhum for encontrado, usa o launcher do workspace ativo registrado durante o setup. O wrapper global recusa deliberadamente o usuário efetivo root — inclusive em `sudo bootgly` — com status 126 antes de selecionar um binário PHP ou launcher.

> [!WARNING]
> Não use `sudo bootgly`: o wrapper global é um comando de conveniência sem privilégios. Para um kit pertencente ao desenvolvedor, prefira capabilities do Linux ou um proxy reverso. Um serviço que realmente precise de root deve invocar o launcher absoluto de um deployment separado cuja árvore executável completa pertença ao root e não seja gravável por usuários não-root.

Após o setup, você pode usar `bootgly` diretamente de qualquer diretório:

```bash :toolbar="true";
bootgly help
```

O comando instalado é uma cópia: atualizar o kit não o altera. Rode `php bootgly setup` de novo quando as notas de uma release pedirem. **A v1.5.6 pede**: o comando das releases anteriores inicia o PHP 8.5 com o JIT ligado, o que pode derrubar um servidor ([OPcache e o JIT](/guide/performance/overview/#opcache-e-o-jit)). A partir da v1.5.6, `bootgly projects`, `bootgly project` e os comandos que terminam em uma dica, como `bootgly projects create`, avisam quando a cópia instalada vem de outra release:

```text
Note: the global bootgly on PATH was installed by another release — it runs the kit around the working directory with the PHP flags of that release. Refresh it with php bootgly setup.
```

Os outros comandos (`start`, `reload`, `kit upgrade`, `test`) não imprimem esse aviso.

Para desinstalar, mantenha o PHP sem privilégios e deixe o setup delegar somente a operação fixa de remoção quando necessário:

```bash :toolbar="true";
php bootgly setup --uninstall
```

## Anatomia de um projeto

No Bootgly, **Projetos** inicializam seus apps e servidores. Cada projeto é uma pasta dentro de `projects/` com um arquivo `<Leaf>.Project.php` na raiz — esse arquivo é a **assinatura de projeto Bootgly**. Um projeto `WPI` (HTTP) gerado pelo wizard fica assim:

```text
projects/MyApp/
├── MyApp.Project.php                 ← a assinatura: inicializa e configura o servidor
├── router/
│   ├── router.index.php              ← quais conjuntos de rotas estão ativos
│   └── routes/
│       └── Welcome.routes.php        ← um conjunto de rotas
└── configs/
    └── database/
        └── database.Config.php       ← o escopo `database` (opcional)
```

### A assinatura

A assinatura retorna um `Project` configurado. A função `boot` dele cria o servidor, configura, carrega as rotas e o inicia:

```php
use const Bootgly\CLI;
use Bootgly\API\Endpoints\Server\Modes;
use Bootgly\API\Projects\Project;
use Bootgly\WPI\Nodes\HTTP_Server_CLI;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs as ServerConfigs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Events;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request\Configs as RequestConfigs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Configs as ResponseConfigs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Resources\Database;


return new Project(
   name: 'MyApp',
   exportable: true,
   boot: function (array $arguments = [], array $options = []): void
   {
      // @ `-f` roda em foreground, `-i` interativo, `-m` com o monitor de logs
      $Server = new HTTP_Server_CLI(Mode: match (true) {
         isSet($options['f']) => Modes::Foreground,
         isSet($options['i']) => Modes::Interactive,
         isSet($options['m']) => Modes::Monitor,
         default => Modes::Daemon
      });

      // @ Um objeto Configs por assunto — passe só os que você precisa
      $Server->configure(
         // # Transporte: endereço, workers, TLS, limites de conexão...
         new ServerConfigs(
            host: '0.0.0.0',
            port: 8080,
            workers: 2
         ),
         // # Limites da requisição: corpo, uploads, campos de header...
         new RequestConfigs(
            maxBodySize: 10 * 1024 * 1024
         ),
         // # Resources da resposta: serviços lazy acessíveis como `$Response-><Nome>`
         new ResponseConfigs(
            Resources: [
               'Database' => Database::provide(__DIR__ . '/configs/'),
            ]
         )
      );

      $Server
         // # Rotas — carregadas de router/router.index.php
         ->on(Events::RequestReceived, HTTP_Server_CLI::$Router->load(__DIR__ . '/router'))
         // # Banner de inicialização — disparado no processo que possui o terminal
         //   (no modo Daemon, o launcher). `advertise()` imprime o endpoint vinculado.
         ->on(Events::ServerAdvertised, function ($Server) {
            CLI->Terminal->Output->render('@.;@#green:✓ MyApp started@;@.;');
            $Server->advertise();
         });

      $Server->start();
   }
);
```

O `configure()` recebe **objetos Configs tipados**, um por assunto, e valida o conjunto inteiro antes de aplicar qualquer parte:

| Configs | Configura |
|---|---|
| `HTTP_Server_CLI\Configs` | Endereço, porta, workers, `secure`/`AutoTLS` (veja [Habilitando HTTPS](#habilitando-https-ssl-tls)), troca de privilégios (`user`/`group`), HTTP/2, o probe `/health`, limites de conexão e reciclagem de workers |
| `Request\Configs` | Limites da requisição: `maxBodySize`, `maxFileSize`, `maxHeaderFields` e os limites de multipart |
| `Response\Configs` | `Resources` (serviços expostos na Response) e `deferredTimeout` |

Os três aceitam apenas named arguments. Deixe de fora os que você não precisa — toda opção tem um default. A lista completa de opções está no manual do [HTTP Server CLI](/manual/WPI/HTTP/HTTP_Server_CLI/overview/).

### Rotas

`HTTP_Server_CLI::$Router->load(__DIR__ . '/router')` lê o `router/router.index.php`, um manifesto dos conjuntos de rotas a ativar:

```php
// router/router.index.php
return [
   'Welcome',
   'Posts',
];
```

Cada nome resolve para `router/routes/<Nome>.routes.php` — uma closure que faz `yield` das suas rotas. Vários conjuntos são compostos em um único handler de requisições, na ordem do manifesto:

```php
// router/routes/Posts.routes.php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router;


return static function (Request $Request, Response $Response, Router $Router): Generator
{
   yield $Router->route('/posts', function (Request $Request, Response $Response) {
      // @ O I/O de banco roda adiado — o worker segue atendendo outras requisições enquanto isso
      return $Response->defer(function (Response $Response): void {
         $Result = $Response->Database->fetch('SELECT id, title FROM posts');

         $Response->JSON->send($Result->rows);
      });
   }, GET);
};
```

Para adicionar um conjunto de rotas, crie o arquivo dele e liste o nome no manifesto. Parâmetros, grupos, métodos e middlewares estão no manual do [Router](/manual/WPI/HTTP/HTTP_Server_CLI/Router/overview/).

### O banco de dados

`$Response->Database` existe porque a assinatura o registrou no `Response\Configs`. O `Database::provide()` lê o escopo `database` de `configs/database/database.Config.php` e abre a conexão de forma lazy, no primeiro `$Response->Database` de cada worker. Um escopo SQLite não precisa de servidor:

```php
// configs/database/database.Config.php
use Bootgly\API\Environment\Configs\Config;
use Bootgly\API\Environment\Configs\Config\Types;


return new Config(scope: 'database')
   ->Enabled->bind(key: 'DB_ENABLED', default: true, cast: Types::Boolean)
   ->Default->bind(key: '', default: 'sqlite')
   ->Connections
      ->SQLite
         ->Driver->bind(key: '', default: 'sqlite')
         ->Database->bind(key: 'DB_NAME', default: __DIR__ . '/../../database/app.sqlite')
         ->up()
      ->up();
```

Cada `bind()` lê a sua `key` do ambiente (ou do `.env` do projeto) e cai no `default`. PostgreSQL e MySQL, pools e réplicas de leitura estão no guia [Database DBAL](/guide/database-dbal/overview/); escopos de config em geral, em [Configuração](/guide/configuration/overview/).

O wizard gera a assinatura e um conjunto de rotas `Welcome`; o escopo de banco você adiciona. Apenas caminhos de projeto registrados em `projects/Bootgly.projects.php` podem ser iniciados — o wizard os registra para você.

## Namespaces de projeto

As classes do próprio projeto — controllers, models, resources, games — usam um **namespace simples que espelha o caminho do projeto**, sem o prefixo `projects\`. Uma classe em `projects/Demo/Blog/Controllers/Posts.php` declara:

```php
namespace Demo\Blog\Controllers;

class Posts { /* ... */ }
```

e é importada de qualquer lugar do projeto como:

```php
use Demo\Blog\Controllers\Posts;
```

O primeiro segmento é a raiz do projeto (`Blog`), correspondendo à pasta dentro de `projects/`. Caminhos aninhados também espelham as pastas — `projects/Demo/HTTP_Server_CLI/Models/DemoPost.php` → `namespace Demo\HTTP_Server_CLI\Models;`.

O Bootgly resolve essas classes por meio de um autoloader dedicado ancorado no **caminho absoluto do projeto iniciado** (`BOOTGLY_PROJECT->path`), de modo que um projeto continua funcionando quando vive como seu próprio repositório isolado — clonado ou importado em qualquer lugar, não apenas dentro do `projects/` do monorepo.

> [!NOTE]
> Arquivos de assinatura (`<Leaf>.Project.php`) e arquivos de rota puros não declaram classe, então não têm namespace. Só carregam namespace os arquivos que declaram uma classe, função ou constante.

### Nomes reservados

O caminho de um projeto **não** pode começar com uma raiz de namespace de plataforma reservada — elas sombreariam os namespaces do framework e das plataformas que o autoloader controla:

- `Bootgly`, `Console`, `Web` — o framework e as plataformas atuais.
- `AI`, `Data`, `Desktop`, `Embedded`, `Graphics`, `Mobile` — reservados para plataformas futuras.

`php bootgly projects create Web` (também `Web/App`, `console`, `MOBILE`, …) é rejeitado com uma mensagem clara — escolha um nome distinto como `Website` ou `MyWeb`.

`AI` e `Desktop` são reservados desde a v1.6.0. Um projeto que já tinha um desses nomes continua funcionando, e o `bootgly projects list` avisa sobre ele. Criar ou importar um projeto com esse nome é recusado, inclusive num script de deploy.

#### Renomeando um projeto :version="v1.6.0";

De `Desktop` para `Office`, por exemplo:

1. Se você o instalou com `startup`, remova o serviço primeiro, ou ele inicia o projeto de novo: `sudo php bootgly project Desktop unstartup`.
2. Pare o projeto, se ele ainda estiver rodando: `php bootgly project Desktop stop`.
3. Se as filas dele ficam no Redis, esvazie cada uma, porque os jobs que sobrarem ficam com o nome antigo: `php bootgly project Desktop queue run <fila> --stop-when-empty`. Jobs agendados para depois continuam lá: rode de novo quando chegar a hora deles.
4. Renomeie a pasta `projects/Desktop` para `projects/Office`, e o arquivo de assinatura para `Office.Project.php`. Num projeto aninhado como `Desktop/App`, renomeie só a primeira pasta.
5. Troque `Desktop\` por `Office\` nos arquivos dele: linhas `namespace` e `use`, nomes de classe escritos por completo e o `composer.json`, se houver (depois rode `composer dump-autoload` na pasta do projeto).
6. Mude a chave em `projects/Bootgly.projects.php` e confira com `php bootgly projects list`.
7. Inicie com o novo nome, ou rode `startup` de novo se ele era um serviço.

Chaves, cookies e segredos derivados do projeto mudam com o nome, então os usuários precisam entrar de novo.

## Importando projetos

Qualquer repositório git que carregue a assinatura de projeto (`*.Project.php` na raiz) pode ser importado diretamente:

```bash :toolbar="true";
php bootgly projects import https://github.com/foo/project1 Project1
```

O projeto é clonado com o **histórico completo**, validado e colocado em `projects/Project1/` — `.git` e `origin` incluídos, então você continua commitando e dando push de lá — e registrado.

> [!WARNING]
> Projetos importados executam código de terceiros ao serem iniciados (`start`, `restart`, uma unidade `startup`), no seu `migrate`, `seed` e `schedule`, e quando seus testes ou filas rodam — o comando pede confirmação (pule com `--yes`). `projects list` e `project <caminho> info` só leem a assinatura. Um repositório cujo `*.Project.php` é um link simbólico, ou que carrega um launcher `bootgly` ou um link simbólico chamado `bootgly` (o comando global `bootgly` o executaria de dentro do projeto), é recusado. Desde a 1.0.10.

## Vinculando a portas privilegiadas (80, 443)

Portas abaixo de 1024 exigem permissões especiais no Linux. Existem duas abordagens:

### Opção A: Usando sudo

Se um serviço realmente precisar iniciar como root antes de reduzir privilégios, invoque o launcher absoluto de um deployment pertencente ao root e não gravável por usuários não-root:

> [!WARNING]
> O wrapper global `bootgly` recusa EUID 0. O comando direto abaixo contorna esse wrapper de conveniência, então todo arquivo PHP que o deployment possa carregar — não apenas o launcher — deve ser controlado pelo root. Caso contrário, use a Opção B ou um proxy reverso.

```bash :toolbar="true";
sudo /caminho/para/php-do-root /caminho/para/bootgly-do-root project MyApp start
```

Para produção, você pode combinar isso com **privilege dropping** — o servidor vincula à porta como root e depois troca para um usuário não privilegiado:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs;


$Server->configure(
   new Configs(
      host: '0.0.0.0',
      port: 80,
      workers: 4,
      user: 'www-data', // Troca de privilégios após o bind
   )
);
```

### Opção B: Capabilities do Linux (sem sudo)

Conceda ao PHP a capacidade de vincular portas privilegiadas sem root:

```bash :toolbar="true";
php bootgly setup --capabilities
```

O setup delega somente a operação fixa `setcap cap_net_bind_service=+ep`. Depois disso, qualquer servidor `bootgly` pode vincular a portas como 80 ou 443 sem sudo.

> [!WARNING]
> Isso se aplica a TODOS os scripts PHP do sistema, não apenas ao Bootgly.

Uma capability de arquivo também torna todo processo PHP **não-dumpable**: o kernel
entrega `/proc/<pid>/fd` ao `root`, então ferramentas que resolvem um socket até o
processo dono — `lsof -i`, `ss -p`, `fuser` — deixam de listar servidores PHP mesmo
para o usuário que os iniciou. O Bootgly não é afetado: `bootgly project <nome> stop`
identifica seu master pela tabela de locks do kernel (`/proc/locks`), que continua legível.

## Habilitando HTTPS (SSL/TLS)

O Bootgly suporta TLSv1.2 e TLSv1.3 nativamente, e o servidor HTTP pode gerenciar o próprio certificado. Passe um `AutoTLS` no `Configs` do servidor que você entrega ao `configure()` — o servidor obtém sozinho um certificado do **Let's Encrypt** e o renova automaticamente, sem certbot e sem cron:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\AutoTLS;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs;


$Server->configure(
   new Configs(
      host: '0.0.0.0',
      port: 443,
      workers: 4,
      AutoTLS: new AutoTLS(
         domains: ['example.com', 'www.example.com'],
         email: 'admin@example.com',
         staging: true, // Valide primeiro contra a CA de staging, depois mude para false
      ),
      user: 'www-data', // Troca de privilégios após o bind
      group: 'www-data',
   )
);
```

O servidor faz o bind na hora com um certificado autoassinado temporário e depois troca para o certificado emitido, sem reiniciar. A validação (`HTTP-01`) chega pela porta 80, que o próprio servidor atende. Todo scaffold de projeto WPI já traz esse bloco comentado no seu `configure()` — defina o seu domínio e descomente. O fluxo completo (porta 80, renovação, armazenamento) está no guia [Auto-TLS](/guide/auto-tls/overview/).

### Usando o seu próprio certificado

Para servir um certificado que você já tem, defina `secure` no lugar — ele recebe o array de contexto SSL. `secure` e `AutoTLS` são mutuamente exclusivos:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs;


$Server->configure(
   new Configs(
      host: '0.0.0.0',
      port: 443,
      workers: 4,
      secure: [
         'local_cert' => '/path/to/certificate.pem',
         'local_pk'   => '/path/to/private-key.pem',
         'verify_peer' => false,
      ],
      user: 'www-data', // Troca de privilégios após o bind
   )
);
```

> [!NOTE]
> Para desenvolvimento local, o Bootgly inclui certificados autoassinados em `@/certificates/`. Para produção, use certificados de uma CA confiável (ex.: Let's Encrypt).

Um exemplo de projeto HTTPS pronto para uso está incluído em `projects/Demo/HTTPS_Server_CLI/`:

```bash :toolbar="true";
bootgly project Demo/HTTPS_Server_CLI start
```

Esse comando exato sem privilégios precisa da capability do Linux da Opção B para vincular a porta 443. Um gerenciador de serviços usando um deployment separado e controlado pelo root é uma alternativa operacional, não uma permissão concedida a esse comando.
