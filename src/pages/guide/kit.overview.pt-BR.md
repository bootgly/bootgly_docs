# CLI do Kit

O kit que você instalou é um veículo de entrega: você nunca commita nele, tudo que é seu na raiz
(`.agents`, `projects/`, `storage/`, `scripts/`, `tests/`, `*.local.md`, `*.override.md`) é ignorado pelo git, e cada **release**
do kit é uma tag que pina um conjunto coerente de versões da Bootgly Platform — framework, Console,
Web. `bootgly kit` é o comando do próprio kit: `boot` instala os diretórios em que um kit roda, e
`upgrade`, `downgrade` e `list` o movem entre releases — para frente, para trás, e uma olhada nelas.
Sem `git pull`: os mesmos verbos funcionam num kit clonado e num kit gerado pelo template do GitHub,
cujo histórico squashed não tem upstream de onde puxar.

## Instale os diretórios de recursos

```bash :toolbar="true";
bootgly kit boot
```

Um kit roda sobre três diretórios seus: `scripts/` (copiado do template do framework), `storage/`
(criado com o seu layout — `cache/`, `logs/`, `pids/`, `temp/`, … — o framework não traz
template para ele; `sessions/` e `security/` são criados pelos seus donos, trancados) e `projects/` (com um registro vazio — os Demos do próprio framework nunca
aparecem num kit). O `kit boot` instala o que estiver faltando e nunca toca no que existe;
uma cópia que falha não deixa nada pela metade, e o registro vem por último, então um boot que falha
deixa o kit por preparar para a próxima execução completar. Você raramente o roda à mão: o
primeiro `projects create` ou `projects import` num kit novo faz o boot por você.

A única exceção são as regras para agentes — `projects/AGENTS.md`, `projects/.agents/rules/` e as
skills `bootgly-*` em `projects/.agents/skills/` (ligadas na raiz do kit via `.agents ->
projects/.agents` e espelhadas fisicamente em cada `projects/<Name>/.agents/` bootado), as regras e
receitas do Bootgly adaptadas para os agentes de IA que constroem os seus
projetos: as skills do framework (`bootgly-project`, `bootgly-build`, `bootgly-config`, `bootgly-test`,
`bootgly-review`) mais uma `bootgly-build-<plataforma>` de cada pacote de plataforma configurado no kit
(`bootgly-build-console`, `bootgly-build-web`). Uma plataforma configurada com `projects create
--platform=` traz a sua skill na hora; uma configurada ou removida de outro jeito, no próximo `kit boot`.
Elas são do Bootgly: o `kit boot` as instala e as reescreve sempre que diferem dos templates do
framework e das plataformas fixados, então não as edite (e limpa links legados de skills
deixados por releases anteriores). Ele as reconhece por um selo — a primeira
linha do `AGENTS.md`, a linha abaixo do frontmatter de cada skill — e deixa em paz tudo o que não tem
selo: um `AGENTS.md` seu no lugar delas (o boot avisa) e tudo o mais que você guardar em
`projects/.agents/`, inclusive as suas próprias skills. Um `AGENTS.md` seu assume o conjunto inteiro: o
boot então não instala nem atualiza nada dele, regras e skills, e as skills com selo que já estão lá
ficam até você removê-las. O que tem selo é substituído por inteiro,
`.agents/rules/` incluído: não guarde nada seu lá dentro. O prefixo de skill `bootgly-` é reservado,
então dê outro nome às suas: uma sua já com um nome que o Bootgly entrega é mantida, e aquela skill do
Bootgly não é instalada (o boot avisa também — renomeie a sua e o próximo boot a instala). `kit boot
--agents` instala só as regras, skills, o link `.agents` na raiz e os espelhos `.agents/` dos projetos
bootados (mesmo antes de `projects/` existir); `--resources` instala só os diretórios. `bootgly project
<Name> boot` exige que o `kit boot` esteja pronto antes e equipa cada projeto bootado com um `AGENTS.md`
inicial (seu para estender) e um espelho físico `.agents/` ignorado pelo git.

