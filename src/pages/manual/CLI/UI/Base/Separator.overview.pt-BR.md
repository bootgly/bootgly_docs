# Separator

`Separator` desenha uma linha horizontal de largura total, com um título opcional posicionado à esquerda, ao centro ou à direita. Ele separa seções da saída do terminal — etapas de build, grupos de testes, blocos de relatório — e ocupa sempre exatamente uma linha: a linha cobre a largura do terminal (80 colunas quando o terminal não informa nenhuma) ou a largura que você der, e um título largo demais é cortado com reticências, nunca quebrado.

Uma demo ao vivo está disponível no [showcase](/manual/CLI/UI/Base/Separator/showcase/).

## Instância

O componente é instanciado com o `Output`:

```php
use const Bootgly\CLI;
use Bootgly\CLI\UI\Base\Separator;

$Separator = new Separator(CLI->Terminal->Output);
```

## Uma linha simples

Sem mais nada configurado, `render()` escreve uma linha de ponta a ponta do terminal:

```php
$Separator->render();
```

```
────────────────────────────────────────────────────────────────────────────────
```

## Uma linha com título

Dê um título — ele aceita markup — e escolha onde ele fica com `Alignment`. O título centralizado é o padrão; títulos à esquerda e à direita mantêm dois glifos antes (ou depois) deles:

```php
use Bootgly\CLI\UI\Base\Separator\Alignments;

$Separator->title = 'Build';
$Separator->Alignment = Alignments::Left;
$Separator->render();

$Separator->title = 'Tests';
$Separator->Alignment = Alignments::Center;
$Separator->render();

$Separator->title = '@#green:Deploy@;';
$Separator->Alignment = Alignments::Right;
$Separator->render();
```

```
── Build ───────────────────────────────────────────────────────────────────────
──────────────────────────────────── Tests ─────────────────────────────────────
────────────────────────────────────────────────────────────────────── Deploy ──
```

Quando a linha deixa uma coluna ímpar em volta de um título centralizado, a coluna extra vai para o lado direito.

## Glifos

A linha usa o glifo dos mesmos conjuntos de borda do [Frame](/manual/CLI/UI/Base/Frame/overview/) — `Borders::Sharp` (o padrão), `Round`, `Double`, `Heavy`, ou `None` para uma linha em branco — ou de qualquer string, que se repete como padrão:

```php
use Bootgly\CLI\UI\Base\Frame\Borders;

$Separator->glyph = Borders::Double;   // ════════ Title ════════
$Separator->glyph = Borders::Heavy;    // ━━━━━━━━ Title ━━━━━━━━
$Separator->glyph = '·•';              // ·•·•·•·• Title ·•·•·•·•
```

O padrão recomeça de cada lado do título. Um glifo largo (duas colunas) nunca ultrapassa a largura: uma última coluna ímpar fica em branco. Uma string de glifo precisa desenhar algo em uma linha, então string vazia, caractere de controle, marca combinante, caractere de largura zero ou de formatação e UTF-8 inválido são recusados com `InvalidArgumentException`.

## Cor

Em um terminal a linha é pintada com `color` — markup de Template, esmaecida (`@#Black:`) por padrão. Só os códigos de escape SGR da cor são usados, o título mantém o próprio markup, e a cor da linha nunca vaza para o título:

```php
$Separator->color = '@#cyan:';
$Separator->title = '@#White:Results@;';
$Separator->render();
```

## Largura

`width` fixa as colunas da linha; `null` (o padrão) segue o terminal. Uma largura `0` ou menor é recusada com `InvalidArgumentException`:

```php
$Separator->width = 40;
$Separator->render();
```

Toda largura é largura de exibição. Um título largo (CJK, `日本語`) custa duas colunas por glifo, uma marca combinante e um zero-width joiner não custam nenhuma, e markup não custa nada — então a linha termina na última coluna. Todo caractere de formatação, exceto os zero-width (non-)joiners — um soft hyphen, um override bidi, um zero-width space, um byte order mark — e todo separador de linha ou parágrafo são removidos do título.

A largura de exibição segue as tabelas Unicode que o PHP traz, e os terminais nem sempre concordam com elas: uma sequência de emoji unida por zero-width joiners pode deixar a linha algumas colunas mais curta, e nos terminais que desenham um emoji com o seletor de apresentação `U+FE0F` em duas colunas (kitty, WezTerm, iTerm2, Windows Terminal) esse título ocupa uma coluna a mais do que o medido. Vogais e finais Hangul conjuntas (`U+1160`–`U+11FF`) contam uma coluna cada, enquanto terminais que as compõem em sílabas não desenham nenhuma.

## Títulos longos

Um título mais largo que a linha é cortado para caber, terminando em `…`; o markup nunca é partido ao meio e um glifo largo que não cabe é descartado:

```php
$Separator->width = 32;
$Separator->title = 'A very long title that cannot fit in thirty-two columns';
$Separator->render();
```

```
── A very long title that ca… ──
```

Uma linha estreita demais para qualquer título (menos de sete colunas) é desenhada simples.

## Saída plana

Em pipes e logs de CI o separator escreve zero códigos de escape — inclusive os do markup do título. `decoration` força qualquer um dos comportamentos: `false` sempre plano, `true` sempre pintado, `null` (o padrão) segue o terminal.

O título é markup de Template escrito pelo programa: suas diretivas são interpretadas, e uma sequência SGR completa nele estiliza o título quando a linha é pintada. Qualquer outro caractere de controle — uma quebra de linha, um escape de cursor ou OSC, um controle C1 — aparece como escape visível (`\n`, `\u001b`), então um título nunca quebra a linha. Texto que o programa não escreveu (entrada do usuário, um nome de arquivo) passa por `Escaped::scrub(Controls::escape(mb_scrub($text, 'UTF-8')))` antes de ir para um título — `Controls` (`Bootgly\ABI\Code\__String\Controls`) transforma seus códigos de escape, SGR incluído, em texto visível, e `Escaped` (`Bootgly\ABI\Templates\Template\Escaped`) remove o markup.

## Referência

```php
public null|bool $decoration;
```

Chave de pintura — `null` (padrão) segue o terminal, `false` força saída plana, `true` força a cor.

```php
public Borders|string $glyph;
```

O glifo da linha. Um case de `Borders` desenha seu glifo horizontal (`Borders::None` uma linha em branco); uma string se repete como padrão. Padrão `Borders::Sharp`. Atribuir string vazia, UTF-8 inválido, ou uma string com caractere de controle, de formatação, combinante ou separador de linha/parágrafo lança `InvalidArgumentException`.

```php
public null|int $width;
```

As colunas da linha. `null` (padrão) segue a largura do terminal, 80 colunas quando ele não informa nenhuma. Atribuir `0` ou uma largura negativa lança `InvalidArgumentException`.

```php
public Alignments $Alignment;
```

Onde o título fica — `Alignments::Left`, `Alignments::Center` (padrão) ou `Alignments::Right`.

```php
public string $color;
```

A cor da linha como markup de Template. Padrão `'@#Black:'`. Só os códigos de escape SGR dela são usados.

```php
public string $title;
```

O título mostrado dentro da linha, como markup de Template. Padrão `''` — uma linha simples.

```php
public function render (int $mode = self::WRITE_OUTPUT): null|string
```

Renderiza a linha. `WRITE_OUTPUT` a escreve (com a quebra de linha final) no `Output` e retorna `null`; `RETURN_OUTPUT` a retorna no lugar.
