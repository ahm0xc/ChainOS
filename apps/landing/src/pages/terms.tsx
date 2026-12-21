import { terms } from "../legal.ts";
import { LegalPage } from "../sections/legal-page.tsx";

export default function TermsPage() {
  return <LegalPage document={terms} />;
}
