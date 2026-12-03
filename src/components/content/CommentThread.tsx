"use client";

import { useMutation, useQuery } from "convex/react";
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { stamp } from "@/lib/dates";
import { errorText } from "./DecisionSheet";
import { Linkify } from "@/components/Linkify";

export type Comment = {
  _id: string;
  parentId: string | null;
  body: string;
  at: number;
  mediaOrder: number | null;
  pinX: number | null;
  pinY: number | null;
  audioUrl: string | null;
  audioSecs: number | null;
  decisionLabel: string | null;
  author: { name: string; role: string };
  isMine: boolean;
};

const noop = () => () => {};

export type DraftPin = { card: number; x: number; y: number };

/** Numeração dos pontos marcados na arte (1, 2, 3... na ordem em que foram feitos). */
export function pinNumbers(comments: Comment[]) {
  const map = new Map<string, number>();
  comments
    .filter((c) => c.pinX !== null && c.pinY !== null && c.mediaOrder)
    .sort((a, b) => a.at - b.at)
    .forEach((c, i) => map.set(c._id, i + 1));
  return map;
}

const secs = (n: number) => `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, "0")}`;

function MicIcon({ className = "size-[18px]" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} fill-none stroke-current`} strokeWidth="2" aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0014 0M12 18v3" />
    </svg>
  );
}

function PinIcon({ className = "size-[18px]" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} fill-none stroke-current`} strokeWidth="2" aria-hidden="true">
      <path d="M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0113 0c0 4.8-6.5 11-6.5 11z" />
      <circle cx="12" cy="10" r="2.3" />
    </svg>
  );
}

/** Player de áudio do comentário, no jeito do WhatsApp. */
function AudioNote({ url, seconds, mine }: { url: string; seconds: number | null; mine?: boolean }) {
  const ref = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(seconds ?? 0);
  const toggle = () => {
    const a = ref.current;
    if (!a) return;
    if (a.paused) void a.play();
    else a.pause();
  };
  return (
    <div className={`flex w-full max-w-[300px] items-center gap-3 rounded-full py-1.5 pl-1.5 pr-4 ${mine ? "bg-rosa" : "bg-white"}`}>
      <audio
        ref={ref}
        src={url}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setProgress(0);
        }}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onTimeUpdate={(e) => {
          const a = e.currentTarget;
          const d = Number.isFinite(a.duration) && a.duration > 0 ? a.duration : duration;
          setProgress(d ? a.currentTime / d : 0);
        }}
      />
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? "Pausar áudio" : "Ouvir áudio"}
        className="flex size-9 shrink-0 items-center justify-center rounded-full bg-vinho text-white"
      >
        {playing ? (
          <svg viewBox="0 0 24 24" className="size-4 fill-current" aria-hidden="true"><path d="M7 5h4v14H7zM13 5h4v14h-4z" /></svg>
        ) : (
          <svg viewBox="0 0 24 24" className="ml-0.5 size-4 fill-current" aria-hidden="true"><path d="M7 4.5v15l12-7.5z" /></svg>
        )}
      </button>
      <span className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-vinho/20" aria-hidden="true">
        <span className="absolute inset-y-0 left-0 rounded-full bg-vinho" style={{ width: `${progress * 100}%` }} />
      </span>
      <span className="w-9 text-right text-[13px] font-semibold tabular-nums">{secs(duration)}</span>
    </div>
  );
}

