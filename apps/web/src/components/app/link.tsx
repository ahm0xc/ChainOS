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

const PRELOAD_REACTIVATE_MS = 30_000;

type ForesightAnchorProps = ComponentPropsWithRef<"a"> & { prefetch?: boolean };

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
  ...props
}: ForesightAnchorProps) {
  const router = useRouter();
  const anchorRef = useRef<HTMLAnchorElement>(null);
  const registrationRef = useRef<ForesightRegistration | null>(null);

  useImperativeHandle(ref, () => anchorRef.current as HTMLAnchorElement);

  useEffect(() => {
    const element = anchorRef.current;
    if (!element || !prefetch || !isInternalHref(href)) return;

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

  function preloadIfForesightIdle() {
    if (!prefetch || !isInternalHref(href)) return;
    const status = registrationRef.current?.getSnapshot().status;
    if (status === "running" || status === "succeeded") return;
    void preloadHref(router, href);
  }

  function handleFocus(event: FocusEvent<HTMLAnchorElement>) {
    onFocus?.(event);
    preloadIfForesightIdle();
  }

  function handlePointerEnter(event: PointerEvent<HTMLAnchorElement>) {
    onPointerEnter?.(event);
    preloadIfForesightIdle();
  }

  return (
    <a
      ref={anchorRef}
      href={href}
      onFocus={handleFocus}
      onPointerEnter={handlePointerEnter}
      {...props}
    />
  );
}

const ForesightLink = createLink(ForesightAnchor);

export const Link: LinkComponent<typeof ForesightAnchor> = (props) => (
  <ForesightLink
    preload={false}
    {...props}
    {...{ prefetch: !props.reloadDocument && !props.target && props.prefetch !== false }}
  />
);
