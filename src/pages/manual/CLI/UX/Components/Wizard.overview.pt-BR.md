# Componente Wizard

O componente `Wizard` é um fluxo guiado multi-etapas declarativo sobre a espinha do [Timeline](/manual/CLI/UI/Components/Timeline/overview/): cada step vincula um rótulo a um handler, e `run()` os percorre só para frente com a timeline fixa no topo da tela — steps passados com `✔` verde (e suas notas), o ativo com `◉` ciano e os próximos esmaecidos em cinza `○`. O conteúdo do step fica **aninhado dentro da timeline**: o editor do handler renderiza através de uma região de saída aninhada — cada linha de conteúdo carrega a guia `│` esmaecida e desloca para a área de conteúdo — com os próximos steps sempre visíveis abaixo, não importa quantos steps o wizard carregue. É o componente por trás do instalador canônico de projetos (`bootgly projects create`).

Uma demo ao vivo está disponível no [showcase](/manual/CLI/UX/Components/Wizard/showcase/).

## Instância

Crie uma instância passando o `Input` e o `Output` do terminal (a assinatura dos compostos UX — os handlers alcançam ambos através do Wizard). O `title` opcional encabeça o frame a cada repintura:

```php
use const Bootgly\CLI;
use Bootgly\CLI\UX\Components\Wizard;

$Terminal = CLI->Terminal;

$Wizard = new Wizard($Terminal->Input, $Terminal->Output);
$Wizard->title = '@#Cyan: Meu instalador @;';
```

## Adicionando steps

`add()` vincula um rótulo a um handler. O handler recebe o Wizard e retorna a nota do step — a anotação curta em cinza renderizada ao lado do rótulo concluído — ou `null` para nenhuma nota:

```php
$Wizard->add('Name', function (Wizard $Wizard): string {
   // ... pergunte algo ...
   return $name;   // vira: ✔ Name (App)
});

$Wizard->add('Build', function (Wizard $Wizard): null {
   // ... trabalhe, sem nota ...
   return null;    // vira: ✔ Build
});
```

## Executando

`run()` percorre os steps em ordem: cada ativação limpa a tela, pinta o título e o frame completo — steps passados + ativo, a área de conteúdo com linhas-guia, os próximos steps — e ancora o cursor dentro da área de conteúdo (só movimentos relativos, seguro em terminais com scroll ou embutidos). O editor do handler renderiza ali, entre o step ativo e o próximo:

```text
│
✔ Name (App)
│
◉ Interface
│
│  Which interface?
│  (↑/↓ to move, Enter to confirm)
│
│  ❯ ○ CLI — Console app
│    ○ WPI — Web (HTTP) server
│
○ Confirm
│
○ Build
│
```

Uma guia fecha a timeline nas duas pontas — acima do primeiro step e abaixo do último — para o fluxo ler como vindo de algum lugar e indo para algum lugar, em vez de começar e terminar secamente.

A área de conteúdo tem `reserve` linhas de altura (3 por padrão, mais uma guia de respiro de cada lado) — linhas não usadas leem como o conector. Essa altura é um **tamanho inicial, não um teto**: conteúdo mais alto que ela faz a área crescer, empurrando os próximos steps para baixo em vez de pintar por cima deles. Steps com um editor sabidamente mais alto ainda declaram a própria altura com `rows` no `add()` (ex.: um Select de 5 linhas quer `rows: 6`), para o frame assentar de uma vez em vez de crescer linha a linha. Enquanto um handler roda, seus componentes escrevem através de um Output [`Region`](/manual/CLI/Terminal/Output/Region/overview/) aninhado: as linhas ganham a guia automaticamente, a área cresce pelas quebras de linha que passam por ela, e `Terminal::$width` encolhe pela largura da guia, então componentes sensíveis à largura cabem — e ficam em uma linha só, que é o que mantém a contagem do crescimento certa — sem saber que estão embutidos. O `Output` global do Terminal é trocado pela mesma `Region` enquanto o handler roda (e restaurado logo depois), então código de comando que lê `CLI->Terminal->Output` na hora da chamada também aninha — sem rewiring. Uma coisa não aninha sozinha: um **processo filho** (uma chamada `git`, uma ferramenta de build) herda o terminal e escreve direto nele, caindo fora da coluna da guia e rasgando o frame — em vez disso, canalize o stream dele de volta e escreva linha a linha através do Output, e cada linha cai dentro da região como qualquer outro conteúdo. A conclusão fecha em uma tela nova com o frame vertical final completo; uma falha anexa o frame final abaixo, preservando o conteúdo e os Alerts do step que falhou:

```php
$done = $Wizard->run();
```

Retorna `true` quando o fluxo completa e `false` quando um step falha — ou quando chamado de novo (fluxos são one-shot) ou sem steps.

## Componentes entre os steps

Handlers instanciam componentes diretamente com o IO compartilhado — qualquer componente renderiza entre os pontos da timeline:

