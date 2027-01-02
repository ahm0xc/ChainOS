import { DevicesIcon as DevicesBoldIcon } from "@solar-icons/react/bold/devices";
import { LetterIcon as LetterBoldIcon } from "@solar-icons/react/bold/letter";
import { LockPasswordIcon as LockPasswordBoldIcon } from "@solar-icons/react/bold/lock-password";
import { ShieldKeyholeIcon as ShieldKeyholeBoldIcon } from "@solar-icons/react/bold/shield-keyhole";
import { UserCircleIcon as UserCircleBoldIcon } from "@solar-icons/react/bold/user-circle";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useRef, useState, useTransition } from "react";
import type { FormEvent, ReactNode } from "react";

import { ConfirmDialog } from "~/components/app/confirm-dialog";
import { notifyError, notifySuccess } from "~/components/app/notify";
import { PageBody } from "~/components/app/page";
import { TimeAgo } from "~/components/app/time-ago";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Avatar, AvatarFallback, AvatarImage } from "~/components/ui/avatar";
import { Badge } from "~/components/ui/badge";
import { GithubIcon, GoogleIcon } from "~/components/ui/brand-icons";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Skeleton } from "~/components/ui/skeleton";
import {
  Tray,
  TrayDescription,
  TrayFooter,
  TrayHeader,
  TrayPanel,
  TrayRow,
  TrayTitle,
} from "~/components/ui/tray";
import { avatarFileTypes, avatarUrlOf, squareAvatarOf } from "~/lib/account/avatar";
import { deviceLabelOf } from "~/lib/account/device";
import {
  changeEmail,
  changePassword,
  disconnectSocial,
  getAccount,
  removeAvatar,
  revokeOtherSessions,
  revokeSession,
  setPassword,
  updateName,
  uploadAvatar,
} from "~/lib/account/functions";
import { passwordLimits } from "~/lib/account/schemas";
import type { SocialProvider } from "~/lib/account/schemas";
import { authClient } from "~/lib/auth/client";
import { streamed, useStreamed } from "~/lib/router/streamed";

type AccountSearch = { error?: string };

type Account = Awaited<ReturnType<typeof getAccount>>;

export const Route = createFileRoute("/(app)/_shell/settings/account")({
  validateSearch: (search: Record<string, unknown>): AccountSearch =>
    typeof search.error === "string" ? { error: search.error } : {},
  loader: () => streamed(getAccount()),
  component: AccountSettings,
  pendingComponent: AccountPending,
});

function useAccountRefresh() {
  const router = useRouter();
  const { appSession } = Route.useRouteContext();

  return async () => {
    await appSession.refresh();
    await router.invalidate();
  };
}

function FieldRow({
  id,
  label,
  help,
  children,
}: {
  id: string;
  label: string;
  help?: string;
  children: ReactNode;
}) {
  return (
    <TrayRow className="flex-row items-center gap-4">
      <div className="flex min-w-0 grow flex-col gap-0.5">
        <Label htmlFor={id}>{label}</Label>
        {help && (
          <span
            id={`${id}-help`}
            className="text-fg-tertiary text-[12.5px]/[18px] tracking-[-0.005em]"
          >
            {help}
          </span>
        )}
      </div>
      <div className="w-64 max-w-[50%] shrink-0">{children}</div>
    </TrayRow>
  );
}

