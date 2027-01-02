/**
 * Request and response shapes of /api/events, /api/invites and /api/templates, for the
 * Swagger docs. The controllers check every field themselves (see event-input.ts).
 */
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  DesignFormat,
  EventStatus,
  EventType,
  FunctionKind,
  FunctionStatus,
  LinkKind,
  MemberRole,
  PersonRole,
} from "../generated/prisma/enums.js";
import { limits } from "./event-input.js";

export class VenueDto {
  @ApiProperty({ example: "The Champa Pavilion", maxLength: limits.venueName })
  name!: string;

  @ApiPropertyOptional({ example: "Fateh Sagar Road, Udaipur", maxLength: limits.address, nullable: true })
  address?: string | null;

  @ApiPropertyOptional({
    description: "A Google Maps link (maps.app.goo.gl, maps.google.com or google.com/maps).",
    example: "https://maps.app.goo.gl/abc123",
    nullable: true,
  })
  mapUrl?: string | null;
}

export class PersonDto {
  @ApiProperty({
    enum: PersonRole,
    description: "Animated wedding designs need exactly two CELEBRANT people: the couple.",
  })
  role!: PersonRole;

  @ApiProperty({ example: "Ira", maxLength: limits.personName })
  displayName!: string;

  @ApiPropertyOptional({ example: "Ira Sharma", nullable: true })
  fullName?: string | null;

  @ApiPropertyOptional({ example: "Daughter of Mrs & Mr Anil Sharma", nullable: true })
  relation?: string | null;

  @ApiPropertyOptional({
    description: "With country code. Guests see it only when showPhone is true.",
    example: "+91 98765 43210",
    nullable: true,
  })
  phone?: string | null;

  @ApiPropertyOptional({ default: false })
  showPhone?: boolean;
}

export class ScheduleItemDto {
  @ApiPropertyOptional({ example: "18:00", nullable: true })
  time?: string | null;

  @ApiProperty({ example: "Baraat arrives", maxLength: limits.scheduleTitle })
  title!: string;

  @ApiPropertyOptional({ nullable: true })
  note?: string | null;
}

export class FunctionDto {
  @ApiPropertyOptional({
    format: "uuid",
    description:
      "Send it back when editing so the function keeps its guest access. A new function may " +
      "bring its own UUID; leave it out to let the server pick one.",
  })
  id?: string;

  @ApiProperty({ example: "Mehendi & chai", maxLength: limits.functionName })
  name!: string;

  @ApiPropertyOptional({ enum: FunctionKind, description: "Guessed from the name when left out." })
  kind?: FunctionKind;

  @ApiProperty({ example: "2027-02-20", description: "YYYY-MM-DD, in the event's time zone." })
  date!: string;

  @ApiProperty({ example: "16:00", description: "HH:mm, 24-hour." })
  startTime!: string;

  @ApiPropertyOptional({ example: "19:00", nullable: true, description: "Earlier than startTime = next day." })
  endTime?: string | null;

  @ApiPropertyOptional({ example: "Henna, music and evening chai.", nullable: true })
  description?: string | null;

  @ApiPropertyOptional({ example: "Shades of green", nullable: true })
  dressCode?: string | null;

  @ApiPropertyOptional({ type: VenueDto, nullable: true, description: "Leave out for the main venue." })
  location?: VenueDto | null;

  @ApiPropertyOptional({ type: [ScheduleItemDto] })
  schedule?: ScheduleItemDto[];
}

export class FamilyDto {
  @ApiProperty({ example: "Together with the Sharma and Mehta families" })
  hosts!: string;

  @ApiProperty({ type: [String], minItems: 2, maxItems: 2, example: ["With the blessings of", "Smt. Kamla Devi"] })
  blessings!: [string, string];
}

export class StoryDto {
  @ApiPropertyOptional({ type: FamilyDto, description: "Animated designs only." })
  family?: FamilyDto;

  @ApiPropertyOptional({ example: "Join us for the pheras at sunset.", maxLength: limits.note })
  note?: string;

  @ApiPropertyOptional({ example: "A shuttle leaves the hotel at 4 pm.", maxLength: limits.travel })
  travel?: string;
}

export class CustomizationDto {
  @ApiPropertyOptional({ enum: ["bride", "groom"], description: "Whose name appears first in the animated editor. Hidden from guests." })
  invitingSide?: "bride" | "groom";

  @ApiPropertyOptional({
    description: "Show names and the date on link previews. Defaults to true for new animated invitations. Omit on edit to keep the saved setting. Older invitations without a setting stay private.",
  })
  showPreviewDetails?: boolean;

  @ApiPropertyOptional({ example: "https://photos.app.goo.gl/xyz", description: "Animated designs only." })
  galleryUrl?: string;

  @ApiPropertyOptional({
    example: "mogra",
    maxLength: limits.music,
    description: "Track slug from this template or none for silence. Omit to pin the default on creation or keep the saved music on edit.",
  })
  music?: string;
}

export class EventContentDto {
  @ApiProperty({ example: "Ira & Dhruv", maxLength: limits.title })
  title!: string;

  @ApiPropertyOptional({ example: "2027-02-21", nullable: true, description: "Main date shown on covers." })
  date?: string | null;

  @ApiPropertyOptional({ example: "Asia/Kolkata", default: "Asia/Kolkata" })
  timezone?: string;

  @ApiPropertyOptional({ type: StoryDto, nullable: true })
  story?: StoryDto | null;

  @ApiProperty({ type: [PersonDto] })
  people!: PersonDto[];

  @ApiProperty({ type: VenueDto, description: "The main venue. Address required." })
  venue!: VenueDto;

  @ApiProperty({ type: [FunctionDto], description: "In order. Two-page cards take exactly one." })
  functions!: FunctionDto[];

