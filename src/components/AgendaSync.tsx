"use client";

import { useMutation } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { api } from "@convex/_generated/api";

/** "Ver os posts na minha agenda": assina o calendário no Google Agenda ou no iPhone. */
export function AgendaSync({ slug }: { slug: string }) {
  const link = useMutation(api.agenda.link);
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    const d = ref.current;
    if (open && d && !d.open) d.showModal();
  }, [open]);

  const start = async () => {
    setOpen(true);
    setError(false);
    try {
      const token = await link({ slug });
      setUrl(`${window.location.origin}/agenda/${token}.ics`);
    } catch {
      setError(true);
    }
  };

  const webcal = url?.replace(/^https?:/, "webcal:");
  const google = webcal ? `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}` : null;
  const option = "flex min-h-14 items-center justify-between gap-3 rounded-peca bg-white px-4 text-base font-semibold hover:bg-rosa/40";

  return (
    <>
      <button
        type="button"
        onClick={start}
        className="inline-flex min-h-11 items-center gap-2 self-start rounded-full border-[1.5px] border-campo bg-white px-4 text-sm font-semibold hover:border-vinho"
      >
        <svg viewBox="0 0 24 24" className="size-[18px] fill-none stroke-current" strokeWidth="2" aria-hidden="true">
          <rect x="3.5" y="5" width="17" height="15" />
          <path d="M3.5 10h17M8 3v4M16 3v4M12 13v5M9.5 15.5h5" />
        </svg>
        Ver os posts na minha agenda
      </button>
      {open && (
        <dialog
          ref={ref}
          onClose={() => setOpen(false)}
          onClick={(e) => e.target === ref.current && ref.current?.close()}
          aria-label="Colocar os posts na agenda"
          className="m-auto w-[min(460px,calc(100vw-24px))] max-w-none bg-transparent p-0 backdrop:bg-vinho-escuro/70"
        >
          <div className="flex flex-col gap-4 rounded-[22px] bg-creme p-5 md:p-6">
            <div className="flex items-start justify-between gap-3">
              <h2 className="titulo text-[32px]">Posts na sua agenda</h2>
              <button type="button" onClick={() => ref.current?.close()} aria-label="Fechar" className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white">
                <svg viewBox="0 0 24 24" className="size-5 fill-none stroke-current" strokeWidth="2.2" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            </div>
            <p className="text-[15px] text-texto-3">
              Cada post aparece no dia e horário em que vai ao ar. Quando o estúdio muda uma data, a sua agenda muda sozinha.
            </p>
            {error ? (
              <p role="alert" className="text-sm font-semibold text-st-ajuste-texto">Não deu para gerar o link agora. Tente de novo em instantes.</p>
            ) : !url ? (
              <p className="text-sm text-texto-2">Gerando o link</p>
            ) : (
              <div className="flex flex-col gap-2">
                <a href={webcal!} className={option}>
                  iPhone, iPad ou Mac
                  <span className="text-sm font-normal text-texto-2">Agenda da Apple</span>
                </a>
                <a href={google!} target="_blank" rel="noreferrer" className={option}>
                  Google Agenda
                  <span className="text-sm font-normal text-texto-2">Android e computador</span>
                </a>
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(url);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2500);
                  }}
                  className={option}
                >
                  {copied ? "Link copiado" : "Copiar o link"}
                  <span className="text-sm font-normal text-texto-2">Outlook e outras</span>
                </button>
                <p className="pt-1 text-[13px] text-texto-2">
                  O link é só seu, não compartilhe. No Google Agenda, as mudanças podem levar algumas horas para aparecer.
                </p>
              </div>
            )}
          </div>
        </dialog>
      )}
    </>
  );
}