function PictureRow({ account }: { account: Account }) {
  const refresh = useAccountRefresh();
  const [pending, startTransition] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);

  function upload(file: File | undefined) {
    if (inputRef.current) inputRef.current.value = "";
    if (!file) return;
    startTransition(async () => {
      try {
        const picture = await squareAvatarOf(file).catch(() => {
          throw new Error("Use a PNG, JPEG or WebP picture.");
        });
        const data = new FormData();
        data.set("file", picture, "avatar");
        await uploadAvatar({ data });
        await refresh();
        notifySuccess("Picture saved");
      } catch (error) {
        notifyError("Couldn’t save your picture", error);
      }
    });
  }

  function remove() {
    startTransition(async () => {
      try {
        await removeAvatar();
        await refresh();
        notifySuccess("Picture removed");
      } catch (error) {
        notifyError("Couldn’t remove your picture", error);
      }
    });
  }

  return (
    <FieldRow id="account-picture" label="Picture" help="A PNG, JPEG or WebP image.">
      <div className="flex items-center justify-end gap-2">
        <Avatar size="lg" className="mr-1">
          <AvatarImage src={avatarUrlOf(account)} alt="" />
          <AvatarFallback>{account.name.trim().charAt(0).toUpperCase()}</AvatarFallback>
        </Avatar>
        <input
          ref={inputRef}
          id="account-picture"
          type="file"
          accept={avatarFileTypes}
          aria-describedby="account-picture-help"
          className="sr-only"
          onChange={(event) => upload(event.target.files?.[0])}
        />
        {account.image && (
          <Button type="button" variant="ghost" disabled={pending} onClick={remove}>
            Remove
          </Button>
        )}
        <Button
          type="button"
          variant="secondary"
          disabled={pending}
          onClick={() => inputRef.current?.click()}
        >
          Upload
        </Button>
      </div>
    </FieldRow>
  );
}

function ProfileCard({ account }: { account: Account }) {
  const refresh = useAccountRefresh();
  const [pending, startTransition] = useTransition();

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const name = String(formData.get("name")).trim();
    if (!name) {
      notifyError("Your name is missing", new Error("Enter the name you want to go by."));
      return;
    }
    startTransition(async () => {
      try {
        await updateName({ data: { name } });
        await refresh();
        notifySuccess("Name saved");
      } catch (error) {
        notifyError("Couldn’t save your name", error);
      }
    });
  }

  return (
    <Tray>
      <TrayHeader>
        <UserCircleBoldIcon />
        <TrayTitle>Profile</TrayTitle>
        <TrayDescription>How you appear in Chainos.</TrayDescription>
      </TrayHeader>
      <TrayPanel>
        <form onSubmit={save} className="flex flex-col">
          {account.avatarUploads && <PictureRow account={account} />}
          <FieldRow id="account-name" label="Name">
            <Input
              id="account-name"
              name="name"
              autoComplete="name"
              maxLength={80}
              defaultValue={account.name}
              required
            />
          </FieldRow>
          <TrayFooter>
            <Button type="submit" disabled={pending}>
              Save
            </Button>
          </TrayFooter>
        </form>
      </TrayPanel>
    </Tray>
  );
}

function EmailCard({ account }: { account: Account }) {
  const refresh = useAccountRefresh();
  const [pending, startTransition] = useTransition();

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const email = String(formData.get("email")).trim().toLowerCase();
    if (email === account.email.toLowerCase()) {
      notifyError("That’s already your email", new Error("Enter a different address."));
      return;
    }
    startTransition(async () => {
      try {
        await changeEmail({
          data: { email, password: account.hasPassword ? String(formData.get("password")) : "" },
        });
        await refresh();
        notifySuccess("Email changed", `Sign in with ${email} from now on.`);
      } catch (error) {
        notifyError("Couldn’t change your email", error);
      }
    });
  }

  return (
    <Tray>
      <TrayHeader>
        <LetterBoldIcon />
        <TrayTitle>Email</TrayTitle>
        <TrayDescription>The address you sign in with.</TrayDescription>
      </TrayHeader>
      <TrayPanel>
        <form onSubmit={save} className="flex flex-col">
          <FieldRow id="account-email" label="Email">
            <Input
              id="account-email"
              name="email"
              type="email"
              autoComplete="email"
              defaultValue={account.email}
              required
            />
          </FieldRow>
          {account.hasPassword && (
            <FieldRow
              id="account-email-password"
              label="Password"
              help="Confirms it’s you changing the address."
            >
              <Input
                id="account-email-password"
                name="password"
                type="password"
                autoComplete="current-password"
                aria-describedby="account-email-password-help"
                required
              />
            </FieldRow>
          )}
          <TrayFooter>
            <Button type="submit" variant="secondary" disabled={pending}>
              Change email
            </Button>
          </TrayFooter>
        </form>
      </TrayPanel>
    </Tray>
  );
}

