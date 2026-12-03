"use client";

import { AgendaSync } from "@/components/AgendaSync";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery } from "convex/react";
import { Suspense, useMemo, useState } from "react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import type { FunctionReturnType } from "convex/server";
import { Asterisk, Loading, Thumb } from "@/components/brand";
import { useWorkspace } from "@/components/WorkspaceShell";
import { StatusMenu } from "@/components/StatusMenu";
import { TrashButton } from "@/components/Trash";
import { errorText } from "@/components/content/DecisionSheet";
import { currentMonth, longDate, monthGrid, monthName, shiftMonth, todayISO } from "@/lib/dates";
import { FORMAT, PLATFORM, STATUS, type Format, type Platform, type Status } from "@/lib/labels";
import { DragGhost, useTouchDrag } from "@/components/calendar/useTouchDrag";

const WEEK_SHORT = ["D", "S", "T", "Q", "Q", "S", "S"];
const WEEK_LONG = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

const selectClass = "min-h-10 rounded-full border border-campo bg-white pl-3.5 pr-8 text-sm text-vinho";

type Card = FunctionReturnType<typeof api.calendar.month>["contents"][number];
type Opp = FunctionReturnType<typeof api.calendar.month>["opportunities"][number];

/** Uma peça na agenda do celular, com "Mudar dia" para a admin. */
type Bind = ReturnType<typeof useTouchDrag>["bind"];

function PieceRow({ item, tone, base, admin, onMove, bind, dragging }: { item: Card; tone: number; base: string; admin: boolean; onMove: (id: string, day: string) => void; bind?: Bind; dragging?: boolean }) {
  return (
    <div className={`flex gap-3.5 ${dragging ? "opacity-40" : ""}`}>
      <Link href={`${base}/c/${item._id}`} className="relative shrink-0" {...(admin && bind ? bind({ id: item._id, day: item.date, cover: item.coverUrl, title: item.title }) : {})}>
        <Thumb url={item.coverUrl} tone={tone} label={item.coverUrl ? undefined : FORMAT[item.format]} className="h-[100px] w-20 rounded-lg" />
      </Link>
      <span className="flex min-w-0 flex-col gap-1.5 pt-0.5">
        <Link href={`${base}/c/${item._id}`} className="text-base font-bold leading-tight">
          {item.title}
        </Link>
        <span className="text-[13px] text-texto-2">
          {PLATFORM[item.platform]}, {FORMAT[item.format].toLowerCase()}
          {item.time ? `, ${item.time}` : ""}
        </span>
        <span className="flex items-center gap-3">
          <StatusMenu contentId={item._id} status={item.status} editable={admin} />
          <TrashButton contentId={item._id} title={item.title} editable={admin} className="border border-linha" />
        </span>
        {admin && (
          <label className="inline-flex items-center gap-2 text-[13px] font-semibold text-rosa-forte">
            Mudar dia
            <input
              type="date"
              defaultValue={item.date}
              onChange={(e) => e.target.value && e.target.value !== item.date && onMove(item._id, e.target.value)}
              className="min-h-9 rounded-md border border-campo bg-white px-2 text-[13px] font-normal text-vinho"
            />
          </label>
        )}
      </span>
    </div>
  );
}

