/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test, vi } from "vitest";
import schema from "../convex/schema";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";

const modules = import.meta.glob("../convex/**/!(*.*.*)*.*s");

async function setup() {
  const t = convexTest(schema, modules);
  await t.mutation(internal.seed.run, { month: "2026-10" });
  const ids = await t.run(async (ctx) => {
    const lili = (await ctx.db.query("clients").withIndex("by_slug", (q) => q.eq("slug", "lili")).unique())!;
    const bia = (await ctx.db.query("clients").withIndex("by_slug", (q) => q.eq("slug", "bia")).unique())!;
    const admin = await ctx.db.insert("users", { email: "sarah@hub.com", name: "Sarah", role: "admin" });
    const liliUser = await ctx.db.insert("users", { email: "lili@x.com", name: "Lili", role: "cliente", clientId: lili._id });
    const biaUser = await ctx.db.insert("users", { email: "bia@x.com", name: "Bia", role: "cliente", clientId: bia._id });
    const contents = await ctx.db.query("contents").withIndex("by_client_date", (q) => q.eq("clientId", lili._id)).collect();
    const waiting = contents.filter((c) => c.status === "aguardando");
    const biaContent = (await ctx.db.query("contents").withIndex("by_client_date", (q) => q.eq("clientId", bia._id)).first())!;
    return { lili: lili._id, admin, liliUser, biaUser, waiting: waiting.map((c) => c._id), biaContent: biaContent._id };
  });
  const as = (userId: Id<"users">) => t.withIdentity({ subject: `${userId}|sessao` });
  return { t, ...ids, as };
}

describe("acesso", () => {
  test("cliente só vê o próprio workspace", async () => {
    const { as, liliUser, biaContent } = await setup();
    await expect(as(liliUser).query(api.clients.bySlug, { slug: "bia" })).rejects.toThrow(/não encontrado/);
    await expect(as(liliUser).query(api.contents.get, { contentId: biaContent })).rejects.toThrow(/não encontrado/);
    const ws = await as(liliUser).query(api.clients.bySlug, { slug: "lili" });
    expect(ws.name).toBe("Lili");
  });

  test("sem login não lê nada", async () => {
    const { t } = await setup();
    await expect(t.query(api.clients.bySlug, { slug: "lili" })).rejects.toThrow(/Sem acesso/);
  });

  test("cliente não usa funções de admin", async () => {
    const { as, liliUser, waiting } = await setup();
    await expect(as(liliUser).mutation(api.contents.setStatus, { contentId: waiting[0], status: "publicado" })).rejects.toThrow(/administradora/);
    await expect(as(liliUser).query(api.clients.listForStudio, { month: "2026-10", today: "2026-10-05" })).rejects.toThrow(/administradora/);
  });

  test("admin vê todos os clientes", async () => {
    const { as, admin } = await setup();
    const rows = await as(admin).query(api.clients.listForStudio, { month: "2026-10", today: "2026-10-05" });
    expect(rows.map((r) => r.slug).sort()).toEqual(["bia", "entalpia", "lili", "vivi"]);
    expect(rows[0].slug).toBe("lili"); // tem ajuste pedido: vai para o topo
  });
});

describe("início", () => {
  test("contadores batem com o seed", async () => {
    const { as, liliUser } = await setup();
    const d = await as(liliUser).query(api.dashboard.forClient, { slug: "lili", month: "2026-10", today: "2026-10-05" });
    expect(d.counts).toMatchObject({ total: 12, publicados: 2, aprovados: 3, aguardando: 4, ajuste: 1, producao: 2 });
    expect(d.waiting.map((w) => w.date)).toEqual(["2026-10-13", "2026-10-15", "2026-10-20", "2026-10-29"]);
  });
});

describe("decisão", () => {
  test("aprovar registra usuário, data e muda o status", async () => {
    const { t, as, liliUser, waiting } = await setup();
    await as(liliUser).mutation(api.contents.decide, { contentId: waiting[0], type: "aprovar" });
    const view = await as(liliUser).query(api.contents.get, { contentId: waiting[0] });
    expect(view.content.status).toBe("aprovado");
    expect(view.decision).toMatchObject({ type: "aprovar", userName: "Lili", isMine: true });
    expect(view.queue.remaining).toBe(3);
    const log = await t.run((ctx) => ctx.db.query("activity").collect());
    expect(log.some((a) => a.kind === "decisao" && a.userId === liliUser)).toBe(true);
  });

  test("ajuste exige comentário e o comentário entra na conversa", async () => {
    const { as, liliUser, waiting } = await setup();
    await expect(as(liliUser).mutation(api.contents.decide, { contentId: waiting[1], type: "ajuste" })).rejects.toThrow(/precisa mudar/);
    await as(liliUser).mutation(api.contents.decide, { contentId: waiting[1], type: "ajuste", comment: "Troca a foto do card 3", mediaOrder: 3 });
    const view = await as(liliUser).query(api.contents.get, { contentId: waiting[1] });
    expect(view.content.status).toBe("ajuste");
    expect(view.comments[0]).toMatchObject({ body: "Troca a foto do card 3", mediaOrder: 3, decisionLabel: "Ajuste solicitado" });
  });

  test("não decide duas vezes", async () => {
    const { as, liliUser, waiting } = await setup();
    await as(liliUser).mutation(api.contents.decide, { contentId: waiting[0], type: "aprovar" });
    await expect(as(liliUser).mutation(api.contents.decide, { contentId: waiting[0], type: "aprovar" })).rejects.toThrow(/não está esperando/);
  });

  test("desfazer volta o status e apaga o comentário da decisão", async () => {
    const { as, liliUser, admin, waiting } = await setup();
    const { decisionId } = await as(liliUser).mutation(api.contents.decide, {
      contentId: waiting[2],
      type: "aprovar_obs",
      comment: "Só confere a hashtag",
    });
    await expect(as(admin).mutation(api.contents.undoDecision, { decisionId })).rejects.toThrow(/Só quem decidiu/);
    await as(liliUser).mutation(api.contents.undoDecision, { decisionId });
    const view = await as(liliUser).query(api.contents.get, { contentId: waiting[2] });
    expect(view.content.status).toBe("aguardando");
    expect(view.decision).toBeNull();
    expect(view.comments).toHaveLength(0);
  });
});

describe("legendas", () => {
  test("escolher favorita e manter a escolha ao editar", async () => {
    const { as, liliUser, admin, waiting } = await setup();
    const before = await as(liliUser).query(api.contents.get, { contentId: waiting[0] });
    const second = before.captions[1]._id;
    await as(liliUser).mutation(api.contents.chooseCaption, { captionId: second });
    let view = await as(liliUser).query(api.contents.get, { contentId: waiting[0] });
    expect(view.captions.map((c) => c.chosen)).toEqual([false, true]);

    await as(admin).mutation(api.captions.save, {
      contentId: waiting[0],
      items: [
        { _id: view.captions[1]._id, text: "Texto revisado" },
        { text: "Opção nova", cta: "Salva" },
      ],
    });
    view = await as(liliUser).query(api.contents.get, { contentId: waiting[0] });
    expect(view.captions).toHaveLength(2);
    expect(view.captions[0]).toMatchObject({ text: "Texto revisado", chosen: true, order: 1 });
  });
});

describe("editor", () => {
  test("não envia para aprovação sem mídia", async () => {
    const { as, admin } = await setup();
    const id = await as(admin).mutation(api.contents.create, { clientSlug: "vivi", date: "2026-10-20", title: "Acupuntura", platform: "instagram", format: "carrossel" });
    await expect(as(admin).mutation(api.contents.setStatus, { contentId: id, status: "aguardando" })).rejects.toThrow(/mídia ou um link/);
    await as(admin).mutation(api.media.add, { contentId: id, kind: "link", url: "https://drive.google.com/x" });
    await as(admin).mutation(api.contents.setStatus, { contentId: id, status: "aguardando" });
  });

  test("nova versão guarda a anterior e copia a mídia", async () => {
    const { t, as, admin, waiting } = await setup();
    await as(admin).mutation(api.media.add, { contentId: waiting[0], kind: "link", url: "https://a.com/1" });
    await as(admin).mutation(api.media.add, { contentId: waiting[0], kind: "link", url: "https://a.com/2" });
    await as(admin).mutation(api.contents.newVersion, { contentId: waiting[0], copyMedia: true });
    const view = await as(admin).query(api.contents.get, { contentId: waiting[0] });
    expect(view.content).toMatchObject({ version: 2, status: "producao" });
    expect(view.media).toHaveLength(2);
    const all = await t.run((ctx) => ctx.db.query("media").collect());
    expect(all).toHaveLength(4);

    const [first] = view.media;
    await as(admin).mutation(api.media.move, { mediaId: first._id, direction: 1 });
    const moved = await as(admin).query(api.contents.get, { contentId: waiting[0] });
    expect(moved.media.map((m) => m.url)).toEqual(["https://a.com/2", "https://a.com/1"]);
  });

  test("comentário e resposta formam a thread", async () => {
    const { as, admin, liliUser, waiting } = await setup();
    const root = await as(liliUser).mutation(api.comments.add, { contentId: waiting[0], body: "Pode trocar a cor?" });
    await as(admin).mutation(api.comments.add, { contentId: waiting[0], body: "Trocada", parentId: root });
    const view = await as(liliUser).query(api.contents.get, { contentId: waiting[0] });
    expect(view.comments.find((c) => c.parentId === root)).toMatchObject({ body: "Trocada", author: { role: "admin" } });
    const history = await as(liliUser).query(api.contents.history, { contentId: waiting[0] });
    expect(history.filter((h) => h.kind === "comentario")).toHaveLength(2);
  });
});

describe("calendário e datas", () => {
  test("mês traz peças e só as datas do nicho do cliente", async () => {
    const { as, liliUser, admin } = await setup();
    const lili = await as(liliUser).query(api.calendar.month, { slug: "lili", month: "2026-10" });
    expect(lili.contents).toHaveLength(12);
    const titles = lili.opportunities.map((o) => o.title);
    expect(titles).toContain("Dia do Fisioterapeuta e do Terapeuta Ocupacional");
    expect(titles).not.toContain("Halloween");
    const entalpia = await as(admin).query(api.calendar.month, { slug: "entalpia", month: "2026-10" });
    expect(entalpia.opportunities.map((o) => o.title)).toEqual(["Dia Internacional da Música", "Halloween"]);
  });

  test("cliente pede conteúdo sobre a data e a admin cria a partir dela", async () => {
    const { as, liliUser, admin } = await setup();
    const range = { slug: "lili", from: "2026-10-05", to: "2026-12-31" };
    let opps = await as(liliUser).query(api.opportunities.forClient, range);
    const coluna = opps.find((o) => o.title === "Dia Mundial da Coluna")!;
    await as(liliUser).mutation(api.opportunities.request, { slug: "lili", opportunityId: coluna._id });
    await as(liliUser).mutation(api.opportunities.request, { slug: "lili", opportunityId: coluna._id }); // não duplica
    let ideas = await as(admin).query(api.ideas.list, { slug: "lili" });
    expect(ideas.filter((i) => i.title === "Dia Mundial da Coluna")).toHaveLength(1);

    const contentId = await as(admin).mutation(api.contents.create, {
      clientSlug: "lili",
      date: coluna.date,
      title: coluna.title,
      platform: "instagram",
      format: "reels",
      sourceOpportunityId: coluna._id,
    });
    opps = await as(liliUser).query(api.opportunities.forClient, range);
    expect(opps.find((o) => o._id === coluna._id)?.contentId).toBe(contentId);
    ideas = await as(liliUser).query(api.ideas.list, { slug: "lili" });
    expect(ideas[0]).toMatchObject({ status: "convertida", content: { _id: contentId } });
  });

  test("só admin mexe na biblioteca", async () => {
    const { as, liliUser, admin } = await setup();
    await expect(as(liliUser).mutation(api.opportunities.create, { date: "2026-11-10", title: "X", niches: ["fisioterapia"] })).rejects.toThrow(/administradora/);
    await expect(as(admin).mutation(api.opportunities.create, { date: "2026-11-10", title: "X", niches: [] })).rejects.toThrow(/nicho/);
    await as(admin).mutation(api.opportunities.create, { date: "2026-11-10", title: "Só da Bia", niches: [], clientSlug: "bia" });
    const lili = await as(liliUser).query(api.calendar.month, { slug: "lili", month: "2026-11" });
    expect(lili.opportunities.map((o) => o.title)).not.toContain("Só da Bia");
  });
});

