import { privacy } from "../legal.ts";
import { LegalPage } from "../sections/legal-page.tsx";

export default function PrivacyPage() {
  return <LegalPage document={privacy} />;
}
