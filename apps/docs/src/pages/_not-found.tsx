import { usePageMeta } from "../utils/seo.ts";

export default function NotFound() {
  usePageMeta("404");
  return (
    <div className="columns">
      <div className="main-column">
        <main lang="en" dir="ltr">
          <div className="panel">
            <div className="hero">
              <div className="hero-stack">
                <div className="hero-copy">
                  <h1 id="_top">404</h1>
                  <div className="tagline">
                    Page not found. Check the URL or try using the search bar.
                  </div>
                </div>
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
