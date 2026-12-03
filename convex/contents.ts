import { referenceList } from "./references";
import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { cleanDue, cleanOwner } from "./lib/team";
import { queueApprovalNotice } from "./lib/notify";
import { canEditContent, requireAdmin, requireClientBySlug, requireContentAccess, requireContentEditor } from "./lib/access";
import { displayName, logActivity } from "./lib/log";
import { saveRevision } from "./lib/revisions";
import { clip, schedulePush } from "./lib/push";
import { TRASH_MS, UNDO_WINDOW_MS, alive, toCard } from "./lib/content";
import { internalMutation } from "./_generated/server";
import { decisionType, format, platform, status } from "./schema";


const STATUS_LABEL: Record<Doc<"contents">["status"], string> = {
  ideia: "Ideia",
  producao: "Em produção",
  aguardando: "Aguardando aprovação",
  ajuste: "Ajuste solicitado",
  aprovado: "Aprovado",
  agendado: "Agendado",
  publicado: "Publicado",
};

const DECISION_LABEL: Record<Doc<"decisions">["type"], string> = {
  aprovar: "Aprovado",
  aprovar_obs: "Aprovado com observação",
  ajuste: "Ajuste solicitado",
};

/** A peça completa, do jeito que a tela de Conteúdo precisa. */
async function lastNotice(ctx: QueryCtx, clientId: Id<"clients">, contentId: Id<"contents">) {
  const all = await ctx.db
    .query("approvalNotices")
    .withIndex("by_client", (q) => q.eq("clientId", clientId))
    .collect();
  const n = all.filter((x) => x.contentIds.includes(contentId)).sort((a, b) => b._creationTime - a._creationTime)[0];
  return n ? { sendAt: n.sendAt, sentAt: n.sentAt ?? null, sentTo: n.sentTo ?? [], error: n.error ?? null } : null;
}

