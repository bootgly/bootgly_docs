# Fundamentos de Testes

O Bootgly possui duas APIs para testes, uma API Básica e uma API Avançada. Antes de implementar os casos, comece pela estrutura de arquivos, suíte, APIs de caso de teste e separadores visuais.

## Estrutura dos testes no Bootgly

Os testes implementados em cada módulo devem ser colocados em uma pasta de mesmo nível chamada `tests`. Em cada pasta `tests`, deve existir o arquivo de bootstrap da suíte, nomeado como `autoboot.php`. Os arquivos que implementam os casos de teste ficam dentro da pasta `tests` e seguem o padrão `*.Test.php`.

Você pode definir o nome dos arquivos de caso de teste, mas é recomendado seguir o padrão existente. Um exemplo real é `1.01-request_as_response-address.Test.php`.

### Diretório + arquivos

```txt
tests
└── autoboot.php  # Bootstrap file for the suite
└── 1.1-some_case-part1.Test.php  # Test Case file
└── 1.2-other_case-part2.Test.php  # Test Case file
└── 2.1-another_case.Test.php  # Test Case file
...
```

### Diagrama visual

```txt
Test Suite
└── Test Case
    └── Assertions
        ├── Assertion
        └── Assertion
        ...
└── Test Case
    └── Assertions
        ├── Assertion
        └── Assertion
```

### Visão geral

```txt
tests
└── autoboot.php  # Bootstrap file for the suite
└── 1.1-some_case.Test.php  # Test Case files
   └-- Assertions
      ├-- Assertion
      └-- Assertion
```

## Suite de teste

Todo arquivo de bootstrap que define a suíte de testes possui uma estrutura padrão.

```php
<?php

# namespace aqui

use Bootgly\ACI\Tests\Suite;

return new Suite(
   // * Config
   autoBoot: __DIR__,
   autoInstance: true,
   autoReport: true,
   autoSummarize: true,
   exitOnFailure: true,
   // * Data
   suiteName: __NAMESPACE__,
   tests: [
      '1.0-name' // o sufixo ".Test.php" deve ser omitido
   ]
);
```

Exemplo real de uma suíte de testes definida no Bootgly:

```php
<?php # Bootgly/ABI/Code/__String/tests/autoboot.php

namespace Bootgly\ABI\Code\__String;

use Bootgly\ACI\Tests\Suite;

return new Suite(
   // * Config
   autoBoot: __DIR__,
   autoInstance: true,
   autoReport: true,
   autoSummarize: true,
   exitOnFailure: true,
   // * Data
   suiteName: __NAMESPACE__,
   tests: [
      '1.x-dynamic-props-length',
      '1.x-dynamic-props-lowercase',
      '1.x-dynamic-props-pascalcase',
      '2.x-dynamic-methods-pad',
      '2.x-dynamic-methods-search',
   ]
);
```

### Uma suite conduzida pelo próprio `autoBoot`

O `autoBoot` também aceita uma closure: a suite então conduz o próprio ciclo de vida — as suites E2E ao vivo sobem um servidor e conduzem os casos por ele. Seja quem for que conduza os casos, uma suite que lista casos e termina com **nenhum deles executado ou registrado** reprova a execução com `The autoBoot of "<suite>" returned without running or recording any of its cases.` Um caso pulado de propósito (`$Suite->skip(...)`) conta como registrado; um caso apenas marcado como "not reached" não conta. Um harness que nunca alcançou o servidor jamais passa como uma suite verde vazia.

Uma suite cujo `autoBoot` conduz os próprios casos (`$Suite->autoboot(__DIR__)`, `$Suite->autoinstance(true)`, `$Suite->summarize()`) não precisa de mais nada para reprovar a execução: cada caso é contado como em qualquer outra suite, e um caso reprovado reprova a execução uma vez. Quando esse `autoBoot` desliga a saída (`Display::show(Display::NONE)`, como fazem as suites E2E ao vivo), o runner imprime ele mesmo cada caso reprovado quando a suite termina, então a lista ainda o nomeia. `$Suite->failures` lista os casos reprovados, uma linha simples cada — `arquivo: descrição (mensagem)`, ou `arquivo: mensagem` quando a asserção reprovada não tem descrição própria; sem códigos de cor nem quebras de linha, sem os casos pulados — para um harness que os reporta em outro lugar.

### Uma suite que o JIT derruba

`JIT: false` executa os casos de uma suite com o JIT desligado (`opcache.jit=0`) e devolve o valor anterior depois dela — mesmo quando a suite lança uma exceção — então as outras suites da execução continuam com ele. Ele alcança o código compilado pela primeira vez enquanto a suite roda (os casos dela e o que eles carregam): o código que o processo compilou antes (classes que uma suite anterior carregou, o próprio `autoboot.php` da suite) mantém o código do JIT, então um crash dentro desse código pede a suite rodando num processo próprio iniciado com `-d opcache.jit=0`. É um contorno para um defeito do engine que derruba aquela suite sob o JIT, não uma configuração para usar à toa. Um JIT que não pode mudar em tempo de execução (desligado na inicialização, sem buffer de JIT) fica como está: a suite então roda como o processo inteiro roda, sem erro.

```php
return new Suite(
   // * Config
   autoBoot: __DIR__,
   autoInstance: true,
   autoReport: true,
   autoSummarize: true,
   exitOnFailure: true,
   JIT: false,
   // * Data
   suiteName: __NAMESPACE__,
   tests: [
      '1.1-name',
   ]
);
```

## Casos de teste

Os arquivos de caso de teste possuem duas estruturas principais: uma para a API Básica e outra para a API Avançada.

### Estrutura da API Básica

```php
<?php

use Bootgly\ACI\Tests\Suite\Test;

return new Test(
   description: 'Descrição do caso de teste aqui',
   test: function (): string|bool|null
   {
      // implement assertions here
   }
);
```

### Estrutura da API Avançada

```php
<?php

use Bootgly\ACI\Tests\Assertion;
use Bootgly\ACI\Tests\Assertions;
use Bootgly\ACI\Tests\Suite\Test;

return new Test(
   description: 'Descrição do caso de teste aqui',
   test: new Assertions(Case: function (): Generator
   {
      // implement assertions here
   })
);
```

## Separadores Visuais

Use a classe `Separator` para organizar a saída dos testes com separadores visuais desde a estrutura básica da `Test`.

```php
use Bootgly\ACI\Tests\Suite\Test\Separator;

return new Test(
   Separator: new Separator(
      line: 'Section Name',    // Linha separadora com rótulo
      left: 'Category',        // Rótulo à esquerda
      header: 'Main Section',  // Cabeçalho da seção
   ),
   description: 'Test case',
   test: function (): bool
   {
      return true;
   }
);
```

| Propriedade | Tipo | Descrição |
| ----------- | ---- | --------- |
| `line` | `bool\|string\|null` | Linha separadora. Use `true` para linha simples ou `string` para rótulo. |
| `left` | `string\|null` | Rótulo exibido à esquerda. |
| `header` | `string\|null` | Cabeçalho da seção. |
