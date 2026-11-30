import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDatabaseClient } from "../../scripts/database.mjs";
import { addressProof } from "../../scripts/client-address.mjs";
import { POST as register } from "../../src/app/agent-oauth/register/route";
import { GET as authorize, POST as decide } from "../../src/app/agent-oauth/authorize/route";
import { POST as token } from "../../src/app/agent-oauth/token/route";

const origin = "http://127.0.0.1:3251";
const addressSecret = "synthetic-agent-oauth-address";
const redirect = "http://127.0.0.1:4555/callback";
const resource = `${origin}/api/v1/salons/demo/mcp`;
const verifier = "v".repeat(43);
const challenge = createHash("sha256").update(verifier).digest("base64url");
let address = 10;
const request = (url: string, init: RequestInit = {}) => {
  const ip = `198.51.100.${address++}`;
  const headers = new Headers(init.headers);
  headers.set("x-booking-client-ip", ip);
  headers.set("x-booking-client-proof", addressProof(ip, addressSecret));
  return new Request(url, { ...init, headers });
};
const form = (values: Record<string, string>) => ({ method: "POST", body: new URLSearchParams(values).toString(),
  headers: { "content-type": "application/x-www-form-urlencoded" } });

beforeEach(() => {
  vi.stubEnv("AGENT_OAUTH", "1"); vi.stubEnv("BOOKING_PUBLIC_ORIGIN", origin);
  vi.stubEnv("BOOKING_RUNTIME", "local"); vi.stubEnv("BOOKING_ADDRESS_SECRET", addressSecret);
});
afterEach(() => vi.unstubAllEnvs());

describe("customer agent OAuth as cresavo_app", () => {
  it("registers, approves, exchanges and rotates under restricted privileges", async (context) => {
    const admin = createDatabaseClient(process.env.TEST_ADMIN_DATABASE_URL ?? process.env.DATABASE_URL, 2) as PrismaClient;
    const globalDb = globalThis as unknown as { bookingDb?: PrismaClient };
    const previous = globalDb.bookingDb;
    const login = `oauth_app_${randomUUID().replaceAll("-", "")}`;
    const password = randomBytes(18).toString("hex");
    let app: PrismaClient | undefined;
    let clientId: string | undefined;
    let roleCreated = false;
    try {
      const [role] = await admin.$queryRaw<{ rolsuper: boolean }[]>`SELECT rolsuper FROM pg_roles WHERE rolname = current_user`;
      if (!role?.rolsuper) return context.skip();
      await admin.$executeRawUnsafe(`CREATE ROLE ${login} LOGIN PASSWORD '${password}' IN ROLE cresavo_app`);
      roleCreated = true;
      const url = new URL((process.env.TEST_ADMIN_DATABASE_URL ?? process.env.DATABASE_URL)!);
      url.username = login; url.password = password;
      app = createDatabaseClient(url.href, 2) as PrismaClient;
      const [identity] = await app.$queryRaw<{ current_user: string }[]>`SELECT current_user`;
      expect(identity.current_user).toBe(login);
      globalDb.bookingDb = app;

      const registration = await register(request(`${origin}/agent-oauth/register`, { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ client_name: "Synthetic booking agent", redirect_uris: [redirect] }) }));
      expect(registration.status).toBe(201);
      clientId = (await registration.json()).client_id;
      const initial = await admin.agentOAuthClient.findUniqueOrThrow({ where: { id: clientId } });
      const query = new URLSearchParams({ response_type: "code", client_id: clientId!, redirect_uri: redirect, code_challenge: challenge,
        code_challenge_method: "S256", state: "synthetic-state", resource });
      const page = await authorize(request(`${origin}/agent-oauth/authorize?${query}`));
      expect(page.status).toBe(200);
      const handle = /name="consent" value="([\w-]{43})"/.exec(await page.text())?.[1];
      expect(handle).toBeTruthy();
      const approval = await decide(request(`${origin}/agent-oauth/authorize`, { ...form({ consent: handle!, decision: "allow" }),
        headers: { "content-type": "application/x-www-form-urlencoded", origin } }));
      expect(approval.status).toBe(303);
      const approved = await admin.agentOAuthClient.findUniqueOrThrow({ where: { id: clientId } });
      expect(+approved.expiresAt - +initial.expiresAt).toBeGreaterThan(28 * 86400_000);
      const code = new URL(approval.headers.get("location")!).searchParams.get("code");
      expect(code).toBeTruthy();
      const exchange = await token(request(`${origin}/agent-oauth/token`, form({ grant_type: "authorization_code", client_id: clientId!, code: code!,
        code_verifier: verifier, redirect_uri: redirect, resource })));
      expect(exchange.status).toBe(200);
      const tokens = await exchange.json();
      expect(tokens.access_token).toBeTruthy();
      expect(tokens.refresh_token).toBeTruthy();
      const refresh = await token(request(`${origin}/agent-oauth/token`, form({ grant_type: "refresh_token", client_id: clientId!, refresh_token: tokens.refresh_token })));
      expect(refresh.status).toBe(200);
      expect((await refresh.json()).access_token).toBeTruthy();
      await expect(app.agentOAuthClient.update({ where: { id: clientId }, data: { name: "Forbidden" } })).rejects.toThrow();
    } finally {
      globalDb.bookingDb = previous;
      await app?.$disconnect();
      if (clientId) {
        const grants = await admin.agentGrant.findMany({ where: { oauthClientId: clientId } });
        await admin.agentGrantToken.deleteMany({ where: { grantId: { in: grants.map(g => g.id) } } });
        await admin.agentApiEvent.deleteMany({ where: { keyId: { in: grants.map(g => g.keyId) } } });
        await admin.agentProposal.deleteMany({ where: { clientId: { in: grants.map(g => g.clientId) } } });
        await admin.agentGrant.deleteMany({ where: { id: { in: grants.map(g => g.id) } } });
        await admin.agentApiKey.deleteMany({ where: { id: { in: grants.map(g => g.keyId) } } });
        await admin.agentClient.deleteMany({ where: { id: { in: grants.map(g => g.clientId) } } });
        await admin.agentOAuthCode.deleteMany({ where: { clientId } });
        await admin.agentOAuthClient.deleteMany({ where: { id: clientId } });
      }
      if (roleCreated) await admin.$executeRawUnsafe(`DROP ROLE IF EXISTS ${login}`);
      await admin.$disconnect();
    }
  });
});