function EmailCodeCard({ account }: { account: Account }) {
  const refresh = useAccountRefresh();
  const [pending, startTransition] = useTransition();
  const [newEmail, setNewEmail] = useState<string>();

  function sendCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email")).trim().toLowerCase();
    if (email === account.email.toLowerCase()) {
      notifyError("That’s already your email", new Error("Enter a different address."));
      return;
    }
    startTransition(async () => {
      const { error } = await authClient.emailOtp.requestEmailChange({ newEmail: email });
      if (error) {
        notifyError("Couldn’t send your code", new Error(error.message));
        return;
      }
      setNewEmail(email);
    });
  }

  function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!newEmail) return;
    const otp = String(new FormData(event.currentTarget).get("code")).trim();
    startTransition(async () => {
      const { error } = await authClient.emailOtp.changeEmail({ newEmail, otp });
      if (error) {
        notifyError("Couldn’t change your email", new Error(error.message));
        return;
      }
      await refresh();
      notifySuccess("Email changed", `Sign in with ${newEmail} from now on.`);
    });
  }

  return (
    <Tray>
      <TrayHeader>
        <LetterBoldIcon />
        <TrayTitle>Email</TrayTitle>
        <TrayDescription>The address you sign in with.</TrayDescription>
      </TrayHeader>
      <TrayPanel>
        {newEmail ? (
          <form key="code" onSubmit={confirm} className="flex flex-col">
            <FieldRow
              id="account-email-code"
              label="Code"
              help={`If ${newEmail} is free to use, we sent a six-digit code to it.`}
            >
              <Input
                id="account-email-code"
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                aria-describedby="account-email-code-help"
                autoFocus
                required
              />
            </FieldRow>
            <TrayFooter>
              <Button
                type="button"
                variant="ghost"
                disabled={pending}
                onClick={() => setNewEmail(undefined)}
              >
                Use a different email
              </Button>
              <Button type="submit" variant="secondary" disabled={pending}>
                Confirm email
              </Button>
            </TrayFooter>
          </form>
        ) : (
          <form key="email" onSubmit={sendCode} className="flex flex-col">
            <FieldRow
              id="account-email"
              label="Email"
              help="We email a code to the new address to confirm it."
            >
              <Input
                id="account-email"
                name="email"
                type="email"
                autoComplete="email"
                defaultValue={account.email}
                aria-describedby="account-email-help"
                required
              />
            </FieldRow>
            <TrayFooter>
              <Button type="submit" variant="secondary" disabled={pending}>
                Send code
              </Button>
            </TrayFooter>
          </form>
        )}
      </TrayPanel>
    </Tray>
  );
}

