// Run after npm run build, with TEST_DATABASE_URL pointing to a migrated local test database.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { DashboardService } from "../dist/dashboard/dashboard.service.js";
import { EventsService } from "../dist/events/events.service.js";
import { PrismaService } from "../dist/prisma/prisma.service.js";

const database = process.env.TEST_DATABASE_URL;

test("catalogue visibility, host ownership and published links", { skip: !database }, async (t) => {
  const url = new URL(database);
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
  assert.match(url.pathname, /_test$/);
  process.env.DATABASE_URL = database;
  const db = new PrismaService();
  const dashboard = new DashboardService(db);
  const events = new EventsService(db);
  const hosts = [randomUUID(), randomUUID()];
  const [owner, other] = hosts;
  const video = randomUUID();
  const card = randomUUID();
  let eventId;

  t.after(async () => {
    try {
      if (eventId) await db.event.delete({ where: { id: eventId } });
      await db.user.deleteMany({ where: { id: { in: hosts } } });
      await db.template.deleteMany({ where: { id: { in: [video, card] } } });
    } finally {
      await db.$disconnect();
    }
  });

  await db.user.createMany({ data: hosts.map((id) => ({ id, type: "ANONYMOUS" })) });
  await db.template.createMany({
    data: [
      { id: video, format: "VIDEO", slug: "film-" + video, title: "Film", occasions: ["WEDDING"] },
      { id: card, format: "TWO_PAGE", slug: "card-" + card, title: "Card", occasions: ["WEDDING"] },
    ],
  });
  const catalogue = await events.templates();
  const baseline = catalogue.find((row) => row.id === video).starterLikes;
  const paper = catalogue.find((row) => row.id === card);
  assert.ok(baseline >= 7600 && baseline < 9600);
  assert.ok(paper.starterLikes >= 1000 && paper.starterLikes < 2200);
  assert.equal(paper.likeCount, paper.starterLikes);
  assert.equal(await dashboard.totalLikes(video), baseline);
  const draft = { first: "Asha", second: "Kabir", omitted: [2], music: "diya" };
  await dashboard.saveDraft(owner, video, "Draft", draft);
  await dashboard.markViewed(owner, video);
  await Promise.all([dashboard.likeTemplate(owner, video), dashboard.likeTemplate(owner, video)]);
  assert.equal(await dashboard.totalLikes(video), baseline + 1);
  await dashboard.likeTemplate(other, video);
  assert.equal((await events.templates()).find((row) => row.id === video).likeCount, baseline + 2);
  await dashboard.unlikeTemplate(other, video);
  assert.equal(await dashboard.totalLikes(video), baseline + 1);
  assert.deepEqual(await dashboard.likes(owner), [video]);
  assert.deepEqual(await dashboard.likes(other), []);
  assert.deepEqual(await dashboard.shortlist(owner), []);
  await dashboard.unlikeTemplate(other, video);
  assert.deepEqual(await dashboard.likes(owner), [video]);
  await dashboard.addToShortlist(owner, video);
  await dashboard.addToShortlist(owner, video);
  assert.deepEqual(await dashboard.shortlist(owner), [video]);
  assert.deepEqual(await dashboard.shortlist(other), []);
  assert.equal(await dashboard.draft(other, video), null);
  assert.equal((await dashboard.drafts(owner))[0].templateId, video);
  assert.equal((await dashboard.viewed(owner))[0].templateSlug, "film-" + video);

  for (const status of ["DRAFT", "HIDDEN", "RETIRED"]) {
    await db.template.update({ where: { id: video }, data: { status } });
    assert.ok(!(await events.templates()).some((row) => row.id === video));
    assert.deepEqual(await dashboard.shortlist(owner), []);
    assert.deepEqual(await dashboard.likes(owner), []);
    await assert.rejects(dashboard.likeTemplate(other, video), { status: 404 });
    assert.deepEqual(await dashboard.drafts(owner), []);
    assert.deepEqual(await dashboard.viewed(owner), []);
    await assert.rejects(dashboard.saveDraft(owner, video, "Overwrite", {}), { status: 404 });
    await assert.rejects(dashboard.addToShortlist(other, video), { status: 404 });
  }
  await db.template.update({ where: { id: video }, data: { status: "ACTIVE", title: "Renamed" } });
  const restored = await dashboard.draft(owner, video);
  assert.deepEqual(restored.details, draft);
  assert.equal(restored.templateTitle, "Renamed");
  await dashboard.removeFromShortlist(owner, video);
  assert.deepEqual(await dashboard.shortlist(owner), []);

  assert.deepEqual(await dashboard.likes(owner), [video]);
  await dashboard.unlikeTemplate(owner, video);
  await dashboard.unlikeTemplate(owner, video);
  assert.deepEqual(await dashboard.likes(owner), []);

  assert.equal(await dashboard.totalLikes(video), baseline);
  await db.templateLikeSeed.delete({ where: { templateId: video } });
  await dashboard.likeTemplate(owner, video);
  assert.equal(await dashboard.totalLikes(video), 1);

  const content = {
    title: "Our wedding", date: "2028-05-01", people: [],
    venue: { name: "Rose Garden", address: "Jaipur" },
    functions: [{ name: "Wedding", date: "2028-05-01", startTime: "18:00" }],
  };
  const access = { userId: owner, ip: null };
  await dashboard.saveDraft(owner, card, "Draft", content);
  const published = await events.create(card, content, access);
  eventId = published.eventId;
  assert.equal(await dashboard.draft(owner, card), null);
  assert.deepEqual((await dashboard.draft(owner, video)).details, draft);
  await db.template.update({ where: { id: card }, data: { status: "HIDDEN" } });
  await assert.rejects(events.create(card, content, access), { status: 400 });
  const guest = await events.guestView(published.linkToken);
  assert.equal(guest.template.id, card);
  assert.equal(guest.template.slug, "card-" + card);
});

