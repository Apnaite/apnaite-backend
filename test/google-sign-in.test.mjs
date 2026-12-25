import assert from "node:assert/strict";
import test from "node:test";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";

const clientId = "test.apps.googleusercontent.com";
process.env.GOOGLE_CLIENT_ID = clientId;
const { GoogleVerifier } = await import("../dist/auth/google-verifier.js");

const { publicKey, privateKey } = await generateKeyPair("RS256");
const other = await generateKeyPair("RS256");
const verifier = new GoogleVerifier();
verifier.keys = createLocalJWKSet({
  keys: [{ ...(await exportJWK(publicKey)), kid: "key", alg: "RS256", use: "sig" }],
});

const claims = { email: "ira@example.com", email_verified: true, name: "  Ira   Sharma " };
const token = (change = {}, key = privateKey, kid = "key") =>
  new SignJWT({
    iss: "https://accounts.google.com", aud: clientId, sub: "1234567890",
    exp: Math.floor(Date.now() / 1000) + 3600, ...claims, ...change,
  }).setProtectedHeader({ alg: "RS256", kid }).sign(key);

test("a valid Google token gives the account", async () => {
  assert.deepEqual(await verifier.verify(await token()), {
    subject: "1234567890", email: "ira@example.com", name: "Ira Sharma",
  });
  const { email, name } = await verifier.verify(await token({ email_verified: false, name: undefined }));
  assert.equal(email, null); // an unverified address is not kept
  assert.equal(name, null);
});

test("tokens that are not Google's, not ours, expired or malformed are refused", async () => {
  const unsigned = [{ alg: "none" }, { sub: "1", aud: clientId, iss: "accounts.google.com", exp: 9e9 }]
    .map((part) => Buffer.from(JSON.stringify(part)).toString("base64url")).join(".") + ".";
  const bad = {
    "wrong key": await token({}, other.privateKey),
    "unknown key id": await token({}, other.privateKey, "other"),
    "another site's token": await token({ aud: "other.apps.googleusercontent.com" }),
    "another issuer": await token({ iss: "https://evil.example" }),
    expired: await token({ exp: Math.floor(Date.now() / 1000) - 120 }),
    "no subject": await token({ sub: undefined }),
    unsigned,
    garbage: "abc",
  };
  for (const [reason, value] of Object.entries(bad)) {
    await assert.rejects(verifier.verify(value), { status: 400 }, reason);
  }
});

test("unreachable Google keys and a missing client ID answer 503, not a bad token", async () => {
  const offline = new GoogleVerifier();
  offline.logger.error = () => {};
  offline.keys = async () => { throw new TypeError("fetch failed"); };
  await assert.rejects(offline.verify(await token()), { status: 503 });
  process.env.GOOGLE_CLIENT_ID = "";
  await assert.rejects(new GoogleVerifier().verify(await token()), { status: 503 });
  process.env.GOOGLE_CLIENT_ID = clientId;
});
