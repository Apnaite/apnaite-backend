import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { resolveMusic, savedAudio } from "../dist/events/audio.js";
import { parseEventContent } from "../dist/events/event-input.js";
import { EventsService } from "../dist/events/events.service.js";
import { PrismaService } from "../dist/prisma/prisma.service.js";

const content = {
  title: "Our wedding", date: "2028-05-01", people: [],
  venue: { name: "Rose Garden", address: "Jaipur" },
  functions: [{ name: "Wedding", date: "2028-05-01", startTime: "18:00" }],
};
const withMusic = (music) => ({ ...content, customization: { music } });

test("animated and two-page invitations accept slugs and reject paths, URLs and non-strings", () => {
  for (const format of ["ANIMATED", "TWO_PAGE"]) {
    const template = { format, minFunctions: 1, maxFunctions: 1, rules: {} };
    for (const music of ["none", "new-song-2"]) {
      assert.equal(parseEventContent(withMusic(music), template).customization.music, music);
    }
    for (const invalid of ["", "../a", "https://example.org/song", "song.mp3", "a".repeat(97), 4, null, {}]) {
      assert.throws(() => parseEventContent(withMusic(invalid), template), /customization.music/);
    }
  }
});

test("new selections require an active assignment, while unchanged or omitted music stays pinned", async () => {
  const templateId = randomUUID();
  const unavailable = { $queryRaw: async () => [] };
  const active = { $queryRaw: async () => [{ slug: "new-song" }] };
  assert.equal(await resolveMusic(active, templateId), "new-song");
  assert.equal(await resolveMusic(unavailable, templateId), "none");
  assert.equal(await resolveMusic(active, templateId, "none"), "none");
  assert.equal(await resolveMusic(active, templateId, undefined, "old-song"), "old-song");
  assert.equal(await resolveMusic(unavailable, templateId, "old-song", "old-song"), "old-song");
  await assert.rejects(resolveMusic(unavailable, templateId, "old-song", "other"), { status: 400 });
});

test("published playback can read a retired track without making it selectable", async () => {
  const templateId = randomUUID();
  const track = {
    id: randomUUID(), title: "Old song", slug: "old-song", durationSeconds: 45,
    audioUrl: "/music/old-song.mp3", isActive: false, templates: [{ isDefault: true, isVisible: true }],
  };
  const db = { audioTrack: { findUnique: async () => track } };
  assert.deepEqual(await savedAudio(db, templateId, "none"), []);
  assert.deepEqual(await savedAudio(db, templateId, track.slug), [{
    id: track.id, title: track.title, slug: track.slug, url: track.audioUrl,
    durationSeconds: 45, isDefault: false, isVisible: false,
  }]);
});

