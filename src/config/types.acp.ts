import type { AcpSessionUpdateTag } from "@noxil/acp-core/runtime/types";
import type { z } from "zod";
import type { NoxilSchemaShape } from "./zod-schema.root-shape.js";

type SchemaAcpConfig = NonNullable<z.input<typeof NoxilSchemaShape.acp>>;

export type AcpStreamConfig = Omit<NonNullable<SchemaAcpConfig["stream"]>, "tagVisibility"> & {
  tagVisibility?: Partial<Record<AcpSessionUpdateTag, boolean>>;
};
export type AcpConfig = Omit<SchemaAcpConfig, "stream"> & { stream?: AcpStreamConfig };
