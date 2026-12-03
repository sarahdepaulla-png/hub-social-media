import type { QueryCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";

/** Pessoas da cliente com e-mail (contas e convites), com o link de acesso de cada uma. */
export async function clientRecipients(ctx: QueryCtx, clientId: Id<"clients">) {
  const people = new Map<string, { email: string; name: string | null; token: string | null }>();
  for (const u of await ctx.db.query("users").withIndex("by_client", (q) => q.eq("clientId", clientId)).collect()) {
    if (u.role === "cliente" && u.email) people.set(u.email.toLowerCase(), { email: u.email, name: u.name ?? null, token: null });
  }
  for (const i of await ctx.db.query("invites").collect()) {
    if (i.clientId !== clientId || i.role !== "cliente") continue;
    const key = i.email.toLowerCase();
    const prev = people.get(key);
    people.set(key, { email: i.email, name: prev?.name ?? i.name ?? null, token: i.token ?? null });
  }
  return [...people.values()];
}
