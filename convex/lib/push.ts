import type { MutationCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";

type Push = {
  clientId?: Id<"clients">;
  admins?: boolean;
  exceptUserId?: Id<"users">;
  title: string;
  body: string;
  url: string;
  tag?: string;
};

/** Agenda a notificação no celular (sai logo depois da mudança ser gravada). */
export async function schedulePush(ctx: MutationCtx, push: Push) {
  await ctx.scheduler.runAfter(0, internal.push.send, push);
}

export function clip(text: string, max = 90) {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max - 1) + "…" : t;
}