describe("ideias", () => {
  test("cliente envia, admin leva ao calendário", async () => {
    const { as, liliUser, biaUser, admin } = await setup();
    const ideaId = await as(liliUser).mutation(api.ideas.create, { slug: "lili", title: "Bastidores", link: "https://instagram.com/p/x" });
    await expect(as(liliUser).mutation(api.ideas.create, { slug: "lili", title: "Y", link: "instagram.com" })).rejects.toThrow(/https/);
    await expect(as(biaUser).query(api.ideas.list, { slug: "lili" })).rejects.toThrow(/não encontrado/);
    const contentId = await as(admin).mutation(api.contents.create, {
      clientSlug: "lili",
      date: "2026-10-28",
      title: "Bastidores",
      platform: "instagram",
      format: "stories",
      sourceIdeaId: ideaId,
    });
    const [idea] = await as(liliUser).query(api.ideas.list, { slug: "lili" });
    expect(idea).toMatchObject({ status: "convertida", content: { _id: contentId, date: "2026-10-28" } });
    await expect(as(liliUser).mutation(api.ideas.remove, { ideaId })).rejects.toThrow(/com o estúdio/);
  });
});

describe("clientes e acessos", () => {
  test("cria cliente e libera acesso para quem já tinha conta", async () => {
    const { t, as, admin } = await setup();
    await expect(as(admin).mutation(api.clients.create, { slug: "Clínica X", name: "X", niches: [], accentColor: "#123456" })).rejects.toThrow(/endereço/);
    await expect(as(admin).mutation(api.clients.create, { slug: "lili", name: "X", niches: [], accentColor: "#123456" })).rejects.toThrow(/Já existe/);
    await as(admin).mutation(api.clients.create, { slug: "clinica-x", name: "Clínica X", niches: ["clinica"], accentColor: "#123456" });

    const lost = await t.run((ctx) => ctx.db.insert("users", { email: "nova@x.com" }));
    await expect(as(lost).query(api.clients.bySlug, { slug: "clinica-x" })).rejects.toThrow(/Sem acesso/);
    await as(admin).mutation(api.invites.create, { email: "Nova@X.com", role: "cliente", clientSlug: "clinica-x" });
    const ws = await as(lost).query(api.clients.bySlug, { slug: "clinica-x" });
    expect(ws.name).toBe("Clínica X");

    const [person] = (await as(admin).query(api.clients.listAdmin, {})).find((c) => c.slug === "clinica-x")!.people;
    await as(admin).mutation(api.invites.revoke, { inviteId: person._id });
    await expect(as(lost).query(api.clients.bySlug, { slug: "clinica-x" })).rejects.toThrow(/Sem acesso/);
  });
});

describe("link de acesso", () => {
  test("link entra no workspace certo e para de funcionar ao tirar o acesso", async () => {
    const { t, as, admin } = await setup();
    await as(admin).mutation(api.invites.create, { email: "vivi@x.com", name: "Vivi", role: "cliente", clientSlug: "vivi" });
    const vivi = (await as(admin).query(api.clients.listAdmin, {})).find((c) => c.slug === "vivi")!;
    const person = vivi.people[0];
    expect(person.token).toHaveLength(32);

    const userId = (await t.mutation(internal.access.userForToken, { token: person.token! }))!;
    expect(userId).toBeTruthy();
    const ws = await as(userId).query(api.clients.bySlug, { slug: "vivi" });
    expect(ws.name).toBe("Vivi");
    await expect(as(userId).query(api.clients.bySlug, { slug: "lili" })).rejects.toThrow(/não encontrado/);

    // Segunda entrada pelo mesmo link reaproveita o usuário.
    expect(await t.mutation(internal.access.userForToken, { token: person.token! })).toBe(userId);
    expect(await t.mutation(internal.access.userForToken, { token: "x".repeat(32) })).toBeNull();

    await as(admin).mutation(api.invites.resetLink, { inviteId: person._id });
    expect(await t.mutation(internal.access.userForToken, { token: person.token! })).toBeNull();

    await as(admin).mutation(api.invites.revoke, { inviteId: person._id });
    await expect(as(userId).query(api.clients.bySlug, { slug: "vivi" })).rejects.toThrow(/Sem acesso/);
  });

  test("deploy gera link de admin", async () => {
    const { t } = await setup();
    const [link] = await t.mutation(internal.access.ensureAdminLinks, { emails: ["Dona@Hub.com"] });
    const userId = (await t.mutation(internal.access.userForToken, { token: link.token }))!;
    const rows = await t.withIdentity({ subject: `${userId}|s` }).query(api.clients.listForStudio, { month: "2026-10", today: "2026-10-05" });
    expect(rows).toHaveLength(4);
    const again = await t.mutation(internal.access.ensureAdminLinks, { emails: ["dona@hub.com"] });
    expect(again[0].token).toBe(link.token);
  });
});

describe("fila de conteúdo", () => {
  test("cria, atualiza sem duplicar e respeita o que a cliente decidiu", async () => {
    const { t, as, admin } = await setup();
    const items = JSON.parse(await (await import("node:fs/promises")).readFile("conteudo/vivi-2026-10.json", "utf8"));
    await t.mutation(internal.imports.apply, { items });
    await t.mutation(internal.imports.apply, { items });
    let month = await as(admin).query(api.calendar.month, { slug: "vivi", month: "2026-10" });
    expect(month.contents.map((c) => c.title)).toHaveLength(4);
    const first = month.contents.find((c) => c.date === "2026-10-05")!;
    const view = await as(admin).query(api.contents.get, { contentId: first._id });
    expect(view.captions).toHaveLength(2);
    expect(view.content.status).toBe("producao");

    await t.run((ctx) => ctx.db.patch(first._id, { status: "aprovado" }));
    await t.mutation(internal.imports.apply, { items: [{ ...items[0], date: "2026-10-30" }] });
    month = await as(admin).query(api.calendar.month, { slug: "vivi", month: "2026-10" });
    expect(month.contents.find((c) => c._id === first._id)?.date).toBe("2026-10-05");

    // A fila só cria: mudar o arquivo não mexe na peça que já existe, a não ser com force.
    const second = month.contents.find((c) => c.date === items[1].date)!;
    expect(await t.mutation(internal.imports.apply, { items: [{ ...items[1], date: "2026-10-09" }] })).not.toContain("atualizada");
    expect((await as(admin).query(api.contents.get, { contentId: second._id })).content.date).toBe(items[1].date);
    const moved = await t.mutation(internal.imports.apply, { items: [{ ...items[1], date: "2026-10-09", force: true }] });
    expect(moved).toContain("atualizada");
  });

  test("o que a equipe mudou no Hub não volta a cada publicação, e o que a fila tinha desfeito é recuperado", async () => {
    const { t, as, biaUser } = await setup();
    await t.mutation(internal.clients.applyOnce, { key: "lib", slug: "bia", clientCanEdit: true });
    const item = { key: "bia-x", client: "bia", date: "2026-11-16", platform: "instagram" as const, format: "reels" as const, title: "POV" };
    await t.mutation(internal.imports.apply, { items: [item] });
    const id = await t.run(async (ctx) => (await ctx.db.query("contents").withIndex("by_import_key", (q) => q.eq("importKey", "bia-x")).unique())!._id);
    // Mai muda a data no Hub; antes da regra, a publicação seguinte voltava a data do arquivo.
    await as(biaUser).mutation(api.contents.update, { contentId: id, date: "2026-11-18" });
    await t.run(async (ctx) => {
      const c = (await ctx.db.get(id))!;
      await ctx.db.patch(id, { date: "2026-11-16" });
      await ctx.db.insert("activity", { clientId: c.clientId, contentId: id, userId: biaUser, kind: "edicao", summary: "Atualizou a ficha pelo planejamento" });
    });
    const report = await t.mutation(internal.imports.apply, { items: [item] });
    expect(report).toContain("recuperada");
    expect((await as(biaUser).query(api.contents.get, { contentId: id })).content.date).toBe("2026-11-18");
    // Publicações seguintes não mexem mais.
    expect(await t.mutation(internal.imports.apply, { items: [item] })).toBe("Nada mudou");
    expect((await as(biaUser).query(api.contents.get, { contentId: id })).content.date).toBe("2026-11-18");
  });
});

describe("capas", () => {
  test("imagem vira capa, quadro de vídeo não passa por cima, capa manual tem prioridade", async () => {
    const { t, as, admin, waiting } = await setup();
    const store = (text: string) => t.run((ctx) => ctx.storage.store(new Blob([text], { type: "image/jpeg" })));
    const id = waiting[0];
    const cover = async () => (await as(admin).query(api.contents.get, { contentId: id })).content;

    // Só vídeo: sem capa, aparece na lista de capas a gerar.
    const video = await store("video");
    await as(admin).mutation(api.media.add, { contentId: id, kind: "video", storageId: video });
    expect((await cover()).coverSource).toBeNull();
    const missing = await as(admin).query(api.media.missingCovers, {});
    expect(missing.map((m) => m.contentId)).toContain(id);

    // Quadro do vídeo vira capa.
    await as(admin).mutation(api.media.setCover, { contentId: id, storageId: await store("frame"), source: "quadro" });
    expect((await cover()).coverSource).toBe("quadro");
    expect((await as(admin).query(api.media.missingCovers, {})).map((m) => m.contentId)).not.toContain(id);

    // Imagem chega: passa a ser a capa.
    await as(admin).mutation(api.media.add, { contentId: id, kind: "imagem", storageId: await store("img") });
    expect((await cover()).coverSource).toBe("imagem");

    // Capa manual ganha de tudo e não é trocada por novas imagens.
    await as(admin).mutation(api.media.setCover, { contentId: id, storageId: await store("manual"), source: "manual" });
    await as(admin).mutation(api.media.add, { contentId: id, kind: "imagem", storageId: await store("img2") });
    expect((await cover()).coverSource).toBe("manual");
    await as(admin).mutation(api.media.setCover, { contentId: id, storageId: await store("frame2"), source: "quadro" });
    expect((await cover()).coverSource).toBe("manual");

    // Voltar para automática usa a primeira imagem.
    await as(admin).mutation(api.media.resetCover, { contentId: id });
    expect((await cover()).coverSource).toBe("imagem");

    // Capa aparece no Estúdio e no mês.
    const rows = await as(admin).query(api.clients.listForStudio, { month: "2026-10", today: "2026-10-05" });
    const lili = rows.find((r) => r.slug === "lili")!;
    expect(lili.strip.find((s) => s._id === id)?.coverUrl).toBeTruthy();
  });

  test("cliente não troca capa", async () => {
    const { t, as, liliUser, waiting } = await setup();
    const sid = await t.run((ctx) => ctx.storage.store(new Blob(["x"], { type: "image/jpeg" })));
    await expect(as(liliUser).mutation(api.media.setCover, { contentId: waiting[0], storageId: sid, source: "manual" })).rejects.toThrow(/administradora/);
    expect(await as(liliUser).query(api.media.missingCovers, {})).toEqual([]);
  });
});

