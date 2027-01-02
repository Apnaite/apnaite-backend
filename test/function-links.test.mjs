// Run after npm run build with a migrated, local *_test database.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { NestFactory } from "@nestjs/core";
import { NodeAdapter } from "@nestjs/platform-node";
import { AppModule } from "../dist/app.module.js";
import { EventsService } from "../dist/events/events.service.js";
import { suggestedFunctions } from "../dist/events/function-links.js";
import { GuestsService } from "../dist/events/guests.service.js";
import { PrismaService } from "../dist/prisma/prisma.service.js";

const database = process.env.TEST_DATABASE_URL;

test("use the host's actual occasion and avoid repeated options", () => {
  const date = new Date("2028-01-21");
  const functions = ["SANGEET", "ENGAGEMENT", "RECEPTION"].map((kind) => ({
    id: kind, kind, date: kind === "ENGAGEMENT" ? date : null,
  }));
  const choices = suggestedFunctions({ type: "ENGAGEMENT", date, functions });
  assert.deepEqual(choices.map((item) => item.functionIds), [
    ["SANGEET", "ENGAGEMENT", "RECEPTION"], ["SANGEET", "ENGAGEMENT"], ["ENGAGEMENT"],
  ]);
  assert.deepEqual(suggestedFunctions({ type: "OTHER", date, functions })[2].functionIds, ["ENGAGEMENT"]);
  assert.deepEqual(suggestedFunctions({ type: "OTHER", date, functions: [] }), []);
});

