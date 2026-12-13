import type { ExpressiveCodePlugin } from "@astrojs/starlight/expressive-code";

const languageLabels: Record<string, string> = {
  bash: "Bash",
  sh: "Bash",
  shell: "Bash",
  zsh: "Bash",
  js: "JavaScript",
  javascript: "JavaScript",
  ts: "TypeScript",
  typescript: "TypeScript",
  json: "JSON",
  jsonc: "JSON",
  yaml: "YAML",
  yml: "YAML",
  toml: "TOML",
  ini: "Env",
  dotenv: "Env",
  http: "HTTP",
  css: "CSS",
  html: "HTML",
  sql: "SQL",
  nginx: "Nginx",
  caddyfile: "Caddyfile",
  cron: "Cron",
  crontab: "Cron",
  plaintext: "Text",
  text: "Text",
  txt: "Text",
};

function labelFor(language: string) {
  if (!language) return "Text";
  return languageLabels[language.toLowerCase()] ?? language;
}

export function codeLabel(): ExpressiveCodePlugin {
  return {
    name: "code-label",
    hooks: {
      postprocessRenderedBlock: ({ codeBlock, renderData }) => {
        const title = typeof codeBlock.props.title === "string" ? codeBlock.props.title : "";
        renderData.blockAst.properties["data-label"] = title || labelFor(codeBlock.language);
      },
    },
  };
}
