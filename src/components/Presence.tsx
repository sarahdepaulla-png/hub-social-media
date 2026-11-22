"use client";

import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { useEffect } from "react";
import { api } from "@convex/_generated/api";
import { isStudioDevice, markStudioDevice } from "@/lib/studioDevice";

/**
 * Sinal de vida: a cada minuto com o Hub aberto e visível. Alimenta "online agora" e "entrou no Hub".
 * No navegador da admin não conta nunca, nem quando ela entra pelo link de uma cliente.
 */
export function Presence() {
  const { isAuthenticated } = useConvexAuth();
  const me = useQuery(api.viewer.me, isAuthenticated ? {} : "skip");
  const ping = useMutation(api.presence.ping);
  const admin = me?.role === "admin" || me?.viewingAs === true;
  useEffect(() => {
    if (admin) markStudioDevice();
  }, [admin]);
  useEffect(() => {
    if (!isAuthenticated || me === undefined || admin || isStudioDevice()) return;
    const beat = () => {
      if (document.visibilityState === "visible" && !isStudioDevice()) void ping({}).catch(() => {});
    };
    beat();
    const id = setInterval(beat, 60_000);
    document.addEventListener("visibilitychange", beat);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", beat);
    };
  }, [isAuthenticated, me, admin, ping]);
  return null;
}