describe("mural de referências", () => {
  test("lê og:image e título, inclusive com atributos invertidos", async () => {
    const { parsePreview, platformOf, youtubeId } = await import("../convex/lib/preview");
    const html = `<html><head><title>Fallback</title>
      <meta content="https://cdn.site.com/a.jpg?x=1&amp;y=2" property="og:image">
      <meta property="og:title" content="5 erros no alongamento &#39;posteriores&#39;"></head></html>`;
    expect(parsePreview(html, "https://site.com/p/1")).toEqual({
      image: "https://cdn.site.com/a.jpg?x=1&y=2",
      title: "5 erros no alongamento 'posteriores'",
    });
    expect(parsePreview(`<meta name="twitter:image" content="/img/c.png"><title>Oi</title>`, "https://ex.com/a/b").image).toBe("https://ex.com/img/c.png");
    expect(parsePreview("<title>Instagram</title>", "https://instagram.com/p/x").title).toBeNull();
    expect(platformOf("https://www.instagram.com/reel/abc/")).toBe("instagram");
    expect(platformOf("https://vm.tiktok.com/xyz")).toBe("tiktok");
    expect(platformOf("https://br.pinterest.com/pin/1")).toBe("pinterest");
    expect(youtubeId("https://youtu.be/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(youtubeId("https://www.youtube.com/shorts/abcDEF123")).toBe("abcDEF123");
  });

  test("referência só com link ganha título automático e fica buscando a imagem", async () => {
    const { as, liliUser, admin } = await setup();
    await as(liliUser).mutation(api.ideas.create, { slug: "lili", link: "https://www.instagram.com/p/abc/", adaptation: "Gostei do boneco" });
    const [idea] = await as(liliUser).query(api.ideas.list, { slug: "lili" });
    expect(idea).toMatchObject({ title: "Referência do Instagram", platform: "instagram", previewPending: true, adaptation: "Gostei do boneco", status: "nova", canEdit: true });
    await expect(as(liliUser).mutation(api.ideas.create, { slug: "lili" })).rejects.toThrow(/Cole um link/);

    // Admin complementa a adaptação; o que a admin cria não conta como "nova".
    await as(admin).mutation(api.ideas.update, { ideaId: idea._id, adaptation: "Versão com os erros da clínica" });
    await as(admin).mutation(api.ideas.create, { slug: "lili", title: "Trend do áudio" });
    const list = await as(admin).query(api.ideas.list, { slug: "lili" });
    expect(list.find((i) => i._id === idea._id)?.adaptation).toBe("Versão com os erros da clínica");
    expect(list.find((i) => i.title === "Trend do áudio")?.status).toBe("analise");
    const ws = await as(admin).query(api.clients.bySlug, { slug: "lili" });
    expect(ws.newIdeas).toBe(1);
    const strip = await as(liliUser).query(api.ideas.latest, { slug: "lili" });
    expect(strip).toHaveLength(2);
  });

  test("cliente não edita referência de outra pessoa", async () => {
    const { as, liliUser, admin } = await setup();
    const id = await as(admin).mutation(api.ideas.create, { slug: "lili", title: "Do estúdio" });
    await expect(as(liliUser).mutation(api.ideas.update, { ideaId: id, adaptation: "x" })).rejects.toThrow(/Só quem enviou/);
  });
});

describe("curtir, comentar e editar cartões", () => {
  test("cliente curte e comenta; comentário traz a ideia de volta para o estúdio", async () => {
    const { as, liliUser, admin, biaUser } = await setup();
    const id = await as(admin).mutation(api.ideas.create, { slug: "lili", title: "Bastidores da aula" });
    await as(liliUser).mutation(api.ideas.toggleLike, { ideaId: id });
    await as(admin).mutation(api.ideas.toggleLike, { ideaId: id });
    await as(liliUser).mutation(api.ideas.addComment, { ideaId: id, body: "Amei, posso gravar quinta" });
    let [card] = await as(liliUser).query(api.ideas.list, { slug: "lili" });
    expect(card.likes).toMatchObject({ count: 2, mine: true });
    expect(card.likes.names).toContain("Estúdio");
    expect(card.comments[0]).toMatchObject({ body: "Amei, posso gravar quinta", isMine: true });
    expect(card.status).toBe("nova");

    await as(liliUser).mutation(api.ideas.toggleLike, { ideaId: id });
    [card] = await as(liliUser).query(api.ideas.list, { slug: "lili" });
    expect(card.likes).toMatchObject({ count: 1, mine: false });

    await expect(as(biaUser).mutation(api.ideas.toggleLike, { ideaId: id })).rejects.toThrow(/não encontrada/);
    await expect(as(biaUser).mutation(api.ideas.addComment, { ideaId: id, body: "oi" })).rejects.toThrow(/não encontrada/);
    await expect(as(liliUser).mutation(api.ideas.removeComment, { commentId: (await as(admin).query(api.ideas.list, { slug: "lili" }))[0].comments[0]._id })).resolves.toBeNull();
  });

  test("editar o cartão inteiro", async () => {
    const { as, admin } = await setup();
    const id = await as(admin).mutation(api.ideas.create, { slug: "vivi", title: "Antes", link: "https://www.tiktok.com/@a/video/1" });
    await as(admin).mutation(api.ideas.update, { ideaId: id, title: "Depois", description: "Contexto", adaptation: "Versão com agulha", link: "https://youtu.be/dQw4w9WgXcQ" });
    const [card] = await as(admin).query(api.ideas.list, { slug: "vivi" });
    expect(card).toMatchObject({ title: "Depois", description: "Contexto", adaptation: "Versão com agulha", platform: "youtube", previewPending: true });
  });
});

describe("briefing e esteira", () => {
  test("cliente abre briefing, estúdio começa a criação e a peça nasce ligada a ele", async () => {
    const { as, liliUser, biaUser, admin } = await setup();
    const brief = {
      title: "Postura no home office",
      format: "reels" as const,
      platform: "instagram" as const,
      desiredDate: "2026-10-20",
      objective: "Educar",
      body: "Mostrar 3 ajustes simples na cadeira.",
      links: ["https://instagram.com/p/ref", ""],
    };
    await expect(as(liliUser).mutation(api.briefings.create, { slug: "lili", ...brief, links: ["instagram.com"] })).rejects.toThrow(/https/);
    await expect(as(biaUser).mutation(api.briefings.create, { slug: "lili", ...brief })).rejects.toThrow(/não encontrado/);
    const briefingId = await as(liliUser).mutation(api.briefings.create, { slug: "lili", ...brief });

    const [mine] = await as(liliUser).query(api.briefings.list, { slug: "lili" });
    expect(mine).toMatchObject({ status: "novo", canEdit: true, links: ["https://instagram.com/p/ref"] });
    await expect(as(biaUser).query(api.briefings.get, { briefingId })).rejects.toThrow(/não encontrado/);

    // Aparece no calendário, no estúdio e na esteira.
    const cal = await as(liliUser).query(api.calendar.month, { slug: "lili", month: "2026-10" });
    expect(cal.briefings).toEqual([{ _id: briefingId, date: "2026-10-20", title: "Postura no home office" }]);
    const inbox = await as(admin).query(api.dashboard.studioInbox, {});
    expect(inbox.some((i) => i.kind === "briefing" && i.briefingId === briefingId)).toBe(true);
    await expect(as(liliUser).query(api.briefings.pipeline, { month: "2026-10" })).rejects.toThrow(/administradora/);
    let esteira = await as(admin).query(api.briefings.pipeline, { month: "2026-10" });
    expect(esteira.briefings.map((b) => b._id)).toContain(briefingId);

    await expect(as(liliUser).mutation(api.briefings.start, { briefingId, date: "2026-10-20", platform: "instagram", format: "reels" })).rejects.toThrow(/administradora/);
    const contentId = await as(admin).mutation(api.briefings.start, { briefingId, date: "2026-10-21", platform: "instagram", format: "reels" });

    const piece = await as(admin).query(api.contents.get, { contentId });
    expect(piece.content).toMatchObject({ status: "producao", date: "2026-10-21", title: "Postura no home office", objective: "Educar" });
    expect(piece.briefing?.body).toBe("Mostrar 3 ajustes simples na cadeira.");
    // Na aprovação a cliente vê só a versão final, sem o briefing.
    expect((await as(liliUser).query(api.contents.get, { contentId })).briefing).toBeNull();
    const after = await as(liliUser).query(api.briefings.get, { briefingId });
    expect(after).toMatchObject({ status: "em_criacao", canEdit: false, content: { _id: contentId, status: "producao" } });
    await expect(as(liliUser).mutation(api.briefings.update, { briefingId, ...brief })).rejects.toThrow(/com o estúdio/);

    esteira = await as(admin).query(api.briefings.pipeline, { month: "2026-10" });
    expect(esteira.briefings.map((b) => b._id)).not.toContain(briefingId);
    expect(esteira.contents.find((c) => c._id === contentId)).toMatchObject({ fromBriefing: true, client: { slug: "lili" } });

    // Apagar a peça devolve o briefing para a esteira.
    await as(admin).mutation(api.contents.remove, { contentId });
    expect(await as(admin).query(api.briefings.get, { briefingId })).toMatchObject({ status: "novo", content: null });
  });
});

describe("briefing de peça existente", () => {
  test("admin escreve o briefing de uma peça que nasceu sem ele", async () => {
    const { as, liliUser, admin, waiting } = await setup();
    const f = { title: "Peça antiga", body: "Contexto para a equipe.", links: [] };
    await expect(as(liliUser).mutation(api.briefings.attach, { contentId: waiting[0], ...f })).rejects.toThrow(/administradora/);
    const briefingId = await as(admin).mutation(api.briefings.attach, { contentId: waiting[0], ...f });
    const piece = await as(admin).query(api.contents.get, { contentId: waiting[0] });
    expect(piece.briefing?._id).toBe(briefingId);
    await expect(as(admin).mutation(api.briefings.attach, { contentId: waiting[0], ...f })).rejects.toThrow(/já tem briefing/);
    const esteira = await as(admin).query(api.briefings.pipeline, { month: "2026-10" });
    expect(esteira.briefings.map((b) => b._id)).not.toContain(briefingId);
  });
});

describe("página inicial do estúdio", () => {
  test("atrasados, semana e perfil", async () => {
    const { as, admin, liliUser } = await setup();
    await expect(as(liliUser).query(api.dashboard.studioHome, { today: "2026-10-15" })).rejects.toThrow(/administradora/);
    const home = await as(admin).query(api.dashboard.studioHome, { today: "2026-10-15" });
    expect(home.me.name).toBe("Sarah");
    expect(home.counts.late).toBe(home.late.length);
    expect(home.late.every((c) => c.date < "2026-10-15" && c.status !== "publicado" && c.daysLate > 0)).toBe(true);
    expect(home.week.every((c) => c.date >= "2026-10-15" && c.date <= "2026-10-21")).toBe(true);
    await as(admin).mutation(api.dashboard.updateProfile, { name: "Sarah de Paula" });
    expect((await as(admin).query(api.dashboard.studioHome, { today: "2026-10-15" })).me.name).toBe("Sarah de Paula");
    await expect(as(admin).mutation(api.dashboard.updateProfile, { name: "  " })).rejects.toThrow(/nome/);
  });
});


describe("lixeira", () => {
  test("peça vai para a lixeira, some das telas, volta ao restaurar e some de vez após 15 dias", async () => {
    const { t, as, admin, liliUser, waiting } = await setup();
    const id = waiting[0];
    await expect(as(liliUser).mutation(api.contents.trash, { contentId: id })).rejects.toThrow(/administradora/);
    await as(admin).mutation(api.contents.trash, { contentId: id });

    const cal = await as(admin).query(api.calendar.month, { slug: "lili", month: "2026-10" });
    expect(cal.contents.some((c) => c._id === id)).toBe(false);
    await expect(as(liliUser).query(api.contents.get, { contentId: id })).rejects.toThrow(/não encontrado/);
    const bin = await as(admin).query(api.contents.trashList, {});
    expect(bin).toHaveLength(1);
    expect(bin[0]).toMatchObject({ _id: id, daysLeft: 15, client: { slug: "lili" } });

    await as(admin).mutation(api.contents.restore, { contentId: id });
    expect((await as(admin).query(api.calendar.month, { slug: "lili", month: "2026-10" })).contents.some((c) => c._id === id)).toBe(true);

    await as(admin).mutation(api.contents.trash, { contentId: id });
    expect(await t.mutation(internal.contents.purgeExpired, {})).toBe(0); // ainda dentro dos 15 dias
    await t.run((ctx) => ctx.db.patch(id, { deletedAt: Date.now() - 16 * 86_400_000 }));
    expect(await t.mutation(internal.contents.purgeExpired, {})).toBe(1);
    expect(await t.run((ctx) => ctx.db.get(id))).toBeNull();
  });

  test("peça da fila apagada de vez não volta no próximo deploy", async () => {
    const { t, as, admin } = await setup();
    const items = JSON.parse(await (await import("node:fs/promises")).readFile("conteudo/vivi-2026-10.json", "utf8"));
    await t.mutation(internal.imports.apply, { items });
    const month = await as(admin).query(api.calendar.month, { slug: "vivi", month: "2026-10" });
    const first = month.contents.find((c) => c.date === "2026-10-05")!;
    await as(admin).mutation(api.contents.trash, { contentId: first._id });
    expect(await t.mutation(internal.imports.apply, { items: [items[0]] })).toContain("vivi-2026-10-o-que-e-dor: está na lixeira, não mexi");
    await as(admin).mutation(api.contents.remove, { contentId: first._id });
    expect(await t.mutation(internal.imports.apply, { items: [items[0]] })).toContain("vivi-2026-10-o-que-e-dor: apagada pela admin, não recriei");
  });
});

describe("chave fixa da admin", () => {
  test("chave errada não entra", async () => {
    const { t } = await setup();
    expect(await t.mutation(internal.access.userForToken, { token: "x".repeat(40) })).toBeNull();
  });
});

describe("convite por e-mail", () => {
  test("sem Gmail configurado, registra o motivo em vez de quebrar", async () => {
    const { t, as, admin, liliUser } = await setup();
    await expect(as(liliUser).query(api.invites.mailStatus, {})).rejects.toThrow(/administradora/);
    expect((await as(admin).query(api.invites.mailStatus, {})).ready).toBe(false);
    const inviteId = await as(admin).mutation(api.invites.create, { email: "nova@cliente.com", name: "Nova", role: "cliente", clientSlug: "lili", sendEmail: true });
    expect(await t.run((ctx) => ctx.db.get(inviteId))).toMatchObject({ emailPending: true });
    await t.finishAllScheduledFunctions(() => {});
    const after = await t.run((ctx) => ctx.db.get(inviteId));
    expect(after).toMatchObject({ emailPending: false });
    expect(after?.emailError).toMatch(/não configurado/);
  });
});

describe("código por e-mail", () => {
  test("só quem tem acesso pode pedir código", async () => {
    const { t } = await setup();
    expect(await t.query(internal.invites.canSignIn, { email: "LILI@x.com " })).toBe(true);
    expect(await t.query(internal.invites.canSignIn, { email: "estranho@x.com" })).toBe(false);
  });
});

describe("banco de pautas", () => {
  test("cliente anota, estúdio vê e leva ao calendário com briefing", async () => {
    const { as, admin, liliUser, biaUser } = await setup();
    const id = await as(liliUser).mutation(api.pautas.create, { slug: "lili", title: "Rotina de alongamento", format: "reels", month: "2026-11", notes: "Gancho: 3 erros" });
    await expect(as(biaUser).mutation(api.pautas.create, { slug: "lili", title: "x" })).rejects.toThrow(/não encontrado/);
    await expect(as(liliUser).mutation(api.pautas.create, { slug: "lili", title: "  " })).rejects.toThrow(/tema/);
    await as(liliUser).mutation(api.pautas.update, { pautaId: id, format: "stories" });

    let inbox = await as(admin).query(api.dashboard.studioInbox, {});
    expect(inbox.some((i) => i.kind === "pautas" && i.clientSlug === "lili")).toBe(true);
    expect((await as(admin).query(api.pautas.forStudio, {})).map((p) => p._id)).toContain(id);

    await as(admin).mutation(api.pautas.markSeen, { slug: "lili" });
    inbox = await as(admin).query(api.dashboard.studioInbox, {});
    expect(inbox.some((i) => i.kind === "pautas")).toBe(false);

    await expect(as(liliUser).mutation(api.pautas.toCalendar, { pautaId: id, date: "2026-11-03", platform: "instagram", format: "reels" })).rejects.toThrow(/administradora/);
    const contentId = await as(admin).mutation(api.pautas.toCalendar, { pautaId: id, date: "2026-11-03", platform: "instagram", format: "reels" });
    const [p] = await as(liliUser).query(api.pautas.list, { slug: "lili" });
    expect(p).toMatchObject({ status: "calendario", canEdit: false, content: { _id: contentId, status: "producao" } });
    const piece = await as(admin).query(api.contents.get, { contentId });
    expect(piece.briefing?.body).toContain("Gancho: 3 erros");
    await expect(as(liliUser).mutation(api.pautas.update, { pautaId: id, title: "Outro" })).rejects.toThrow(/calendário/);

    await as(admin).mutation(api.contents.remove, { contentId });
    const [back] = await as(liliUser).query(api.pautas.list, { slug: "lili" });
    expect(back).toMatchObject({ status: "vista", content: null });
  });
});

describe("instagram automático", () => {
  test("conecta, busca posts com métricas, liga à peça e monta o relatório", async () => {
    const { t, as, admin, liliUser } = await setup();
    process.env.IG_APP_ID = "app";
    process.env.IG_APP_SECRET = "segredo";
    process.env.SITE_URL = "https://hub.test";
    // Peça aprovada do dia 20 que deve virar "postado" sozinha.
    const contentId = await t.run(async (ctx) => {
      const lili = (await ctx.db.query("clients").withIndex("by_slug", (q) => q.eq("slug", "lili")).first())!;
      return await ctx.db.insert("contents", { clientId: lili._id, date: "2026-10-20", platform: "instagram", format: "reels", title: "Reel do dia 20", status: "aprovado", version: 1 });
    });

    const link = await as(admin).mutation(api.instagram.createConnectLink, { clientSlug: "lili" });
    const state = new URL(link).searchParams.get("s")!;
    const info = await t.query(api.instagram.connectInfo, { state });
    expect(info.ok && info.authUrl).toContain("facebook.com/v23.0/dialog/oauth");

    const replies: [RegExp, unknown][] = [
      [/fb_exchange_token/, { access_token: "longo" }],
      [/oauth\/access_token/, { access_token: "curto" }],
      [/\/me\/accounts/, { data: [{ name: "Lili Fisio", access_token: "pagina", instagram_business_account: { id: "99", username: "lili.fisio", followers_count: 1200 } }] }],
      [/\/99\/media/, { data: [
        { id: "m1", media_type: "VIDEO", media_product_type: "REELS", permalink: "https://instagram.com/reel/1", timestamp: "2026-10-20T15:00:00+0000", like_count: 10, comments_count: 2 },
        { id: "m2", media_type: "CAROUSEL_ALBUM", media_product_type: "FEED", permalink: "https://instagram.com/p/2", timestamp: "2026-10-21T15:00:00+0000", like_count: 5, comments_count: 1 },
      ] }],
      [/\/99\/stories/, { data: [] }],
      [/m1\/insights/, { data: [{ name: "reach", values: [{ value: 900 }] }, { name: "views", values: [{ value: 1500 }] }, { name: "saved", values: [{ value: 30 }] }, { name: "shares", values: [{ value: 12 }] }, { name: "total_interactions", values: [{ value: 54 }] }] }],
      [/m2\/insights/, { data: [{ name: "reach", values: [{ value: 300 }] }, { name: "total_interactions", values: [{ value: 9 }] }] }],
      [/\/99\?/, { username: "lili.fisio", followers_count: 1200 }],
    ];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      const hit = replies.find(([re]) => re.test(url));
      return new Response(JSON.stringify(hit ? hit[1] : { error: { message: `sem mock: ${url}` } }), { status: hit ? 200 : 400 });
    }) as typeof fetch;
    try {
      const r = await t.action(api.instagram.finishConnect, { state, code: "abc" });
      expect(r.connected).toBe("lili.fisio");
      await t.finishAllScheduledFunctions(() => {});
    } finally {
      globalThis.fetch = realFetch;
    }

    const piece = await as(admin).query(api.contents.get, { contentId });
    expect(piece.content).toMatchObject({ status: "publicado", externalUrl: "https://instagram.com/reel/1" });

    await expect(as(liliUser).query(api.instagram.report, { slug: "lili", from: "2026-10-19", to: "2026-10-25" })).rejects.toThrow(/estúdio/);
    const rep = await as(admin).query(api.instagram.report, { slug: "lili", from: "2026-10-19", to: "2026-10-25" });
    expect(rep.account?.username).toBe("lili.fisio");
    expect(rep.totals).toMatchObject({ posts: 2, reach: 1200, views: 1500, saved: 30 });
    expect(rep.top?.[0]).toMatchObject({ format: "Reels", reach: 900, contentId });
    const week = await as(admin).query(api.instagram.weekSummary, { from: "2026-10-19", to: "2026-10-25" });
    expect(week[0]).toMatchObject({ slug: "lili", current: { reach: 1200 } });
    // Link usado não serve de novo.
    expect((await t.query(api.instagram.connectInfo, { state })).ok).toBe(false);

    // Admin conecta com o próprio Facebook e escolhe qual conta é de qual cliente.
    const adminLink = await as(admin).mutation(api.instagram.createConnectLink, {});
    const s2 = new URL(adminLink).searchParams.get("s")!;
    await t.mutation(internal.instagram.saveCandidates, { state: s2, candidates: [{ igUserId: "77", username: "vivi.acupuntura", pageName: "Vivi", token: "p2" }] });
    const info2 = await t.query(api.instagram.connectInfo, { state: s2 });
    expect(info2.ok && info2.candidates.map((c) => c.username)).toEqual(["vivi.acupuntura"]);
    await expect(as(liliUser).mutation(api.instagram.assignAccounts, { state: s2, pairs: [{ igUserId: "77", clientSlug: "vivi" }] })).rejects.toThrow(/administradora/);
    expect(await as(admin).mutation(api.instagram.assignAccounts, { state: s2, pairs: [{ igUserId: "77", clientSlug: "vivi" }] })).toEqual(["vivi.acupuntura"]);
    const status = await as(admin).query(api.instagram.statusAll, {});
    expect(status.accounts.vivi?.username).toBe("vivi.acupuntura");
  });
});

