import type { PluginClientContext } from "@getpaseo/plugin/client";
import { McpPillItem } from "./client/mcp";

export default function contribute(client: PluginClientContext) {
  return client.addComposerPillItem({
    id: "mcp-toggle",
    title: "MCP Servers",
    Component: McpPillItem,
  });
}
