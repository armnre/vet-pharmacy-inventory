// <stdin>
import { __wrapSdkCall, initRuntime } from "./__zite-runtime__.js";

// ../../node_modules/zitejs/dist/esm/internal/sdkCall.js
var SDK_NOT_INITIALIZED_MESSAGE = "Zite SDK runtime not initialized. Endpoints must run inside the Zite worker.";
function getSdkCall() {
  const fn = globalThis.__wrapSdkCall;
  if (!fn) {
    throw new Error(SDK_NOT_INITIALIZED_MESSAGE);
  }
  return fn;
}

// ../../node_modules/zitejs/dist/esm/internal/reservedIds.js
var RESERVED_INTEGRATION_IDS = {
  connections: "__connections__",
  meta: "__meta__",
  pdf: "__pdf__",
  schedules: "__schedules__"
};

// ../../node_modules/zitejs/dist/esm/integrations/client.js
var INTEGRATIONS_SDK_INTEGRATION_ID = RESERVED_INTEGRATION_IDS.connections;
var INTEGRATIONS_CLASS_NAME = "Connections";
function createIntegrationsClient() {
  return {
    get(name) {
      return getSdkCall()(INTEGRATIONS_SDK_INTEGRATION_ID, INTEGRATIONS_CLASS_NAME, "get", { name });
    }
  };
}

// .zite/integrations/index.ts
var integrations = createIntegrationsClient();

// <stdin>
import fs from "node:fs";
import path from "node:path";
globalThis.__wrapSdkCall = __wrapSdkCall;
initRuntime();
async function execute() {
  const { accessToken } = await integrations.get("github");
  const R = "https://api.github.com/repos/armnre/vet-pharmacy-inventory";
  const H = { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json", Accept: "application/vnd.github+json" };
  const gh = async (u, m = "GET", b) => {
    const r = await fetch(R + u, { method: m, headers: H, body: b ? JSON.stringify(b) : void 0 });
    const t2 = await r.text();
    if (!r.ok) throw new Error(m + " " + u + " " + r.status + " " + t2.slice(0, 300));
    return t2 ? JSON.parse(t2) : {};
  };
  const root = process.cwd();
  const skip = /* @__PURE__ */ new Set(["node_modules", ".zite", "dist", ".git", ".output", ".tanstack"]);
  const files = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (skip.has(e.name)) continue;
      const p = path.join(d, e.name);
      e.isDirectory() ? walk(p) : files.push(p);
    }
  };
  walk(root);
  const main = await gh("/git/ref/heads/main");
  const base = main.object.sha;
  const tree = [];
  for (const f of files) {
    const content = fs.readFileSync(f).toString("base64");
    const blob = await gh("/git/blobs", "POST", { content, encoding: "base64" });
    tree.push({ path: path.relative(root, f).split(path.sep).join("/"), mode: "100644", type: "blob", sha: blob.sha });
  }
  const t = await gh("/git/trees", "POST", { tree });
  const c = await gh("/git/commits", "POST", { message: "feat: roles, manufacturers, usage flow with video, QR reprint, archive, locations guide", tree: t.sha, parents: [base] });
  const branch = "feature/roles-usage-manufacturer-archive";
  try {
    await gh("/git/refs", "POST", { ref: "refs/heads/" + branch, sha: c.sha });
  } catch {
    await gh("/git/refs/heads/" + branch, "PATCH", { sha: c.sha, force: true });
  }
  let pr;
  try {
    pr = await gh("/pulls", "POST", { title: "\u0646\u0642\u0634\u200C\u0647\u0627\u06CC \u067E\u0648\u06CC\u0627\u060C \u0634\u0631\u06A9\u062A \u0633\u0627\u0632\u0646\u062F\u0647\u060C \u0641\u0644\u0648 \u0645\u0635\u0631\u0641 \u0628\u0627 \u0641\u06CC\u0644\u0645\u060C \u0686\u0627\u067E \u0645\u062C\u062F\u062F QR\u060C \u0622\u0631\u0634\u06CC\u0648", head: branch, base: "main", body: "migration 011 + UI \u0648 \u0633\u0631\u0648\u0631. typecheck \u0633\u0628\u0632." });
  } catch (e) {
    pr = { error: String(e.message).slice(0, 200) };
  }
  return { files: files.length, root, commit: c.sha, pr: pr.html_url ?? pr };
}
export {
  execute
};

globalThis.__endpoint = { execute };