```php
use Bootgly\CLI\UI\Components\Textbox;

$Wizard->add('Name', function (Wizard $Wizard): string {
   $Textbox = new Textbox($Wizard->Input, $Wizard->Output);
   $Textbox->prompt = 'Project name';
   $Textbox->required = true;

   return $Textbox->ask();
});
```

O mesmo vale para `Select`, `Fieldset`, `Alert`, `Progress` — ou saída raw. Veja a página do [Textbox](/manual/CLI/UI/Components/Textbox/overview/) para seus modos de opções, busca e confirmação. Dados fluem entre steps por capturas de closure (`use (&$name)`).

## Ramificações dinâmicas

`add()` também funciona durante o `run()` — adições mid-run inserem **logo após o step ativo** (na ordem de adição), então um handler encaixa os steps da ramificação que resolveu antes dos próximos. Declare os steps comuns antecipadamente (ficam visíveis em cinza) e ramifique no lugar:

```php
$Wizard->add('Interface', function (Wizard $Wizard) use (&$interface): string {
   // ... escolha CLI ou WPI ...

   // ? Fluxos WPI ganham um step Port — encaixado antes do Confirm seguinte
   if ($interface === 'WPI') {
      $Wizard->add('Port', fn (Wizard $Wizard): string => /* ... */);
   }

   return $interface;
});
$Wizard->add('Confirm', fn (Wizard $Wizard): null => /* ... */);
```

Um step resolvedor também pode anexar uma ramificação inteira — o step Mode do instalador adiciona toda a sequência from-scratch, de importação de plataformas ou de importação git assim que o usuário escolhe uma.

## Falhando um step

Lance qualquer `Throwable` para falhar o step e parar o fluxo: o step é marcado com `✖` vermelho, os steps seguintes ficam pendentes, `run()` retorna `false` e o Throwable é exposto em `$Wizard->Throwable`. A mensagem vira a nota do ✖ — mantenha um slug curto e renderize contexto rico (um `Alert`) antes de lançar:

```php
$Wizard->add('Confirm', function (Wizard $Wizard): null {
   $Textbox = new Textbox($Wizard->Input, $Wizard->Output);

   if ($Textbox->confirm('Create the project?', default: true) === false) {
      throw new Exception('aborted');   // vira: ✖ Confirm (aborted)
   }

   return null;
});
```

## Saída não-interativa

Em pipes e CI, nenhuma tela é limpa e nenhum frame é impresso: o título renderiza uma vez e cada transição anexa uma linha simples — `◉ label` na ativação, `✔ label (nota)` na conclusão, `✖ label (nota)` na falha — exatamente o comportamento append do Timeline. Os componentes dos handlers degradam por conta própria (um `Textbox` lê uma linha do stdin), então o mesmo código roda interativamente e em scripts.

## Referência

### Propriedades

```php
public Input $Input
```

O Input do terminal compartilhado com os componentes dos handlers.

```php
public Output $Output
```

O Output do terminal compartilhado com os componentes dos handlers.

```php
public string $title
```

Config. Cabeçalho repintado acima do frame em terminais interativos — renderizado uma vez na saída não-interativa. Padrão: `''`.

```php
public private(set) Timeline $Timeline
```

Data (somente leitura). A espinha de estado e renderização — configure os glifos de estado por `$Wizard->Timeline->glyphs`.

```php
public private(set) null|Throwable $Throwable
```

Metadata (somente leitura). O Throwable que falhou o fluxo — `null` enquanto nenhum.

```php
public private(set) bool $finished
```

Metadata (somente leitura). Se o fluxo terminou (completo ou falho).

```php
public int $reserve
```

Config. A altura padrão da área de conteúdo, em linhas-guia, aninhada entre o step ativo e o próximo (mínimo 2: guia + conteúdo). Dimensiona a área com que o step começa — conteúdo mais alto a faz crescer, empurrando os próximos steps para baixo. Padrão: `3`.

### add()

```php
public function add (string $label, Closure $handler, int $rows = 0): Step
```

Adiciona um step: o rótulo entra na timeline e o handler é invocado quando o step ativa. `rows` dimensiona a área de conteúdo **inicial** deste step (`0` segue o `reserve` do wizard) — não é um limite: conteúdo mais alto empurra os próximos steps para baixo em vez de sobrescrevê-los. Dimensione pelo editor mais alto do step para o frame não crescer linha a linha enquanto o editor pinta. Chamável antes e durante o `run()` — adições mid-run inserem logo após o step ativo, na ordem de adição. Retorna o `Step` do Timeline.

### run()

```php
public function run (): bool
```

Executa o fluxo só para frente, one-shot: ativa cada step, apresenta o frame (uma tela nova por ativação em terminais interativos; uma linha append em pipes), invoca o handler e marca o step concluído com a nota retornada. Um throw no handler falha o step e para o fluxo. Retorna se o fluxo completou.

### render()

```php
public function render (int $mode = self::WRITE_OUTPUT): null|string
```

Renderiza o frame atual da timeline — separado por linha em branco ao escrever; retorna o frame de markup raw com `RETURN_OUTPUT`.
