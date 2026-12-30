---
seoTitle: Bootgly Framework Documentation — Native Async PHP Web & Console
desc: Official documentation for Bootgly, a native zero-dependency PHP 8.5+ framework for async HTTP/2 and WebSocket servers, CLI apps, DBAL/ORM, queues and built-in testing.
keys: bootgly php framework documentation async http2 websocket server cli console dbal orm queues testing
---

# Bootgly Framework Documentation

<div class="b-home-hero">
  <div class="b-home-hero__badges">
    <span class="b-home-badge b-home-badge--accent">PHP 8.5+</span>
    <span class="b-home-badge">Zero Dependencies</span>
    <span class="b-home-badge">I2P Architecture</span>
    <span class="b-home-badge">MIT License</span>
  </div>
  <p class="b-home-hero__lead">Official documentation for <strong>Bootgly</strong> — a native, zero-dependency <strong>PHP 8.5+</strong> framework built around an event-loop core and the one-way <strong>Interface-to-Platform (I2P)</strong> architecture (<code>ABI → ACI → ADI → API → CLI → WPI</code>) for both <strong>Web</strong> and <strong>Console</strong> platforms.</p>
  <div class="b-home-hero__actions">
    <a class="button b-home-btn b-home-btn--primary" href="/guide/getting-started/overview/">Get Started →</a>
    <a class="button b-home-btn b-home-btn--secondary" href="/manual/Bootgly/basic/architecture/overview/">Manual</a>
    <a class="button b-home-btn b-home-btn--secondary" href="/cookbook/about/cookbook/overview/">Cookbook</a>
    <a class="button b-home-btn b-home-btn--secondary" href="/testing/about/testing/overview/">Testing</a>
    <a class="button b-home-btn b-home-btn--ghost" href="https://github.com/bootgly/bootgly/" target="_blank" rel="noopener noreferrer">GitHub ↗</a>
  </div>
</div>

<d-block-release-pages />

## Start in One Command

Install the Bootgly Kit starter template, initialize the platform submodules, and open the interactive project wizard:

```bash :toolbar="true";
curl -fsSL https://bootgly.com/install | bash
```

Read the full installation, macOS/WSL2, and wizard walkthrough in [Getting started](/guide/getting-started/overview/) or run via [Docker](/guide/docker/overview/).

## Documentation Books

<d-block-cards>
  <d-block-card icon="flag" title="Getting Started" description="One-command install, kit setup, and project wizard" to="/guide/getting-started/overview/" />
  <d-block-card icon="school" title="Guide" description="Platforms, queues, scheduler, auth, database, caching, and production workflows" to="/guide/web-platform/overview/" />
  <d-block-card icon="menu_book" title="Manual" description="Complete reference for ABI, ACI, ADI, API, CLI, and WPI modules" to="/manual/Bootgly/basic/architecture/overview/" />
  <d-block-card icon="science" title="Testing" description="Built-in test runner, fluent assertions, coverage, doubles, and snapshots" to="/testing/about/testing/overview/" />
  <d-block-card icon="restaurant_menu" title="Cookbook" description="Real Web and Console projects built step by step from scratch" to="/cookbook/about/cookbook/overview/" />
  <d-block-card icon="favorite" title="Sponsors" description="Support Bootgly development and reach PHP developers in the docs" to="/sponsors/overview/" />
</d-block-cards>

## Platforms & Architecture

- [Interface-to-Platform (I2P) Architecture](/manual/Bootgly/basic/architecture/overview/) — strict one-way layer separation from `ABI` up to `CLI` and `WPI`.
- [Web Platform](/guide/web-platform/overview/) — opinionated MVC web apps, JSON REST APIs, and SPA hosting on the native HTTP server.
- [Console Platform](/guide/console-platform/overview/) — interactive terminal applications and full-screen games.
- [Kit CLI](/guide/kit/overview/) — bootstrap resource directories and upgrade or downgrade platform releases safely.

## Web & Networking (WPI)

