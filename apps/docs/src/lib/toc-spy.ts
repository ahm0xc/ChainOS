const readingLine = 144;
const bottomSlack = 32;
const lensReach = 3;
const lockFor = 1000;
const revealMargin = 48;

interface Spy {
  link: HTMLAnchorElement;
  heading: HTMLElement;
  top: number;
}

function collectSpies(box: HTMLElement): Spy[] {
  return [...box.querySelectorAll<HTMLAnchorElement>(".toc-link")].flatMap((link) => {
    const heading = document.getElementById(decodeURIComponent(link.hash.slice(1)));
    return heading ? [{ link, heading, top: 0 }] : [];
  });
}

function reveal(box: HTMLElement, link: HTMLElement) {
  if (box.scrollHeight <= box.clientHeight) return;
  const view = box.getBoundingClientRect();
  const rect = link.getBoundingClientRect();
  const above = rect.top - revealMargin - view.top;
  const below = rect.bottom + revealMargin - view.bottom;
  if (above < 0) box.scrollBy({ top: above });
  else if (below > 0) box.scrollBy({ top: below });
}

export function bindTocSpy(box: HTMLElement) {
  const nav = box.querySelector("nav");
  const progress = box.querySelector<HTMLElement>(".toc-progress");
  const spies = collectSpies(box);
  if (!nav || !progress || !spies.length) return;

  let active = -1;
  let locked = false;
  let lockTimer: ReturnType<typeof setTimeout> | undefined;
  let frame = 0;
  let stale = true;

  const maxScroll = () => document.documentElement.scrollHeight - window.innerHeight;
  const atBottom = () => window.scrollY >= maxScroll() - bottomSlack;

  const measure = () => {
    for (const spy of spies) spy.top = spy.heading.getBoundingClientRect().top + window.scrollY;
  };

  const activate = (index: number) => {
    if (index === active) return;
    active = index;
    spies.forEach(({ link }, at) => {
      link.style.setProperty("--dist", String(Math.min(Math.abs(at - index), lensReach)));
      if (at === index) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    });
    reveal(box, spies[index]!.link);
  };

  const currentIndex = () => {
    if (atBottom()) return spies.length - 1;
    const line = window.scrollY + readingLine;
    return Math.max(
      spies.findLastIndex((spy) => spy.top <= line),
      0,
    );
  };

  const readFraction = () => {
    if (atBottom()) return 1;
    const start = spies[active]!.top;
    const end = spies[active + 1]?.top ?? maxScroll() + readingLine;
    if (end <= start) return 1;
    return Math.min(Math.max((window.scrollY + readingLine - start) / (end - start), 0), 1);
  };

  const update = () => {
    frame = 0;
    if (stale) measure();
    stale = false;
    if (!locked) activate(currentIndex());
    const { link } = spies[active]!;
    const read = link.offsetTop + link.offsetHeight * readFraction();
    progress.style.transform = `scaleY(${Math.min(read / nav.offsetHeight, 1)})`;
  };

  const schedule = () => {
    frame ||= requestAnimationFrame(update);
  };

  const remeasure = () => {
    stale = true;
    schedule();
  };

  const unlock = () => {
    locked = false;
    clearTimeout(lockTimer);
    progress.removeAttribute("data-seeking");
  };

  const seek = (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const index = spies.findIndex(({ link }) => link === event.target);
    if (index === -1) return;
    event.preventDefault();
    locked = true;
    clearTimeout(lockTimer);
    lockTimer = setTimeout(unlock, lockFor);
    progress.setAttribute("data-seeking", "");
    activate(index);
    const { heading, link } = spies[index]!;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    heading.scrollIntoView({ behavior: reduced ? "auto" : "smooth" });
    history.replaceState(history.state, "", link.hash);
    schedule();
  };

  const observer = new ResizeObserver(remeasure);
  observer.observe(document.body);
  nav.addEventListener("click", seek);
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("scrollend", unlock);
  window.addEventListener("resize", remeasure);
  update();

  return () => {
    observer.disconnect();
    nav.removeEventListener("click", seek);
    window.removeEventListener("scroll", schedule);
    window.removeEventListener("scrollend", unlock);
    window.removeEventListener("resize", remeasure);
    cancelAnimationFrame(frame);
    clearTimeout(lockTimer);
  };
}
