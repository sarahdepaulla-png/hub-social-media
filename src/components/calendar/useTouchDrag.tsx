"use client";

import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type TouchEvent as ReactTouchEvent } from "react";

type Piece = { id: string; day: string; cover: string | null; title: string };
type Drag = Piece & { x: number; y: number };

const HOLD_MS = 380;
const SLOP = 10;

/**
 * Arrastar com o dedo no celular: segura a peça (~meio segundo), ela descola,
 * arrasta até um dia (qualquer elemento com data-drop-day) e solta.
 * Movendo o dedo antes do tempo, é só rolagem normal da página.
 */
export function useTouchDrag(onDrop: (id: string, day: string) => void) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const s = useRef({ timer: 0 as number | undefined, x: 0, y: 0, over: null as string | null, suppress: false, raf: 0, piece: null as Piece | null });
  const dropRef = useRef(onDrop);
  useEffect(() => {
    dropRef.current = onDrop;
  });

  const target = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-drop-day]");
    const day = el?.dataset.dropDay ?? null;
    s.current.over = day;
    setOver(day);
  };

  const active = drag !== null;
  useEffect(() => {
    if (!active) return;
    const st = s.current;
    const move = (e: TouchEvent) => {
      e.preventDefault(); // segura a página parada enquanto arrasta
      const t = e.touches[0];
      st.x = t.clientX;
      st.y = t.clientY;
      setDrag((d) => (d ? { ...d, x: t.clientX, y: t.clientY } : d));
      target(t.clientX, t.clientY);
    };
    const finish = (commit: boolean) => {
      const piece = st.piece;
      const day = st.over;
      cancelAnimationFrame(st.raf);
      st.piece = null;
      st.over = null;
      st.suppress = true;
      setTimeout(() => (st.suppress = false), 450);
      setDrag(null);
      setOver(null);
      if (commit && piece && day && day !== piece.day) dropRef.current(piece.id, day);
    };
    const end = () => finish(true);
    const cancel = () => finish(false);
    // Perto da borda da tela, a página rola sozinha.
    const tick = () => {
      const edge = 110;
      const dy = st.y < edge ? -12 : st.y > window.innerHeight - edge - 60 ? 12 : 0;
      if (dy) {
        window.scrollBy(0, dy);
        target(st.x, st.y);
      }
      st.raf = requestAnimationFrame(tick);
    };
    st.raf = requestAnimationFrame(tick);
    document.addEventListener("touchmove", move, { passive: false });
    document.addEventListener("touchend", end);
    document.addEventListener("touchcancel", cancel);
    return () => {
      cancelAnimationFrame(st.raf);
      document.removeEventListener("touchmove", move);
      document.removeEventListener("touchend", end);
      document.removeEventListener("touchcancel", cancel);
    };
  }, [active]);

  /** Props para o elemento que pode ser arrastado. */
  const bind = (piece: Piece) => ({
    onTouchStart: (e: ReactTouchEvent) => {
      const t = e.touches[0];
      const st = s.current;
      st.x = t.clientX;
      st.y = t.clientY;
      clearTimeout(st.timer);
      st.timer = window.setTimeout(() => {
        st.piece = piece;
        navigator.vibrate?.(12);
        setDrag({ ...piece, x: st.x, y: st.y });
        target(st.x, st.y);
      }, HOLD_MS);
    },
    onTouchMove: (e: ReactTouchEvent) => {
      const t = e.touches[0];
      const st = s.current;
      if (!st.piece && (Math.abs(t.clientX - st.x) > SLOP || Math.abs(t.clientY - st.y) > SLOP)) clearTimeout(st.timer);
    },
    onTouchEnd: () => clearTimeout(s.current.timer),
    onClickCapture: (e: MouseEvent) => {
      if (s.current.suppress) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    onContextMenu: (e: MouseEvent) => e.preventDefault(),
    style: { WebkitTouchCallout: "none", userSelect: "none", WebkitUserSelect: "none" } as CSSProperties,
  });

  return { drag, over, bind };
}

/** A peça "voando" embaixo do dedo e a dica no topo. */
export function DragGhost({ drag, over, label }: { drag: Drag | null; over: string | null; label: (day: string) => string }) {
  if (!drag) return null;
  return (
    <>
      <div role="status" className="pointer-events-none fixed inset-x-3 top-3 z-[70] rounded-full bg-vinho px-4 py-2.5 text-center text-sm font-semibold text-white shadow-lg">
        {over && over !== drag.day ? `Soltar em ${label(over)}` : "Arraste até o dia e solte"}
      </div>
      <div className="pointer-events-none fixed z-[70] w-[68px] -translate-x-1/2 -translate-y-[115%] rotate-[-4deg]" style={{ left: drag.x, top: drag.y }}>
        <div className="h-[84px] w-[68px] overflow-hidden rounded-lg border-2 border-white bg-rosa shadow-[0_10px_24px_rgba(92,15,49,.35)]">
          {drag.cover ? <img src={drag.cover} alt="" className="size-full object-cover" /> : <span className="flex size-full items-center justify-center p-1 text-center text-[10px] font-bold leading-tight text-vinho">{drag.title}</span>}
        </div>
      </div>
    </>
  );
}
