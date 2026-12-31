import { MagnifierIcon } from "@solar-icons/react/outline/magnifier";
import { useDeferredValue, useEffect, useMemo, useState } from "react";

import { LinkButton } from "../components/link-button.tsx";
import {
  fetchTemplateCards,
  templateCategories,
  templateCountLabel,
  templateHaystackOf,
  templateHrefOf,
  templatePluginOf,
  templateSearchTermsOf,
  templates,
} from "../templates.ts";
import type { TemplateCard } from "../templates.ts";

const revealStep = 48;
const shownPlugins = 4;

const tile =
  "bg-raised shadow-control flex size-7 shrink-0 items-center justify-center rounded-[7px]";

const chip =
  "h-7 shrink-0 rounded-md px-2.5 text-[12px]/5 font-medium tracking-[-0.005em] transition-colors duration-150";

function PluginTile({ id }: { id: string }) {
  const plugin = templatePluginOf(id);

  return (
    <li title={plugin.name} className={tile}>
      {plugin.icon && plugin.tinted ? (
        <span
          aria-hidden="true"
          className="bg-ink size-[15px]"
          style={{
            mask: `url(${plugin.icon}) center / contain no-repeat`,
            WebkitMask: `url(${plugin.icon}) center / contain no-repeat`,
          }}
        />
      ) : null}
      {plugin.icon && !plugin.tinted ? (
        <img
          src={plugin.icon}
          width={15}
          height={15}
          alt=""
          loading="lazy"
          className="size-[15px] object-contain"
        />
      ) : null}
      {plugin.icon ? null : (
        <span aria-hidden="true" className="text-soft text-[11px] font-medium uppercase">
          {plugin.name.slice(0, 1)}
        </span>
      )}
      <span className="sr-only">{plugin.name}</span>
    </li>
  );
}

function TemplateTile({ card }: { card: TemplateCard }) {
  const plugins = card.plugins.slice(0, shownPlugins);
  const hidden = card.plugins.length - plugins.length;

  return (
    <li className="flex">
      <a
        href={templateHrefOf(card.token)}
        className="bg-page hover:bg-canvas flex min-h-[168px] w-full flex-col rounded-[14px] p-5 shadow-[0_0_0_0.5px_var(--color-line)] transition-colors duration-150"
      >
        <span className="line-clamp-2 text-[15px]/6 font-medium tracking-[-0.01em]">
          {card.name}
        </span>
        <span className="text-muted mt-2 line-clamp-3 text-[13px]/5">{card.summary}</span>
        <span className="mt-auto flex items-center justify-between gap-3 pt-5">
          <ul aria-label="Plugins" className="flex min-w-0 items-center gap-1.5">
            {plugins.map((plugin) => (
              <PluginTile key={plugin} id={plugin} />
            ))}
            {hidden > 0 ? (
              <li className={`${tile} text-soft text-[11px] font-medium tabular-nums`}>
                +{hidden}
              </li>
            ) : null}
          </ul>
          {card.creatorName ? (
            <span className="text-faint truncate text-[12px]/5">by {card.creatorName}</span>
          ) : null}
        </span>
      </a>
    </li>
  );
}

