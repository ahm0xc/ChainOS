import { cn } from "cn";
import { createContext, use } from "react";
import type { FormEvent, TransitionStartFunction } from "react";

import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";

type AuthAction = {
  pending: boolean;
  busy: boolean;
  startTransition: TransitionStartFunction;
};

const AuthActionContext = createContext<AuthAction | null>(null);

function useAuthAction() {
  const action = use(AuthActionContext);
  if (!action) throw new Error("useAuthAction must be used inside AuthShell");
  return action;
}

function AuthForm({
  onSubmit,
  ...props
}: Omit<React.ComponentProps<"form">, "onSubmit"> & {
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <form
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(event);
      }}
      {...props}
    />
  );
}

function AuthSubmitButton({
  pendingLabel,
  disabled = false,
  className,
  children,
}: {
  pendingLabel: string;
  disabled?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const { pending, busy } = useAuthAction();

  return (
    <Button type="submit" className={cn("w-full", className)} disabled={busy || disabled}>
      {pending && <Spinner data-icon="inline-start" className="text-current" />}
      {pending ? pendingLabel : children}
    </Button>
  );
}

export { AuthActionContext, AuthForm, AuthSubmitButton, useAuthAction };
