/**
 * Bootgly PHP Framework — Documentation Configuration
 *
 * @see https://github.com/docsector/docsector-reader
 */

// @ Context7 Ask — the one source of the agent search endpoint (and its site key)
const CONTEXT7_ASK_ENDPOINT = 'https://context7.com/api/v2/ask?siteKey=ask_4c7658891898ea48d9969c4c'

export default {
  // @ Branding
  branding: {
    logo: 'https://docs.bootgly.com/images/logo/bootgly-logo.webp',
    name: 'Bootgly',
    version: 'v1.6.0-beta.4',
    versions: [
      {
        id: 'v1.6.0-beta.4',
        current: true,
        released: true
      },
      {
        id: 'v1.5.9',
        released: true
      },
      {
        id: 'v1.5.8',
        released: true
      },
      {
        id: 'v1.5.7',
        released: true
      },
      {
        id: 'v1.5.6',
        released: true
      },
      {
        id: 'v1.5.5',
        released: true
      },
      {
        id: 'v1.5.4',
        released: true
      },
      {
        id: 'v1.5.3',
        released: true
      },
      {
        id: 'v1.5.2',
        released: true
      },
      {
        id: 'v1.5.1',
        released: true
      },
      {
        id: 'v1.5.0',
        released: true
      },
      {
        id: 'v1.4.18',
        released: true
      },
      {
        id: 'v1.4.17',
        released: true
      },
      {
        id: 'v1.4.16',
        released: true
      },
      {
        id: 'v1.4.15',
        released: true
      },
      {
        id: 'v1.4.14',
        released: true
      },
      {
        id: 'v1.4.13',
        released: true
      },
      {
        id: 'v1.4.12',
        released: true
      },
      {
        id: 'v1.4.11',
        released: true
      },
      {
        id: 'v1.4.10',
        released: true
      },
      {
        id: 'v1.4.9',
        released: true
      },
      {
        id: 'v1.4.8',
        released: true
      },
      {
        id: 'v1.4.7',
        released: true
      },
      {
        id: 'v1.4.6',
        released: true
      },
      {
        id: 'v1.4.5',
        released: true
      },
      {
        id: 'v1.4.4',
        released: true
      },
      {
        id: 'v1.4.3',
        released: true
      },
      {
        id: 'v1.4.2',
        released: true
      },
      {
        id: 'v1.4.1',
        released: true
      },
      {
        id: 'v1.4.0',
        released: true
      },
      {
        id: 'v1.3.1',
        released: true
      },
      {
        id: 'v1.3.0',
        released: true
      },
      {
        id: 'v1.2.0',
        released: true
      },
      {
        id: 'v1.1.1',
        released: true
      },
      {
        id: 'v1.1.0',
        released: true
      },
      {
        id: 'v1.0.13',
        released: true
      },
      {
        id: 'v1.0.12',
        released: true
      },
      {
        id: 'v1.0.11',
        released: true
      },
      {
        id: 'v1.0.10',
        released: true
      },
      {
        id: 'v1.0.9',
        released: true
      },
      {
        id: 'v1.0.8',
        released: true
      },
      {
        id: 'v1.0.7',
        released: true
      },
      {
        id: 'v1.0.6',
        released: true
      },
      {
        id: 'v1.0.5',
        released: true
      },
      {
        id: 'v1.0.4',
        released: true
      },
      {
        id: 'v1.0.3',
        released: true
      },
      {
        id: 'v1.0.2',
        released: true
      },
      {
        id: 'v1.0.1',
        released: true
      },
      {
        id: 'v1.0.0',
        released: true
      },
      {
        id: 'v1.0.0-rc.1',
        released: true
      },
      {
        id: 'v1.0.0-beta.6',
        released: true
      },
      {
        id: 'v1.0.0-beta.5',
        released: true
      },
      {
        id: 'v1.0.0-beta.4',
        released: true
      },
      {
        id: 'v1.0.0-beta.3',
        released: true
      },
      {
        id: 'v1.0.0-beta.2',
        released: true
      },
      {
        id: 'v1.0.0-beta.1',
        released: true
      },
      {
        id: 'v0.24.0-beta',
        released: true
      },
      {
        id: 'v0.23.0-beta',
        released: true
      },
      {
        id: 'v0.22.0-beta',
        released: true
      },
      {
        id: 'v0.21.0-beta',
        released: true
      },
      {
        id: 'v0.20.0-beta',
        released: true
      },
    ],
    description: 'Bootgly PHP Framework — base architecture for multi-platform, full-stack PHP development'
  },

  // @ Links
  links: {
    website: 'https://bootgly.com/',
    github: 'https://github.com/bootgly/bootgly/',
    discussions: 'https://github.com/bootgly/bootgly/discussions/',
    chat: 'https://t.me/bootgly/',
    email: 'public@bootgly.com',
    changelog: 'https://github.com/bootgly/bootgly/releases/',
    // the default order of GitHub starts at the last version
    roadmap: 'https://github.com/bootgly/bootgly/milestones?sort=due_date&direction=asc',
    // a page of the site opens in place: the standalone sponsors page
    sponsor: '/sponsors/overview/'
  },

  // @ Header links — centered in the header where they fit; elsewhere they
  // open from the arrow attached to the brand
  header: {
    links: [
      { label: 'GitHub', icon: 'code', href: 'https://github.com/bootgly/bootgly/' },
      { label: 'Kit', icon: 'rocket_launch', href: 'https://github.com/bootgly/bootgly.kit/' },
      { label: 'Blog', icon: 'article', href: 'https://bootgly.com/blog/' },
      { label: { 'en-US': 'Ecosystem', 'pt-BR': 'Ecossistema' }, icon: 'hub', children: [
        { label: 'Bootgly Web', icon: 'language', href: 'https://github.com/bootgly/bootgly-web/' },
        { label: 'Bootgly Console', icon: 'terminal', href: 'https://github.com/bootgly/bootgly-console/' }
      ] },
      { label: { 'en-US': 'Resources', 'pt-BR': 'Recursos' }, icon: 'library_books', children: [
        { label: 'Bootgly Awesome', icon: 'auto_awesome', href: 'https://github.com/bootgly/bootgly_awesome/' },
        { label: 'Bootgly Benchmarks', icon: 'speed', href: 'https://github.com/bootgly/bootgly_benchmarks/' }
      ] }
    ]
  },

  // @ Footer
  // Legal / compliance links shown in a row above the "Powered by" line.
  footer: {
    legalLinks: [
      { href: 'https://bootgly.com/legal/privacy/', label: { 'en-US': 'Privacy', 'pt-BR': 'Privacidade' } },
      { href: 'https://bootgly.com/legal/cookies/', label: { 'en-US': 'Cookies', 'pt-BR': 'Cookies' } },
      { href: 'https://bootgly.com/legal/trademark/', label: { 'en-US': 'Trademark', 'pt-BR': 'Marca' } },
      { href: 'https://bootgly.com/legal/security/', label: { 'en-US': 'Security', 'pt-BR': 'Segurança' } },
      { href: 'https://bootgly.com/legal/license/', label: { 'en-US': 'License', 'pt-BR': 'Licença' } }
    ],
    copyright: 'Copyright (c) 2023-present Bootgly and contributors'
  },

  // @ Page feedback — "Was this helpful?" votes go to the Workers Analytics
  // Engine binding FEEDBACK of the Cloudflare Pages project
  feedback: {
    enabled: true
  },

  // @ Sponsors — logos under the Table of Contents. With no sponsor yet, each
  // tier shows a "Your sponsor here" slot and the panel ends with "Your logo
  // here"; both open the sponsors page
  sponsors: {
    enabled: true,
    fallbackUrl: '/sponsors/overview/',
    tiers: [
      { id: 'platinum', layout: 'wide' },
      { id: 'gold', layout: 'square' }
    ],
    items: []
  },

  // @ Page ad — temporarily disabled while items is empty (no placeholder ad
  //   slot or AdSense subresources while docs are being indexed)
  ads: {
    enabled: false,
    items: []
  },

  // @ GitHub
  github: {
    repo: 'bootgly/bootgly_docs',
    editBaseUrl: 'https://github.com/bootgly/bootgly_docs/edit/main/src/pages',
    stars: false
  },

  // @ Home page source — dedicated bilingual local pages (Homepage.en-US.md / Homepage.pt-BR.md)
  //   Landing layout: skip the Manual sidebar and empty subpage bar while keeping book tabs + right ToC
  homePage: {
    source: 'local',
    layout: { sidebar: false, submenu: false },
    fallbackToLocal: true
  },

  // @ MCP (Model Context Protocol)
  mcp: {
    serverName: 'bootgly-docs',
    toolSuffix: 'bootgly'
  },
  mcpServerCard: {
    enabled: true,
    path: '/.well-known/mcp/server-card.json',
    transportEndpoint: '/mcp',
    transportType: 'streamable-http',
    protocolVersion: '2025-03-26',
    capabilities: {
      tools: { supported: true },
      resources: { supported: false },
      prompts: { supported: false }
    }
  },
  webMcp: {
    enabled: true,
    apiMode: 'dual',
    toolPrefix: 'bootgly.docs',
    bridgeEndpoint: '/mcp',
    bridgeToMcp: true,
    tools: {
      searchDocs: true,
      getPage: true,
      navigateTo: true,
      copyCurrentPage: true
    }
  },

  // @ AI Assistant
  aiAssistant: {
    enabled: true,
    provider: 'aiSearch',
    endpoint: '/assistant',
    ui: {
      title: 'Bootgly AI Assistant',
      subtitle: 'Ask, search, or explain the docs.',
      drawerWidth: 380,
      wideBreakpoint: 1280,
      showCitations: true,
      suggestedPrompts: [
        'How do I get started?',
        { text: 'Summarize this page.', pageContext: true },
        'What is the I2P architecture?',
      ]
    },
    aiSearch: {
      binding: 'AI_SEARCH',
      instanceNameEnv: 'AI_SEARCH_INSTANCE_NAME',
      namespace: '',
      accountIdEnv: 'CLOUDFLARE_ACCOUNT_ID',
      apiTokenEnv: 'CLOUDFLARE_API_TOKEN',
      model: '@cf/zai-org/glm-4.7-flash',
      retrievalType: 'vector',
      maxResults: 10,
      matchThreshold: 0.4,
      contextExpansion: 1,
      queryRewrite: {
        enabled: false
      },
      reranking: {
        enabled: false,
        model: '@cf/baai/bge-reranker-base',
        matchThreshold: 0.4
      },
      stream: true
    }
  },

  // @ Agent search endpoint: verification meta, llms.txt and .md
  //   Search sections, rel="search" Link header — all from the endpoint
  agentSearch: {
    endpoint: CONTEXT7_ASK_ENDPOINT,
    verification: {
      name: 'context7-site-verification',
      content: new URL(CONTEXT7_ASK_ENDPOINT).searchParams.get('siteKey')
    },
    attribute: 'data-context7-ask',
    title: 'Search docs.bootgly.com'
  },

  // @ Homepage Link headers for agent discovery (optional)
  linkHeaders: {
    enabled: true,
    apiCatalog: '/.well-known/api-catalog',
    serviceDoc: '/',
    serviceDesc: '/mcp',
    describedBy: '/llms.txt'
  },
  apiCatalog: {
    enabled: true,
    path: '/.well-known/api-catalog',
    items: ['/mcp']
  },
  markdownNegotiation: {
    enabled: true,
    agentFallback: true
  },
  webBotAuth: {
    enabled: true,
    directoryPath: '/.well-known/http-message-signatures-directory',
    jwksEnv: 'WEB_BOT_AUTH_JWKS',
    privateJwkEnv: 'WEB_BOT_AUTH_PRIVATE_JWK',
    keyIdEnv: 'WEB_BOT_AUTH_KEY_ID',
    keyId: null,
    signatureMaxAge: 300,
    signatureLabel: 'sig1'
  },
  contentSignals: {
    enabled: true,
    aiTrain: 'yes',
    search: 'yes',
    aiInput: 'yes',
    userAgent: '*',
    applyToAllBlocks: false
  },
  agentSkills: {
    enabled: true,
    path: '/.well-known/agent-skills/index.json',
    schema: 'https://schemas.agentskills.io/discovery/0.2.0/schema.json',
    skills: [
      {
        name: 'bootgly-docs-mcp',
        type: 'skill-md',
        description: 'Search and fetch Bootgly documentation pages through the MCP endpoint.',
        url: '/.well-known/agent-skills/bootgly-docs-mcp/SKILL.md'
      },
      {
        name: 'docsector-documentation-authoring',
        type: 'skill-md',
        description: 'Author Docsector documentation with Markdown, custom blocks, MCP, and WebMCP.',
        url: '/.well-known/agent-skills/docsector-documentation-authoring/SKILL.md'
      }
    ]
  },
  // @ Languages
  languages: [
    {
      code: 'en',
      image: '/images/flags/united-states-of-america.png',
      label: 'English (US)',
      value: 'en-US'
    },
    {
      code: 'pt',
      image: '/images/flags/brazil.png',
      label: 'Português (BR)',
      value: 'pt-BR'
    }
  ],

  // @ Default language
  defaultLanguage: 'en-US',

  // @ SSR — every route is rendered to hydration-ready static HTML at build
  // time (no Node server in production; output stays in dist/spa)
  ssr: {
    enabled: true
  },

  // @ Site URL (used for sitemap.xml generation)
  siteUrl: 'https://docs.bootgly.com'
}
