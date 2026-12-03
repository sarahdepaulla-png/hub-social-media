"use client";

import Link from "next/link";
import { Attachments } from "@/components/content/Attachments";
import { References } from "@/components/content/References";
import { useParams, useRouter } from "next/navigation";
import { useMutation, useQuery } from "convex/react";
import { useCallback, useMemo, useState } from "react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { Loading, buttonClass } from "@/components/brand";
import { StatusMenu } from "@/components/StatusMenu";
import { TrashButton } from "@/components/Trash";
import { CaptionPicker } from "@/components/content/CaptionPicker";
import { CommentThread, HistoryList, pinNumbers, type DraftPin } from "@/components/content/CommentThread";
import { CompareButton } from "@/components/content/CompareVersions";
import { InstagramPreview } from "@/components/content/InstagramPreview";
import { DecisionSheet } from "@/components/content/DecisionSheet";
import { MediaViewer, PostBar, type Pin } from "@/components/content/MediaViewer";
import { FeedPreview, highlightFor } from "@/components/feed/FeedPreview";
import { longDate, stamp } from "@/lib/dates";
import { FORMAT, PLATFORM } from "@/lib/labels";
import { Linkify } from "@/components/Linkify";
import { TaskEditor } from "@/components/PieceDrawer";

type Tab = "legenda" | "comentarios" | "historico" | "briefing";

