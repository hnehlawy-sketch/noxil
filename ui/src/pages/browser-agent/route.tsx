import { definePage } from "@openclaw/uirouter";
import { routePageSpec } from "../../app-route-paths.ts";
import type { SolidRouteProps } from "../../app-route-types.tsx";

export const page = definePage({
  ...routePageSpec("browser-agent"),
  loader: () => null,
  component: () =>
    import("./browser-agent-page.tsx").then((module) => ({
      renderSolid: (_props: SolidRouteProps<null>) => <module.BrowserAgentPage />,
    })),
});