export const get = query({
  args: { contentId: v.id("contents") },
  handler: async (ctx, { contentId }) => {
    const { viewer, content, client } = await requireContentAccess(ctx, contentId);

    const media = await ctx.db
      .query("media")
      .withIndex("by_content_version", (q) => q.eq("contentId", contentId).eq("version", content.version))
      .collect();
    const mediaOut = await Promise.all(
      media.map(async (m) => ({
        _id: m._id,
        order: m.order,
        kind: m.kind,
        alt: m.alt ?? null,
        url: m.storageId ? await ctx.storage.getUrl(m.storageId) : (m.url ?? null),
      })),
    );

    const captions = await ctx.db
      .query("captions")
      .withIndex("by_content", (q) => q.eq("contentId", contentId))
      .collect();

    const decisions = await ctx.db
      .query("decisions")
      .withIndex("by_content", (q) => q.eq("contentId", contentId))
      .order("desc")
      .collect();
    const lastDecision = decisions.find((d) => !d.undoneAt && d.version === content.version) ?? null;
    const decisionUser = lastDecision ? await ctx.db.get(lastDecision.userId) : null;

    const comments = await ctx.db
      .query("comments")
      .withIndex("by_content", (q) => q.eq("contentId", contentId))
      .collect();
    const authors = new Map<string, Doc<"users"> | null>();
    for (const c of comments) {
      if (!authors.has(c.authorId)) authors.set(c.authorId, await ctx.db.get(c.authorId));
    }

    // Próxima peça esperando decisão, para o botão "Ver o próximo".
    const waiting = await ctx.db
      .query("contents")
      .withIndex("by_client_status", (q) => q.eq("clientId", client._id).eq("status", "aguardando"))
      .collect();
    const queue = waiting.filter((c) => c._id !== contentId && alive(c)).sort((a, b) => a.date.localeCompare(b.date));

    // O briefing é bastidor do estúdio: na aprovação, a cliente vê só a versão final.
    const brief = content.briefingId && viewer.role === "admin" ? await ctx.db.get(content.briefingId) : null;
    const briefAuthor = brief ? await ctx.db.get(brief.authorId) : null;

    return {
      viewer: { _id: viewer._id, role: viewer.role!, canEdit: canEditContent(viewer, client) },
      client: {
        slug: client.slug,
        name: client.name,
        accentColor: client.accentColor,
        instagram: client.instagram ?? null,
        photoUrl: client.photoId ? await ctx.storage.getUrl(client.photoId) : null,
        whatsapp: viewer.role === "admin" ? (client.whatsapp ?? null) : null,
      },
      // Último aviso de aprovação desta peça (só a admin vê).
      notice: viewer.role === "admin" ? await lastNotice(ctx, client._id, contentId) : null,
      content: {
        _id: content._id,
        date: content.date,
        time: content.time ?? null,
        platform: content.platform,
        format: content.format,
        title: content.title,
        objective: content.objective ?? null,
        pillar: content.pillar ?? null,
        status: content.status,
        version: content.version,
        externalUrl: content.externalUrl ?? null,
        coverUrl: content.coverId ? await ctx.storage.getUrl(content.coverId) : (content.coverUrl ?? null),
        coverSource: content.coverSource ?? null,
        attachments: await attachmentList(ctx, content),
        references: await referenceList(ctx, content),
        deletedAt: content.deletedAt ?? null,
        // Gestão interna: só a admin vê.
        dueDate: content.dueDate ?? null,
        owner: content.owner ?? null,
      },
      briefing: brief && {
        _id: brief._id,
        objective: brief.objective ?? null,
        body: brief.body,
        links: brief.links,
        desiredDate: brief.desiredDate ?? null,
        authorName: briefAuthor?.role === "admin" ? "Estúdio" : (briefAuthor?.name ?? briefAuthor?.email?.split("@")[0] ?? "Cliente"),
        at: brief._creationTime,
      },
      media: mediaOut.sort((a, b) => a.order - b.order),
      captions: captions
        .sort((a, b) => a.order - b.order)
        .map((c) => ({
          _id: c._id,
          order: c.order,
          text: c.text,
          cta: c.cta ?? null,
          hashtags: c.hashtags ?? null,
          notes: c.notes ?? null,
          chosen: !!c.chosenBy,
        })),
      decision: lastDecision && {
        _id: lastDecision._id,
        type: lastDecision.type,
        label: DECISION_LABEL[lastDecision.type],
        comment: lastDecision.comment ?? null,
        at: lastDecision._creationTime,
        userName: displayName(decisionUser),
        isMine: lastDecision.userId === viewer._id,
      },
      comments: await Promise.all(comments.map(async (c) => {
        const author = authors.get(c.authorId) ?? null;
        return {
          pinX: c.pinX ?? null,
          pinY: c.pinY ?? null,
          audioUrl: c.audioId ? await ctx.storage.getUrl(c.audioId) : null,
          audioSecs: c.audioSecs ?? null,
          _id: c._id,
          parentId: c.parentId ?? null,
          body: c.body,
          at: c._creationTime,
          mediaOrder: c.mediaOrder ?? null,
          decisionLabel: c.decisionId ? (DECISION_LABEL[decisions.find((d) => d._id === c.decisionId)?.type ?? "aprovar"] ?? null) : null,
          author: { name: displayName(author), role: author?.role ?? "cliente" },
          isMine: c.authorId === viewer._id,
        };
      })),
      queue: { remaining: queue.length, nextId: queue[0]?._id ?? null },
    };
  },
});

/** Antes e depois: imagens da versão anterior e da atual, card a card. */
export const compare = query({
  args: { contentId: v.id("contents") },
  handler: async (ctx, { contentId }) => {
    const { content } = await requireContentAccess(ctx, contentId);
    const all = await ctx.db
      .query("media")
      .withIndex("by_content_version", (q) => q.eq("contentId", contentId))
      .collect();
    const previous = Math.max(-1, ...all.filter((m) => m.version < content.version).map((m) => m.version));
    if (previous < 0) return null;
    const pick = async (version: number) =>
      Promise.all(
        all
          .filter((m) => m.version === version)
          .sort((a, b) => a.order - b.order)
          .map(async (m) => ({
            kind: m.kind,
            storageId: m.storageId ?? null,
            url: m.storageId ? await ctx.storage.getUrl(m.storageId) : (m.url ?? null),
          })),
      );
    const before = await pick(previous);
    const after = await pick(content.version);
    const cards = [];
    for (let i = 0; i < Math.max(before.length, after.length); i++) {
      const b = before[i];
      const a = after[i];
      cards.push({
        number: i + 1,
        before: b && b.kind === "imagem" ? b.url : null,
        after: a && a.kind === "imagem" ? a.url : null,
        changed: !b || !a || b.storageId !== a.storageId || b.url !== a.url,
      });
    }
    return { beforeVersion: previous, afterVersion: content.version, cards };
  },
});

