"use client";

import { useEffect, useRef, useState } from "react";
import type { MediaItem } from "./MediaViewer";
import type { Format } from "@/lib/labels";

type Mode = "feed" | "reels" | "story";

function modesFor(format: Format): Mode[] {
  if (format === "stories") return ["story"];
  if (format === "reels" || format === "video") return ["reels", "feed"];
  return ["feed"];
}

const LABEL: Record<Mode, string> = { feed: "Feed", reels: "Reels", story: "Story" };

function Avatar({ url, name, accent, size = 32 }: { url: string | null; name: string; accent: string; size?: number }) {
  return (
    <span className="rounded-full bg-[linear-gradient(45deg,#feda75,#fa7e1e,#d62976,#962fbf)] p-[2px]" style={{ width: size + 4, height: size + 4 }}>
      <span className="flex size-full items-center justify-center overflow-hidden rounded-full border-2 border-white text-xs font-bold text-white" style={{ background: accent }}>
        {url ? <img src={url} alt="" className="size-full object-cover" /> : name.charAt(0).toUpperCase()}
      </span>
    </span>
  );
}

function Media({ item, className }: { item: MediaItem | undefined; className: string }) {
  if (!item?.url) return <div className={`${className} bg-[#efefef]`} />;
  if (item.kind === "video")
    return <video src={item.url} className={`${className} bg-black object-cover`} autoPlay muted loop playsInline />;
  if (item.kind === "link") return <div className={`${className} flex items-center justify-center bg-[#efefef] text-sm text-[#737373]`}>Mídia em link</div>;
  return <img src={item.url} alt="" className={`${className} object-cover`} draggable={false} />;
}

const Icon = {
  heart: <path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.2 3.1 4.5 6.9 4.5c2.1 0 3.6 1.2 5.1 3 1.5-1.8 3-3 5.1-3 3.8 0 6 3.7 4.5 7.3C19.5 16.4 12 21 12 21z" />,
  comment: <path d="M20.5 11.5a8.5 8.5 0 01-12.6 7.4L3.5 20l1.2-4.2A8.5 8.5 0 1120.5 11.5z" />,
  share: <path d="M21 3L3 10.5l7 2.5 2.5 7z" />,
  save: <path d="M5 3h14v18l-7-5-7 5z" />,
};

function I({ d, className = "size-6", stroke = "currentColor" }: { d: React.ReactNode; className?: string; stroke?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke={stroke} strokeWidth="1.9" aria-hidden="true">
      {d}
    </svg>
  );
}

/** Legenda cortada no "mais", como o Instagram faz. */
function Caption({ handle, text, light = false }: { handle: string; text: string; light?: boolean }) {
  const [open, setOpen] = useState(false);
  const firstBreak = text.indexOf("\n");
  const cut = Math.min(firstBreak > 0 ? firstBreak : 125, 125);
  const long = text.length > cut;
  return (
    <p className={`whitespace-pre-line break-words text-[13px] leading-[1.35] ${light ? "text-white" : "text-[#0c1014]"}`}>
      <strong className="mr-1 font-semibold">{handle}</strong>
      {open || !long ? text : text.slice(0, cut).trimEnd()}
      {long && !open && (
        <button type="button" onClick={() => setOpen(true)} className={light ? "text-white/70" : "text-[#737373]"}>
          … mais
        </button>
      )}
    </p>
  );
}

