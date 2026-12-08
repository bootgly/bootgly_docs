# O que é o Cookbook?

O Cookbook ensina Bootgly **construindo projetos reais e pequenos** — uma página por projeto, uma plataforma por seção. Você não precisa conhecer o Bootgly antes: toda página começa em uma máquina Linux vazia, instala o Bootgly com um comando e termina com um projeto que você pode rodar, testar e manter.

## Como uma página funciona

- **Passo a passo.** Cada projeto é uma sequência guiada: siga os passos em ordem, uma ação por passo, com o comando exato ou o arquivo completo a criar.
- **Copie, cole, rode.** Todo bloco de código é completo — use o botão de copiar. Os arquivos carregam o próprio caminho, então você sempre sabe onde eles vão.
- **Conferido no caminho.** Os passos terminam com algo que você pode rodar para confirmar que está no rumo, e toda página fecha rodando o projeto e o teste dele.
- **Testado do zero.** Toda página foi executada, em ordem, dentro de um container Linux novo sem nada do Bootgly instalado — o código que você vê é o código que rodou.

> [!TIP]
> **Vai construir um projeto web full-stack?** Comece pelas páginas de SPA. Elas constroem um single-page app em React ou Vue para a interface e uma API JSON do Bootgly para os dados, com um único projeto Bootgly servindo os dois: [Campaigns](/cookbook/web/campaigns/overview/) (React, MUI, PostgreSQL) e [Publisher](/cookbook/web/publisher/overview/) (Vue, Vuetify, MySQL). Esse é o jeito recomendado de construir um projeto web full-stack com o Bootgly. As páginas renderizadas no servidor (Guestbook, Shop, Polls) servem para sites que não precisam de um app no cliente.

## Requisitos

Linux (ou WSL2) com um terminal. O instalador verifica **git** e **PHP 8.4+** e oferece instalar o que faltar pelo seu gerenciador de pacotes — nada mais é necessário. O Shop, o Polls, o Campaigns e o Publisher precisam, além disso, de **Docker** para rodar o banco em um container (ou de um servidor MySQL/PostgreSQL existente para apontar). O Campaigns e o Publisher também precisam de **Node.js** (22.22+ para React, 22.12+ para Vue) e de **npm** para fazer o build da interface. O servidor que a roda continua sendo só o Bootgly.

## Projetos

<d-block-cards title="Plataforma Console — apps e jogos de terminal">
  <d-block-card
    title="Construa um Console App"
    description="Monitor — um dashboard de sistema ao vivo: telas, atalhos, barra de status e tabelas sobre o /proc."
    to="/cookbook/console/monitor/overview/"
    icon="monitor_heart"
  />
  <d-block-card
    title="Construa um Console Game"
    description="Breakout — um jogo de terminal: loop de passo fixo, canvas com diff, teclas seguradas, cenas e colisões."
    to="/cookbook/console/breakout/overview/"
    icon="sports_esports"
  />
</d-block-cards>

<d-block-cards title="Plataforma Web — sites e APIs">
  <d-block-card
    title="Construa um Web SPA com React"
    description="Campaigns — um dashboard de campanhas de anúncios: React, MUI e Vite sobre uma API JSON do Bootgly em PostgreSQL, o Query Builder, relações do ORM, escritas com rate limit e um SPA com fallback de histórico servido pelo Bootgly."
    to="/cookbook/web/campaigns/overview/"
    icon="campaign"
  />
  <d-block-card
    title="Construa um Web SPA com Vue"
    description="Publisher — um planejador de posts para redes sociais: Vue, Vuetify e Vite sobre uma API JSON do Bootgly em MySQL, paginação e busca pelo ORM, contagens agrupadas e um SPA com fallback de histórico servido pelo Bootgly."
    to="/cookbook/web/publisher/overview/"
    icon="schedule_send"
  />
  <d-block-card
    title="Construa um Web App em SQLite"
    description="Guestbook — um app web MVC: um formulário, uma lista, migrations SQLite, CSRF, um layout e assets estáticos."
    to="/cookbook/web/guestbook/overview/"
    icon="edit_note"
  />
  <d-block-card
    title="Construa uma Web REST API"
    description="Contacts — uma API REST: CRUD em JSON, validação, erros problem+json, paginação e SQLite."
    to="/cookbook/web/contacts/overview/"
    icon="contacts"
  />
  <d-block-card
    title="Construa um Web App em MySQL"
    description="Shop — uma loja em MySQL: catálogo com paginação, carrinho na sessão, checkout em uma transação com bloqueio de linhas, relações do ORM."
    to="/cookbook/web/shop/overview/"
    icon="storefront"
  />
  <d-block-card
    title="Construa um Web App em PostgreSQL"
    description="Polls — um app de votação em PostgreSQL: um voto por visitante via upsert, RETURNING em uma transação, TIMESTAMPTZ, relações do ORM."
    to="/cookbook/web/polls/overview/"
    icon="how_to_vote"
  />
</d-block-cards>

Comece pela plataforma que interessa a você — as páginas são independentes. Quando quiser os conceitos por trás de um passo, o [Guia](/guide/getting-started/overview/) explica os tópicos e o [Manual](/manual/Console/App/overview/) documenta cada componente.
