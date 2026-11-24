"use client";

import { useMutation } from "convex/react";
import { useRef, useState } from "react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { errorText } from "@/components/content/DecisionSheet";

type Item = { id: Id<"_storage">; name: string; type: string; size: number | null; url: string | null };

function kind(a: Item) {
  if (a.type.includes("pdf")) return "PDF";
  if (a.type.startsWith("image/")) return "IMAGEM";
  if (a.type.startsWith("video/")) return "VÍDEO";
  if (a.type.startsWith("audio/")) return "ÁUDIO";
  return "ARQUIVO";
}

function size(n: number | null) {
  if (!n) return "";
  return n > 1_000_000 ? `${(n / 1_000_000).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(n / 1000))} KB`;
}

/** Materiais da peça para a cliente baixar (direcional de gravação, roteiro, referência). */
export function Attachments({ contentId, items, canEdit }: { contentId: Id<"contents">; items: Item[]; canEdit: boolean }) {
  const getUrl = useMutation(api.media.generateUploadUrl);
  const add = useMutation(api.contents.addAttachments);
  const remove = useMutation(api.contents.removeAttachment);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (items.length === 0 && !canEdit) return null;

  const send = async (list: File[]) => {
    if (!list.length) return;
    setBusy(true);
    setError(null);
    try {
      const files = [];
      for (const f of list) {
        const url = await getUrl();
        const res = await fetch(url, { method: "POST", headers: { "Content-Type": f.type || "application/octet-stream" }, body: f });
        if (!res.ok) throw new Error(`Não subiu ${f.name}.`);
        const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
        files.push({ id: storageId, name: f.name, type: f.type || "application/octet-stream", size: f.size });
      }
      await add({ contentId, files });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="materiais" className="flex flex-col gap-3 rounded-peca bg-white p-4">
      <div className="flex flex-col gap-0.5">
        <h2 id="materiais" className="text-[17px] font-extrabold tracking-[-0.03em]">
          Materiais para baixar
        </h2>
        <p className="text-[13px] text-texto-2">{canEdit ? "O que você anexar aqui a cliente baixa direto pela peça e pelo plano." : "Toque para abrir ou baixar."}</p>
      </div>
      {items.length > 0 && (
        <ul className="flex flex-col gap-2">
          {items.map((a) => (
            <li key={a.id} className="flex items-center gap-3 rounded-xl bg-creme p-2.5">
              <span aria-hidden="true" className="flex h-12 w-10 shrink-0 items-center justify-center rounded-md bg-white text-[10px] font-extrabold tracking-wider text-rosa-forte">
                {kind(a)}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <strong className="truncate text-[15px]">{a.name}</strong>
                {a.size && <span className="text-xs text-texto-2">{size(a.size)}</span>}
              </span>
              {a.url && (
                <a href={a.url} target="_blank" rel="noreferrer" download={a.name} className="min-h-11 shrink-0 content-center rounded-full bg-vinho px-4 text-sm font-bold text-white">
                  Baixar
                </a>
              )}
              {canEdit && (
                <button
                  type="button"
                  onClick={() => window.confirm(`Tirar "${a.name}" da peça?`) && void remove({ contentId, id: a.id })}
                  className="min-h-11 shrink-0 px-2 text-xs font-semibold text-st-ajuste-texto"
                >
                  Tirar
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <>
          <button
            type="button"
            disabled={busy}
            onClick={() => input.current?.click()}
            className="min-h-11 self-start rounded-full border-[1.5px] border-vinho px-4 text-sm font-semibold hover:bg-creme disabled:opacity-50"
          >
            {busy ? "Anexando…" : "+ Anexar arquivo"}
          </button>
          <input
            ref={input}
            type="file"
            multiple
            hidden
            aria-label="Anexar arquivo para a cliente baixar"
            onChange={(e) => {
              void send([...(e.target.files ?? [])]);
              e.target.value = "";
            }}
          />
        </>
      )}
      {error && <p role="alert" className="text-sm font-semibold text-st-ajuste-texto">{error}</p>}
    </section>
  );
}