/** Prévia da peça do jeito que aparece no Instagram: feed, Reels ou Story, dentro de um celular. */
export function InstagramPreview({
  media,
  format,
  caption,
  clientName,
  instagram,
  photoUrl,
  accent,
  onClose,
}: {
  media: MediaItem[];
  format: Format;
  caption: string;
  clientName: string;
  instagram: string | null;
  photoUrl: string | null;
  accent: string;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const modes = modesFor(format);
  const [mode, setMode] = useState<Mode>(modes[0]);
  const [i, setI] = useState(0);
  const handle = (instagram ?? clientName).replace(/^@/, "").toLowerCase().replace(/\s+/g, "");
  const many = media.length > 1;

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);

  // Story passa sozinho a cada 5 segundos, como no app.
  useEffect(() => {
    if (mode !== "story" || !many) return;
    const t = setTimeout(() => setI((n) => (n + 1) % media.length), 5000);
    return () => clearTimeout(t);
  }, [mode, i, many, media.length]);

  const go = (d: number) => setI((n) => Math.max(0, Math.min(media.length - 1, n + d)));

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current?.close()}
      aria-label="Prévia no Instagram"
      className="m-auto max-h-none max-w-none overflow-visible bg-transparent p-0 backdrop:bg-vinho-escuro/85"
    >
      <div className="flex flex-col items-center gap-4 p-3">
        <div className="flex w-full items-center justify-between gap-3">
          <div className="flex gap-1.5" role="tablist" aria-label="Onde aparece">
            {modes.length > 1 &&
              modes.map((m) => (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  aria-selected={mode === m}
                  onClick={() => {
                    setMode(m);
                    setI(0);
                  }}
                  className={`min-h-9 rounded-full px-4 text-sm font-semibold ${mode === m ? "bg-rosa text-vinho" : "bg-white/15 text-white"}`}
                >
                  {LABEL[m]}
                </button>
              ))}
          </div>
          <button type="button" onClick={() => ref.current?.close()} aria-label="Fechar prévia" className="flex size-10 items-center justify-center rounded-full bg-white text-vinho">
            <svg viewBox="0 0 24 24" className="size-5 fill-none stroke-current" strokeWidth="2.2" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>

        {/* Celular */}
        <div className="relative h-[min(680px,calc(100dvh-110px))] aspect-[9/19.5] overflow-hidden rounded-[44px] border-[10px] border-[#111] bg-white shadow-[0_30px_80px_rgba(0,0,0,.45)]">
          <span aria-hidden="true" className="absolute left-1/2 top-2 z-30 h-6 w-24 -translate-x-1/2 rounded-full bg-[#111]" />

          {mode === "feed" && (
            <div className="flex h-full flex-col overflow-y-auto pt-10 [scrollbar-width:none]">
              <div className="flex items-center justify-between px-3 pb-2">
                <span className="text-[22px] font-semibold italic tracking-tight" style={{ fontFamily: "Georgia, serif" }}>Instagram</span>
                <span className="flex gap-4"><I d={Icon.heart} /><I d={Icon.share} /></span>
              </div>
              <div className="flex items-center gap-2.5 px-3 py-2">
                <Avatar url={photoUrl} name={clientName} accent={accent} />
                <strong className="text-[13px] font-semibold">{handle}</strong>
                <span className="ml-auto text-lg leading-none">···</span>
              </div>
              <div className="relative">
                <div
                  className="flex aspect-[4/5] snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                  onScroll={(e) => setI(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}
                >
                  {media.map((m) => (
                    <div key={m._id} className="size-full shrink-0 snap-center">
                      <Media item={m} className="size-full" />
                    </div>
                  ))}
                </div>
                {many && (
                  <span className="absolute right-3 top-3 rounded-full bg-black/60 px-2 py-0.5 text-xs font-semibold text-white">
                    {i + 1}/{media.length}
                  </span>
                )}
              </div>
              <div className="flex items-center px-3 pt-2.5">
                <span className="flex gap-4"><I d={Icon.heart} /><I d={Icon.comment} /><I d={Icon.share} /></span>
                {many && (
                  <span className="mx-auto flex gap-1" aria-hidden="true">
                    {media.map((m, n) => (
                      <span key={m._id} className={`size-1.5 rounded-full ${n === i ? "bg-[#0095f6]" : "bg-[#c7c7c7]"}`} />
                    ))}
                  </span>
                )}
                <span className="ml-auto"><I d={Icon.save} /></span>
              </div>
              <div className="flex flex-col gap-1 px-3 pb-6 pt-2">
                <strong className="text-[13px] font-semibold">Curtido por você e outras pessoas</strong>
                {caption ? <Caption handle={handle} text={caption} /> : <p className="text-[13px] text-[#737373]">Sem legenda escolhida ainda.</p>}
                <span className="text-[11px] uppercase text-[#737373]">agora</span>
              </div>
            </div>
          )}

          {mode === "reels" && (
            <div className="relative h-full bg-black">
              <Media item={media[0]} className="absolute inset-0 size-full" />
              <div className="absolute inset-x-0 top-9 flex items-center justify-between px-4 text-white">
                <strong className="text-xl">Reels</strong>
              </div>
              <div className="absolute bottom-24 right-3 flex flex-col items-center gap-5 text-white">
                {[Icon.heart, Icon.comment, Icon.share].map((d, n) => (
                  <I key={n} d={d} className="size-7" stroke="white" />
                ))}
              </div>
              <div className="absolute inset-x-0 bottom-0 flex flex-col gap-2 bg-gradient-to-t from-black/70 to-transparent px-4 pb-8 pt-16 pr-14">
                <span className="flex items-center gap-2 text-white">
                  <Avatar url={photoUrl} name={clientName} accent={accent} size={28} />
                  <strong className="text-[13px] font-semibold">{handle}</strong>
                  <span className="rounded-md border border-white/70 px-2 py-0.5 text-xs font-semibold">Seguir</span>
                </span>
                {caption && <Caption handle="" text={caption} light />}
              </div>
            </div>
          )}

          {mode === "story" && (
            <div className="relative h-full bg-black">
              <Media item={media[i]} className="absolute inset-0 size-full" />
              <div className="absolute inset-x-2 top-9 flex gap-1" aria-hidden="true">
                {media.map((m, n) => (
                  <span key={m._id} className="h-[2.5px] flex-1 overflow-hidden rounded-full bg-white/40">
                    <span
                      key={`${n}-${i}`}
                      className="block h-full bg-white"
                      style={{
                        width: n <= i ? "100%" : "0%",
                        animation: n === i && many ? "story-barra 5s linear" : undefined,
                      }}
                    />
                  </span>
                ))}
              </div>
              <span className="absolute left-3 top-12 flex items-center gap-2 text-white">
                <Avatar url={photoUrl} name={clientName} accent={accent} size={28} />
                <strong className="text-[13px] font-semibold">{handle}</strong>
                <span className="text-[13px] text-white/70">agora</span>
              </span>
              {many && (
                <>
                  <button type="button" aria-label="Story anterior" onClick={() => go(-1)} className="absolute inset-y-0 left-0 w-1/3" />
                  <button type="button" aria-label="Próximo story" onClick={() => go(1)} className="absolute inset-y-0 right-0 w-1/3" />
                </>
              )}
              <div className="absolute inset-x-3 bottom-6 flex items-center gap-3">
                <span className="flex-1 rounded-full border border-white/60 px-4 py-2.5 text-[13px] text-white/80">Enviar mensagem</span>
                <I d={Icon.heart} stroke="white" />
                <I d={Icon.share} stroke="white" />
              </div>
            </div>
          )}
        </div>
        <p className="text-center text-[13px] text-white/75">Simulação. No app, o corte e a fonte podem variar um pouco.</p>
      </div>
    </dialog>
  );
}