test("function links keep the invitation, replies and guest roster in sync", { skip: !database }, async (t) => {
  const url = new URL(database);
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
  assert.match(url.pathname, /_test$/);
  process.env.DATABASE_URL = database;
  const app = await NestFactory.create(AppModule, new NodeAdapter(), { logger: false });
  app.setGlobalPrefix("api");
  const db = app.get(PrismaService);
  const events = app.get(EventsService);
  const guests = app.get(GuestsService);
  const eventIds = [];
  t.after(async () => {
    try {
      await db.event.deleteMany({ where: { id: { in: eventIds } } });
    } finally {
      await app.close();
    }
  });

  await app.listen(0, "127.0.0.1");
  const base = await app.getUrl() + "/api";
  async function request(path, method, headers, status = 200, body) {
    const response = await fetch(base + path, {
      method,
      headers: body ? { ...headers, "Content-Type": "application/json" } : headers,
      body: body && JSON.stringify(body),
    });
    assert.equal(response.status, status, method + " " + path);
    return status === 204 ? null : response.json();
  }
  const host = (event) => ({ "X-Manage-Token": event.manageToken });
  const links = async (event, headers = host(event), status = 200) =>
    (await request("/events/" + event.eventId + "/function-links", "POST", headers, status)).links;
  const visible = async (token) => {
    const view = await request("/invites/" + token, "GET", {});
    return view.functions.map((item) => item.id);
  };
  async function publish(count) {
    const functions = [
      { name: "Mehendi", date: "2028-01-19", startTime: "16:00" },
      { name: "Haldi", date: "2028-01-20", startTime: "10:00" },
      { name: "Wedding ceremony", date: "2028-01-21", startTime: "17:30" },
    ].slice(-count).map((item) => ({ ...item, id: randomUUID() }));
    const event = await events.create("ram-mandir", {
      title: "Maithili & Raghav", date: "2028-01-21",
      people: ["Maithili", "Raghav"].map((displayName) => ({ role: "CELEBRANT", displayName })),
      venue: { name: "Sarayu Bagh", address: "Ayodhya" },
      functions,
    }, { userId: null, ip: null });
    eventIds.push(event.eventId);
    return { ...event, ids: functions.map((item) => item.id) };
  }

  const one = await publish(1);
  const two = await publish(2);
  const event = await publish(3);
  const [mehendi, haldi, wedding] = event.ids;
  assert.deepEqual((await links(one)).map((item) => item.kind), ["ALL"]);
  assert.deepEqual((await links(two)).map((item) => item.kind), ["ALL", "MAIN"]);
  await links(event, {}, 404);
  await links(event, host(two), 404);

  await guests.createGroup(event.eventId, { name: "Friends", functionIds: [mehendi] });
  await guests.createGuests(event.eventId, [{ name: "Gupta family" }]);
  const before = await guests.overview(event.eventId);
  const [first, second] = await Promise.all([links(event), links(event)]);
  assert.deepEqual(first, second);
  assert.deepEqual(await links(event), first);
  assert.deepEqual(first.map(({ kind, functionIds }) => [kind, functionIds]), [
    ["ALL", event.ids], ["FRIENDS", [haldi, wedding]], ["MAIN", [wedding]],
  ]);
  assert.equal(first[0].linkToken, event.linkToken);
  assert.equal(new Set(first.map((item) => item.linkToken)).size, 3);
  for (const item of first) assert.deepEqual(await visible(item.linkToken), item.functionIds);
  const after = await guests.overview(event.eventId);
  assert.deepEqual(after.groups, before.groups);
  assert.deepEqual(after.guests, before.guests);
  assert.deepEqual(after.openLink, before.openLink);

  const [, friends, main] = first;
  const key = { "X-RSVP-Key": randomUUID() };
  const rsvp = (item, status, answers) => request(
    "/invites/" + item.linkToken + "/rsvp", answers ? "PUT" : "GET", key, status,
    answers && { name: "Kavya", answers },
  );
  const attending = { functionId: wedding, adults: 2, children: 1 };
  const declined = { functionId: haldi, adults: 0, children: 0 };
  await rsvp(friends, 400, [attending]);
  await rsvp(main, 400, [declined]);
  await rsvp(friends, 400, [{ ...declined, functionId: mehendi }, attending]);
  await rsvp(friends, 200, [declined, attending]);
  assert.deepEqual((await rsvp(friends, 200)).answers, [declined, attending]);
  await rsvp(main, 204);
  await rsvp(main, 200, [attending]);
  const { households } = await request("/events/" + event.eventId + "/rsvps", "GET", host(event));
  assert.equal(households.length, 3);
  assert.equal(households.filter((row) => !row.reply).length, 1);
  const shared = households.filter((row) => row.reply);
  assert.deepEqual(shared.map((row) => row.seesFunctionIds.length).sort(), [1, 2]);
  for (const row of shared) assert.deepEqual(row.seesFunctionIds, row.reply.answers.map((a) => a.functionId));
  const answers = shared.flatMap((row) => row.reply.answers);
  const people = (id) => answers.filter((a) => a.functionId === id).reduce((n, a) => n + a.adults + a.children, 0);
  assert.equal(people(wedding), 6);
  assert.equal(people(haldi), 0);
  assert.equal(answers.filter((a) => a.functionId === haldi).length, 1);
  assert.equal(answers.filter((a) => a.functionId === mehendi).length, 0);

  // Grant access through a separate link without widening the original invitation.
  await guests.setAudience(event.eventId, mehendi, "RESTRICTED");
  const restricted = await links(event);
  const all = restricted.find((item) => item.kind === "ALL");
  assert.notEqual(all.linkToken, event.linkToken);
  assert.deepEqual(await visible(all.linkToken), event.ids);
  assert.deepEqual(await visible(event.linkToken), [haldi, wedding]);
  assert.deepEqual(await visible(before.guests[0].linkToken), [haldi, wedding]);
  assert.deepEqual(await visible(before.groups[0].linkToken), event.ids);

  await guests.setAudience(event.eventId, haldi, "RESTRICTED");
  assert.deepEqual(await visible(friends.linkToken), [wedding]);
  assert.deepEqual(await visible(all.linkToken), [mehendi, wedding]);
  const fresh = await links(event);
  assert.deepEqual(await visible(fresh[1].linkToken), [haldi, wedding]);
  assert.notEqual(fresh[1].linkToken, friends.linkToken);

  // Remove and restore Haldi with its original ID. New public functions appear on
  // the ordinary invitation but never silently return to a previous selection.
  const path = "/events/" + event.eventId;
  const current = await request(path, "GET", host(event));
  const edit = (revision, functions) => request(path, "PUT", host(event), 200, {
    ...current, revision, functions,
  });
  const updated = await edit(current.revision, current.functions.filter((item) => item.id !== haldi));
  await edit(updated.revision, current.functions);
  assert.deepEqual(await visible(event.linkToken), [haldi, wedding]);
  assert.deepEqual(await visible(fresh[1].linkToken), [wedding]);
  assert.deepEqual(await visible((await links(event))[1].linkToken), [haldi, wedding]);
});
