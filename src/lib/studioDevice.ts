/**
 * Aparelho do estúdio: depois que a admin entra uma vez neste navegador, ele fica marcado.
 * Se ela abrir o link de acesso de uma cliente aqui, nada conta como entrada da cliente
 * (online, "entrou no Hub", recado visto).
 */
const KEY = "hub-aparelho-do-estudio";

export function isStudioDevice() {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function markStudioDevice() {
  try {
    localStorage.setItem(KEY, "1");
  } catch {
    /* navegador sem armazenamento: segue sem marcar */
  }
}