## Veja para onde pode mover

```bash :toolbar="true";
bootgly kit list
```

As releases para onde o kit pode mover, da mais nova para a mais antiga, com onde o kit está:

```text
╔═══════════════╤═════════╤═════════╗
║ Release       │ Commit  │ Status  ║
╟───────────────┼─────────┼─────────╢
║ v1.0.0        │ f8bf626 │ newer   ║
║ v1.0.0-rc.1   │ 56d0082 │ current ║
║ v1.0.0-beta.6 │ c994f0a │ older   ║
╚═══════════════╧═════════╧═════════╝
```

"Mais nova" é precedência do Semantic Versioning, não ordem de texto: `v1.0.0` fica acima da sua
própria `v1.0.0-rc.1`, `beta.10` acima de `beta.9`, e um kit em `v1.1.0-beta.1` nunca é arrastado
de volta para uma `v1.0.0` estável. Um kit alguns commits depois de uma release mostra
`current (+2 commits)`; um kit cujo commit nenhuma tag alcança (gerado pelo template) mostra
`current (by the Bootgly pin)` — a release que o submódulo do framework entrega.

## Upgrade

```bash :toolbar="true";
bootgly kit upgrade
```

Sem argumento, um kit em uma release estável (ou sem release) move para a release **estável mais
nova** — pré-releases nunca são escolhidas automaticamente. Um kit que já está em uma pré-release
acompanha a própria linha até a release estável (e qualquer estável mais nova depois dela), nunca
pulando para a pré-release de outra versão. O comando busca as tags de release, faz o
checkout do kit na tag e deixa os submódulos (`Bootgly/`, `Console/`, `Web/`) seguirem os pins que
a tag registra — uma plataforma que você nunca inicializou continua assim. Seus `projects/`,
`storage/` e todo outro diretório ignorado são seus: um movimento nunca escreve neles — exceto as
regras para agentes (`AGENTS.md`, `.agents/rules/`, as skills `bootgly-*` com selo, o link `.agents` na
raiz e os espelhos `.agents/` dos projetos bootados), que a nova release
instala de novo (ou remove, quando é anterior a elas) — e o único
caso em que uma release carrega um arquivo nesse caminho é recusado pelo nome antes de qualquer coisa
mover. Atualizar **a partir de** uma release anterior às regras roda o código dessa release, que não
sabe nada delas: rode `bootgly kit boot --agents` uma vez depois.

