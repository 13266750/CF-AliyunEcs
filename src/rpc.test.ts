import assert from "node:assert/strict";
import test from "node:test";
import { buildStringToSign, canonicalQuery, hmacSha1Base64 } from "./rpc.ts";

test("阿里云 RPC 签名与官方示例一致", async () => {
  const canonical = canonicalQuery({
    AccessKeyId: "testid",
    Action: "DescribeRegions",
    Format: "XML",
    SignatureMethod: "HMAC-SHA1",
    SignatureNonce: "3ee8c1b8-83d3-44af-a94f-4e0ad82fd6cf",
    SignatureVersion: "1.0",
    Timestamp: "2016-02-23T12:46:24Z",
    Version: "2014-05-26",
  });
  const toSign = buildStringToSign("GET", canonical);
  assert.equal(
    toSign,
    "GET&%2F&AccessKeyId%3Dtestid%26Action%3DDescribeRegions%26Format%3DXML%26SignatureMethod%3DHMAC-SHA1%26SignatureNonce%3D3ee8c1b8-83d3-44af-a94f-4e0ad82fd6cf%26SignatureVersion%3D1.0%26Timestamp%3D2016-02-23T12%253A46%253A24Z%26Version%3D2014-05-26",
  );
  assert.equal(await hmacSha1Base64("testsecret", toSign), "OLeaidS1JvxuMvnyHOwuJ+uX5qY=");
});
