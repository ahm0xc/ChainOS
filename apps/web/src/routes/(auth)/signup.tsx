import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import type { FormEvent } from "react";

import { Link } from "~/components/app/link";
import { AuthForm, AuthSubmitButton, useAuthAction } from "~/components/auth/auth-form";
import { AuthShell } from "~/components/auth/auth-shell";
import { EmailOtpForm } from "~/components/auth/email-otp-form";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { PasswordInput } from "~/components/ui/password-input";
import { toast } from "~/components/ui/toast";
import { authClient, followOAuthRedirect } from "~/lib/auth/client";
import { getSignInMethods } from "~/lib/auth/functions";

export const Route = createFileRoute("/(auth)/signup")({
  beforeLoad: async ({ search }) => {
    const { signUpOpen } = await getSignInMethods();
    if (!signUpOpen) throw redirect({ to: "/login", search });
  },
  loader: () => getSignInMethods(),
  component: Signup,
});

function Signup() {
  const { emailOtp, github, google } = Route.useLoaderData();
  return (
    <AuthShell
      providers={{ github, google }}
      title="Create your Chainos account"
      description="It only takes a moment."
      footer={
        <>
          Already have an account?{" "}
          <Link
            to="/login"
            search={(previous) => previous}
            className="text-brand-strong underline-offset-4 hover:underline"
          >
            Sign in
          </Link>
        </>
      }
    >
      {emailOtp ? <EmailOtpForm mode="sign-up" /> : <PasswordForm />}
    </AuthShell>
  );
}

function PasswordForm() {
  const router = useRouter();
  const { startTransition } = useAuthAction();

  function signUp(event: FormEvent<HTMLFormElement>) {
    const formData = new FormData(event.currentTarget);
    startTransition(async () => {
      const { data, error } = await authClient.signUp.email({
        name: String(formData.get("name")),
        email: String(formData.get("email")),
        password: String(formData.get("password")),
      });
      if (error) {
        toast.add({
          type: "error",
          title: "Couldn’t create your account",
          description: error.message,
        });
        return;
      }
      if (followOAuthRedirect(data)) return;
      await router.navigate({ to: "/" });
    });
  }

  return (
    <AuthForm onSubmit={signUp}>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="name">Name</FieldLabel>
          <Input id="name" name="name" autoComplete="name" required />
        </Field>
        <Field>
          <FieldLabel htmlFor="email">Email</FieldLabel>
          <Input id="email" name="email" type="email" autoComplete="email" required />
        </Field>
        <Field>
          <FieldLabel htmlFor="password">Password</FieldLabel>
          <PasswordInput
            id="password"
            name="password"
            autoComplete="new-password"
            minLength={8}
            required
          />
          <FieldDescription>At least 8 characters.</FieldDescription>
        </Field>
        <AuthSubmitButton pendingLabel="Creating account">Create account</AuthSubmitButton>
      </FieldGroup>
    </AuthForm>
  );
}