function Bubble({
  c,
  accent,
  pinNumber,
  onShowPin,
}: {
  c: Comment;
  accent: string;
  pinNumber?: number;
  onShowPin?: (card: number) => void;
}) {
  const studio = c.author.role === "admin";
  return (
    <div className="flex gap-3">
      <span
        aria-hidden="true"
        className="flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white"
        style={{ background: studio ? "var(--color-vinho)" : accent }}
      >
        {c.author.name.charAt(0).toUpperCase()}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="text-[13px] text-texto-2">
          <strong className="text-vinho">{studio ? `${c.author.name}, estúdio` : c.author.name}</strong> {stamp(c.at)}
        </span>
        {(c.decisionLabel || c.mediaOrder) && (
          <span className="flex flex-wrap gap-1.5">
            {c.decisionLabel && (
              <span className="rounded-full bg-rosa px-2.5 py-0.5 text-xs font-bold text-vinho">{c.decisionLabel}</span>
            )}
            {pinNumber && c.mediaOrder ? (
              <button
                type="button"
                onClick={() => onShowPin?.(c.mediaOrder!)}
                className="inline-flex items-center gap-1 rounded-full bg-rosa-forte px-2.5 py-0.5 text-xs font-bold text-white hover:bg-rosa-forte-hover"
              >
                <PinIcon className="size-3.5" />
                Ponto {pinNumber}, card {c.mediaOrder}
              </button>
            ) : (
              c.mediaOrder && <span className="rounded-full border border-campo px-2.5 py-0.5 text-xs font-semibold">Card {c.mediaOrder}</span>
            )}
          </span>
        )}
        {c.audioUrl && <AudioNote url={c.audioUrl} seconds={c.audioSecs} mine={c.isMine} />}
        {c.body && <p className="whitespace-pre-line break-words text-[15px] leading-relaxed"><Linkify text={c.body} /></p>}
      </div>
    </div>
  );
}

function pickMime() {
  if (typeof MediaRecorder === "undefined") return null;
  for (const t of ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"]) {
    if (MediaRecorder.isTypeSupported?.(t)) return t;
  }
  return "";
}

const MAX_SECS = 180;

type Recording = { blob: Blob; secs: number; url: string };

/** Gravador: toca para gravar, toca para parar. Até 3 minutos. */
function Recorder({ onDone, onCancel }: { onDone: (r: Recording) => void; onCancel: () => void }) {
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const started = useRef(0);
  const cancelled = useRef(false);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const mime = pickMime();
        const r = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
        const chunks: Blob[] = [];
        r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
        r.onstop = () => {
          stream?.getTracks().forEach((t) => t.stop());
          if (cancelled.current) return;
          const blob = new Blob(chunks, { type: r.mimeType || mime || "audio/webm" });
          const s = Math.round((Date.now() - started.current) / 1000);
          onDone({ blob, secs: s, url: URL.createObjectURL(blob) });
        };
        r.start(250);
        rec.current = r;
        started.current = Date.now();
        timer = setInterval(() => {
          const s = (Date.now() - started.current) / 1000;
          setElapsed(s);
          if (s >= MAX_SECS && r.state === "recording") r.stop();
        }, 200);
      } catch {
        setError("Não consegui usar o microfone. Libere o acesso ao microfone no navegador e tente de novo.");
      }
    })();
    return () => {
      if (timer) clearInterval(timer);
      if (rec.current?.state === "recording") {
        cancelled.current = true;
        rec.current.stop();
      }
      stream?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (error)
    return (
      <div className="flex items-center justify-between gap-3 rounded-peca bg-white p-3 text-sm">
        <span role="alert" className="font-semibold text-st-ajuste-texto">{error}</span>
        <button type="button" onClick={onCancel} className="min-h-9 shrink-0 font-semibold text-rosa-forte">
          Fechar
        </button>
      </div>
    );

  return (
    <div className="flex items-center gap-3 rounded-full bg-vinho py-1.5 pl-4 pr-1.5 text-white" role="status">
      <span aria-hidden="true" className="size-2.5 animate-pulse rounded-full bg-[#ff4d6d]" />
      <span className="flex-1 text-[15px] font-semibold tabular-nums">Gravando {secs(elapsed)}</span>
      <button
        type="button"
        onClick={() => {
          cancelled.current = true;
          rec.current?.stop();
          onCancel();
        }}
        className="min-h-9 rounded-full px-3 text-sm font-semibold text-white/80 hover:text-white"
      >
        Cancelar
      </button>
      <button
        type="button"
        onClick={() => rec.current?.stop()}
        className="min-h-9 rounded-full bg-rosa px-4 text-sm font-bold text-vinho"
      >
        Parar
      </button>
    </div>
  );
}

