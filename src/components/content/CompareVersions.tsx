"use client";

import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useRef, useState } from "react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";

/** Botão "Antes e depois": só aparece quando existe versão anterior com imagem. */
export function CompareButton({ contentId, version }: { contentId: Id<"contents">; version: number }) {
  const data = useQuery(api.contents.compare, version > 1 ? { contentId } : "skip");
  const [open, setOpen] = useState(false);
  if (!data || !data.cards.some((c) => c.before && c.after)) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-9 items-center gap-1.5 rounded-full border-[1.5px] border-campo bg-white px-3.5 text-sm font-semibold hover:border-vinho"
      >
        <svg viewBox="0 0 24 24" className="size-4 fill-none stroke-current" strokeWidth="2" aria-hidden="true">
          <path d="M12 3v18M7 8l-4 4 4 4M17 8l4 4-4 4" />
        </svg>
        Antes e depois
      </button>
      {open && <CompareDialog data={data} onClose={() => setOpen(false)} />}
    </>
  );
}

type Data = NonNullable<FunctionReturnType<typeof api.contents.compare>>;

function CompareDialog({ data, onClose }: { data: Data; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const pairs = data.cards.filter((c) => c.before && c.after);
  const firstChanged = Math.max(0, pairs.findIndex((c) => c.changed));
  const [i, setI] = useState(firstChanged);
  const [pos, setPos] = useState(50);
  const box = useRef<HTMLDivElement>(null);
  const card = pairs[i];

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);

  const moveTo = (clientX: number) => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    setPos(Math.min(100, Math.max(0, ((clientX - r.left) / r.width) * 100)));
  };

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current?.close()}
      aria-label="Antes e depois"
      className="m-auto w-[min(560px,calc(100vw-24px))] max-w-none overflow-visible bg-transparent p-0 backdrop:bg-vinho-escuro/80"
    >
      <div className="flex flex-col gap-4 rounded-[22px] bg-creme p-4 md:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <h2 className="titulo text-[32px]">Antes e depois</h2>
            <p className="text-sm text-texto-2">Arraste a barra para comparar a versão {data.beforeVersion} com a {data.afterVersion}.</p>
          </div>
          <button type="button" onClick={() => ref.current?.close()} aria-label="Fechar" className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white">
            <svg viewBox="0 0 24 24" className="size-5 fill-none stroke-current" strokeWidth="2.2" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>

        {pairs.length > 1 && (
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Cards">
            {pairs.map((c, n) => (
              <button
                key={c.number}
                type="button"
                role="tab"
                aria-selected={n === i}
                onClick={() => setI(n)}
                className={`min-h-9 rounded-full px-3 text-sm font-semibold ${n === i ? "bg-vinho text-white" : "bg-white"}`}
              >
                Card {c.number}
                {c.changed && <span className={`ml-1 ${n === i ? "text-rosa" : "text-rosa-forte"}`}>*</span>}
              </button>
            ))}
          </div>
        )}

        {card && (
          <div
            ref={box}
            className="relative aspect-[4/5] w-full touch-none select-none overflow-hidden rounded-peca bg-thumb"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              moveTo(e.clientX);
            }}
            onPointerMove={(e) => e.buttons === 1 && moveTo(e.clientX)}
          >
            <img src={card.after!} alt={`Card ${card.number}, versão ${data.afterVersion}`} className="absolute inset-0 size-full object-cover" draggable={false} />
            <img
              src={card.before!}
              alt={`Card ${card.number}, versão ${data.beforeVersion}`}
              className="absolute inset-0 size-full object-cover"
              style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}
              draggable={false}
            />
            <span className="pointer-events-none absolute left-3 top-3 rounded-full bg-vinho px-2.5 py-1 text-xs font-bold text-white">Antes</span>
            <span className="pointer-events-none absolute right-3 top-3 rounded-full bg-rosa px-2.5 py-1 text-xs font-bold text-vinho">Depois</span>
            <span className="pointer-events-none absolute inset-y-0 w-[3px] -translate-x-1/2 bg-white shadow-[0_0_12px_rgba(0,0,0,.35)]" style={{ left: `${pos}%` }}>
              <span className="absolute left-1/2 top-1/2 flex size-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-vinho shadow-lg">
                <svg viewBox="0 0 24 24" className="size-5 fill-none stroke-current" strokeWidth="2.4" aria-hidden="true"><path d="M9 6l-6 6 6 6M15 6l6 6-6 6" /></svg>
              </span>
            </span>
          </div>
        )}
        <label className="sr-only" htmlFor="comparar">Posição da comparação</label>
        <input id="comparar" type="range" min={0} max={100} value={Math.round(pos)} onChange={(e) => setPos(Number(e.target.value))} className="w-full accent-rosa-forte" />
        {card && !card.changed && <p className="text-sm text-texto-2">Este card não mudou entre as versões.</p>}
      </div>
    </dialog>
  );
}