/** Histórico da peça: alterações, decisões, comentários, versões. */
export const history = query({
  args: { contentId: v.id("contents") },
  handler: async (ctx, { contentId }) => {
    await requireContentAccess(ctx, contentId);
    const items = await ctx.db
      .query("activity")
      .withIndex("by_content", (q) => q.eq("contentId", contentId))
      .order("desc")
      .take(100);
    const out = [];
    for (const a of items) {
      const user = await ctx.db.get(a.userId);
      out.push({ _id: a._id, kind: a.kind, summary: a.summary, at: a._creationTime, userName: displayName(user) });
    }
    return out;
  },
});

/** Aprovar, aprovar com observação ou solicitar ajuste. Tudo fica registrado. */
export const decide = mutation({
  args: { contentId: v.id("contents"), type: decisionType, comment: v.optional(v.string()), mediaOrder: v.optional(v.number()) },
  handler: async (ctx, { contentId, type, comment, mediaOrder }) => {
    const { viewer, content } = await requireContentAccess(ctx, contentId);
    if ((viewer as { viewingAs?: boolean }).viewingAs) {
      throw new ConvexError("Você está vendo como a cliente. Aprovar e pedir ajuste ficam com ela.");
    }
    if (content.status !== "aguardando") {
      throw new ConvexError("Esta peça não está esperando decisão.");
    }
    const text = comment?.trim() || undefined;
    if (type !== "aprovar" && !text) {
      throw new ConvexError(type === "ajuste" ? "Conte o que precisa mudar." : "Escreva a sua observação.");
    }
    const next: Doc<"contents">["status"] = type === "ajuste" ? "ajuste" : "aprovado";

    const decisionId = await ctx.db.insert("decisions", {
      contentId,
      clientId: content.clientId,
      version: content.version,
      type,
      comment: text,
      userId: viewer._id,
      previousStatus: content.status,
    });
    await ctx.db.patch(contentId, { status: next });
    if (text) {
      await ctx.db.insert("comments", {
        contentId,
        clientId: content.clientId,
        authorId: viewer._id,
        body: text,
        decisionId,
        mediaOrder,
      });
    }
    await logActivity(ctx, {
      clientId: content.clientId,
      contentId,
      userId: viewer._id,
      kind: "decisao",
      summary: `${DECISION_LABEL[type]} na versão ${content.version}${text ? `: "${text}"` : ""}`,
      before: content.status,
      after: next,
    });
    if (viewer.role === "cliente") {
      const client = await ctx.db.get(content.clientId);
      await schedulePush(ctx, {
        admins: true,
        title: `${client?.name ?? "Cliente"}: ${DECISION_LABEL[type].toLowerCase()}`,
        body: text ? `${content.title}: "${clip(text, 70)}"` : content.title,
        url: `/w/${client?.slug}/c/${contentId}`,
        tag: `peca-${contentId}`,
      });
    }
    return { decisionId };
  },
});

/** Desfazer a própria decisão nos primeiros 10 minutos. */
export const undoDecision = mutation({
  args: { decisionId: v.id("decisions") },
  handler: async (ctx, { decisionId }) => {
    const decision = await ctx.db.get(decisionId);
    if (!decision) throw new ConvexError("Decisão não encontrada.");
    const { viewer, content } = await requireContentAccess(ctx, decision.contentId);
    if (decision.userId !== viewer._id) throw new ConvexError("Só quem decidiu pode desfazer.");
    if (decision.undoneAt) return;
    if (Date.now() - decision._creationTime > UNDO_WINDOW_MS) {
      throw new ConvexError("Passou o tempo para desfazer. Comente na peça e o estúdio ajusta.");
    }
    if (content.version !== decision.version) throw new ConvexError("O estúdio já subiu outra versão.");

    await ctx.db.patch(decisionId, { undoneAt: Date.now() });
    await ctx.db.patch(content._id, { status: decision.previousStatus ?? "aguardando" });
    const linked = await ctx.db
      .query("comments")
      .withIndex("by_content", (q) => q.eq("contentId", content._id))
      .collect();
    for (const c of linked.filter((c) => c.decisionId === decisionId)) await ctx.db.delete(c._id);
    await logActivity(ctx, {
      clientId: content.clientId,
      contentId: content._id,
      userId: viewer._id,
      kind: "decisao",
      summary: `Desfez "${DECISION_LABEL[decision.type]}"`,
    });
  },
});

