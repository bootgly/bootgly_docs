---
seoTitle: Documentação do Bootgly Framework — Web Assíncrono e Console Nativos em PHP
desc: Documentação oficial do Bootgly, framework PHP 8.5+ nativo sem dependências para servidores HTTP/2 e WebSocket assíncronos, apps CLI, DBAL/ORM, filas e testes nativos.
keys: bootgly php framework documentação assíncrono http2 websocket servidor cli console dbal orm filas testes
---

# Documentação do Bootgly Framework

<div class="b-home-hero">
  <div class="b-home-hero__badges">
    <span class="b-home-badge b-home-badge--accent">PHP 8.5+</span>
    <span class="b-home-badge">Sem Dependências</span>
    <span class="b-home-badge">Arquitetura I2P</span>
    <span class="b-home-badge">Licença MIT</span>
  </div>
  <p class="b-home-hero__lead">Documentação oficial do <strong>Bootgly</strong> — um framework <strong>PHP 8.5+</strong> nativo e sem dependências de terceiros, construído sobre um núcleo orientado a event-loop e a arquitetura <strong>Interface-to-Platform (I2P)</strong> em sentido único (<code>ABI → ACI → ADI → API → CLI → WPI</code>) para as plataformas <strong>Web</strong> e <strong>Console</strong>.</p>
  <div class="b-home-hero__actions">
    <a class="button b-home-btn b-home-btn--primary" href="/guide/getting-started/overview/">Começar →</a>
    <a class="button b-home-btn b-home-btn--secondary" href="/manual/Bootgly/basic/architecture/overview/">Manual</a>
    <a class="button b-home-btn b-home-btn--secondary" href="/cookbook/about/cookbook/overview/">Cookbook</a>
    <a class="button b-home-btn b-home-btn--secondary" href="/testing/about/testing/overview/">Testes</a>
    <a class="button b-home-btn b-home-btn--ghost" href="https://github.com/bootgly/bootgly/" target="_blank" rel="noopener noreferrer">GitHub ↗</a>
  </div>
</div>

<d-block-release-pages />

## Comece em Um Comando

Instale o template inicial Bootgly Kit, inicialize os submódulos da plataforma e abra o wizard interativo de projetos:

```bash :toolbar="true";
curl -fsSL https://bootgly.com/install | bash
```

Leia o passo a passo completo de instalação, macOS/WSL2 e wizard em [Começando](/guide/getting-started/overview/) ou execute com [Docker](/guide/docker/overview/).

## Livros da Documentação

<d-block-cards>
  <d-block-card icon="flag" title="Começando" description="Instalação em um comando, setup do kit e wizard de projetos" to="/guide/getting-started/overview/" />
  <d-block-card icon="school" title="Guia" description="Plataformas, filas, agendador, autenticação, banco de dados, cache e produção" to="/guide/web-platform/overview/" />
  <d-block-card icon="menu_book" title="Manual" description="Referência completa dos módulos ABI, ACI, ADI, API, CLI e WPI" to="/manual/Bootgly/basic/architecture/overview/" />
  <d-block-card icon="science" title="Testes" description="Runner de testes nativo, asserções fluentes, cobertura, doubles e snapshots" to="/testing/about/testing/overview/" />
  <d-block-card icon="restaurant_menu" title="Cookbook" description="Projetos reais Web e Console construídos passo a passo do zero" to="/cookbook/about/cookbook/overview/" />
  <d-block-card icon="favorite" title="Patrocinadores" description="Apoie o desenvolvimento do Bootgly e alcance devs PHP na documentação" to="/sponsors/overview/" />
</d-block-cards>

## Plataformas e Arquitetura

- [Arquitetura Interface-to-Platform (I2P)](/manual/Bootgly/basic/architecture/overview/) — separação estrita em sentido único da camada `ABI` até `CLI` e `WPI`.
- [Plataforma Web](/guide/web-platform/overview/) — aplicações MVC opinativas, APIs REST JSON e hospedagem de SPAs no servidor HTTP nativo.
- [Plataforma Console](/guide/console-platform/overview/) — aplicações interativas de terminal e jogos em tela cheia.
- [CLI do Kit](/guide/kit/overview/) — inicialize diretórios de recursos e atualize ou reverta releases da plataforma com segurança.

## Web e Redes (WPI)

