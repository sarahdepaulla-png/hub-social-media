"use client";

import { useMutation } from "convex/react";
import { useRef, useState } from "react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { errorText } from "@/components/content/DecisionSheet";

export type RefItem = { id: string; url: string; status: "buscando" | "ok" | "falhou"; coverUrl: string | null };

export function refLabel(url: string) {
  try {
    const u = new URL(url);
    if (u.hostname.endsWith("instagram.com")) {
      const user = u.pathname.split("/").filter(Boolean)[0];
      return /^(p|reel|reels|tv)$/.test(user ?? "") ? "Instagram" : `@${user}`;
    }
    return u.hostname.replace(/^www\./, "");
  } catch {
    return "Referência";
  }
}

/** Capa da referência com o link. Usada na peça e no plano. */
export function RefCard({ r, small }: { r: RefItem; small?: boolean }) {
  return (
    <a href={r.url} target="_blank" rel="noreferrer" className={`group flex flex-col gap-1 ${small ? "w-[88px]" : "w-[120px]"}`}>
      {r.coverUrl ? (
        <img src={r.coverUrl} alt="" className="aspect-[4/5] w-full rounded-xl object-cover ring-1 ring-linha" />
      ) : (
        <span className="flex aspect-[4/5] w-full items-center justify-center rounded-xl bg-creme p-2 text-center text-[11px] font-semibold text-texto-2 ring-1 ring-linha">
          {r.status === "buscando" ? "Buscando a capa…" : "Abrir referência"}
        </span>
      )}
      <span className="truncate text-[12px] font-semibold text-rosa-forte group-hover:underline">{refLabel(r.url)} ↗</span>
    </a>
  );
}

/** Referências da peça: cola o link do post e o Hub busca a capa. */
export function References({ contentId, items, canEdit }: { contentId: Id<"contents">; items: RefItem[]; canEdit: boolean }) {
  const add = useMutation(api.references.add);
  const remove = useMutation(api.references.remove);
  const setCover = useMutation(api.references.setCover);
  const getUrl = useMutation(api.media.generateUploadUrl);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pick = useRef<HTMLInputElement>(null);
  const [target, setTarget] = useState<string | null>(null);

  if (items.length === 0 && !canEdit) return null;

  const submit = async () => {
    if (!url.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await add({ contentId, url });
      setUrl("");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const upload = async (f: File | undefined) => {
    if (!f || !target) return;
    setError(null);
    try {
      const u = await getUrl();
      const res = await fetch(u, { method: "POST", headers: { "Content-Type": f.type || "image/jpeg" }, body: f });
      if (!res.ok) throw new Error("Não subiu a imagem.");
      const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
      await setCover({ contentId, refId: target, storageId });
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <section aria-labelledby="referencias" className="flex flex-col gap-3 rounded-peca bg-white p-4">
      <div className="flex flex-col gap-0.5">
        <h2 id="referencias" className="text-[17px] font-extrabold tracking-[-0.03em]">
          Referências
        </h2>
        <p className="text-[13px] text-texto-2">{canEdit ? "Cole o link do post. A capa aparece aqui e no plano do mês." : "Toque na capa para abrir a referência."}</p>
      </div>
      {items.length > 0 && (
        <ul className="flex flex-wrap gap-3">
          {items.map((r) => (
            <li key={r.id} className="flex flex-col gap-1">
              <RefCard r={r} />
              {canEdit && (
                <span className="flex gap-2 text-xs font-semibold">
                  {r.status === "falhou" && (
                    <button type="button" className="min-h-9 text-vinho underline" onClick={() => { setTarget(r.id); pick.current?.click(); }}>
                      Subir capa
                    </button>
                  )}
                  <button type="button" className="min-h-9 text-st-ajuste-texto" onClick={() => window.confirm("Tirar esta referência?") && void remove({ contentId, refId: r.id })}>
                    Tirar
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <input
            type="url"
            inputMode="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://www.instagram.com/p/…"
            aria-label="Link da referência"
            className="min-h-11 flex-1 rounded-xl border border-linha bg-creme px-3 text-[15px]"
          />
          <button type="submit" disabled={busy || !url.trim()} className="min-h-11 rounded-full border-[1.5px] border-vinho px-4 text-sm font-semibold hover:bg-creme disabled:opacity-50">
            {busy ? "Adicionando…" : "+ Adicionar referência"}
          </button>
        </form>
      )}
      <input ref={pick} type="file" accept="image/*" hidden aria-label="Subir capa da referência" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
      {error && <p role="alert" className="text-sm font-semibold text-st-ajuste-texto">{error}</p>}
    </section>
  );
}

/** Referências dentro do dia a dia do plano: a admin cola o link ali mesmo. */
export function PlanRefs({ contentId, items, canEdit }: { contentId: Id<"contents">; items: RefItem[]; canEdit: boolean }) {
  const add = useMutation(api.references.add);
  const remove = useMutation(api.references.remove);
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (items.length === 0 && !canEdit) return null;

  const submit = async () => {
    if (!url.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await add({ contentId, url });
      setUrl("");
      setOpen(false);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-1.5 pt-1">
      {items.length > 0 && (
        <>
          <span className="text-[12px] font-bold uppercase tracking-[0.06em] text-texto-2">Referências</span>
          <span className="flex flex-wrap gap-2.5">
            {items.map((r) => (
              <span key={r.id} className="relative">
                <RefCard r={r} small />
                {canEdit && (
                  <button
                    type="button"
                    aria-label="Tirar referência"
                    onClick={() => window.confirm("Tirar esta referência?") && void remove({ contentId, refId: r.id })}
                    className="absolute -right-2 -top-2 flex h-7 w-7 items-center justify-center rounded-full bg-white text-sm font-bold text-st-ajuste-texto shadow ring-1 ring-linha"
                  >
                    ×
                  </button>
                )}
              </span>
            ))}
          </span>
        </>
      )}
      {canEdit &&
        (open ? (
          <form
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <input
              type="url"
              inputMode="url"
              autoFocus
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="Cole o link do post do Instagram"
              aria-label="Link da referência"
              className="min-h-11 rounded-xl border border-linha bg-creme px-3 text-[15px]"
            />
            <span className="flex gap-2">
              <button type="submit" disabled={busy || !url.trim()} className="min-h-10 rounded-full bg-vinho px-4 text-sm font-bold text-white disabled:opacity-50">
                {busy ? "Adicionando…" : "Adicionar"}
              </button>
              <button type="button" onClick={() => setOpen(false)} className="min-h-10 px-2 text-sm font-semibold text-texto-2">
                Cancelar
              </button>
            </span>
          </form>
        ) : (
          <button type="button" onClick={() => setOpen(true)} className="min-h-10 self-start text-sm font-semibold text-rosa-forte">
            + Adicionar referência
          </button>
        ))}
      {error && <p role="alert" className="text-sm font-semibold text-st-ajuste-texto">{error}</p>}
    </div>
  );
}
