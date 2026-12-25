import { changelogUrl, siteUrl } from "../lib/page-links.ts";
import { SocialLinks } from "./social-links.tsx";

export function Footer() {
  return (
    <footer className="site-footer print:hidden">
      <div className="footer-row container">
        <p>&copy; 2026 ChainOS</p>
        <nav className="footer-links" aria-label="Footer">
          <a href={siteUrl}>Website</a>
          <a href={changelogUrl}>Changelog</a>
          <div className="social">
            <SocialLinks />
          </div>
        </nav>
      </div>
    </footer>
  );
}