function PasswordCard({ account }: { account: Account }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const newPassword = String(formData.get("newPassword"));
    const { min, max } = passwordLimits;
    if (newPassword.length < min || newPassword.length > max) {
      notifyError(
        "That password won’t work",
        new Error(`Use between ${min} and ${max} characters.`),
      );
      return;
    }
    if (newPassword !== String(formData.get("confirmPassword"))) {
      notifyError("The passwords don’t match", new Error("Type the new password again."));
      return;
    }
    startTransition(async () => {
      try {
        if (account.hasPassword) {
          await changePassword({
            data: { currentPassword: String(formData.get("currentPassword")), newPassword },
          });
        } else {
          await setPassword({ data: { newPassword } });
        }
        form.reset();
        await router.invalidate();
        notifySuccess(account.hasPassword ? "Password changed" : "Password set");
      } catch (error) {
        notifyError(
          account.hasPassword ? "Couldn’t change your password" : "Couldn’t set your password",
          error,
        );
      }
    });
  }

  return (
    <Tray>
      <TrayHeader>
        <LockPasswordBoldIcon />
        <TrayTitle>Password</TrayTitle>
        <TrayDescription>
          {account.hasPassword
            ? "Other devices stay signed in until you sign them out below."
            : "Add one to sign in with your email as well."}
        </TrayDescription>
      </TrayHeader>
      <TrayPanel>
        <form onSubmit={save} className="flex flex-col">
          {account.hasPassword && (
            <FieldRow id="account-current-password" label="Current password">
              <Input
                id="account-current-password"
                name="currentPassword"
                type="password"
                autoComplete="current-password"
                required
              />
            </FieldRow>
          )}
          <FieldRow
            id="account-new-password"
            label="New password"
            help={`At least ${passwordLimits.min} characters.`}
          >
            <Input
              id="account-new-password"
              name="newPassword"
              type="password"
              autoComplete="new-password"
              minLength={passwordLimits.min}
              maxLength={passwordLimits.max}
              aria-describedby="account-new-password-help"
              required
            />
          </FieldRow>
          <FieldRow id="account-confirm-password" label="Confirm new password">
            <Input
              id="account-confirm-password"
              name="confirmPassword"
              type="password"
              autoComplete="new-password"
              required
            />
          </FieldRow>
          <TrayFooter>
            <Button type="submit" variant="secondary" disabled={pending}>
              {account.hasPassword ? "Change password" : "Set password"}
            </Button>
          </TrayFooter>
        </form>
      </TrayPanel>
    </Tray>
  );
}

const socialMethods = [
  { provider: "github", label: "GitHub", Icon: GithubIcon },
  { provider: "google", label: "Google", Icon: GoogleIcon },
] as const;

