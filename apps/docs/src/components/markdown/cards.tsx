import type { ReactNode } from "react";

interface CardProps {
  title?: unknown;
  href?: unknown;
  icon?: unknown;
  iconDark?: unknown;
  children?: ReactNode;
}

function text(value: unknown) {
  return typeof value === "string" ? value : undefined;
}

export function Cards({ children }: { children?: ReactNode }) {
  return <div className="cards not-content">{children}</div>;
}

const iconDir = "/images/self-hosted/icons/";

export function Card({ title, href, icon, iconDark, children }: CardProps) {
  const light = text(icon);
  const dark = text(iconDark);
  return (
    <div className="card">
      {light ? (
        <span className="card__icon" aria-hidden="true">
          <img
            className={dark ? "card__img card__img--light" : "card__img"}
            src={iconDir + light}
            alt=""
          />
          {dark ? <img className="card__img card__img--dark" src={iconDir + dark} alt="" /> : null}
        </span>
      ) : null}
      <a className="card__link" href={text(href)}>
        {text(title) ?? ""}
      </a>
      <div className="card__body">{children}</div>
    </div>
  );
}
