// Words for the connection tree's own terms. Literal selectors, so the extractor sees every key.
import type { TFunction } from "i18next";
import type { LineMethod } from "@/gen/api";

export function methodLabel(t: TFunction<"network">, method: LineMethod): string {
  switch (method) {
    case "tcp":
      return t(($) => $.method.tcp);
    case "command":
      return t(($) => $.method.command);
    case "systemProxy":
      return t(($) => $.method.systemProxy);
    case "connect":
      return t(($) => $.method.connect);
    case "sshChannel":
      return t(($) => $.method.sshChannel);
    case "sshCommand":
      return t(($) => $.method.sshCommand);
  }
}
