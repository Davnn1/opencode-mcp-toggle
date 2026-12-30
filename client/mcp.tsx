import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import {
  useAgent,
  useRpc,
  type PluginComposerPillItemProps,
  type PluginComposerPillPopoverProps,
  type PluginIconProps,
} from "@getpaseo/plugin/client";
import { ComposerPill, ScrollView } from "@getpaseo/plugin/client/ui";
import { isServerEnabled, listMcp, setMcp, type McpServer } from "../shared/mcp";

const POLL_MS = 5000;
const MONO = Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" });

type Theme = PluginComposerPillPopoverProps["theme"];
type Colors = Theme["colors"];

function isOpenCodeProvider(provider: string | null | undefined): boolean {
  return Boolean(provider && provider.toLowerCase().includes("opencode"));
}

function useServerList(agentId: string, enabled = true) {
  const rpcList = useRpc(listMcp);
  return useQuery({
    queryKey: ["opencode-mcp-toggle", "list", agentId],
    queryFn: () => rpcList({ agentId }),
    enabled: enabled && Boolean(agentId),
    refetchInterval: POLL_MS,
    retry: false,
  });
}

const STATUS_LABELS: Record<string, string> = {
  connecting: "connecting",
  pending: "pending",
  starting: "starting",
  reconnecting: "reconnecting",
  needs_auth: "needs auth",
  failed: "failed",
  error: "error",
};

function statusLabel(status: string): string | null {
  if (status === "connected" || status === "disabled" || status === "unknown") return null;
  return STATUS_LABELS[status] ?? status.replace(/_/g, " ");
}

function statusColor(status: string, colors: Colors): string {
  switch (status) {
    case "connected":
      return colors.statusSuccess;
    case "connecting":
    case "pending":
    case "starting":
    case "reconnecting":
    case "needs_auth":
      return colors.statusWarning;
    case "failed":
    case "error":
      return colors.statusDanger;
    default:
      return colors.foregroundMuted;
  }
}

function fontSizes(theme: Theme) {
  return {
    sm: theme.fontSize?.sm ?? 11,
    base: theme.fontSize?.base ?? 13,
    code: theme.fontSize?.code ?? 12,
  };
}

function ToggleSwitch({
  value,
  disabled,
  label,
  onChange,
  activeColor,
  trackOffColor,
  knobColor,
}: {
  value: boolean;
  disabled?: boolean;
  label: string;
  onChange: (next: boolean) => void;
  activeColor: string;
  trackOffColor: string;
  knobColor: string;
}) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value, disabled: Boolean(disabled) }}
      disabled={disabled}
      hitSlop={6}
      onPress={() => onChange(!value)}
      style={{
        width: 34,
        height: 20,
        borderRadius: 10,
        backgroundColor: value ? activeColor : trackOffColor,
        justifyContent: "center",
        paddingHorizontal: 3,
        alignItems: value ? "flex-end" : "flex-start",
        opacity: disabled ? 0.4 : 1,
      }}
    >
      <View
        style={{
          width: 14,
          height: 14,
          borderRadius: 7,
          backgroundColor: knobColor,
        }}
      />
    </Pressable>
  );
}