  @ApiPropertyOptional({ type: CustomizationDto })
  customization?: CustomizationDto;
}

export class CreateEventDto extends EventContentDto {
  @ApiProperty({ format: "uuid", description: "An animated or two-page template id from GET /api/templates." })
  templateId!: string;
}

export class ReplaceEventDto extends EventContentDto {
  @ApiProperty({ example: 1, description: "The revision you loaded. A newer one on the server gives 409." })
  revision!: number;
}

export class LinkPreviewDto {
  @ApiProperty({ minimum: 1, description: "Send the revision you loaded. The response includes the new revision." })
  revision!: number;

  @ApiProperty({ description: "Allow names and the date on link previews." })
  showPreviewDetails!: boolean;
}

export class ManageLinkDto {
  @ApiProperty({
    description: "Lets this host edit without an account. Returned only once. Keep it private.",
    example: "Zr4x1pA3dS0kqL8vYw2mN6tH9bC5eF7gJ1uV3oI0aXs",
  })
  manageToken!: string;
}

export class CreateEventResponseDto extends ManageLinkDto {
  @ApiProperty({ format: "uuid" })
  eventId!: string;

  @ApiProperty({ example: "k7f3x9qm2a4b", description: "Guests open /i/<linkToken>." })
  linkToken!: string;

  @ApiProperty({ example: 1 })
  revision!: number;
}

export class FunctionViewDto extends FunctionDto {
  @ApiProperty({ enum: FunctionStatus })
  status!: FunctionStatus;

  @ApiPropertyOptional({ nullable: true, example: "Moved indoors because of rain" })
  statusNote!: string | null;
}

export class AudioTrackDto {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ example: "mogra" })
  slug!: string;

  @ApiProperty({ example: "Mogra" })
  title!: string;

  @ApiProperty({ example: "/music/mogra.mp3" })
  url!: string;

  @ApiProperty({ example: 49, minimum: 1 })
  durationSeconds!: number;

  @ApiProperty()
  isDefault!: boolean;

  @ApiProperty()
  isVisible!: boolean;
}

export class ManagedEventDto extends EventContentDto {
  @ApiProperty({ description: "The current session owns this invitation and may replace its private edit link." })
  canRotateManageLink!: boolean;

  @ApiProperty({ type: [AudioTrackDto], description: "Available choices plus the saved track, even if retired." })
  audioTracks!: AudioTrackDto[];

  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ format: "uuid" })
  templateId!: string;

  @ApiProperty({ example: "sheesh-mahal" })
  templateSlug!: string;

  @ApiProperty({ enum: EventStatus })
  status!: EventStatus;

  @ApiProperty({ example: 3 })
  revision!: number;

  @ApiProperty({ example: "k7f3x9qm2a4b", nullable: true })
  linkToken!: string | null;

  @ApiProperty({ type: [FunctionViewDto] })
  declare functions: FunctionViewDto[];

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;
}

class ViewTemplateDto {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ example: "sheesh-mahal" })
  slug!: string;

  @ApiProperty({ enum: DesignFormat })
  format!: DesignFormat;

  @ApiProperty({ example: 1 })
  version!: number;
}

class ViewLinkDto {
  @ApiProperty({ enum: LinkKind })
  kind!: LinkKind;
}

class ViewEventDto {
  @ApiProperty({ enum: EventType })
  type!: EventType;

  @ApiProperty({ enum: EventStatus })
  status!: EventStatus;

  @ApiProperty()
  revision!: number;
}

export class InvitationViewDto extends EventContentDto {
  @ApiProperty({ type: [AudioTrackDto], description: "Only the saved track. Empty for silence." })
  audioTracks!: AudioTrackDto[];

  @ApiProperty({ type: ViewTemplateDto })
  template!: ViewTemplateDto;

  @ApiProperty({ type: ViewLinkDto })
  link!: ViewLinkDto;

  @ApiProperty({ type: ViewEventDto })
  event!: ViewEventDto;

  @ApiProperty({ type: [FunctionViewDto] })
  declare functions: FunctionViewDto[];
}

export class MyEventDto extends LinkPreviewDto {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty({ enum: EventType })
  type!: EventType;

  @ApiProperty({ enum: EventStatus })
  status!: EventStatus;

  @ApiProperty({ nullable: true, example: "2027-02-21" })
  date!: string | null;

  @ApiProperty({ enum: MemberRole })
  role!: MemberRole;

  @ApiProperty({ format: "uuid", nullable: true })
  templateId!: string | null;

  @ApiProperty({ example: "sheesh-mahal", nullable: true })
  templateSlug!: string | null;

  @ApiProperty({ nullable: true })
  linkToken!: string | null;

  @ApiProperty()
  createdAt!: Date;
}

export class TemplateDto {
  @ApiProperty({ description: "Display total including starter likes", minimum: 0 })
  likeCount!: number;

  @ApiProperty({ description: "Display-only starting count included in likeCount", minimum: 0 })
  starterLikes!: number;

  @ApiProperty({ type: [AudioTrackDto], description: "Active visible choices and the active default, in display order." })
  audioTracks!: AudioTrackDto[];

  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ example: "sheesh-mahal" })
  slug!: string;

  @ApiProperty({ enum: DesignFormat })
  format!: DesignFormat;

  @ApiProperty({ example: "Sheesh Mahal" })
  title!: string;

  @ApiProperty({ enum: EventType, isArray: true })
  occasions!: EventType[];

  @ApiProperty({ example: 1 })
  version!: number;

  @ApiProperty({ example: 1 })
  minFunctions!: number;

  @ApiProperty({ example: 6, nullable: true })
  maxFunctions!: number | null;

  @ApiProperty({ example: { celebrants: 2, family: true, gallery: true } })
  rules!: Record<string, unknown>;
}
