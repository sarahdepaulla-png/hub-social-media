import { ConvexError, v } from "convex/values";
import { internalQuery, mutation, query } from "./_generated/server";
import { requireClientBySlug } from "./lib/access";
import { alive } from "./lib/content";
import { clientRecipients } from "./lib/recipients";
import type { Doc } from "./_generated/dataModel";

const FORMAT: Record<string, string> = {
  imagem: "Post",
  carrossel: "Carrossel",
  reels: "Reels",
  stories: "Stories",
  video: "Vídeo",
  link: "Link",
};
const STATUS: Record<string, string> = {
  ideia: "Ideia",
  producao: "Em produção",
  aguardando: "Esperando sua aprovação",
  ajuste: "Em ajuste",
  aprovado: "Aprovado",
  agendado: "Agendado",
  publicado: "Postado",
};

function randomToken() {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 28);
}

/** Link secreto da agenda da cliente. Cria na primeira vez. */
export const link = mutation({
  args: { slug: v.string(), renew: v.optional(v.boolean()) },
  handler: async (ctx, { slug, renew }) => {
    const { viewer, client } = await requireClientBySlug(ctx, slug);
    if (renew && viewer.role !== "admin") throw new ConvexError("Só o estúdio pode trocar o link.");
    if (client.calendarToken && !renew) return client.calendarToken;
    const token = randomToken();
    await ctx.db.patch(client._id, { calendarToken: token });
    return token;
  },
});

/** Hoje em São Paulo, AAAA-MM-DD. */
export function todaySP(now = Date.now()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(now));
}

export function addDays(iso: string, days: number) {
  const [y, m, d] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days, 12));
  return t.toISOString().slice(0, 10);
}

function esc(text: string) {
  return text.replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Quebra linhas em 75 bytes, como pede o formato iCalendar. */
function fold(line: string) {
  const out: string[] = [];
  let cur = "";
  let bytes = 0;
  for (const ch of line) {
    const b = new TextEncoder().encode(ch).length;
    if (bytes + b > 73) {
      out.push(cur);
      cur = " ";
      bytes = 1;
    }
    cur += ch;
    bytes += b;
  }
  out.push(cur);
  return out.join("\r\n");
}

export function buildIcs(client: Pick<Doc<"clients">, "name" | "slug">, contents: Doc<"contents">[], site: string, now = Date.now()) {
  const stampUtc = new Date(now).toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Hub Social Media//Agenda de posts//PT-BR",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${esc(`Posts ${client.name}`)}`,
    "X-WR-TIMEZONE:America/Sao_Paulo",
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
    "BEGIN:VTIMEZONE",
    "TZID:America/Sao_Paulo",
    "BEGIN:STANDARD",
    "DTSTART:19700101T000000",
    "TZOFFSETFROM:-0300",
    "TZOFFSETTO:-0300",
    "TZNAME:-03",
    "END:STANDARD",
    "END:VTIMEZONE",
  ];
  for (const c of contents) {
    const day = c.date.replace(/-/g, "");
    const url = `${site}/w/${client.slug}/c/${c._id}`;
    const status = STATUS[c.status] ?? c.status;
    const prefix = c.status === "aguardando" ? "Aprovar: " : "";
    lines.push("BEGIN:VEVENT", `UID:${c._id}@hub-social-media`, `DTSTAMP:${stampUtc}`);
    if (c.time && /^\d{2}:\d{2}$/.test(c.time)) {
      const [h, m] = c.time.split(":").map(Number);
      const end = h * 60 + m + 30;
      const endDay = end >= 24 * 60 ? addDays(c.date, 1).replace(/-/g, "") : day;
      const endMin = end % (24 * 60);
      const hhmm = (mins: number) => `${String(Math.floor(mins / 60)).padStart(2, "0")}${String(mins % 60).padStart(2, "0")}00`;
      lines.push(`DTSTART;TZID=America/Sao_Paulo:${day}T${hhmm(h * 60 + m)}`, `DTEND;TZID=America/Sao_Paulo:${endDay}T${hhmm(endMin)}`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${day}`, `DTEND;VALUE=DATE:${addDays(c.date, 1).replace(/-/g, "")}`);
    }
    lines.push(
      `SUMMARY:${esc(`${prefix}${FORMAT[c.format] ?? c.format}: ${c.title}`)}`,
      `DESCRIPTION:${esc(`${status}. Abrir no Hub: ${url}`)}`,
      `URL:${url}`,
      "TRANSP:TRANSPARENT",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

/** A agenda em si (.ics). Pública, mas só com o link secreto. */
export const feed = query({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    if (token.length < 16) return null;
    const client = await ctx.db.query("clients").withIndex("by_calendar_token", (q) => q.eq("calendarToken", token)).first();
    if (!client || !client.active) return null;
    const from = addDays(todaySP(), -60);
    const contents = (
      await ctx.db
        .query("contents")
        .withIndex("by_client_date", (q) => q.eq("clientId", client._id).gte("date", from))
        .collect()
    ).filter((c) => alive(c) && c.status !== "ideia");
    const site = (process.env.SITE_URL ?? "").replace(/\/$/, "");
    return buildIcs(client, contents, site);
  },
});

/** Resumo semanal: o que vai ao ar nos próximos 7 dias e o que espera aprovação, por cliente. */
export const weeklyData = internalQuery({
  args: { today: v.optional(v.string()) },
  handler: async (ctx, { today }) => {
    const start = today ?? todaySP();
    const end = addDays(start, 6);
    const admins = (await ctx.db.query("users").collect()).filter((u) => u.role === "admin" && u.name);
    const out = [];
    for (const client of await ctx.db.query("clients").collect()) {
      if (!client.active || client.weeklyDigest === false || client.notifyApproval === false) continue;
      const week = (
        await ctx.db
          .query("contents")
          .withIndex("by_client_date", (q) => q.eq("clientId", client._id).gte("date", start).lte("date", end))
          .collect()
      )
        .filter((c) => alive(c) && c.status !== "ideia")
        .sort((a, b) => (a.date + (a.time ?? "")).localeCompare(b.date + (b.time ?? "")));
      const waiting = (
        await ctx.db
          .query("contents")
          .withIndex("by_client_status", (q) => q.eq("clientId", client._id).eq("status", "aguardando"))
          .collect()
      ).filter(alive);
      if (week.length === 0 && waiting.length === 0) continue;
      const recipients = await clientRecipients(ctx, client._id);
      if (recipients.length === 0) continue;
      out.push({
        client: { name: client.name, slug: client.slug },
        week: week.map((c) => ({ title: c.title, date: c.date, time: c.time ?? null, format: c.format, status: c.status })),
        waiting: waiting.map((c) => ({ title: c.title, date: c.date })).sort((a, b) => a.date.localeCompare(b.date)),
        recipients,
      });
    }
    return { start, end, adminName: admins[0]?.name ?? null, clients: out };
  },
});
