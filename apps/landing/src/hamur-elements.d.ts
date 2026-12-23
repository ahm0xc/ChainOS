import type { HTMLAttributes } from "react";

declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "hamur-partial": HTMLAttributes<HTMLElement> & { name: string };
    }
  }
}
