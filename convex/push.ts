"use node";

import webpush from "web-push";
import { v } from "convex/values";
import { internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

/** Manda a notificação para os aparelhos de quem deve receber. Sem chaves configuradas, não faz nada. */
export const send = internalAction({
  args: {
    clientId: v.optional(v.id("clients")),
    admins: v.optional(v.boolean()),
    exceptUserId: v.optional(v.id("users")),
    title: v.string(),
    body: v.string(),
    url: v.string(),
    tag: v.optional(v.string()),
  },
  handler: async (ctx, { clientId, admins, exceptUserId, title, body, url, tag }) => {
    const pub = process.env.VAPID_PUBLIC_KEY;
    const priv = process.env.VAPID_PRIVATE_KEY;
    if (!pub || !priv) return;
    const subject = process.env.GMAIL_USER ? `mailto:${process.env.GMAIL_USER}` : (process.env.SITE_URL ?? "mailto:hub@example.com");
    webpush.setVapidDetails(subject, pub, priv);
    const subs = await ctx.runQuery(internal.pushSubs.targets, { clientId, admins, exceptUserId });
    const payload = JSON.stringify({ title, body, url, tag });
    const ok: Id<"pushSubs">[] = [];
    const gone: Id<"pushSubs">[] = [];
    await Promise.all(
      subs.map(async (s) => {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 60 * 60 * 24 });
          ok.push(s._id);
        } catch (err) {
          const code = (err as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) gone.push(s._id);
          else console.warn("push falhou", code, (err as Error).message?.slice(0, 200));
        }
      }),
    );
    if (ok.length || gone.length) await ctx.runMutation(internal.pushSubs.report, { ok, gone });
  },
});