function SocialMethodRow({
  provider,
  label,
  Icon,
  state,
}: {
  provider: SocialProvider;
  label: string;
  Icon: typeof GithubIcon;
  state: Account[SocialProvider];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function connect() {
    startTransition(async () => {
      const { error } = await authClient.linkSocial({
        provider,
        callbackURL: "/settings/account",
        errorCallbackURL: "/settings/account",
      });
      if (error) notifyError(`Couldn’t connect ${label}`, new Error(error.message));
    });
  }

  async function disconnect() {
    try {
      await disconnectSocial({ data: { provider } });
      await router.invalidate();
      notifySuccess(`${label} disconnected`);
    } catch (error) {
      notifyError(`Couldn’t disconnect ${label}`, error);
    }
  }

  return (
    <TrayRow className="flex-row items-center gap-3 py-3">
      <Icon className="text-fg-secondary size-4 shrink-0" />
      <div className="flex min-w-0 grow flex-col">
        <span className="text-fg-primary text-[13px]/5 font-medium tracking-[-0.01em]">
          {label}
        </span>
        <span className="text-fg-tertiary text-[12.5px]/[18px]">
          {state.linked
            ? `Connected. You can sign in with ${label}.`
            : `Connect a ${label} account that uses the same email.`}
        </span>
      </div>
      {state.linked ? (
        <ConfirmDialog
          trigger={
            <Button variant="secondary" size="sm">
              Disconnect
            </Button>
          }
          title={`Disconnect ${label}?`}
          description={`You will no longer be able to sign in with ${label}. Your other sign-in method keeps working.`}
          confirmLabel="Disconnect"
          cancelLabel="Keep connected"
          onConfirm={disconnect}
        />
      ) : (
        <Button variant="secondary" size="sm" disabled={pending} onClick={connect}>
          Connect
        </Button>
      )}
    </TrayRow>
  );
}

function SignInMethodsCard({ account }: { account: Account }) {
  return (
    <Tray>
      <TrayHeader>
        <ShieldKeyholeBoldIcon />
        <TrayTitle>Sign-in methods</TrayTitle>
        <TrayDescription>Other ways to get into this account.</TrayDescription>
      </TrayHeader>
      <TrayPanel>
        {socialMethods
          .filter(({ provider }) => account[provider].available || account[provider].linked)
          .map((method) => (
            <SocialMethodRow key={method.provider} {...method} state={account[method.provider]} />
          ))}
      </TrayPanel>
    </Tray>
  );
}

function SessionsCard({ account }: { account: Account }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const hasOthers = account.sessions.some((session) => !session.current);

  function run(action: () => Promise<unknown>, done: string) {
    startTransition(async () => {
      try {
        await action();
        await router.invalidate();
        notifySuccess(done);
      } catch (error) {
        notifyError("Couldn’t sign that session out", error);
      }
    });
  }

  return (
    <Tray>
      <TrayHeader>
        <DevicesBoldIcon />
        <TrayTitle>Sessions</TrayTitle>
        <TrayDescription>Browsers and devices signed in to this account.</TrayDescription>
      </TrayHeader>
      <TrayPanel>
        {account.sessions.map((session) => (
          <TrayRow key={session.id} className="flex-row items-center gap-3 py-3">
            <div className="flex min-w-0 grow flex-col">
              <span className="text-fg-primary truncate text-[13px]/5 font-medium tracking-[-0.01em]">
                {deviceLabelOf(session.userAgent)}
              </span>
              <span className="text-fg-tertiary truncate text-[12.5px]/[18px]">
                Signed in <TimeAgo timestamp={session.createdAt} />
              </span>
            </div>
            {session.current ? (
              <Badge variant="secondary">This device</Badge>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                disabled={pending}
                onClick={() =>
                  run(
                    () => revokeSession({ data: { sessionId: session.id } }),
                    "Signed that session out",
                  )
                }
              >
                Sign out
              </Button>
            )}
          </TrayRow>
        ))}
        {hasOthers && (
          <TrayFooter>
            <Button
              variant="secondary"
              disabled={pending}
              onClick={() => run(() => revokeOtherSessions(), "Signed out everywhere else")}
            >
              Sign out everywhere else
            </Button>
          </TrayFooter>
        )}
      </TrayPanel>
    </Tray>
  );
}

function LinkErrorAlert({ code }: { code: string }) {
  return (
    <Alert variant="destructive">
      <AlertTitle>Couldn’t connect your account</AlertTitle>
      <AlertDescription>
        {/email/i.test(code)
          ? "That account uses a different email address than this account. Change your email here to match it, then connect again."
          : "The sign-in provider didn’t finish connecting. Try again in a moment."}
      </AlertDescription>
    </Alert>
  );
}

function AccountSettings() {
  const account = useStreamed(Route.useLoaderData());
  const { error } = Route.useSearch();

  return (
    <PageBody className="max-w-[720px]">
      {error && <LinkErrorAlert code={error} />}
      <ProfileCard account={account} />
      {account.passwordSignIn ? (
        <EmailCard key={account.email} account={account} />
      ) : (
        <EmailCodeCard key={account.email} account={account} />
      )}
      {account.passwordSignIn && (
        <PasswordCard key={String(account.hasPassword)} account={account} />
      )}
      {socialMethods.some(
        ({ provider }) => account[provider].available || account[provider].linked,
      ) && <SignInMethodsCard account={account} />}
      <SessionsCard account={account} />
    </PageBody>
  );
}

function AccountPending() {
  return (
    <PageBody className="max-w-[720px]">
      {[1, 2, 3].map((rows) => (
        <Tray key={rows}>
          <TrayHeader>
            <Skeleton className="size-[15px] rounded-[4px]" />
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-3 w-48 max-w-full" />
          </TrayHeader>
          <TrayPanel>
            {Array.from({ length: rows }, (_, row) => (
              <TrayRow key={row} className="flex-row items-center gap-4">
                <Skeleton className="my-1 h-3 w-28" />
                <Skeleton className="ml-auto h-8 w-64 max-w-[50%]" />
              </TrayRow>
            ))}
            <TrayFooter>
              <Skeleton className="h-8 w-20" />
            </TrayFooter>
          </TrayPanel>
        </Tray>
      ))}
    </PageBody>
  );
}
