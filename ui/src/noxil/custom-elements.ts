import type { HTMLAttributes } from "@solidjs/web";

declare module "@solidjs/web" {
  namespace JSX {
    interface IntrinsicElements {
      "noxil-engine-page": HTMLAttributes<HTMLElement>;
      "noxil-metering-page": HTMLAttributes<HTMLElement>;
      "noxil-model-store-page": HTMLAttributes<HTMLElement>;
    }
  }
}
