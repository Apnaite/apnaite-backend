// Run after npm run build. Database checks require a migrated loopback *_test database.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { NestFactory } from "@nestjs/core";
import { NodeAdapter } from "@nestjs/platform-node";
import { AppModule } from "../dist/app.module.js";
import { parseEventContent } from "../dist/events/event-input.js";
import { EventsService } from "../dist/events/events.service.js";
import { tokenMatches } from "../dist/events/tokens.js";
import { PrismaService } from "../dist/prisma/prisma.service.js";

const invitation = {
  templateId: "ram-mandir", title: "Raghav & Maithili", date: "2028-01-21",
  people: ["Raghav", "Maithili"].map((displayName) => ({ role: "CELEBRANT", displayName })),
  venue: { name: "Sarayu Bagh", address: "Ayodhya" },
  functions: [{ name: "Wedding ceremony", date: "2028-01-21", startTime: "17:30" }],
};

test("animated invitations validate preview and side preferences without filling omitted fields", () => {
  const template = { format: "ANIMATED", minFunctions: 1, maxFunctions: 1, rules: {} };
  const parse = (customization) => parseEventContent({ ...invitation, customization }, template).customization;
  assert.deepEqual(parse(), {});
  assert.deepEqual(parseEventContent(invitation, { ...template, format: "TWO_PAGE" }).customization, {});
  for (const value of [null, 1, "true", {}, []]) {
    assert.throws(() => parse({ showPreviewDetails: value }), /customization.showPreviewDetails/);
    assert.throws(() => parse({ invitingSide: value }), /customization.invitingSide/);
  }
  for (const settings of [
    { invitingSide: "bride", showPreviewDetails: false },
    { invitingSide: "groom", showPreviewDetails: true },
  ]) assert.deepEqual(parse(settings), settings);
});

const database = process.env.TEST_DATABASE_URL;
test("only new animated invitations default to personalised previews", { skip: !database }, async (t) => {
  const url = new URL(database);
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
  assert.match(url.pathname, /_test$/);
  process.env.DATABASE_URL = database;
  const db = new PrismaService();
  const events = new EventsService(db);
  let eventId;
  t.after(async () => {
    try {
      if (eventId) await db.event.delete({ where: { id: eventId } });
    } finally {
      await db.$disconnect();
    }
  });
  const created = await events.create(invitation.templateId, invitation, { userId: null, ip: null });
  eventId = created.eventId;
  const credentials = { userId: null, manageToken: created.manageToken };
  const guestSetting = async () => (await events.guestView(created.linkToken)).customization.showPreviewDetails;
  async function editWithoutPreference() {
    const editable = await events.findEditable(eventId, credentials);
    const current = await events.manageView(editable);
    delete current.customization.showPreviewDetails;
    await events.replace(eventId, current.revision, parseEventContent(current, editable.template));
  }
  assert.equal(await guestSetting(), true);
  await editWithoutPreference();
  assert.equal(await guestSetting(), true);
  // Simulate an invitation published before this preference was introduced.
  await db.design.updateMany({ where: { eventId }, data: { customization: { music: "none" } } });
  assert.equal(await guestSetting(), false);
  await editWithoutPreference();
  assert.equal(await guestSetting(), false);
});

