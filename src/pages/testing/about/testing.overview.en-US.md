# Testing Foundations

Bootgly has two testing APIs, a Basic API and an Advanced API. Before implementing cases, start with file structure, suites, test case APIs and visual separators.

## Structure of test files and directories

Tests implemented in each module should be placed inside a same-level directory named `tests`. In each `tests` directory, there should be a suite bootstrap file named `autoboot.php`. Files that implement test cases live inside the `tests` directory and follow the `*.Test.php` pattern.

You can define any test case file name, but following the existing pattern is recommended. A real example is `1.01-request_as_response-address.Test.php`.

### Directory + files

```txt
tests
└── autoboot.php  # Bootstrap file for the suite
└── 1.1-some_case-part1.Test.php  # Test Case file
└── 1.2-other_case-part2.Test.php  # Test Case file
└── 2.1-another_case.Test.php  # Test Case file
...
```

### Visual diagram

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

### Overview

```txt
tests
└── autoboot.php  # Bootstrap file for the suite
└── 1.1-some_case.Test.php  # Test Case files
    └-- Assertions
       ├-- Assertion
       └-- Assertion
```

## Test suite

Every bootstrap file that defines a test suite follows a standard structure.

```php
<?php

# namespace here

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
      '1.0-name' // the suffix ".Test.php" should be omitted
   ]
);
```

Real example of a test suite defined in Bootgly:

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

### A suite driven by its own `autoBoot`

`autoBoot` also takes a closure: the suite then runs its own lifecycle — the live E2E suites start a server and drive their cases through it. Whatever drives the cases, a suite that lists cases and ends with **none of them run or recorded** fails the run with `The autoBoot of "<suite>" returned without running or recording any of its cases.` A case it skips on purpose (`$Suite->skip(...)`) counts as recorded; a case only settled as "not reached" does not. A harness that never reached its server can never pass as an empty green suite.

A suite whose `autoBoot` drives its cases itself (`$Suite->autoboot(__DIR__)`, `$Suite->autoinstance(true)`, `$Suite->summarize()`) needs nothing more to fail the run: each case is counted as in any other suite, and a failed one fails the run once. When that `autoBoot` turns the output off (`Display::show(Display::NONE)`, as the live E2E suites do), the runner prints each failed case itself once the suite ends, so the list still names it. `$Suite->failures` lists the failed cases, one plain line each — `file: description (message)`, or `file: message` when the failing assertion has no description of its own; no color codes, no line breaks, skipped cases left out — for a harness that reports them somewhere else.

### A suite the JIT crashes

`JIT: false` isolates one suite in a fresh child PHP process started with `-d opcache.jit=0` whenever the runner's JIT is active — so neither its `autoBoot` closure, its test cases, nor framework classes compiled by earlier suites execute JIT code — and folds its cases, assertions, output, heatmap records, and coverage snapshot back into the run while the rest of the run keeps its JIT. `autoboot.php` itself is still included once in the parent to read `JIT: false` (and again in the child), so keep top-level `autoboot.php` side-effect-free. The child counts toward `BOOTGLY_TEST_DEPTH`. It is a workaround for an engine defect that crashes that suite under the JIT, not a setting to reach for. When the JIT is already off or disabled at startup (no OPcache, `opcache.enable_cli=0`, `opcache.jit=0` or `disable`), the suite runs in-process as usual without an error.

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

## Test cases

Test case files have two main structures: one for the Basic API and another for the Advanced API.

### Basic API structure

```php
<?php

use Bootgly\ACI\Tests\Suite\Test;

return new Test(
   description: 'Description of the test case here',
   test: function (): string|bool|null
   {
      // implement assertions here
   }
);
```

### Advanced API structure

```php
<?php

use Bootgly\ACI\Tests\Assertion;
use Bootgly\ACI\Tests\Assertions;
use Bootgly\ACI\Tests\Suite\Test;

return new Test(
   description: 'Description of the test case here',
   test: new Assertions(Case: function (): Generator
   {
      // implement assertions here
   })
);
```

## Visual Separators

Use the `Separator` class to organize test output with visual separators from the basic `Test` structure.

```php
use Bootgly\ACI\Tests\Suite\Test\Separator;

return new Test(
   Separator: new Separator(
      line: 'Section Name',    // Separator line with label
      left: 'Category',        // Left-side label
      header: 'Main Section',  // Section header
   ),
   description: 'Test case',
   test: function (): bool
   {
      return true;
   }
);
```

| Property | Type | Description |
| -------- | ---- | ----------- |
| `line` | `bool\|string\|null` | Separator line. Use `true` for a simple line or `string` for a label. |
| `left` | `string\|null` | Label displayed on the left. |
| `header` | `string\|null` | Section header. |
