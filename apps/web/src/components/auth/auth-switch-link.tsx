import { Link } from "~/components/app/link";
import { currentSignedOAuthSearch } from "~/lib/auth/oauth-query";

const className = "text-brand-strong underline-offset-4 hover:underline";

function AuthSwitchLink({ to, children }: { to: "/login" | "/signup"; children: React.ReactNode }) {
  const oauthSearch = currentSignedOAuthSearch();

  if (oauthSearch) {
    return (
      <a href={`${to}${oauthSearch}`} className={className}>
        {children}
      </a>
    );
  }

  return (
    <Link to={to} search={(previous) => previous} className={className}>
      {children}
    </Link>
  );
}

export { AuthSwitchLink };
