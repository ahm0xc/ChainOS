import type { TocLink } from "hamur/markdown";

function TocItem({ link }: { link: TocLink }) {
  return (
    <li>
      <a href={`#${link.id}`}>{link.text}</a>
      {link.children.length ? (
        <ul className="nested">
          {link.children.map((child) => (
            <li key={child.id}>
              <a href={`#${child.id}`}>{child.text}</a>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

export function Toc({ links }: { links: TocLink[] }) {
  if (!links.length) return null;
  return (
    <nav className="toc" aria-labelledby="on-this-page">
      <p className="label" id="on-this-page">
        On this page
      </p>
      <ul>
        {links.map((link) => (
          <TocItem key={link.id} link={link} />
        ))}
      </ul>
    </nav>
  );
}
