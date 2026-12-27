import { createLink, useRouter, type LinkComponent } from "@tanstack/react-router";
import { ForesightManager, type ForesightRegistration } from "js.foresight";
import {
  useEffect,
  useImperativeHandle,
  useRef,
  type ComponentPropsWithRef,
  type FocusEvent,
  type PointerEvent,
} from "react";

import {
  PRELOAD_REACTIVATE_MS,
  createPreloadIntent,
  type PreloadIntent,
} from "~/lib/router/preload-intent";

type ForesightAnchorProps = ComponentPropsWithRef<"a"> & { prefetch?: boolean | "hover" };

function isInternalHref(href: string | undefined): href is string {
  return !!href && href.startsWith("/") && !href.startsWith("//");
}

function preloadHref(router: ReturnType<typeof useRouter>, href: string) {
  return router.preloadRoute({ href } as Parameters<typeof router.preloadRoute>[0]);
}

function ForesightAnchor({
  ref,
  prefetch = true,
  href,
  onFocus,
  onPointerEnter,
  onPointerLeave,
  onPointerDown,
  ...props
}: ForesightAnchorProps) {
  const router = useRouter();
  const anchorRef = useRef<HTMLAnchorElement>(null);
  const registrationRef = useRef<ForesightRegistration | null>(null);
  const intentRef = useRef<PreloadIntent | null>(null);

  useImperativeHandle(ref, () => anchorRef.current as HTMLAnchorElement);

  useEffect(() => {
    const element = anchorRef.current;
    if (!element || prefetch !== true || !isInternalHref(href)) return;

    const registration = ForesightManager.instance.register({
      element,
      name: href,
      reactivateAfter: PRELOAD_REACTIVATE_MS,
      callback: () => preloadHref(router, href),
    });
    registrationRef.current = registration;

    return () => {
      registration.unregister();
      registrationRef.current = null;
    };
  }, [router, prefetch, href]);

  useEffect(() => {
    if (prefetch !== "hover" || !isInternalHref(href)) return;

    const intent = createPreloadIntent({ preload: () => void preloadHref(router, href) });
    intentRef.current = intent;

    return () => {
      intent.dispose();
      intentRef.current = null;
    };
  }, [router, prefetch, href]);

  function preloadIfForesightIdle() {
    if (prefetch !== true || !isInternalHref(href)) return;
    const status = registrationRef.current?.getSnapshot().status;
    if (status === "running" || status === "succeeded") return;
    void preloadHref(router, href);
  }

  function handleFocus(event: FocusEvent<HTMLAnchorElement>) {
    onFocus?.(event);
    if (event.currentTarget.matches(":focus-visible")) intentRef.current?.focus();
    preloadIfForesightIdle();
  }

  function handlePointerEnter(event: PointerEvent<HTMLAnchorElement>) {
    onPointerEnter?.(event);
    intentRef.current?.pointerEnter();
    preloadIfForesightIdle();
  }

  function handlePointerLeave(event: PointerEvent<HTMLAnchorElement>) {
    onPointerLeave?.(event);
    intentRef.current?.pointerLeave();
  }

  function handlePointerDown(event: PointerEvent<HTMLAnchorElement>) {
    onPointerDown?.(event);
    if (event.pointerType === "touch") intentRef.current?.touchStart();
  }

  return (
    <a
      ref={anchorRef}
      href={href}
      onFocus={handleFocus}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
      onPointerDown={handlePointerDown}
      {...props}
    />
  );
}

const ForesightLink = createLink(ForesightAnchor);

function prefetchMode(props: {
  reloadDocument?: boolean;
  target?: string;
  prefetch?: boolean | "hover";
}) {
  if (props.reloadDocument || props.target || props.prefetch === false) return false;
  return props.prefetch === "hover" ? "hover" : true;
}

export const Link: LinkComponent<typeof ForesightAnchor> = (props) => (
  <ForesightLink preload={false} {...props} {...{ prefetch: prefetchMode(props) }} />
);
