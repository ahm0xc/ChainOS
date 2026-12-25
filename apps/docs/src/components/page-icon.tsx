import { pageIconUrl, pageLogos, slugOf } from "../lib/page-logos.ts";

function MaskIcon({ src, className }: { src: string; className: string }) {
  return (
    <span
      className={`page-logo ${className}`}
      aria-hidden="true"
      style={{ mask: `url(${src}) center / contain no-repeat` }}
    />
  );
}

function LogoImage({ src, className = "" }: { src: string; className?: string }) {
  return <img className={`page-logo ${className}`} src={src} alt="" loading="lazy" />;
}

export function PageIcon({ path }: { path: string }) {
  const slug = slugOf(path);
  const logo = pageLogos[slug];
  if (!logo) return <MaskIcon src={pageIconUrl(slug)} className="glyph" />;
  if (logo.tinted) return <MaskIcon src={logo.src} className="tinted" />;
  if (!logo.dark) return <LogoImage src={logo.src} />;
  return (
    <>
      <LogoImage src={logo.src} className="light-only" />
      <LogoImage src={logo.dark} className="dark-only" />
    </>
  );
}
