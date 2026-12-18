import { createFileRoute } from "@tanstack/react-router";

import { terms } from "../legal.ts";
import { LegalPage } from "../sections/legal-page.tsx";

export const Route = createFileRoute("/terms")({
  component: TermsPage,
});

function TermsPage() {
  return <LegalPage document={terms} />;
}
