import { templateShareReturnPath } from "~/lib/return-path";

export const afterLoginKey = "chainos.afterLogin";

export function rememberAfterLogin(path: string) {
  const safe = templateShareReturnPath(path);
  if (!safe) return;
  sessionStorage.setItem(afterLoginKey, safe);
}

export function takeAfterLoginPath() {
  const path = sessionStorage.getItem(afterLoginKey);
  sessionStorage.removeItem(afterLoginKey);
  return templateShareReturnPath(path);
}
