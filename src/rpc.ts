export function percentEncode(value: string): string {
  return encodeURIComponent(value)
    .replace(/!/g, "%21")
    .replace(/'/g, "%27")
    .replace(/\(/g, "%28")
    .replace(/\)/g, "%29")
    .replace(/\*/g, "%2A");
}

export function canonicalQuery(params: Record<string, string>): string {
  return Object.keys(params)
    .sort()
    .map((key) => `${percentEncode(key)}=${percentEncode(params[key] ?? "")}`)
    .join("&");
}

export function buildStringToSign(method: string, canonical: string): string {
  return `${method}&${percentEncode("/")}&${percentEncode(canonical)}`;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export async function hmacSha1Base64(secret: string, content: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(`${secret}&`),
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(content));
  return bytesToBase64(new Uint8Array(signature));
}

export function redactSecrets(text: string): string {
  return text
    .replace(/(Signature|AccessKeyId|AccessKeySecret|SecurityToken|bot)[=:][^&\s]+/gi, "$1=[REDACTED]")
    .replace(/LTAI[a-zA-Z0-9]+/g, "[REDACTED]");
}

export class AliyunApiError extends Error {
  readonly retryable: boolean;

  constructor(message: string, retryable: boolean) {
    super(message);
    this.name = "AliyunApiError";
    this.retryable = retryable;
  }
}

export interface RpcOptions {
  ak: string;
  sk: string;
  domain: string;
  version: string;
  action: string;
  params?: Record<string, string | number | boolean | undefined>;
  retries?: number;
}

const RETRYABLE_CODES = new Set([
  "ServiceUnavailable",
  "InternalError",
  "InternalFailure",
  "UnknownError",
  "LastTokenProcessing",
  "Throttling",
  "Throttling.User",
  "Throttling.Api",
]);

function assertAliyunHost(domain: string): void {
  if (!/^[a-z0-9.-]+\.aliyuncs\.com$/i.test(domain)) {
    throw new AliyunApiError(`非法阿里云域名: ${domain}`, false);
  }
}

function isRetryableCode(code: string): boolean {
  return RETRYABLE_CODES.has(code) || code.startsWith("Throttling");
}

function utcTimestamp(date = new Date()): string {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

async function rpcOnce(options: RpcOptions): Promise<Record<string, unknown>> {
  assertAliyunHost(options.domain);
  const params: Record<string, string> = {
    Format: "JSON",
    Version: options.version,
    AccessKeyId: options.ak.trim(),
    SignatureMethod: "HMAC-SHA1",
    Timestamp: utcTimestamp(),
    SignatureVersion: "1.0",
    SignatureNonce: crypto.randomUUID(),
    Action: options.action,
  };
  for (const [key, value] of Object.entries(options.params ?? {})) {
    if (value === undefined || value === "") continue;
    params[key] = String(value);
  }
  const toSign = buildStringToSign("POST", canonicalQuery(params));
  params.Signature = await hmacSha1Base64(options.sk.trim(), toSign);

  let response: Response;
  try {
    response = await fetch(`https://${options.domain}/`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: canonicalQuery(params),
      signal: AbortSignal.timeout(20000),
    });
  } catch (error) {
    throw new AliyunApiError(redactSecrets(error instanceof Error ? error.message : String(error)), true);
  }

  const text = await response.text();
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new AliyunApiError(
      `非 JSON 响应 HTTP ${response.status}: ${redactSecrets(text).slice(0, 300)}`,
      response.status >= 500,
    );
  }

  const code = typeof data.Code === "string" ? data.Code : "";
  const message = typeof data.Message === "string" ? data.Message : "";
  const failed = data.Success === false || (code !== "" && !["200", "OK", "Success"].includes(code) && data.Success !== true);
  if (!response.ok || failed) {
    const retryable = response.status >= 500 || isRetryableCode(code);
    throw new AliyunApiError(redactSecrets(`${code || response.status}: ${message || text.slice(0, 300)}`), retryable);
  }
  return data;
}

export async function aliyunRpc(options: RpcOptions): Promise<Record<string, unknown>> {
  const retries = options.retries ?? 2;
  let lastError: unknown;
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      return await rpcOnce(options);
    } catch (error) {
      lastError = error;
      const retryable = error instanceof AliyunApiError ? error.retryable : true;
      if (!retryable || attempt >= retries) break;
      await new Promise((resolve) => setTimeout(resolve, 400 * attempt));
    }
  }
  throw lastError instanceof Error ? lastError : new AliyunApiError(redactSecrets(String(lastError)), false);
}