test("the ten invitation films expose individual scores and restore independent video drafts", { skip: !database }, async (t) => {
  const url = new URL(database);
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
  assert.match(url.pathname, /_test$/);
  process.env.DATABASE_URL = database;
  const db = new PrismaService();
  const dashboard = new DashboardService(db);
  const host = randomUUID();
  t.after(async () => {
    try {
      await db.user.deleteMany({ where: { id: host } });
    } finally {
      await db.$disconnect();
    }
  });

  await db.user.create({ data: { id: host, type: "ANONYMOUS" } });
  const films = {
    sawan: "Saawan", heera: "Heera", udaan: "Udaan", mayur: "Mayur", marquee: "Marquee",
    raag: "Raag", arcade: "Arcade", fold: "Fold", baraat: "Haathi", reef: "Reef",
  };
  const catalogue = await new EventsService(db).templates();
  for (const [slug, title] of Object.entries(films)) {
    const film = catalogue.find((item) => item.slug === slug);
    assert.equal(film?.format, "VIDEO", slug);
    assert.equal(film.title, title);
    assert.equal(film.maxFunctions, 1);
    assert.equal(film.rules.celebrants, 2);
    assert.deepEqual(film.occasions, [slug === "heera" || slug === "fold" ? "ENGAGEMENT" : "WEDDING"]);
    assert.deepEqual(film.audioTracks.map((track) => track.slug), [slug, "diya", "lagoon"]);
    const [score] = film.audioTracks;
    assert.ok(score.isDefault && score.isVisible);
    assert.equal(score.url, "/films/" + slug + ".mp3");
    assert.equal(score.durationSeconds, 24);

    const details = {
      first: "Ananya", second: "Veer", music: score.slug, omitted: [],
      city: "Kochi", occasion: film.occasions[0] === "WEDDING" ? "Wedding" : "Engagement",
      welcome: "Together forever", closing: "Celebrate with us",
      events: { 2: { date: "2028-09-15", time: "18:45", venue: "The Lake House", same: false } },
    };
    await dashboard.saveDraft(host, film.id, title, details);
    const restored = await dashboard.draft(host, slug);
    assert.equal(restored.templateId, film.id);
    assert.deepEqual(restored.details, details);
  }
  assert.deepEqual((await dashboard.drafts(host)).map((d) => d.templateSlug).sort(), Object.keys(films).sort());
});
