import { Link, useAsyncData, useRouter } from "@hamur/adapter-react";
import { useTransition } from "react";

import { AuthShell } from "#app/components/auth/auth-shell";
import { LastUsedBadge } from "#app/components/auth/last-used-badge";
import { Button } from "#app/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "#app/components/ui/field";
import { Input } from "#app/components/ui/input";
import { Spinner } from "#app/components/ui/spinner";
import { toast } from "#app/components/ui/toast";
import { useLastLoginMethod } from "#app/hooks/use-last-login-method";
import { useLoaded } from "#app/hooks/use-loaded";
import { useSearchString } from "#app/hooks/use-search-string";
import { authClient, followOAuthRedirect } from "#app/lib/auth/client";
import { getSocialProviders } from "#server";

export default function Login() {
  const { github } = useLoaded(useAsyncData(getSocialProviders));
  const search = useSearchString();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const lastMethod = useLastLoginMethod();

  function signIn(formData: FormData) {
    startTransition(async () => {
      const { data, error } = await authClient.signIn.email({
        email: String(formData.get("email")),
        password: String(formData.get("password")),
      });
      if (error) {
        toast.add({
          type: "error",
          title: "Couldn’t sign you in",
          description: error.message,
        });
        return;
      }
      if (followOAuthRedirect(data)) return;
      await router.navigate("/");
    });
  }

  return (
    <AuthShell
      github={github}
      lastMethod={lastMethod}
      title="Sign in to Chainos"
      description="Welcome back."
      footer={
        <>
          New here?{" "}
          <Link
            to={`/signup${search}`}
            className="text-brand-strong underline-offset-4 hover:underline"
          >
            Create an account
          </Link>
        </>
      }
    >
      <form action={signIn}>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="email">Email</FieldLabel>
            <Input id="email" name="email" type="email" autoComplete="email" required />
          </Field>
          <Field>
            <FieldLabel htmlFor="password">Password</FieldLabel>
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
            />
          </Field>
          <div className="relative">
            {lastMethod === "email" && <LastUsedBadge />}
            <Button type="submit" className="w-full" disabled={pending}>
              {pending && <Spinner data-icon="inline-start" className="text-current" />}
              {pending ? "Signing in" : "Sign in"}
            </Button>
          </div>
        </FieldGroup>
      </form>
    </AuthShell>
  );
}