export default function ConteudoPage() {
  const { cliente, id } = useParams<{ cliente: string; id: string }>();
  const router = useRouter();
  const restore = useMutation(api.contents.restore);
  const contentId = id as Id<"contents">;
  const data = useQuery(api.contents.get, { contentId });
  // Link da notificação abre direto nos comentários (?aba=comentarios).
  const [tab, setTab] = useState<Tab>(() =>
    typeof window !== "undefined" && new URLSearchParams(window.location.search).get("aba") === "comentarios" ? "comentarios" : "legenda",
  );
  const [sheet, setSheet] = useState<null | "aprovar" | "ajuste">(null);
  const [card, setCard] = useState(0);
  const [justApproved, setJustApproved] = useState(false);
  const onIndex = useCallback((i: number) => setCard(i), []);
  const [pinMode, setPinMode] = useState(false);
  const [draftPin, setDraftPin] = useState<DraftPin | null>(null);
  const [jump, setJump] = useState<{ index: number; key: number } | null>(null);
  const [igOpen, setIgOpen] = useState(false);

  const comments = data?.comments;
  const pins = useMemo<Pin[]>(() => {
    if (!comments) return [];
    const numbers = pinNumbers(comments);
    return comments
      .filter((c) => numbers.has(c._id))
      .map((c) => ({ card: c.mediaOrder!, x: c.pinX!, y: c.pinY!, label: String(numbers.get(c._id)) }));
  }, [comments]);

  const scrollToMedia = () => document.getElementById("midia-da-peca")?.scrollIntoView({ behavior: "smooth", block: "start" });
  const startPin = () => {
    setTab("comentarios");
    setPinMode(true);
    scrollToMedia();
  };
  const showPin = (cardNumber: number) => {
    setJump({ index: cardNumber - 1, key: Date.now() });
    scrollToMedia();
  };

  if (data === undefined) return <Loading />;
  const { content, media, captions, decision, queue, viewer, client, briefing } = data;
  const thread = data.comments;
  const visiblePins: Pin[] = tab === "comentarios" || pinMode ? [...pins, ...(draftPin ? [{ ...draftPin, label: "+", draft: true }] : [])] : [];
  const base = `/w/${cliente}`;
  const waiting = content.status === "aguardando";
  const chosen = captions.find((c) => c.chosen);
  const rootComments = thread.length;
  const highlight = highlightFor(content, media);

  const tabs: { id: Tab; label: string }[] = [
    { id: "legenda", label: captions.length > 1 ? `Legendas ${captions.length}` : "Legenda" },
    { id: "comentarios", label: rootComments ? `Comentários ${rootComments}` : "Comentários" },
    { id: "historico", label: "Histórico" },
    ...(briefing ? [{ id: "briefing" as const, label: "Briefing" }] : []),
  ];

  return (
    <main className={`mx-auto w-full max-w-6xl ${waiting ? "pb-28" : "pb-12"} md:px-6 md:pt-4`}>
      <div className="flex items-center justify-between gap-3 px-2 pb-2 md:px-0">
        <Link href={base} className="flex min-h-11 items-center gap-1.5 px-2 text-sm font-semibold text-texto-3 hover:text-vinho">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
          Início
        </Link>
        <span className="flex items-center gap-3 pr-3 md:pr-0">
          {waiting && queue.remaining > 0 && <span className="text-[13px] text-texto-2">+{queue.remaining} esperando você</span>}
          <span className="rounded-full border border-campo px-2.5 py-0.5 text-xs font-semibold">v{content.version}</span>
          {viewer.canEdit && (
            <Link href={`${base}/c/${content._id}/editar`} className="min-h-9 rounded-full bg-vinho px-4 text-sm font-semibold leading-9 text-white">
              Editar
            </Link>
          )}
        </span>
      </div>

      <div className="md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,440px)] md:items-start md:gap-12">
        <div id="midia-da-peca" className="scroll-mt-4 md:sticky md:top-4">
          <MediaViewer
            pins={visiblePins}
            pinMode={pinMode}
            onPick={(cardNumber, x, y) => {
              setDraftPin({ card: cardNumber, x, y });
              setPinMode(false);
              setTimeout(() => document.getElementById("novo-comentario")?.scrollIntoView({ behavior: "smooth", block: "center" }), 150);
            }}
            onCancelPin={() => setPinMode(false)}
            jumpTo={jump}
            media={media}
            format={content.format}
            status={content.status}
            externalUrl={content.externalUrl}
            justApproved={justApproved}
            onIndexChange={onIndex}
            coverUrl={content.coverUrl}
            title={content.title}
          />
          {content.platform === "instagram" && media.length > 0 && <PostBar />}
          {media.length > 0 && (
            <div className="flex flex-wrap gap-2 px-4 pt-3 md:px-0">
              {content.platform === "instagram" && (
                <button
                  type="button"
                  onClick={() => setIgOpen(true)}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-vinho px-3.5 text-sm font-semibold text-white hover:bg-vinho-escuro"
                >
                  <svg viewBox="0 0 24 24" className="size-4 fill-none stroke-current" strokeWidth="2" aria-hidden="true">
                    <rect x="6" y="2.5" width="12" height="19" rx="3" />
                    <path d="M10.5 18.5h3" />
                  </svg>
                  Ver no celular
                </button>
              )}
              <CompareButton contentId={content._id} version={content.version} />
            </div>
          )}
        </div>

        <div className="flex flex-col gap-6 px-6 pt-6 md:px-0 md:pt-2">
          <header className="flex flex-col gap-2.5">
            <span className="text-sm capitalize text-texto-2">
              {longDate(content.date)}
              {content.time ? `, ${content.time}` : ""}. {PLATFORM[content.platform]}, {FORMAT[content.format].toLowerCase()}
              {media.length > 1 ? `, ${media.length} cards` : ""}
            </span>
            <h1 className="titulo text-[34px] leading-[0.95] md:text-5xl">{content.title}</h1>
            {content.deletedAt ? (
              <div className="flex flex-wrap items-center gap-3 rounded-peca bg-white p-3 text-sm">
                <strong className="text-st-ajuste-texto">Esta peça está na lixeira.</strong>
                <button type="button" onClick={() => restore({ contentId: content._id })} className="min-h-10 rounded-full bg-vinho px-4 font-semibold text-white">
                  Restaurar
                </button>
              </div>
            ) : (
              <span className="flex flex-wrap items-center gap-4">
                <StatusMenu contentId={content._id} status={content.status} editable={viewer.role === "admin"} />
                <TrashButton
                  contentId={content._id}
                  title={content.title}
                  editable={viewer.role === "admin"}
                  variant="text"
                  onDone={() => router.push(`/w/${cliente}/calendario`)}
                />
              </span>
            )}
            {!content.deletedAt && (
              <TaskEditor contentId={content._id} owner={content.owner} dueDate={content.dueDate} done={content.status === "publicado"} />
            )}
            {(content.objective || content.pillar) && (
              <dl className="mt-1 grid grid-cols-[88px_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
                {content.objective && (
                  <>
                    <dt className="text-texto-2">Objetivo</dt>
                    <dd>{content.objective}</dd>
                  </>
                )}
                {content.pillar && (
                  <>
                    <dt className="text-texto-2">Pilar</dt>
                    <dd className="flex items-center gap-1.5">
                      <span aria-hidden="true" className="size-2" style={{ background: client.accentColor }} />
                      {content.pillar}
                    </dd>
                  </>
                )}
              </dl>
            )}
          </header>

          {!content.deletedAt && <References contentId={content._id} items={content.references} canEdit={viewer.canEdit} />}
          {!content.deletedAt && <Attachments contentId={content._id} items={content.attachments} canEdit={viewer.canEdit} />}

          {decision && (
            <div className="flex flex-col gap-1 border-l-[3px] pl-3 text-sm" style={{ borderColor: decision.type === "ajuste" ? "var(--color-st-ajuste)" : "var(--color-rosa-forte)" }}>
              <span>
                <strong>{decision.label}</strong> por {decision.isMine ? "você" : decision.userName}, {stamp(decision.at)}
              </span>
              {decision.comment && <span className="text-texto-2">&ldquo;<Linkify text={decision.comment} />&rdquo;</span>}
            </div>
          )}

          <div>
            <div role="tablist" aria-label="Detalhes da peça" className="flex gap-6 border-b border-linha">
              {tabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  id={`tab-${t.id}`}
                  aria-selected={tab === t.id}
                  aria-controls={`painel-${t.id}`}
                  onClick={() => setTab(t.id)}
                  className={`min-h-11 text-[15px] ${tab === t.id ? "font-bold shadow-[inset_0_-2px_0_var(--color-vinho)]" : "text-texto-2"}`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <div role="tabpanel" id={`painel-${tab}`} aria-labelledby={`tab-${tab}`} className="pt-5">
              {tab === "legenda" && <CaptionPicker captions={captions} locked={!waiting && viewer.role !== "admin"} />}
              {tab === "comentarios" && (
                <CommentThread
                  contentId={contentId}
                  comments={thread}
                  accent={client.accentColor}
                  draftPin={draftPin}
                  onStartPin={media.some((m) => m.kind === "imagem") ? startPin : undefined}
                  onClearPin={() => setDraftPin(null)}
                  onShowPin={showPin}
                />
              )}
              {tab === "historico" && <HistoryList contentId={contentId} />}
              {tab === "briefing" && briefing && (
                <div className="flex flex-col gap-4">
                  <span className="text-sm text-texto-2">
                    Aberto por {briefing.authorName}, {stamp(briefing.at)}
                    {briefing.desiredDate ? `. Pedido para ${longDate(briefing.desiredDate)}` : ""}
                  </span>
                  {briefing.objective && (
                    <span className="self-start rounded-full bg-rosa px-3 py-1 text-sm font-semibold text-vinho">{briefing.objective}</span>
                  )}
                  <p className="whitespace-pre-wrap text-base leading-relaxed"><Linkify text={briefing.body} /></p>
                  {briefing.links.length > 0 && (
                    <ul className="flex flex-col gap-1.5">
                      {briefing.links.map((l) => (
                        <li key={l}>
                          <a href={l} target="_blank" rel="noreferrer" className="break-all text-sm font-semibold text-rosa-forte underline">
                            {l}
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                  <Link href={`${base}/briefing/${briefing._id}`} className="min-h-11 content-center self-start text-sm font-semibold text-rosa-forte">
                    Abrir o briefing completo
                  </Link>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {highlight && (
        <section aria-labelledby="no-feed" className="mt-12 flex flex-col gap-4 border-t border-linha px-4 pt-8 md:px-0">
          <div className="flex flex-col gap-1">
            <h2 id="no-feed" className="titulo text-[34px] leading-[0.95] md:text-5xl">Como fica no feed</h2>
            <p className="text-[15px] text-texto-2">
              A peça aparece em azul, no topo. Veja no celular ou no computador, arraste os posts para testar outra ordem e baixe a imagem se quiser.
            </p>
          </div>
          <FeedPreview slug={cliente} highlight={highlight} />
        </section>
      )}

      {waiting && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-linha bg-white px-4 pb-[max(16px,env(safe-area-inset-bottom))] pt-3 md:static md:mt-10 md:border-0 md:bg-transparent md:px-0">
          <div className="mx-auto flex max-w-6xl gap-2.5 md:justify-end">
            <button type="button" onClick={() => setSheet("ajuste")} className={`${buttonClass.danger} flex-1 md:flex-none`}>
              Solicitar ajuste
            </button>
            <button type="button" onClick={() => setSheet("aprovar")} className={`${buttonClass.primary} flex-[1.2] md:flex-none`}>
              Aprovar
            </button>
          </div>
        </div>
      )}

      {igOpen && (
        <InstagramPreview
          media={media}
          format={content.format}
          caption={(() => {
            const c = chosen ?? captions[0];
            if (!c) return "";
            return [c.text, c.cta, c.hashtags].filter(Boolean).join("\n\n");
          })()}
          clientName={client.name}
          instagram={client.instagram}
          photoUrl={client.photoUrl}
          accent={client.accentColor}
          onClose={() => setIgOpen(false)}
        />
      )}

      <DecisionSheet
        open={sheet !== null}
        initial={sheet ?? "aprovar"}
        onClose={() => setSheet(null)}
        contentId={contentId}
        title={content.title}
        captionLabel={chosen && captions.length > 1 ? `legenda opção ${chosen.order}` : null}
        cardIndex={card}
        cardCount={media.length}
        nextHref={queue.nextId ? `${base}/c/${queue.nextId}` : null}
        remaining={queue.remaining}
        onDecided={(d) => setJustApproved(d.type !== "ajuste")}
        onMarkOnArt={
          media.some((m) => m.kind === "imagem")
            ? () => {
                setSheet(null);
                startPin();
              }
            : undefined
        }
      />
    </main>
  );
}