- [Servidor HTTP (`HTTP_Server_CLI`)](/manual/WPI/HTTP/HTTP_Server_CLI/overview/) — servidor assíncrono multi-worker HTTP/1.1 e [HTTP/2](/manual/WPI/HTTP/HTTP_Server_CLI/HTTP2/overview/) nativo com [Router](/manual/WPI/HTTP/HTTP_Server_CLI/Router/overview/), [AutoTLS](/guide/auto-tls/overview/) e [Server-Sent Events](/guide/sse/overview/).
- [gRPC (`/guide/grpc`)](/guide/grpc/overview/) — gRPC sobre HTTP/2 em PHP puro (servidor `Router\GRPC`, cliente multiplexado `RPC_Client_CLI`, `API\RPC\GRPC` e `ABI\Data\Protobuf`).
- [Cliente HTTP (`HTTP_Client_CLI`)](/manual/WPI/HTTP/HTTP_Client_CLI/overview/) — cliente HTTP assíncrono não bloqueante para chamadas externas e streaming.
- [Servidor WebSocket (`WS_Server_CLI`)](/manual/WPI/WS/WS_Server_CLI/overview/) — canais em tempo real, compressão e upgrade HTTP na mesma porta.
- [Autenticação](/guide/authentication/overview/) e [Autorização](/guide/authorization/overview/) — JWT/JWKS, sessões, OAuth 2.1, guards e policies.
- [Filas](/guide/queues/overview/) e [Agendador](/guide/scheduler/overview/) — workers em segundo plano supervisionados, retry/backoff, dead-letter e tarefas cron.

## Dados, Persistência e Segurança (ADI / API)

- [Banco de Dados DBAL](/guide/database-dbal/overview/), [ORM](/guide/database-orm/overview/) e [Migrations](/guide/database-migrations/overview/) — drivers SQL nativos para PostgreSQL, MySQL e SQLite com pool de conexões, transações e relações.
- [Validação](/guide/validation/overview/) — casters tipados, validadores componíveis e validação JSON Schema Draft 2020-12.
- [Protobuf](/manual/ABI/Data/Protobuf/overview/) e [JSON](/manual/ABI/Data/JSON/overview/) — codec wire proto3 e compilador `.proto` em PHP puro, Merge Patch RFC 7396 e JSON Canônico RFC 8785.
- [Cache](/guide/cache/overview/) e [Storage](/guide/storage/overview/) — drivers de cache em banco SQL, Redis, APCu, memória compartilhada e arquivo, sistema de arquivos local e armazenamento compatível com S3.
- [Linter](/guide/linter/overview/) e [Segurança](/guide/security/overview/) — verificação de padrões de código e política de divulgação de vulnerabilidades.

## Console e Interface de Terminal (CLI)

- **Núcleo do Terminal:** [Visão Geral da CLI](/manual/CLI/overview/), [Commands](/manual/CLI/Commands/overview/), [Scripts](/manual/CLI/Scripts/overview/), [Terminal I/O](/manual/CLI/Terminal/overview/), [MCP Server (stdio)](/manual/CLI/MCP/overview/), [MCP Client (stdio)](/manual/CLI/MCP/Client/overview/).
- **UI Atoms:** [Button](/manual/CLI/UI/Atoms/Button/overview/), [Differ](/manual/CLI/UI/Atoms/Differ/overview/), [Dumper](/manual/CLI/UI/Atoms/Dumper/overview/), [Figlet](/manual/CLI/UI/Atoms/Figlet/overview/), [Highlighter](/manual/CLI/UI/Atoms/Highlighter/overview/), [Scrollbar](/manual/CLI/UI/Atoms/Scrollbar/overview/), [Statusbar](/manual/CLI/UI/Atoms/Statusbar/overview/), [Text](/manual/CLI/UI/Atoms/Text/overview/).
- **UI Base:** [Fieldset](/manual/CLI/UI/Base/Fieldset/overview/), [Flyout](/manual/CLI/UI/Base/Flyout/overview/), [Frame](/manual/CLI/UI/Base/Frame/overview/), [Listbox](/manual/CLI/UI/Base/Listbox/overview/), [Separator](/manual/CLI/UI/Base/Separator/overview/), [Tabs](/manual/CLI/UI/Base/Tabs/overview/).
- **UI Components:** [Alert](/manual/CLI/UI/Components/Alert/overview/), [Charts](/manual/CLI/UI/Components/Charts/overview/), [Grid](/manual/CLI/UI/Components/Grid/overview/), [Heatmap](/manual/CLI/UI/Components/Heatmap/overview/), [Logs](/manual/CLI/UI/Components/Logs/overview/), [Markdown](/manual/CLI/UI/Components/Markdown/overview/), [Progress](/manual/CLI/UI/Components/Progress/overview/), [Scrollarea](/manual/CLI/UI/Components/Scrollarea/overview/), [Select](/manual/CLI/UI/Components/Select/overview/), [Spinner](/manual/CLI/UI/Components/Spinner/overview/), [Table](/manual/CLI/UI/Components/Table/overview/), [Textarea](/manual/CLI/UI/Components/Textarea/overview/), [Textbox](/manual/CLI/UI/Components/Textbox/overview/), [Timeline](/manual/CLI/UI/Components/Timeline/overview/), [Timer](/manual/CLI/UI/Components/Timer/overview/), [Tree](/manual/CLI/UI/Components/Tree/overview/).
- **UX Components:** [Dialog](/manual/CLI/UX/Components/Dialog/overview/), [Filepicker](/manual/CLI/UX/Components/Filepicker/overview/), [Form](/manual/CLI/UX/Components/Form/overview/), [Prompt](/manual/CLI/UX/Components/Prompt/overview/), [Toasts](/manual/CLI/UX/Components/Toasts/overview/), [Wizard](/manual/CLI/UX/Components/Wizard/overview/).

