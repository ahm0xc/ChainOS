import { out } from "../output.ts";

export const agentOutput = out.object(
  {
    runId: out.nullable(out.string("The ID of the run in TinyFish.")),
    status: out.string("How the run ended.", "COMPLETED"),
    result: out.unknown("The JSON the agent returned, shaped like the output schema when given."),
    steps: out.nullable(out.number("How many steps the agent took.", 5)),
    startedAt: out.nullable(out.string("When the run started, as an ISO date.")),
    finishedAt: out.nullable(out.string("When the run finished, as an ISO date.")),
  },
  "The finished agent run.",
);

export const searchOutput = out.object(
  {
    query: out.string("The query that was searched."),
    page: out.number("The page of results, starting from 0.", 0),
    count: out.number("How many results came back.", 10),
    results: out.list(
      out.object(
        {
          position: out.nullable(out.number("The rank of the result, starting from 1.", 1)),
          title: out.string("The page title."),
          url: out.string("The address of the result.", "https://example.com/"),
          snippet: out.string("A short piece of the page's text."),
          siteName: out.nullable(out.string("The site the result is on.", "example.com")),
          date: out.nullable(out.string("When it was published, for news and some pages.")),
          publisher: out.nullable(out.string("The publisher, for news.")),
          authors: out.list(out.string("One author."), "The authors, for research papers."),
          year: out.nullable(out.number("The year it was published, for research papers.")),
          content: out.nullable(out.string("The page as Markdown, when Read the pages is on.")),
          contentError: out.nullable(out.string("Why the page could not be read, when it failed.")),
        },
        "One result.",
      ),
      "The results, best first.",
    ),
  },
  "The search results.",
);

export const fetchOutput = out.object(
  {
    pages: out.list(
      out.object(
        {
          url: out.string("The URL that was asked for.", "https://example.com"),
          finalUrl: out.nullable(out.string("The URL after redirects.")),
          title: out.nullable(out.string("The page title.", "Example Domain")),
          description: out.nullable(out.string("The page's meta description.")),
          language: out.nullable(out.string("The page language.", "en")),
          author: out.nullable(out.string("The author, when the page names one.")),
          publishedDate: out.nullable(out.string("When it was published, when the page says.")),
          text: out.unknown("The page content as Markdown or HTML text, or a JSON document tree."),
          links: out.list(out.string("One link."), "The links on the page, when asked for."),
          imageLinks: out.list(
            out.string("One image address."),
            "The images on the page, when asked for.",
          ),
        },
        "One page.",
      ),
      "The pages that were read.",
    ),
    errors: out.list(
      out.object(
        {
          url: out.string("The URL that failed."),
          error: out.string("Why it failed, such as page_not_found or bot_blocked."),
          status: out.nullable(
            out.number("The status the site answered with, when there was one."),
          ),
        },
        "One page that could not be read.",
      ),
      "The pages that could not be read.",
    ),
  },
  "The pages TinyFish read.",
);
