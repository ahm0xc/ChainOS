const escapes: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };

export function escapeHtml(value: string) {
  return value.replace(/[&<>"]/g, (char) => escapes[char]!);
}
