import { createFileRoute, useRouter } from "@tanstack/react-router";
import type { FormEvent } from "react";

import { Link } from "~/components/app/link";
import { AuthForm, AuthSubmitButton, useAuthAction } from "~/components/auth/auth-form";
import { AuthShell } from "~/components/auth/auth-shell";
import { EmailOtpForm } from "~/components/auth/email-otp-form";
import { LastUsedBadge } from "~/components/auth/last-used-badge";
import { Field, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { PasswordInput } from "~/components/ui/password-input";
import { toast } from "~/components/ui/toast";
import { useLastLoginMethod } from "~/hooks/use-last-login-method";
import { authClient, followOAuthRedirect } from "~/lib/auth/client";
import { getSignInMethods } from "~/lib/auth/functions";
import { signupClosedMessage } from "~/lib/auth/signup-closed-message";

export const Route = createFileRoute("/(auth)/login")({
  loader: () => getSignInMethods(),
  component: Login,
});

function signupClosedError(error: string | undefined) {
  return error === "SIGNUP_CLOSED" || error === "signup_disabled";
}

function Login() {
  const { emailOtp, github, google, signUpOpen } = Route.useLoaderData();
  const { addAccount, error, error_description: errorDescription } = Route.useSearch();
  const lastMethod = useLastLoginMethod();
  const closed = signupClosedError(error);

  return (
    <AuthShell
      providers={{ github, google }}
      lastMethod={lastMethod}
      title={addAccount ? "Add another account" : "Sign in to Chainos"}
      description={
        closed
          ? (errorDescription ?? signupClosedMessage)
          : addAccount
            ? "The account you have open stays signed in."
            : "Welcome back."
      }
      footer={
        <>
          {signUpOpen && (
            <>
              New here?{" "}
              <Link
                to="/signup"
                search={(previous) => previous}
                className="text-brand-strong underline-offset-4 hover:underline"
              >
                Create an account
              </Link>
            </>
          )}
          {addAccount && (
            <>
              {signUpOpen ? " or " : null}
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
        <PasswordForm lastUsed={lastMethod === "email"} />
      )}
    </AuthShell>
  );
}

function PasswordForm({ lastUsed }: { lastUsed: boolean }) {
  const router = useRouter();
  const { startTransition } = useAuthAction();

  function signIn(event: FormEvent<HTMLFormElement>) {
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
    <AuthForm onSubmit={signIn}>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="email">Email</FieldLabel>
          <Input id="email" name="email" type="email" autoComplete="email" required />
        </Field>
        <Field>
          <FieldLabel htmlFor="password">Password</FieldLabel>
          <PasswordInput id="password" name="password" autoComplete="current-password" required />
        </Field>
        <div className="relative">
          {lastUsed && <LastUsedBadge />}
          <AuthSubmitButton pendingLabel="Signing in">Sign in</AuthSubmitButton>
        </div>
      </FieldGroup>
    </AuthForm>
  );
}