describe("perfil da cliente", () => {
  test("só o estúdio vê e guarda links, acessos e notas", async () => {
    const { as, admin, liliUser } = await setup();
    await expect(as(liliUser).query(api.profile.get, { slug: "lili" })).rejects.toThrow(/administradora/);
    await expect(as(liliUser).mutation(api.profile.add, { slug: "lili", folder: "Acessos e senhas", kind: "acesso", title: "Instagram", secret: "x" })).rejects.toThrow(/administradora/);

    await as(admin).mutation(api.profile.add, { slug: "lili", folder: "Acessos e senhas", kind: "acesso", title: "Instagram", login: "lili.fisio", secret: "segredo" });
    await as(admin).mutation(api.profile.add, { slug: "lili", folder: "Drive e arquivos", kind: "link", title: "", url: "drive.google.com/abc" });
    await as(admin).mutation(api.profile.add, { slug: "lili", folder: "Contratos", kind: "nota", title: "Renovação", note: "Março" });
    await expect(as(admin).mutation(api.profile.add, { slug: "lili", folder: "Marca", kind: "link", title: "Sem link" })).rejects.toThrow(/link/);

    const p = await as(admin).query(api.profile.get, { slug: "lili" });
    expect(p.folders).toEqual(["Recebidos da cliente", "Drive e arquivos", "Fotos e vídeos", "Marca", "Acessos e senhas", "Anotações", "Contratos"]);
    expect(p.items.find((i) => i.kind === "acesso")).toMatchObject({ login: "lili.fisio", secret: "segredo" });
    expect(p.items.find((i) => i.kind === "link")).toMatchObject({ url: "https://drive.google.com/abc", title: "drive.google.com/abc" });

    await as(admin).mutation(api.profile.renameFolder, { slug: "lili", from: "Contratos", to: "Contrato" });
    const bia = await as(admin).query(api.profile.get, { slug: "bia" });
    expect(bia.items).toHaveLength(0);
    expect((await as(admin).query(api.profile.get, { slug: "lili" })).folders).toContain("Contrato");
  });
});

