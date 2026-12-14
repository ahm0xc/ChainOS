export function icon(svg: string, className?: string) {
  return `<span class="${className ? `icon ${className}` : "icon"}" aria-hidden="true">${svg}</span>`;
}
