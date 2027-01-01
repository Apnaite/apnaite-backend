// Run after npm run build. Integration tests require a migrated, local *_test database.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { NestFactory } from "@nestjs/core";
import { NodeAdapter } from "@nestjs/platform-node";
import { AppModule } from "../dist/app.module.js";
import { GuestsService } from "../dist/events/guests.service.js";
import { browserKeyHash, parseRsvp } from "../dist/events/rsvp-input.js";
import { hashToken, newLinkToken, newManageToken } from "../dist/events/tokens.js";
import { PrismaService } from "../dist/prisma/prisma.service.js";

const database = process.env.TEST_DATABASE_URL;
const answer = (functionId, adults = 1, children = 0) => ({ functionId, adults, children });
const body = (...answers) => ({ name: "Ira", wish: "Congratulations!", answers });

test("validate text, counts and a complete set of answers for the visible functions", () => {
  const id = randomUUID();
  const other = randomUUID();
  const decline = answer(id, 0);
  assert.deepEqual(parseRsvp({ name: "  Ira  ", answers: [decline] }, [id], null), {
    name: "Ira", wish: "", answers: [decline],
  });
  const cases = [
    null, [], { ...body(decline), name: " " }, { ...body(decline), name: "x".repeat(86) },
    { ...body(decline), wish: "x".repeat(501) }, { ...body(decline), wish: "bad\0wish" },
    body(), body(answer(other)), body(answer(id, 21)), body(answer(id, 1, 21)),
    body(answer(id, -1)), body(answer(id, 1, -1)), body(answer(id, 1.5)), body(answer(id, "1")),
  ];
  for (const invalid of cases) assert.throws(() => parseRsvp(invalid, [id], null), { status: 400 });
  assert.throws(() => parseRsvp(body(), [], null), { status: 400 });
  assert.throws(() => parseRsvp(body(decline, decline), [id, other], null), { status: 400 });
  assert.throws(() => parseRsvp(body(decline), [id, other], null), { status: 400 });
});

test("shared-link keys are UUID v4 and normalize before hashing", () => {
  const key = randomUUID();
  assert.equal(browserKeyHash(), null);
  assert.deepEqual(browserKeyHash(key.toUpperCase()), hashToken(key));
  for (const bad of ["", "123", "00000000-0000-0000-0000-000000000000"]) {
    assert.throws(() => browserKeyHash(bad), { status: 400 });
  }
});

