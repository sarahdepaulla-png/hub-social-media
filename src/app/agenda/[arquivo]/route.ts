import { fetchQuery } from "convex/nextjs";
import { api } from "@convex/_generated/api";

/**
 * Agenda de posts da cliente (/agenda/<link-secreto>.ics).
 * O Google Agenda e o iPhone assinam este endereço e atualizam sozinhos.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ arquivo: string }> }) {
  const { arquivo } = await ctx.params;
  const token = arquivo.replace(/\.ics$/i, "");
  if (!/^[a-z0-9]{16,64}$/.test(token)) return new Response("Agenda não encontrada.", { status: 404 });
  const ics = await fetchQuery(api.agenda.feed, { token });
  if (!ics) return new Response("Agenda não encontrada.", { status: 404 });
  return new Response(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="posts.ics"',
      "Cache-Control": "public, max-age=900",
    },
  });
}
