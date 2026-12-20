---
desc: Demos ao vivo em PHP WebAssembly do Bootgly Terminal Cursor — posicionamento, movimentação, visibilidade e controle ANSI no navegador.
---

# Classe `Cursor`

Segue abaixo exemplos de uso da classe Cursor do Terminal Output.

## Demos ao vivo

Os demos oficiais de cursor, executando em PHP 8.4 WebAssembly no seu navegador:

<d-block-terminal
  engine="bootgly-cli"
  title="Cursor — demos ao vivo"
  commands="Posicionamento:demo 3|Formato:demo 4|Visualização:demo 5"
  height="320"
>
Escolha um demo e pressione executar. O botão de código-fonte mostra o arquivo PHP exato do demo.
</d-block-terminal>

## Movimentos básicos

Exemplo com `up()`:

```php
$Cursor->up(lines: 2);             // Move o cursor duas linhas para cima
$Cursor->up(lines: 1, column: 10); // Move o cursor uma linha para cima e para a coluna 10
```

Exemplo com `right()`:

```php
$Cursor->right(columns: 5); // Move o cursor cinco colunas para a direita
```

Exemplo com `down()`:

```php
$Cursor->down(lines: 2);             // Move o cursor duas linhas para baixo
$Cursor->down(lines: 1, column: 10); // Move o cursor uma linha para baixo e para a coluna 10
```

Exemplo com `left()`:

```php
$Cursor->left(columns: 5); // Move o cursor cinco colunas para a esquerda
```

## Movimentos absolutos

Exemplos:

```php
$Cursor->place(line: 5);             // Move o cursor para a linha 5
$Cursor->place(column: 10);          // Move o cursor para a coluna 10
$Cursor->place(line: 5, column: 10); // Move o cursor para a coordenada (5,10)
```

## Memorizando posições

Exemplos:

```php
$Cursor->save();    // Salva a posição atual do cursor
```

```php
$Cursor->restore(); // Restaura a última posição salva do cursor
```

## Relatando posição

Exemplo:

```php
$Cursor->report(); // Emite a posição atual do cursor

$Cursor->position; // Returna a posição atual do cursor. [0 => row, 1 => column]
```

A consulta é limitada: em um terminal que nunca a responde — um pty sem emulador por
trás, como um passo de CI sob `script` ou `docker run -t` — `position` degrada para
`0,0` em cerca de meio segundo e os modos do terminal são restaurados. Ela também
degrada para `0,0` imediatamente quando qualquer um dos streams não é um TTY (um pipe
ou um arquivo).

## Alterando aparência

Exemplos:

```php
$Cursor->shape('block');     // Muda o formato do cursor para bloquinho █
$Cursor->shape('underline'); // Muda o formato do cursor para sublinhado _
$Cursor->shape('bar');       // Muda o formato do cursor para barrinha |
$Cursor->shape();            // Muda o formato do cursor para o padrão
```

## Alterando a visibilidade

Exemplos:

```php
$Cursor->blink(true);  // Ativa o movimento intermitente do cursor
$Cursor->blink(false); // Desativa o movimento intermitente do cursor
```

```php
$Cursor->show(); // Torna o cursor visível
```

```php
$Cursor->hide(); // Torna o cursor invisível
```