function Composer({
  contentId,
  parentId,
  placeholder,
  onDone,
  autoFocus,
  draftPin,
  onStartPin,
  onClearPin,
}: {
  contentId: Id<"contents">;
  parentId?: Id<"comments">;
  placeholder: string;
  onDone?: () => void;
  autoFocus?: boolean;
  draftPin?: DraftPin | null;
  onStartPin?: () => void;
  onClearPin?: () => void;
}) {
  const add = useMutation(api.comments.add);
  const uploadUrl = useMutation(api.comments.audioUploadUrl);
  const [body, setBody] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [audio, setAudio] = useState<Recording | null>(null);
  const audioSupported = useSyncExternalStore(
    noop,
    () => !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined",
    () => false,
  );
  const id = `c-${parentId ?? "novo"}`;

  const discardAudio = () => {
    if (audio) URL.revokeObjectURL(audio.url);
    setAudio(null);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!body.trim() && !audio) return;
    setPending(true);
    setError(null);
    try {
      let audioId: Id<"_storage"> | undefined;
      if (audio) {
        const url = await uploadUrl();
        const res = await fetch(url, { method: "POST", headers: { "Content-Type": audio.blob.type || "audio/webm" }, body: audio.blob });
        if (!res.ok) throw new Error("upload");
        audioId = ((await res.json()) as { storageId: Id<"_storage"> }).storageId;
      }
      await add({
        contentId,
        body,
        parentId,
        ...(draftPin ? { mediaOrder: draftPin.card, pinX: draftPin.x, pinY: draftPin.y } : {}),
        ...(audioId ? { audioId, audioSecs: audio!.secs } : {}),
      });
      setBody("");
      discardAudio();
      onClearPin?.();
      onDone?.();
    } catch (err) {
      setError(err instanceof Error && err.message === "upload" ? "O áudio não subiu. Confira a conexão e tente de novo." : errorText(err));
    } finally {
      setPending(false);
    }
  };

  const tool = "inline-flex min-h-10 items-center gap-1.5 rounded-full border-[1.5px] border-campo bg-white px-3.5 text-sm font-semibold hover:border-vinho";

  return (
    <form onSubmit={submit} className="flex flex-col gap-2.5" id={parentId ? undefined : "novo-comentario"}>
      {draftPin && (
        <div className="flex items-center justify-between gap-3 rounded-peca bg-rosa px-3.5 py-2 text-sm font-semibold">
          <span className="inline-flex items-center gap-1.5">
            <PinIcon />
            Ponto marcado no card {draftPin.card}. Agora conte o que mudar.
          </span>
          <span className="flex shrink-0 gap-3">
            <button type="button" onClick={onStartPin} className="min-h-8 text-rosa-forte-hover underline-offset-2 hover:underline">
              Remarcar
            </button>
            <button type="button" onClick={onClearPin} className="min-h-8 text-rosa-forte-hover underline-offset-2 hover:underline">
              Tirar
            </button>
          </span>
        </div>
      )}
      <label className="sr-only" htmlFor={id}>
        {placeholder}
      </label>
      {recording ? (
        <Recorder
          onDone={(r) => {
            setAudio(r);
            setRecording(false);
          }}
          onCancel={() => setRecording(false)}
        />
      ) : audio ? (
        <div className="flex items-center gap-2">
          <AudioNote url={audio.url} seconds={audio.secs} mine />
          <button type="button" onClick={discardAudio} className="min-h-9 px-2 text-sm font-semibold text-rosa-forte">
            Apagar
          </button>
        </div>
      ) : null}
      <textarea
        id={id}
        rows={2}
        autoFocus={autoFocus}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder={audio ? "Quer escrever algo junto? (opcional)" : placeholder}
        className="resize-y border-[1.5px] border-campo bg-white p-3 text-base"
      />
      {error && <p role="alert" className="text-sm font-semibold text-st-ajuste-texto">{error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex flex-wrap gap-2">
          {onStartPin && !draftPin && (
            <button type="button" onClick={onStartPin} className={tool}>
              <PinIcon />
              Marcar na arte
            </button>
          )}
          {audioSupported && !recording && !audio && (
            <button type="button" onClick={() => setRecording(true)} className={tool}>
              <MicIcon />
              Gravar áudio
            </button>
          )}
        </span>
        <button
          type="submit"
          disabled={pending || recording || (!body.trim() && !audio)}
          className="min-h-10 rounded-full bg-vinho px-5 text-sm font-semibold text-white disabled:opacity-40"
        >
          {pending ? "Enviando" : "Enviar"}
        </button>
      </div>
    </form>
  );
}

/** Conversa da peça. Respostas ficam recuadas abaixo do comentário original. */
export function CommentThread({
  contentId,
  comments,
  accent,
  draftPin = null,
  onStartPin,
  onClearPin,
  onShowPin,
}: {
  contentId: Id<"contents">;
  comments: Comment[];
  accent: string;
  draftPin?: DraftPin | null;
  onStartPin?: () => void;
  onClearPin?: () => void;
  onShowPin?: (card: number) => void;
}) {
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const roots = comments.filter((c) => !c.parentId).sort((a, b) => a.at - b.at);
  const replies = (id: string) => comments.filter((c) => c.parentId === id).sort((a, b) => a.at - b.at);
  const numbers = pinNumbers(comments);

  return (
    <div className="flex flex-col gap-6">
      {roots.length === 0 ? (
        <p className="text-base text-texto-2">
          Nenhum comentário ainda. Escreva, grave um áudio ou marque o ponto exato na arte.
        </p>
      ) : (
        <ul className="flex flex-col gap-5">
          {roots.map((c) => (
            <li key={c._id} className="flex flex-col gap-3">
              <Bubble c={c} accent={accent} pinNumber={numbers.get(c._id)} onShowPin={onShowPin} />
              {replies(c._id).map((r) => (
                <div key={r._id} className="pl-12">
                  <Bubble c={r} accent={accent} pinNumber={numbers.get(r._id)} onShowPin={onShowPin} />
                </div>
              ))}
              <div className="pl-12">
                {replyTo === c._id ? (
                  <Composer
                    contentId={contentId}
                    parentId={c._id as Id<"comments">}
                    placeholder="Sua resposta"
                    autoFocus
                    onDone={() => setReplyTo(null)}
                  />
                ) : (
                  <button type="button" onClick={() => setReplyTo(c._id)} className="min-h-9 text-sm font-semibold text-rosa-forte">
                    Responder
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <Composer
        contentId={contentId}
        placeholder="Escreva um comentário"
        draftPin={draftPin}
        onStartPin={onStartPin}
        onClearPin={onClearPin}
      />
    </div>
  );
}

/** Histórico: tudo que aconteceu com a peça, do mais recente ao mais antigo. */
export function HistoryList({ contentId }: { contentId: Id<"contents"> }) {
  const items = useQuery(api.contents.history, { contentId });
  if (items === undefined) return <p className="text-sm text-texto-2">Carregando histórico</p>;
  if (items.length === 0) return <p className="text-base text-texto-2">Nada registrado ainda.</p>;
  return (
    <ol className="flex flex-col">
      {items.map((a) => (
        <li key={a._id} className="grid grid-cols-[96px_minmax(0,1fr)] gap-3 border-t border-linha py-3 text-sm last:border-b">
          <span className="text-texto-2">{stamp(a.at)}</span>
          <span>
            <strong>{a.userName}</strong> {a.summary.charAt(0).toLowerCase() + a.summary.slice(1)}
          </span>
        </li>
      ))}
    </ol>
  );
}