- [HTTP Server (`HTTP_Server_CLI`)](/manual/WPI/HTTP/HTTP_Server_CLI/overview/) — native multi-worker async HTTP/1.1 & [HTTP/2](/manual/WPI/HTTP/HTTP_Server_CLI/HTTP2/overview/) server with [Router](/manual/WPI/HTTP/HTTP_Server_CLI/Router/overview/), [AutoTLS](/guide/auto-tls/overview/), and [Server-Sent Events](/guide/sse/overview/).
- [gRPC (`/guide/grpc`)](/guide/grpc/overview/) — pure-PHP gRPC over HTTP/2 (`Router\GRPC` server, multiplexed `RPC_Client_CLI` client, `API\RPC\GRPC`, and `ABI\Data\Protobuf`).
- [HTTP Client (`HTTP_Client_CLI`)](/manual/WPI/HTTP/HTTP_Client_CLI/overview/) — non-blocking async HTTP client for outbound API calls and streaming.
- [WebSocket Server (`WS_Server_CLI`)](/manual/WPI/WS/WS_Server_CLI/overview/) — real-time channels, compression, and HTTP upgrade on the same port.
- [Authentication](/guide/authentication/overview/) & [Authorization](/guide/authorization/overview/) — JWT/JWKS, sessions, OAuth 2.1, guards, and policies.
- [Queues](/guide/queues/overview/) & [Scheduler](/guide/scheduler/overview/) — supervised background workers, retry/backoff, dead-letter queues, and cron schedules.

## Data, Persistence & Security (ADI / API)

- [Database DBAL](/guide/database-dbal/overview/), [ORM](/guide/database-orm/overview/), and [Migrations](/guide/database-migrations/overview/) — native SQL drivers for PostgreSQL, MySQL, and SQLite with connection pooling, transactions, and relations.
- [Validation](/guide/validation/overview/) — typed input casters, composable validators, and Draft 2020-12 JSON Schema validation.
- [Protobuf](/manual/ABI/Data/Protobuf/overview/) & [JSON](/manual/ABI/Data/JSON/overview/) — pure-PHP proto3 wire codec & `.proto` compiler, RFC 7396 Merge Patch, and RFC 8785 Canonical JSON.
- [Cache](/guide/cache/overview/) & [Storage](/guide/storage/overview/) — SQL database, Redis, APCu, shared-memory and file cache drivers, local filesystems, and S3-compatible object storage.
- [Linter](/guide/linter/overview/) & [Security](/guide/security/overview/) — coding standard enforcement and vulnerability reporting policy.

## Console & Terminal UI (CLI)

- **Core Terminal:** [CLI Overview](/manual/CLI/overview/), [Commands](/manual/CLI/Commands/overview/), [Scripts](/manual/CLI/Scripts/overview/), [Terminal I/O](/manual/CLI/Terminal/overview/), [MCP Server (stdio)](/manual/CLI/MCP/overview/), [MCP Client (stdio)](/manual/CLI/MCP/Client/overview/).
- **UI Atoms:** [Button](/manual/CLI/UI/Atoms/Button/overview/), [Differ](/manual/CLI/UI/Atoms/Differ/overview/), [Dumper](/manual/CLI/UI/Atoms/Dumper/overview/), [Figlet](/manual/CLI/UI/Atoms/Figlet/overview/), [Highlighter](/manual/CLI/UI/Atoms/Highlighter/overview/), [Scrollbar](/manual/CLI/UI/Atoms/Scrollbar/overview/), [Statusbar](/manual/CLI/UI/Atoms/Statusbar/overview/), [Text](/manual/CLI/UI/Atoms/Text/overview/).
- **UI Base:** [Fieldset](/manual/CLI/UI/Base/Fieldset/overview/), [Flyout](/manual/CLI/UI/Base/Flyout/overview/), [Frame](/manual/CLI/UI/Base/Frame/overview/), [Listbox](/manual/CLI/UI/Base/Listbox/overview/), [Separator](/manual/CLI/UI/Base/Separator/overview/), [Tabs](/manual/CLI/UI/Base/Tabs/overview/).
- **UI Components:** [Alert](/manual/CLI/UI/Components/Alert/overview/), [Charts](/manual/CLI/UI/Components/Charts/overview/), [Grid](/manual/CLI/UI/Components/Grid/overview/), [Heatmap](/manual/CLI/UI/Components/Heatmap/overview/), [Logs](/manual/CLI/UI/Components/Logs/overview/), [Markdown](/manual/CLI/UI/Components/Markdown/overview/), [Progress](/manual/CLI/UI/Components/Progress/overview/), [Scrollarea](/manual/CLI/UI/Components/Scrollarea/overview/), [Select](/manual/CLI/UI/Components/Select/overview/), [Spinner](/manual/CLI/UI/Components/Spinner/overview/), [Table](/manual/CLI/UI/Components/Table/overview/), [Textarea](/manual/CLI/UI/Components/Textarea/overview/), [Textbox](/manual/CLI/UI/Components/Textbox/overview/), [Timeline](/manual/CLI/UI/Components/Timeline/overview/), [Timer](/manual/CLI/UI/Components/Timer/overview/), [Tree](/manual/CLI/UI/Components/Tree/overview/).
- **UX Components:** [Dialog](/manual/CLI/UX/Components/Dialog/overview/), [Filepicker](/manual/CLI/UX/Components/Filepicker/overview/), [Form](/manual/CLI/UX/Components/Form/overview/), [Prompt](/manual/CLI/UX/Components/Prompt/overview/), [Toasts](/manual/CLI/UX/Components/Toasts/overview/), [Wizard](/manual/CLI/UX/Components/Wizard/overview/).

