import { queryCollection } from "@hamur/content/server";
import { defineHandler } from "hamur/server";

const origin = "https://docs.chainos.run";
const xml = { "content-type": "application/xml; charset=utf-8" };

export const sitemap = defineHandler({
  route: "/sitemap.xml",
  method: "GET",
  raw: true,
  async handler(_input, { event }) {
    const pages = await queryCollection(event, "docs").select("path").all();
    const urls = pages
      .map((page) => `${origin}${page.path}/`)
      .sort()
      .map((loc) => `<url><loc>${loc}</loc></url>`)
      .join("");
    return new Response(
      `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`,
      { headers: xml },
    );
  },
});
