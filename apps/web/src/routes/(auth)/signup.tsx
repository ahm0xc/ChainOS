import { Link, createFileRoute, useRouter } from "@tanstack/react-router";
import { useTransition } from "react";

import { AuthShell } from "~/components/auth/auth-shell";
import { EmailOtpForm } from "~/components/auth/email-otp-form";
import { Button } from "~/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Spinner } from "~/components/ui/spinner";
import { toast } from "~/components/ui/toast";
import { authClient, followOAuthRedirect } from "~/lib/auth/client";
import { getSignInMethods } from "~/lib/auth/functions";

export const Route = createFileRoute("/(auth)/signup")({
  loader: () => getSignInMethods(),
  component: Signup,
});

function Signup() {
  const { emailOtp, github, google } = Route.useLoaderData();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function signUp(formData: FormData) {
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
      {emailOtp ? (
        <EmailOtpForm mode="sign-up" />
      ) : (
        <form action={signUp}>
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
              <Input
                id="password"
                name="password"
                type="password"
                autoComplete="new-password"
                minLength={8}
                required
              />
              <FieldDescription>At least 8 characters.</FieldDescription>
            </Field>
            <Button type="submit" disabled={pending}>
              {pending && <Spinner data-icon="inline-start" className="text-current" />}
              {pending ? "Creating account" : "Create account"}
            </Button>
          </FieldGroup>
        </form>
      )}
    </AuthShell>
  );
}
