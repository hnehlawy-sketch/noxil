import "@solidjs/web";

declare module "@solidjs/web" {
  namespace JSX {
    interface IntrinsicElements {
      "noxil-modal-actions": HTMLAttributes<HTMLElement>;
      "workboard-inline-text": HTMLAttributes<HTMLElement>;
      "noxil-workboard-session-status": HTMLAttributes<HTMLElement>;
      "noxil-workboard-toast": HTMLAttributes<HTMLElement>;
    }
  }
}
