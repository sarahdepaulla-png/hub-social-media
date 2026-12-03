import { v } from "convex/values";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { getRealUser, requireViewer } from "./lib/access";

/** Chave pública das notificações (o navegador precisa dela para se inscrever). */
export const publicKey = query({
  args: {},
  handler: async () => process.env.VAPID_PUBLIC_KEY ?? null,
});

/** Este aparelho está inscrito? */
export const status = query({
  args: { endpoint: v.optional(v.string()) },
  handler: async (ctx, { endpoint }) => {
    const user = await getRealUser(ctx);
    if (!user || !endpoint) return { subscribed: false };
    const sub = await ctx.db.query("pushSubs").withIndex("by_endpoint", (q) => q.eq("endpoint", endpoint)).first();
    return { subscribed: !!sub && sub.userId === user._id };
  },
});

export const subscribe = mutation({
  args: { endpoint: v.string(), p256dh: v.string(), auth: v.string(), device: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await requireViewer(ctx);
    const user = (await getRealUser(ctx))!;
    const existing = await ctx.db.query("pushSubs").withIndex("by_endpoint", (q) => q.eq("endpoint", args.endpoint)).first();
    if (existing) {
      await ctx.db.patch(existing._id, { userId: user._id, p256dh: args.p256dh, auth: args.auth, device: args.device });
      return;
    }
    await ctx.db.insert("pushSubs", { userId: user._id, ...args });
  },
});

export const unsubscribe = mutation({
  args: { endpoint: v.string() },
  handler: async (ctx, { endpoint }) => {
    const user = await getRealUser(ctx);
    const sub = await ctx.db.query("pushSubs").withIndex("by_endpoint", (q) => q.eq("endpoint", endpoint)).first();
    if (sub && user && sub.userId === user._id) await ctx.db.delete(sub._id);
  },
});

/** Inscrições de quem deve receber: a equipe de uma cliente, as admins ou pessoas específicas. */
export const targets = internalQuery({
  args: {
    clientId: v.optional(v.id("clients")),
    admins: v.optional(v.boolean()),
    exceptUserId: v.optional(v.id("users")),
  },
  handler: async (ctx, { clientId, admins, exceptUserId }) => {
    const users = (await ctx.db.query("users").collect()).filter(
      (u) =>
        u._id !== exceptUserId &&
        ((admins && u.role === "admin") || (clientId && u.role === "cliente" && u.clientId === clientId)),
    );
    const subs = [];
    for (const u of users) {
      for (const s of await ctx.db.query("pushSubs").withIndex("by_user", (q) => q.eq("userId", u._id)).collect()) {
        subs.push({ _id: s._id, endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth });
      }
    }
    return subs;
  },
});

/** Resultado do envio: aparelho que saiu (410/404) é apagado. */
export const report = internalMutation({
  args: { ok: v.array(v.id("pushSubs")), gone: v.array(v.id("pushSubs")) },
  handler: async (ctx, { ok, gone }) => {
    const now = Date.now();
    for (const id of ok) if (await ctx.db.get(id)) await ctx.db.patch(id, { lastOkAt: now });
    for (const id of gone) if (await ctx.db.get(id)) await ctx.db.delete(id);
  },
});
