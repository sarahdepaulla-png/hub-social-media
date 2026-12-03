"use client";

import { useMutation, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { api } from "@convex/_generated/api";
import { Asterisk } from "./brand";

const DISMISS_KEY = "hub-push-dispensado";

function toBytes(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

type Mode = "carregando" | "sem-suporte" | "instalar-iphone" | "pedir" | "bloqueado" | "ativo";

function isIos() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}
function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
}

/** Registra o service worker (precisa estar em todas as páginas para o Hub ser instalável). */
export function ServiceWorker() {
  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {});
  }, []);
  return null;
}

/**
 * Cartão "Receber avisos no celular". No iPhone, o aviso só funciona com o Hub instalado
 * na tela de início, então o cartão ensina a instalar primeiro.
 */
export function PushPrompt({ who = "cliente" }: { who?: "cliente" | "estudio" }) {
  const key = useQuery(api.pushSubs.publicKey);
  const subscribe = useMutation(api.pushSubs.subscribe);
  const unsubscribe = useMutation(api.pushSubs.unsubscribe);
  const [mode, setMode] = useState<Mode>("carregando");
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [hidden, setHidden] = useState(() => {
    try {
      return typeof window === "undefined" || localStorage.getItem(DISMISS_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
      if (!supported) {
        setMode(isIos() && !isStandalone() ? "instalar-iphone" : "sem-suporte");
        return;
      }
      if (Notification.permission === "denied") return setMode("bloqueado");
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = await reg?.pushManager.getSubscription();
      if (sub && Notification.permission === "granted") {
        setEndpoint(sub.endpoint);
        setMode("ativo");
      } else setMode("pedir");
    })().catch(() => setMode("sem-suporte"));
  }, []);

  const status = useQuery(api.pushSubs.status, endpoint ? { endpoint } : "skip");
  // Inscrição de outra conta neste aparelho: pede de novo para a conta atual.
  const view: Mode = mode === "ativo" && status && !status.subscribed ? "pedir" : mode;

  const enable = async () => {
    if (!key) return;
    setBusy(true);
    setError(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setMode(permission === "denied" ? "bloqueado" : "pedir");
        return;
      }
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
      await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(key) }));
      const json = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
      await subscribe({
        endpoint: json.endpoint,
        p256dh: json.keys.p256dh,
        auth: json.keys.auth,
        device: navigator.userAgent.slice(0, 160),
      });
      setEndpoint(json.endpoint);
      setMode("ativo");
    } catch {
      setError("Não deu para ativar agora. Tente de novo em instantes.");
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await unsubscribe({ endpoint: sub.endpoint });
        await sub.unsubscribe();
      }
      setEndpoint(null);
      setMode("pedir");
    } finally {
      setBusy(false);
    }
  };

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch {}
    setHidden(true);
  };

  if (view === "carregando" || view === "sem-suporte" || key === undefined || key === null) return null;
  if (view === "ativo") {
    return (
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-texto-2">
        <span className="inline-flex items-center gap-1.5 font-semibold text-st-agendado">
          <span aria-hidden="true" className="size-2 rounded-full bg-st-agendado" />
          Avisos no celular ligados neste aparelho
        </span>
        <button type="button" onClick={disable} disabled={busy} className="min-h-8 font-semibold text-rosa-forte underline-offset-2 hover:underline">
          Desligar
        </button>
      </p>
    );
  }
  if (hidden) return null;

  const text =
    who === "cliente"
      ? "Saiba na hora quando tiver conteúdo para aprovar ou resposta do estúdio."
      : "Saiba na hora quando uma cliente aprovar, pedir ajuste ou comentar.";

  return (
    <section aria-label="Avisos no celular" className="relative flex gap-4 overflow-hidden rounded-peca bg-vinho p-5 text-white">
      <Asterisk size={44} color="var(--color-rosa)" className="shrink-0" />
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-black tracking-[-0.03em]">Receba avisos no celular</h2>
          {view === "instalar-iphone" ? (
            <ol className="flex list-decimal flex-col gap-1 pl-4 text-[15px] text-white/85">
              <li>Toque em Compartilhar (o quadrado com a seta) no Safari</li>
              <li>Escolha Adicionar à Tela de Início</li>
              <li>Abra o Hub pelo ícone novo e ative aqui</li>
            </ol>
          ) : view === "bloqueado" ? (
            <p className="text-[15px] text-white/85">
              Os avisos estão bloqueados neste navegador. Libere nas configurações do site (cadeado ao lado do endereço) e volte aqui.
            </p>
          ) : (
            <p className="text-[15px] text-white/85">{text}</p>
          )}
        </div>
        {error && <p role="alert" className="text-sm font-semibold text-rosa">{error}</p>}
        <div className="flex flex-wrap gap-2">
          {view === "pedir" && (
            <button type="button" onClick={enable} disabled={busy} className="min-h-10 rounded-full bg-rosa px-5 text-sm font-bold text-vinho disabled:opacity-60">
              {busy ? "Ativando" : "Ativar avisos"}
            </button>
          )}
          <button type="button" onClick={dismiss} className="min-h-10 rounded-full px-3 text-sm font-semibold text-white/80 hover:text-white">
            Agora não
          </button>
        </div>
      </div>
    </section>
  );
}