test("household replies and the private dashboard over HTTP", { skip: !database }, async (t) => {
  const url = new URL(database);
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
  assert.match(url.pathname, /_test$/);
  process.env.DATABASE_URL = database;
  const app = await NestFactory.create(AppModule, new NodeAdapter(), { logger: false });
  app.setGlobalPrefix("api");
  const db = app.get(PrismaService);
  const guests = app.get(GuestsService);
  const eventId = randomUUID(), otherEventId = randomUUID();
  const wedding = randomUUID(), dinner = randomUUID(), foreign = randomUUID();
  const open = newLinkToken(), manage = newManageToken();

  t.after(async () => {
    try {
      await db.event.deleteMany({ where: { id: { in: [eventId, otherEventId] } } });
    } finally {
      await app.close();
    }
  });
  await db.event.create({ data: {
    id: eventId, title: "Wedding", type: "WEDDING", manageTokenHash: hashToken(manage),
    functions: { create: [
      { position: 0, name: "Wedding", id: wedding },
      { position: 1, name: "Dinner", id: dinner, audience: "RESTRICTED" },
    ] },
    links: { create: { token: open, kind: "OPEN" } },
  } });
  await db.event.create({ data: {
    id: otherEventId, title: "Other party", type: "BIRTHDAY", manageTokenHash: hashToken(newManageToken()),
    functions: { create: { position: 0, name: "Party", id: foreign } },
  } });
  const group = await guests.createGroup(eventId, { name: "Family", functionIds: [dinner] });
  await guests.createGuests(eventId, [
    { name: "Verma", phone: "+919999999999", maxAdults: 2, maxChildren: 1, groupIds: [group.id] },
    { name: "Pending" },
    { name: "Excluded", overrides: [{ functionId: wedding, access: "DENY" }] },
  ]);
  const roster = await guests.overview(eventId);
  const guest = roster.guests.find((row) => row.name === "Verma");
  const personal = guest.linkToken;
  const family = roster.groups[0].linkToken;
  await app.listen(0, "127.0.0.1");
  const base = await app.getUrl() + "/api";
  async function request(path, headers, data, status) {
    const response = await fetch(base + path, {
      method: data ? "PUT" : "GET",
      headers: data ? { ...headers, "Content-Type": "application/json" } : headers,
      body: JSON.stringify(data),
    });
    const text = await response.text();
    assert.equal(response.status, status, path + " " + text);
    if (response.ok) assert.match(response.headers.get("cache-control"), /no-store/);
    return text ? JSON.parse(text) : null;
  }
  const host = (token = manage, status = 200, id = eventId) =>
    request("/events/" + id + "/rsvps", { "X-Manage-Token": token }, undefined, status);
  const reply = (token, key, data, status = 200) =>
    request("/invites/" + token + "/rsvp", key ? { "X-RSVP-Key": key } : {}, data, status);
  const pending = (token, key) => reply(token, key, undefined, 204);

  await host("", 404);
  await host(newManageToken(), 404);
  await host(manage, 404, otherEventId);
  const initial = await host();
  assert.deepEqual(initial.functions, roster.functions);
  assert.equal(initial.households.length, 2);
  assert.ok(initial.households.every((h) => h.reply === null && h.kind === "PERSONAL"));
  assert.equal(initial.households.find((h) => h.id === guest.id).phone, guest.phone);
  await pending(personal);
  await reply(personal, null, body(answer(wedding, 3), answer(dinner)), 400);
  await reply(personal, null, body(answer(wedding, 1, 2), answer(dinner)), 400);
  const first = body(answer(wedding, 2, 1), answer(dinner, 0));
  const saved = await reply(personal, null, first);
  assert.deepEqual(saved, { ...first, updatedAt: new Date(saved.updatedAt).toISOString() });
  assert.deepEqual(await reply(personal), saved);
  const rotated = (await guests.replaceLink(eventId, { guestId: guest.id })).linkToken;
  await reply(personal, null, undefined, 404);
  await reply(personal, null, first, 404);
  assert.deepEqual(await reply(rotated), saved);
  const edit = body(answer(wedding, 0), answer(dinner, 0));
  await Promise.all([reply(rotated, null, edit), reply(rotated, randomUUID(), edit)]);
  const afterEdit = (await host()).households.find((h) => h.id === guest.id);
  assert.equal(afterEdit.linkToken, rotated);
  assert.deepEqual(afterEdit.reply.answers, edit.answers);
  assert.equal(await db.rsvp.count({ where: { guestId: guest.id } }), 1);

  const a = randomUUID(), b = randomUUID();
  await pending(open);
  await reply(open, null, body(answer(wedding)), 400);
  await reply(open, "invalid", undefined, 400);
  await reply(open, a, body(answer(dinner)), 400);
  await reply(open, a, body(answer(foreign)), 400);
  const one = body(answer(wedding));
  await Promise.all([reply(open, a, one), reply(open, a, one)]);
  await pending(open);
  await pending(open, b);
  await pending(family, a);
  await reply(open, b, { ...one, name: "Dhruv" });
  await reply(family, a, first);
  assert.equal((await reply(open, a)).name, "Ira");
  assert.equal((await reply(open, b)).name, "Dhruv");
  assert.deepEqual((await reply(family, a)).answers, first.answers);
  const all = await host();
  assert.equal(all.households.length, 5);
  const shared = all.households.filter((h) => h.kind !== "PERSONAL");
  assert.ok(shared.every((h) => h.phone === null && h.linkToken === null));
  assert.equal(new Set(shared.map((h) => h.id)).size, 3);
  assert.ok(!JSON.stringify(all).includes(a));
  assert.ok(!JSON.stringify(all).includes("browserHash"));

  await guests.updateGuest(eventId, guest.id, { overrides: [{ functionId: dinner, access: "DENY" }] });
  assert.deepEqual((await reply(rotated)).answers, [answer(wedding, 0)]);
  await reply(rotated, null, first, 400);
  assert.deepEqual((await host()).households.find((h) => h.id === guest.id).reply.answers, [answer(wedding, 0)]);
  await db.eventFunction.delete({ where: { id: dinner } });
  assert.deepEqual((await reply(family, a)).answers, [answer(wedding, 2, 1)]);
  assert.equal(await db.rsvpAnswer.count({ where: { functionId: dinner } }), 0);
  await db.inviteLink.update({ where: { token: rotated }, data: { expiresAt: new Date(0) } });
  await reply(rotated, null, undefined, 404);
  await reply(rotated, null, one, 404);
  assert.equal((await host()).households.find((h) => h.id === guest.id).linkToken, null);
  // This shared URL already has two replies. Fill the rest of the hourly quota with test data.
  const link = await db.inviteLink.findUniqueOrThrow({ where: { token: open } });
  await db.rsvp.createMany({
    data: Array.from({ length: 498 }, () => ({ linkId: link.id, name: "Test", browserHash: hashToken(randomUUID()) })),
  });
  await reply(open, randomUUID(), one, 429);
  await reply(open, a, one);
  await guests.setAudience(eventId, wedding, "RESTRICTED");
  assert.deepEqual((await host()).households, []);
  await pending(open, a);
  await db.event.update({ where: { id: eventId }, data: { status: "DELETED" } });
  await reply(open, a, undefined, 404);
  await reply(open, a, one, 404);
  await host(manage, 404);
});
