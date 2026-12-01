import "@solidjs/web";

// The remaining custom elements own their children and behavior during the page cutover.
declare module "@solidjs/web" {
  namespace JSX {
    interface IntrinsicElements {
      "noxil-plugin-manager": HTMLAttributes<HTMLElement>;
      "noxil-plugin-catalog-skeleton": HTMLAttributes<HTMLElement>;
      "noxil-plugin-settings-editor": HTMLAttributes<HTMLElement>;
      "noxil-plugin-credential-editor": HTMLAttributes<HTMLElement>;
    }
  }
}
