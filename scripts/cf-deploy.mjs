import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const CONFIG_PATH = "wrangler.toml";
const NAMESPACE_TITLE = "cf-aliyunecs-CONFIG";
const PLACEHOLDER = "00000000000000000000000000000000";

function fail(message) {
  console.error(message);
  process.exit(1);
}

function readNamespaceId(source) {
  const match = source.match(/^id = "([0-9a-fA-F]+)"$/m);
  if (!match) fail("wrangler.toml 里没有找到 KV id。");
  return match[1];
}

async function cloudflare(path, options = {}) {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!token || !accountId) {
    fail("没有 CLOUDFLARE_API_TOKEN 或 CLOUDFLARE_ACCOUNT_ID，无法创建 KV。Cloudflare 的 Git 构建会自动提供这两个值。");
  }
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}${path}`, {
    method: options.method || "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const payload = await response.json().catch(() => ({}));
  if (!payload.success) {
    const message = Array.isArray(payload.errors)
      ? payload.errors.map((item) => item.message).filter(Boolean).join("；")
      : `HTTP ${response.status}`;
    fail(`Cloudflare API 失败：${message}`);
  }
  return payload;
}

async function resolveNamespaceId() {
  let page = 1;
  for (;;) {
    const payload = await cloudflare(`/storage/kv/namespaces?per_page=100&page=${page}`);
    const found = payload.result.find((item) => item.title === NAMESPACE_TITLE);
    if (found) {
      console.log(`使用已有 KV ${NAMESPACE_TITLE}`);
      return found.id;
    }
    const totalPages = payload.result_info?.total_pages ?? 1;
    if (page >= totalPages) break;
    page += 1;
  }
  const created = await cloudflare("/storage/kv/namespaces", {
    method: "POST",
    body: { title: NAMESPACE_TITLE },
  });
  console.log(`已创建 KV ${NAMESPACE_TITLE}`);
  return created.result.id;
}

function runDeploy() {
  const command = process.platform === "win32" ? "npx.cmd" : "npx";
  const result = spawnSync(command, ["wrangler", "deploy"], { stdio: "inherit" });
  if (result.error) fail(result.error.message);
  return result.status ?? 1;
}

const original = readFileSync(CONFIG_PATH, "utf8");
const currentId = readNamespaceId(original);
if (currentId !== PLACEHOLDER) {
  process.exit(runDeploy());
}

const namespaceId = await resolveNamespaceId();
writeFileSync(CONFIG_PATH, original.replace(`id = "${PLACEHOLDER}"`, `id = "${namespaceId}"`));
let status = 1;
try {
  status = runDeploy();
} finally {
  writeFileSync(CONFIG_PATH, original);
}
process.exit(status);