## Model Context Protocol (MCP)

- **MCP Server:** [Protocol Core (`API/RPC/MCP`)](/manual/API/RPC/MCP/overview/), [Streamable HTTP (`HTTP_Server_CLI/MCP`)](/manual/WPI/HTTP/HTTP_Server_CLI/MCP/overview/), and [Stdio (`CLI/MCP`)](/manual/CLI/MCP/overview/) over [JSON-RPC 2.0](/manual/API/RPC/JSON/overview/).
- **MCP Client:** [Client Core (`API/RPC/MCP_Client`)](/manual/API/RPC/MCP_Client/overview/), [Streamable HTTP Client (`HTTP_Client_CLI/MCP`)](/manual/WPI/HTTP/HTTP_Client_CLI/MCP/overview/), and [Stdio Child-Process Client (`CLI/MCP/Client`)](/manual/CLI/MCP/Client/overview/).

## Built-in Testing

- [Bootgly Testing Framework](/testing/about/testing/overview/) — [Running Tests](/testing/basic/running-tests/overview/) in parallel workers, [Skip & Ignore](/testing/basic/skip-ignore/overview/), and [fluent Assertions](/testing/core/assertions/overview/).
- **Digging Deeper:** [Coverage](/testing/deep/coverage/overview/), [Doubles](/testing/deep/doubles/overview/), [Snapshots](/testing/deep/snapshots/overview/), [Hooks](/testing/deep/hooks/overview/), [Fixtures](/testing/deep/fixtures/overview/), and [Fakers](/testing/deep/fakers/overview/).

---

## Cookbook

Step-by-step example projects built from scratch on each Bootgly platform ([What is the Cookbook?](/cookbook/about/cookbook/overview/)):

- **Web:** [React SPA (Campaigns)](/cookbook/web/campaigns/overview/), [Vue SPA (Publisher)](/cookbook/web/publisher/overview/), [SQLite MVC (Guestbook)](/cookbook/web/guestbook/overview/), [REST API (Contacts)](/cookbook/web/contacts/overview/), [MySQL Store (Shop)](/cookbook/web/shop/overview/), and [PostgreSQL Voting App (Polls)](/cookbook/web/polls/overview/).
- **Console:** [System Monitor App](/cookbook/console/monitor/overview/) and [Terminal Breakout Game](/cookbook/console/breakout/overview/).

## Ecosystem

- [GitHub Repository](https://github.com/bootgly/bootgly/), [Benchmarks](https://github.com/bootgly/bootgly_benchmarks/), [Bootgly Awesome](https://github.com/bootgly/bootgly_awesome/), [Bootgly Website](https://bootgly.com/), and [Sponsors](/sponsors/overview/).
