import { definePage } from "@openclaw/uirouter";
import { routePageSpec } from "../../app-route-paths.ts";
import type { SolidRouteProps } from "../../app-route-types.tsx";
import { ShellLayoutBoundary } from "../../app/shell-layout-traits-solid.tsx";

export const page = definePage({
  ...routePageSpec("workspace"),
  loader: () => null,
  component: () =>
    import("./workspace-page.tsx").then((module) => ({
      renderSolid: (_props: SolidRouteProps<null>) => (
        <ShellLayoutBoundary traits={{ workspacePage: true }}>
          <module.WorkspacePage />
        </ShellLayoutBoundary>
      ),
    })),
});