O comando global `bootgly` não faz parte do kit, então um upgrade o deixa como está. Rode
`php bootgly setup` de novo quando as notas da release pedirem, como as da v1.5.6 pedem: veja
[Instale a CLI do Bootgly globalmente](/guide/getting-started/overview/#instale-a-cli-do-bootgly-globalmente).

Nomeie uma release (estável ou pré-release) para ir exatamente até ela, com ou sem o `v`:

```bash :toolbar="true";
bootgly kit upgrade v1.0.0
bootgly kit upgrade 1.0.0
bootgly kit upgrade v1.5.0-alpha.1
```

Rodar de novo é um no-op explícito — "The kit is already on the newest release" (ou "newest stable
release" quando existem pré-releases mais novas) — e sai com 0. Um kit alguns commits depois da
release alvo é *devolvido* a ela (o comando diz isso).

Enquanto move, o comando imprime as notas da release (a mensagem da sua tag anotada) e as linhas
que o git escreve — o checkout, os submódulos seguindo seus pins — como texto: markup de Output não
é renderizado, um byte que não é UTF-8 aparece como `?`, e um caractere de controle que um remoto
escreveu aparece como um escape visível (`\u001b`, `\u009b`). Nas notas, todo caractere de controle
exceto a quebra de linha é escapado (um TAB aparece como `\t`). Nas linhas do git — um nome de tag,
um caminho de submódulo, a mensagem de um remoto — um carriage return (o repaint de progresso do
git) é descartado, e todo outro caractere de controle exceto o TAB vira um escape visível. Com
`--json` as notas vêm do mesmo jeito, em `notes`. O `-v` também imprime o fetch de tags com que
`list`, `upgrade` e `downgrade` começam, do mesmo jeito. Isso vale para um terminal UTF-8: um
terminal fora do modo UTF-8 pode ler bytes de um texto UTF-8 válido como caracteres de controle.
Desde a 1.0.12.

## Downgrade

Algo quebrou depois de subir? Volte com um comando:

```bash :toolbar="true";
bootgly kit downgrade
```

Sem argumento, um kit em uma release estável move para a release **estável anterior** (pulando
pré-releases intermediárias e parando na primeira estável); um kit em pré-release volta uma tag por
vez. Com um argumento, move para aquela release nomeada. Os verbos são honestos quanto à direção:
`upgrade` para uma release mais antiga é recusado com a linha de `downgrade` a rodar no lugar, e
vice-versa.

## Quando ele para

O comando recusa, nomeando o que está no caminho, sempre que um movimento poderia perder algo que
não é do kit perder:

- **Alterações não commitadas nos arquivos do próprio kit** — cada path é listado; commite ou
  guarde com stash. Um `projects/App` sujo nunca é um deles: é ignorado pelo kit e não pode
  bloquear.
- **Um arquivo que a release sobrescreveria** — não rastreado ou ignorado, tanto faz (o git
  sobrescreve um arquivo ignorado em silêncio, e tudo que é seu é ignorado): só os paths exatos que
  a release carrega; um arquivo sem relação, mesmo dentro de um diretório que a release traz,
  sobrevive ao movimento.
- **Um submódulo movido, editado ou com o pin em stage à mão** — a release não pode seguir um
  checkout que alguém escolheu de propósito.

Duas situações perguntam antes de seguir, e `--yes` responde por você (scripts, agentes, CI):

- **Instâncias em execução.** Elas mantêm os arquivos que carregaram até serem reiniciadas, então o
  comando as nomeia e pergunta. Pare-as antes (`bootgly project <Name> stop`) ou recarregue depois
  (`bootgly project <Name> reload`).
- **Travessia de major** (`1.x` → `2.x`, ou de volta).
- **Uma release anterior a este comando.** Mover para abaixo da primeira release que trouxe o
  `bootgly kit upgrade` deixa um kit sem verbo `upgrade` para voltar — o comando avisa e imprime o
  caminho de volta: `git checkout <release>` e depois `git submodule update`, no kit.

```bash :toolbar="true";
bootgly kit upgrade --yes
```

## Scripts e agentes

`--json` transforma toda execução — lista, movimento, no-op ou recusa — num único documento JSON e
não pergunta nada: uma confirmação que seria necessária vira recusa até que `--yes` seja passado.

```bash :toolbar="true";
bootgly kit list --json
bootgly kit upgrade --json --yes
```

```json
{
  "command": "kit",
  "verb": "upgrade",
  "kit": "/srv/app",
  "status": "moved",
  "reason": null,
  "remote": "origin",
  "fetched": true,
  "current": { "tag": "v1.0.0-rc.1", "version": "1.0.0-rc.1", "commit": "56d0082…", "distance": 0, "source": "tag" },
  "target":  { "tag": "v1.0.0", "version": "1.0.0", "commit": "f8bf626…", "distance": 0, "source": "tag" },
  "releases": [ { "tag": "v1.0.0", "version": "1.0.0", "commit": "f8bf626…", "current": false }, "…" ]
}
```

`status` é `listed`, `moved`, `noop`, `refused` — ou `partial`: o checkout não se completou (o git
reporta sucesso com parte da árvore por escrever — diretório só-leitura, disco cheio) ou os
submódulos não conseguiram seguir (o documento então carrega o `git submodule update` a rodar, ou o
`git checkout` que volta). Uma recusa carrega `reason` (e `detail`), as guardas acrescentam
`blockers` (what, paths, fix), uma instância viva acrescenta `running`, uma release abaixo da
primeira do comando acrescenta `predates: true`, `added: true` diz que o remote `bootgly` foi
criado por esta execução, `verified` diz que as releases foram conferidas contra o que o remote
canônico anuncia (uma tag de um fork ou de um mirror nunca é release), e `mixed: true` num `list`
diz que um submódulo está fora do pin do kit — um movimento que não se completou, reportado como
`partial` de novo a cada nova tentativa até ser reparado — e `agents` num movimento diz o que
aconteceu com as regras para agentes: `refreshed`, `removed` (a release é anterior a elas), `kept`
(os arquivos no lugar delas são seus) ou `failed`.

## Kits gerados pelo template do GitHub

Um kit criado com "Use this template" tem um commit squashed e nenhum remote apontando para
`bootgly/bootgly.kit`. O primeiro `upgrade` adiciona esse remote como `bootgly`, busca as releases,
localiza o kit pela release do framework que o submódulo `Bootgly/` pina e o move como qualquer
outro kit. Daí em diante é um kit numa release.

## Vindo de um kit instalado antes deste comando

Um kit cujo framework é anterior ao `bootgly kit upgrade` ainda não tem esse verbo. Mova-o uma vez à
mão para a primeira release que o traz — todo movimento depois disso é o comando:

```bash :toolbar="true";
git fetch --tags
git checkout refs/tags/v1.0.0-rc.1
git submodule update
```

> [!NOTE]
> O comando roda de dentro dos próprios arquivos que substitui, então o checkout é a última coisa
> que ele faz: nada é carregado do kit depois dele — as regras para agentes são reinstaladas pelo
> launcher da nova release, num processo próprio. Não interrompa os dois passos que seguem
> "Upgrading the kit" — se os submódulos não conseguirem seguir, o comando imprime o
> `git submodule update` a rodar, e o `git checkout` que volta.

## Reference

```php
bootgly kit upgrade [<release>] [--json] [--yes]
```

Move o kit para a release estável mais nova (ou para a mais nova da sua linha quando já está em uma
pré-release) — ou para `<release>`, qualquer nome de tag estável ou pré-release com ou sem o `v`
(`v1.0.0`, `1.0.0`, `v1.5.0-alpha.1`). Uma release mais antiga que a atual é recusada com o comando
`downgrade` a rodar no lugar.

```php
bootgly kit downgrade [<release>] [--json] [--yes]
```

Move o kit para a release estável anterior (ou para a tag anterior quando já está em pré-release) —
ou para `<release>`. Uma release mais nova que a atual é recusada com o comando `upgrade` a rodar
no lugar. Um kit que não está em release nenhuma (e não tem pin do framework para ser localizado)
precisa nomear a release.

```php
bootgly kit boot [--resources] [--agents]
```

Instala os diretórios de recursos do kit — o template `scripts/` do framework, o layout de
`storage/` e `projects/` com o registro vazio — cada um só onde ainda não existe; depois as regras
para agentes (`projects/AGENTS.md`, `projects/.agents/rules/`, as skills `bootgly-*` com selo em
`projects/.agents/skills/`, o link `.agents -> projects/.agents` na raiz e os espelhos físicos `.agents/`
dos projetos bootados), reescritas sempre que
diferem dos templates do framework e das plataformas enquanto carregam o selo. `--resources` instala só
os diretórios, `--agents` só as regras e skills
(e falha quando não consegue escrevê-las; um arquivo seu no lugar delas é um pulo, não uma falha);
as duas flags, ou nenhuma, instalam os dois. Recusado no checkout do framework, cujos diretórios são os templates.
Sem forma `--json`.

```php
bootgly kit list [--json]
```

Imprime as releases para onde o kit pode mover, da mais nova para a mais antiga, marcando a atual —
nada move. Como os outros verbos, busca as tags de release antes, adicionando o remote `bootgly` a um
kit que não tem nenhum apontando para o repositório canônico.

Opções — `--json` em todo verbo menos `boot`, `--yes` só em `upgrade` e `downgrade`:

| Opção | Significado |
|---|---|
| `--json` | saída para máquina: um documento JSON, nenhuma confirmação pedida (`--yes` ou recusa) |
| `--yes` | responde toda confirmação de um movimento: instâncias em execução, travessia de major, release anterior ao comando |

As releases vêm do repositório do qual todo kit descende, `https://github.com/bootgly/bootgly.kit`,
pelo remote que aponta para ele — adicionado como `bootgly` quando nenhum aponta — e só as tags que
esse repositório anuncia contam: uma tag de um fork ou de um mirror nunca é release. Um remote que não
pode ser alcançado deixa o `list` mostrar as releases já conhecidas localmente, marcadas como não
verificadas; um movimento espera até o repositório estar alcançável de novo.

O remote de releases deve usar `https://` ou `file://` sem credenciais, SSH ou um caminho local:
credenciais na URL, um remote helper (`ext::` executa um comando) ou um transporte em texto puro
é recusado com o `git remote set-url` que corrige — as credenciais são julgadas pela URL que o kit
guarda, então um token que a sua própria regra `insteadOf` acrescenta é aceito — e um remote cuja
parte do host é ambígua (`?` ou `#` antes do `@`, um scp `evil:x@github.com:…`) ou que nomeia um
helper nunca é tomado pelo repositório canônico. Todo fetch roda sob
`GIT_ALLOW_PROTOCOL=file:https:ssh`, que vence a configuração `protocol.<nome>.allow`; um
`GIT_ALLOW_PROTOCOL` que você exporta só o estreita. Desde a 1.0.10.

```php
Bootgly\ABI\Data\SemVer::parse (string $version): null|SemVer
```

O valor por trás da ordenação: uma primitiva Semantic Versioning 2.0.0 (com `v` inicial
opcional), `null` quando a string não é uma versão. `compare (SemVer $Other): int` ordena duas
versões pela precedência do §11 — build metadata nunca conta.

```php
Bootgly\ACI\VCS->__construct (string $path, null|string $binary = null)
```

O módulo git sobre o qual o comando é construído — com o `SemVer`, a única dependência criada para
ele: `$VCS->Git` roda um comando git por processo filho, sem shell (`execute()`, `query()`,
`resolve()`, `describe()`, `inspect()`, `fetch()`, `checkout()`), `$VCS->Tags->list()` lê as tags
em forma de versão da mais nova para a mais antiga com seus commits e `read()` as notas de uma tag
anotada, `$VCS->Remotes` lista, encontra e adiciona remotes, `$VCS->Submodules` inspeciona e
atualiza os submódulos que a árvore declara. `$VCS->Remotes->list()` retorna a URL de cada remote
raw, como configurada — credenciais incluídas: dados para verificar e conectar, nunca texto para
exibir; exiba uma só através de `Remotes::redact()`.

Para mostrar um remote, ou o que um comando git que falhou imprimiu, sem vazar um token:

```php
use Bootgly\ABI\Code\__String\Controls;
use Bootgly\ABI\Data\URI;
use Bootgly\ACI\VCS;
use Bootgly\ACI\VCS\Remotes;

$VCS = new VCS(__DIR__);

foreach ($VCS->Remotes->list() as $name => $URL) {
   echo "{$name}: " . Remotes::redact($URL) . "\n";
}

$status = $VCS->Git->fetch('origin');
if ($status !== 0) {
   // `output` é raw: descarta as credenciais de cada URL, escapa controles, mantém as quebras de linha
   echo Controls::escape(URI::redact(mb_scrub($VCS->Git->output, 'UTF-8')), "\n");
}
```

```php
Bootgly\ACI\VCS\Git->execute (array $arguments, null|Closure $Callback = null, array $variables = []): int
```

Roda um comando git na árvore de trabalho — um processo filho sem shell, mensagens do git em inglês
(`LC_ALL=C`), sem prompt, stdin vindo de `/dev/null` — e retorna o status de saída (`126` quando o
processo não pôde iniciar). `$variables` são definidas no processo filho, por cima do ambiente de
quem chama. `$Callback` recebe cada linha conforme ela chega, sem a quebra, como texto para exibir:
um byte que não é UTF-8 vira `?`, um carriage return (o repaint de progresso do git) é descartado, e
todo outro caractere de controle exceto o TAB vira um escape visível (`\u001b`), e o userinfo de
cada URL nela é removido (`URI::redact()`) — a URL de um remote que o git repete numa mensagem
(`fatal: could not read Password for 'https://<token>@host'`) chega ao callback sem as credenciais; só
uma URL que uma linha maior que `Git::TAIL` divide em dois pedaços mantém as metades como estão.
Então a linha pode ir por `write()` a um terminal UTF-8 como está — o markup de Output dela não é
neutralizado: passe-a por `Escaped::scrub()` antes de um `render()`. `$output` guarda os bytes raw
(os últimos 64 KiB, `Git::TAIL`, quando um callback recebeu o stream), credenciais incluídas, para
parsing: exiba-o só através de `Controls::escape(URI::redact(mb_scrub($Git->output, 'UTF-8')))`.
Desde a 1.0.12 para o contrato do callback.

```php
Bootgly\ACI\VCS\Git->transfer (array $arguments, null|Closure $Callback = null): int
```

Roda um comando git que fala com um remote sob o prazo de rede (`Git::DEADLINE`) e a allow-list de
transportes (`Git::PROTOCOLS`, `file:https:ssh`, definida como `GIT_ALLOW_PROTOCOL` no processo
filho — estreitada aos transportes que um `GIT_ALLOW_PROTOCOL` herdado também nomeia). `fetch()` e `Tags->probe()` passam por ele; `Submodules->update()` de propósito não, para
que o `protocol.file.allow=user` do próprio git continue valendo para submódulos.

```php
Bootgly\ACI\VCS\Git->clone (string $URL, string $target, null|Closure $Callback = null): int
```

Clona um repositório via `transfer()`, com a leitura de opções encerrada antes da URL, a partir da
árvore de trabalho com que a instância de `Git` foi criada (uma URL ou destino relativo é lido a
partir dela). A allow-list barra transportes, não credenciais: faça o screen de uma URL não
confiável antes.

```php
Bootgly\ACI\VCS\Remotes::screen (string $URL): null|Bootgly\ACI\VCS\Remotes\Refusals
```

Avalia uma URL de repositório contra os transportes que um fetch pode usar: `null` quando é
admitida, ou o motivo da recusa — `Malformed`, `Helper`, `Plaintext`, `Unsupported` ou
`Credentials`.

```php
Bootgly\ACI\VCS\Remotes::redact (string $URL): string
```

A URL para exibição, sem as credenciais: o userinfo de uma URL `esquema://` é descartado por
`URI::redact()` (um nome sozinho pode ser um token), exceto um login SSH sem senha
(`ssh://git@host/…` mantém o `git@`); um endereço no estilo scp `user:password@host:path` perde o
`user:password@`; outros endereços no estilo scp (`git@host:path`) e caminhos voltam inalterados.
Só para exibição — não diz nada sobre qual host é discado: faça o `screen()` da URL antes.

```php
Bootgly\ABI\Data\URI::redact (string $text): string
```

Remove o userinfo de cada URL de um texto, para exibição: cada autoridade `esquema://` (até a
próxima `/`) perde tudo até o seu último `@` — `https://user:secret@host/p` vira `https://host/p`,
`redis://:secret@127.0.0.1:6379/0` vira `redis://127.0.0.1:6379/0`, e um texto com várias URLs tem
cada uma limpa. Um texto sem `@` ou sem `://` volta inalterado. Não é um parser nem um validador, e
erra para o lado seguro: um `@` depois de `?` ou `#` mas antes da próxima `/` também corta.

## Próximas referências

- **[CLI de Logs](/guide/logs/overview/)** — siga as instâncias que você recarregar depois de um movimento.
- **[Plataforma Console](/guide/console-platform/overview/)** — projetos de console e seu ciclo de vida.
