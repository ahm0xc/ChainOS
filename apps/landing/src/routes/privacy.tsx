import { createFileRoute } from "@tanstack/react-router";

import { privacy } from "../legal.ts";
import { LegalPage } from "../sections/legal-page.tsx";

export const Route = createFileRoute("/privacy")({
  component: PrivacyPage,
});

function PrivacyPage() {
  return <LegalPage document={privacy} />;
}
