import type { MetadataRoute } from "next";

/** Hub instalável no celular: ícone na tela de início, abre sem barra do navegador. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Hub Social Media",
    short_name: "Hub",
    description: "Planejamento, aprovação e ideias do seu conteúdo em um só lugar.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f8ece6",
    theme_color: "#5c0f31",
    lang: "pt-BR",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