## Model Context Protocol (MCP)

- **MCP Server:** [Núcleo do Protocolo (`API/RPC/MCP`)](/manual/API/RPC/MCP/overview/), [Streamable HTTP (`HTTP_Server_CLI/MCP`)](/manual/WPI/HTTP/HTTP_Server_CLI/MCP/overview/) e [Stdio (`CLI/MCP`)](/manual/CLI/MCP/overview/) sobre [JSON-RPC 2.0](/manual/API/RPC/JSON/overview/).
- **MCP Client:** [Núcleo do Cliente (`API/RPC/MCP_Client`)](/manual/API/RPC/MCP_Client/overview/), [Cliente Streamable HTTP (`HTTP_Client_CLI/MCP`)](/manual/WPI/HTTP/HTTP_Client_CLI/MCP/overview/) e [Cliente Stdio (`CLI/MCP/Client`)](/manual/CLI/MCP/Client/overview/).

## Testes Nativos

- [Framework de Testes do Bootgly](/testing/about/testing/overview/) — [Executando Testes](/testing/basic/running-tests/overview/) em workers paralelos, [Skip e Ignore](/testing/basic/skip-ignore/overview/) e [Asserções fluentes](/testing/core/assertions/overview/).
- **Avançado:** [Cobertura](/testing/deep/coverage/overview/), [Doubles](/testing/deep/doubles/overview/), [Snapshots](/testing/deep/snapshots/overview/), [Hooks](/testing/deep/hooks/overview/), [Fixtures](/testing/deep/fixtures/overview/) e [Fakers](/testing/deep/fakers/overview/).

---

## Cookbook

Projetos de exemplo construídos passo a passo do zero em cada plataforma do Bootgly ([O que é o Cookbook?](/cookbook/about/cookbook/overview/)):

- **Web:** [SPA React (Campaigns)](/cookbook/web/campaigns/overview/), [SPA Vue (Publisher)](/cookbook/web/publisher/overview/), [MVC em SQLite (Guestbook)](/cookbook/web/guestbook/overview/), [API REST (Contacts)](/cookbook/web/contacts/overview/), [Loja em MySQL (Shop)](/cookbook/web/shop/overview/) e [App de Votação em PostgreSQL (Polls)](/cookbook/web/polls/overview/).
- **Console:** [Monitor de Sistema no Terminal](/cookbook/console/monitor/overview/) e [Jogo Breakout no Terminal](/cookbook/console/breakout/overview/).

## Ecossistema

- [Repositório no GitHub](https://github.com/bootgly/bootgly/), [Benchmarks](https://github.com/bootgly/bootgly_benchmarks/), [Bootgly Awesome](https://github.com/bootgly/bootgly_awesome/), [Site do Bootgly](https://bootgly.com/) e [Patrocinadores](/sponsors/overview/).