function ServerRow({
  server,
  agentId,
  saveToConfig,
  theme,
  onToggled,
}: {
  server: McpServer;
  agentId: string;
  saveToConfig: boolean;
  theme: Theme;
  onToggled: () => void;
}) {
  const rpcSet = useRpc(setMcp);
  const mutation = useMutation({
    mutationFn: (input: { enable: boolean; persist: boolean; runtime: boolean }) =>
      rpcSet({ agentId, name: server.name, ...input }),
    onSuccess: onToggled,
  });
  const colors = theme.colors;
  const font = fontSizes(theme);
  const enabled = isServerEnabled(server);
  const isSessionOverride =
    server.configEnabled !== null && enabled !== server.configEnabled;
  const label = statusLabel(server.status);

  return (
    <View style={{ gap: 2 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingVertical: 10,
          paddingHorizontal: 12,
          gap: 8,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1, minWidth: 0 }}>
          <View
            style={{
              width: 7,
              height: 7,
              borderRadius: 3.5,
              backgroundColor: statusColor(server.status, colors),
            }}
          />
          <Text
            numberOfLines={1}
            style={{
              flexShrink: 1,
              color: enabled ? colors.foreground : colors.foregroundMuted,
              fontSize: font.code,
              fontWeight: enabled ? "600" : "400",
              fontFamily: MONO,
            }}
          >
            {server.name}
          </Text>

          {isSessionOverride ? (
            <View
              style={{
                backgroundColor: colors.surface2,
                paddingHorizontal: 5,
                paddingVertical: 1,
                borderRadius: 4,
              }}
            >
              <Text style={{ color: colors.foregroundMuted, fontSize: font.sm }}>
                runtime only
              </Text>
            </View>
          ) : null}

          {label ? (
            <Text style={{ color: statusColor(server.status, colors), fontSize: font.sm }}>
              {label}
            </Text>
          ) : null}
        </View>

        <ToggleSwitch
          value={enabled}
          disabled={mutation.isPending}
          label={`${enabled ? "Disable" : "Enable"} ${server.name}`}
          onChange={(next) =>
            mutation.mutate({ enable: next, persist: saveToConfig, runtime: true })
          }
          activeColor={colors.accent}
          trackOffColor={colors.surface2}
          knobColor={colors.foreground}
        />
      </View>

      {mutation.isError ? (
        <Text
          style={{
            color: colors.statusDanger,
            fontSize: font.sm,
            paddingHorizontal: 12,
            paddingBottom: 6,
          }}
          numberOfLines={2}
        >
          {mutation.error instanceof Error ? mutation.error.message : "Action failed"}
        </Text>
      ) : server.error ? (
        <Text
          style={{
            color: colors.statusDanger,
            fontSize: font.sm,
            paddingHorizontal: 12,
            paddingBottom: 6,
          }}
          numberOfLines={2}
        >
          {server.error}
        </Text>
      ) : null}
    </View>
  );
}

function InfoCard({
  title,
  body,
  tone,
  theme,
}: {
  title: string;
  body: string;
  tone: "muted" | "danger";
  theme: Theme;
}) {
  const colors = theme.colors;
  const font = fontSizes(theme);
  return (
    <View
      style={{
        padding: 14,
        borderRadius: 8,
        backgroundColor: colors.surface1,
        borderWidth: 1,
        borderColor: colors.border,
        alignItems: "center",
        gap: 4,
      }}
    >
      <Text
        style={{
          color: tone === "danger" ? colors.statusDanger : colors.foreground,
          fontSize: font.base,
          fontWeight: "500",
          textAlign: "center",
        }}
      >
        {title}
      </Text>
      <Text
        style={{
          color: colors.foregroundMuted,
          fontSize: font.sm,
          textAlign: "center",
        }}
      >
        {body}
      </Text>
    </View>
  );
}

