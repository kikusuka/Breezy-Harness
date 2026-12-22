import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { createServer } from "node:http";

const executable = process.argv[2];
if (!executable) {
  process.stderr.write("Usage: node mcp-smoke.mjs <obscura-executable>\n");
  process.exit(2);
}

const child = spawn(executable, ["mcp", "--slim"], {
  stdio: ["pipe", "pipe", "pipe"],
  windowsHide: true,
});
const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
const pending = new Map();
let nextId = 1;
let stderr = "";

child.stderr.setEncoding("utf8");
child.stderr.on("data", (chunk) => { stderr = (stderr + chunk).slice(-8000); });
child.once("error", (error) => {
  for (const waiter of pending.values()) waiter.reject(error);
  pending.clear();
});
child.once("exit", (code, signal) => {
  const error = new Error("Obscura exited before replying (code=" + code + ", signal=" + signal + "). " + stderr);
  for (const waiter of pending.values()) waiter.reject(error);
  pending.clear();
});

lines.on("line", (line) => {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    const error = new Error("Obscura wrote non-JSON data to stdout: " + line.slice(0, 300));
    for (const waiter of pending.values()) waiter.reject(error);
    pending.clear();
    return;
  }
  if (message.id === undefined || message.id === null) return;
  const waiter = pending.get(String(message.id));
  if (!waiter) return;
  pending.delete(String(message.id));
  clearTimeout(waiter.timer);
  if (message.error) waiter.reject(new Error("MCP error " + message.error.code + ": " + message.error.message));
  else waiter.resolve(message);
});

function rpc(method, params = {}) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(String(id));
      reject(new Error("Timed out waiting for MCP method " + method + ". " + stderr));
    }, 20_000);
    pending.set(String(id), { resolve, reject, timer });
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  });
}

function textContent(result) {
  return (result?.content ?? [])
    .filter((item) => item.type === "text" && typeof item.text === "string")
    .map((item) => item.text)
    .join("\n");
}

try {
  const initialized = await rpc("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "breezy-harness-obscura-spike", version: "0.1.0" },
  });
  if (!initialized.result?.serverInfo?.name) {
    throw new Error("MCP initialize did not return serverInfo.");
  }
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");

  const listing = await rpc("tools/list");
  const tools = listing.result?.tools ?? [];
  const names = new Set(tools.map((tool) => tool.name));
  for (const required of ["browser_navigate", "browser_snapshot", "browser_click", "browser_fill", "browser_screenshot"]) {
    if (!names.has(required)) throw new Error("Missing expected Obscura MCP tool: " + required);
  }

  const html = "<!doctype html><html><head><title>Breezy Obscura Smoke</title></head><body><input id='name'><button id='go' onclick=\"document.querySelector('#proof').textContent='Hello '+document.querySelector('#name').value\">Go</button><main id='proof'>Obscura MCP browser is alive</main></body></html>";
  const url = "data:text/html," + encodeURIComponent(html);
  const navigation = await rpc("tools/call", {
    name: "browser_navigate",
    arguments: { url },
  });
  if (navigation.result?.isError) {
    throw new Error("browser_navigate failed: " + textContent(navigation.result));
  }

  const fill = await rpc("tools/call", {
    name: "browser_fill",
    arguments: { selector: "#name", value: "Breezy" },
  });
  if (fill.result?.isError) {
    throw new Error("browser_fill failed: " + textContent(fill.result));
  }

  const click = await rpc("tools/call", {
    name: "browser_click",
    arguments: { selector: "#go" },
  });
  if (click.result?.isError) {
    throw new Error("browser_click failed: " + textContent(click.result));
  }

  const snapshot = await rpc("tools/call", {
    name: "browser_snapshot",
    arguments: {},
  });
  if (snapshot.result?.isError) {
    throw new Error("browser_snapshot failed: " + textContent(snapshot.result));
  }
  const snapshotText = textContent(snapshot.result);
  if (!snapshotText.includes("Breezy Obscura Smoke") || !snapshotText.includes("Hello Breezy")) {
    throw new Error("Snapshot did not contain expected page content: " + snapshotText);
  }

  const localServerHits = { count: 0 };
  const localServer = createServer((_request, response) => {
    localServerHits.count += 1;
    response.end("private service must not be reached");
  });
  await new Promise((resolve, reject) => {
    localServer.once("error", reject);
    localServer.listen(0, "127.0.0.1", resolve);
  });
  try {
    const address = localServer.address();
    const denied = await rpc("tools/call", {
      name: "browser_navigate",
      arguments: { url: "http://127.0.0.1:" + address.port + "/private" },
    });
    if (!denied.result?.isError) {
      throw new Error("Obscura did not block navigation to a loopback address.");
    }
    if (localServerHits.count !== 0) {
      throw new Error("Obscura reached a loopback service despite the default SSRF policy.");
    }
  } finally {
    await new Promise((resolve) => localServer.close(resolve));
  }

  const screenshot = await rpc("tools/call", {
    name: "browser_screenshot",
    arguments: {},
  });
  if (screenshot.result?.isError) {
    throw new Error("browser_screenshot failed: " + textContent(screenshot.result));
  }
  const image = (screenshot.result?.content ?? []).find((item) => item.type === "image" && item.mimeType === "image/png");
  if (!image?.data || !Buffer.from(image.data, "base64").subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    throw new Error("browser_screenshot did not return a valid PNG image.");
  }

  process.stdout.write(JSON.stringify({
    status: "passed",
    server: initialized.result.serverInfo,
    protocolVersion: initialized.result.protocolVersion,
    toolCount: tools.length,
    requiredTools: ["browser_navigate", "browser_snapshot", "browser_click", "browser_fill", "browser_screenshot"],
    fillAndClickVerified: true,
    screenshotVerified: true,
    loopbackNavigationBlocked: true,
    snapshotContainsExpectedContent: true,
  }, null, 2) + "\n");
} catch (error) {
  process.stderr.write("Obscura MCP smoke test failed: " + error.message + "\n");
  process.exitCode = 1;
} finally {
  child.stdin.end();
  child.kill();
  lines.close();
}