export const chooseCaption = mutation({
  args: { captionId: v.id("captions") },
  handler: async (ctx, { captionId }) => {
    const caption = await ctx.db.get(captionId);
    if (!caption) throw new ConvexError("Legenda não encontrada.");
    const { viewer, content } = await requireContentAccess(ctx, caption.contentId);
    if (caption.chosenBy) return;
    const all = await ctx.db
      .query("captions")
      .withIndex("by_content", (q) => q.eq("contentId", caption.contentId))
      .collect();
    for (const c of all) {
      if (c._id === captionId) await ctx.db.patch(c._id, { chosenBy: viewer._id, chosenAt: Date.now() });
      else if (c.chosenBy) await ctx.db.patch(c._id, { chosenBy: undefined, chosenAt: undefined });
    }
    await logActivity(ctx, {
      clientId: content.clientId,
      contentId: content._id,
      userId: viewer._id,
      kind: "legenda",
      summary: `Escolheu a legenda opção ${caption.order}`,
    });
  },
});

/* ---------- Admin ---------- */

const editable = {
  date: v.optional(v.string()),
  time: v.optional(v.string()),
  platform: v.optional(platform),
  format: v.optional(format),
  title: v.optional(v.string()),
  objective: v.optional(v.string()),
  pillar: v.optional(v.string()),
  externalUrl: v.optional(v.string()),
};

const FIELD_LABEL: Record<string, string> = {
  date: "data",
  time: "horário",
  platform: "plataforma",
  format: "formato",
  title: "tema",
  objective: "objetivo",
  pillar: "pilar",
  externalUrl: "link",
};

export const create = mutation({
  args: {
    clientSlug: v.string(),
    date: v.string(),
    title: v.string(),
    platform,
    format,
    sourceIdeaId: v.optional(v.id("ideas")),
    sourceOpportunityId: v.optional(v.id("opportunities")),
    // Briefing escrito junto, na mesma tela. Vazio = a peça nasce sem briefing.
    briefing: v.optional(v.object({ objective: v.optional(v.string()), body: v.string(), links: v.array(v.string()) })),
    owner: v.optional(v.string()),
    dueDate: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    // Admin, ou a equipe da cliente com edição liberada (ex.: Entalpia) criando post direto no calendário.
    const { viewer: admin, client } = await requireClientBySlug(ctx, args.clientSlug);
    if (!canEditContent(admin, client)) throw new ConvexError("Só a administradora cria conteúdos.");
    const brief = args.briefing && args.briefing.body.trim() ? args.briefing : null;
    let due: string | undefined;
    try {
      due = cleanDue(args.dueDate);
    } catch {
      throw new ConvexError("Prazo inválido.");
    }
    const owner = cleanOwner(args.owner);
    const briefLinks = (brief?.links ?? []).map((l) => l.trim()).filter(Boolean).slice(0, 10);
    for (const l of briefLinks) {
      if (!/^https?:\/\/\S+$/i.test(l)) throw new ConvexError(`Link precisa começar com https:// (${l.slice(0, 40)})`);
    }
    const contentId = await ctx.db.insert("contents", {
      clientId: client._id,
      date: args.date,
      title: args.title.trim() || "Sem título",
      platform: args.platform,
      format: args.format,
      status: "producao",
      version: 1,
      sourceIdeaId: args.sourceIdeaId,
      sourceOpportunityId: args.sourceOpportunityId,
      dueDate: due,
      owner,
    });
    if (brief) {
      const briefingId = await ctx.db.insert("briefings", {
        clientId: client._id,
        authorId: admin._id,
        status: "em_criacao",
        contentId,
        title: args.title.trim().slice(0, 160) || "Sem título",
        platform: args.platform,
        format: args.format,
        desiredDate: args.date,
        objective: brief.objective?.trim() || undefined,
        dueDate: due,
        owner,
        body: brief.body.trim().slice(0, 6000),
        links: briefLinks,
      });
      await ctx.db.patch(contentId, { briefingId });
    }
    let origin = "";
    if (args.sourceIdeaId) {
      const idea = await ctx.db.get(args.sourceIdeaId);
      if (idea && idea.clientId === client._id) {
        await ctx.db.patch(idea._id, { status: "convertida", contentId });
        origin = ` a partir da ideia "${idea.title}"`;
      }
    } else if (args.sourceOpportunityId) {
      const opp = await ctx.db.get(args.sourceOpportunityId);
      if (opp) origin = ` a partir da data "${opp.title}"`;
      // Pedido da cliente sobre esta data vira "convertida" também.
      const asked = await ctx.db
        .query("ideas")
        .withIndex("by_client", (q) => q.eq("clientId", client._id))
        .collect();
      for (const i of asked.filter((i) => i.opportunityId === args.sourceOpportunityId && i.status !== "convertida")) {
        await ctx.db.patch(i._id, { status: "convertida", contentId });
      }
    }
    await logActivity(ctx, { clientId: client._id, contentId, userId: admin._id, kind: "criacao", summary: `Criou o conteúdo${origin}` });
    return contentId;
  },
});