export default function TemplateDirectory({ initialCards }: { initialCards: TemplateCard[] }) {
  const [cards, setCards] = useState(initialCards);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [revealed, setRevealed] = useState(revealStep);
  const deferredQuery = useDeferredValue(query);

  useEffect(() => {
    const controller = new AbortController();
    fetchTemplateCards(controller.signal)
      .then(setCards)
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, []);

  const searchable = useMemo(
    () => cards.map((card) => ({ card, haystack: templateHaystackOf(card) })),
    [cards],
  );
  const usedCategories = useMemo(
    () => templateCategories.filter((item) => cards.some((card) => card.category === item.id)),
    [cards],
  );
  const matches = useMemo(() => {
    const terms = templateSearchTermsOf(deferredQuery);
    return searchable
      .filter(
        (entry) =>
          (!category || entry.card.category === category) &&
          terms.every((term) => entry.haystack.includes(term)),
      )
      .map((entry) => entry.card);
  }, [searchable, category, deferredQuery]);
  const shown = matches.slice(0, revealed);

  function changeQuery(next: string) {
    setQuery(next);
    setRevealed(revealStep);
  }

  function changeCategory(next: string) {
    setCategory(next);
    setRevealed(revealStep);
  }

  if (cards.length === 0) {
    return (
      <div className="bg-page flex flex-col items-start gap-4 rounded-[14px] p-6 shadow-[0_0_0_0.5px_var(--color-line)] sm:p-7">
        {failed ? (
          <>
            <div>
              <h2 className="text-[15px]/6 font-medium tracking-[-0.01em]">
                {templates.emptyTitle}
              </h2>
              <p className="text-muted mt-2 text-[14px]/6">{templates.emptyBody}</p>
            </div>
            <LinkButton href={templates.emptyAction.href} size="lg">
              {templates.emptyAction.label}
            </LinkButton>
          </>
        ) : (
          <p className="text-muted text-[14px]/6">Loading templates</p>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div
          role="group"
          aria-label={templates.categoryLabel}
          className="-mx-5 flex gap-1 overflow-x-auto px-5 sm:mx-0 sm:flex-wrap sm:px-0"
        >
          {[{ id: "", label: templates.allCategories }, ...usedCategories].map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={item.id === category}
              onClick={() => changeCategory(item.id)}
              className={`${chip} ${item.id === category ? "bg-line text-ink" : "text-muted hover:text-soft"}`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <label className="bg-well shadow-control focus-within:outline-ink flex h-9 w-full shrink-0 items-center gap-2 rounded-md px-3 focus-within:outline-2 focus-within:outline-offset-2 lg:w-64">
          <MagnifierIcon size={14} className="text-muted shrink-0" />
          <span className="sr-only">{templates.searchLabel}</span>
          <input
            type="search"
            value={query}
            maxLength={160}
            autoComplete="off"
            placeholder={templates.searchLabel}
            onChange={(event) => changeQuery(event.target.value)}
            className="placeholder:text-faint h-full min-w-0 grow bg-transparent text-[13px]/5 outline-none"
          />
        </label>
      </div>
      <p aria-live="polite" className="text-faint text-[13px]/5 tabular-nums">
        {templateCountLabel(matches.length, cards.length)}
      </p>
      {shown.length > 0 ? (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((card) => (
            <TemplateTile key={card.token} card={card} />
          ))}
        </ul>
      ) : (
        <div className="bg-page flex flex-col items-start gap-4 rounded-[14px] p-6 shadow-[0_0_0_0.5px_var(--color-line)] sm:p-7">
          <div>
            <h2 className="text-[15px]/6 font-medium tracking-[-0.01em]">
              {templates.noMatchTitle}
            </h2>
            <p className="text-muted mt-2 text-[14px]/6">{templates.noMatchBody}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              changeQuery("");
              changeCategory("");
            }}
            className="bg-raised text-ink shadow-control hover:bg-line h-9 rounded-md px-4 text-[13px]/5 font-medium tracking-[-0.01em] transition-[background-color,transform] duration-150 ease-out active:scale-[0.97]"
          >
            {templates.clearFilters}
          </button>
        </div>
      )}
      {matches.length > revealed ? (
        <button
          type="button"
          onClick={() => setRevealed(revealed + revealStep)}
          className="bg-raised text-ink shadow-control hover:bg-line h-9 self-center rounded-md px-4 text-[13px]/5 font-medium tracking-[-0.01em] transition-[background-color,transform] duration-150 ease-out active:scale-[0.97]"
        >
          {templates.showMore}
        </button>
      ) : null}
    </div>
  );
}
