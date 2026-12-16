# Invitations: architecture plan

Status: **phases 1 and 2 built** (event core; guests and who sees which function). Later
phases are still a proposal. See "Phase 1 as built" and "Phase 2 as built" at the end for where
they differ from this plan. Covers the data model, guest-specific function
access, invitation formats (animated, one/two-page, card, photo, cartoon, video, AI video),
API, build phases, edge cases and feature ideas.

---

## 1. Core idea: content is separate from presentation

One **Event** (for example "Ira & Dhruv's wedding") holds the facts: who is hosting, the
functions (Haldi, Mehendi, Sangeet, Wedding…), where and when each happens, and who is invited
to what.

A **Design** is one way of presenting that event: an animated web invitation, a two-page card,
a video for WhatsApp status, an AI cartoon. An event can have several designs at once (an
animated one for family, a simple card for the office, a video for Instagram).

Every design reads the same data, so:

- editing a function's time changes it in every design at once;
- adding a new format later means writing a new **renderer**, not changing the data model;
- what a guest is allowed to see is decided **once, on the server**, before any design renders.

```
          ┌─────────────── Event ───────────────┐
          │ people · functions · venues · story │
          └───────┬───────────────────┬─────────┘
                  │                   │
          Guests / Groups        Designs (formats)
          + function access      animated · card · video · AI …
                  │                   │
                  └──── InviteLink ───┘
                         │
              resolve audience → allowed functions
                         │
                 InvitationView (filtered)
                         │
           web renderer · image/PDF renderer · video renderer
```

### Words used in this document

| Term | Meaning |
|---|---|
| **Event** | The whole celebration. Has one owner, optional co-hosts. |
| **Function** | One part of it: Haldi, Mehendi, Sangeet, Wedding, Reception… Each has its own name, date/time, venue, map, dress code, schedule. |
| **Venue** | A place. Several functions can share one. |
| **Person** | Someone shown on the invitation: bride, groom, parents, grandparents, contact person. Not an account. |
| **Template** | A design we offer (Sheesh Mahal, Ivory Marigold, "Cartoon couple"…), with a format and capabilities. |
| **Design** | An event's chosen template plus the host's customization (photos, colors, wording). |
| **Guest** | A household or person invited ("Verma family", up to 4 adults, 2 children). |
| **Group** | A set of guests ("Close friends", "Far relatives", "Office"). |
| **Invite link** | What is shared. Personal (one guest), group, or open. Decides which functions the viewer sees. |
| **RSVP** | A guest's reply, per function, with headcount. |

---

## 2. Formats