describe("novo conteúdo com briefing", () => {
  test("briefing escrito na criação fica ligado à peça; vazio não cria", async () => {
    const { as, admin } = await setup();
    const base = { clientSlug: "lili", date: "2026-10-22", title: "Postura", platform: "instagram" as const, format: "reels" as const };
    const withBrief = await as(admin).mutation(api.contents.create, { ...base, briefing: { objective: "Educar", body: "Mostrar 3 erros", links: ["https://x.com/a", ""] } });
    const a = await as(admin).query(api.contents.get, { contentId: withBrief });
    expect(a.briefing).toMatchObject({ body: "Mostrar 3 erros", objective: "Educar", links: ["https://x.com/a"] });
    const empty = await as(admin).mutation(api.contents.create, { ...base, briefing: { body: "  ", links: [] } });
    expect((await as(admin).query(api.contents.get, { contentId: empty })).briefing).toBeNull();
    await expect(as(admin).mutation(api.contents.create, { ...base, briefing: { body: "x", links: ["nada"] } })).rejects.toThrow(/https/);
  });
});

describe("edição pela equipe da cliente", () => {
  test("só com a edição liberada, e só nas peças dela", async () => {
    const { t, as, admin, liliUser, biaUser, waiting, biaContent, lili } = await setup();
    const save = (who: Id<"users">, contentId: Id<"contents">) =>
      as(who).mutation(api.captions.save, { contentId, items: [{ text: "Legenda da equipe" }] });

    await expect(save(liliUser, waiting[0])).rejects.toThrow(/administradora/);
    expect((await as(liliUser).query(api.contents.get, { contentId: waiting[0] })).viewer.canEdit).toBe(false);

    await expect(as(liliUser).mutation(api.clients.setClientCanEdit, { clientId: lili, value: true })).rejects.toThrow(/administradora/);
    await as(admin).mutation(api.clients.setClientCanEdit, { clientId: lili, value: true });

    await save(liliUser, waiting[0]);
    const view = await as(liliUser).query(api.contents.get, { contentId: waiting[0] });
    expect(view.viewer.canEdit).toBe(true);
    expect(view.captions.map((c) => c.text)).toContain("Legenda da equipe");
    await as(liliUser).mutation(api.contents.update, { contentId: waiting[0], title: "Novo título" });
    await as(liliUser).mutation(api.media.add, { contentId: waiting[0], kind: "link", url: "https://drive.google.com/x" });
    expect(await as(liliUser).mutation(api.media.generateUploadUrl, {})).toBeTruthy();

    // Status continua com a admin; peça de outra cliente continua fechada.
    await expect(as(liliUser).mutation(api.contents.setStatus, { contentId: waiting[0], status: "publicado" })).rejects.toThrow(/administradora/);
    await expect(save(liliUser, biaContent)).rejects.toThrow(/não encontrado/);
    await expect(save(biaUser, biaContent)).rejects.toThrow(/administradora/);
    await expect(as(biaUser).mutation(api.media.generateUploadUrl, {})).rejects.toThrow(/administradora/);

    // Ajuste de deploy roda uma vez só: desligar depois vale.
    expect(await t.mutation(internal.clients.applyOnce, { key: "k1", slug: "bia", clientCanEdit: true })).toBe("aplicado");
    await save(biaUser, biaContent);
    await as(admin).mutation(api.clients.setClientCanEdit, { clientId: (await as(admin).query(api.clients.bySlug, { slug: "bia" }))._id, value: false });
    expect(await t.mutation(internal.clients.applyOnce, { key: "k1", slug: "bia", clientCanEdit: true })).toBe("já aplicado");
    await expect(save(biaUser, biaContent)).rejects.toThrow(/administradora/);
  });
});

describe("responsável e prazo", () => {
  test("ficam no briefing e na peça, liberados para todos", async () => {
    const { as, admin, liliUser } = await setup();
    // Cliente também define prazo e responsável.
    const fromClient = await as(liliUser).mutation(api.briefings.create, { slug: "lili", title: "Pedido", body: "Algo", links: [], owner: "Mai", dueDate: "2026-10-10" });
    expect(await as(admin).query(api.briefings.get, { briefingId: fromClient })).toMatchObject({ owner: "Mai", dueDate: "2026-10-10" });

    await as(admin).mutation(api.briefings.update, { briefingId: fromClient, title: "Pedido", body: "Algo", links: [], owner: "mai", dueDate: "2026-10-10" });
    expect(await as(admin).query(api.briefings.get, { briefingId: fromClient })).toMatchObject({ owner: "Mai", dueDate: "2026-10-10" });
    expect(await as(liliUser).query(api.briefings.get, { briefingId: fromClient })).toMatchObject({ owner: "Mai", dueDate: "2026-10-10" });
    await as(liliUser).mutation(api.briefings.update, { briefingId: fromClient, title: "Pedido 2", body: "Algo", links: [], owner: "Mai", dueDate: "2026-10-10" });
    expect(await as(admin).query(api.briefings.get, { briefingId: fromClient })).toMatchObject({ owner: "Mai", dueDate: "2026-10-10" });

    // Começar a criação leva para a peça.
    const contentId = await as(admin).mutation(api.briefings.start, { briefingId: fromClient, date: "2026-10-14", platform: "instagram", format: "reels" });
    expect((await as(admin).query(api.contents.get, { contentId })).content).toMatchObject({ owner: "Mai", dueDate: "2026-10-10" });

    // Trocar na ficha atualiza peça e briefing.
    await as(admin).mutation(api.contents.setTask, { contentId, owner: "Leo", dueDate: "2026-10-12" });
    expect(await as(admin).query(api.briefings.get, { briefingId: fromClient })).toMatchObject({ owner: "Leo", dueDate: "2026-10-12" });
    await as(liliUser).mutation(api.contents.setTask, { contentId, owner: "Leo", dueDate: "2026-10-12" });
    await expect(as(admin).mutation(api.contents.setTask, { contentId, dueDate: "amanhã" })).rejects.toThrow(/Prazo/);

    // Novo conteúdo com responsável e prazo direto.
    const direct = await as(admin).mutation(api.contents.create, { clientSlug: "lili", date: "2026-10-20", title: "X", platform: "instagram", format: "carrossel", owner: "Sarita", dueDate: "2026-10-16" });
    const pipe = await as(admin).query(api.briefings.pipeline, { month: "2026-10" });
    expect(pipe.contents.find((c) => c._id === direct)).toMatchObject({ owner: "Sarita", dueDate: "2026-10-16" });
    expect(pipe.team.slice(0, 3)).toEqual(["Sarita", "Mai", "Leo"]);
    expect((await as(liliUser).query(api.contents.get, { contentId: direct })).content).toMatchObject({ owner: "Sarita", dueDate: "2026-10-16" });
    expect(await as(admin).query(api.team.list, {})).toEqual(["Sarita", "Mai", "Leo"]);
  });
});

describe("aviso de aprovação", () => {
  test("junta peças enviadas em seguida num aviso só e registra o resultado", async () => {
    vi.useFakeTimers();
    try {
      const { t, as, admin, lili } = await setup();
      const ready = await t.run(async (ctx) => {
        const all = await ctx.db.query("contents").withIndex("by_client_date", (q) => q.eq("clientId", lili)).collect();
        return all.filter((c) => c.status === "producao").map((c) => c._id);
      });
      expect(ready.length).toBeGreaterThanOrEqual(2);
      await t.run(async (ctx) => {
        await ctx.db.insert("invites", { email: "lili@x.com", name: "Lili", role: "cliente", clientId: lili, token: "tok-lili" });
      });
      for (const id of ready.slice(0, 2)) {
        await as(admin).mutation(api.media.add, { contentId: id, kind: "link", url: "https://drive.google.com/x" });
        await as(admin).mutation(api.contents.setStatus, { contentId: id, status: "aguardando" });
      }
      const notices = await t.run((ctx) => ctx.db.query("approvalNotices").collect());
      expect(notices).toHaveLength(1);
      expect(notices[0].contentIds).toHaveLength(2);

      const data = await t.query(internal.notify.noticeData, { noticeId: notices[0]._id });
      expect(data?.pieces).toHaveLength(2);
      expect(data?.recipients).toEqual([{ email: "lili@x.com", name: "Lili", token: "tok-lili" }]);

      // Sem Gmail no teste: o motivo fica registrado e aparece na peça.
      await t.finishAllScheduledFunctions(vi.runAllTimers);
      const view = await as(admin).query(api.contents.get, { contentId: ready[0] });
      expect(view.notice?.error).toMatch(/não configurado/);

      // Cliente com aviso desligado não gera e-mail.
      await as(admin).mutation(api.clients.update, { clientId: lili, name: "Lili", niches: [], accentColor: "#C2186B", whatsapp: "(11) 98888-7777", notifyApproval: false });
      const third = ready[2] ?? ready[0];
      await as(admin).mutation(api.contents.setStatus, { contentId: third, status: "producao" });
      await as(admin).mutation(api.media.add, { contentId: third, kind: "link", url: "https://drive.google.com/y" });
      await as(admin).mutation(api.contents.setStatus, { contentId: third, status: "aguardando" });
      expect(await t.run((ctx) => ctx.db.query("approvalNotices").collect())).toHaveLength(1);
      expect((await as(admin).query(api.contents.get, { contentId: third })).client.whatsapp).toBe("5511988887777");
    } finally {
      vi.useRealTimers();
    }
  });

  test("e-mail lista as peças e usa o link pessoal", async () => {
    const { approvalEmail } = await import("../convex/mailer");
    const one = approvalEmail({ name: "Lili Souza", clientName: "Lili", from: "Sarah", pieces: [{ title: "Postura", date: "2026-10-14", format: "reels" }], link: "https://hub/acesso/x?ir=%2Fw%2Flili" });
    expect(one.subject).toBe("Conteúdo para aprovar: Postura");
    expect(one.text).toContain("Oi, Lili!");
    expect(one.html).toContain("14/10");
    const many = approvalEmail({ name: null, clientName: "Lili", from: "Sarah", pieces: [{ title: "A", date: "2026-10-14", format: "reels" }, { title: "B", date: "2026-10-15", format: "carrossel" }], link: "x" });
    expect(many.subject).toBe("2 conteúdos para aprovar, Lili");
  });
});

