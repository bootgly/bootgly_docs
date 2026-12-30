export default {
  '/getting-started': {
    config: {
      icon: 'flag',
      status: 'done',
      updated: ['v1.6.0'],
      meta: {
        description: {
          'en-US': 'Install Bootgly with one command and create your first project with the wizard.',
          'pt-BR': 'Instale o Bootgly com um comando e crie seu primeiro projeto com o wizard.'
        }
      },
      book: 'guide',
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Getting started'
      },
      'pt-BR': {
        title: 'Começando'
      }
    }
  },
  '/console-platform': {
    config: {
      icon: 'terminal',
      status: 'done',
      meta: {
        description: {
          'en-US': 'Build full-screen terminal apps and games with the opinionated Console platform.',
          'pt-BR': 'Construa apps e jogos de terminal full-screen com a plataforma Console opinativa.'
        }
      },
      book: 'guide',
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Console Platform'
      },
      'pt-BR': {
        title: 'Plataforma Console'
      }
    }
  },
  '/web-platform': {
    config: {
      icon: 'language',
      status: 'done',
      meta: {
        description: {
          'en-US': 'Build MVC sites and REST APIs with the opinionated Web platform.',
          'pt-BR': 'Construa sites MVC e APIs REST com a plataforma Web opinativa.'
        }
      },
      book: 'guide',
      menu: {
        separators: {
          lineBottom: true
        }
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Web Platform'
      },
      'pt-BR': {
        title: 'Plataforma Web'
      }
    }
  },

  '/kit': {
    config: {
      icon: 'system_update_alt',
      status: 'done',
      version: 'v1.0.0',
      updated: ['v1.0.4', 'v1.0.10', 'v1.0.12', 'v1.4.0'],
      meta: {
        description: {
          'en-US': 'The kit CLI — `bootgly kit boot` lays down the resource directories; `upgrade`, `downgrade` and `list` move the Bootgly Kit between Bootgly Platform releases: tags fetched from the canonical kit, submodules following the pins, your projects untouched; cloned and template-generated kits alike.',
          'pt-BR': 'O CLI do kit — `bootgly kit boot` instala os diretórios de recursos; `upgrade`, `downgrade` e `list` movem o Bootgly Kit entre releases da Bootgly Platform: tags buscadas do kit canônico, submódulos seguindo os pins, seus projetos intocados; kits clonados e gerados por template igualmente.'
        }
      },
      book: 'guide',
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Kit CLI'
      },
      'pt-BR': {
        title: 'CLI do Kit'
      }
    }
  },
  '/docker': {
    config: {
      icon: 'view_in_ar',
      status: 'done',
      updated: ['v1.6.0'],
      meta: {
        description: {
          'en-US': 'Run the Bootgly kit image, build your own on the framework image, and benchmark against other frameworks — all with Docker.',
          'pt-BR': 'Rode a imagem do kit Bootgly, construa a sua sobre a imagem do framework e compare com outros frameworks — tudo com Docker.'
        }
      },
      book: 'guide',
      menu: {
        separators: {
          lineBottom: true
        }
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Docker'
      },
      'pt-BR': {
        title: 'Docker'
      }
    }
  },

  '/configuration': {
    config: {
      icon: 'tune',
      status: 'done',
      meta: {
        description: {
          'en-US': 'Load scoped configs, local .env values, strict casts, required secrets and project overlays in Bootgly.',
          'pt-BR': 'Carregue configs por escopo, .env local, casts estritos, segredos obrigatórios e overlays de projeto no Bootgly.'
        }
      },
      book: 'guide',
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Configuration'
      },
      'pt-BR': {
        title: 'Configuração'
      }
    }
  },
  '/security': {
    config: {
      icon: 'security',
      status: 'done',
      meta: {
        description: {
          'en-US': 'For security researchers auditing Bootgly — where to report, what is in scope, and how to turn a suspected issue into a reproducible PoC in the native test runner.',
          'pt-BR': 'Para pesquisadores de segurança auditando o Bootgly — onde reportar, o que está no escopo e como transformar um problema suspeito em uma PoC reproduzível no runner de testes nativo.'
        }
      },
      book: 'guide',
      menu: {
        separators: {
          lineBottom: true
        }
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Security'
      },
      'pt-BR': {
        title: 'Segurança'
      }
    }
  },

  '/authentication': {
    config: {
      icon: 'login',
      status: 'done',
      version: 'v1.0.0',
      updated: ['v1.0.10', 'v1.1.0', 'v1.3.0', 'v1.6.0'],
      meta: {
        title: {
          'en-US': 'Authentication Guide',
          'pt-BR': 'Guia de Autenticação'
        },
        description: {
          'en-US': 'Session/cookie authentication scaffolding: registration, e-mail verification, login + remember-me and password reset — argon2id + single-use selector/verifier tokens.',
          'pt-BR': 'Scaffolding de autenticação por sessão/cookie: registro, verificação de e-mail, login + remember-me e redefinição de senha — argon2id + tokens selector/verifier de uso único.'
        }
      },
      book: 'guide',
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Authentication'
      },
      'pt-BR': {
        title: 'Authentication'
      }
    }
  },

  '/authorization': {
    config: {
      icon: 'verified_user',
      status: 'done',
      meta: {
        title: {
          'en-US': 'Authorization Guide',
          'pt-BR': 'Guia de Autorização'
        },
        description: {
          'en-US': 'Protect HTTP routes with Scope, Role, Policy and persisted RBAC authorization in Bootgly.',
          'pt-BR': 'Proteja rotas HTTP com Authorization por Scope, Role, Policy e RBAC persistido no Bootgly.'
        }
      },
      book: 'guide',
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Authorization'
      },
      'pt-BR': {
        title: 'Authorization'
      }
    }
  },

  '/auto-tls': {
    config: {
      icon: 'https',
      status: 'done',
      version: 'v1.0.0',
      updated: ['v1.6.0'],
      meta: {
        description: {
          'en-US': 'Automatic HTTPS: the server obtains, hot-swaps and renews Let\'s Encrypt certificates natively (ACME v2, HTTP-01) — no certbot, no cron.',
          'pt-BR': 'HTTPS automático: o servidor obtém, troca a quente e renova certificados Let\'s Encrypt nativamente (ACME v2, HTTP-01) — sem certbot, sem cron.'
        }
      },
      book: 'guide',
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Auto-TLS'
      },
      'pt-BR': {
        title: 'Auto-TLS'
      }
    }
  },

  '/cryptography': {
    config: {
      icon: 'key',
      status: 'done',
      version: 'v0.24.0',
      updated: ['v1.0.10', 'v1.3.0', 'v1.4.0'],
      meta: {
        description: {
          'en-US': 'Encrypt values with AES-256-GCM key rotation and hash passwords with argon2id rehash-on-verify in Bootgly.',
          'pt-BR': 'Criptografe valores com AES-256-GCM e rotação de chaves e faça hash de senhas com argon2id rehash-on-verify no Bootgly.'
        }
      },
      book: 'guide',
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Cryptography'
      },
      'pt-BR': {
        title: 'Criptografia'
      }
    }
  },

  '/cache': {
    config: {
      icon: 'cached',
      status: 'done',
      version: 'v0.17.0',
      updated: ['v0.19.0', 'v1.0.0', 'v1.0.3', 'v1.0.6', 'v1.0.10', 'v1.0.12', 'v1.0.13', 'v1.1.0', 'v1.4.0', 'v1.6.0', 'v1.7.0'],
      meta: {
        description: {
          'en-US': 'Cache values with Memory, File, APCu, Shared-memory, Database (PostgreSQL/MySQL/SQLite) or Redis drivers — TTL, tags, atomic counters and the multi-worker rate-limit backend.',
          'pt-BR': 'Faça cache de valores com drivers Memory, File, APCu, Shared-memory, Database (PostgreSQL/MySQL/SQLite) ou Redis — TTL, tags, contadores atômicos e o backend de rate limit multi-worker.'
        }
      },
      book: 'guide',
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Cache'
      },
      'pt-BR': {
        title: 'Cache'
      }
    }
  },

  '/storage': {
    config: {
      icon: 'folder',
      status: 'done',
      version: 'v0.18.0',
      updated: ['v1.0.0', 'v1.0.6', 'v1.0.12', 'v1.3.0', 'v1.4.0', 'v1.6.0'],
      meta: {
        description: {
          'en-US': 'Store files through a native facade — Local, Memory and S3 drivers, named disks, streaming write/read (S3 multipart) and path jailing.',
          'pt-BR': 'Armazene arquivos através de um facade nativo — drivers Local, Memory e S3, disks nomeados, write/read em streaming (multipart no S3) e jailing de caminho.'
        }
      },
      book: 'guide',
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Storage'
      },
      'pt-BR': {
        title: 'Storage'
      }
    }
  },

  '/templates': {
    config: {
      icon: 'code',
      status: 'done',
      version: 'v0.0.1',
      updated: ['v0.21.0', 'v1.1.0'],
      meta: {
        description: {
          'en-US': 'Write @-directive templates compiled to cached PHP — inheritance (@extends/@section/@yield), includes, components with slots, escaped output and template-line error reporting.',
          'pt-BR': 'Escreva templates com diretivas @ compilados para PHP cacheado — herança (@extends/@section/@yield), includes, componentes com slots, output com escape e erros na linha do template.'
        }
      },
      book: 'guide',
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Templates'
      },
      'pt-BR': {
        title: 'Templates'
      }
    }
  },

  '/views': {
    config: {
      icon: 'web',
      status: 'done',
      version: 'v0.16.0',
      updated: ['v0.21.0', 'v1.0.0', 'v1.7.0'],
      meta: {
        description: {
          'en-US': 'Render project views on top of the template engine — default layouts, worker-persistent share() and per-request export(), views/layouts and views/partials conventions, and JSON/XML/HTML content negotiation driven by the Accept header.',
          'pt-BR': 'Renderize views do projeto sobre o template engine — layouts padrão, share() persistente no worker e export() por requisição, convenções views/layouts e views/partials, e content negotiation JSON/XML/HTML guiada pelo header Accept.'
        }
      },
      book: 'guide',
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Views'
      },
      'pt-BR': {
        title: 'Views'
      }
    }
  },

  '/theme': {
    config: {
      icon: 'palette',
      status: 'done',
      version: 'v0.2.0',
      updated: ['v0.21.0', 'v1.0.0'],
      meta: {
        description: {
          'en-US': 'Theme terminal output by semantic key — builtin dark/light/mono themes, NO_COLOR support, a swappable Theme::$Current that drives the CLI @:…: color tokens, and custom theme registration.',
          'pt-BR': 'Tematize a saída do terminal por chave semântica — temas embutidos dark/light/mono, suporte a NO_COLOR, um Theme::$Current trocável que dirige os tokens de cor @:…: da CLI, e registro de temas customizados.'
        }
      },
      book: 'guide',
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Theme'
      },
      'pt-BR': {
        title: 'Theme'
      }
    }
  },

  '/i18n': {
    config: {
      icon: 'language',
      status: 'done',
      version: 'v0.24.0',
      updated: ['v1.1.0', 'v1.2.0'],
      meta: {
        description: {
          'en-US': 'Translate messages with natural-source keys — PHP array catalogs per locale/domain, {token} placeholders, pipe plurals, Accept-Language negotiation, localized validation messages, @translate templates and error pages.',
          'pt-BR': 'Traduza mensagens com keys naturais da língua-fonte — catálogos PHP por locale/domain, placeholders {token}, plurais com pipe, negociação de Accept-Language, mensagens de validação localizadas, templates @translate e páginas de erro.'
        }
      },
      book: 'guide',
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'i18n'
      },
      'pt-BR': {
        title: 'i18n'
      }
    }
  },

  '/sse': {
    config: {
      icon: 'stream',
      status: 'done',
      version: 'v0.24.0',
      updated: ['v1.3.0', 'v1.6.0'],
      meta: {
        description: {
          'en-US': 'Push live events to browsers over plain HTTP with Server-Sent Events — the text/event-stream Response resource with heartbeat, retry and Last-Event-ID resume, on HTTP/1.1 and HTTP/2.',
          'pt-BR': 'Envie eventos ao vivo para navegadores sobre HTTP puro com Server-Sent Events — o resource de Response text/event-stream com heartbeat, retry e resume via Last-Event-ID, em HTTP/1.1 e HTTP/2.'
        }
      },
      book: 'guide',
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Server-Sent Events'
      },
      'pt-BR': {
        title: 'Server-Sent Events'
      }
    }
  },

  '/grpc': {
    config: {
      icon: 'hub',
      status: 'done',
      version: 'v1.7.0',
      meta: {
        description: {
          'en-US': 'Pure-PHP gRPC over HTTP/2 — .proto compiler (ABI\\Data\\Protobuf\\Proto), attribute-annotated Protobuf messages, Router\\GRPC server (Unary, ServerStream, ClientStream, BidiStream + Health), and multiplexed RPC_Client_CLI.',
          'pt-BR': 'gRPC sobre HTTP/2 em PHP puro — compilador .proto (ABI\\Data\\Protobuf\\Proto), mensagens Protobuf por atributos, servidor Router\\GRPC (Unary, ServerStream, ClientStream, BidiStream + Health) e cliente multiplexado RPC_Client_CLI.'
        }
      },
      book: 'guide',
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'gRPC'
      },
      'pt-BR': {
        title: 'gRPC'
      }
    }
  },

  '/queues': {
    config: {
      icon: 'queue',
      status: 'done',
      version: 'v0.17.0',
      updated: ['v0.19.0', 'v1.0.0', 'v1.1.0', 'v1.4.0', 'v1.5.0', 'v1.6.0'],
      meta: {
        title: {
          'en-US': 'Queues Guide',
          'pt-BR': 'Guia de Filas'
        },
        description: {
          'en-US': 'Enqueue background jobs and run supervised multi-worker consumers — File, Database (PostgreSQL/MySQL/SQLite), Redis and Sync drivers, cooperative lease renewal, in-process drain() for tests, memory recycle, retry/backoff and lifecycle events.',
          'pt-BR': 'Enfileire jobs em background e rode workers supervisionados — drivers File, Database (PostgreSQL/MySQL/SQLite), Redis e Sync, renovação cooperativa de lease, drain() em processo para testes, reciclagem por memória, retry/backoff e eventos de ciclo de vida.'
        }
      },
      book: 'guide',
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Queues'
      },
      'pt-BR': {
        title: 'Filas'
      }
    }
  },

  '/workers': {
    config: {
      icon: 'engineering',
      status: 'done',
      version: 'v1.5.0',
      meta: {
        description: {
          'en-US': 'Run long-running background workers outside WPI: the portable Watcher loop (timers, signals, stream readiness, Fibers), Process\\Supervisor (reap/refork, backoff, recycle, graceful drain) and consolidated Process lifecycle verbs.',
          'pt-BR': 'Rode workers de longa duração fora de WPI: o loop portável Watcher (timers, sinais, prontidão de streams, Fibers), Process\\Supervisor (reap/refork, backoff, reciclagem, graceful drain) e verbos consolidados de ciclo de vida em Process.'
        }
      },
      book: 'guide',
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Background Workers'
      },
      'pt-BR': {
        title: 'Workers em Background'
      }
    }
  },

  '/scheduler': {
    config: {
      icon: 'schedule',
      status: 'done',
      version: 'v0.17.0',
      updated: ['v0.19.0', 'v1.0.0', 'v1.5.0', 'v1.6.0'],
      meta: {
        description: {
          'en-US': 'Schedule cron-style jobs with repeat() (including JAN–DEC and SUN–SAT names), overlap locks via ACI\\Locks, missed-run recovery, a Watcher-driven worker command and lifecycle events.',
          'pt-BR': 'Agende jobs no estilo cron com repeat() (incluindo nomes JAN–DEC e SUN–SAT), locks de sobreposição via ACI\\Locks, recuperação de execuções perdidas, comando worker sobre Watcher e eventos de ciclo de vida.'
        }
      },
      book: 'guide',
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Scheduler'
      },
      'pt-BR': {
        title: 'Scheduler'
      }
    }
  },

  '/locks': {
    config: {
      icon: 'lock',
      status: 'done',
      version: 'v1.6.0',
      meta: {
        description: {
          'en-US': 'Coordinate non-blocking exclusive locks across processes or hosts with ACI\\Locks — File (flock) and Database (PostgreSQL/MySQL primary-pinned session advisory locks).',
          'pt-BR': 'Coordene locks exclusivos não-bloqueantes entre processos ou hosts com ACI\\Locks — File (flock) e Database (advisory locks de sessão fixados no primário do PostgreSQL/MySQL).'
        }
      },
      book: 'guide',
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Locks'
      },
      'pt-BR': {
        title: 'Locks'
      }
    }
  },

  '/timers': {
    config: {
      icon: 'timer',
      status: 'done',
      meta: {
        description: {
          'en-US': 'Run interval callbacks: the whole-second Timer wheel in any process, and the event loop\'s recurring timers, in fractions of a second, inside a server worker.',
          'pt-BR': 'Execute callbacks por intervalo: a roda de timers em segundos inteiros, em qualquer processo, e os timers recorrentes da event loop, em frações de segundo, dentro de um worker de servidor.'
        }
      },
      book: 'guide',
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Interval Timers'
      },
      'pt-BR': {
        title: 'Timers de Intervalo'
      }
    }
  },

  '/mail': {
    config: {
      icon: 'mail',
      status: 'done',
      version: 'v0.21.0',
      updated: ['v1.4.0'],
      meta: {
        description: {
          'en-US': 'Send emails with the built-in, dependency-free Mail system — MIME Message builder with attachments/inline images/templates, SMTP over TLS with typed failures, and queued background delivery.',
          'pt-BR': 'Envie e-mails com o sistema de Mail nativo e sem dependências — builder MIME com attachments/imagens inline/templates, SMTP sobre TLS com falhas tipadas e entrega em background via fila.'
        }
      },
      book: 'guide',
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Mail'
      },
      'pt-BR': {
        title: 'Mail'
      }
    }
  },

  '/error-handling': {
    config: {
      icon: 'bug_report',
      status: 'done',
      version: 'v0.23.0',
      updated: ['v1.0.5', 'v1.3.0', 'v1.4.0'],
      meta: {
        description: {
          'en-US': 'Environment-aware error handling — built-in Whoops-style debug page in development (HTML or JSON), clean pages and views/errors overrides in production, plus exception reporting to log channels, Observability metrics and custom reporters.',
          'pt-BR': 'Tratamento de erros por ambiente — página de debug estilo Whoops embutida em development (HTML ou JSON), páginas limpas e overrides em views/errors em production, além de reporting de exceções para canais de log, métricas de Observability e reporters customizados.'
        }
      },
      book: 'guide',
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Error handling'
      },
      'pt-BR': {
        title: 'Tratamento de erros'
      }
    }
  },

  '/events': {
    config: {
      icon: 'podcasts',
      status: 'done',
      version: 'v0.17.0',
      updated: ['v1.0.0', 'v1.0.9', 'v1.0.12', 'v1.1.0', 'v1.3.0'],
      meta: {
        description: {
          'en-US': 'Listen to framework domain events — cache, SQL, HTTP, sessions, workers — on the zero-overhead ABI event bus.',
          'pt-BR': 'Escute eventos de domínio do framework — cache, SQL, HTTP, sessões, workers — no barramento de eventos ABI de overhead zero.'
        }
      },
      book: 'guide',
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Events'
      },
      'pt-BR': {
        title: 'Events'
      }
    }
  },

  '/logging': {
    config: {
      icon: 'receipt_long',
      status: 'done',
      version: 'v0.18.0',
      updated: ['v1.0.0', 'v1.0.3', 'v1.0.5', 'v1.0.6', 'v1.0.7', 'v1.3.0', 'v1.3.1'],
      meta: {
        description: {
          'en-US': 'Structured logging — channels, handlers (file/stream/syslog), formatters, processors, filters, rotation, and a real-time filterable log viewer in Monitor mode.',
          'pt-BR': 'Logging estruturado — canais, handlers (arquivo/stream/syslog), formatters, processors, filters, rotação e um viewer de logs em tempo real e filtrável no modo Monitor.'
        }
      },
      book: 'guide',
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Logging'
      },
      'pt-BR': {
        title: 'Logging'
      }
    }
  },

  '/logs': {
    config: {
      icon: 'monitor_heart',
      status: 'done',
      version: 'v1.0.0',
      meta: {
        description: {
          'en-US': 'The logs CLI — read the persisted backlog and follow any running instance live (`bootgly logs -f`), from any terminal, in any server mode, with per-project and per-instance filters.',
          'pt-BR': 'O CLI de logs — leia o backlog persistido e siga qualquer instância em execução ao vivo (`bootgly logs -f`), de qualquer terminal, em qualquer modo de servidor, com filtros por projeto e por instância.'
        }
      },
      book: 'guide',
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Logs CLI'
      },
      'pt-BR': {
        title: 'CLI de Logs'
      }
    }
  },

  '/linter': {
    config: {
      icon: 'rule',
      status: 'done',
      updated: ['v1.6.0'],
      meta: {
        description: {
          'en-US': 'Check your code against Bootgly\'s style with bootgly lint check — eight rules, three auto-fixable, configured once in a bootgly.Lint.php with recorded exemptions — and a JSON report for agents.',
          'pt-BR': 'Cheque o seu código contra o estilo do Bootgly com bootgly lint check — oito regras, três corrigíveis, configuradas uma vez num bootgly.Lint.php com isenções registradas — e um relatório JSON para agentes.'
        }
      },
      book: 'guide',
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Linter'
      },
      'pt-BR': {
        title: 'Linter'
      }
    }
  },

  '/observability': {
    config: {
      icon: 'insights',
      status: 'done',
      version: 'v0.18.0',
      updated: ['v0.24.0', 'v1.0.0'],
      meta: {
        description: {
          'en-US': 'Native metrics — counters, gauges, histograms, process & runtime health, JSON/Prometheus/OTLP exporters, and /health + /metrics endpoints (Prometheus scrape + OTLP push) with file-per-worker aggregation.',
          'pt-BR': 'Métricas nativas — counters, gauges, histograms, saúde de processo & runtime, exporters JSON/Prometheus/OTLP e endpoints /health + /metrics (scrape Prometheus + push OTLP) com agregação por-worker.'
        }
      },
      book: 'guide',
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Observability'
      },
      'pt-BR': {
        title: 'Observabilidade'
      }
    }
  },

  '/performance': {
    config: {
      icon: 'speed',
      status: 'done',
      updated: ['v1.6.0'],
      meta: {
        description: {
          'en-US': 'Tune HTTP workers, benchmark concurrency, ADI Database pools and PostgreSQL settings for Bootgly projects.',
          'pt-BR': 'Ajuste workers HTTP, concorrência de benchmark, pools do ADI Database e configurações PostgreSQL em projetos Bootgly.'
        }
      },
      book: 'guide',
      menu: {
        separators: {
          lineBottom: true
        }
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Performance'
      },
      'pt-BR': {
        title: 'Performance'
      }
    }
  },

  '/validation': {
    config: {
      icon: 'rule',
      status: 'done',
      version: 'v0.15.0',
      updated: ['v0.23.0', 'v1.0.0', 'v1.0.6', 'v1.0.12', 'v1.1.0', 'v1.2.0', 'v1.7.0'],
      meta: {
        title: {
          'en-US': 'Validation Guide',
          'pt-BR': 'Guia de Validação'
        },
        description: {
          'en-US': 'Standalone data validation with composable rule objects and Draft 2020-12 JSON Schema (ADI\\Validation\\Schema) — validate HTTP requests, CLI input, jobs, seeders and discriminated payloads.',
          'pt-BR': 'Validação de dados standalone com objetos de regra componíveis e JSON Schema Draft 2020-12 (ADI\\Validation\\Schema) — valide requisições HTTP, input de CLI, jobs, seeders e payloads discriminados.'
        }
      },
      menu: {
        separators: {
          lineBottom: true
        }
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Validation'
      },
      'pt-BR': {
        title: 'Validation'
      }
    }
  },

  '/database-dbal': {
    config: {
      icon: 'hub',
      status: 'done',
      meta: {
        description: {
          'en-US': 'Configure the project database scope, then use the Bootgly DBAL from scripts and commands or through the HTTP Server CLI Database resource.',
          'pt-BR': 'Configure o escopo de banco do projeto e use o DBAL do Bootgly em scripts e comandos ou pelo resource Database do HTTP Server CLI.'
        }
      },
      book: 'guide',
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Database DBAL'
      },
      'pt-BR': {
        title: 'DBAL de banco'
      }
    }
  },

  '/database-queries': {
    config: {
      icon: 'storage',
      status: 'done',
      meta: {
        description: {
          'en-US': 'Build, run and inspect SQL SELECT, INSERT, UPDATE and DELETE statements with the Bootgly Query Builder.',
          'pt-BR': 'Monte, execute e inspecione SELECT, INSERT, UPDATE e DELETE SQL com o Query Builder do Bootgly.'
        }
      },
      book: 'guide',
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Database queries'
      },
      'pt-BR': {
        title: 'Consultas de banco'
      }
    }
  },

  '/database-orm': {
    config: {
      icon: 'account_tree',
      status: 'done',
      meta: {
        description: {
          'en-US': 'Map SQL rows to entities with Bootgly ORM Data Mapper while preserving async DBAL operations.',
          'pt-BR': 'Mapeie linhas SQL para entidades com o ORM Data Mapper do Bootgly preservando operações async do DBAL.'
        }
      },
      book: 'guide',
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Database ORM'
      },
      'pt-BR': {
        title: 'ORM de banco'
      }
    }
  },

  '/database-read-replicas': {
    config: {
      icon: 'lan',
      status: 'done',
      updated: ['v1.6.0'],
      meta: {
        description: {
          'en-US': 'Route safe SQL reads to replica pools while writes, transactions and builder lock() queries stay on primary.',
          'pt-BR': 'Roteie leituras SQL seguras para pools de réplica enquanto escritas, transações e queries com lock() do builder ficam no primário.'
        }
      },
      book: 'guide',
      menu: {
        separators: {
          lineBottom: true
        }
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Database read replicas'
      },
      'pt-BR': {
        title: 'Réplicas de leitura de banco'
      }
    }
  },

  '/database-transactions': {
    config: {
      icon: 'sync_alt',
      status: 'done',
      meta: {
        description: {
          'en-US': 'Run SQL statements on one pooled connection with commit, rollback and nested savepoints.',
          'pt-BR': 'Rode instruções SQL em uma conexão do pool com commit, rollback e savepoints aninhados.'
        }
      },
      book: 'guide',
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Database transactions'
      },
      'pt-BR': {
        title: 'Transações de banco'
      }
    }
  },

  '/database-migrations': {
    config: {
      icon: 'schema',
      status: 'done',
      updated: ['v1.6.0', 'v1.7.0'],
      meta: {
        description: {
          'en-US': 'Create, apply, roll back and sync SQL schema migrations end to end with the Bootgly Schema Builder and CLI.',
          'pt-BR': 'Crie, aplique, reverta e sincronize migrations de schema SQL ponta a ponta com o Schema Builder e a CLI do Bootgly.'
        }
      },
      book: 'guide',
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Database migrations'
      },
      'pt-BR': {
        title: 'Migrations de banco'
      }
    }
  },

  '/database-seeders': {
    config: {
      icon: 'playlist_add',
      status: 'done',
      meta: {
        description: {
          'en-US': 'Create, list and run rerunnable SQL data seeders with Query Builder and deterministic fakers.',
          'pt-BR': 'Crie, liste e rode seeders SQL reexecutáveis com Query Builder e fakers determinísticos.'
        }
      },
      book: 'guide',
      menu: {
        separators: {
          lineBottom: true
        }
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Database seeders'
      },
      'pt-BR': {
        title: 'Seeders de banco'
      }
    }
  },

  '/reload': {
    config: {
      icon: 'autorenew',
      status: 'done',
      updated: ['v1.6.0'],
      meta: {
        description: {
          'en-US': 'Graceful hot-reload of a running server — drain in-flight requests, re-exec the master, reload all code with the same PID.',
          'pt-BR': 'Hot-reload gracioso de um servidor em execução — drena requisições em andamento, re-executa o master, recarrega todo o código com o mesmo PID.'
        }
      },
      book: 'guide',
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Reload'
      },
      'pt-BR': {
        title: 'Reload'
      }
    }
  },
  '/versioning': {
    config: {
      icon: 'new_releases',
      status: 'done',
      updated: ['v1.6.0'],
      meta: {
        description: {
          'en-US': 'The compatibility promise behind a Bootgly version number — what a minor or a patch may change, the deprecation policy and how long a release is supported.',
          'pt-BR': 'A promessa de compatibilidade por trás de um número de versão do Bootgly — o que uma minor ou uma patch pode mudar, a política de descontinuação e por quanto tempo uma release é suportada.'
        }
      },
      book: 'guide',
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Versioning'
      },
      'pt-BR': {
        title: 'Versionamento'
      }
    }
  },

  // ! Standalone page: book 'sponsors' has no *.book.js, so it routes at
  //   /sponsors/overview/ with no book tab; menu.hidden keeps it out of
  //   previous/next and the page trees. Opened from links.sponsor.
  '': {
    config: {
      book: 'sponsors',
      icon: 'favorite',
      status: 'done',
      meta: {
        description: {
          'en-US': 'Sponsor Bootgly and reach PHP developers where they read the docs.',
          'pt-BR': 'Patrocine o Bootgly e alcance desenvolvedores PHP onde eles leem a documentação.'
        }
      },
      menu: { hidden: true },
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Sponsors'
      },
      'pt-BR': {
        title: 'Patrocinadores'
      }
    }
  }
}
