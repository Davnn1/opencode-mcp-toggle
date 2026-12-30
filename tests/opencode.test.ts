import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  listFromInstance,
  mcpServersOf,
  normalizeV2Status,
  parsePortArg,
  postToggle,
  readConfigEnabledFlags,
  resolveInstancePassword,
  servicePasswordFor,
  serviceStateFile,
  writeConfigEnabled,
  type Instance,
} from "../server/opencode";
import { isServerEnabled } from "../shared/mcp";

function instance(port: number, password: string | null = "secret"): Instance {
  return {
    port,
    pid: null,
    password,
    agentId: null,
    cwd: null,
    ephemeral: true,
    version: null,
  };
}

interface Fake {
  port: number;
  requests: { method: string; url: string; authorization?: string }[];
  close: () => Promise<void>;
}

async function fakeServer(handler: (req: IncomingMessage, res: ServerResponse) => void): Promise<Fake> {
  const requests: Fake["requests"] = [];
  const server = createServer((req, res) => {
    requests.push({ method: req.method ?? "", url: req.url ?? "", authorization: req.headers.authorization });
    handler(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return {
    port,
    requests,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

test("parsePortArg handles ephemeral and explicit ports", () => {
  assert.equal(parsePortArg("opencode serve --hostname 127.0.0.1 --port 0"), 0);
  assert.equal(parsePortArg("opencode serve --port=40045"), 40045);
  assert.equal(parsePortArg("opencode serve"), null);
});

test("servicePasswordFor matches the shared service by pid or port", () => {
  const dir = mkdtempSync(join(tmpdir(), "opencode-service-"));
  const file = join(dir, "service.json");
  writeFileSync(file, JSON.stringify({ pid: 111, url: "http://127.0.0.1:49374", password: "shared" }));
  assert.equal(servicePasswordFor(111, 9999, { file }), "shared");
  assert.equal(servicePasswordFor(222, 49374, { file }), "shared");
  assert.equal(servicePasswordFor(333, 49375, { file }), null);
  assert.equal(servicePasswordFor(111, 49374, { file: join(dir, "missing.json") }), null);
});

test("servicePasswordFor ignores malformed registrations", () => {
  const dir = mkdtempSync(join(tmpdir(), "opencode-service-"));
  const file = join(dir, "service.json");
  writeFileSync(file, "{not json");
  assert.equal(servicePasswordFor(1, 2, { file }), null);
  writeFileSync(file, JSON.stringify({ pid: 1, password: "" }));
  assert.equal(servicePasswordFor(1, 2, { file }), null);
  writeFileSync(file, JSON.stringify({ pid: 1, url: "not a url", password: "p" }));
  assert.equal(servicePasswordFor(2, 2, { file }), null);
});

test("serviceStateFile follows XDG_STATE_HOME with the ~/.local/state fallback", () => {
  assert.equal(serviceStateFile({ XDG_STATE_HOME: "/tmp/state" }), "/tmp/state/opencode/service.json");
  assert.match(serviceStateFile({}), /\/\.local\/state\/opencode\/service\.json$/);
});

test("resolveInstancePassword prefers OPENCODE_PASSWORD and falls back to service.json", () => {
  const dir = mkdtempSync(join(tmpdir(), "opencode-service-"));
  const file = join(dir, "service.json");
  writeFileSync(file, JSON.stringify({ pid: 42, url: "http://127.0.0.1:5000", password: "shared" }));
  assert.equal(resolveInstancePassword(42, 5000, { OPENCODE_PASSWORD: "ephemeral" }, { file }), "ephemeral");
  assert.equal(resolveInstancePassword(42, 5000, {}, { file }), "shared");
  assert.equal(resolveInstancePassword(7, 6000, {}, { file }), null);
  assert.equal(resolveInstancePassword(7, 6000, {}), null);
});

test("normalizeV2Status unwraps the v2 status object", () => {
  assert.equal(normalizeV2Status({ status: "connected" }), "connected");
  assert.equal(normalizeV2Status({ status: "failed", error: "boom" }), "failed");
  assert.equal(normalizeV2Status("disabled"), "disabled");
  assert.equal(normalizeV2Status(undefined), "unknown");
});

test("listFromInstance: v2 endpoint shape and Basic auth", async () => {
  const fake = await fakeServer((req, res) => {
    if (req.method === "GET" && req.url?.startsWith("/api/mcp")) {
      return json(res, 200, {
        location: { directory: "/home/user/project" },
        data: [
          { name: "figma", status: { status: "connected" } },
          { name: "postman", status: { status: "failed", error: "boom" } },
          { name: "stitch", status: { status: "disabled" }, integrationID: "x" },
        ],
      });
    }
    res.writeHead(404);
    res.end();
  });
  try {
    const result = await listFromInstance(instance(fake.port), "/home/user/project");
    assert.equal(result?.version, "v2");
    assert.deepEqual(result?.servers.map((server) => [server.name, server.status]), [
      ["figma", "connected"],
      ["postman", "failed"],
      ["stitch", "disabled"],
    ]);
    const expected = `Basic ${Buffer.from("opencode:secret").toString("base64")}`;
    assert.equal(fake.requests[0].authorization, expected);
    assert.match(fake.requests[0].url, /location%5Bdirectory%5D=%2Fhome%2Fuser%2Fproject/);
    assert.doesNotMatch(fake.requests[0].url, /[?&]directory=/);
  } finally {
    await fake.close();
  }
});

test("listFromInstance: v2 nested location param is normalized or omitted", async () => {
  const fake = await fakeServer((req, res) => {
    if (req.method === "GET" && req.url?.startsWith("/api/mcp")) {
      return json(res, 200, { location: {}, data: [] });
    }
    res.writeHead(404);
    res.end();
  });
  try {
    await listFromInstance(instance(fake.port), "/home/user/project///");
    assert.match(fake.requests[0].url, /location%5Bdirectory%5D=%2Fhome%2Fuser%2Fproject$/);
    await listFromInstance(instance(fake.port));
    assert.equal(fake.requests[1].url, "/api/mcp");
  } finally {
    await fake.close();
  }
});

test("listFromInstance: falls back to the v1 flat map", async () => {
  const fake = await fakeServer((req, res) => {
    if (req.method === "GET" && req.url?.startsWith("/mcp")) {
      return json(res, 200, {
        figma: { status: "connected" },
        postman: { status: "disabled" },
      });
    }
    res.writeHead(404);
    res.end();
  });
  try {
    const instanceV1 = instance(fake.port, null);
    const result = await listFromInstance(instanceV1, "/home/user/project");
    assert.equal(result?.version, "v1");
    assert.deepEqual(result?.servers.map((server) => [server.name, server.status]), [
      ["figma", "connected"],
      ["postman", "disabled"],
    ]);
    assert.equal(fake.requests[0].authorization, undefined);
    assert.match(fake.requests[1].url, /^\/mcp\?directory=%2Fhome%2Fuser%2Fproject$/);
  } finally {
    await fake.close();
  }
});

test("postToggle hits the v2 experimental route with the action", async () => {
  const fake = await fakeServer((_req, res) => {
    res.writeHead(204);
    res.end();
  });
  try {
    const target = instance(fake.port);
    await postToggle(target, "v2", "/home/user/project", "figma", false);
    assert.equal(fake.requests[0].method, "POST");
    assert.match(
      fake.requests[0].url,
      /^\/api\/experimental\/mcp\/figma\/disconnect\?location%5Bdirectory%5D=%2Fhome%2Fuser%2Fproject$/,
    );
    assert.doesNotMatch(fake.requests[0].url, /[?&]directory=/);
  } finally {
    await fake.close();
  }
});

test("postToggle hits the v1 route with the action", async () => {
  const fake = await fakeServer((_req, res) => {
    res.writeHead(204);
    res.end();
  });
  try {
    await postToggle(instance(fake.port, null), "v1", undefined, "figma", true);
    assert.equal(fake.requests[0].url, "/mcp/figma/connect");
  } finally {
    await fake.close();
  }
});

test("postToggle waits past the status timeout for a slow connect", async () => {
  const fake = await fakeServer((_req, res) => {
    setTimeout(() => {
      res.writeHead(204);
      res.end();
    }, 2200);
  });
  try {
    const started = Date.now();
    await postToggle(instance(fake.port), "v2", "/home/user/project", "figma", true);
    assert.ok(Date.now() - started >= 2000, "connect should not abort at the 2s status timeout");
  } finally {
    await fake.close();
  }
});

test("mcpServersOf detects the v2 and v1 config shapes", () => {
  const v2 = mcpServersOf({ mcp: { servers: { figma: { disabled: true } } } });
  assert.equal(v2?.version, "v2");
  assert.deepEqual(Object.keys(v2?.servers ?? {}), ["figma"]);

  const v1 = mcpServersOf({ mcp: { figma: { enabled: false } } });
  assert.equal(v1?.version, "v1");
  assert.deepEqual(Object.keys(v1?.servers ?? {}), ["figma"]);

  assert.equal(mcpServersOf({}), null);
});

function withConfig(file: string, content: string): { path: string; restore: () => void } {
  const previous = process.env.XDG_CONFIG_HOME;
  const dir = mkdtempSync(join(tmpdir(), "mcp-config-"));
  mkdirSync(join(dir, "opencode"), { recursive: true });
  const path = join(dir, "opencode", file);
  writeFileSync(path, content);
  process.env.XDG_CONFIG_HOME = dir;
  return {
    path,
    restore: () => {
      if (previous === undefined) delete process.env.XDG_CONFIG_HOME;
      else process.env.XDG_CONFIG_HOME = previous;
    },
  };
}

test("config: v2 reads `disabled` as the inverse enabled flag", () => {
  const config = withConfig(
    "opencode.jsonc",
    `{
  // v2 shape
  "mcp": {
    "servers": {
      "figma": { "type": "local", "disabled": true },
      "stitch": { "type": "remote", "url": "https://example.test/mcp" }
    }
  }
}`,
  );
  try {
    const flags = readConfigEnabledFlags(undefined);
    assert.equal(flags.figma, false);
    assert.equal(flags.stitch, true); // absent `disabled` keeps the v2 default (enabled)
    assert.equal(Object.hasOwn(flags, "missing"), false);
  } finally {
    config.restore();
  }
});

test("config: v2 writes `disabled` without touching other fields", () => {
  const config = withConfig(
    "opencode.json",
    `{
  "mcp": {
    "servers": {
      "figma": { "type": "local", "command": ["npx", "figma"], "disabled": false }
    }
  }
}`,
  );
  try {
    writeConfigEnabled(undefined, "figma", false);
    const parsed = JSON.parse(readFileSync(config.path, "utf8"));
    assert.equal(parsed.mcp.servers.figma.disabled, true);
    assert.deepEqual(parsed.mcp.servers.figma.command, ["npx", "figma"]);
    assert.equal(readConfigEnabledFlags(undefined).figma, false);
  } finally {
    config.restore();
  }
});

test("config: v1 writes `enabled` under mcp directly", () => {
  const config = withConfig(
    "opencode.json",
    `{
  "mcp": {
    "figma": { "type": "local", "command": ["npx", "figma"], "enabled": false }
  }
}`,
  );
  try {
    writeConfigEnabled(undefined, "figma", true);
    const parsed = JSON.parse(readFileSync(config.path, "utf8"));
    assert.equal(parsed.mcp.figma.enabled, true);
    assert.equal(parsed.mcp.servers, undefined);
    assert.equal(readConfigEnabledFlags(undefined).figma, true);
  } finally {
    config.restore();
  }
});

test("config: unknown server is reported instead of silently written", () => {
  const config = withConfig("opencode.json", `{"mcp":{"servers":{"figma":{"disabled":true}}}}`);
  try {
    assert.throws(() => writeConfigEnabled(undefined, "postman", true), /not defined/);
  } finally {
    config.restore();
  }
});

test("isServerEnabled: only the disabled status means off", () => {
  for (const status of [
    "connected",
    "connecting",
    "pending",
    "starting",
    "failed",
    "needs_auth",
    "error",
  ]) {
    assert.equal(isServerEnabled({ status }), true, `${status} should read as enabled`);
  }
  assert.equal(isServerEnabled({ status: "disabled" }), false);
});
