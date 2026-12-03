import { ConvexError, v } from "convex/values";
import { mutation } from "./_generated/server";
import { requireContentAccess, requireViewer } from "./lib/access";
import { displayName, logActivity } from "./lib/log";
import { clip, schedulePush } from "./lib/push";

const MAX_AUDIO_SECS = 180;

/** URL para subir o áudio do comentário. Qualquer pessoa com acesso ao Hub pode gravar. */
export const audioUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireViewer(ctx);
    return await ctx.storage.generateUploadUrl();
  },
});

/** Comentário na thread da peça. Admin e cliente respondem. Pode ter ponto marcado na arte e áudio. */
export const add = mutation({
  args: {
    contentId: v.id("contents"),
    body: v.string(),
    parentId: v.optional(v.id("comments")),
    mediaOrder: v.optional(v.number()),
    pinX: v.optional(v.number()),
    pinY: v.optional(v.number()),
    audioId: v.optional(v.id("_storage")),
    audioSecs: v.optional(v.number()),
  },
  handler: async (ctx, { contentId, body, parentId, mediaOrder, pinX, pinY, audioId, audioSecs }) => {
    const { viewer, content } = await requireContentAccess(ctx, contentId);
    const text = body.trim();
    if (!text && !audioId) throw new ConvexError("Escreva algo ou grave um áudio antes de enviar.");
    if (text.length > 4000) throw new ConvexError("Comentário muito longo. Divida em partes.");
    if (parentId) {
      const parent = await ctx.db.get(parentId);
      if (!parent || parent.contentId !== contentId) throw new ConvexError("Comentário original não encontrado.");
    }
    const hasPin = pinX !== undefined && pinY !== undefined;
    if (hasPin && (!mediaOrder || pinX < 0 || pinX > 100 || pinY < 0 || pinY > 100)) {
      throw new ConvexError("Marque o ponto de novo na arte.");
    }
    if (audioId) {
      const meta = await ctx.db.system.get(audioId);
      if (!meta) throw new ConvexError("O áudio não subiu. Grave de novo.");
      if (meta.size > 8 * 1024 * 1024) throw new ConvexError("Áudio muito grande. Grave até 3 minutos.");
    }
    const id = await ctx.db.insert("comments", {
      contentId,
      clientId: content.clientId,
      authorId: viewer._id,
      body: text,
      parentId,
      mediaOrder,
      ...(hasPin ? { pinX: Math.round(pinX * 10) / 10, pinY: Math.round(pinY * 10) / 10 } : {}),
      ...(audioId ? { audioId, audioSecs: Math.min(MAX_AUDIO_SECS, Math.max(0, Math.round(audioSecs ?? 0))) } : {}),
    });
    const what = text ? `"${clip(text, 80)}"` : "um áudio";
    await logActivity(ctx, {
      clientId: content.clientId,
      contentId,
      userId: viewer._id,
      kind: "comentario",
      summary: `Comentou${hasPin ? ` no card ${mediaOrder}` : ""}: ${what}`,
    });

    // Avisa o outro lado no celular.
    const client = await ctx.db.get(content.clientId);
    const studio = viewer.role === "admin";
    if (!(viewer as { viewingAs?: boolean }).viewingAs) {
      await schedulePush(ctx, {
        ...(studio ? { clientId: content.clientId } : { admins: true }),
        exceptUserId: viewer._id,
        title: studio ? `Estúdio comentou: ${content.title}` : `${client?.name ?? displayName(viewer)} comentou: ${content.title}`,
        body: text ? clip(text) : audioId ? "Mandou um áudio" : "Marcou um ponto na arte",
        url: `/w/${client?.slug}/c/${contentId}?aba=comentarios`,
        tag: `peca-${contentId}`,
      });
    }
    return id;
  },
});