/** Lista do mês no celular: todos os dias com peças ou datas do nicho. */
function MonthList({
  days,
  byDay,
  oppsByDay,
  accent,
  base,
  admin,
  today,
  onMove,
  bind,
  drag,
  over,
}: {
  bind: Bind;
  drag: string | null;
  over: string | null;
  days: string[];
  byDay: Map<string, Card[]>;
  oppsByDay: Map<string, Opp[]>;
  accent: string;
  base: string;
  admin: boolean;
  today: string;
  onMove: (id: string, day: string) => void;
}) {
  if (days.length === 0) return <p className="px-2 text-[15px] text-texto-2">Nada programado neste mês.</p>;
  return (
    <ol className="flex flex-col gap-3">
      {days.map((day) => (
        <li
          key={day}
          data-drop-day={day}
          className={`flex flex-col gap-3 rounded-peca p-4 ${over === day ? "bg-[#FFE3F1] outline outline-2 outline-rosa-forte" : "bg-white"} ${day === today ? "shadow-[inset_0_0_0_3px_var(--color-rosa)]" : ""}`}
        >
          <h2 className="flex items-baseline gap-2">
            <span className="text-[30px] font-extrabold leading-none tracking-[-0.05em]">{day.slice(8)}</span>
            <span className="text-sm capitalize text-texto-2">{longDate(day).split(",")[0]}</span>
            {day === today && <span className="rounded-full bg-rosa px-2 text-xs font-bold">hoje</span>}
          </h2>
          {(oppsByDay.get(day) ?? []).map((o) => (
            <span key={o._id} className="self-start -rotate-1 rounded-full px-3 py-1 text-xs font-semibold text-white" style={{ background: accent }}>
              {o.title}
            </span>
          ))}
          {(byDay.get(day) ?? []).map((c, i) => (
            <PieceRow key={c._id} item={c} tone={i + Number(day.slice(8))} base={base} admin={admin} onMove={onMove} bind={bind} dragging={drag === c._id} />
          ))}
        </li>
      ))}
    </ol>
  );
}