export const update = mutation({
  args: { contentId: v.id("contents"), ...editable },
  handler: async (ctx, { contentId, ...patch }) => {
    const { viewer: admin, content } = await requireContentEditor(ctx, contentId);
    const changed = Object.entries(patch).filter(
      ([k, val]) => val !== undefined && content[k as keyof typeof content] !== val,
    );
    if (changed.length === 0) return;
    await saveRevision(ctx, { clientId: content.clientId, kind: "conteudo", targetId: contentId, label: content.title, reason: "Antes de editar a ficha", data: content });
    await ctx.db.patch(contentId, Object.fromEntries(changed));
    await logActivity(ctx, {
      clientId: content.clientId,
      contentId,
      userId: admin._id,
      kind: "edicao",
      summary: `Alterou ${changed.map(([k]) => FIELD_LABEL[k] ?? k).join(", ")}`,
      before: Object.fromEntries(changed.map(([k]) => [k, content[k as keyof typeof content]])),
      after: Object.fromEntries(changed),
    });
  },
});

/** Responsável e prazo da peça (e do briefing ligado a ela). */
export const setTask = mutation({
  args: { contentId: v.id("contents"), owner: v.optional(v.string()), dueDate: v.optional(v.string()) },
  handler: async (ctx, { contentId, owner, dueDate }) => {
    // Liberado para todos que acessam a cliente: admin, equipe e cliente.
    const { content } = await requireContentAccess(ctx, contentId);
    let due: string | undefined;
    try {
      due = cleanDue(dueDate);
    } catch {
      throw new ConvexError("Prazo inválido.");
    }
    const patch = { owner: cleanOwner(owner), dueDate: due };
    if (patch.owner !== content.owner || patch.dueDate !== content.dueDate) {
      await saveRevision(ctx, { clientId: content.clientId, kind: "conteudo", targetId: contentId, label: content.title, reason: "Antes de mudar responsável e prazo", data: content });
    }
    await ctx.db.patch(contentId, patch);
    if (content.briefingId && (await ctx.db.get(content.briefingId))) await ctx.db.patch(content.briefingId, patch);
  },
});

export const setStatus = mutation({
  args: { contentId: v.id("contents"), status },
  handler: async (ctx, { contentId, status: next }) => {
    const admin = await requireAdmin(ctx);
    const content = await ctx.db.get(contentId);
    if (!content) throw new ConvexError("Conteúdo não encontrado.");
    if (content.status === next) return;
    if (next === "aguardando") await assertReady(ctx, content);
    await ctx.db.patch(contentId, { status: next });
    if (next === "aguardando") await queueApprovalNotice(ctx, content.clientId, contentId);
    await logActivity(ctx, {
      clientId: content.clientId,
      contentId,
      userId: admin._id,
      kind: "status",
      summary: `Status: ${STATUS_LABEL[content.status]} para ${STATUS_LABEL[next]}`,
      before: content.status,
      after: next,
    });
  },
});