test("only the owner can rotate a key and guest links and replies survive publication edits", { skip: !database }, async (t) => {
  const url = new URL(database);
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
  assert.match(url.pathname, /_test$/);
  process.env.DATABASE_URL = database;
  const app = await NestFactory.create(AppModule, new NodeAdapter(), { logger: false });
  app.setGlobalPrefix("api");
  const db = app.get(PrismaService);
  const userIds = [];
  let eventId;
  t.after(async () => {
    try {
      if (eventId) await db.event.deleteMany({ where: { id: eventId } });
      await db.user.deleteMany({ where: { id: { in: userIds } } });
    } finally {
      await app.close();
    }
  });

  await app.listen(0, "127.0.0.1");
  const base = await app.getUrl() + "/api";
  const request = async (path, method, headers, status = 200, body) => {
    const response = await fetch(base + path, {
      method,
      headers: body ? { ...headers, "Content-Type": "application/json" } : headers,
      body: body && JSON.stringify(body),
    });
    assert.equal(response.status, status, method + " " + path);
    if ((path.endsWith("/manage-link") || path.endsWith("/link-preview")) && status === 200) {
      assert.match(response.headers.get("cache-control"), /no-store/);
    }
    return status === 204 ? null : response.json();
  };
  async function session() {
    const { user, accessToken } = await request("/auth/anonymous", "POST");
    userIds.push(user.id);
    return { cookie: "apnaite_session=" + accessToken };
  }
  const owner = await session();
  const other = await session();
  const created = await request("/events", "POST", owner, 201, {
    ...invitation, customization: { invitingSide: "groom", showPreviewDetails: false },
  });
  eventId = created.eventId;
  const path = "/events/" + eventId;
  const rotate = (headers, status) => request(path + "/manage-link", "POST", headers, status);
  const privateKey = { "X-Manage-Token": created.manageToken };
  const guestPath = "/invites/" + created.linkToken;
  const guest = () => request(guestPath, "GET");
  const view = await guest();
  assert.equal(view.customization.showPreviewDetails, false);
  assert.equal("invitingSide" in view.customization, false);
  assert.equal("canRotateManageLink" in view, false);
  assert.equal("manageToken" in view, false);
  const answers = [{ functionId: view.functions[0].id, adults: 2, children: 1 }];
  const reply = { "X-RSVP-Key": randomUUID() };
  await request(guestPath + "/rsvp", "PUT", reply, 200, { name: "Kavya", answers });

  assert.equal((await request(path, "GET", privateKey)).canRotateManageLink, false);
  await rotate(privateKey, 401);
  await rotate(other, 404);
  await db.eventMember.create({ data: { eventId, userId: userIds[1], role: "EDITOR" } });
  assert.equal((await request(path, "GET", other)).canRotateManageLink, false);
  await rotate({ ...other, ...privateKey }, 404);
  const current = await request(path, "GET", owner);
  assert.equal(current.canRotateManageLink, true);
  assert.equal(current.customization.invitingSide, "groom");

  const replacement = await rotate(owner, 200);
  assert.deepEqual(Object.keys(replacement), ["manageToken"]);
  assert.notEqual(replacement.manageToken, created.manageToken);
  const row = await db.event.findUniqueOrThrow({ where: { id: eventId } });
  assert.ok(tokenMatches(replacement.manageToken, row.manageTokenHash));
  assert.equal(row.revision, current.revision);
  await request(path, "GET", privateKey, 404);
  await request(path, "GET", { ...owner, ...privateKey }, 404);
  await request(path, "GET", owner);
  const restored = { "X-Manage-Token": replacement.manageToken };
  const edited = await request(path, "PUT", restored, 200, {
    ...current, customization: { ...current.customization, showPreviewDetails: true },
  });
  assert.equal(edited.linkToken, created.linkToken);
  assert.equal(edited.canRotateManageLink, false);
  assert.equal(edited.customization.invitingSide, "groom");
  assert.equal((await guest()).customization.showPreviewDetails, true);
  const mine = async () => (await request("/events/mine", "GET", owner)).find((item) => item.id === eventId);
  const summary = await mine();
  assert.equal(summary.revision, edited.revision);
  assert.equal(summary.showPreviewDetails, true);
  assert.equal("customization" in summary, false);

  // Compare IDs and timestamps too. Reconstructing the invitation from a form could
  // look identical while replacing venue and person records behind the scenes.
  const records = () => db.event.findUniqueOrThrow({
    where: { id: eventId },
    select: { people: { orderBy: { position: "asc" } }, venues: true, functions: true, links: true },
  });
  const before = await records();
  const preview = (headers, revision, showPreviewDetails, status) =>
    request(path + "/link-preview", "PUT", headers, status, { revision, showPreviewDetails });
  await preview({}, summary.revision, false, 404);
  await preview(owner, 0, false, 400);
  await preview(owner, summary.revision, "false", 400);
  const hidden = await preview(restored, summary.revision, false, 200);
  assert.deepEqual(hidden, { revision: summary.revision + 1, showPreviewDetails: false });
  await preview(owner, summary.revision, true, 409);
  await request(path, "PUT", owner, 409, edited);
  assert.equal((await mine()).showPreviewDetails, false);
  assert.equal((await guest()).customization.showPreviewDetails, false);
  const visible = await preview(other, hidden.revision, true, 200);
  await preview(owner, visible.revision, false, 200);
  const saved = await request(path, "GET", owner);
  assert.deepEqual(saved.customization, { ...edited.customization, showPreviewDetails: false });
  assert.deepEqual(await records(), before);
  delete saved.customization.showPreviewDetails;
  const preserved = await request(path, "PUT", owner, 200, saved);
  assert.equal(preserved.customization.showPreviewDetails, false);
  assert.equal((await guest()).customization.showPreviewDetails, false);
  assert.deepEqual((await request(guestPath + "/rsvp", "GET", reply)).answers, answers);
  await request(path, "DELETE", owner, 204);
  await rotate(owner, 404);
});