describe("prévia do feed", () => {
  test("+ põe no topo, carrossel e reels, perfil editável e só a admin mexe", async () => {
    const { t, as, admin, liliUser } = await setup();
    const empty = await as(liliUser).query(api.feed.get, { slug: "lili" });
    expect(empty).toMatchObject({ canManage: true, isAdmin: false, showPlanned: false, pieces: [], posts: [] });

    const files = await t.run(async (ctx) => Promise.all(["a", "b", "c", "d", "v"].map((x) => ctx.storage.store(new Blob([x])))));
    const [a, b, c, d, vid] = files;
    // A cliente monta a prévia do próprio feed, mas não a de outra cliente.
    await expect(as(liliUser).mutation(api.feed.addPosts, { slug: "bia", where: "topo", items: [{ storageIds: [a], isVideo: false }] })).rejects.toThrow(/não encontrado/);
    await expect(as(liliUser).mutation(api.feed.setShowPlanned, { slug: "lili", value: true })).rejects.toThrow(/administradora/);

    // Posts antigos no fim, depois o próximo post (carrossel) e um reels no topo.
    await as(admin).mutation(api.feed.addPosts, { slug: "lili", where: "fim", items: [{ storageIds: [a], isVideo: false }] });
    await as(admin).mutation(api.feed.addPosts, { slug: "lili", where: "topo", items: [{ storageIds: [b, c, d], isVideo: false }] });
    await as(admin).mutation(api.feed.addPosts, { slug: "lili", where: "topo", items: [{ storageIds: [vid], isVideo: true }] });
    let posts = (await as(admin).query(api.feed.get, { slug: "lili" })).posts;
    expect(posts.map((p) => p.kind)).toEqual(["reels", "carrossel", "post"]);
    expect(posts[0].isVideo).toBe(true);
    expect(posts[1].extras).toHaveLength(2);

    await as(admin).mutation(api.feed.movePost, { postId: posts[2]._id, direction: -1 });
    await as(admin).mutation(api.feed.setKind, { postId: posts[2]._id, kind: "carrossel" });
    posts = (await as(admin).query(api.feed.get, { slug: "lili" })).posts;
    expect(posts.map((p) => p.kind)).toEqual(["reels", "carrossel", "carrossel"]);
    await as(admin).mutation(api.feed.removePost, { postId: posts[2]._id });
    expect((await as(admin).query(api.feed.get, { slug: "lili" })).posts).toHaveLength(2);

    // Arrastar: nova ordem inteira; enquadramento com limites.
    const two = (await as(admin).query(api.feed.get, { slug: "lili" })).posts;
    await as(admin).mutation(api.feed.reorder, { slug: "lili", ids: [two[1]._id, two[0]._id] });
    await as(liliUser).mutation(api.feed.reorder, { slug: "lili", ids: [two[1]._id, two[0]._id] });
    await as(admin).mutation(api.feed.setFrame, { postId: two[0]._id, zoom: 9, focusX: -5, focusY: 30 });
    const after = (await as(admin).query(api.feed.get, { slug: "lili" })).posts;
    expect(after.map((p) => p._id)).toEqual([two[1]._id, two[0]._id]);
    expect(after[1]).toMatchObject({ zoom: 3, focusX: 0, focusY: 30 });
    expect(after[0]).toMatchObject({ zoom: 1, focusX: 50, focusY: 50 });

    // Fixados: aparecem primeiro, no máximo 3.
    const extra = await t.run(async (ctx) => Promise.all(["e", "f"].map((x) => ctx.storage.store(new Blob([x])))));
    await as(admin).mutation(api.feed.addPosts, { slug: "lili", where: "fim", items: extra.map((id) => ({ storageIds: [id], isVideo: false })) });
    const four = (await as(admin).query(api.feed.get, { slug: "lili" })).posts;
    expect(four).toHaveLength(4);
    await as(admin).mutation(api.feed.setPinned, { postId: four[3]._id, pinned: true });
    let pinnedView = (await as(admin).query(api.feed.get, { slug: "lili" })).posts;
    expect(pinnedView[0]).toMatchObject({ _id: four[3]._id, pinned: true });
    await as(admin).mutation(api.feed.setPinned, { postId: four[0]._id, pinned: true });
    await as(admin).mutation(api.feed.setPinned, { postId: four[1]._id, pinned: true });
    await expect(as(admin).mutation(api.feed.setPinned, { postId: four[2]._id, pinned: true })).rejects.toThrow(/3 posts fixados/);
    await as(admin).mutation(api.feed.setPinned, { postId: four[3]._id, pinned: false });
    pinnedView = (await as(admin).query(api.feed.get, { slug: "lili" })).posts;
    expect(pinnedView.filter((p) => p.pinned)).toHaveLength(2);

    // Editar perfil.
    await as(admin).mutation(api.feed.updateProfile, { slug: "lili", handle: "https://instagram.com/liliexplica/", name: "Lili Explica", bio: "Fisio", link: "", posts: "", followers: "12,3 mil", following: "512" });
    const prof = (await as(liliUser).query(api.feed.get, { slug: "lili" })).profile;
    expect(prof).toMatchObject({ handle: "liliexplica", name: "Lili Explica", bio: "Fisio", followers: "12,3 mil", following: "512", posts: "" });
    await expect(as(admin).mutation(api.feed.updateProfile, { slug: "lili", handle: "não vale", name: "", bio: "", link: "", posts: "", followers: "", following: "" })).rejects.toThrow(/Instagram/);

    // Peças do calendário no topo, sem stories, ideias nem publicadas.
    await as(admin).mutation(api.feed.setShowPlanned, { slug: "lili", value: true });
    const planned = (await as(liliUser).query(api.feed.get, { slug: "lili" })).pieces;
    expect(planned.length).toBeGreaterThan(0);
    expect(planned.every((p) => p.format !== "stories" && p.status !== "ideia")).toBe(true);
    expect((await as(admin).query(api.feed.get, { slug: "lili" })).plannedCount).toBe(planned.length);
    await expect(as(liliUser).query(api.feed.get, { slug: "bia" })).rejects.toThrow(/não encontrado/);
  });
});

