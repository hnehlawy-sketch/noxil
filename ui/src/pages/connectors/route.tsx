import {
  INTERNAL_CONNECTORS_PATH_PARAM,
  connectorIdFromPath,
  restoreBridgedRouteLocation,
} from "../../app-route-paths.ts";
import { defineSolidPage } from "../../app-route-types.tsx";
import type { ApplicationContext } from "../../app/context.ts";

export type ConnectorsRouteData = { connectorId: string | null };

export const page = defineSolidPage<"connectors", ApplicationContext, ConnectorsRouteData>(
  "connectors",
  () => import("./connectors-page.tsx").then((module) => module.ConnectorsPage),
  {
    loaderDeps: (_context, location) => {
      const restored = restoreBridgedRouteLocation(location, INTERNAL_CONNECTORS_PATH_PARAM);
      return restored.pathname;
    },
    loader: (context, { location }) => {
      const restored = restoreBridgedRouteLocation(location, INTERNAL_CONNECTORS_PATH_PARAM);
      return { connectorId: connectorIdFromPath(restored.pathname, context.basePath) };
    },
  },
);