| Format | What the guest gets | How it is produced | Functions shown |
|---|---|---|---|
| `ANIMATED` | Scrolling web experience (today's 5 designs) | Rendered live in the browser | Filtered per link, live |
| `ONE_PAGE`, `TWO_PAGE`, `CARD` | Web card (today's 5 two-page designs) + downloadable image | Live in browser; image via renderer | Live per link; image per audience |
| `PHOTO` | Card built around the couple's photos | Live + image renderer | Same as cards |
| `STORY` | 9:16 image/video for WhatsApp/Instagram status | Renderer | One render per audience |
| `PRINT_PDF` | Printable card with QR code to the RSVP page | PDF renderer | One render per audience |
| `VIDEO` | Template video with names, dates, music | Video render job (FFmpeg/Remotion) | One render per audience |
| `CARTOON` | Illustrated couple/family from uploaded photos | AI image job, then card/video renderer | Same as card/video |
| `AI_VIDEO` | Generated video from prompt + photos | AI video job | Usually no function details burned in; details on the web page |

**Rule for generated media (image, PDF, video):** anything burned into a file can't be filtered
later. So either
1. render one variant per audience (all-guests, each group that sees different functions), or
2. keep function details out of the file and link to the web page, which is filtered live.

The renderer stores which **event revision** a file came from; when the event changes, the file is
marked stale and the host is asked to re-render.

---

## 3. Who sees which function

The heart of the request: friends see Haldi, Mehendi, Sangeet and Wedding; distant relatives
only see the Wedding.

### Rules

1. Every function has an **audience**:
   - `ALL_INVITEES`: everyone with any valid link sees it (usually the Wedding, the Reception);
   - `RESTRICTED`: only guests or groups explicitly given it.
2. **Groups** get functions: "Close friends" → Haldi, Mehendi, Sangeet.
3. A **guest** belongs to zero or more groups; they see the union of their groups' functions plus
   all `ALL_INVITEES` functions.
4. **Per-guest overrides** win over groups: `ALLOW` adds a function, `DENY` removes one
   (for example, a friend in "Close friends" who should skip the Haldi).
5. The **link** decides the viewer:
   - `PERSONAL` link → that guest's allowed functions, greeting by name, RSVP tied to them;
   - `GROUP` link → `ALL_INVITEES` + the group's functions, RSVP asks for a name;
   - `OPEN` link → `ALL_INVITEES` only, or an explicit list chosen when the link was made.
6. Access is worked out **when the link is opened**, never copied into the link. Moving a guest
   to another group, or changing a function's audience, takes effect on their next visit without
   sending a new link.

```
allowed(guest) =
    functions where audience = ALL_INVITEES
  ∪ functions of every group the guest is in
  ∪ overrides with ALLOW
  − overrides with DENY
```

### Where hidden functions must not leak

Filtering only in the UI is not enough. The server builds an `InvitationView` that contains only
allowed functions, and every output uses it:

- the guest API response (no hidden function ids, names or venues);
- link preview (Open Graph title/description/image);
- "Add to calendar" (.ics / Google Calendar) files;
- RSVP: the server rejects replies for functions the link can't see;
- generated images, PDFs and videos (per-audience renders, see §2);
- design text such as "Join us for four days of celebrations" (templates get the count from the
  view, not the event);
- the Shubh Vivah stationery page and any other embedded page (pass it the filtered view);
- wishes and announcements aimed at a function.

### Two families, one wedding

Bride's and groom's families usually invite separately, list names in a different order, and
sometimes host their own functions. Supported by:

- `side` on guests, groups and people (`BRIDE`, `GROOM`, `BOTH`);
- per-design or per-link wording variant (groom's side: "Dhruv weds Ira", hosted by the groom's
  parents);
- co-hosts restricted to one side's guest list.

---

## 4. Database schema (Prisma, proposal)

Times are stored in UTC with the venue's IANA timezone, so a Dubai wedding shows Dubai time to a
guest in Delhi, with a note.

```prisma
// ---------------------------------------------------------------- Event

enum EventType {
  WEDDING
  ENGAGEMENT
  RECEPTION
  BIRTHDAY
  ANNIVERSARY
  HOUSEWARMING
  BABY_SHOWER
  NAMING_CEREMONY
  MUNDAN
  PUJA
  REUNION
  CORPORATE
  OTHER
}

enum EventStatus {
  DRAFT
  PUBLISHED
  CANCELLED
  ARCHIVED
}

enum Side {
  BRIDE
  GROOM
  BOTH
  NONE
}

model Event {
  id              String      @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  type            EventType
  title           String      /// "Ira & Dhruv's wedding"
  status          EventStatus @default(DRAFT)
  timezone        String      @default("Asia/Kolkata") /// IANA, default for functions
  defaultLanguage String      @default("en")
  /// Free text shown by designs: blessings, story, hashtag, family message.
  story           Json?
  /// Increments on every content change. Renders and caches compare against it.
  revision        Int         @default(1)
  /// For hosts who are not logged in: hash of the private manage token.
  manageTokenHash Bytes?      @unique
  createdIp       String?     @db.Inet
  publishedAt     DateTime?   @db.Timestamptz
  createdAt       DateTime    @default(now()) @db.Timestamptz
  updatedAt       DateTime    @updatedAt @db.Timestamptz
  deletedAt       DateTime?   @db.Timestamptz

  members       EventMember[]
  people        EventPerson[]
  venues        Venue[]
  functions     EventFunction[]
  designs       Design[]
  guests        Guest[]
  groups        GuestGroup[]
  links         InviteLink[]
  rsvps         Rsvp[]
  wishes        Wish[]
  assets        MediaAsset[]
  announcements Announcement[]
}

enum MemberRole {
  OWNER
  EDITOR        /// everything except deleting the event and managing members
  GUEST_MANAGER /// guests, groups, links, RSVPs; not content or designs
  VIEWER        /// read-only, sees RSVP numbers
}

/// Accounts that can manage the event (co-hosts).
/// The existing User model gets: memberships EventMember[]
model EventMember {
  eventId   String     @db.Uuid
  userId    String     @db.Uuid
  event     Event      @relation(fields: [eventId], references: [id], onDelete: Cascade)
  user      User       @relation(fields: [userId], references: [id], onDelete: Cascade)
  role      MemberRole
  side      Side       @default(NONE) /// a GUEST_MANAGER limited to one side's guests
  invitedAt DateTime   @default(now()) @db.Timestamptz

  @@id([eventId, userId])
}

enum PersonRole {
  BRIDE
  GROOM
  CELEBRANT  /// birthday person, baby, couple for anniversary
  HOST
  PARENT
  GRANDPARENT
  SIBLING
  CONTACT    /// "For queries call …"
  OTHER
}

/// People named on the invitation. Not accounts.
model EventPerson {
  id           String     @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  eventId      String     @db.Uuid
  event   Event @relation(fields: [eventId], references: [id], onDelete: Cascade)
  role         PersonRole
  side         Side       @default(NONE)
  displayName  String     /// "Ira"
  fullName     String?    /// "Ira Sharma"
  relation     String?    /// "Daughter of Mrs & Mr Anil Sharma"
  phone        String?    /// only shown if showPhone
  showPhone    Boolean    @default(false)
  photoAssetId String?    @db.Uuid
  showOnInvite Boolean    @default(true)
  position     Int

  @@index([eventId])
}

model Venue {
  id        String  @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  eventId   String  @db.Uuid
  event   Event @relation(fields: [eventId], references: [id], onDelete: Cascade)
  name      String  /// "The Champa Pavilion", "Our residence"
  address   String?
  city      String?
  state     String?
  country   String  @default("IN")
  latitude  Decimal? @db.Decimal(9, 6)
  longitude Decimal? @db.Decimal(9, 6)
  mapUrl    String?
  placeId   String?  /// Google Places id, if picked from search
  notes     String?  /// parking, entrance, landmarks

  functions EventFunction[]

  @@index([eventId])
}

// ---------------------------------------------------------------- Functions

enum FunctionKind {
  ROKA
  ENGAGEMENT
  HALDI
  MEHENDI
  SANGEET
  COCKTAIL
  TILAK
  BARAAT
  WEDDING
  PHERAS
  RECEPTION
  PUJA
  PARTY
  CUSTOM
}

enum FunctionAudience {
  ALL_INVITEES
  RESTRICTED
}

enum FunctionStatus {
  SCHEDULED
  POSTPONED
  CANCELLED
}

model EventFunction {
  id                  String           @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  eventId             String           @db.Uuid
  event   Event @relation(fields: [eventId], references: [id], onDelete: Cascade)
  position            Int
  kind                FunctionKind     @default(CUSTOM)
  name                String           /// "Mehendi & Chai"
  description         String?
  /// Null while the date or time is "to be announced".
  startsAt            DateTime?        @db.Timestamptz
  endsAt              DateTime?        @db.Timestamptz /// may be the next day (Sangeet till 2 am)
  timeTbd             Boolean          @default(false) /// date known, time not ("muhurat to be announced")
  timezone            String?          /// overrides Event.timezone
  venueId             String?          @db.Uuid
  dressCode           String?
  colorPalette        Json?            /// ["#F4C430", "#FFFFFF"] swatches for the dress code
  coverAssetId        String?          @db.Uuid
  contactPersonId     String?          @db.Uuid
  livestreamUrl       String?
  audience            FunctionAudience @default(ALL_INVITEES)
  status              FunctionStatus   @default(SCHEDULED)
  statusNote          String?          /// "Moved indoors because of rain"
  rsvpDeadline        DateTime?        @db.Timestamptz
  capacity            Int?             /// warn the host when confirmed headcount passes it
  /// Show the exact address only after the guest RSVPs "yes" (home functions).
  hideAddressUntilRsvp Boolean         @default(false)
  extras              Json?            /// template-specific fields

  venue    Venue?                  @relation(fields: [venueId], references: [id])
  schedule FunctionScheduleItem[]
  groups   GroupFunction[]
  overrides GuestFunctionOverride[]
  responses RsvpFunction[]

  @@index([eventId, position])
}

/// "6:00 pm Baraat arrives · 7:30 pm Jaimala · 9:00 pm Dinner"
model FunctionScheduleItem {
  id         String  @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  functionId String  @db.Uuid
  function   EventFunction @relation(fields: [functionId], references: [id], onDelete: Cascade)
  position   Int
  time       String? /// "18:00", local to the function
  title      String
  note       String?

  @@index([functionId, position])
}

// ---------------------------------------------------------------- Templates and designs

enum DesignFormat {
  ANIMATED
  ONE_PAGE
  TWO_PAGE
  CARD
  PHOTO
  STORY
  PRINT_PDF
  VIDEO
  CARTOON
  AI_VIDEO
}

enum TemplateStatus {
  ACTIVE
  HIDDEN   /// existing designs keep working, not offered for new ones
  RETIRED
}

/// Catalog of designs we offer. Rendering code lives in the frontend / renderer; this row says
/// what the template can do so the API can validate a design against it.
model Template {
  id            String         @id /// "sheesh-mahal", "ivory-marigold"
  format        DesignFormat
  title         String
  occasions     EventType[]
  version       Int            @default(1)
  minFunctions  Int            @default(0)
  maxFunctions  Int?           /// null = no limit
  /// { photos: 0..6, music: true, scripts: ["Latn","Deva"], aspectRatios: ["9:16"] }
  capabilities  Json
  /// JSON Schema for Design.customization (colors, wording, photo slots …)
  fieldSchema   Json
  isPremium     Boolean        @default(false)
  pricePaise    Int?
  status        TemplateStatus @default(ACTIVE)

  designs Design[]
}

enum RenderStatus {
  NOT_NEEDED /// live web formats
  PENDING
  RENDERING
  READY
  STALE      /// event changed since the last render
  FAILED
}

model Design {
  id              String       @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  eventId         String       @db.Uuid
  event   Event @relation(fields: [eventId], references: [id], onDelete: Cascade)
  templateId      String
  /// Pinned so our template updates never break a sent invitation.
  templateVersion Int
  name            String       @default("Main") /// "Main", "For office", "Groom's side"
  language        String       @default("en")
  side            Side         @default(NONE)   /// wording/name-order variant
  customization   Json         /// validated against Template.fieldSchema
  isDefault       Boolean      @default(false)
  createdAt       DateTime     @default(now()) @db.Timestamptz
  updatedAt       DateTime     @updatedAt @db.Timestamptz

  template Template      @relation(fields: [templateId], references: [id])
  renders  DesignRender[]
  links    InviteLink[]

  @@index([eventId])
}

/// A generated file (image, PDF, video) for one audience of one design.
model DesignRender {
  id            String       @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  designId      String       @db.Uuid
  design        Design       @relation(fields: [designId], references: [id], onDelete: Cascade)
  /// "all" or a group id: which functions are burned into the file.
  audienceKey   String
  eventRevision Int
  status        RenderStatus
  outputAssetId String?      @db.Uuid
  error         String?
  createdAt     DateTime     @default(now()) @db.Timestamptz
  finishedAt    DateTime?    @db.Timestamptz

  @@unique([designId, audienceKey, eventRevision])
}

// ---------------------------------------------------------------- Media and AI

enum AssetKind {
  IMAGE
  VIDEO
  AUDIO
  DOCUMENT
}

enum AssetSource {
  UPLOAD
  AI
  RENDER
}

enum AssetStatus {
  UPLOADING
  PROCESSING
  READY
  FAILED
  BLOCKED /// failed moderation
}

model MediaAsset {
  id          String      @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  eventId     String?     @db.Uuid
  event       Event?      @relation(fields: [eventId], references: [id], onDelete: Cascade)
  ownerId     String?     @db.Uuid
  kind        AssetKind
  source      AssetSource
  storageKey  String      @unique /// object storage key, never a public guessable path
  mimeType    String
  bytes       BigInt
  width       Int?
  height      Int?
  durationMs  Int?
  status      AssetStatus @default(UPLOADING)
  createdAt   DateTime    @default(now()) @db.Timestamptz

  @@index([eventId])
}

enum AiJobKind {
  CARTOON
  AI_PHOTO
  AI_VIDEO
}

enum JobStatus {
  QUEUED
  RUNNING
  SUCCEEDED
  FAILED
  CANCELLED
}

model AiJob {
  id                 String    @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  eventId            String    @db.Uuid
  designId           String?   @db.Uuid
  kind               AiJobKind
  inputs             Json      /// prompt, style, chosen options
  inputAssetIds      String[]  @db.Uuid
  /// The host confirmed they have consent to use the people's photos.
  consentConfirmedAt DateTime  @db.Timestamptz
  provider           String
  status             JobStatus @default(QUEUED)
  costCredits        Int       @default(0)
  outputAssetId      String?   @db.Uuid
  error              String?
  createdAt          DateTime  @default(now()) @db.Timestamptz
  finishedAt         DateTime? @db.Timestamptz

  @@index([eventId])
}

// ---------------------------------------------------------------- Guests and access

model GuestGroup {
  id       String  @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  eventId  String  @db.Uuid
  event   Event @relation(fields: [eventId], references: [id], onDelete: Cascade)
  name     String  /// "Close friends", "Far relatives"
  side     Side    @default(NONE)
  color    String?
  position Int

  functions GroupFunction[]
  members   GuestGroupMember[]
  links     InviteLink[]

  @@unique([eventId, name])
}

/// Group "Close friends" is invited to function "Haldi".
model GroupFunction {
  groupId    String @db.Uuid
  functionId String @db.Uuid

  group    GuestGroup    @relation(fields: [groupId], references: [id], onDelete: Cascade)
  function EventFunction @relation(fields: [functionId], references: [id], onDelete: Cascade)

  @@id([groupId, functionId])
}

model Guest {
  id             String   @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  eventId        String   @db.Uuid
  event   Event @relation(fields: [eventId], references: [id], onDelete: Cascade)
  name           String   /// "Verma family"
  salutation     String?  /// "Dear Verma ji & family"
  phone          String?  /// E.164; null for guests invited offline
  email          String?
  side           Side     @default(NONE)
  language       String?
  maxAdults      Int      @default(2)
  maxChildren    Int      @default(0)
  tags           String[]
  notes          String?  /// host-only
  invitedOffline Boolean  @default(false) /// printed card / phone call
  createdAt      DateTime @default(now()) @db.Timestamptz
  updatedAt      DateTime @updatedAt @db.Timestamptz

  groups    GuestGroupMember[]
  overrides GuestFunctionOverride[]
  links     InviteLink[]
  rsvps     Rsvp[]

  @@unique([eventId, phone])
  @@index([eventId])
}

model GuestGroupMember {
  guestId String @db.Uuid
  groupId String @db.Uuid

  guest Guest      @relation(fields: [guestId], references: [id], onDelete: Cascade)
  group GuestGroup @relation(fields: [groupId], references: [id], onDelete: Cascade)

  @@id([guestId, groupId])
}

enum OverrideAccess {
  ALLOW
  DENY
}

model GuestFunctionOverride {
  guestId    String         @db.Uuid
  functionId String         @db.Uuid
  access     OverrideAccess

  guest    Guest         @relation(fields: [guestId], references: [id], onDelete: Cascade)
  function EventFunction @relation(fields: [functionId], references: [id], onDelete: Cascade)

  @@id([guestId, functionId])
}

enum LinkKind {
  PERSONAL
  GROUP
  OPEN
}

model InviteLink {
  id          String    @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  eventId     String    @db.Uuid
  event   Event @relation(fields: [eventId], references: [id], onDelete: Cascade)
  /// Random, unguessable, in the URL: apnaite.in/i/<token>
  token       String    @unique
  kind        LinkKind
  guestId     String?   @db.Uuid /// PERSONAL
  groupId     String?   @db.Uuid /// GROUP
  /// OPEN links: explicit function list; empty = ALL_INVITEES functions only.
  functionIds String[]  @db.Uuid
  designId    String?   @db.Uuid /// null = event's default design
  label       String?   /// "Office WhatsApp group"
  expiresAt   DateTime? @db.Timestamptz
  maxRsvps    Int?      /// for GROUP/OPEN links that may be forwarded
  revokedAt   DateTime? @db.Timestamptz
  createdAt   DateTime  @default(now()) @db.Timestamptz

  guest  Guest?      @relation(fields: [guestId], references: [id], onDelete: Cascade)
  group  GuestGroup? @relation(fields: [groupId], references: [id], onDelete: Cascade)
  design Design?     @relation(fields: [designId], references: [id])

  @@index([eventId])
}

/// Coarse view tracking for "seen" ticks. No raw IP stored.
model LinkView {
  id        String   @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  linkId    String   @db.Uuid
  viewedAt  DateTime @default(now()) @db.Timestamptz
  visitorId String   /// hash of a random per-browser id, to count unique viewers

  @@index([linkId, viewedAt])
}

// ---------------------------------------------------------------- RSVP and guest features

enum RsvpSource {
  GUEST
  HOST /// host recorded a reply received by phone
}

model Rsvp {
  id              String     @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  eventId         String     @db.Uuid
  event   Event @relation(fields: [eventId], references: [id], onDelete: Cascade)
  guestId         String?    @db.Uuid /// null for GROUP/OPEN link replies
  guest           Guest?     @relation(fields: [guestId], references: [id], onDelete: SetNull)
  linkId          String     @db.Uuid
  respondentName  String
  respondentPhone String?
  note            String?
  source          RsvpSource @default(GUEST)
  submittedAt     DateTime   @default(now()) @db.Timestamptz
  updatedAt       DateTime   @updatedAt @db.Timestamptz

  functions RsvpFunction[]
  logistics RsvpLogistics?

  @@index([eventId])
}

enum Attendance {
  YES
  NO
  MAYBE
}

model RsvpFunction {
  rsvpId     String     @db.Uuid
  functionId String     @db.Uuid
  attendance Attendance
  adults     Int        @default(0)
  children   Int        @default(0)
  dietary    String?    /// "2 Jain, 1 vegan"

  rsvp     Rsvp          @relation(fields: [rsvpId], references: [id], onDelete: Cascade)
  function EventFunction @relation(fields: [functionId], references: [id], onDelete: Cascade)

  @@id([rsvpId, functionId])
}

/// Travel and stay details, for destination weddings.
model RsvpLogistics {
  rsvpId      String    @id @db.Uuid
  arrivalAt   DateTime? @db.Timestamptz
  arrivalBy   String?   /// "Train 12952, Jaipur Junction"
  departureAt DateTime? @db.Timestamptz
  needsPickup Boolean   @default(false)
  needsStay   Boolean   @default(false)
  rooms       Int?
  notes       String?

  rsvp Rsvp @relation(fields: [rsvpId], references: [id], onDelete: Cascade)
}

enum WishStatus {
  VISIBLE
  HIDDEN
}

model Wish {
  id           String     @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  eventId      String     @db.Uuid
  event   Event @relation(fields: [eventId], references: [id], onDelete: Cascade)
  guestId      String?    @db.Uuid
  linkId       String?    @db.Uuid
  name         String
  message      String
  mediaAssetId String?    @db.Uuid /// voice or video blessing
  status       WishStatus @default(VISIBLE)
  createdAt    DateTime   @default(now()) @db.Timestamptz

  @@index([eventId, createdAt])
}

/// "Sangeet moved to 8 pm" sent to the guests who can see that function.
model Announcement {
  id         String    @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  eventId    String    @db.Uuid
  event   Event @relation(fields: [eventId], references: [id], onDelete: Cascade)
  functionId String?   @db.Uuid
  message    String
  createdAt  DateTime  @default(now()) @db.Timestamptz
  sentAt     DateTime? @db.Timestamptz
}

enum Channel {
  WHATSAPP_MANUAL /// host taps "Send on WhatsApp", we only record it
  WHATSAPP_API
  SMS
  EMAIL
}

model Delivery {
  id        String   @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  eventId   String   @db.Uuid
  guestId   String   @db.Uuid
  linkId    String   @db.Uuid
  channel   Channel
  status    String   /// queued, sent, delivered, read, failed
  error     String?
  createdAt DateTime @default(now()) @db.Timestamptz

  @@index([eventId, guestId])
}

/// Who changed what, for co-hosts and support.
model AuditLog {
  id          String   @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  eventId     String   @db.Uuid
  actorUserId String?  @db.Uuid
  action      String   /// "function.updated", "guest.removed"
  data        Json?
  createdAt   DateTime @default(now()) @db.Timestamptz

  @@index([eventId, createdAt])
}
```

### Entity map

```mermaid
erDiagram
  User ||--o{ EventMember : "co-hosts"
  Event ||--o{ EventMember : ""
  Event ||--o{ EventPerson : "names on invite"
  Event ||--o{ Venue : ""
  Event ||--o{ EventFunction : "functions"
  Venue ||--o{ EventFunction : "held at"
  EventFunction ||--o{ FunctionScheduleItem : "timeline"
  Template ||--o{ Design : ""
  Event ||--o{ Design : "formats"
  Design ||--o{ DesignRender : "image/video per audience"
  Event ||--o{ GuestGroup : ""
  Event ||--o{ Guest : ""
  GuestGroup ||--o{ GroupFunction : "invited to"
  EventFunction ||--o{ GroupFunction : ""
  Guest ||--o{ GuestGroupMember : ""
  GuestGroup ||--o{ GuestGroupMember : ""
  Guest ||--o{ GuestFunctionOverride : "allow/deny"
  Event ||--o{ InviteLink : ""
  Guest ||--o{ InviteLink : "personal"
  GuestGroup ||--o{ InviteLink : "group"
  InviteLink ||--o{ Rsvp : ""
  Rsvp ||--o{ RsvpFunction : "per function"
  Event ||--o{ Wish : ""
  Event ||--o{ MediaAsset : ""
  Event ||--o{ AiJob : ""
```

### The guest view (what every renderer receives)

```ts
type InvitationView = {
  event: { id; type; title; story; timezone; language; status };
  design: { templateId; templateVersion; format; customization; side };
  people: { role; side; displayName; fullName; relation; photoUrl? }[];
  functions: {            // only the ones this link may see, in order
    id; kind; name; description;
    startsAt?; endsAt?; timeTbd; timezone;
    venue?: { name; address?; mapUrl?; lat?; lng? }; // address omitted if hidden until RSVP
    dressCode?; colorPalette?; schedule; status; statusNote; livestreamUrl?;
    rsvpDeadline?; myRsvp?;
  }[];
  viewer: { kind: "personal" | "group" | "open"; greeting?; maxAdults?; maxChildren? };
  features: { rsvp; wishes; gallery; calendar };
};
```

---

## 5. API (NestJS modules)

| Module | Main endpoints |
|---|---|
| `events` | `POST /events`, `GET/PATCH/DELETE /events/:id`, `POST /events/:id/publish`, `GET /events/mine` |
| `functions` | `POST/PATCH/DELETE /events/:id/functions/:fid`, `PUT /events/:id/functions/order` |
| `venues`, `people` | CRUD under the event |
| `templates` | `GET /templates?format=&occasion=` (public catalog) |
| `designs` | CRUD under the event, `POST /designs/:id/render` |
| `guests` | CRUD, `POST /events/:id/guests/import` (CSV / contacts), dedupe |
| `groups` | CRUD, `PUT /groups/:id/functions`, `PUT /guests/:id/overrides` |
| `links` | `POST /events/:id/links`, revoke, regenerate |
| `view` (public) | `GET /view/:token` → `InvitationView`, `GET /view/:token/calendar.ics` |
| `rsvps` | `POST/PATCH /view/:token/rsvp` (guest), `GET /events/:id/rsvps`, `GET /events/:id/headcount`, export CSV/XLSX |
| `wishes` | `POST /view/:token/wishes`, host moderation |
| `media` | `POST /media/uploads` (presigned URL), `POST /media/:id/complete` |
| `ai` | `POST /events/:id/ai-jobs`, `GET /ai-jobs/:id` |
| `announcements` | create, target, send |

Supporting pieces:

- **Object storage** (S3-compatible, e.g. Cloudflare R2) + CDN for photos/videos; uploads go
  straight from the browser with presigned URLs.
- **Job queue** (BullMQ + Redis) for renders, AI jobs, WhatsApp sends, reminders.
- **Renderer service**: headless Chromium for image/PDF, Remotion or FFmpeg for video.
- **Optimistic locking**: every PATCH sends the `revision` it edited; a stale one gets 409 so two
  co-hosts don't overwrite each other.

---

## 6. Build phases

| Phase | Scope | Result |
|---|---|---|
| **1. Event core** | Event, Person, Venue, Function (+ schedule), Template catalog for today's 10 designs, Design, OPEN link, manage token (no login) | Today's editors save to the server; short guest links; edit after sharing |
| **2. Guests & access** | Guest, Group, GroupFunction, overrides, PERSONAL/GROUP links, server-side filtering, WhatsApp manual send | "Friends see Haldi + Mehendi + Sangeet, relatives see the Wedding" |
| **3. RSVP** | Per-function RSVP, headcount dashboard, deadline, edit reply, host-entered replies, CSV/XLSX export | Caterer-ready numbers per function |
| **4. Media & guest features** | Uploads, PHOTO templates, wishes, gallery, calendar, announcements | Richer invitations, updates reach the right guests |
| **5. Generated formats** | Renderer service, STORY / PRINT_PDF / VIDEO, per-audience renders, stale detection | Status videos, printable cards with QR |
| **6. AI formats** | CARTOON, AI_VIDEO, consent, moderation, credits/payments | Premium formats |
| **Later** | Co-hosts and roles, multi-language, WhatsApp Business API, day-of mode, analytics | |

Phase 1 is designed with the full schema in mind, so later phases add tables instead of
reshaping existing ones. Today's two data shapes map in as follows:

| Today | New model |
|---|---|
| `BloomInvitation.names` | 2 × `EventPerson` (BRIDE, GROOM) |
| `weddingDate`, `venue`, `address`, `mapUrl` | `EventFunction` dates, `Venue` |
| `hostPhone` | `EventPerson` (CONTACT, showPhone) |
| `family` | `EventPerson` (PARENT …) + `Event.story` |
| `events[]` | `EventFunction[]` (+ `location` → own `Venue`, `subSchedule` → schedule items) |
| `galleryUrl` | `Design.customization` |
| `CardDetails` (title, date, time, venue, address, note, whatsapp) | Event title, one `EventFunction`, `Venue`, `story.note`, CONTACT person |

Old `#details=` links keep working: the page decodes them as today.

---

## 7. Edge cases

### Dates, times, places
- A function crosses midnight (Sangeet 9 pm – 2 am) → `endsAt` on the next day, shown as
  "till 2 am".
- Exact muhurat times ("4:37 am") and "time to be announced" (`timeTbd`, null `startsAt`).
- Destination wedding abroad: show venue-local time, with a note for guests in other timezones.
- Several functions at one venue; one function with no venue yet; "Our residence" where the
  address should be hidden until RSVP.
- Map links: Google short links, plus codes, pins without addresses, rural addresses.
- A function is postponed or cancelled after invites went out → banner on the invitation,
  announcement only to guests who could see it, RSVPs for it frozen.
- The whole event is cancelled (or a family bereavement) → gentle message, RSVPs closed, option
  to notify everyone.

### Content and designs
- A template supports at most N functions but the event has more → warn, paginate, or suggest
  another design.
- Very long names, Hindi/Tamil/Urdu scripts, mixed languages → templates declare supported
  scripts; fixed-size cards need text fitting and overflow checks.
- Name order and wording differ by side ("Ira weds Dhruv" vs "Dhruv weds Ira").
- We update a template → designs keep their pinned `templateVersion`.
- An event with zero functions (simple announcement or e-card).
- Event changed after a video or image was rendered → render marked stale, host asked to
  re-render; guests keep seeing the web page, which is always current.

### Access and links
- A guest in two groups → union of functions; overrides decide conflicts.
- A guest moved to another group after the link was sent → their link reflects it immediately.
- A personal link forwarded to someone else → RSVP shows "Replying as Verma family — not you?";
  host can regenerate the link; optional OTP check before RSVP.
- A group link forwarded widely → `maxRsvps`, expiry, revocation; host sees unexpected names.
- Restricted function leaks through link previews, calendar files, rendered images, design text,
  or embedded pages → all outputs use the filtered view (§3).
- A guest removed after the invite was sent → link revoked; page says the invitation is no
  longer available, without naming functions.
- The same phone number added by both families → dedupe across sides, merge or link.
- Guests without phones (elderly relatives, printed cards) → `invitedOffline`, host records the
  RSVP.
- Household vs individuals: party size limits, children counted separately.
- RSVP after the deadline, changing an RSVP, RSVP for a function the link can't see (rejected),
  function over capacity.

### Hosts and accounts
- A host without login loses the manage link → recovery by verifying the host phone with OTP;
  encourage claiming the event into an account.
- Claiming an anonymous event after logging in.
- Two co-hosts editing at once → revision check, 409 on conflict.
- Co-host leaves or is removed; owner transfer.

### Media and AI
- Big videos, HEIC photos, slow uploads on mobile data, processing failures, retries.
- Strip EXIF location from uploaded photos (privacy).
- AI jobs fail or take long → queue status, refund credits on failure.
- Consent: AI cartoons/videos of real people need the host's confirmation; moderation for
  uploads and outputs; never generate from photos of minors without care.
- Storage costs: delete renders that are stale and unused; limits per event.

### Abuse, privacy, reliability
- Someone uses the platform for spam or phishing invites → rate limits on creation, a "Report"
  link on every invitation, takedown.
- Guest lists hold other people's phone numbers (India's DPDP Act): clear purpose, host can
  export and delete, delete event data some months after the event.
- Guest pages must work on low-end Android, slow 3G, and inside WhatsApp's in-app browser;
  animated designs need a lightweight fallback.
- Link previews must not show private details (address, phone).

---

## 8. Feature ideas

**For hosts**
- Guest list import from phone contacts, CSV or Excel; groups, tags, sides.
- One-tap WhatsApp send per guest with a personal greeting, and "seen" ticks.
- Headcount per function, with adults/children and food preferences; export for caterers.
- Reminders to guests who haven't replied, a few days before the RSVP deadline.
- Announcements ("Baraat leaves at 6 pm sharp") to just the affected guests.
- Co-hosts: parents or siblings manage their side's guests.
- Save-the-date first, full invitation later, on the same link.
- Several designs per event: animated for family, simple card for office, video for status.
- Printable cards with a QR code to the RSVP page.
- Seating or table assignment for the reception (later).

**For guests**
- Only the functions they're invited to, with their name in the greeting.
- Per-function RSVP with headcount; change the reply later.
- Add to calendar, directions, parking notes, contact person per function.
- Dress code with color swatches.
- Travel and stay form (arrival train/flight, pickup, rooms) for destination weddings.
- Wishes and voice/video blessings; photo uploads after the event via a QR at the venue.
- Livestream link for relatives abroad; "happening now" day-of view with the live schedule.
- Invitation in their language (English, Hindi, regional).

**Business**
- Premium templates, AI formats and extra renders paid per event or with credits.
- Vendor contacts (caterer, decorator) sharing the headcount view (later).
- UPI shagun / gift registry: optional and sensitive, only if families want it.

---

## 9. Open decisions

1. **Login for guest lists.** Quick single-link invitations can stay login-free, but guest lists
   hold other people's phone numbers and RSVPs. Recommendation: require phone login for phase 2
   features (guests, groups, personal links); keep phase 1 login-free with a manage link.
2. **Guest link format.** Recommendation: `/i/<token>`. One short link per audience; the design
   comes from the link, so the host can switch designs without new links. (Today's sample pages
   move to `/designs/<id>/preview`.)
3. **Who renders video and AI.** In-house renderer (Remotion/FFmpeg on our servers) vs a
   provider. Decide at phase 5.
4. **Sides.** Model bride/groom sides from the start (recommended for Indian weddings), even if
   the first UI ignores them.
5. **Data retention.** How long after the event guest data is kept (suggest 6–12 months, then
   deleted unless the host extends it).

---

## 10. Phase 1 as built

What phase 1 changed from the plan above, and why.

- **Tables.** Phase 1 has `Event`, `EventMember`, `EventPerson`, `Venue`, `EventFunction`,
  `FunctionScheduleItem`, `Template`, `Design` and `InviteLink` (migration `add_events`). Guest,
  RSVP, media and AI tables come with their phases. Columns not needed yet (cover images, RSVP
  deadlines, capacities, colour palettes) are left for later migrations.
- **Function times.** A function stores `date` plus `startTime`/`endTime` as wall-clock values in
  the event's time zone, not `startsAt` timestamps. A wedding at 5:30 pm in Udaipur is 5:30 pm on
  every guest's invitation, and "time to be announced" is simply a missing time.
- **Main venue.** `Event.primaryVenueId` points at the main venue; functions held elsewhere have
  their own `Venue`.
- **API names.** Guests read `GET /api/invites/:token`. Hosts replace content with `PUT
  /api/events/:id` (the whole invitation, with the `revision` they loaded).
- **Links.** Guest links are `/i/<12-character token>`. Tokens use letters and digits only, so they
  never clash with design samples, which stay at `/i/<design id>` (every design id has a hyphen).
  Old `#details=` links keep working.
- **Edit links** are `/manage/<event id>#key=<manage token>`. The key is after `#`, so it stays in
  the browser and out of server logs and link previews.
- **Link previews** for saved invitations show only the design artwork, never names or places.
- **Changing design** after sharing is not possible yet; `PUT` keeps the template.
- **Deleting** marks the event deleted: `status` becomes `DELETED` and `deletedAt` records when
  (migration `soft_delete_events`). Nothing is removed from the database. Guest links, the edit
  link, guest management and My invitations all treat a deleted event as not found (404), so
  for hosts and guests it is gone. Deleted events still count towards the rate limit.
  Create the migration with `npm run prisma:migrate:dev -- --name soft_delete_events`.
- **Rate limit.** 20 new invitations per client address per hour. Behind the Next.js `/api`
  proxy every request has the Next server's address, so the limit is shared until a trusted
  proxy reports client addresses (`TRUST_PROXY_HOPS`).

Mapping from today's editors (done in the web app, `features/invitations/events/adapters.ts`):

| Editor field | Saved as |
| --- | --- |
| Animated: two names, formal names | 2 `EventPerson` with role `CELEBRANT` (`fullName`) |
| Animated: family line, blessings | `Event.story.family` |
| Host WhatsApp number | `EventPerson` with role `CONTACT`, `showPhone` |
| Venue, address, map link | Main `Venue` |
| Each function: name, date, time, note, dress code | `EventFunction` (`kind` guessed from the name) |
| Function location | Its own `Venue` |
| Function sub-schedule | One `FunctionScheduleItem` |
| Photo album link | `Design.customization.galleryUrl` |
| Card: title, date, time, venue, address, note | Event title, one function named after the occasion, main venue, `story.note` |

## 11. Phase 2 as built

Guests, groups and who sees which function (migration `add_guests`).

- **Tables.** `GuestGroup` (name unique per event), `GroupFunction`, `Guest` (phone unique per
  event, E.164), `GuestGroupMember`, `GuestFunctionOverride` (`ALLOW` / `DENY`) and `Delivery`.
  `InviteLink` gained `guestId` / `groupId` and open tracking (`firstOpenedAt`, `lastOpenedAt`,
  `openCount`). There is no separate RSVP-party table yet; `maxAdults` / `maxChildren` sit on the
  guest until phase 3 needs more.
- **The rule**, in one place (`src/events/visibility.ts`), used by the guest page and the host's
  list:

  ```
  sees = ALL_INVITEES functions ∪ functions of the viewer's groups ∪ ALLOW − DENY
  ```

  The open link sees only `ALL_INVITEES` functions; a group link adds that group's functions; a
  personal link applies the guest's groups and overrides. A guest's page never contains hidden
  functions, group names, other guests or notes. Personal links add a `viewer` with the greeting
  and allowed party size.
- **Stable function ids.** Saving the invitation used to recreate its functions, which would
  have dropped every group and override. Functions now keep their id: the editors create a UUID
  for each new function and send it back on every save, `PUT` updates functions by id, removes the
  ones left out, and never changes a function's audience. An id from another invitation is a 400.
- **Access** is the same as phase 1: the manage token or an owner's login. Wrong tokens, other
  events' ids and unknown items are all 404.
- **Adding guests** takes one guest or a pasted list (up to 500 a request, 2000 an event). A phone
  number already on the list is skipped and reported, so pasting the same list twice is safe.
- **New link** revokes a guest's or group's link and issues another, for a link forwarded to the
  wrong people. Removing a guest or group kills its link at once.
- **Sent / opened.** "Send on WhatsApp" opens `wa.me` with the personal link and records a
  `Delivery` (`WHATSAPP_MANUAL`). The guest page reports an open with
  `POST /api/invites/:token/opened` after it loads in a browser, so WhatsApp's link preview doesn't
  count as an open.
- **No functions.** If a link may see no function yet (everything restricted, guest in no group),
  the page says the hosts will share details soon instead of failing.

Endpoints (all under `/api/events/:id`, manage token or owner):

| Endpoint | What |
| --- | --- |
| `GET guests` | Functions with audience, the open link, groups, guests, and what each link sees |
| `PATCH functions/:functionId` | `{ audience: "ALL_INVITEES" \| "RESTRICTED" }` |
| `POST groups`, `PATCH groups/:id`, `DELETE groups/:id` | Groups and their functions |
| `POST groups/:id/new-link` | Replace a group's link |
| `POST guests` | `{ guests: [...] }`; returns `created` and `skipped` |
| `PATCH guests/:id`, `DELETE guests/:id` | Change or remove a guest (lists sent replace old ones) |
| `POST guests/:id/new-link` | Replace a guest's link |
| `POST guests/:id/sent` | Record a manual send |

The web app's edit page has two tabs: **Invitation** (the editor) and **Guests & links**
(`features/invitations/events/guests-panel.tsx`).
