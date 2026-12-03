import { defineSchema, defineTable } from "convex/server";
import { authTables } from "@convex-dev/auth/server";
import { v } from "convex/values";

export const role = v.union(v.literal("admin"), v.literal("cliente"));

export const status = v.union(
  v.literal("ideia"),
  v.literal("producao"),
  v.literal("aguardando"),
  v.literal("ajuste"),
  v.literal("aprovado"),
  v.literal("agendado"),
  v.literal("publicado"),
);

export const platform = v.union(
  v.literal("instagram"),
  v.literal("tiktok"),
  v.literal("youtube"),
  v.literal("linkedin"),
  v.literal("outra"),
);

export const format = v.union(
  v.literal("imagem"),
  v.literal("carrossel"),
  v.literal("reels"),
  v.literal("stories"),
  v.literal("video"),
  v.literal("link"),
);

export const decisionType = v.union(
  v.literal("aprovar"),
  v.literal("aprovar_obs"),
  v.literal("ajuste"),
);

export default defineSchema({
  ...authTables,

  // Usuário do Convex Auth estendido com papel e workspace.
  users: defineTable({
    name: v.optional(v.string()),
    image: v.optional(v.string()),
    email: v.optional(v.string()),
    emailVerificationTime: v.optional(v.number()),
    phone: v.optional(v.string()),
    phoneVerificationTime: v.optional(v.number()),
    isAnonymous: v.optional(v.boolean()),
    role: v.optional(role),
    clientId: v.optional(v.id("clients")),
    photoId: v.optional(v.id("_storage")), // foto da admin na página inicial
    viewAsClientId: v.optional(v.id("clients")), // admin vendo o Hub como a cliente (modo de visualização)
    lastSeenAt: v.optional(v.number()), // última vez online no Hub
    noticesSeenAt: v.optional(v.number()), // admin: até quando já leu os Avisos
  })
    .index("email", ["email"])
    .index("phone", ["phone"])
    .index("by_client", ["clientId"]),

  // Quem pode entrar. Criado pela admin; aplicado no primeiro login.
  invites: defineTable({
    email: v.string(),
    name: v.optional(v.string()),
    role,
    clientId: v.optional(v.id("clients")),
    acceptedAt: v.optional(v.number()),
    token: v.optional(v.string()), // link de acesso sem e-mail: /acesso/<token>
    emailedAt: v.optional(v.number()), // último convite enviado por e-mail
    emailError: v.optional(v.string()),
    emailPending: v.optional(v.boolean()),
  })
    .index("by_email", ["email"])
    .index("by_token", ["token"]),

  clients: defineTable({
    slug: v.string(),
    name: v.string(),
    description: v.optional(v.string()),
    niches: v.array(v.string()),
    accentColor: v.string(),
    secondaryColor: v.optional(v.string()),
    logoId: v.optional(v.id("_storage")),
    photoId: v.optional(v.id("_storage")),
    active: v.boolean(),
    // A equipe da cliente pode editar as peças (legenda, mídia, capa, dados).
    clientCanEdit: v.optional(v.boolean()),
    // Avisos de conteúdo para aprovação.
    whatsapp: v.optional(v.string()), // só números, com DDI (5511999999999)
    notifyApproval: v.optional(v.boolean()), // e-mail automático; vazio = ligado
    instagram: v.optional(v.string()), // @ do perfil, para a prévia do feed
    // Cabeçalho da prévia do feed (editável, como no "Editar perfil" do Instagram).
    igProfile: v.optional(
      v.object({
        name: v.optional(v.string()),
        bio: v.optional(v.string()),
        link: v.optional(v.string()),
        posts: v.optional(v.string()), // vazio = conta sozinho
        followers: v.optional(v.string()),
        following: v.optional(v.string()),
      }),
    ),
    feedShowPlanned: v.optional(v.boolean()), // mostra as peças do calendário no topo da prévia
    folders: v.optional(v.array(v.string())), // pastas criadas no painel do estúdio (ficam mesmo vazias)
    calendarToken: v.optional(v.string()), // link secreto da agenda (.ics) com os posts
    weeklyDigest: v.optional(v.boolean()), // resumo semanal por e-mail; vazio = ligado
  })
    .index("by_slug", ["slug"])
    .index("by_calendar_token", ["calendarToken"]),

  contents: defineTable({
    clientId: v.id("clients"),
    date: v.string(), // AAAA-MM-DD
    time: v.optional(v.string()), // HH:MM
    platform,
    format,
    title: v.string(),
    objective: v.optional(v.string()),
    pillar: v.optional(v.string()),
    status,
    version: v.number(),
    coverId: v.optional(v.id("_storage")),
    coverUrl: v.optional(v.string()),
    // De onde veio a capa: primeira imagem, quadro do vídeo ou enviada à mão.
    coverSource: v.optional(v.union(v.literal("imagem"), v.literal("quadro"), v.literal("manual"))),
    externalUrl: v.optional(v.string()),
    sourceIdeaId: v.optional(v.id("ideas")),
    sourceOpportunityId: v.optional(v.id("opportunities")),
    briefingId: v.optional(v.id("briefings")),
    // Gestão interna do estúdio: com quem está e até quando.
    owner: v.optional(v.string()),
    dueDate: v.optional(v.string()), // AAAA-MM-DD
    importKey: v.optional(v.string()), // peças criadas pela fila de conteúdo (pasta conteudo/)
    // Materiais para a cliente baixar (ex.: direcional de gravação em PDF).
    attachments: v.optional(
      v.array(v.object({ id: v.id("_storage"), name: v.string(), type: v.string(), size: v.optional(v.number()), at: v.number() })),
    ),
    // Referências da peça (link de post do Instagram etc.) com a capa copiada.
    references: v.optional(
      v.array(
        v.object({
          id: v.string(),
          url: v.string(),
          coverId: v.optional(v.id("_storage")),
          status: v.union(v.literal("buscando"), v.literal("ok"), v.literal("falhou")),
          at: v.number(),
        }),
      ),
    ),
    deletedAt: v.optional(v.number()), // na lixeira desde; some de vez 15 dias depois
  })
    .index("by_deleted", ["deletedAt"])
    .index("by_import_key", ["importKey"])
    .index("by_client_date", ["clientId", "date"])
    .index("by_client_status", ["clientId", "status"]),

  media: defineTable({
    contentId: v.id("contents"),
    version: v.number(),
    order: v.number(),
    kind: v.union(v.literal("imagem"), v.literal("video"), v.literal("link")),
    storageId: v.optional(v.id("_storage")),
    url: v.optional(v.string()),
    alt: v.optional(v.string()),
  }).index("by_content_version", ["contentId", "version", "order"]),

  captions: defineTable({
    contentId: v.id("contents"),
    order: v.number(),
    text: v.string(),
    cta: v.optional(v.string()),
    hashtags: v.optional(v.string()),
    notes: v.optional(v.string()),
    chosenBy: v.optional(v.id("users")),
    chosenAt: v.optional(v.number()),
  }).index("by_content", ["contentId", "order"]),

  decisions: defineTable({
    contentId: v.id("contents"),
    clientId: v.id("clients"),
    version: v.number(),
    type: decisionType,
    comment: v.optional(v.string()),
    userId: v.id("users"),
    previousStatus: v.optional(status),
    undoneAt: v.optional(v.number()),
  }).index("by_content", ["contentId"]),

  comments: defineTable({
    contentId: v.id("contents"),
    clientId: v.id("clients"),
    parentId: v.optional(v.id("comments")),
    authorId: v.id("users"),
    body: v.string(),
    mediaOrder: v.optional(v.number()), // card do carrossel citado
    decisionId: v.optional(v.id("decisions")), // comentário que veio junto de uma decisão
    // Ponto marcado na arte (em % da largura e da altura do card).
    pinX: v.optional(v.number()),
    pinY: v.optional(v.number()),
    // Áudio gravado no comentário.
    audioId: v.optional(v.id("_storage")),
    audioSecs: v.optional(v.number()),
  }).index("by_content", ["contentId"]),

  ideas: defineTable({
    clientId: v.id("clients"),
    authorId: v.id("users"),
    title: v.string(),
    description: v.optional(v.string()),
    link: v.optional(v.string()),
    fileId: v.optional(v.id("_storage")),
    status: v.union(v.literal("nova"), v.literal("analise"), v.literal("convertida"), v.literal("arquivada")),
    contentId: v.optional(v.id("contents")),
    opportunityId: v.optional(v.id("opportunities")), // pedido feito a partir de uma data
    adaptation: v.optional(v.string()), // como dá para adaptar a referência
    previewId: v.optional(v.id("_storage")), // imagem tirada do link
    previewTitle: v.optional(v.string()),
    previewStatus: v.optional(v.union(v.literal("pendente"), v.literal("ok"), v.literal("falhou"))),
    likedBy: v.optional(v.array(v.id("users"))),
  }).index("by_client", ["clientId"]),

  // Banco de pautas: o que a cliente quer falar, com formato, mês e anexos.
  pautas: defineTable({
    clientId: v.id("clients"),
    authorId: v.id("users"),
    title: v.string(),
    format: v.optional(format),
    month: v.optional(v.string()), // AAAA-MM; vazio = sem pressa
    notes: v.optional(v.string()), // como eu imagino
    link: v.optional(v.string()),
    files: v.optional(
      v.array(v.object({ id: v.id("_storage"), name: v.string(), type: v.string() })),
    ),
    status: v.union(v.literal("nova"), v.literal("vista"), v.literal("calendario"), v.literal("guardada")),
    studioNote: v.optional(v.string()),
    contentId: v.optional(v.id("contents")),
  })
    .index("by_client", ["clientId"])
    .index("by_status", ["status"]),

  // Conversa em cada cartão do mural de ideias.
  ideaComments: defineTable({
    ideaId: v.id("ideas"),
    clientId: v.id("clients"),
    authorId: v.id("users"),
    body: v.string(),
  }).index("by_idea", ["ideaId"]),

  // Briefing: pedido de conteúdo aberto pela cliente ou pelo estúdio.
  // Entra na esteira e, ao começar a criação, vira uma peça do calendário.
  briefings: defineTable({
    clientId: v.id("clients"),
    authorId: v.id("users"),
    title: v.string(), // o que é o conteúdo
    platform: v.optional(platform),
    format: v.optional(format),
    desiredDate: v.optional(v.string()), // AAAA-MM-DD
    dueDate: v.optional(v.string()), // prazo do estúdio para entregar (AAAA-MM-DD); só a admin vê
    owner: v.optional(v.string()), // com quem está a demanda (Sarita, Mai, Leo...)
    objective: v.optional(v.string()),
    body: v.string(), // o briefing em si
    links: v.array(v.string()),
    status: v.union(v.literal("novo"), v.literal("em_criacao"), v.literal("arquivado")),
    contentId: v.optional(v.id("contents")),
  })
    .index("by_client", ["clientId"])
    .index("by_status", ["status"]),

  // Instagram conectado de cada cliente (API do Instagram, app em modo de desenvolvimento).
  igAccounts: defineTable({
    clientId: v.id("clients"),
    igUserId: v.string(),
    username: v.string(),
    pageName: v.optional(v.string()),
    accountType: v.optional(v.string()),
    pictureUrl: v.optional(v.string()),
    followers: v.optional(v.number()),
    token: v.string(),
    tokenExpiresAt: v.number(),
    connectedAt: v.number(),
    lastSyncAt: v.optional(v.number()),
    lastError: v.optional(v.string()),
  }).index("by_client", ["clientId"]),

  // Link de conexão (vale 7 dias). Sem clientId = a admin conectando com o próprio Facebook.
  igConnectStates: defineTable({
    state: v.string(),
    clientId: v.optional(v.id("clients")),
    expiresAt: v.number(),
    // Contas achadas no login, esperando a escolha de qual cliente é qual.
    candidates: v.optional(
      v.array(
        v.object({
          igUserId: v.string(),
          username: v.string(),
          pageName: v.string(),
          pictureUrl: v.optional(v.string()),
          followers: v.optional(v.number()),
          token: v.string(),
        }),
      ),
    ),
  }).index("by_state", ["state"]),

  // Cada post/reel/story com as métricas mais recentes.
  igPosts: defineTable({
    clientId: v.id("clients"),
    mediaId: v.string(),
    permalink: v.optional(v.string()),
    caption: v.optional(v.string()),
    mediaType: v.string(), // IMAGE, VIDEO, CAROUSEL_ALBUM
    productType: v.optional(v.string()), // FEED, REELS, STORY
    timestamp: v.number(),
    thumbnailUrl: v.optional(v.string()),
    reach: v.optional(v.number()),
    views: v.optional(v.number()),
    likes: v.optional(v.number()),
    comments: v.optional(v.number()),
    saved: v.optional(v.number()),
    shares: v.optional(v.number()),
    interactions: v.optional(v.number()),
    insightsAt: v.optional(v.number()),
    contentId: v.optional(v.id("contents")),
  })
    .index("by_media", ["mediaId"])
    .index("by_client_time", ["clientId", "timestamp"]),

  // Seguidores por dia, para medir crescimento.
  igFollowers: defineTable({
    clientId: v.id("clients"),
    date: v.string(), // AAAA-MM-DD
    followers: v.number(),
  }).index("by_client_date", ["clientId", "date"]),

  // Chaves da fila de conteúdo apagadas de vez: o próximo deploy não recria.
  importTombstones: defineTable({ key: v.string() }).index("by_key", ["key"]),

  // Biblioteca de datas. Sem clientId = vale para todo cliente dos nichos listados.
  opportunities: defineTable({
    date: v.string(), // AAAA-MM-DD; para "mês todo", use o dia 01 e allMonth
    allMonth: v.optional(v.boolean()),
    title: v.string(),
    hint: v.optional(v.string()),
    niches: v.array(v.string()),
    clientId: v.optional(v.id("clients")),
  }).index("by_date", ["date"]),

  activity: defineTable({
    clientId: v.id("clients"),
    contentId: v.optional(v.id("contents")),
    userId: v.id("users"),
    kind: v.string(), // status, decisao, comentario, versao, edicao, ideia
    summary: v.string(),
    before: v.optional(v.any()),
    after: v.optional(v.any()),
  })
    .index("by_content", ["contentId"])
    .index("by_client", ["clientId"]),
  // Recados do estúdio no Hub (o chat que abre sozinho): quem viu e o que respondeu.
  noticeReads: defineTable({
    key: v.string(),
    userId: v.id("users"),
    clientId: v.id("clients"),
    seenAt: v.number(),
    answer: v.optional(v.union(v.literal("continuar"), v.literal("pensar"))),
    answeredAt: v.optional(v.number()),
  })
    .index("by_user_key", ["userId", "key"])
    .index("by_key", ["key"]),
  // Perfil da cliente (só o estúdio vê): pastas com links, acessos, arquivos e notas.
  profileItems: defineTable({
    clientId: v.id("clients"),
    folder: v.string(),
    kind: v.union(v.literal("link"), v.literal("acesso"), v.literal("arquivo"), v.literal("nota")),
    title: v.string(),
    url: v.optional(v.string()),
    login: v.optional(v.string()),
    secret: v.optional(v.string()),
    note: v.optional(v.string()),
    file: v.optional(v.object({ id: v.id("_storage"), name: v.string(), type: v.string() })),
    updatedAt: v.number(),
  }).index("by_client", ["clientId"]),
  // E-mail "tem conteúdo para aprovar": junta as peças enviadas em poucos minutos num aviso só.
  approvalNotices: defineTable({
    clientId: v.id("clients"),
    contentIds: v.array(v.id("contents")),
    sendAt: v.number(),
    sentAt: v.optional(v.number()),
    sentTo: v.optional(v.array(v.string())),
    error: v.optional(v.string()),
  }).index("by_client", ["clientId"]),
  // Posts que já estão no perfil (prints subidos pelo estúdio) para a prévia do feed.
  feedPosts: defineTable({
    clientId: v.id("clients"),
    storageId: v.id("_storage"),
    position: v.number(), // 1 = mais recente (topo do feed)
    kind: v.optional(v.union(v.literal("post"), v.literal("carrossel"), v.literal("reels"))),
    extraIds: v.optional(v.array(v.id("_storage"))), // demais cards do carrossel
    isVideo: v.optional(v.boolean()),
    // Enquadramento na grade: zoom (1 = original) e ponto focal em % (50/50 = centro).
    zoom: v.optional(v.number()),
    focusX: v.optional(v.number()),
    focusY: v.optional(v.number()),
    pinnedAt: v.optional(v.number()), // fixado no topo do perfil (até 3)
  }).index("by_client", ["clientId"]),
  // Plano do mês: o "vision board" que a cliente aprova antes das peças (tema, caminho, calendário).
  monthPlans: defineTable({
    clientId: v.id("clients"),
    month: v.string(), // AAAA-MM
    theme: v.string(), // frase grande da capa
    concept: v.optional(v.string()),
    mood: v.optional(v.string()), // clima em poucas palavras
    palette: v.array(v.string()), // cores em hex
    moodPhrases: v.array(v.string()), // frases do moodboard tipográfico
    moodIds: v.array(v.id("_storage")), // imagens do moodboard
    goals: v.array(v.object({ title: v.string(), how: v.optional(v.string()) })),
    phases: v.array(
      v.object({
        name: v.string(),
        start: v.string(), // AAAA-MM-DD
        end: v.string(),
        intent: v.optional(v.string()),
        stories: v.optional(v.string()),
      }),
    ),
    // Destaque do mês: um fio de peças de um pilar (ex.: "Novo espaço").
    highlight: v.optional(v.object({ title: v.string(), text: v.optional(v.string()), pillar: v.string() })),
    needs: v.array(v.object({ text: v.string(), due: v.optional(v.string()), done: v.boolean() })),
    // Por peça: frase da capa (rascunho), nota de briefing e se é essencial.
    pieces: v.array(
      v.object({
        contentId: v.id("contents"),
        hook: v.optional(v.string()),
        about: v.optional(v.string()), // do que o post fala, em uma ou duas frases
        note: v.optional(v.string()),
        essential: v.optional(v.boolean()),
      }),
    ),
    status: v.union(v.literal("rascunho"), v.literal("aguardando"), v.literal("aprovado"), v.literal("ajuste")),
    sentAt: v.optional(v.number()),
    decision: v.optional(
      v.object({ userId: v.id("users"), name: v.string(), at: v.number(), comment: v.optional(v.string()) }),
    ),
    importKey: v.optional(v.string()),
    // E-mail "seu plano está pronto" para a cliente.
    readyMail: v.optional(v.object({ at: v.number(), to: v.optional(v.array(v.string())), error: v.optional(v.string()) })),
    updatedAt: v.number(),
  }).index("by_client_month", ["clientId", "month"]),
  // Histórico de versões: cópia de como estava ANTES de cada mudança (para restaurar).
  revisions: defineTable({
    clientId: v.id("clients"),
    kind: v.union(v.literal("briefing"), v.literal("conteudo"), v.literal("legendas"), v.literal("plano")),
    targetId: v.string(), // id do briefing, da peça ou do plano
    label: v.string(), // título na época
    reason: v.string(), // "Antes de editar", "Antes de apagar"...
    userId: v.optional(v.id("users")),
    data: v.any(),
  })
    .index("by_target", ["targetId"])
    .index("by_client_kind", ["clientId", "kind"]),
  // Celulares e computadores que aceitaram receber notificação.
  pushSubs: defineTable({
    userId: v.id("users"),
    endpoint: v.string(),
    p256dh: v.string(),
    auth: v.string(),
    device: v.optional(v.string()),
    lastOkAt: v.optional(v.number()),
  })
    .index("by_user", ["userId"])
    .index("by_endpoint", ["endpoint"]),
  // Cópia de segurança diária de tudo (arquivo JSON no storage).
  backups: defineTable({
    storageId: v.id("_storage"),
    counts: v.any(),
    bytes: v.number(),
  }),
});
