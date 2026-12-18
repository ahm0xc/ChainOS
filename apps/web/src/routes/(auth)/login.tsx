import { Link, createFileRoute, useRouter } from "@tanstack/react-router";
import { useTransition, type FormEvent } from "react";

import { AuthShell } from "~/components/auth/auth-shell";
import { EmailOtpForm } from "~/components/auth/email-otp-form";
import { LastUsedBadge } from "~/components/auth/last-used-badge";
import { Button } from "~/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { PasswordInput } from "~/components/ui/password-input";
import { Spinner } from "~/components/ui/spinner";
import { toast } from "~/components/ui/toast";
import { useLastLoginMethod } from "~/hooks/use-last-login-method";
import { authClient, followOAuthRedirect } from "~/lib/auth/client";
import { getSignInMethods } from "~/lib/auth/functions";

export const Route = createFileRoute("/(auth)/login")({
  loader: () => getSignInMethods(),
  component: Login,
});

function Login() {
  const { emailOtp, github, google } = Route.useLoaderData();
  const { addAccount } = Route.useSearch();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const lastMethod = useLastLoginMethod();

  function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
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
      await router.navigate({ to: "/" });
    });
  }

  return (
    <AuthShell
      providers={{ github, google }}
      lastMethod={lastMethod}
      title={addAccount ? "Add another account" : "Sign in to Chainos"}
      description={addAccount ? "The account you have open stays signed in." : "Welcome back."}
      footer={
        <>
          New here?{" "}
          <Link
            to="/signup"
            search={(previous) => previous}
            className="text-brand-strong underline-offset-4 hover:underline"
          >
            Create an account
          </Link>
          {addAccount && (
            <>
              {" or "}
              <Link to="/" className="text-brand-strong underline-offset-4 hover:underline">
                go back
              </Link>
            </>
          )}
        </>
      }
    >
      {emailOtp ? (
        <EmailOtpForm mode="sign-in" lastUsed={lastMethod === "email-otp"} />
      ) : (
        <form onSubmit={signIn}>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="email">Email</FieldLabel>
              <Input id="email" name="email" type="email" autoComplete="email" required />
            </Field>
            <Field>
              <FieldLabel htmlFor="password">Password</FieldLabel>
              <PasswordInput
                id="password"
                name="password"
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
      )}
    </AuthShell>
  );
}