/** Só manda para aprovação o que tem algo para ver. */
async function assertReady(ctx: MutationCtx, content: Doc<"contents">) {
  const media = await ctx.db
    .query("media")
    .withIndex("by_content_version", (q) => q.eq("contentId", content._id).eq("version", content.version))
    .first();
  if (!media && !content.externalUrl) {
    throw new ConvexError("Adicione ao menos uma mídia ou um link antes de enviar para aprovação.");
  }
}

/** Nova versão depois de um ajuste. A anterior fica guardada. */
export const newVersion = mutation({
  args: { contentId: v.id("contents"), copyMedia: v.boolean() },
  handler: async (ctx, { contentId, copyMedia }) => {
    const admin = await requireAdmin(ctx);
    const content = await ctx.db.get(contentId);
    if (!content) throw new ConvexError("Conteúdo não encontrado.");
    const version = content.version + 1;
    if (copyMedia) {
      const media = await ctx.db
        .query("media")
        .withIndex("by_content_version", (q) => q.eq("contentId", contentId).eq("version", content.version))
        .collect();
      for (const { _id, _creationTime, ...m } of media) {
        void _id;
        void _creationTime;
        await ctx.db.insert("media", { ...m, version });
      }
    }
    await ctx.db.patch(contentId, { version, status: "producao" });
    await logActivity(ctx, {
      clientId: content.clientId,
      contentId,
      userId: admin._id,
      kind: "versao",
      summary: `Abriu a versão ${version}`,
    });
    return version;
  },
});

/** Manda para a lixeira. A peça some das telas e fica 15 dias guardada. */
export const trash = mutation({
  args: { contentId: v.id("contents") },
  handler: async (ctx, { contentId }) => {
    const admin = await requireAdmin(ctx);
    const content = await ctx.db.get(contentId);
    if (!content || content.deletedAt) return;
    await ctx.db.patch(contentId, { deletedAt: Date.now() });
    await logActivity(ctx, { clientId: content.clientId, contentId, userId: admin._id, kind: "edicao", summary: "Mandou para a lixeira" });
  },
});

export const restore = mutation({
  args: { contentId: v.id("contents") },
  handler: async (ctx, { contentId }) => {
    const admin = await requireAdmin(ctx);
    const content = await ctx.db.get(contentId);
    if (!content || !content.deletedAt) return;
    await ctx.db.patch(contentId, { deletedAt: undefined });
    await logActivity(ctx, { clientId: content.clientId, contentId, userId: admin._id, kind: "edicao", summary: "Restaurou da lixeira" });
  },
});

/** O que está na lixeira, com quantos dias faltam para sumir. */
export const trashList = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const rows = await ctx.db
      .query("contents")
      .withIndex("by_deleted", (q) => q.gt("deletedAt", 0))
      .order("desc")
      .collect();
    const out = [];
    for (const c of rows) {
      const client = await ctx.db.get(c.clientId);
      if (!client) continue;
      const left = Math.max(0, Math.ceil((c.deletedAt! + TRASH_MS - Date.now()) / 86_400_000));
      out.push({
        ...(await toCard(ctx, c)),
        client: { slug: client.slug, name: client.name, accentColor: client.accentColor },
        deletedAt: c.deletedAt!,
        daysLeft: left,
      });
    }
    return out;
  },
});

/** Todo dia: apaga de vez o que passou 15 dias na lixeira. */
export const purgeExpired = internalMutation({
  args: {},
  handler: async (ctx) => {
    const limit = Date.now() - TRASH_MS;
    const old = await ctx.db
      .query("contents")
      .withIndex("by_deleted", (q) => q.gt("deletedAt", 0).lt("deletedAt", limit))
      .collect();
    for (const c of old) await purge(ctx, c);
    return old.length;
  },
});

