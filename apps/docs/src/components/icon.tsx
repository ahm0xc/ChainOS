export function Icon({ svg, className }: { svg: string; className?: string }) {
  return (
    <span
      className={className ? `icon ${className}` : "icon"}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
