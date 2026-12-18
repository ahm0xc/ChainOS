import { useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState, useTransition } from "react";
import type { FormEvent } from "react";

import { LastUsedBadge } from "~/components/auth/last-used-badge";
import { Button } from "~/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "~/components/ui/input-otp";
import { Spinner } from "~/components/ui/spinner";
import { toast } from "~/components/ui/toast";
import { authClient, followOAuthRedirect } from "~/lib/auth/client";

const codeLength = 6;
const resendDelaySeconds = 30;

export function EmailOtpForm({
  mode,
  lastUsed = false,
}: {
  mode: "sign-in" | "sign-up";
  lastUsed?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [step, setStep] = useState<"email" | "code">("email");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [secondsLeft, setSecondsLeft] = useState(0);
  const codeInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (step === "code" && !pending) codeInput.current?.focus();
  }, [step, pending]);

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const timer = setTimeout(() => setSecondsLeft((seconds) => seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [secondsLeft]);

  function requestCode(address: string) {
    startTransition(async () => {
      const { error } = await authClient.emailOtp.sendVerificationOtp({
        email: address,
        type: "sign-in",
      });
      if (error) {
        toast.add({
          type: "error",
          title: "Couldn’t send your code",
          description: error.message,
        });
        return;
      }
      setEmail(address);
      setSecondsLeft(resendDelaySeconds);
      setCode("");
      setStep("code");
    });
  }

  function sendCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setName(String(form.get("name") ?? "").trim());
    requestCode(String(form.get("email")).trim());
  }

  function verify(value: string) {
    startTransition(async () => {
      const { data, error } = await authClient.signIn.emailOtp({
        email,
        otp: value,
        name: name || undefined,
      });
      if (error) {
        toast.add({
          type: "error",
          title: "Couldn’t sign you in",
          description: error.message,
        });
        setCode("");
        return;
      }
      if (followOAuthRedirect(data)) return;
      await router.navigate({ to: "/" });
    });
  }

  if (step === "email") {
    return (
      <form onSubmit={sendCode}>
        <FieldGroup>
          {mode === "sign-up" && (
            <Field>
              <FieldLabel htmlFor="name">Name</FieldLabel>
              <Input id="name" name="name" autoComplete="name" required />
            </Field>
          )}
          <Field>
            <FieldLabel htmlFor="email">Email</FieldLabel>
            <Input id="email" name="email" type="email" autoComplete="email" required />
          </Field>
          <div className="relative">
            {lastUsed && <LastUsedBadge />}
            <Button type="submit" className="w-full" disabled={pending}>
              {pending && <Spinner data-icon="inline-start" className="text-current" />}
              {pending ? "Sending code" : "Send code"}
            </Button>
          </div>
        </FieldGroup>
      </form>
    );
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (code.length === codeLength) verify(code);
      }}
    >
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="otp">Code</FieldLabel>
          <InputOTP
            ref={codeInput}
            id="otp"
            maxLength={codeLength}
            value={code}
            onChange={setCode}
            onComplete={verify}
            disabled={pending}
            autoComplete="one-time-code"
            containerClassName="w-full"
          >
            <InputOTPGroup className="w-full">
              {Array.from({ length: codeLength }, (_, index) => (
                <InputOTPSlot key={index} index={index} className="h-10 w-auto flex-1" />
              ))}
            </InputOTPGroup>
          </InputOTP>
          <FieldDescription>Enter the code we sent to {email}.</FieldDescription>
        </Field>
        <Button type="submit" className="w-full" disabled={pending || code.length !== codeLength}>
          {pending && <Spinner data-icon="inline-start" className="text-current" />}
          {pending ? "Signing in" : mode === "sign-up" ? "Create account" : "Sign in"}
        </Button>
        <div className="flex items-center justify-between">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="tabular-nums"
            disabled={pending || secondsLeft > 0}
            onClick={() => requestCode(email)}
          >
            {secondsLeft > 0 ? `Send a new code in ${secondsLeft}s` : "Send a new code"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={pending}
            onClick={() => {
              setCode("");
              setStep("email");
            }}
          >
            Use a different email
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}
