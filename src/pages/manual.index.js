export default {
  '/getting-started': {
    config: {
      link: {
        to: '/guide/getting-started/overview/'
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
  // Bootgly
  '/Bootgly': {
    config: null,
    data: {
      '*': {
        title: 'Bootgly'
      }
    },
    meta: {
      expanding: true
    }
  },
  '/Bootgly/about': {
    config: null,
    data: {
      'en-US': {
        title: 'Bootgly - About'
      },
      'pt-BR': {
        title: 'Bootgly - Sobre'
      }
    }
  },
  '/Bootgly/about/what': {
    config: {
      icon: 'play_arrow',
      status: 'done',
      meta: {
        description: {
          'en-US': 'Understand Bootgly and its I2P architecture for building CLI and Web apps from one foundation.',
          'pt-BR': 'Entenda o Bootgly e sua arquitetura I2P para criar aplicações CLI e Web sobre a mesma base.'
        }
      },
      menu: {
        header: {
          icon: 'contact_support',
          label: '.Bootgly'
        },
        subheader: '.Bootgly.about'
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'What is Bootgly?'
      },
      'pt-BR': {
        title: 'O que é Bootgly?'
      }
    },
    meta: {
      'en-US': {
        overview: {
          _sections: {
            count: 4,
            done: 4
          },
          _translations: 2
        }
      },
      'pt-BR': {}
    }
  },
  '/Bootgly/about/why': {
    config: {
      icon: 'question_mark',
      status: 'done',
      meta: {
        description: {
          'en-US': 'See why Bootgly favors shared architecture, low dependencies and performance across CLI and HTTP workloads.',
          'pt-BR': 'Veja por que o Bootgly aposta em arquitetura compartilhada, poucas dependências e desempenho em CLI e HTTP.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Why Bootgly?'
      },
      'pt-BR': {
        title: 'Por quê Bootgly?'
      }
    },
    meta: {
      'en-US': {
        overview: {
          _sections: {
            count: 6,
            done: 6
          },
          _translations: 2
        }
      },
      'pt-BR': {}
    }
  },

  '/Bootgly/basic': {
    config: null,
    data: {
      'en-US': {
        title: 'Bootgly - Basic'
      },
      'pt-BR': {
        title: 'Bootgly - Básico'
      }
    }
  },
  '/Bootgly/basic/architecture': {
    config: {
      icon: 'developer_board',
      status: 'done',
      meta: {
        description: {
          'en-US': 'Explore the I2P layers that connect ABI, ACI, ADI, API, CLI and WPI into one framework.',
          'pt-BR': 'Explore as camadas I2P que conectam ABI, ACI, ADI, API, CLI e WPI em um único framework.'
        }
      },
      menu: {
        subheader: '.Bootgly.basic'
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Architecture'
      },
      'pt-BR': {
        title: 'Arquitetura'
      }
    }
  },
  '/Bootgly/basic/directory_structure': {
    config: {
      icon: 'account_tree',
      status: 'done',
      meta: {
        description: {
          'en-US': 'Learn how Bootgly organizes framework code, project resources and boot files for predictable growth.',
          'pt-BR': 'Aprenda como o Bootgly organiza código do framework, recursos do projeto e boot files para crescer com previsibilidade.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Directory Structure'
      },
      'pt-BR': {
        title: 'Estrutura de diretórios'
      }
    }
  },

  '/Bootgly/concepts': {
    config: null,
    data: {
      'en-US': {
        title: 'Bootgly - Concepts'
      },
      'pt-BR': {
        title: 'Bootgly - Conceitos'
      }
    }
  },
  '/Bootgly/concepts/autoload-system': {
    config: {
      icon: 'cached',
      status: 'done',
      meta: {
        description: {
          'en-US': 'See how Bootgly resolves classes across framework and project directories to enable extension and substitution.',
          'pt-BR': 'Veja como o Bootgly resolve classes entre framework e projeto para permitir extensão e substituição.'
        }
      },
      menu: {
        subheader: '.Bootgly.concepts'
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Autoload system'
      }
    }
  },
  '/Bootgly/concepts/bootstrap-files': {
    config: {
      icon: 'post_add',
      status: 'done',
      meta: {
        description: {
          'en-US': 'Global, directory-entry and specific bootstrap files — and how the suffix case reveals what each file returns.',
          'pt-BR': 'Bootstrap global, de entrada de diretório e específico — e como a caixa do sufixo revela o que cada arquivo retorna.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Bootstrap files'
      }
    }
  },
  '/Bootgly/concepts/github-repositories': {
    config: {
      icon: 'archive',
      status: 'done',
      meta: {
        description: {
          'en-US': 'Understand how Bootgly splits framework, templates and satellite repositories across its ecosystem.',
          'pt-BR': 'Entenda como o Bootgly distribui framework, templates e repositórios satélite no seu ecossistema.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Git repositories'
      }
    }
  },

  '/Bootgly/essential': {
    config: null,
    data: {
      'en-US': {
        title: 'Bootgly - Essential'
      },
      'pt-BR': {
        title: 'Bootgly - Essencial'
      }
    }
  },
  '/Bootgly/essential/debugging': {
    config: {
      icon: 'bug_report',
      status: 'done',
      meta: {
        description: {
          'en-US': 'Dump values, read backtraces and keep secrets out of dumps and stack traces with the Bootgly debugging layer.',
          'pt-BR': 'Faça dump de valores, leia backtraces e mantenha segredos fora de dumps e stack traces com a camada de debugging do Bootgly.'
        }
      },
      menu: {
        subheader: '.Bootgly.essential'
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Debugging'
      },
      'pt-BR': {
        title: 'Debugando'
      }
    }
  },
  '/Bootgly/essential/projects': {
    config: {
      icon: 'create_new_folder',
      status: 'done',
      updated: ['v1.6.0'],
      meta: {
        description: {
          'en-US': 'Structure Bootgly projects with boot files, metadata and reusable resources for CLI and Web apps.',
          'pt-BR': 'Estruture projetos Bootgly com boot files, metadados e recursos reutilizáveis para aplicações CLI e Web.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Projects'
      },
      'pt-BR': {
        title: 'Projetos'
      }
    },
    meta: {
      'en-US': {
        overview: {
          _sections: {
            count: 5,
            done: 5
          },
          _translations: 2
        }
      },
      'pt-BR': {}
    }
  },
  '/Bootgly/essential/testing': {
    config: {
      icon: 'science',
      meta: {
        description: {
          'en-US': 'Start testing Bootgly code with assertions, suites and project-friendly automation patterns.',
          'pt-BR': 'Comece a testar código Bootgly com assertions, suítes e automação amigável para projetos.'
        }
      },
      link: {
        to: '/testing/about/testing/overview/'
      }
    },
    data: {
      'en-US': {
        title: 'Testing'
      },
      'pt-BR': {
        title: 'Testando'
      }
    }
  },

  // Web (platform)
  '/Web': {
    config: {
      icon: 'public',
      status: 'done',
      meta: {
        description: {
          'en-US': 'The opinionated web platform over the WPI interface: MVC apps and REST APIs.',
          'pt-BR': 'A plataforma web opinativa sobre a interface WPI: apps MVC e APIs REST.'
        }
      },
      menu: {
        header: {
          icon: 'public',
          label: 'Web'
        },
        separators: {
          lineBottom: true
        }
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Web'
      }
    }
  },
  '/Web/App': {
    config: {
      icon: 'dashboard',
      status: 'done',
      meta: {
        description: {
          'en-US': 'The MVC shell: App, Controller dispatch, resource routing, Statics, single-page apps and view conventions.',
          'pt-BR': 'O shell MVC: App, dispatch de Controllers, resource routing, Statics, single-page apps e convenções de views.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Web App'
      }
    }
  },
  '/Web/API': {
    config: {
      icon: 'api',
      status: 'done',
      meta: {
        description: {
          'en-US': 'The REST shell: Action dispatch, REST routes, RFC 9457 problems and Resource transformers.',
          'pt-BR': 'O shell REST: dispatch de Action, rotas REST, problems RFC 9457 e transformadores Resource.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Web API'
      }
    }
  },

  // WPI
  '/WPI': {
    config: {
      icon: 'language',
      status: 'done',
      meta: {
        description: {
          'en-US': 'Build web-facing systems with Bootgly HTTP, TCP and UDP layers, from datagrams and sockets to high-level servers.',
          'pt-BR': 'Crie sistemas voltados para a Web com as camadas HTTP, TCP e UDP do Bootgly, de datagramas e sockets a servidores de alto nível.'
        }
      },
      menu: {
        header: {
          icon: 'language',
          label: 'Bootgly WPI'
        },
        separators: {
          lineBottom: true
        }
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Web Programming Interface'
      }
    }
  },
  '/WPI/HTTP': {
    config: null,
    data: {
      '*': {
        title: 'HTTP'
      }
    }
  },
  '/WPI/HTTP/HTTP_Server_CLI': {
    config: {
      icon: 'dns',
      status: 'done',
      updated: ['v1.6.0'],
      meta: {
        description: {
          'en-US': 'Run an event-driven HTTP server in pure PHP with workers, fibers, routing and middleware.',
          'pt-BR': 'Execute um servidor HTTP orientado a eventos em PHP puro, com workers, fibers, roteamento e middleware.'
        }
      },
      menu: {
        subheader: '.WPI.HTTP'
      },
      subpages: {
        showcase: false,
        vs: { template: 'vs' }
      }
    },
    data: {
      '*': {
        title: 'HTTP Server CLI'
      }
    }
  },
  '/WPI/HTTP/HTTP_Server_CLI/HTTP2': {
    config: {
      icon: 'bolt',
      status: 'done',
      version: 'v0.19.0',
      updated: ['v1.0.0', 'v1.0.8', 'v1.6.0'],
      meta: {
        description: {
          'en-US': 'Serve HTTP/2 natively — h2 over TLS (ALPN) and cleartext prior knowledge, HPACK, multiplexing, flow control and rapid-reset protection, dependency-free.',
          'pt-BR': 'Sirva HTTP/2 nativamente — h2 sobre TLS (ALPN) e prior knowledge em texto claro, HPACK, multiplexação, controle de fluxo e proteção rapid-reset, sem dependências.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'HTTP/2'
      }
    }
  },
  '/WPI/HTTP/HTTP_Server_CLI/Request': {
    config: {
      icon: 'last_page',
      status: 'done',
      updated: ['v1.6.0'],
      meta: {
        title: {
          'en-US': 'HTTP Server Request',
          'pt-BR': 'Request do Servidor HTTP'
        },
        description: {
          'en-US': 'Inspect HTTP request data, connection details and URL parts inside Bootgly handlers.',
          'pt-BR': 'Inspecione dados da requisição HTTP, detalhes da conexão e partes da URL dentro dos handlers do Bootgly.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Request'
      }
    }
  },
  '/WPI/HTTP/HTTP_Server_CLI/Response': {
    config: {
      icon: 'first_page',
      status: 'done',
      updated: ['v1.4.9', 'v1.5.0', 'v1.6.0', 'v1.7.0'],
      meta: {
        title: {
          'en-US': 'HTTP Server Response',
          'pt-BR': 'Response do Servidor HTTP'
        },
        description: {
          'en-US': 'Compose HTTP responses with headers, body formats, files and protocol-aware delivery.',
          'pt-BR': 'Monte respostas HTTP com headers, formatos de body, arquivos e entrega consciente do protocolo.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Response'
      }
    }
  },
  '/WPI/HTTP/HTTP_Server_CLI/Response/Resources': {
    config: {
      icon: 'extension',
      status: 'done',
      updated: ['v1.6.0', 'v1.7.0'],
      meta: {
        description: {
          'en-US': 'Extend HTTP responses with built-in and project resources such as JSON, View, Database, KV, HTTP and S3.',
          'pt-BR': 'Estenda respostas HTTP com resources built-in e de projeto, como JSON, View, Database, KV, HTTP e S3.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Response Resources'
      },
      'pt-BR': {
        title: 'Response Resources'
      }
    }
  },
  '/WPI/HTTP/HTTP_Server_CLI/Router': {
    config: {
      icon: 'alt_route',
      status: 'done',
      updated: ['v1.6.0'],
      meta: {
        description: {
          'en-US': 'Match routes and dispatch HTTP requests through Bootgly routing.',
          'pt-BR': 'Faça o match de rotas e despache requisições HTTP pelo roteamento do Bootgly.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Routing'
      }
    }
  },
  '/WPI/HTTP/HTTP_Server_CLI/Authentication': {
    config: {
      icon: 'shield',
      status: 'done',
      updated: ['v1.4.0', 'v1.4.9', 'v1.6.0'],
      meta: {
        title: {
          'en-US': 'HTTP Server Authentication',
          'pt-BR': 'Autenticação no Servidor HTTP'
        },
        description: {
          'en-US': 'Protect HTTP Server CLI routes with Basic, Bearer, JWT and Session authentication guards.',
          'pt-BR': 'Proteja rotas do HTTP Server CLI com guards de autenticação Basic, Bearer, JWT e Session.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Authentication'
      }
    }
  },
  '/WPI/HTTP/HTTP_Server_CLI/Authorization': {
    config: {
      icon: 'verified_user',
      status: 'done',
      meta: {
        title: {
          'en-US': 'HTTP Server Authorization',
          'pt-BR': 'Autorização no Servidor HTTP'
        },
        description: {
          'en-US': 'Require Scope, Role and Policy gates after HTTP authentication succeeds.',
          'pt-BR': 'Exija gates de Scope, Role e Policy depois que a autenticação HTTP passa.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Authorization'
      }
    }
  },
  '/WPI/HTTP/HTTP_Server_CLI/Middlewares': {
    config: {
      icon: 'settings_input_component',
      status: 'done',
      updated: ['v1.4.9', 'v1.6.0'],
      meta: {
        description: {
          'en-US': 'Chain CORS, rate limits, security headers and other HTTP middlewares around each request.',
          'pt-BR': 'Encadeie CORS, rate limits, secure headers e outros middlewares HTTP ao redor de cada requisição.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Middlewares'
      }
    }
  },
  '/WPI/HTTP/HTTP_Server_CLI/MCP': {
    config: {
      icon: 'smart_toy',
      status: 'done',
      version: 'v1.2.0',
      updated: ['v1.3.1', 'v1.4.0', 'v1.6.0'],
      meta: {
        description: {
          'en-US': 'Serve an MCP server on a route over Streamable HTTP: sessions shared across workers and bound to the caller, the opt-in stateless revision 2026-07-28 without a session (headers checked against the body, MCP status codes), protocol-version and Origin checks, JSON or event-stream answers, the GET listening stream and DELETE, a budget for each POST and a cap on the sessions of each caller.',
          'pt-BR': 'Sirva um servidor MCP em uma rota via Streamable HTTP: sessões compartilhadas entre workers e vinculadas a quem chama, a revisão stateless 2026-07-28 opcional e sem sessão (headers conferidos com o corpo, códigos de status do MCP), verificação de versão do protocolo e de Origin, respostas em JSON ou event stream, o stream de escuta via GET e o DELETE, um orçamento para cada POST e um teto para as sessões de cada chamador.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'MCP over HTTP'
      },
      'pt-BR': {
        title: 'MCP via HTTP'
      }
    }
  },
  '/WPI/HTTP/HTTP_Server_CLI/Queues': {
    config: {
      icon: 'queue',
      status: 'done',
      meta: {
        title: {
          'en-US': 'HTTP Server Queues',
          'pt-BR': 'Filas no Servidor HTTP'
        },
        description: {
          'en-US': 'Enqueue background jobs from request handlers and process them with a queue worker.',
          'pt-BR': 'Enfileire jobs em background a partir dos route handlers e processe-os com um worker de fila.'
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
      '*': {
        title: 'Queues'
      }
    }
  },
  '/WPI/HTTP/HTTP_Client_CLI': {
    config: {
      icon: 'desktop_windows',
      status: 'done',
      updated: ['v1.4.0', 'v1.6.0'],
      meta: {
        description: {
          'en-US': 'Send outbound HTTP requests from the CLI with Bootgly client, decoding and connection flow.',
          'pt-BR': 'Envie requisições HTTP de saída pela CLI com o cliente, a decodificação e o fluxo de conexão do Bootgly.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'HTTP Client CLI'
      }
    }
  },
  '/WPI/HTTP/HTTP_Client_CLI/Request': {
    config: {
      icon: 'last_page',
      status: 'done',
      meta: {
        title: {
          'en-US': 'HTTP Client Request',
          'pt-BR': 'Request do Cliente HTTP'
        },
        description: {
          'en-US': 'Build outbound HTTP requests with methods, headers, body data and transport options.',
          'pt-BR': 'Monte requisições HTTP de saída com métodos, headers, dados de body e opções de transporte.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Request'
      }
    }
  },
  '/WPI/HTTP/HTTP_Client_CLI/Response': {
    config: {
      icon: 'first_page',
      status: 'done',
      meta: {
        title: {
          'en-US': 'HTTP Client Response',
          'pt-BR': 'Response do Cliente HTTP'
        },
        description: {
          'en-US': 'Read outbound HTTP responses, status codes, headers and payloads from Bootgly CLI clients.',
          'pt-BR': 'Leia respostas HTTP de saída, status codes, headers e payloads nos clientes CLI do Bootgly.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Response'
      }
    }
  },
  '/WPI/HTTP/HTTP_Client_CLI/MCP': {
    config: {
      icon: 'cable',
      status: 'new',
      version: 'v1.4.0',
      updated: ['v1.6.0'],
      meta: {
        description: {
          'en-US': 'Call the tools of an MCP server behind a URL over Streamable HTTP: from a command or inside defer() with the deferral Response, the token hook for your OAuth, TLS options and a Resolution closure to vet destinations, timeouts and the answer bound, and what the transport refuses.',
          'pt-BR': 'Chame as tools de um servidor MCP atrás de uma URL via Streamable HTTP: de um comando ou dentro de defer() com o Response da deferral, o hook de token para o seu OAuth, opções TLS e uma closure Resolution para conferir destinos, timeouts e o limite de resposta, e o que o transporte recusa.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'MCP client over HTTP'
      },
      'pt-BR': {
        title: 'Cliente MCP via HTTP'
      }
    }
  },
  '/WPI/WS': {
    config: null,
    data: {
      '*': {
        title: 'WS'
      }
    }
  },
  '/WPI/WS/WS_Server_CLI': {
    config: {
      icon: 'sync_alt',
      status: 'done',
      version: 'v0.19.0',
      updated: ['v1.0.0', 'v1.0.5', 'v1.0.8', 'v1.1.0', 'v1.3.0', 'v1.4.9', 'v1.5.0'],
      meta: {
        description: {
          'en-US': 'Run an event-driven WebSocket server in pure PHP — RFC 6455 framing, rooms, ping/pong heartbeat, compression and handshake auth.',
          'pt-BR': 'Execute um servidor WebSocket orientado a eventos em PHP puro — framing RFC 6455, salas, heartbeat ping/pong, compressão e autenticação no handshake.'
        }
      },
      menu: {
        subheader: '.WPI.WS'
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'WS Server CLI'
      }
    }
  },
  '/WPI/WS/WS_Server_CLI/Channels': {
    config: {
      icon: 'forum',
      status: 'done',
      version: 'v0.19.0',
      updated: ['v1.0.8', 'v1.4.9'],
      meta: {
        description: {
          'en-US': 'Group WebSocket sessions into rooms and broadcast to every member across workers.',
          'pt-BR': 'Agrupe sessões WebSocket em salas e faça broadcast para todos os membros entre workers.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Channels'
      }
    }
  },
  '/WPI/WS/WS_Server_CLI/Compression': {
    config: {
      icon: 'compress',
      status: 'done',
      version: 'v0.19.0',
      updated: ['v1.0.0', 'v1.0.8'],
      meta: {
        description: {
          'en-US': 'Negotiate permessage-deflate (RFC 7692) to compress WebSocket messages with built-in zlib.',
          'pt-BR': 'Negocie permessage-deflate (RFC 7692) para comprimir mensagens WebSocket com o zlib embutido.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Compression'
      },
      'pt-BR': {
        title: 'Compressão'
      }
    }
  },
  '/WPI/WS/WS_Server_CLI/Authentication': {
    config: {
      icon: 'shield',
      status: 'done',
      version: 'v0.19.0',
      updated: ['v1.0.0', 'v1.4.9', 'v1.5.0'],
      meta: {
        title: {
          'en-US': 'WebSocket Server Authentication',
          'pt-BR': 'Autenticação no Servidor WebSocket'
        },
        description: {
          'en-US': 'Authenticate the WebSocket handshake by reusing the HTTP Server CLI auth guards.',
          'pt-BR': 'Autentique o handshake WebSocket reaproveitando os guards de autenticação do HTTP Server CLI.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Authentication'
      }
    }
  },
  '/WPI/WS/WS_Server_CLI/Upgrade': {
    config: {
      icon: 'swap_horiz',
      status: 'done',
      version: 'v1.4.9',
      updated: ['v1.6.0'],
      meta: {
        description: {
          'en-US': 'Upgrade an HTTP Server CLI route to WebSocket on the same port — same-origin and identity checks by default, per-endpoint limits, rooms across workers.',
          'pt-BR': 'Faça upgrade de uma rota do HTTP Server CLI para WebSocket na mesma porta — checagens de mesma origem e de identidade por padrão, limites por endpoint, salas entre workers.'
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
      '*': {
        title: 'Upgrade'
      }
    }
  },
  '/WPI/WS/WS_Client_CLI': {
    config: {
      icon: 'cell_tower',
      status: 'done',
      version: 'v0.19.0',
      updated: ['v0.20.0', 'v1.0.0', 'v1.0.8', 'v1.6.0'],
      meta: {
        description: {
          'en-US': 'Talk to a WebSocket endpoint in pure PHP — RFC 6455 masked framing, fragmentation, ping/pong, permessage-deflate and wss://.',
          'pt-BR': 'Converse com um endpoint WebSocket em PHP puro — framing mascarado RFC 6455, fragmentação, ping/pong, permessage-deflate e wss://.'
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
      '*': {
        title: 'WS Client CLI'
      }
    }
  },
  '/WPI/TCP': {
    config: null,
    data: {
      '*': {
        title: 'TCP'
      }
    }
  },
  '/WPI/TCP/TCP_Server_CLI': {
    config: {
      icon: 'dns',
      status: 'done',
      updated: ['v1.6.0'],
      meta: {
        description: {
          'en-US': 'Accept low-level TCP connections with non-blocking sockets, multi-worker runtime and raw package handlers.',
          'pt-BR': 'Aceite conexões TCP de baixo nível com sockets não bloqueantes, runtime multi-worker e handlers raw de pacotes.'
        }
      },
      menu: {
        subheader: '.WPI.TCP',  
        separators: {
          lineBottom: true
        }
      
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'TCP Server CLI'
      }
    }
  },
  '/WPI/TCP/TCP_Client_CLI': {
    config: {
      icon: 'desktop_windows',
      status: 'done',
      updated: ['v1.6.0'],
      meta: {
        description: {
          'en-US': 'Open low-level outbound TCP connections for custom protocols, event loops and raw socket workflows.',
          'pt-BR': 'Abra conexões TCP de saída de baixo nível para protocolos customizados, event loops e fluxos raw de socket.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'TCP Client CLI'
      }
    }
  },
  '/WPI/UDP': {
    config: null,
    data: {
      '*': {
        title: 'UDP'
      }
    }
  },
  '/WPI/UDP/UDP_Server_CLI': {
    config: {
      icon: 'dns',
      status: 'done',
      meta: {
        description: {
          'en-US': 'Accept UDP datagrams with a raw handler API, worker-based execution and terminal-friendly control.',
          'pt-BR': 'Aceite datagramas UDP com uma API raw de handler, execução com workers e controle amigável pelo terminal.'
        }
      },
      menu: {
        separators: {
          lineBottom: true
        },
        subheader: '.WPI.UDP'
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'UDP Server CLI'
      }
    }
  },
  '/WPI/UDP/UDP_Client_CLI': {
    config: {
      icon: 'desktop_windows',
      status: 'done',
      meta: {
        description: {
          'en-US': 'Send UDP datagrams with callback-based client flows, configurable workers and monitor-friendly execution.',
          'pt-BR': 'Envie datagramas UDP com fluxos de cliente baseados em callbacks, workers configuráveis e execução amigável para monitoramento.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'UDP Client CLI'
      }
    }
  },
  '/WPI/DNS': {
    config: null,
    data: {
      '*': {
        title: 'DNS'
      }
    }
  },
  '/WPI/DNS/DNS_Client_CLI': {
    config: {
      icon: 'public',
      status: 'new',
      version: 'v1.4.0',
      updated: ['v1.6.0'],
      meta: {
        description: {
          'en-US': 'Resolve host names and ask DNS for records without stopping a worker: lookups park on the event loop, share one query per name, and only checked answers are used and cached.',
          'pt-BR': 'Resolva nomes de host e peça registros ao DNS sem parar um worker: as buscas estacionam no event loop, compartilham uma consulta por nome, e só respostas conferidas são usadas e cacheadas.'
        }
      },
      menu: {
        subheader: '.WPI.DNS'
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'DNS Client CLI'
      }
    }
  },
  '/WPI/Events': {
    config: null,
    data: {
      '*': {
        title: 'Events'
      }
    }
  },
  '/WPI/Events/Poll': {
    config: {
      icon: 'sensors',
      status: 'done',
      version: 'v1.5.0',
      updated: ['v1.6.0'],
      meta: {
        description: {
          'en-US': 'Native PHP 8.6+ Io\\Poll event loop (epoll/kqueue/poll): automatically selected by TCP, HTTP and WebSocket workers without an FD_SETSIZE descriptor cap.',
          'pt-BR': 'Event loop nativo Io\\Poll no PHP 8.6+ (epoll/kqueue/poll): selecionado automaticamente por workers TCP, HTTP e WebSocket sem teto FD_SETSIZE de descritores.'
        }
      },
      menu: {
        subheader: '.WPI.Events'
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Poll'
      }
    }
  },
  '/WPI/Events/Select': {
    config: {
      icon: 'sensors',
      status: 'done',
      updated: ['v1.3.0', 'v1.5.0'],
      meta: {
        title: {
          'en-US': 'Select Event Loop (WPI)',
          'pt-BR': 'Event Loop Select (WPI)'
        },
        description: {
          'en-US': 'Handle POSIX signals on the worker event loop: handlers run between callbacks, one per signal, restored on release, with failures reported instead of stopping the loop.',
          'pt-BR': 'Trate sinais POSIX no event loop do worker: handlers rodam entre callbacks, um por sinal, restaurados ao liberar, com falhas reportadas em vez de parar o loop.'
        }
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Select'
      }
    }
  },

  // Console (platform)
  '/Console': {
    config: {
      icon: 'terminal',
      status: 'done',
      meta: {
        description: {
          'en-US': 'The opinionated TUI platform over the CLI interface: full-screen apps and terminal games.',
          'pt-BR': 'A plataforma TUI opinativa sobre a interface CLI: apps full-screen e jogos de terminal.'
        }
      },
      menu: {
        header: {
          icon: 'terminal',
          label: 'Console'
        },
        separators: {
          lineBottom: true
        }
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Console'
      }
    }
  },
  '/Console/App': {
    config: {
      icon: 'dashboard',
      status: 'done',
      meta: {
        description: {
          'en-US': 'The TUI application shell: Screens + Router, Keymaps with chords, Statusbar, Toasts, Palette and Tail.',
          'pt-BR': 'O shell de aplicação TUI: Screens + Router, Keymaps com chords, Statusbar, Toasts, Palette e Tail.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Console App'
      }
    }
  },
  '/Console/Game': {
    config: {
      icon: 'sports_esports',
      status: 'done',
      meta: {
        description: {
          'en-US': 'The game shell: fixed-timestep Loop, diff-rendered Canvas, Keyboard held-key heuristics, Scenes, Sprites and the Vector, Zone and Timer helpers.',
          'pt-BR': 'O shell de jogos: Loop de timestep fixo, Canvas com diff, heurísticas de tecla segurada no Keyboard, Scenes, Sprites e os helpers Vector, Zone e Timer.'
        }
      },
      menu: {},
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Console Game'
      }
    }
  },

  // CLI
  '/CLI': {
    config: {
      icon: 'terminal',
      meta: {
        description: {
          'en-US': 'Build command-line apps with Bootgly terminal APIs, commands, scripts and interactive UI components.',
          'pt-BR': 'Crie aplicações de linha de comando com APIs de terminal, comandos, scripts e UI interativa do Bootgly.'
        }
      },
      menu: {
        header: {
          icon: 'terminal',
          label: 'Bootgly CLI'
        },
        separators: {
          lineBottom: true
        }
      },
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Command Line Interface'
      }
    }
  },

  '/CLI/Commands': {
    config: {
      icon: 'keyboard_command_key',
      meta: {
        description: {
          'en-US': 'Define and route Bootgly CLI commands with arguments, options and predictable execution flow.',
          'pt-BR': 'Defina e roteie comandos do Bootgly CLI com argumentos, opções e um fluxo de execução previsível.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Commands'
      }
    }
  },
  '/CLI/MCP': {
    config: {
      icon: 'smart_toy',
      status: 'done',
      version: 'v1.2.0',
      updated: ['v1.3.1', 'v1.4.0'],
      meta: {
        description: {
          'en-US': 'Serve an MCP server over stdio from a command: one JSON-RPC message per line on stdin, answers on stdout, every diagnostic — and whatever a tool prints — on stderr; session and stateless (2026-07-28) clients on the same lines.',
          'pt-BR': 'Sirva um servidor MCP via stdio a partir de um comando: uma mensagem JSON-RPC por linha no stdin, respostas no stdout e todo diagnóstico — e o que um tool imprimir — no stderr; clientes com sessão e stateless (2026-07-28) nas mesmas linhas.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'MCP over stdio'
      },
      'pt-BR': {
        title: 'MCP via stdio'
      }
    }
  },
  '/CLI/MCP/Client': {
    config: {
      icon: 'cable',
      status: 'new',
      version: 'v1.4.0',
      updated: ['v1.6.0'],
      meta: {
        description: {
          'en-US': 'Launch an MCP server as a child process and call its tools over stdio: the argv command, the environment allowlist or inherit, stderr to a Sink and skipped lines to a Reporter, the probe wait, timeouts and the line bound, the child\'s life and shutdown, POSIX only.',
          'pt-BR': 'Inicie um servidor MCP como processo filho e chame as tools dele via stdio: o comando argv, a allowlist de ambiente ou inherit, o stderr para um Sink e as linhas puladas para um Reporter, a espera da sondagem, timeouts e o limite de linha, a vida e o encerramento do filho, só POSIX.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'MCP client over stdio'
      },
      'pt-BR': {
        title: 'Cliente MCP via stdio'
      }
    }
  },
  '/CLI/Scripts': {
    config: {
      icon: 'description',
      meta: {
        description: {
          'en-US': 'Organize reusable CLI scripts and automate project tasks inside the Bootgly runtime.',
          'pt-BR': 'Organize scripts reutilizáveis de CLI e automatize tarefas do projeto dentro do runtime Bootgly.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Scripts'
      }
    }
  },
  '/CLI/Terminal': {
    config: {
      icon: 'terminal',
      meta: {
        description: {
          'en-US': 'Handle terminal input, output and reporting to build interactive command-line experiences.',
          'pt-BR': 'Controle entrada, saída e reporting do terminal para criar experiências interativas em linha de comando.'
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
      '*': {
        title: 'Terminal'
      }
    }
  },

  '/CLI/Terminal/Input': {
    config: {
      icon: 'input',
      meta: {
        description: {
          'en-US': 'Read terminal input in blocking or event-driven modes for interactive Bootgly CLI tools.',
          'pt-BR': 'Leia entrada do terminal em modos bloqueante ou orientado a eventos para ferramentas CLI do Bootgly.'
        }
      },
      menu: {},
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'CLI Terminal Input'
      }
    }
  },
  '/CLI/Terminal/Output': {
    config: {
      icon: 'output',
      meta: {
        description: {
          'en-US': 'Render colored text, cursor moves and paced output for richer terminal interfaces.',
          'pt-BR': 'Renderize texto colorido, movimentos de cursor e saída cadenciada para interfaces de terminal mais ricas.'
        }
      },
      menu: {},
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'CLI Terminal Output'
      }
    }
  },
  '/CLI/Terminal/Reporting': {
    config: {
      icon: 'report',
      meta: {
        description: {
          'en-US': 'Track terminal events and feedback flows that support observability in Bootgly CLI sessions.',
          'pt-BR': 'Acompanhe eventos e fluxos de feedback do terminal que apoiam a observabilidade em sessões CLI do Bootgly.'
        }
      },
      menu: {
        separators: {}
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'CLI Terminal Reporting'
      }
    }
  },
  '/CLI/Terminal/Screen': {
    config: {
      icon: 'fullscreen',
      meta: {
        description: {
          'en-US': 'Control the alternate screen buffer, measure the terminal and watch resizes for full-screen TUIs.',
          'pt-BR': 'Controle o buffer de tela alternativo, meça o terminal e observe resizes para TUIs full-screen.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'CLI Terminal Screen'
      }
    }
  },
  '/CLI/Terminal/Input/Keystrokes': {
    config: {
      icon: 'keyboard',
      meta: {
        description: {
          'en-US': 'Capture key presses and keyboard-driven interactions for responsive terminal controls.',
          'pt-BR': 'Capture pressionamentos de teclas e interações guiadas por teclado para controles responsivos no terminal.'
        }
      },
      menu: {
        subheader: '.CLI.Terminal.Input'
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Keystrokes'
      }
    }
  },
  '/CLI/Terminal/Input/Line': {
    config: {
      icon: 'short_text',
      status: 'done',
      version: 'v0.20.0',
      updated: ['v1.0.0'],
      meta: {
        description: {
          'en-US': 'Drive single-line editing with a pure key/buffer engine — virtual cursor, masking and windowing.',
          'pt-BR': 'Conduza a edição de linha única com um motor puro de teclas/buffer — cursor virtual, máscara e janelamento.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Line'
      }
    }
  },
  '/CLI/Terminal/Input/Lines': {
    config: {
      icon: 'notes',
      status: 'done',
      version: 'v1.0.0',
      meta: {
        description: {
          'en-US': 'Edit multiline text with one Line per row — row splitting, merging and a cursor that walks the whole buffer.',
          'pt-BR': 'Edite texto multilinha com uma Line por linha — divisão, fusão de linhas e um cursor que percorre o buffer inteiro.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Lines'
      }
    }
  },
  '/CLI/Terminal/Input/Mousestrokes': {
    config: {
      icon: 'mouse',
      meta: {
        description: {
          'en-US': 'Interpret mouse actions in the terminal to support selection, clicks and richer CLI UX.',
          'pt-BR': 'Interprete ações do mouse no terminal para suportar seleção, cliques e uma UX de CLI mais rica.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Mousestrokes'
      }
    }
  },
  '/CLI/Terminal/Output/Cursor': {
    config: {
      icon: 'keyboard_tab',
      meta: {
        description: {
          'en-US': 'Move, hide and style the terminal cursor to orchestrate dynamic CLI layouts.',
          'pt-BR': 'Mova, oculte e estilize o cursor do terminal para orquestrar layouts dinâmicos de CLI.'
        }
      },
      menu: {
        subheader: '.CLI.Terminal.Output'
      },
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Cursor'
      }
    }
  },
  '/CLI/Terminal/Output/Region': {
    config: {
      icon: 'vertical_split',
      status: 'done',
      version: 'v1.0.0',
      meta: {
        description: {
          'en-US': 'Nest a component output inside a host area — a painted gutter on every row, no component changes.',
          'pt-BR': 'Aninhe a saída de um componente dentro de uma área hospedeira — gutter pintado em cada linha, sem mudar o componente.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Region'
      }
    }
  },
  '/CLI/Terminal/Output/Text': {
    config: {
      icon: 'text_fields',
      meta: {
        title: {
          'en-US': 'Terminal Output Text (CLI)',
          'pt-BR': 'Texto de Saída do Terminal (CLI)'
        },
        description: {
          'en-US': 'Write styled text, clear lines and control output pacing in Bootgly terminal views.',
          'pt-BR': 'Escreva texto estilizado, limpe linhas e controle o ritmo da saída nas views de terminal do Bootgly.'
        }
      },
      menu: {},
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Text'
      }
    }
  },
  '/CLI/Terminal/Output/Viewport': {
    config: {
      icon: 'wysiwyg',
      meta: {
        description: {
          'en-US': 'Work with terminal viewport space to align, refresh and compose screen-based interfaces.',
          'pt-BR': 'Trabalhe o espaço visível do terminal para alinhar, atualizar e compor interfaces baseadas em tela.'
        }
      },
      menu: {},
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Viewport'
      }
    }
  },
  '/CLI/Terminal/Output/Window': {
    config: {
      icon: 'web_asset',
      status: 'done',
      version: 'v0.20.0',
      updated: ['v1.0.0'],
      meta: {
        description: {
          'en-US': 'Compute the visible slice of scrollable lists — slide a window to follow the aimed row.',
          'pt-BR': 'Compute a fatia visível de listas roláveis — deslize uma janela para seguir a linha mirada.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Window'
      }
    }
  },
  '/CLI/Terminal/Reporting/Mouse': {
    config: {
      icon: 'mouse',
      meta: {
        description: {
          'en-US': 'Report mouse events from the terminal so Bootgly components can react in real time.',
          'pt-BR': 'Reporte eventos de mouse do terminal para que componentes Bootgly reajam em tempo real.'
        }
      },
      menu: {
        subheader: '.CLI.Terminal.Reporting',
        separators: {
          lineBottom: true
        }
      },
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Mouse'
      }
    }
  },

  '/CLI/UI/Atoms': {
    config: null,
    data: {
      '*': {
        title: 'CLI UI Atoms'
      }
    }
  },
  '/CLI/UI/Atoms/Button': {
    config: {
      icon: 'smart_button',
      status: 'done',
      version: 'v1.0.0',
      meta: {
        description: {
          'en-US': 'A pressable one-row pill — icon/emoji + label, hover background paint and a generic Closure press Action.',
          'pt-BR': 'Uma pill pressionável de uma linha — ícone/emoji + label, background no hover e uma Action de press genérica via Closure.'
        }
      },
      menu: {
        subheader: '.CLI.UI.Atoms'
      },
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Button'
      }
    }
  },
  '/CLI/UI/Atoms/Differ': {
    config: {
      icon: 'difference',
      status: 'done',
      version: 'v1.0.0',
      meta: {
        description: {
          'en-US': 'Diff two texts in the terminal — unified hunks or side-by-side columns with line numbers and word highlight.',
          'pt-BR': 'Diff de dois textos no terminal — hunks unified ou colunas side-by-side com números de linha e destaque por palavra.'
        }
      },
      menu: {},
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Differ'
      }
    }
  },
  '/CLI/UI/Atoms/Dumper': {
    config: {
      icon: 'data_object',
      status: 'done',
      version: 'v1.0.0',
      updated: ['v1.4.0'],
      meta: {
        description: {
          'en-US': 'Dump any PHP value as colorized, structured terminal output — visibility sigils, cycles, caps and themes.',
          'pt-BR': 'Dump de qualquer valor PHP como saída estruturada e colorizada no terminal — sigilos de visibilidade, ciclos, caps e temas.'
        }
      },
      menu: {},
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Dumper'
      }
    }
  },
  '/CLI/UI/Atoms/Figlet': {
    config: {
      icon: 'title',
      status: 'done',
      version: 'v1.0.0',
      meta: {
        description: {
          'en-US': 'Large block-drawing text — banners, versions, scores — with named figlet fonts (A-Z and 0-9 builtin).',
          'pt-BR': 'Texto grande em block-drawing — banners, versões, scores — com fontes figlet nomeadas (A-Z e 0-9 builtin).'
        }
      },
      menu: {},
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Figlet'
      }
    }
  },
  '/CLI/UI/Atoms/Highlighter': {
    config: {
      icon: 'code',
      status: 'done',
      version: 'v1.0.0',
      meta: {
        description: {
          'en-US': 'Colorize PHP source in the terminal via the native tokenizer — gutter, marked line and excerpt window.',
          'pt-BR': 'Colorize código PHP no terminal via tokenizer nativo — gutter, linha marcada e janela de excerpt.'
        }
      },
      menu: {},
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Highlighter'
      }
    }
  },
  '/CLI/UI/Atoms/Scrollbar': {
    config: {
      icon: 'unfold_more',
      status: 'done',
      version: 'v1.0.0',
      meta: {
        description: {
          'en-US': 'The vertical bar strip — a thumb over a track derived from total/height/first; the bar behind Scrollarea and Listbox.',
          'pt-BR': 'A barra vertical — um thumb sobre um trilho derivado de total/height/first; a barra por trás do Scrollarea e do Listbox.'
        }
      },
      menu: {},
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Scrollbar'
      }
    }
  },
  '/CLI/UI/Atoms/Statusbar': {
    config: {
      icon: 'call_to_action',
      status: 'done',
      version: 'v1.0.0',
      meta: {
        description: {
          'en-US': 'Single-row status bar — left segments, right-aligned hints, styled background; the Console App status row.',
          'pt-BR': 'Barra de status de linha única — segmentos à esquerda, hints alinhados à direita, fundo estilizado; a status row do Console App.'
        }
      },
      menu: {},
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Statusbar'
      }
    }
  },
  '/CLI/UI/Atoms/Text': {
    config: {
      icon: 'animation',
      status: 'done',
      version: 'v0.20.0',
      updated: ['v1.0.0'],
      meta: {
        title: {
          'en-US': 'Text Atom (CLI UI)',
          'pt-BR': 'Átomo Text (CLI UI)'
        },
        description: {
          'en-US': 'Animate terminal text: typewriter, fade-in and a shimmering color wave.',
          'pt-BR': 'Anime texto no terminal: typewriter, fade-in e uma onda de cor shimmer.'
        }
      },
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Text'
      }
    }
  },
  '/CLI/UI/Base': {
    config: null,
    data: {
      '*': {
        title: 'CLI UI Base'
      }
    }
  },
  '/CLI/UI/Base/Fieldset': {
    config: {
      icon: 'crop_square',
      meta: {
        description: {
          'en-US': 'Box markup content in bordered, titled frames — the layout block behind help tables and dashboards.',
          'pt-BR': 'Encaixote conteúdo com markup em molduras com borda e título — o bloco de layout por trás de tabelas de ajuda e dashboards.'
        }
      },
      menu: {
        subheader: '.CLI.UI.Base'
      },
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Fieldset'
      }
    }
  },
  '/CLI/UI/Base/Flyout': {
    config: {
      icon: 'expand_more',
      status: 'done',
      version: 'v1.0.0',
      meta: {
        description: {
          'en-US': 'The generic anchored overlay — a bordered block a host opens against its own position: context menus, panels, bottom sheets.',
          'pt-BR': 'O overlay genérico ancorado — um bloco com borda que um host abre em relação à própria posição: menus de contexto, painéis, bottom sheets.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Flyout'
      }
    }
  },
  '/CLI/UI/Base/Frame': {
    config: {
      icon: 'picture_in_picture',
      status: 'done',
      version: 'v1.0.0',
      meta: {
        description: {
          'en-US': 'Paint bordered boxes with isolated, individual Outputs — host any component inside.',
          'pt-BR': 'Pinte caixas com bordas e Outputs isolados e individuais — hospede qualquer componente dentro.'
        }
      },
      menu: {},
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Frame'
      }
    }
  },
  '/CLI/UI/Base/Listbox': {
    config: {
      icon: 'list',
      status: 'done',
      version: 'v1.0.0',
      meta: {
        description: {
          'en-US': 'The windowed, aimed option list — completions and command menus with query accent, details, scrollbar and circular navigation.',
          'pt-BR': 'A lista de opções janelada e mirada — completions e menus de comandos com accent de busca, detalhes, scrollbar e navegação circular.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Listbox'
      }
    }
  },
  '/CLI/UI/Base/Separator': {
    config: {
      icon: 'horizontal_rule',
      status: 'new',
      version: 'v1.4.0',
      meta: {
        description: {
          'en-US': 'Full-width horizontal lines with an optional title — left, centered or right, cropped to fit, never wrapped.',
          'pt-BR': 'Linhas horizontais de largura total com título opcional — à esquerda, ao centro ou à direita, cortado para caber, nunca quebrado.'
        }
      },
      menu: {},
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Separator'
      }
    }
  },
  '/CLI/UI/Base/Tabs': {
    config: {
      icon: 'tab',
      status: 'done',
      version: 'v1.0.0',
      meta: {
        description: {
          'en-US': 'Multiplex labeled frames over one rectangle — the bar rides the active border, btop-style.',
          'pt-BR': 'Multiplexe frames rotulados em um retângulo — a barra vive na borda ativa, estilo btop.'
        }
      },
      menu: {},
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Tabs'
      }
    }
  },
  '/CLI/UI/Components': {
    config: null,
    data: {
      '*': {
        title: 'CLI UI Components'
      }
    }
  },
  '/CLI/UI/Components/Alert': {
    config: {
      icon: 'notification_important',
      meta: {
        description: {
          'en-US': 'Surface success, failure and attention states with styled CLI alerts.',
          'pt-BR': 'Exiba estados de sucesso, falha e atenção com alertas de CLI estilizados.'
        }
      },
      menu: {
        subheader: '.CLI.UI.Components'
      },
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Alert'
      }
    }
  },
  '/CLI/UI/Components/Charts': {
    config: {
      icon: 'bar_chart',
      status: 'done',
      version: 'v0.20.0',
      updated: ['v1.0.0'],
      meta: {
        description: {
          'en-US': 'Plot gradient-colored sparklines, bars, meters and live braille graphs in the terminal.',
          'pt-BR': 'Plote sparklines com gradiente, barras, meters e graphs braille ao vivo no terminal.'
        }
      },
      menu: {},
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Charts'
      }
    }
  },
  '/CLI/UI/Components/Grid': {
    config: {
      icon: 'grid_view',
      status: 'done',
      version: 'v1.0.0',
      meta: {
        description: {
          'en-US': 'Lay frames out on weighted tracks — btop-like dashboards with gap and resize reflow.',
          'pt-BR': 'Distribua frames em trilhas com pesos — dashboards estilo btop com gap e reflow no resize.'
        }
      },
      menu: {},
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Grid'
      }
    }
  },
  '/CLI/UI/Components/Heatmap': {
    config: {
      icon: 'grid_on',
      status: 'done',
      version: 'v1.0.0',
      meta: {
        description: {
          'en-US': 'Dense grids of state-colored cells with corner labels — the assertions grid of the test heatmap view.',
          'pt-BR': 'Grades densas de células coloridas por estado com labels de canto — a grade de assertions da view heatmap dos testes.'
        }
      },
      menu: {},
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Heatmap'
      }
    }
  },
  '/CLI/UI/Components/Logs': {
    config: {
      icon: 'subject',
      meta: {
        description: {
          'en-US': 'Tail and filter structured logs live in the terminal — the Monitor-mode viewer.',
          'pt-BR': 'Acompanhe e filtre logs estruturados ao vivo no terminal — o viewer do modo Monitor.'
        }
      },
      menu: {},
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Logs'
      }
    }
  },
  '/CLI/UI/Components/Markdown': {
    config: {
      icon: 'article',
      status: 'done',
      version: 'v1.0.0',
      updated: ['v1.0.12'],
      meta: {
        description: {
          'en-US': 'Render markdown in the terminal — headings, lists, tables, quotes and fenced code, styled with raw SGR.',
          'pt-BR': 'Renderize markdown no terminal — headings, listas, tabelas, quotes e código cercado, estilizados com SGR raw.'
        }
      },
      menu: {},
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Markdown'
      }
    }
  },
  '/CLI/UI/Components/Progress': {
    config: {
      icon: 'downloading',
      meta: {
        description: {
          'en-US': 'Show live progress, ETA and rates for long-running CLI work.',
          'pt-BR': 'Mostre progresso em tempo real, ETA e taxas para trabalhos longos em CLI.'
        }
      },
      menu: {},
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Progress'
      }
    }
  },
  '/CLI/UI/Components/Scrollarea': {
    config: {
      icon: 'swap_vert',
      status: 'done',
      version: 'v0.20.0',
      updated: ['v1.0.0'],
      meta: {
        description: {
          'en-US': 'Buffer content into a fixed screen band with its own scrollbar and scrolling.',
          'pt-BR': 'Armazene conteúdo em uma banda fixa da tela com scrollbar e rolagem próprias.'
        }
      },
      menu: {},
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Scrollarea'
      }
    }
  },
  '/CLI/UI/Components/Select': {
    config: {
      icon: 'checklist',
      status: 'done',
      version: 'v1.0.0',
      meta: {
        title: {
          'en-US': 'Select Component (CLI UI)',
          'pt-BR': 'Componente Select (CLI UI)'
        },
        description: {
          'en-US': 'Pick one or many options from a windowed, filterable terminal list.',
          'pt-BR': 'Escolha uma ou várias opções em uma lista de terminal janelada e filtrável.'
        }
      },
      menu: {},
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Select'
      }
    }
  },
  '/CLI/UI/Components/Spinner': {
    config: {
      icon: 'autorenew',
      status: 'done',
      version: 'v0.20.0',
      updated: ['v1.0.0'],
      meta: {
        description: {
          'en-US': 'Animate an indeterminate activity indicator while your CLI code works.',
          'pt-BR': 'Anime um indicador de atividade indeterminada enquanto seu código de CLI trabalha.'
        }
      },
      menu: {},
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Spinner'
      }
    }
  },
  '/CLI/UI/Components/Table': {
    config: {
      icon: 'table_chart',
      meta: {
        description: {
          'en-US': 'Present structured datasets in readable terminal tables.',
          'pt-BR': 'Apresente conjuntos de dados estruturados em tabelas legíveis no terminal.'
        }
      },
      menu: {},
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Table'
      }
    }
  },
  '/CLI/UI/Components/Textarea': {
    config: {
      icon: 'edit_note',
      status: 'done',
      version: 'v0.20.0',
      updated: ['v1.0.0'],
      meta: {
        description: {
          'en-US': 'Edit multiline text in the terminal — Enter breaks lines, Ctrl+D submits.',
          'pt-BR': 'Edite texto multilinha no terminal — Enter quebra linhas, Ctrl+D submete.'
        }
      },
      menu: {},
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Textarea'
      }
    }
  },
  '/CLI/UI/Components/Textbox': {
    config: {
      icon: 'text_fields',
      status: 'done',
      version: 'v1.0.0',
      updated: ['v1.1.0'],
      meta: {
        description: {
          'en-US': 'The single-line text input — validated answers, secret input, autocompletion and search in one component.',
          'pt-BR': 'A entrada de texto de linha única — respostas validadas, entrada secreta, autocompletar e busca num só componente.'
        }
      },
      menu: {},
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Textbox'
      }
    }
  },
  '/CLI/UI/Components/Timeline': {
    config: {
      icon: 'timeline',
      status: 'done',
      version: 'v0.20.0',
      updated: ['v1.0.0'],
      meta: {
        description: {
          'en-US': 'Guide multi-step CLI flows with per-step state: pending, active, done or failed.',
          'pt-BR': 'Guie fluxos de CLI multi-etapas com estado por etapa: pending, active, done ou failed.'
        }
      },
      menu: {},
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Timeline'
      }
    }
  },
  '/CLI/UI/Components/Timer': {
    config: {
      icon: 'timer',
      status: 'done',
      version: 'v0.20.0',
      meta: {
        description: {
          'en-US': 'Run countdowns with wall-clock precision and a one-shot completion callback.',
          'pt-BR': 'Rode contagens regressivas com precisão de relógio de parede e callback de conclusão one-shot.'
        }
      },
      menu: {},
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Timer'
      }
    }
  },
  '/CLI/UI/Components/Tree': {
    config: {
      icon: 'account_tree',
      status: 'done',
      version: 'v1.0.0',
      updated: ['v1.0.12'],
      meta: {
        description: {
          'en-US': 'Hierarchical view with expand/collapse, lazy children, programmable Enter actions and an interactive picker.',
          'pt-BR': 'Visão hierárquica com expandir/recolher, filhos lazy, ações programáveis no Enter e um seletor interativo.'
        }
      },
      menu: {},
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Tree'
      }
    }
  },
  '/CLI/UX': {
    config: null,
    data: {
      '*': {
        title: 'CLI UX'
      }
    }
  },
  '/CLI/UX/Components': {
    config: null,
    data: {
      '*': {
        title: 'CLI UX Components'
      }
    }
  },
  '/CLI/UX/Components/Dialog': {
    config: {
      icon: 'picture_in_picture',
      status: 'done',
      version: 'v1.0.0',
      meta: {
        description: {
          'en-US': 'Modal box over the running interface — covered components repaint on close; confirm/alert/prompt variants.',
          'pt-BR': 'Caixa modal sobre a interface em execução — componentes cobertos repintam ao fechar; variantes confirm/alert/prompt.'
        }
      },
      menu: {
        subheader: '.CLI.UX.Components'
      },
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Dialog'
      }
    }
  },
  '/CLI/UX/Components/Filepicker': {
    config: {
      icon: 'folder_open',
      status: 'done',
      version: 'v1.0.0',
      meta: {
        description: {
          'en-US': 'Filesystem picker — a Tree preconfigured for the filesystem: lazy directory scans, icons, extension filtering.',
          'pt-BR': 'Seletor de sistema de arquivos — um Tree pré-configurado para o filesystem: varreduras lazy, ícones, filtro de extensões.'
        }
      },
      menu: {},
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Filepicker'
      }
    }
  },
  '/CLI/UX/Components/Form': {
    config: {
      icon: 'dynamic_form',
      status: 'done',
      version: 'v0.20.0',
      updated: ['v1.0.0'],
      meta: {
        description: {
          'en-US': 'Ask a declarative list of fields sequentially, with revert and a summary + confirm loop.',
          'pt-BR': 'Pergunte uma lista declarativa de campos sequencialmente, com revert e um loop de resumo + confirmação.'
        }
      },
      menu: {},
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Form'
      }
    }
  },
  '/CLI/UX/Components/Prompt': {
    config: {
      icon: 'terminal',
      status: 'done',
      version: 'v0.20.0',
      updated: ['v1.0.0'],
      meta: {
        description: {
          'en-US': 'Fix the input line at the bottom while buffered content scrolls above — REPL-style.',
          'pt-BR': 'Fixe a linha de entrada no rodapé enquanto o conteúdo bufferizado rola acima — estilo REPL.'
        }
      },
      menu: {},
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Prompt'
      }
    }
  },
  '/CLI/UX/Components/Toasts': {
    config: {
      icon: 'notifications',
      status: 'done',
      version: 'v1.0.0',
      meta: {
        description: {
          'en-US': 'Transient corner notifications — tick-driven stack of auto-sized boxes with severity, ttl and covered-component restore.',
          'pt-BR': 'Notificações transientes de canto — pilha tick-driven de caixas auto-dimensionadas com severidade, ttl e restauração dos componentes cobertos.'
        }
      },
      menu: {},
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Toasts'
      }
    }
  },
  '/CLI/UX/Components/Wizard': {
    config: {
      icon: 'checklist',
      status: 'done',
      version: 'v1.0.0',
      meta: {
        description: {
          'en-US': 'Declarative multi-step flows on the Timeline spine — fixed frame, any component per step, dynamic branches.',
          'pt-BR': 'Fluxos multi-etapas declarativos sobre a espinha do Timeline — frame fixo, qualquer componente por step, ramificações dinâmicas.'
        }
      },
      menu: {},
      subpages: {
        showcase: true
      }
    },
    data: {
      '*': {
        title: 'Wizard'
      }
    }
  },

  // API
  '/API': {
    config: {
      icon: 'api',
      status: 'done',
      version: 'v0.0.1',
      updated: ['v1.1.0'],
      meta: {
        description: {
          'en-US': 'The application layer of Bootgly: projects, configuration, the environment, transport-independent security primitives and the RPC protocols — a JSON-RPC 2.0 dispatcher and an MCP server core.',
          'pt-BR': 'A camada de aplicação do Bootgly: projetos, configuração, o ambiente, primitivas de segurança independentes de transporte e os protocolos RPC — um dispatcher JSON-RPC 2.0 e um núcleo de servidor MCP.'
        }
      },
      menu: {
        header: {
          icon: 'api',
          label: 'Bootgly API'
        },
        separators: {
          lineBottom: true
        }
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Application Programming Interface'
      }
    }
  },
  '/API/RPC': {
    config: null,
    data: {
      '*': {
        title: 'RPC'
      }
    }
  },
  '/API/RPC/GRPC': {
    config: {
      icon: 'hub',
      status: 'done',
      version: 'v1.7.0',
      meta: {
        description: {
          'en-US': 'Transport-independent gRPC over HTTP/2 protocol core: 17 status codes and grpc-message encoding, ASCII and -bin Metadata, grpc-timeout, 5-byte LPM Wire framing with bounded gzip, Service/Method descriptors, and grpc.health.v1.Health.',
          'pt-BR': 'Núcleo de protocolo gRPC sobre HTTP/2 independente de transporte: 17 códigos de status e codificação grpc-message, Metadata ASCII e -bin, grpc-timeout, enquadramento LPM de 5 bytes com gzip limitado, descritores Service/Method e grpc.health.v1.Health.'
        }
      },
      menu: {
        subheader: '.API.RPC'
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'gRPC'
      }
    }
  },
  '/API/RPC/JSON': {
    config: {
      icon: 'swap_horiz',
      status: 'done',
      version: 'v1.1.0',
      updated: ['v1.6.0'],
      meta: {
        description: {
          'en-US': 'A transport-independent JSON-RPC 2.0 dispatcher: methods by name, single requests, batches and notifications, designed errors with Fault, hidden internal errors with a Reporter, the batch limit and an HTTP route recipe.',
          'pt-BR': 'Um dispatcher JSON-RPC 2.0 independente de transporte: métodos por nome, requisições únicas, batches e notificações, erros planejados com Fault, erros internos escondidos com um Reporter, o limite de batch e uma receita de rota HTTP.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'JSON-RPC'
      }
    }
  },
  '/API/RPC/MCP': {
    config: {
      icon: 'smart_toy',
      status: 'done',
      version: 'v1.1.0',
      updated: ['v1.2.0', 'v1.4.0'],
      meta: {
        description: {
          'en-US': 'The Model Context Protocol server core over JSON-RPC: revision negotiation, the opt-in stateless revision 2026-07-28 with server/discover and cache hints, tools, resources and prompts from your closures, protocol extensions with the ready-made Agent Skills server and a Tasks recipe, the Initializer for the session, the empty-result rule, and its HTTP and stdio transports.',
          'pt-BR': 'O núcleo de servidor do Model Context Protocol sobre JSON-RPC: negociação de revisão, a revisão stateless 2026-07-28 opt-in com server/discover e dicas de cache, tools, resources e prompts a partir das suas closures, extensões do protocolo com o servidor de Agent Skills pronto e uma receita de Tasks, o Initializer para a sessão, a regra do resultado vazio e seus transportes HTTP e stdio.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'MCP server'
      },
      'pt-BR': {
        title: 'Servidor MCP'
      }
    }
  },
  '/API/RPC/MCP_Client': {
    config: {
      icon: 'cable',
      status: 'new',
      version: 'v1.4.0',
      updated: ['v1.6.0'],
      meta: {
        description: {
          'en-US': 'Call the tools of another MCP server from your application: Streamable HTTP from a command or inside defer(), stdio for a server you launch, both protocol eras with the probe and its per-worker cache, a token hook for your OAuth, Rejection and Failure, and what the minimal client leaves out.',
          'pt-BR': 'Chame as tools de outro servidor MCP a partir da sua aplicação: Streamable HTTP de um comando ou dentro de defer(), stdio para um servidor que você inicia, as duas eras do protocolo com a sondagem e o cache dela por worker, um hook de token para o seu OAuth, Rejection e Failure, e o que o cliente mínimo deixa de fora.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'MCP client'
      },
      'pt-BR': {
        title: 'Cliente MCP'
      }
    }
  },
  '/API/Security': {
    config: null,
    data: {
      '*': {
        title: 'Security'
      }
    }
  },
  '/API/Security/OAuth': {
    config: {
      icon: 'key',
      status: 'new',
      version: 'v1.5.0',
      updated: ['v1.6.0'],
      meta: {
        description: {
          'en-US': 'Transport-independent OAuth 2.1 client for API and MCP authorization: discovery from 401 (RFC 9728, RFC 8414), dynamic client registration (RFC 7591), authorization code with mandatory PKCE S256, RFC 8707 resource indicators, RFC 9207 iss checks, refresh, 403 step-up, external token store contract, and MCP_Client_CLI token hook integration.',
          'pt-BR': 'Cliente OAuth 2.1 independente de transporte para autorização de API e MCP: descoberta a partir de 401 (RFC 9728, RFC 8414), registro dinâmico de cliente (RFC 7591), authorization code com PKCE S256 obrigatório, indicadores de recurso RFC 8707, verificação de iss RFC 9207, refresh, step-up em 403, contrato externo de store de tokens e integração com o hook de token do MCP_Client_CLI.'
        }
      },
      menu: {
        subheader: '.API.Security'
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'OAuth 2.1 client'
      },
      'pt-BR': {
        title: 'Cliente OAuth 2.1'
      }
    }
  },

  // ADI
  '/ADI': {
    config: {
      icon: 'data_array',
      status: 'done',
      version: 'v0.0.1',
      updated: ['v0.16.0', 'v1.0.12', 'v1.1.0', 'v1.2.0'],
      meta: {
        description: {
          'en-US': 'Store and check data in Bootgly: the SQL and KV (Redis) databases, connection pooling, Query and Schema Builders, migrations, seeders and the ORM Data Mapper, the in-memory Table dataset, and Validation with its built-in rules.',
          'pt-BR': 'Guarde e confira dados no Bootgly: bancos SQL e KV (Redis), pool de conexões, Query e Schema Builders, migrations, seeders e o ORM Data Mapper, o dataset Table em memória e a Validação com as suas regras built-in.'
        }
      },
      menu: {
        header: {
          icon: 'data_array',
          label: 'Bootgly ADI'
        },
        separators: {
          lineBottom: true
        }
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Abstract Data Interface'
      }
    }
  },
  '/ADI/Casters': {
    config: {
      icon: 'swap_horiz',
      status: 'done',
      version: 'v1.2.0',
      meta: {
        description: {
          'en-US': 'Convert one value to int, float, bool, string or DateTimeImmutable: the Strict mode for input a person wrote, the Loose mode for values a driver produced, what each type accepts, and refusals that never echo the value.',
          'pt-BR': 'Converta um valor para int, float, bool, string ou DateTimeImmutable: o modo Strict para entrada escrita por uma pessoa, o modo Loose para valores que um driver produziu, o que cada tipo aceita, e recusas que nunca ecoam o valor.'
        }
      },
      menu: {
        subheader: '.ADI.Casters'
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Casters'
      }
    }
  },
  '/ADI/Database': {
    config: {
      icon: 'hub',
      status: 'done',
      version: 'v0.16.0',
      updated: ['v0.22.0', 'v1.0.0', 'v1.0.4', 'v1.0.5', 'v1.0.11', 'v1.0.12', 'v1.0.13', 'v1.6.0'],
      meta: {
        description: {
          'en-US': 'The transport-agnostic DBAL core both facades extend: connection config, the connection pool, how an operation runs and fails, Operation states and Result fields.',
          'pt-BR': 'O núcleo do DBAL, agnóstico de transporte, que as duas fachadas estendem: config de conexão, o pool de conexões, como uma operação roda e falha, os estados da Operation e os campos do Result.'
        }
      },
      menu: {
        subheader: '.ADI.Database'
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'DBAL core'
      },
      'pt-BR': {
        title: 'Núcleo do DBAL'
      }
    }
  },
  '/ADI/Database/Config': {
    config: {
      icon: 'settings',
      status: 'done',
      version: 'v0.16.0',
      updated: ['v1.0.12', 'v1.0.13', 'v1.1.0', 'v1.2.0'],
      meta: {
        description: {
          'en-US': 'Connection config for every database driver: keys and defaults, driver names, the operation timeout, pool size, TLS (secure) rules and the configuration errors.',
          'pt-BR': 'Config de conexão de todo driver de banco: chaves e padrões, nomes de driver, o timeout das operações, o tamanho do pool, as regras de TLS (secure) e os erros de configuração.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Database configuration'
      },
      'pt-BR': {
        title: 'Configuração do banco'
      }
    }
  },
  '/ADI/Database/Pool': {
    config: {
      icon: 'device_hub',
      status: 'done',
      version: 'v0.16.0',
      updated: ['v1.0.12', 'v1.0.13', 'v1.6.0'],
      meta: {
        description: {
          'en-US': 'The database connection pool: sizing and co-location, synchronous waits, deadlines, cancellation, withdrawn work and session reset, and replica health.',
          'pt-BR': 'O pool de conexões do banco: dimensionamento e co-localização, esperas síncronas, prazos, cancelamento, trabalho retirado e reset de sessão, e saúde das réplicas.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Connection pool'
      },
      'pt-BR': {
        title: 'Pool de conexões'
      }
    }
  },
  '/ADI/Databases': {
    config: {
      icon: 'category',
      status: 'done',
      version: 'v0.16.0',
      updated: ['v1.0.12', 'v1.0.13'],
      meta: {
        description: {
          'en-US': 'Database paradigm facades: SQL for relational databases and KV for Redis commands, where to open each one, and the Databases registry that creates a facade by name.',
          'pt-BR': 'As fachadas de paradigma de banco: SQL para bancos relacionais e KV para comandos Redis, onde abrir cada uma e o registry Databases, que cria uma fachada pelo nome.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Databases'
      },
      'pt-BR': {
        title: 'Bancos de dados'
      }
    }
  },

  '/ADI/Databases/SQL': {
    config: {
      icon: 'dataset',
      status: 'done',
      version: 'v0.16.0',
      updated: ['v1.0.12', 'v1.0.13', 'v1.1.0', 'v1.3.0', 'v1.6.0', 'v1.7.0'],
      meta: {
        description: {
          'en-US': 'The SQL facade: open a database, its SQL config keys, run and await queries, read the outcome, read-after-write routing, builders, transactions and repositories, events and errors.',
          'pt-BR': 'A fachada SQL: abrir um banco, as chaves de config SQL, executar e aguardar queries, ler o resultado, roteamento read-after-write, builders, transações e repositórios, eventos e erros.'
        }
      },
      menu: {
        subheader: '.ADI.Databases.SQL'
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'SQL database'
      },
      'pt-BR': {
        title: 'Banco SQL'
      }
    }
  },
  '/ADI/Databases/SQL/Drivers': {
    config: {
      icon: 'cable',
      status: 'done',
      version: 'v0.16.0',
      updated: ['v0.22.0', 'v1.0.0', 'v1.0.11', 'v1.0.12', 'v1.0.13', 'v1.6.0'],
      meta: {
        description: {
          'en-US': 'Native SQL wire drivers: PostgreSQL, MySQL/MariaDB and SQLite — selection, capabilities, result differences, error codes, limits and pool notes.',
          'pt-BR': 'Wire drivers SQL nativos: PostgreSQL, MySQL/MariaDB e SQLite — seleção, capacidades, diferenças no resultado, códigos de erro, limites e notas de pool.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Drivers'
      },
      'pt-BR': {
        title: 'Drivers'
      }
    }
  },
  '/ADI/Databases/SQL/Drivers/PostgreSQL': {
    config: {
      icon: 'dns',
      status: 'done',
      version: 'v0.16.0',
      updated: ['v0.22.0', 'v1.0.0', 'v1.0.3', 'v1.0.10', 'v1.0.11', 'v1.0.12', 'v1.0.13', 'v1.1.0'],
      meta: {
        description: {
          'en-US': 'Native PostgreSQL Protocol 3.0 driver: SCRAM authentication, TLS, extended protocol and pipelining.',
          'pt-BR': 'Driver nativo do PostgreSQL Protocol 3.0: autenticação SCRAM, TLS, protocolo estendido e pipelining.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'PostgreSQL'
      },
      'pt-BR': {
        title: 'PostgreSQL'
      }
    }
  },
  '/ADI/Databases/SQL/Drivers/MySQL': {
    config: {
      icon: 'bolt',
      status: 'done',
      version: 'v0.22.0',
      updated: ['v1.0.0', 'v1.0.3', 'v1.0.11', 'v1.0.12', 'v1.0.13', 'v1.6.0'],
      meta: {
        description: {
          'en-US': 'Native MySQL/MariaDB driver: caching_sha2 authentication, TLS, binary prepared statements and KILL QUERY.',
          'pt-BR': 'Driver nativo MySQL/MariaDB: autenticação caching_sha2, TLS, prepared statements binários e KILL QUERY.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'MySQL'
      },
      'pt-BR': {
        title: 'MySQL'
      }
    }
  },
  '/ADI/Databases/SQL/Drivers/SQLite': {
    config: {
      icon: 'sd_storage',
      status: 'done',
      version: 'v0.22.0',
      updated: ['v1.0.0', 'v1.0.12', 'v1.0.13'],
      meta: {
        description: {
          'en-US': 'Native SQLite driver over ext-sqlite3: zero-setup file and :memory: databases for tests and prototypes.',
          'pt-BR': 'Driver nativo SQLite sobre ext-sqlite3: bancos em arquivo e :memory: sem setup para testes e protótipos.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'SQLite'
      },
      'pt-BR': {
        title: 'SQLite'
      }
    }
  },
  '/ADI/Databases/SQL/Drivers/Types': {
    config: {
      icon: 'data_object',
      status: 'done',
      version: 'v0.22.0',
      updated: ['v1.0.12', 'v1.0.13', 'v1.6.0'],
      meta: {
        description: {
          'en-US': 'How PostgreSQL, MySQL and SQLite bind PHP parameters and return column types, side by side, and what to normalize in PHP for portable code.',
          'pt-BR': 'Como PostgreSQL, MySQL e SQLite vinculam parâmetros PHP e devolvem tipos de coluna, lado a lado, e o que normalizar no PHP para código portável.'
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
        title: 'Type mapping'
      },
      'pt-BR': {
        title: 'Mapeamento de tipos'
      }
    }
  },
  '/ADI/Databases/SQL/Transaction': {
    config: {
      icon: 'sync_alt',
      status: 'done',
      version: 'v0.16.0',
      updated: ['v1.0.0', 'v1.0.5', 'v1.0.11', 'v1.0.12', 'v1.0.13', 'v1.3.0', 'v1.6.0'],
      meta: {
        description: {
          'en-US': 'SQL transactions on one pinned pooled connection: commit, rollback and abort, savepoints, refusals, repositories inside a transaction, read-after-write marks and lifecycle events.',
          'pt-BR': 'Transações SQL em uma conexão fixada do pool: commit, rollback e abort, savepoints, recusas, repositórios dentro de uma transação, marcas de read-after-write e eventos do ciclo de vida.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Transactions'
      },
      'pt-BR': {
        title: 'Transações'
      }
    }
  },
  '/ADI/Databases/SQL/Builder': {
    config: {
      icon: 'storage',
      status: 'done',
      version: 'v0.16.0',
      updated: ['v1.0.4', 'v1.0.12', 'v1.6.0'],
      meta: {
        description: {
          'en-US': 'Build parameterized SELECT, INSERT, UPDATE and DELETE statements through the SQL Query Builder.',
          'pt-BR': 'Monte SELECT, INSERT, UPDATE e DELETE parametrizados com o Query Builder SQL.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Query Builder'
      },
      'pt-BR': {
        title: 'Query Builder'
      }
    }
  },
  '/ADI/Databases/SQL/Builder/Reading': {
    config: {
      icon: 'search',
      status: 'done',
      version: 'v0.16.0',
      updated: ['v1.0.0', 'v1.0.3', 'v1.0.12', 'v1.6.0'],
      meta: {
        description: {
          'en-US': 'Read rows with select, filters, text matching, joins, aliases, aggregates, grouping, order and locks.',
          'pt-BR': 'Leia linhas com select, filtros, busca textual, joins, aliases, agregações, agrupamento, ordem e locks.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Reading rows'
      },
      'pt-BR': {
        title: 'Lendo linhas'
      }
    }
  },
  '/ADI/Databases/SQL/Builder/Writing': {
    config: {
      icon: 'edit_note',
      status: 'done',
      version: 'v0.16.0',
      updated: ['v0.22.0', 'v1.0.12', 'v1.6.0'],
      meta: {
        description: {
          'en-US': 'Write rows with insert, multi-row set values, update/delete guards, RETURNING output and upsert handling.',
          'pt-BR': 'Escreva linhas com insert, valores multi-row, guards de update/delete, output RETURNING e upsert.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Writing rows'
      },
      'pt-BR': {
        title: 'Escrevendo linhas'
      }
    }
  },
  '/ADI/Databases/SQL/Builder/Composing': {
    config: {
      icon: 'account_tree',
      status: 'done',
      version: 'v0.16.0',
      updated: ['v1.0.12', 'v1.6.0'],
      meta: {
        description: {
          'en-US': 'Compose advanced query shapes with Identifier, Expression, nested filters, subqueries, derived tables and CTEs.',
          'pt-BR': 'Componha queries avançadas com Identifier, Expression, filtros aninhados, subqueries, tabelas derivadas e CTEs.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Composing queries'
      },
      'pt-BR': {
        title: 'Compondo queries'
      }
    }
  },
  '/ADI/Databases/SQL/Builder/Dialects': {
    config: {
      icon: 'compare_arrows',
      status: 'done',
      version: 'v0.16.0',
      updated: ['v0.22.0', 'v1.0.12', 'v1.6.0'],
      meta: {
        description: {
          'en-US': 'Compare Query Builder output across PostgreSQL, MySQL and SQLite: quotes, placeholders and capabilities.',
          'pt-BR': 'Compare a saída do Query Builder em PostgreSQL, MySQL e SQLite: quotes, placeholders e capacidades.'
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
        title: 'Query dialects'
      },
      'pt-BR': {
        title: 'Dialetos de query'
      }
    }
  },
  '/ADI/Databases/SQL/Schema': {
    config: {
      icon: 'schema',
      status: 'done',
      version: 'v0.16.0',
      updated: ['v1.0.12', 'v1.6.0'],
      meta: {
        description: {
          'en-US': 'Compile portable CREATE, ALTER, DROP, RENAME, index and constraint DDL into dialect-specific SQL.',
          'pt-BR': 'Compile DDL portável de CREATE, ALTER, DROP, RENAME, índices e constraints em SQL específico do dialeto.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Schema Builder'
      },
      'pt-BR': {
        title: 'Schema Builder'
      }
    }
  },
  '/ADI/Databases/SQL/Schema/Blueprint': {
    config: {
      icon: 'view_column',
      status: 'done',
      version: 'v0.16.0',
      updated: ['v1.0.0', 'v1.0.12', 'v1.1.0', 'v1.6.0'],
      meta: {
        description: {
          'en-US': 'Define tables and columns fluently: types, modifiers, keys, references and auxiliary enums.',
          'pt-BR': 'Defina tabelas e colunas de forma fluente: tipos, modificadores, chaves, referências e enums auxiliares.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Defining tables'
      },
      'pt-BR': {
        title: 'Definindo tabelas'
      }
    }
  },
  '/ADI/Databases/SQL/Schema/Migrations': {
    config: {
      icon: 'history',
      status: 'done',
      version: 'v0.16.0',
      updated: ['v1.0.12', 'v1.6.0', 'v1.7.0'],
      meta: {
        description: {
          'en-US': 'Version the schema with migration files, the Runner, batches, history, transactions and locking.',
          'pt-BR': 'Versione o schema com arquivos de migration, o Runner, batches, histórico, transações e lock.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Migrations'
      }
    }
  },
  '/ADI/Databases/SQL/Schema/Dialects': {
    config: {
      icon: 'compare_arrows',
      status: 'done',
      version: 'v0.16.0',
      updated: ['v0.22.0', 'v1.0.4', 'v1.0.12', 'v1.1.0', 'v1.6.0'],
      meta: {
        description: {
          'en-US': 'PostgreSQL, MySQL and SQLite compilation differences and capability checks.',
          'pt-BR': 'Diferenças de compilação e checagem de capacidades de PostgreSQL, MySQL e SQLite.'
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
      '*': {
        title: 'Dialects'
      }
    }
  },
  '/ADI/Databases/SQL/Seed': {
    config: {
      icon: 'playlist_add',
      status: 'done',
      version: 'v0.16.0',
      updated: ['v1.0.4', 'v1.0.12'],
      meta: {
        description: {
          'en-US': 'Create and run rerunnable SQL seeders with Query Builder, transactions, locks and deterministic fakers.',
          'pt-BR': 'Crie e rode seeders SQL reexecutáveis com Query Builder, transações, locks e fakers determinísticos.'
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
      '*': {
        title: 'Seeders'
      }
    }
  },
  '/ADI/Databases/SQL/ORM': {
    config: null,
    data: {
      '*': {
        title: 'SQL ORM'
      }
    }
  },
  '/ADI/Databases/SQL/Model': {
    config: {
      icon: 'label',
      status: 'done',
      version: 'v0.16.0',
      updated: ['v1.0.13'],
      meta: {
        description: {
          'en-US': 'Map entity classes to tables: compiled and cached metadata, Model::reflect(), mapping rules and errors, property types and constructors, readonly and inherited properties, and dates per driver.',
          'pt-BR': 'Mapeie classes de entidade para tabelas: metadata compilada e cacheada, Model::reflect(), regras e erros de mapeamento, tipos de propriedade e construtores, propriedades readonly e herdadas, e datas por driver.'
        }
      },
      menu: {
        subheader: '.ADI.Databases.SQL.ORM'
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'ORM Model'
      },
      'pt-BR': {
        title: 'ORM Model'
      }
    }
  },
  '/ADI/Databases/SQL/Model/Attributes': {
    config: {
      icon: 'sell',
      status: 'done',
      version: 'v0.16.0',
      updated: ['v1.0.13', 'v1.6.0'],
      meta: {
        description: {
          'en-US': 'Table, Key, Column and Relation attributes: generated and application-assigned keys, the insert, update, generated and nullable column flags, and relation kinds, keys, pivots, names and lazy wrappers.',
          'pt-BR': 'Attributes Table, Key, Column e Relation: chaves geradas e atribuídas pela aplicação, as flags de coluna insert, update, generated e nullable, e tipos, chaves, pivots, nomes e wrappers lazy de relação.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'ORM Model Attributes'
      },
      'pt-BR': {
        title: 'ORM Model Attributes'
      }
    }
  },
  '/ADI/Databases/SQL/Repository': {
    config: {
      icon: 'account_tree',
      status: 'done',
      version: 'v0.16.0',
      updated: ['v1.0.0', 'v1.0.12', 'v1.0.13', 'v1.1.0'],
      meta: {
        description: {
          'en-US': 'Run ORM Data Mapper operations with repositories, selections, hydration and local identity maps.',
          'pt-BR': 'Execute operações ORM Data Mapper com repositories, selections, hidratação e identity maps locais.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'ORM Repository'
      },
      'pt-BR': {
        title: 'ORM Repository'
      }
    }
  },
  '/ADI/Databases/SQL/Repository/Pagination': {
    config: {
      icon: 'last_page',
      status: 'done',
      version: 'v0.22.0',
      updated: ['v1.0.13', 'v1.1.0', 'v1.6.0'],
      meta: {
        description: {
          'en-US': 'Paginate ORM repositories by page with a COUNT(*) total or by keyset cursor: REST bodies and headers in HTTP routes, cursor walks at the ADI layer and the order columns a cursor accepts.',
          'pt-BR': 'Pagine repositórios ORM por página, com total COUNT(*), ou por cursor keyset: bodies e headers REST em rotas HTTP, caminhadas por cursor na camada ADI e as colunas de ordenação que um cursor aceita.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'ORM Repository Pagination'
      },
      'pt-BR': {
        title: 'ORM Repository Pagination'
      }
    }
  },
  '/ADI/Databases/SQL/Repository/Relations': {
    config: {
      icon: 'hub',
      status: 'done',
      version: 'v0.16.0',
      updated: ['v1.0.0', 'v1.0.13', 'v1.6.0'],
      meta: {
        description: {
          'en-US': 'Load ORM relations as deferred operations, eagerly through an await bridge or lazily through LazyCollection/LazyReference wrappers, for has-one, has-many, belongs-to and many-to-many data; relation properties are never persisted.',
          'pt-BR': 'Carregue relações ORM como operações deferidas, em modo eager por uma ponte de await ou em modo lazy pelos wrappers LazyCollection/LazyReference, para has-one, has-many, belongs-to e many-to-many; propriedades de relação nunca são persistidas.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'ORM Repository Relations'
      },
      'pt-BR': {
        title: 'ORM Repository Relations'
      }
    }
  },
  '/ADI/Databases/SQL/Repository/Selection': {
    config: {
      icon: 'filter_list',
      status: 'done',
      version: 'v0.16.0',
      updated: ['v1.0.13', 'v1.1.0', 'v1.6.0'],
      meta: {
        description: {
          'en-US': 'Describe the rows an ORM repository reads: filters by property or column, OR, text matching, order, slices, row locks, relations to load and named scopes, with the call-order caveats.',
          'pt-BR': 'Descreva as linhas que um repositório ORM lê: filtros por propriedade ou coluna, OR, busca textual, ordem, fatias, locks de linha, relações a carregar e escopos nomeados, com as ressalvas de ordem de chamada.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'ORM Repository Selection'
      },
      'pt-BR': {
        title: 'ORM Repository Selection'
      }
    }
  },
  '/ADI/Databases/SQL/Repository/Hydration': {
    config: {
      icon: 'water_drop',
      status: 'done',
      version: 'v0.16.0',
      updated: ['v1.0.13', 'v1.2.0'],
      meta: {
        description: {
          'en-US': 'Turn finished operations into entities: the mapped result, how rows are cast into typed properties, the identity map and reset(), saved entities on every driver and the current limitations.',
          'pt-BR': 'Transforme operações terminadas em entidades: o resultado mapeado, como linhas viram propriedades tipadas, o identity map e reset(), entidades salvas em cada driver e as limitações atuais.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'ORM Repository Hydration'
      },
      'pt-BR': {
        title: 'ORM Repository Hydration'
      }
    }
  },
  '/ADI/Databases/SQL/Repository/Hooks': {
    config: {
      icon: 'webhook',
      status: 'done',
      version: 'v0.16.0',
      updated: ['v1.0.13', 'v1.1.0'],
      meta: {
        description: {
          'en-US': 'Listen to the eight ORM repository lifecycle hooks: the arguments each receives, which calls emit it, why Saved runs before the write lands, and how listeners steer or refuse the work.',
          'pt-BR': 'Escute os oito hooks do ciclo de vida do repositório ORM: os argumentos de cada um, quais chamadas o emitem, por que Saved roda antes de a escrita acontecer, e como listeners conduzem ou recusam o trabalho.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'ORM Repository Hooks'
      },
      'pt-BR': {
        title: 'ORM Repository Hooks'
      }
    }
  },
  '/ADI/Databases/KV': {
    config: {
      icon: 'key',
      status: 'done',
      version: 'v0.17.0',
      updated: ['v1.0.13', 'v1.1.0'],
      meta: {
        description: {
          'en-US': 'The KV facade: open a Redis database, run commands and read their replies, pipeline them, timeouts, cancel and withdraw, errors, the kv config scope adapter and the limits of a shared, pipelined pool.',
          'pt-BR': 'A fachada KV: abrir um banco Redis, executar comandos e ler as respostas, enviá-los em pipeline, timeouts, cancelamento e retirada, erros, o adaptador do escopo de config kv e os limites de um pool compartilhado em pipeline.'
        }
      },
      menu: {
        subheader: '.ADI.Databases.KV'
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'KV database'
      },
      'pt-BR': {
        title: 'Banco KV'
      }
    }
  },
  '/ADI/Databases/KV/Drivers': {
    config: null,
    data: {
      '*': {
        title: 'Drivers'
      }
    }
  },
  '/ADI/Databases/KV/Drivers/Redis': {
    config: {
      icon: 'memory',
      status: 'done',
      version: 'v0.17.0',
      updated: ['v1.0.13'],
      meta: {
        description: {
          'en-US': 'Native Redis driver of the KV facade: non-blocking TCP dial, AUTH/SELECT preamble, implicit TLS and when prefer falls back to plaintext, RESP3 push frames, pipelining and cancellation.',
          'pt-BR': 'Driver Redis nativo da fachada KV: discagem TCP não bloqueante, preâmbulo AUTH/SELECT, TLS implícito e quando o prefer cai para plaintext, push frames do RESP3, pipelining e cancelamento.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Redis'
      },
      'pt-BR': {
        title: 'Redis'
      }
    }
  },

  '/ADI/Table': {
    config: {
      icon: 'table_rows',
      status: 'done',
      version: 'v0.0.1',
      updated: ['v1.1.0'],
      meta: {
        description: {
          'en-US': 'The Table dataset behind the CLI Table: header, body and footer rows, the array syntax to read and change them, sum, subtract, multiply, divide and find over a body column, and their current limits.',
          'pt-BR': 'O dataset Table por trás da Table do CLI: linhas de cabeçalho, corpo e rodapé, a sintaxe de array para lê-las e alterá-las, sum, subtract, multiply, divide e find sobre uma coluna do corpo, e os seus limites atuais.'
        }
      },
      menu: {
        subheader: '.ADI.Table'
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Table dataset'
      },
      'pt-BR': {
        title: 'Dataset de tabela'
      }
    }
  },
  '/ADI/Validation': {
    config: {
      icon: 'fact_check',
      status: 'done',
      version: 'v0.15.0',
      updated: ['v0.23.0', 'v0.24.0', 'v1.1.0', 'v1.2.0'],
      meta: {
        title: {
          'en-US': 'ADI Validation',
          'pt-BR': 'Validação (ADI)'
        },
        description: {
          'en-US': 'The validation engine: run rules against an array, read valid and errors, blank values and implicit rules, every rule runs and nothing is converted, how messages are built and translated, writing a custom rule, and the Condition contract.',
          'pt-BR': 'O motor de validação: executar regras sobre um array, ler valid e errors, valores em branco e regras implícitas, toda regra roda e nada é convertido, como as mensagens são montadas e traduzidas, escrever uma regra customizada e o contrato Condition.'
        }
      },
      menu: {
        subheader: '.ADI.Validation'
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
        title: 'Validação'
      }
    }
  },
  '/ADI/Validators': {
    config: {
      icon: 'checklist',
      status: 'done',
      version: 'v0.15.0',
      updated: ['v1.1.0', 'v1.2.0'],
      meta: {
        description: {
          'en-US': 'The 14 built-in validation rules: what each one accepts and rejects, its arguments, default message and placeholders, the caveats of numbers, text lengths, dates, links and uploads, and the errors their constructors throw.',
          'pt-BR': 'As 14 regras de validação built-in: o que cada uma aceita e rejeita, os argumentos, a mensagem padrão e os placeholders, as ressalvas de números, tamanhos de texto, datas, links e uploads, e os erros que os construtores lançam.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      'en-US': {
        title: 'Validators'
      },
      'pt-BR': {
        title: 'Validadores'
      }
    }
  },

  // ABI
  '/ABI': {
    config: {
      icon: 'bolt',
      status: 'done',
      version: 'v0.0.1',
      updated: ['v1.0.0', 'v1.3.0'],
      meta: {
        description: {
          'en-US': 'The base layer every other one stands on: code primitives, templates, IO, resources, events and debugging.',
          'pt-BR': 'A camada base sobre a qual todas as outras se apoiam: primitivas de código, templates, IO, recursos, eventos e depuração.'
        }
      },
      menu: {
        header: {
          icon: 'bolt',
          label: 'Bootgly ABI'
        },
        separators: {
          lineBottom: true
        }
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Abstract Bootable Interface'
      }
    }
  },
  '/ABI/Clock': {
    config: {
      icon: 'schedule',
      status: 'done',
      version: 'v1.1.0',
      meta: {
        description: {
          'en-US': 'Read wall and monotonic time through one injectable Clock, measure durations with Bootgly\\ABI\\Stopwatch, and hand time-sensitive code a fake clock in tests.',
          'pt-BR': 'Leia a hora de parede e a monotônica por um único Clock injetável, meça durações com Bootgly\\ABI\\Stopwatch e entregue um relógio fake ao código sensível ao tempo nos testes.'
        }
      },
      menu: {
        subheader: '.ABI'
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Clock'
      }
    }
  },
  '/ABI/Code': {
    config: null,
    data: {
      '*': {
        title: 'Code'
      }
    }
  },
  '/ABI/Code/__Array': {
    config: {
      icon: 'data_array',
      status: 'done',
      version: 'v0.0.1',
      updated: ['v1.0.0', 'v1.0.4'],
      meta: {
        description: {
          'en-US': 'Chain array operations in a single pass: map, filter, early-exit find/check and reusable pipelines.',
          'pt-BR': 'Encadeie operações de array em uma passagem: map, filter, find/check com saída antecipada e pipelines reutilizáveis.'
        }
      },
      menu: {
        subheader: '.ABI.Code'
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: '__Array'
      }
    }
  },
  '/ABI/Code/__String': {
    config: null,
    data: {
      '*': {
        title: '__String'
      }
    }
  },
  '/ABI/Code/__String/Bytes': {
    config: {
      icon: 'straighten',
      status: 'done',
      version: 'v0.0.1',
      updated: ['v1.1.0'],
      meta: {
        description: {
          'en-US': 'Format byte counts as human-readable sizes and parse sizes such as "512M" or "1.5 GB" back into bytes.',
          'pt-BR': 'Formate contagens de bytes como tamanhos legíveis e interprete tamanhos como "512M" ou "1.5 GB" de volta em bytes.'
        }
      },
      menu: {
        subheader: '.ABI.Code.__String'
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Bytes'
      }
    }
  },
  '/ABI/Data': {
    config: null,
    data: {
      '*': {
        title: 'Data'
      }
    }
  },
  '/ABI/Data/DNS': {
    config: {
      icon: 'dns',
      status: 'new',
      version: 'v1.4.0',
      meta: {
        description: {
          'en-US': 'Write DNS messages to bytes and read them back (RFC 1035), with EDNS(0), name compression and hostile-input bounds: a forged answer is refused, never half-read.',
          'pt-BR': 'Escreva mensagens DNS em bytes e leia de volta (RFC 1035), com EDNS(0), compressão de nomes e limites contra entrada hostil: uma resposta forjada é recusada, nunca lida pela metade.'
        }
      },
      menu: {
        subheader: '.ABI.Data'
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'DNS'
      }
    }
  },
  '/ABI/Data/JSON': {
    config: {
      icon: 'data_object',
      status: 'done',
      version: 'v1.7.0',
      meta: {
        description: {
          'en-US': 'Dependency-free RFC 8785 (JCS) canonical JSON encoding with UTF-16 key sorting and ECMAScript number formatting, plus RFC 7396 JSON Merge Patch apply() and minimal diff() for both arrays and exact stdClass.',
          'pt-BR': 'Codificação JSON canônica RFC 8785 (JCS) sem dependências com ordenação de chaves UTF-16 e formatação numérica ECMAScript, mais JSON Merge Patch RFC 7396 apply() e diff() mínimo para arrays e stdClass exato.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'JSON'
      }
    }
  },
  '/ABI/Data/Protobuf': {
    config: {
      icon: 'memory',
      status: 'done',
      version: 'v1.7.0',
      meta: {
        description: {
          'en-US': 'Pure-PHP Protocol Buffers (proto3) wire-format codec with attribute-annotated Message classes, O(1) 64-bit unsigned integers without ext-bcmath/ext-gmp, hostile-input bounds, and the programmatic Proto .proto parser, resolver, and PHP code generator.',
          'pt-BR': 'Codec binário Protocol Buffers (proto3) em PHP puro com classes Message por atributos, inteiros de 64 bits sem sinal em O(1) sem ext-bcmath/ext-gmp, limites contra entradas hostis e a API programática Proto de parser, resolvedor e gerador de código PHP.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Protobuf'
      }
    }
  },
  '/ABI/Data/URI': {
    config: {
      icon: 'link',
      status: 'done',
      version: 'v1.0.6',
      updated: ['v1.4.0'],
      meta: {
        description: {
          'en-US': 'Parse RFC 3986 URIs, resolve references — the one resolver behind every redirect Location — and redact URL credentials for display.',
          'pt-BR': 'Interprete URIs RFC 3986, resolva referências — o único resolvedor por trás de todo Location de redirect — e oculte credenciais de URLs para exibição.'
        }
      },
      menu: {},
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'URI'
      }
    }
  },
  '/ABI/Events': {
    config: null,
    data: {
      '*': {
        title: 'Events'
      }
    }
  },
  '/ABI/Events/Selector': {
    config: {
      icon: 'sensors',
      status: 'done',
      version: 'v1.3.0',
      updated: ['v1.5.0'],
      meta: {
        description: {
          'en-US': 'Wait until a stream can be read or written, with an absolute monotonic deadline, signal interruption reported and named refusals instead of hangs.',
          'pt-BR': 'Espere até um stream poder ser lido ou escrito, com um deadline monotônico absoluto, interrupção por sinal reportada e recusas nomeadas em vez de travamentos.'
        }
      },
      menu: {
        subheader: '.ABI.Events'
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Selector'
      }
    }
  },
  '/ABI/IO': {
    config: null,
    data: {
      '*': {
        title: 'IO'
      }
    }
  },
  '/ABI/IO/Archives': {
    config: null,
    data: {
      '*': {
        title: 'Archives'
      }
    }
  },
  '/ABI/IO/Archives/Zip': {
    config: {
      icon: 'folder_zip',
      status: 'done',
      version: 'v1.6.0',
      meta: {
        description: {
          'en-US': 'List and stream PKZIP archives from disk over core PHP and zlib with zero disk writes, bounded inflate steps, and typed refusals against bombs and path attacks.',
          'pt-BR': 'Liste e faça streaming de arquivos PKZIP em disco com PHP core e zlib sem escrever em disco, com passos limitados de descompressão e recusas tipadas contra bombas e ataques de caminho.'
        }
      },
      menu: {
        subheader: '.ABI.IO.Archives'
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Zip'
      }
    }
  },
  '/ABI/IO/FS': {
    config: null,
    data: {
      '*': {
        title: 'FS'
      }
    }
  },
  '/ABI/IO/FS/File': {
    config: {
      icon: 'description',
      status: 'done',
      version: 'v0.0.1',
      updated: ['v1.1.0'],
      meta: {
        description: {
          'en-US': 'Replace a file atomically and durably, with its permissions set before the first byte, and serialize writers across processes with advisory locks.',
          'pt-BR': 'Substitua um arquivo de forma atômica e durável, com as permissões definidas antes do primeiro byte, e serialize escritores entre processos com locks consultivos.'
        }
      },
      menu: {
        subheader: '.ABI.IO.FS'
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'File'
      }
    }
  },
  '/ABI/IO/Resolver': {
    config: {
      icon: 'dns',
      status: 'new',
      version: 'v1.4.0',
      updated: ['v1.6.0'],
      meta: {
        description: {
          'en-US': 'Resolve a host name to its IP addresses through the system resolver, synchronously, and tell a name with no answer from a lookup with a bad one.',
          'pt-BR': 'Resolva um nome de host para os seus endereços IP pelo resolvedor do sistema, de forma síncrona, e diferencie um nome sem resposta de uma consulta com resposta inválida.'
        }
      },
      menu: {
        subheader: '.ABI.IO'
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Resolver'
      }
    }
  },
  '/ABI/Resources': {
    config: null,
    data: {
      '*': {
        title: 'Resources'
      }
    }
  },
  '/ABI/Resources/Storage': {
    config: null,
    data: {
      '*': {
        title: 'Storage'
      }
    }
  },
  '/ABI/Resources/Storage/Drivers': {
    config: null,
    data: {
      '*': {
        title: 'Drivers'
      }
    }
  },
  '/ABI/Resources/Storage/Drivers/S3': {
    config: {
      icon: 'cloud_upload',
      status: 'done',
      version: 'v0.18.0',
      updated: ['v1.3.0', 'v1.4.0'],
      meta: {
        description: {
          'en-US': 'Presign time-limited download and upload links, let a browser send a Multipart Upload straight to the bucket, and read a byte range of an object with the S3 Storage driver.',
          'pt-BR': 'Pré-assine links de download e upload com prazo, deixe o navegador enviar um Multipart Upload direto para o bucket e leia uma faixa de bytes de um objeto com o driver S3 do Storage.'
        }
      },
      menu: {
        subheader: '.ABI.Resources.Storage.Drivers'
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'S3'
      }
    }
  },
  '/ABI/Syntax': {
    config: null,
    data: {
      '*': {
        title: 'Syntax'
      }
    }
  },
  '/ABI/Syntax/Lint': {
    config: {
      icon: 'rule',
      status: 'done',
      version: 'v1.2.0',
      updated: ['v1.6.0'],
      meta: {
        description: {
          'en-US': 'Configure bootgly lint check in one bootgly.Lint.php: the trees checked, the paths excluded, the rules enforced and every waiver with its reason — stale waivers fail the run.',
          'pt-BR': 'Configure o bootgly lint check num único bootgly.Lint.php: as árvores checadas, os caminhos excluídos, as regras aplicadas e cada isenção com o seu motivo — isenções obsoletas falham a execução.'
        }
      },
      menu: {
        subheader: '.ABI.Syntax'
      },
      subpages: {
        showcase: false
      }
    },
    data: {
      '*': {
        title: 'Lint'
      }
    }
  },

}