describe("feed por link", () => {
  test("busca a capa do post do Instagram e põe no topo; cliente não usa", async () => {
    const { as, admin, liliUser } = await setup();
    const realFetch = globalThis.fetch;
    const seen: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const u = String(input);
      seen.push(u);
      if (u.startsWith("https://instagram.com/reel/ABC123")) {
        return new Response('<meta property="og:image" content="https://scontent.cdninstagram.com/capa.jpg?a=1&amp;b=2" />', { status: 200 });
      }
      if (u.startsWith("https://scontent.cdninstagram.com/capa.jpg")) {
        return new Response(new Blob(["jpg"], { type: "image/jpeg" }), { status: 200, headers: { "content-type": "image/jpeg" } });
      }
      return new Response("", { status: 404 });
    }) as typeof fetch;
    try {
      await expect(as(liliUser).action(api.feed.addFromLink, { slug: "bia", url: "https://www.instagram.com/reel/ABC123/" })).rejects.toThrow(/não é seu/);
      expect(await as(admin).action(api.feed.addFromLink, { slug: "lili", url: "instagram.com/reel/ABC123/?igsh=x" })).toEqual({ kind: "reels" });
      expect(seen).toContain("https://scontent.cdninstagram.com/capa.jpg?a=1&b=2");
      const posts = (await as(admin).query(api.feed.get, { slug: "lili" })).posts;
      expect(posts).toHaveLength(1);
      expect(posts[0].kind).toBe("reels");
      await expect(as(admin).action(api.feed.addFromLink, { slug: "lili", url: "https://www.instagram.com/lili/" })).rejects.toThrow(/Instagram não liberou/);
      await expect(as(admin).action(api.feed.addFromLink, { slug: "lili", url: "https://site-sem-capa.com/x" })).rejects.toThrow(/Ctrl\+V/);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

describe("ver como cliente", () => {
  test("admin vira cliente daquele espaço, não aprova, e volta", async () => {
    const { as, admin, waiting } = await setup();
    await as(admin).mutation(api.viewer.setViewAs, { slug: "lili" });
    expect(await as(admin).query(api.viewer.me, {})).toMatchObject({ role: "cliente", viewingAs: true, client: { slug: "lili" } });
    // Como cliente: não vê o estúdio nem outra cliente, não vê o briefing e não decide.
    await expect(as(admin).query(api.clients.listForStudio, { month: "2026-10", today: "2026-10-05" })).rejects.toThrow(/administradora/);
    await expect(as(admin).query(api.clients.bySlug, { slug: "bia" })).rejects.toThrow(/não encontrado/);
    const view = await as(admin).query(api.contents.get, { contentId: waiting[0] });
    expect(view.viewer.role).toBe("cliente");
    await expect(as(admin).mutation(api.contents.decide, { contentId: waiting[0], type: "aprovar" })).rejects.toThrow(/vendo como a cliente/);
    // Sai do modo mesmo estando "como cliente".
    await as(admin).mutation(api.viewer.setViewAs, {});
    expect(await as(admin).query(api.viewer.me, {})).toMatchObject({ role: "admin", viewingAs: false });
  });

  test("cliente não liga o modo", async () => {
    const { as, liliUser } = await setup();
    await expect(as(liliUser).mutation(api.viewer.setViewAs, { slug: "bia" })).rejects.toThrow(/administradora/);
  });
});

describe("página para aprovar", () => {
  test("lista o que espera a cliente; links pessoais só para a admin", async () => {
    const { t, as, admin, liliUser, lili } = await setup();
    await t.run(async (ctx) => {
      await ctx.db.insert("invites", { email: "lili@x.com", name: "Lili", role: "cliente", clientId: lili, token: "tok-lili" });
    });
    const forClient = await as(liliUser).query(api.approvals.list, { slug: "lili" });
    expect(forClient.items.map((i) => i.date)).toEqual(["2026-10-13", "2026-10-15", "2026-10-20", "2026-10-29"]);
    expect(forClient).toMatchObject({ isAdmin: false, people: [], whatsapp: null });
    const forAdmin = await as(admin).query(api.approvals.list, { slug: "lili" });
    expect(forAdmin.people).toEqual([{ name: "Lili", token: "tok-lili" }]);
    expect((await as(liliUser).query(api.clients.bySlug, { slug: "lili" })).waitingCount).toBe(4);
    await expect(as(liliUser).query(api.approvals.list, { slug: "bia" })).rejects.toThrow(/não encontrado/);
  });
});

describe("plano do mês", () => {
  test("fila cria peças e plano; cliente só vê depois de enviado e aprova", async () => {
    const { t, as, admin, biaUser, liliUser } = await setup();
    await t.mutation(internal.imports.apply, {
      items: [
        { key: "p-1", client: "bia", date: "2026-11-11", platform: "instagram", format: "reels", title: "Sobrancelha", pillar: "Serviço", status: "ideia" },
        { key: "p-2", client: "bia", date: "2026-11-19", platform: "instagram", format: "reels", title: "Tour", pillar: "Novo espaço", status: "ideia" },
      ],
    });
    const msg = await t.mutation(internal.plans.apply, {
      plan: {
        key: "bia-11",
        client: "bia",
        month: "2026-11",
        theme: "Novembro decide o dezembro.",
        phases: [
          { name: "Desejo", start: "2026-11-11", end: "2026-11-15" },
          { name: "Confiança", start: "2026-11-16", end: "2026-11-23" },
        ],
        highlight: { title: "Espaço novo", pillar: "Novo espaço" },
        needs: [{ text: "Mandar datas", due: "Até 26/11" }],
        pieces: [{ key: "p-2", hook: "Bem-vinda", essential: true }],
      },
    });
    expect(msg).toMatch(/criado e enviado/);
    // Regra: subiu pela fila, já está esperando a cliente (e o e-mail foi agendado).
    expect((await as(biaUser).query(api.plans.get, { slug: "bia", month: "2026-11" })).plan?.status).toBe("aguardando");
    const queued = await t.run(async (ctx) => (await ctx.db.system.query("_scheduled_functions").collect()).map((f) => f.name));
    expect(queued.some((n) => n.includes("sendPlanReady"))).toBe(true);
    await as(admin).mutation(api.plans.setStatus, { slug: "bia", month: "2026-11", status: "rascunho" });

    // Rascunho: a cliente não vê.
    expect((await as(biaUser).query(api.plans.get, { slug: "bia", month: "2026-11" })).plan).toBeNull();
    const adminView = await as(admin).query(api.plans.get, { slug: "bia", month: "2026-11" });
    expect(adminView.plan?.status).toBe("rascunho");
    expect(adminView.pieces.map((p) => p.status)).toEqual(["ideia", "ideia"]);
    expect(adminView.pieces[1]).toMatchObject({ hook: "Bem-vinda", essential: true });

    // Cliente não envia nem edita; outra cliente não lê.
    await expect(as(biaUser).mutation(api.plans.setStatus, { slug: "bia", month: "2026-11", status: "aguardando" })).rejects.toThrow(/administradora/);
    await expect(as(liliUser).query(api.plans.get, { slug: "bia", month: "2026-11" })).rejects.toThrow(/não encontrado/);

    // Ideia do plano fica fora do calendário até a aprovação.
    const cal = await as(biaUser).query(api.calendar.month, { slug: "bia", month: "2026-11" });
    expect(cal.contents.map((c) => c.title)).toEqual(["Sobrancelha"]);
    expect(cal.planHeld?.count).toBe(1);
    const badgeBefore = (await as(biaUser).query(api.clients.bySlug, { slug: "bia" })).waitingCount;
    await as(admin).mutation(api.plans.setStatus, { slug: "bia", month: "2026-11", status: "aguardando" });
    // Enviou: e-mail para a cliente agendado e o plano conta no "Aprovar".
    const jobs = await t.run(async (ctx) => (await ctx.db.system.query("_scheduled_functions").collect()).map((f) => f.name));
    expect(jobs.some((n) => n.includes("sendPlanReady"))).toBe(true);
    expect((await as(biaUser).query(api.clients.bySlug, { slug: "bia" })).waitingCount).toBe(badgeBefore + 1);
    expect(await as(biaUser).query(api.plans.pending, { slug: "bia" })).toEqual([{ month: "2026-11", theme: "Novembro decide o dezembro.", status: "aguardando" }]);
    const view = await as(biaUser).query(api.plans.get, { slug: "bia", month: "2026-11" });
    expect(view.canDecide).toBe(true);

    // Ajuste exige texto; marcar pendência; aprovar.
    await expect(as(biaUser).mutation(api.plans.decide, { slug: "bia", month: "2026-11", type: "ajuste" })).rejects.toThrow(/mudar/);
    await as(biaUser).mutation(api.plans.toggleNeed, { slug: "bia", month: "2026-11", index: 0 });
    await as(biaUser).mutation(api.plans.decide, { slug: "bia", month: "2026-11", type: "aprovado" });
    const after = await as(admin).query(api.plans.get, { slug: "bia", month: "2026-11" });
    expect(after.plan?.status).toBe("aprovado");
    // Só a peça citada no plano entra no calendário como Em produção.
    expect(after.pieces.map((p) => p.status)).toEqual(["ideia", "producao"]);
    const cal2 = await as(biaUser).query(api.calendar.month, { slug: "bia", month: "2026-11" });
    expect(cal2.contents.map((c) => c.title)).toEqual(["Sobrancelha", "Tour"]);
    expect(cal2.planHeld).toBeNull();
    const mail = await t.run(async (ctx) => (await ctx.db.system.query("_scheduled_functions").collect()).map((f) => f.name));
    expect(mail.some((n) => n.includes("sendPlanDecision"))).toBe(true);
    expect(after.plan?.needs[0].done).toBe(true);
    expect(after.plan?.decision?.name).toBe("Bia");

    // Plano já enviado não é sobrescrito pela fila.
    expect(await t.mutation(internal.plans.apply, { plan: { key: "bia-11", client: "bia", month: "2026-11", theme: "Outro" } })).toMatch(/não mexi/);
  });

  test("admin salva o plano pela tela e só aceita peças da própria cliente", async () => {
    const { as, admin, biaContent } = await setup();
    const base = { slug: "lili", month: "2026-10", theme: "Tema", palette: ["#5C0F31", "rosa"], moodPhrases: [], goals: [], phases: [], needs: [] };
    await expect(as(admin).mutation(api.plans.save, { ...base, pieces: [{ contentId: biaContent }] })).rejects.toThrow(/outra cliente/);
    await expect(as(admin).mutation(api.plans.save, { ...base, theme: " ", pieces: [] })).rejects.toThrow(/tema/);
    await as(admin).mutation(api.plans.save, { ...base, pieces: [] });
    const view = await as(admin).query(api.plans.get, { slug: "lili", month: "2026-10" });
    expect(view.plan?.palette).toEqual(["#5C0F31"]);
    expect(view.pieces.length).toBe(12);
  });
});

describe("virada do mês", () => {
  test("o que ficou em aberto de meses anteriores sai da entrada e vai para o Arquivo", async () => {
    const { as, admin } = await setup();
    const before = await as(admin).query(api.dashboard.studioHome, { today: "2026-10-20" });
    const after = await as(admin).query(api.dashboard.studioHome, { today: "2026-11-09" });
    expect(before.counts.archived).toBe(0);
    expect(after.late.every((c) => c.date >= "2026-11-01")).toBe(true);
    expect(after.counts.archived).toBeGreaterThan(0);
    expect(after.counts.aguardando).toBe(0);
    const arq = await as(admin).query(api.dashboard.archive, { today: "2026-11-09" });
    expect(arq.length).toBe(after.counts.archived);
    expect(arq.every((c) => c.date < "2026-11-01" && c.status !== "publicado")).toBe(true);
    const inbox = await as(admin).query(api.dashboard.studioInbox, { today: "2026-11-09" });
    expect(inbox.filter((i) => i.kind === "ajuste")).toEqual([]);
  });
});

describe("avisos", () => {
  test("entrada no Hub, online e movimentos das clientes; admin lê e zera", async () => {
    const { t, as, admin, biaUser } = await setup();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-16T12:00:00Z"));
    await as(biaUser).mutation(api.presence.ping, {});
    await as(biaUser).mutation(api.presence.ping, {}); // logo em seguida: não duplica
    await as(admin).mutation(api.presence.ping, {}); // admin não conta
    const bia = (f: Awaited<ReturnType<typeof getFeed>>) => f.clients.find((c) => c.slug === "bia")!;
    const getFeed = () => as(admin).query(api.presence.feed, {});
    let feed = await getFeed();
    expect(bia(feed).items.filter((i) => i.kind === "entrada")).toHaveLength(1);
    expect(bia(feed).people[0].online).toBe(true);
    expect(bia(feed).people[0].lastEntryAt).not.toBeNull();
    expect(await as(admin).query(api.presence.unread, {})).toBeGreaterThan(0);
    expect(await as(biaUser).query(api.presence.unread, {})).toBeNull();
    await expect(as(biaUser).query(api.presence.feed, {})).rejects.toThrow(/administradora/);

    await as(admin).mutation(api.presence.markSeen, {});
    expect(await as(admin).query(api.presence.unread, {})).toBe(0);

    // Volta depois de 1 hora: nova entrada; quem não deu sinal há 3 min sai do online.
    vi.setSystemTime(new Date("2026-11-16T13:00:00Z"));
    feed = await getFeed();
    expect(bia(feed).people[0].online).toBe(false);
    await as(biaUser).mutation(api.presence.ping, {});
    feed = await getFeed();
    expect(bia(feed).items.filter((i) => i.kind === "entrada")).toHaveLength(2);
    void t;
    vi.useRealTimers();
  });
});

describe("equipe com edição liberada cria post completo", () => {
  test("cria conteúdo direto e transforma o próprio briefing em post; sem edição liberada, não", async () => {
    const { t, as, biaUser } = await setup();
    const base = { clientSlug: "bia", date: "2026-11-20", title: "POV: você é musicista", platform: "instagram" as const, format: "reels" as const };
    await expect(as(biaUser).mutation(api.contents.create, base)).rejects.toThrow(/administradora/);
    await t.mutation(internal.clients.applyOnce, { key: "lib", slug: "bia", clientCanEdit: true });
    const id = await as(biaUser).mutation(api.contents.create, { ...base, owner: "Mai", dueDate: "2026-11-18" });
    const got = await as(biaUser).query(api.contents.get, { contentId: id });
    expect(got.viewer.canEdit).toBe(true);
    // Com quem está e prazo: liberado para todos.
    expect(got.content.owner).toBe("Mai");
    await as(biaUser).mutation(api.contents.setTask, { contentId: id, owner: "Leo", dueDate: "2026-11-19" });
    expect((await as(biaUser).query(api.contents.get, { contentId: id })).content).toMatchObject({ owner: "Leo", dueDate: "2026-11-19" });
    expect(got.content.title).toBe("POV: você é musicista");
    // Briefing que ela abriu vira post também.
    const briefingId = await as(biaUser).mutation(api.briefings.create, { slug: "bia", title: "Show no Mulungu Cultural", body: "Divulgar o show", links: [] });
    const fromBrief = await as(biaUser).mutation(api.briefings.start, { briefingId, date: "2026-11-21", platform: "instagram", format: "carrossel" });
    expect((await as(biaUser).query(api.contents.get, { contentId: fromBrief })).content.title).toBe("Show no Mulungu Cultural");
  });
});

describe("histórico de versões e backup", () => {
  test("guarda antes de mudar, restaura e traz briefing apagado de volta; backup diário", async () => {
    const { t, as, admin, liliUser, waiting } = await setup();
    // Briefing: edita, apaga e traz de volta.
    const b = await as(liliUser).mutation(api.briefings.create, { slug: "lili", title: "Pedido", body: "Versão 1", links: [] });
    await as(liliUser).mutation(api.briefings.update, { briefingId: b, title: "Pedido", body: "Versão 2", links: [] });
    let revs = await as(admin).query(api.revisions.list, { targetId: b });
    expect(revs).toHaveLength(1);
    await as(admin).mutation(api.revisions.restore, { revisionId: revs[0]._id });
    expect((await as(admin).query(api.briefings.get, { briefingId: b })).body).toBe("Versão 1");
    await as(admin).mutation(api.briefings.remove, { briefingId: b });
    const gone = await as(admin).query(api.revisions.deletedBriefings, {});
    expect(gone.map((g) => g.label)).toContain("Pedido");
    const back = await as(admin).mutation(api.revisions.restore, { revisionId: gone[0]._id });
    expect((await as(admin).query(api.briefings.get, { briefingId: back.briefingId! })).body).toBe("Versão 1");
    expect(await as(admin).query(api.revisions.deletedBriefings, {})).toHaveLength(0);

    // Peça: muda a data e volta.
    const contentId = waiting[0];
    const before = (await as(admin).query(api.contents.get, { contentId })).content.date;
    await as(admin).mutation(api.contents.update, { contentId, date: "2026-12-31" });
    revs = await as(admin).query(api.revisions.list, { targetId: contentId });
    await as(admin).mutation(api.revisions.restore, { revisionId: revs.find((r) => r.kind === "conteudo")!._id });
    expect((await as(admin).query(api.contents.get, { contentId })).content.date).toBe(before);
    // A cliente vê as versões da própria conta, mas sem edição liberada não restaura.
    revs = await as(liliUser).query(api.revisions.list, { targetId: contentId });
    expect(revs.length).toBeGreaterThan(0);
    await expect(as(liliUser).mutation(api.revisions.restore, { revisionId: revs[0]._id })).rejects.toThrow(/estúdio/);

    // Backup.
    await t.action(internal.revisions.runBackup, {});
    const bk = await as(admin).query(api.revisions.backups, {});
    expect(bk).toHaveLength(1);
    expect(bk[0].counts.contents).toBeGreaterThan(0);
  });
});

describe("histórico da cliente e salvamento automático", () => {
  test("gravações seguidas viram uma versão e uma linha; equipe com edição vê e restaura", async () => {
    const { t, as, admin, biaUser, liliUser, biaContent } = await setup();
    await t.mutation(internal.clients.applyOnce, { key: "lib", slug: "bia", clientCanEdit: true });
    const original = (await as(admin).query(api.contents.get, { contentId: biaContent })).content.title;
    // Autosave: três gravações seguidas da mesma pessoa.
    for (const title of ["Primeiro", "Primeiro rascunho", "Primeiro rascunho ok"]) {
      await as(biaUser).mutation(api.contents.update, { contentId: biaContent, title });
    }
    await as(biaUser).mutation(api.contents.update, { contentId: biaContent, date: "2026-11-20" });
    const revs = await as(biaUser).query(api.revisions.list, { targetId: biaContent });
    expect(revs.filter((r) => r.reason === "Antes de editar a ficha")).toHaveLength(1);
    const hist = await as(biaUser).query(api.revisions.forClient, { slug: "bia" });
    const edits = hist.changes.filter((c) => c.kind === "edicao" && c.contentId === biaContent);
    expect(edits).toHaveLength(1);
    expect(edits[0].summary).toMatch(/tema.*data/i);
    // Legendas: a gravação devolve os ids, a próxima atualiza sem duplicar.
    const ids = await as(biaUser).mutation(api.captions.save, { contentId: biaContent, items: [{ text: "Oi" }, { text: "" }] });
    expect(ids[0]).toBeTruthy();
    expect(ids[1]).toBeNull();
    await as(biaUser).mutation(api.captions.save, { contentId: biaContent, items: [{ _id: ids[0] as Id<"captions">, text: "Oi, gente" }] });
    expect((await as(biaUser).query(api.contents.get, { contentId: biaContent })).captions).toHaveLength(1);
    // A equipe restaura a ficha.
    const v = (await as(biaUser).query(api.revisions.forClient, { slug: "bia" })).versions.find((x) => x.kind === "conteudo")!;
    expect(v.canRestore).toBe(true);
    await as(biaUser).mutation(api.revisions.restore, { revisionId: v._id });
    expect((await as(biaUser).query(api.contents.get, { contentId: biaContent })).content.title).toBe(original);
    // Cada cliente só vê o próprio histórico.
    await expect(as(liliUser).query(api.revisions.forClient, { slug: "bia" })).rejects.toThrow();
  });
});

describe("painel da cliente no estúdio", () => {
  test("visão do mês, pastas criadas, arquivos em lote e mover de pasta; só a admin", async () => {
    const { t, as, admin, liliUser } = await setup();
    const panel = await as(admin).query(api.panel.get, { slug: "lili", today: "2026-10-15" });
    expect(panel.counts.total).toBeGreaterThan(0);
    expect(panel.folders.map((f) => f.name)).toContain("Recebidos da cliente");
    await as(admin).mutation(api.profile.createFolder, { slug: "lili", name: "Show de dezembro" });
    const fileId = await t.run((ctx) => ctx.storage.store(new Blob(["x"], { type: "image/png" })));
    expect(await as(admin).mutation(api.profile.addFiles, { slug: "lili", folder: "Show de dezembro", files: [{ id: fileId, name: "foto.png", type: "image/png" }] })).toBe(1);
    let profile = await as(admin).query(api.profile.get, { slug: "lili" });
    expect(profile.folders).toContain("Show de dezembro");
    const item = profile.items.find((i) => i.title === "foto.png")!;
    await expect(as(admin).mutation(api.profile.deleteFolder, { slug: "lili", name: "Show de dezembro" })).rejects.toThrow(/vazia/);
    await as(admin).mutation(api.profile.moveItem, { itemId: item._id, folder: "Fotos e vídeos" });
    await as(admin).mutation(api.profile.deleteFolder, { slug: "lili", name: "Show de dezembro" });
    profile = await as(admin).query(api.profile.get, { slug: "lili" });
    expect(profile.folders).not.toContain("Show de dezembro");
    expect(profile.items.find((i) => i._id === item._id)?.folder).toBe("Fotos e vídeos");
    await expect(as(liliUser).query(api.panel.get, { slug: "lili", today: "2026-10-15" })).rejects.toThrow();
  });
});

describe("recado do estúdio no Hub", () => {
  test("cliente vê, responde, o estúdio acompanha; prévia e admin não contam", async () => {
    const { t, as, admin, biaUser } = await setup();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-20T12:00:00Z"));
    const mine = await as(biaUser).query(api.notices.mine, { slug: "bia" });
    expect(mine?.seenAt).toBeNull();
    expect(await as(admin).query(api.notices.mine, { slug: "bia" })).toBeNull();
    await as(biaUser).mutation(api.notices.seen, { slug: "bia" });
    await as(biaUser).mutation(api.notices.answer, { slug: "bia", answer: "continuar" });
    const after = await as(biaUser).query(api.notices.mine, { slug: "bia" });
    expect(after?.answer).toBe("continuar");
    const st = await as(admin).query(api.notices.status, {});
    const bia = st.clients.find((c) => c.slug === "bia")!;
    expect(bia.people[0].answer).toBe("continuar");
    await expect(as(biaUser).query(api.notices.status, {})).rejects.toThrow();
    // Depois de 12/12 o recado sai do ar.
    vi.setSystemTime(new Date("2026-12-13T12:00:00Z"));
    expect(await as(biaUser).query(api.notices.mine, { slug: "bia" })).toBeNull();
    vi.useRealTimers();
    await t.finishAllScheduledFunctions(vi.runAllTimers).catch(() => undefined);
  });
});

describe("materiais para baixar na peça", () => {
  test("admin anexa, cliente vê e baixa, cliente sem edição não anexa", async () => {
    const { t, as, admin, liliUser, waiting } = await setup();
    const contentId = waiting[0];
    const id = await t.run((ctx) => ctx.storage.store(new Blob(["%PDF"], { type: "application/pdf" })));
    await as(admin).mutation(api.contents.addAttachments, { contentId, files: [{ id, name: "Direcional.pdf", type: "application/pdf", size: 4 }] });
    const seen = await as(liliUser).query(api.contents.get, { contentId });
    expect(seen.content.attachments[0].name).toBe("Direcional.pdf");
    expect(seen.content.attachments[0].url).toBeTruthy();
    await expect(as(liliUser).mutation(api.contents.addAttachments, { contentId, files: [{ id, name: "x.pdf", type: "application/pdf" }] })).rejects.toThrow();
    await as(admin).mutation(api.contents.removeAttachment, { contentId, id });
    expect((await as(admin).query(api.contents.get, { contentId })).content.attachments).toHaveLength(0);
  });
});

describe("comentários com ponto e áudio", () => {
  test("ponto na arte e áudio voltam na peça, e só texto vazio sem áudio falha", async () => {
    const { t, as, liliUser, waiting } = await setup();
    const id = waiting[0];
    await as(liliUser).mutation(api.comments.add, { contentId: id, body: "Troca esta foto", mediaOrder: 2, pinX: 31.26, pinY: 70 });
    const audioId = await t.run(async (ctx) => ctx.storage.store(new Blob(["abc"], { type: "audio/mp4" })));
    await as(liliUser).mutation(api.comments.add, { contentId: id, body: "", audioId, audioSecs: 12 });
    await expect(as(liliUser).mutation(api.comments.add, { contentId: id, body: "  " })).rejects.toThrow(/grave um áudio/);
    await expect(as(liliUser).mutation(api.comments.add, { contentId: id, body: "x", pinX: 120, pinY: 5, mediaOrder: 1 })).rejects.toThrow(/Marque/);
    const data = await as(liliUser).query(api.contents.get, { contentId: id });
    const pin = data.comments.find((c) => c.pinX !== null)!;
    expect(pin).toMatchObject({ mediaOrder: 2, pinX: 31.3, pinY: 70 });
    const audio = data.comments.find((c) => c.audioUrl)!;
    expect(audio.audioSecs).toBe(12);
  });
});

describe("antes e depois", () => {
  test("compara a versão anterior com a atual", async () => {
    const { t, as, admin, waiting } = await setup();
    const id = waiting[0];
    await t.run(async (ctx) => {
      const c = (await ctx.db.get(id))!;
      const img = await ctx.storage.store(new Blob(["png"], { type: "image/png" }));
      await ctx.db.insert("media", { contentId: id, version: c.version, order: 0, kind: "imagem", storageId: img });
    });
    expect(await as(admin).query(api.contents.compare, { contentId: id })).toBeNull();
    await as(admin).mutation(api.contents.newVersion, { contentId: id, copyMedia: true });
    const cmp = await as(admin).query(api.contents.compare, { contentId: id });
    expect(cmp?.afterVersion).toBe(cmp!.beforeVersion + 1);
    expect(cmp!.cards.every((c) => !c.changed)).toBe(true);
  });
});

describe("agenda e resumo semanal", () => {
  test("link secreto gera a agenda .ics só da cliente certa", async () => {
    const { t, as, liliUser } = await setup();
    const token = await as(liliUser).mutation(api.agenda.link, { slug: "lili" });
    expect(await as(liliUser).mutation(api.agenda.link, { slug: "lili" })).toBe(token);
    await expect(as(liliUser).mutation(api.agenda.link, { slug: "bia" })).rejects.toThrow(/não encontrado/);
    await expect(as(liliUser).mutation(api.agenda.link, { slug: "lili", renew: true })).rejects.toThrow(/estúdio/);
    // Datas perto de hoje para entrar na janela da agenda.
    await t.run(async (ctx) => {
      const lili = (await ctx.db.query("clients").withIndex("by_slug", (q) => q.eq("slug", "lili")).unique())!;
      const all = await ctx.db.query("contents").withIndex("by_client_date", (q) => q.eq("clientId", lili._id)).collect();
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
      for (const c of all) await ctx.db.patch(c._id, { date: today });
    });
    const ics = (await t.query(api.agenda.feed, { token }))!;
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("X-WR-CALNAME:Posts Lili");
    expect(ics.match(/BEGIN:VEVENT/g)!.length).toBeGreaterThan(0);
    expect(ics.split("\r\n").every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
    expect(await t.query(api.agenda.feed, { token: "x".repeat(20) })).toBeNull();
  });

  test("resumo pula quem desligou e quem não tem nada na semana", async () => {
    const { t } = await setup();
    const data = await t.query(internal.agenda.weeklyData, { today: "2026-10-05" });
    const lili = data.clients.find((c) => c.client.slug === "lili");
    expect(lili?.recipients.map((r) => r.email)).toContain("lili@x.com");
    expect(lili!.week.every((p) => p.date >= "2026-10-05" && p.date <= "2026-10-11")).toBe(true);
    await t.run(async (ctx) => {
      const c = (await ctx.db.query("clients").withIndex("by_slug", (q) => q.eq("slug", "lili")).unique())!;
      await ctx.db.patch(c._id, { weeklyDigest: false });
    });
    const after = await t.query(internal.agenda.weeklyData, { today: "2026-10-05" });
    expect(after.clients.find((c) => c.client.slug === "lili")).toBeUndefined();
    const empty = await t.query(internal.agenda.weeklyData, { today: "2031-01-06" });
    expect(empty.clients.every((c) => c.waiting.length > 0)).toBe(true);
  });
});

describe("notificações", () => {
  test("aparelho inscrito fica com a conta e sai ao desligar", async () => {
    const { t, as, liliUser, admin } = await setup();
    await as(liliUser).mutation(api.pushSubs.subscribe, { endpoint: "https://push.example/1", p256dh: "k", auth: "a" });
    expect((await as(liliUser).query(api.pushSubs.status, { endpoint: "https://push.example/1" })).subscribed).toBe(true);
    const lili = await t.run(async (ctx) => (await ctx.db.query("clients").withIndex("by_slug", (q) => q.eq("slug", "lili")).unique())!._id);
    expect(await t.query(internal.pushSubs.targets, { clientId: lili })).toHaveLength(1);
    expect(await t.query(internal.pushSubs.targets, { admins: true })).toHaveLength(0);
    expect(await t.query(internal.pushSubs.targets, { clientId: lili, exceptUserId: liliUser })).toHaveLength(0);
    await as(admin).mutation(api.pushSubs.unsubscribe, { endpoint: "https://push.example/1" });
    expect(await t.query(internal.pushSubs.targets, { clientId: lili })).toHaveLength(1);
    await as(liliUser).mutation(api.pushSubs.unsubscribe, { endpoint: "https://push.example/1" });
    expect(await t.query(internal.pushSubs.targets, { clientId: lili })).toHaveLength(0);
  });
});
