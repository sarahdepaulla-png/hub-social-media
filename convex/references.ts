import { ConvexError, v } from "convex/values";
import { internalAction, internalMutation, internalQuery, mutation, type MutationCtx, type QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { requireContentEditor } from "./lib/access";
import { downloadImage, findPreview, instagramCleanCover } from "./lib/fetchPreview";
import { platformOf } from "./lib/preview";

/**
 * Referências da peça: o link (ex.: post do Instagram) e a capa dele.
 * A capa é copiada para o storage, porque as imagens do Instagram expiram.
 */

export function normalizeLink(raw: string) {
  const t = raw.trim();
  const link = /^https?:\/\//i.test(t) ? t : `https://${t}`;
  try {
    const u = new URL(link);
    if (u.hostname.endsWith("instagram.com")) u.search = "";
    return u.toString();
  } catch {
    return null;
  }
}

/** Lista para as telas, com a URL da capa. */
export async function referenceList(ctx: QueryCtx, content: Doc<"contents">) {
  return Promise.all(
    (content.references ?? []).map(async (r) => ({
      id: r.id,
      url: r.url,
      status: r.status,
      coverUrl: r.coverId ? await ctx.storage.getUrl(r.coverId) : null,
    })),
  );
}

/** Põe links novos na peça (ignora os repetidos) e agenda a busca das capas. */
export async function addReferenceLinks(ctx: MutationCtx, content: Doc<"contents">, urls: string[]) {
  const current = content.references ?? [];
  const have = new Set(current.map((r) => r.url));
  const fresh: NonNullable<Doc<"contents">["references"]> = [];
  for (const raw of urls) {
    const url = normalizeLink(raw);
    if (!url || have.has(url)) continue;
    have.add(url);
    fresh.push({ id: crypto.randomUUID(), url, status: "buscando" as const, at: Date.now() });
  }
  if (!fresh.length) return 0;
  await ctx.db.patch(content._id, { references: [...current, ...fresh].slice(-12) });
  for (const r of fresh) await ctx.scheduler.runAfter(0, internal.references.fetchCover, { contentId: content._id, refId: r.id });
  return fresh.length;
}

export const add = mutation({
  args: { contentId: v.id("contents"), url: v.string() },
  handler: async (ctx, { contentId, url }) => {
    const { content } = await requireContentEditor(ctx, contentId);
    if (!normalizeLink(url)) throw new ConvexError("Esse link não parece válido.");
    const n = await addReferenceLinks(ctx, content, [url]);
    if (!n) throw new ConvexError("Esse link já está nas referências.");
  },
});

export const remove = mutation({
  args: { contentId: v.id("contents"), refId: v.string() },
  handler: async (ctx, { contentId, refId }) => {
    const { content } = await requireContentEditor(ctx, contentId);
    const r = (content.references ?? []).find((x) => x.id === refId);
    await ctx.db.patch(contentId, { references: (content.references ?? []).filter((x) => x.id !== refId) });
    if (r?.coverId) await ctx.storage.delete(r.coverId).catch(() => undefined);
  },
});

/** Capa enviada à mão, quando o Instagram não libera. */
export const setCover = mutation({
  args: { contentId: v.id("contents"), refId: v.string(), storageId: v.id("_storage") },
  handler: async (ctx, { contentId, refId, storageId }) => {
    const { content } = await requireContentEditor(ctx, contentId);
    await saveCoverOn(ctx, content, refId, storageId);
  },
});

async function saveCoverOn(ctx: MutationCtx, content: Doc<"contents">, refId: string, storageId: Id<"_storage"> | null) {
  const list = content.references ?? [];
  const r = list.find((x) => x.id === refId);
  if (!r) {
    if (storageId) await ctx.storage.delete(storageId);
    return;
  }
  if (storageId && r.coverId) await ctx.storage.delete(r.coverId).catch(() => undefined);
  await ctx.db.patch(content._id, {
    references: list.map((x) =>
      x.id === refId ? { ...x, coverId: storageId ?? x.coverId, status: storageId || x.coverId ? ("ok" as const) : ("falhou" as const) } : x,
    ),
  });
}

export const getRef = internalQuery({
  args: { contentId: v.id("contents"), refId: v.string() },
  handler: async (ctx, { contentId, refId }) => (await ctx.db.get(contentId))?.references?.find((r) => r.id === refId)?.url ?? null,
});

export const saveCover = internalMutation({
  args: { contentId: v.id("contents"), refId: v.string(), storageId: v.optional(v.id("_storage")) },
  handler: async (ctx, { contentId, refId, storageId }) => {
    const content = await ctx.db.get(contentId);
    if (!content) {
      if (storageId) await ctx.storage.delete(storageId);
      return;
    }
    await saveCoverOn(ctx, content, refId, storageId ?? null);
  },
});

export const fetchCover = internalAction({
  args: { contentId: v.id("contents"), refId: v.string() },
  handler: async (ctx, { contentId, refId }) => {
    const link = await ctx.runQuery(internal.references.getRef, { contentId, refId });
    if (!link) return;
    let blob: Blob | null = null;
    try {
      if (platformOf(link) === "instagram") {
        const clean = await instagramCleanCover(link);
        if (clean) blob = await downloadImage(clean);
      }
      if (!blob) {
        const { image } = await findPreview(link);
        if (image) blob = await downloadImage(image);
      }
    } catch {
      blob = null;
    }
    const storageId = blob ? await ctx.storage.store(blob) : undefined;
    await ctx.runMutation(internal.references.saveCover, { contentId, refId, storageId });
  },
});
