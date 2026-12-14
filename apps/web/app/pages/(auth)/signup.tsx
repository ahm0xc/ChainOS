import { Link, useAsyncData, useRouter } from "@hamur/adapter-react";
import { useTransition } from "react";

import { AuthShell } from "#app/components/auth/auth-shell";
import { Button } from "#app/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "#app/components/ui/field";
import { Input } from "#app/components/ui/input";
import { Spinner } from "#app/components/ui/spinner";
import { toast } from "#app/components/ui/toast";
import { useLoaded } from "#app/hooks/use-loaded";
import { useSearchString } from "#app/hooks/use-search-string";
import { authClient, followOAuthRedirect } from "#app/lib/auth/client";
import { getSocialProviders } from "#server";

export default function Signup() {
  const { github } = useLoaded(useAsyncData(getSocialProviders));
  const search = useSearchString();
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
      await router.navigate("/");
    });
  }

  return (
    <AuthShell
      github={github}
      title="Create your Chainos account"
      description="It only takes a moment."
      footer={
        <>
          Already have an account?{" "}
          <Link
            to={`/login${search}`}
            className="text-brand-strong underline-offset-4 hover:underline"
          >
            Sign in
          </Link>
        </>
      }
    >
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
    </AuthShell>
  );
}