export function McpTogglePopover({
  theme,
  layout,
  agentId,
}: PluginComposerPillPopoverProps) {
  const [saveToConfig, setSaveToConfig] = useState(true);
  const queryClient = useQueryClient();
  const list = useServerList(agentId);
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["opencode-mcp-toggle", "list"] });
  };

  const colors = theme.colors;
  const font = fontSizes(theme);
  const servers = list.data?.servers ?? [];
  const enabledCount = servers.filter(isServerEnabled).length;
  const port = list.data?.port ?? null;

  return (
    <View
      style={{
        width: layout.compact ? undefined : 320,
        alignSelf: layout.compact ? "stretch" : undefined,
        paddingHorizontal: 14,
        paddingVertical: 12,
        gap: 10,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          justifyContent: "space-between",
          alignItems: "center",
          paddingHorizontal: 2,
          gap: 8,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          {!layout.compact ? (
            <Text style={{ color: colors.foreground, fontSize: font.base, fontWeight: "600" }}>
              MCP Servers
            </Text>
          ) : null}
          <View
            style={{
              backgroundColor: colors.surface2,
              paddingHorizontal: 6,
              paddingVertical: 1,
              borderRadius: 10,
            }}
          >
            <Text
              style={{
                color: enabledCount > 0 ? colors.accent : colors.foregroundMuted,
                fontSize: font.sm,
                fontVariant: ["tabular-nums"],
              }}
            >
              {`${enabledCount}/${servers.length}`}
            </Text>
          </View>
        </View>

        <Pressable
          accessibilityRole="switch"
          accessibilityLabel="Save as default"
          accessibilityState={{ checked: saveToConfig }}
          hitSlop={8}
          onPress={() => setSaveToConfig(!saveToConfig)}
          style={{ flexDirection: "row", alignItems: "center", gap: 5, paddingVertical: 2, paddingHorizontal: 2 }}
        >
          <View
            style={{
              width: 14,
              height: 14,
              borderRadius: 3,
              borderWidth: 1.5,
              borderColor: saveToConfig ? colors.accent : colors.foregroundMuted,
              backgroundColor: saveToConfig ? colors.accent : "transparent",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {saveToConfig ? (
              <Text style={{ color: colors.accentForeground, fontSize: 9, fontWeight: "700", lineHeight: 12 }}>
                ✓
              </Text>
            ) : null}
          </View>
          <Text style={{ color: saveToConfig ? colors.foreground : colors.foregroundMuted, fontSize: font.sm }}>
            Save as default
          </Text>
        </Pressable>
      </View>

      {list.isLoading ? (
        <View style={{ paddingVertical: 16, alignItems: "center" }}>
          <Text style={{ color: colors.foregroundMuted, fontSize: font.sm }}>
            Loading MCP servers…
          </Text>
        </View>
      ) : list.isError ? (
        <InfoCard
          title="Failed to load MCP servers"
          body={list.error instanceof Error ? list.error.message : "Unknown error"}
          tone="danger"
          theme={theme}
        />
      ) : servers.length === 0 ? (
        port === null ? (
          <InfoCard
            title="OpenCode server not running"
            body="Start or interact with an OpenCode agent to manage MCP tools."
            tone="muted"
            theme={theme}
          />
        ) : (
          <InfoCard
            title="No MCP servers configured"
            body="Add MCP server entries to your opencode.json."
            tone="muted"
            theme={theme}
          />
        )
      ) : (
        <View
          style={{
            borderRadius: 10,
            backgroundColor: colors.surface1,
            borderWidth: 1,
            borderColor: colors.border,
            overflow: "hidden",
          }}
        >
          <ScrollView
            style={{ maxHeight: 320 }}
            showsVerticalScrollIndicator={false}
          >
            {servers.map((server, index) => (
              <View key={server.name}>
                {index > 0 ? (
                  <View style={{ height: 1, backgroundColor: colors.border, opacity: 0.5 }} />
                ) : null}
                <ServerRow
                  server={server}
                  agentId={agentId}
                  saveToConfig={saveToConfig}
                  theme={theme}
                  onToggled={invalidate}
                />
              </View>
            ))}
          </ScrollView>
        </View>
      )}
    </View>
  );
}

export function McpPillItem({ agentId, theme, openPopover }: PluginComposerPillItemProps) {
  const provider = useAgent(agentId, (agent) => agent.provider);
  const isOpenCode = isOpenCodeProvider(provider);
  const list = useServerList(agentId, isOpenCode);
  const servers = list.data?.servers ?? [];
  const enabledCount = servers.filter(isServerEnabled).length;
  const live = servers.some(
    (server) => server.status === "connected" || server.status === "connecting",
  );
  const dotColor = live ? theme.colors.statusSuccess : theme.colors.foregroundMuted;

  const icon = useMemo(() => {
    function StatusDot({ size }: PluginIconProps) {
      const dot = Math.max(6, Math.round(size * 0.55));
      return (
        <View
          style={{ width: dot, height: dot, borderRadius: dot / 2, backgroundColor: dotColor }}
        />
      );
    }
    return StatusDot;
  }, [dotColor]);

  if (!isOpenCode) return null;

  return (
    <ComposerPill
      icon={icon}
      label="MCP"
      title={
        servers.length > 0
          ? `MCP Servers · ${enabledCount}/${servers.length} enabled`
          : "MCP Servers"
      }
      onPress={() => openPopover(McpTogglePopover)}
    />
  );
}