function CalendarView() {
  const ws = useWorkspace();
  const router = useRouter();
  const params = useSearchParams();
  const month = /^\d{4}-\d{2}$/.test(params.get("mes") ?? "") ? params.get("mes")! : currentMonth();
  const data = useQuery(api.calendar.month, { slug: ws.slug, month });
  const update = useMutation(api.contents.update);
  const [platform, setPlatform] = useState<Platform | "">("");
  const [format, setFormat] = useState<Format | "">("");
  const [status, setStatus] = useState<Status | "">("");
  const today = todayISO();
  const [selected, setSelected] = useState<string>(today.startsWith(month) ? today : `${month}-01`);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overDay, setOverDay] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<"mes" | "lista">("mes");
  const admin = ws.viewerRole === "admin";
  // Equipe com edição liberada (ex.: Entalpia) também cria post completo, com capa, legenda e links.
  const creator = admin || ws.canEdit;
  const base = `/w/${ws.slug}`;

  const filtered = useMemo(
    () =>
      (data?.contents ?? []).filter(
        (c) => (!platform || c.platform === platform) && (!format || c.format === format) && (!status || c.status === status),
      ),
    [data, platform, format, status],
  );
  const byDay = useMemo(() => {
    const m = new Map<string, typeof filtered>();
    for (const c of filtered) m.set(c.date, [...(m.get(c.date) ?? []), c]);
    return m;
  }, [filtered]);
  const oppsByDay = useMemo(() => {
    const m = new Map<string, NonNullable<typeof data>["opportunities"]>();
    for (const o of data?.opportunities ?? []) if (!o.allMonth) m.set(o.date, [...(m.get(o.date) ?? []), o]);
    return m;
  }, [data]);

  const briefsByDay = useMemo(() => {
    const m = new Map<string, NonNullable<typeof data>["briefings"]>();
    for (const b of data?.briefings ?? []) m.set(b.date, [...(m.get(b.date) ?? []), b]);
    return m;
  }, [data]);

  const go = (delta: number) => {
    const next = shiftMonth(month, delta);
    router.replace(`${base}/calendario?mes=${next}`, { scroll: false });
    setSelected(today.startsWith(next) ? today : `${next}-01`);
  };

  /** Reagendar pelo celular (no computador também dá para arrastar). */
  const moveTo = async (contentId: string, day: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
    try {
      await update({ contentId: contentId as Id<"contents">, date: day });
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
  };

  // Celular: segurar a peça e arrastar até o dia.
  const touch = useTouchDrag((id, day) => {
    void moveTo(id, day);
    setSelected(day);
  });

  const drop = async (day: string) => {
    setOverDay(null);
    if (!dragId) return;
    const item = filtered.find((c) => c._id === dragId);
    setDragId(null);
    if (!item || item.date === day) return;
    try {
      await update({ contentId: item._id as Id<"contents">, date: day });
    } catch (err) {
      setError(errorText(err));
    }
  };

  const cells = monthGrid(month);
  const filtersOn = !!(platform || format || status);
  const monthOpps = (data?.opportunities ?? []).filter((o) => o.allMonth);
  const dayItems = byDay.get(selected) ?? [];
  const dayOpps = oppsByDay.get(selected) ?? [];
  const dayBriefs = briefsByDay.get(selected) ?? [];

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 pb-12 pt-2 md:px-6">
      <header className="flex flex-wrap items-end justify-between gap-4 px-2 md:px-0">
        <h1 className="titulo flex items-baseline gap-3 text-5xl md:text-8xl">
          {monthName(month)} <span className="text-rosa">{month.slice(0, 4)}</span>
        </h1>
        <div className="flex items-center gap-1">
          <button type="button" aria-label="Mês anterior" onClick={() => go(-1)} className="flex size-11 items-center justify-center rounded-full hover:bg-white">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
          </button>
          {month !== currentMonth() && (
            <button type="button" onClick={() => { router.replace(`${base}/calendario`, { scroll: false }); setSelected(today); }} className="min-h-11 px-2 text-sm font-semibold text-rosa-forte">
              Hoje
            </button>
          )}
          <button type="button" aria-label="Próximo mês" onClick={() => go(1)} className="flex size-11 items-center justify-center rounded-full hover:bg-white">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
          </button>
          <Link href={`${base}/plano?mes=${month}`} className="ml-2 inline-flex min-h-11 items-center rounded-full bg-white px-4 text-sm font-semibold text-rosa-forte md:px-5">
            Plano do mês
          </Link>
          <Link
            href={`${base}/briefing/novo?data=${selected}`}
            className={`ml-2 inline-flex min-h-11 items-center rounded-full px-4 text-sm font-semibold md:px-5 ${creator ? "border-[1.5px] border-vinho text-vinho" : "bg-vinho text-white"}`}
          >
            Briefing
          </Link>
          {creator && (
            <Link href={`${base}/novo?data=${selected}`} className="ml-2 inline-flex min-h-11 items-center rounded-full bg-vinho px-4 text-sm font-semibold text-white md:px-5">
              <span className="md:hidden">Novo</span>
              <span className="hidden md:inline">Novo conteúdo</span>
            </Link>
          )}
        </div>
      </header>
      {data?.planHeld && (
        <Link href={`${base}/plano?mes=${data.planHeld.month}`} className="flex flex-wrap items-center justify-between gap-3 rounded-peca bg-vinho px-4 py-3.5 text-white hover:bg-vinho-escuro">
          <span className="text-[15px]">
            {data.planHeld.count === 1 ? "1 post" : `${data.planHeld.count} posts`} do plano do mês {data.planHeld.count === 1 ? "entra" : "entram"} aqui quando o plano for aprovado.
          </span>
          <span className="shrink-0 rounded-full bg-rosa px-4 py-1.5 text-sm font-bold text-vinho">{admin ? "Ver o plano" : "Ver e aprovar o plano"}</span>
        </Link>
      )}

      <div className="flex gap-2 overflow-x-auto px-2 pb-1 md:px-0" role="group" aria-label="Filtros">
        <label className="sr-only" htmlFor="f-plat">Plataforma</label>
        <select id="f-plat" value={platform} onChange={(e) => setPlatform(e.target.value as Platform | "")} className={selectClass}>
          <option value="">Plataforma: todas</option>
          {Object.entries(PLATFORM).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <label className="sr-only" htmlFor="f-form">Formato</label>
        <select id="f-form" value={format} onChange={(e) => setFormat(e.target.value as Format | "")} className={selectClass}>
          <option value="">Formato: todos</option>
          {Object.entries(FORMAT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <label className="sr-only" htmlFor="f-stat">Status</label>
        <select id="f-stat" value={status} onChange={(e) => setStatus(e.target.value as Status | "")} className={selectClass}>
          <option value="">Status: todos</option>
          {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
        {filtersOn && (
          <button type="button" onClick={() => { setPlatform(""); setFormat(""); setStatus(""); }} className="min-h-10 shrink-0 px-2 text-sm font-semibold text-rosa-forte">
            Limpar
          </button>
        )}
      </div>

      {monthOpps.length > 0 && (
        <p className="flex flex-wrap items-center gap-2 px-2 text-sm md:px-0">
          <span className="text-texto-2">O mês todo:</span>
          {monthOpps.map((o) => (
            <span key={o._id} className="-rotate-2 rounded-full px-3 py-1 text-xs font-semibold text-white" style={{ background: ws.accentColor }}>
              {o.title}
            </span>
          ))}
        </p>
      )}
      {error && <p role="alert" className="px-2 text-sm font-semibold text-st-ajuste-texto">{error}</p>}

      {data === undefined ? (
        <Loading />
      ) : (
        <>
          {/* Celular: mês em grade (com agenda do dia) ou lista completa do mês */}
          <div className="md:hidden">
            <DragGhost drag={touch.drag} over={touch.over} label={(d) => longDate(d).split(",").slice(0, 2).join(",")} />
            {admin && (
              <p className="mb-3 px-2 text-[13px] text-texto-2">Para mudar o dia, segure a capa do post e arraste até a data.</p>
            )}
            <div role="group" aria-label="Modo de ver" className="mb-4 grid grid-cols-2 rounded-full bg-white p-1">
              {(["mes", "lista"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={view === v}
                  onClick={() => setView(v)}
                  className={`min-h-10 rounded-full text-sm font-semibold ${view === v ? "bg-vinho text-white" : "text-texto-3"}`}
                >
                  {v === "mes" ? "Mês" : "Lista do mês"}
                </button>
              ))}
            </div>

            {view === "lista" ? (
              <MonthList
                days={cells.filter((d): d is string => !!d && (byDay.has(d) || oppsByDay.has(d)))}
                byDay={byDay}
                oppsByDay={oppsByDay}
                accent={ws.accentColor}
                base={base}
                admin={admin}
                today={today}
                onMove={moveTo}
                bind={touch.bind}
                drag={touch.drag?.id ?? null}
                over={touch.over}
              />
            ) : (
            <>
            <div className="rounded-t-md bg-white">
              <div aria-hidden="true" className="-mt-2 flex h-5 items-end justify-around px-2">
                {Array.from({ length: 12 }, (_, i) => (
                  <span key={i} className="h-4 w-1.5 rounded-t-md border-2 border-b-0 border-vinho" />
                ))}
              </div>
            </div>
            <div className="grid grid-cols-7 gap-[3px] bg-white pb-1.5 pt-1 text-center text-[11px] font-semibold text-texto-2">
              {WEEK_SHORT.map((d, i) => <span key={i}>{d}</span>)}
            </div>
            <div className="grid grid-cols-7 gap-[3px]">
              {cells.map((day, i) => {
                if (!day) return <span key={i} />;
                const items = byDay.get(day) ?? [];
                const opp = oppsByDay.has(day);
                const sel = day === selected;
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => setSelected(day)}
                    data-drop-day={day}
                    aria-pressed={sel}
                    aria-label={`${longDate(day)}, ${items.length} ${items.length === 1 ? "conteúdo" : "conteúdos"}`}
                    className={`flex h-[78px] flex-col items-center gap-[3px] rounded-md p-[3px] ${touch.over === day ? "bg-[#FFE3F1] outline outline-2 -outline-offset-2 outline-rosa-forte" : sel ? "bg-white outline outline-2 -outline-offset-2 outline-vinho" : "bg-white"}`}
                  >
                    <span
                      className={`text-[15px] font-extrabold leading-none tracking-[-0.03em] ${day === today ? "rounded-full bg-rosa px-1.5 py-0.5" : ""}`}
                      style={opp ? { boxShadow: `inset 0 -2px 0 ${ws.accentColor}` } : undefined}
                    >
                      {Number(day.slice(8))}
                    </span>
                    {!items[0] && briefsByDay.has(day) && (
                      <span aria-hidden="true" className="mt-auto mb-1 size-[9px] rounded-full border-[1.5px] border-dashed border-vinho" />
                    )}
                    {items[0] && (
                      <>
                        <span
                          className={`flex w-full flex-1 ${touch.drag?.id === items[0]._id ? "opacity-40" : ""}`}
                          {...(admin ? touch.bind({ id: items[0]._id, day, cover: items[0].coverUrl, title: items[0].title }) : {})}
                        >
                          <Thumb url={items[0].coverUrl} tone={Number(day.slice(8))} className="w-full flex-1 rounded-[4px]" />
                        </span>
                        <span className="flex gap-0.5">
                          {items.slice(0, 3).map((c) => (
                            <span key={c._id} className="size-[7px] rounded-full" style={{ background: STATUS[c.status].color }} />
                          ))}
                        </span>
                      </>
                    )}
                  </button>
                );
              })}
            </div>

            <section className="mt-5 flex flex-col gap-3 rounded-peca bg-white p-5">
              <h2 className="text-[22px] font-extrabold capitalize tracking-[-0.045em]">{longDate(selected)}</h2>
              {dayOpps.map((o) => (
                <span key={o._id} className="self-start -rotate-1 rounded-full px-3 py-1 text-xs font-semibold text-white" style={{ background: ws.accentColor }}>
                  {o.title}
                </span>
              ))}
              {dayBriefs.map((b) => (
                <Link key={b._id} href={`${base}/briefing/${b._id}`} className="flex flex-col gap-0.5 rounded-xl border-[1.5px] border-dashed border-campo px-3.5 py-2.5">
                  <span className="text-xs font-semibold text-texto-2">Briefing na fila</span>
                  <strong className="text-[15px] leading-tight">{b.title}</strong>
                </Link>
              ))}
              {dayItems.length === 0 && dayBriefs.length === 0 && <p className="text-[15px] text-texto-2">Nada programado neste dia.</p>}
              {dayItems.map((c, i) => (
                <PieceRow key={c._id} item={c} tone={i} base={base} admin={admin} onMove={moveTo} bind={touch.bind} dragging={touch.drag?.id === c._id} />
              ))}
              <span className="mt-1 flex flex-wrap gap-x-5">
                <Link href={`${base}/briefing/novo?data=${selected}`} className="min-h-11 content-center text-[15px] font-semibold text-rosa-forte">
                  Abrir briefing para este dia
                </Link>
                {creator && (
                  <Link href={`${base}/novo?data=${selected}`} className="min-h-11 content-center text-[15px] font-semibold text-rosa-forte">
                    Criar conteúdo neste dia
                  </Link>
                )}
              </span>
            </section>
            </>
            )}
          </div>

          {/* Desktop: agenda de espiral */}
          <div className="hidden md:block">
            <div className="rounded-t-md bg-white">
              <div aria-hidden="true" className="-mt-[18px] flex h-[34px] items-end justify-around px-3">
                {Array.from({ length: 28 }, (_, i) => (
                  <span key={i} className="h-[30px] w-2 rounded-t-lg border-[2.5px] border-b-0 border-vinho" />
                ))}
              </div>
              <div className="grid grid-cols-7 border-b-[1.5px] border-vinho pb-2.5 pt-3.5 text-center text-[15px] font-semibold">
                {WEEK_LONG.map((d) => <span key={d}>{d}</span>)}
              </div>
              <div className="grid grid-cols-7 gap-[1.5px] bg-vinho">
                {cells.map((day, i) => {
                  if (!day) return <div key={i} className="min-h-[150px] bg-[#FBF3F6]" />;
                  const items = byDay.get(day) ?? [];
                  const opps = oppsByDay.get(day) ?? [];
                  const past = day < today;
                  return (
                    <div
                      key={day}
                      onDragOver={admin ? (e) => { e.preventDefault(); setOverDay(day); } : undefined}
                      onDragLeave={admin ? () => setOverDay((d) => (d === day ? null : d)) : undefined}
                      onDrop={admin ? () => drop(day) : undefined}
                      className={`group relative flex min-h-[150px] flex-col gap-2 bg-white p-2.5 ${overDay === day ? "bg-[#FFE3F1]" : ""} ${
                        day === today ? "shadow-[inset_0_0_0_3px_var(--color-rosa)]" : ""
                      }`}
                    >
                      <span className="flex items-baseline justify-between">
                        <span className={`text-[26px] font-extrabold leading-none tracking-[-0.04em] ${past ? "text-rosa" : ""}`}>{day.slice(8)}</span>
                        <Link
                          href={creator ? `${base}/novo?data=${day}` : `${base}/briefing/novo?data=${day}`}
                          aria-label={creator ? `Criar conteúdo em ${longDate(day)}` : `Abrir briefing para ${longDate(day)}`}
                          className="flex size-7 items-center justify-center rounded-full text-lg text-texto-2 opacity-0 hover:bg-creme focus:opacity-100 group-hover:opacity-100"
                        >
                          +
                        </Link>
                      </span>
                      {items.map((c, j) => (
                        <div
                          key={c._id}
                          draggable={admin}
                          onDragStart={() => setDragId(c._id)}
                          onDragEnd={() => setDragId(null)}
                          className={`group/peca relative flex items-start gap-2 ${dragId === c._id ? "opacity-40" : ""} ${admin ? "cursor-grab" : ""}`}
                        >
                          <TrashButton contentId={c._id} title={c.title} editable={admin} reveal className="absolute -left-1.5 -top-1.5 z-10 size-7" />
                          <Link href={`${base}/c/${c._id}`} draggable={false} className="shrink-0">
                            <Thumb
                              url={c.coverUrl}
                              tone={j + Number(day.slice(8))}
                              className={`h-[72px] w-[58px] shrink-0 rounded-lg ${c.status === "aprovado" ? "outline outline-2 outline-offset-2 outline-rosa-forte" : ""}`}
                            />
                          </Link>
                          <span className="flex min-w-0 flex-col gap-1">
                            <Link href={`${base}/c/${c._id}`} draggable={false} className="flex flex-col gap-1">
                              <span className="line-clamp-2 text-xs font-semibold leading-tight">{c.title}</span>
                              <span className="text-[11px] text-texto-2">{FORMAT[c.format]}</span>
                            </Link>
                            <StatusMenu contentId={c._id} status={c.status} editable={admin} short className="text-[11px]" />
                          </span>
                        </div>
                      ))}
                      {(briefsByDay.get(day) ?? []).map((b) => (
                        <Link
                          key={b._id}
                          href={`${base}/briefing/${b._id}`}
                          title="Briefing na fila do estúdio"
                          className="rounded-lg border-[1.5px] border-dashed border-campo px-2 py-1 text-[11px] font-semibold leading-tight hover:border-vinho"
                        >
                          <span className="block text-[10px] font-normal text-texto-2">Briefing</span>
                          {b.title}
                        </Link>
                      ))}
                      {opps.map((o) => (
                        <span
                          key={o._id}
                          className="-rotate-2 self-start rounded-full px-2.5 py-1 text-[11px] font-semibold leading-tight text-white"
                          style={{ background: ws.accentColor }}
                        >
                          {o.title}
                        </span>
                      ))}
                    </div>
                  );
                })}
              </div>
            </div>
            <p className="mt-3 text-sm text-texto-2">
              {admin
                ? "Arraste uma peça para outro dia para reagendar. Passe o mouse num dia e use + para criar."
                : "Passe o mouse num dia e use + para abrir um briefing para aquela data."}
            </p>
          </div>

          {filtered.length === 0 && (
            <div className="flex items-center gap-3 px-2 text-texto-2">
              <Asterisk size={22} color="var(--color-rosa)" />
              {filtersOn ? "Nenhuma peça com esses filtros neste mês." : "Nenhum conteúdo neste mês ainda."}
            </div>
          )}
        </>
      )}
      <div className="px-2 pt-2 md:px-0">
        <AgendaSync slug={ws.slug} />
      </div>
    </main>
  );
}

export default function CalendarioPage() {
  return (
    <Suspense>
      <CalendarView />
    </Suspense>
  );
}