/** Apagar de vez, sem esperar os 15 dias (botão da lixeira). */
export const remove = mutation({
  args: { contentId: v.id("contents") },
  handler: async (ctx, { contentId }) => {
    await requireAdmin(ctx);
    const content = await ctx.db.get(contentId);
    if (!content) return;
    await purge(ctx, content);
  },
});

async function purge(ctx: MutationCtx, content: Doc<"contents">) {
  const contentId = content._id;
  const oldCaptions = await ctx.db.query("captions").withIndex("by_content", (q) => q.eq("contentId", contentId)).collect();
  await saveRevision(ctx, { clientId: content.clientId, kind: "conteudo", targetId: contentId, label: content.title, reason: "Antes de apagar de vez", data: { ...content, captions: oldCaptions } });
  const rows: { _id: Id<"media"> | Id<"captions"> | Id<"comments"> | Id<"decisions"> }[] = [
    ...(await ctx.db.query("media").withIndex("by_content_version", (q) => q.eq("contentId", contentId)).collect()),
    ...(await ctx.db.query("captions").withIndex("by_content", (q) => q.eq("contentId", contentId)).collect()),
    ...(await ctx.db.query("comments").withIndex("by_content", (q) => q.eq("contentId", contentId)).collect()),
    ...(await ctx.db.query("decisions").withIndex("by_content", (q) => q.eq("contentId", contentId)).collect()),
  ];
  for (const r of rows) await ctx.db.delete(r._id);
  // O briefing volta para a esteira se a peça for apagada.
  if (content.briefingId) {
    const brief = await ctx.db.get(content.briefingId);
    if (brief?.contentId === contentId) await ctx.db.patch(brief._id, { status: "novo", contentId: undefined });
  }
  if (content.coverId && (content.coverSource === "manual" || content.coverSource === "quadro")) {
    await ctx.storage.delete(content.coverId);
  }
  // Pauta que virou esta peça volta para o banco.
  const pautas = await ctx.db
    .query("pautas")
    .withIndex("by_client", (q) => q.eq("clientId", content.clientId))
    .collect();
  for (const p of pautas.filter((p) => p.contentId === contentId)) {
    await ctx.db.patch(p._id, { status: "vista", contentId: undefined });
  }
  // Peça da fila de conteúdo: o próximo deploy não deve recriar.
  if (content.importKey) await ctx.db.insert("importTombstones", { key: content.importKey });
  await ctx.db.delete(contentId);
}

/** Materiais da peça com o link de download. */
export async function attachmentList(ctx: QueryCtx, content: Doc<"contents">) {
  return Promise.all(
    (content.attachments ?? []).map(async (a) => ({ id: a.id, name: a.name, type: a.type, size: a.size ?? null, at: a.at, url: await ctx.storage.getUrl(a.id) })),
  );
}

/** Anexa materiais para a cliente baixar (direcional, roteiro, referência). */
export const addAttachments = mutation({
  args: {
    contentId: v.id("contents"),
    files: v.array(v.object({ id: v.id("_storage"), name: v.string(), type: v.string(), size: v.optional(v.number()) })),
  },
  handler: async (ctx, { contentId, files }) => {
    const { viewer, content } = await requireContentEditor(ctx, contentId);
    const now = Date.now();
    const list = [...(content.attachments ?? []), ...files.slice(0, 20).map((f) => ({ ...f, name: f.name.slice(0, 160), at: now }))];
    await ctx.db.patch(contentId, { attachments: list.slice(-30) });
    await logActivity(ctx, {
      clientId: content.clientId,
      contentId,
      userId: viewer._id,
      kind: "midia",
      summary: files.length === 1 ? `Anexou ${files[0].name.slice(0, 80)}` : `Anexou ${files.length} materiais`,
    });
  },
});

/** Tira um material da peça. */
export const removeAttachment = mutation({
  args: { contentId: v.id("contents"), id: v.id("_storage") },
  handler: async (ctx, { contentId, id }) => {
    const { content } = await requireContentEditor(ctx, contentId);
    await ctx.db.patch(contentId, { attachments: (content.attachments ?? []).filter((a) => a.id !== id) });
    await ctx.storage.delete(id).catch(() => undefined);
  },
});