// Use a separately migrated local test database. No fixture mutates the seeded catalogue.
const database = process.env.TEST_DATABASE_URL;
test("template choices, publication and editing after retirement", { skip: !database }, async (t) => {
  const url = new URL(database);
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
  assert.match(url.pathname, /_test$/);
  process.env.DATABASE_URL = database;
  const db = new PrismaService();
  const events = new EventsService(db);
  const templateId = randomUUID();
  const ids = [randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  const [defaultId, visible, hidden, inactive, unassigned] = ids;
  const access = { userId: null, ip: null };
  const eventIds = [];
  t.after(async () => {
    try {
      await db.event.deleteMany({ where: { id: { in: eventIds } } });
      await db.template.deleteMany({ where: { id: templateId } });
      await db.audioTrack.deleteMany({ where: { id: { in: ids } } });
    } finally {
      await db.$disconnect();
    }
  });
  await db.audioTrack.createMany({
    data: ids.map((id) => ({
      id, slug: id, title: id, audioUrl: "/music/mogra.mp3", durationSeconds: 49, isActive: id !== inactive,
    })),
  });
  await db.template.create({
    data: {
      id: templateId, slug: "card-" + templateId, title: "Card", format: "TWO_PAGE", occasions: ["WEDDING"],
      audio: { create: [
        { audioId: defaultId, sortOrder: 2, isDefault: true, isVisible: false },
        { audioId: visible, sortOrder: 1 },
        { audioId: hidden, isVisible: false },
        { audioId: inactive },
      ] },
    },
  });
  const choices = (await events.templates()).find((item) => item.id === templateId).audioTracks;
  assert.deepEqual(choices.map((item) => item.slug), [visible, defaultId]);
  assert.equal(choices[1].isVisible, false);
  assert.equal(choices[1].isDefault, true);
  await assert.rejects(db.templateAudio.updateMany({
    where: { templateId, audioId: visible }, data: { isDefault: true },
  }), { code: "P2002" });
  for (const slug of [hidden, inactive, unassigned]) {
    await assert.rejects(events.create(templateId, withMusic(slug), access), { status: 400 });
  }

  const published = await events.create(templateId, content, access);
  eventIds.push(published.eventId);
  const credentials = { manageToken: published.manageToken, userId: null };
  const editable = () => events.findEditable(published.eventId, credentials);
  const guest = () => events.guestView(published.linkToken);
  assert.equal((await guest()).customization.music, defaultId);

  await db.templateAudio.updateMany({ where: { templateId, audioId: defaultId }, data: { isActive: false } });
  await db.templateAudio.updateMany({ where: { templateId, audioId: visible }, data: { isDefault: true } });
  await db.audioTrack.update({ where: { id: defaultId }, data: { isActive: false } });
  const managed = await events.manageView(await editable());
  assert.deepEqual(managed.audioTracks.map((track) => track.slug), [visible, defaultId]);
  assert.deepEqual((await guest()).audioTracks.map((track) => track.slug), [defaultId]);

  const { template } = await editable();
  const edit = (revision, music) => events.replace(
    published.eventId, revision, parseEventContent(withMusic(music), template),
  );
  await edit(1, defaultId);
  await edit(2, undefined);
  await assert.rejects(edit(3, hidden), { status: 400 });
  assert.equal((await guest()).customization.music, defaultId);
  await edit(3, "none");
  assert.deepEqual((await guest()).audioTracks, []);
  await assert.rejects(edit(4, defaultId), { status: 400 });
  await edit(4, visible);
  assert.equal((await guest()).customization.music, visible);
});

test("Qatra publishes an engagement with its catalogue soundtrack", { skip: !database }, async (t) => {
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

  const template = (await events.templates()).find((row) => row.slug === "qatra");
  assert.equal(template?.format, "ANIMATED");
  assert.deepEqual(template.audioTracks.map((track) => track.slug), ["qatra", "chandni", "mogra"]);
  assert.equal(template.audioTracks[0].isDefault, true);
  const published = await events.create(template.id, {
    title: "Aanya & Vihaan", date: "2028-05-01",
    people: ["Aanya", "Vihaan"].map((displayName) => ({ role: "CELEBRANT", displayName })),
    venue: { name: "Lake Palace", address: "Udaipur" },
    functions: [{ name: "Engagement", date: "2028-05-01", startTime: "18:30" }],
  }, { userId: null, ip: null });
  eventId = published.eventId;
  const guest = await events.guestView(published.linkToken);
  assert.equal(guest.template.id, template.id);
  assert.equal(guest.event.type, "ENGAGEMENT");
  assert.equal(guest.customization.music, "qatra");
  assert.deepEqual(guest.audioTracks.map((track) => track.url), ["/music/qatra.mp3"]);
});

test("Jaipur templates publish weddings with a shared default soundtrack", { skip: !database }, async (t) => {
  const url = new URL(database);
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
  assert.match(url.pathname, /_test$/);
  process.env.DATABASE_URL = database;
  const db = new PrismaService();
  const events = new EventsService(db);
  const eventIds = [];
  t.after(async () => {
    try {
      await db.event.deleteMany({ where: { id: { in: eventIds } } });
    } finally {
      await db.$disconnect();
    }
  });

  const catalogue = await events.templates();
  for (const [slug, title] of Object.entries({
    aks: "Aks", waqt: "Waqt", "first-print": "First Print", neel: "Neel",
  })) {
    const template = catalogue.find((row) => row.slug === slug);
    assert.equal(template?.title, title);
    assert.equal(template.format, "ANIMATED");
    assert.deepEqual(template.occasions, ["WEDDING"]);
    assert.equal(template.maxFunctions, 6);
    assert.deepEqual(template.rules, { celebrants: 2, family: true, gallery: true });
    assert.deepEqual(template.audioTracks.map((track) => track.slug), ["aks", "chandni", "mogra"]);
    assert.equal(template.audioTracks[0].isDefault, true);
    assert.equal(template.audioTracks[0].durationSeconds, 50);

    const published = await events.create(template.id, {
      ...content,
      people: ["Sahiba", "Armaan"].map((displayName) => ({ role: "CELEBRANT", displayName })),
    }, { userId: null, ip: null });
    eventIds.push(published.eventId);
    const guest = await events.guestView(published.linkToken);
    assert.equal(guest.template.id, template.id);
    assert.equal(guest.event.type, "WEDDING");
    assert.equal(guest.customization.music, "aks");
    assert.deepEqual(guest.audioTracks.map((track) => track.url), ["/music/aks.mp3"]);
  }
});

test("Kashti publishes a wedding with its catalogue soundtrack", { skip: !database }, async (t) => {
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

  const template = (await events.templates()).find((row) => row.slug === "kashti");
  assert.equal(template?.format, "ANIMATED");
  assert.deepEqual(template.audioTracks.map((track) => track.slug), ["kashti", "chandni", "mogra"]);
  assert.equal(template.audioTracks[0].isDefault, true);
  assert.equal(template.audioTracks[0].durationSeconds, 72);
  const published = await events.create(template.id, {
    title: "Meera & Arjun", date: "2028-05-01",
    people: ["Meera", "Arjun"].map((displayName) => ({ role: "CELEBRANT", displayName })),
    venue: { name: "Lake Palace", address: "Udaipur" },
    functions: [{ name: "Wedding", date: "2028-05-01", startTime: "18:30" }],
  }, { userId: null, ip: null });
  eventId = published.eventId;
  const guest = await events.guestView(published.linkToken);
  assert.equal(guest.template.id, template.id);
  assert.equal(guest.event.type, "WEDDING");
  assert.equal(guest.customization.music, "kashti");
  assert.deepEqual(guest.audioTracks.map((track) => track.url), ["/music/kashti.mp3"]);
});
