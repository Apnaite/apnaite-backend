/** Request and response shapes of the guest-list endpoints, for the Swagger docs. */
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { FunctionAudience, FunctionKind, OverrideAccess, Side } from "../generated/prisma/enums.js";
import { guestLimits } from "./guest-input.js";

export class AudienceDto {
  @ApiProperty({
    enum: FunctionAudience,
    description: "ALL_INVITEES: every link shows it. RESTRICTED: only the groups and guests given it.",
  })
  audience!: FunctionAudience;
}

export class GroupInputDto {
  @ApiProperty({ example: "Close friends", maxLength: guestLimits.groupName })
  name!: string;

  @ApiPropertyOptional({ enum: Side, default: Side.NONE })
  side?: Side;

  @ApiPropertyOptional({ type: [String], format: "uuid", description: "Functions this group sees." })
  functionIds?: string[];
}

export class OverrideDto {
  @ApiProperty({ format: "uuid" })
  functionId!: string;

  @ApiProperty({ enum: OverrideAccess, description: "ALLOW adds the function, DENY removes it." })
  access!: OverrideAccess;
}

export class GuestInputDto {
  @ApiProperty({ example: "Verma family", maxLength: guestLimits.guestName })
  name!: string;

  @ApiPropertyOptional({ example: "Dear Verma ji & family", nullable: true })
  salutation?: string | null;

  @ApiPropertyOptional({ example: "98765 43210", nullable: true, description: "+91 is assumed without a code." })
  phone?: string | null;

  @ApiPropertyOptional({ enum: Side })
  side?: Side;

  @ApiPropertyOptional({ default: 2, minimum: 1, maximum: guestLimits.people })
  maxAdults?: number;

  @ApiPropertyOptional({ default: 0, minimum: 0, maximum: guestLimits.people })
  maxChildren?: number;

  @ApiPropertyOptional({ nullable: true, description: "Only hosts see notes." })
  notes?: string | null;

  @ApiPropertyOptional({ type: [String], format: "uuid" })
  groupIds?: string[];

  @ApiPropertyOptional({ type: [OverrideDto] })
  overrides?: OverrideDto[];
}

export class NewGuestsDto {
  @ApiProperty({ type: [GuestInputDto], description: `One guest or a pasted list, up to ${guestLimits.guestsPerRequest}.` })
  guests!: GuestInputDto[];
}

class CreatedGuestDto {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty()
  name!: string;
}

class SkippedGuestDto {
  @ApiProperty()
  name!: string;

  @ApiProperty()
  phone!: string;

  @ApiProperty({ description: "The guest already on the list with this number." })
  existingGuest!: string;
}

export class NewGuestsResponseDto {
  @ApiProperty({ type: [CreatedGuestDto] })
  created!: CreatedGuestDto[];

  @ApiProperty({ type: [SkippedGuestDto], description: "Phone numbers already on the list." })
  skipped!: SkippedGuestDto[];
}

export class LinkTokenDto {
  @ApiProperty({ example: "k7f3x9qm2a4b" })
  linkToken!: string;
}

export class SentDto {
  @ApiProperty()
  lastSentAt!: Date;
}

export class FunctionSummaryDto {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ enum: FunctionKind })
  kind!: FunctionKind;

  @ApiProperty({ nullable: true, example: "2027-02-20" })
  date!: string | null;

  @ApiProperty({ nullable: true, example: "16:00" })
  startTime!: string | null;

  @ApiProperty({ enum: FunctionAudience })
  audience!: FunctionAudience;
}

class LinkStateDto {
  @ApiProperty({ nullable: true, example: "k7f3x9qm2a4b" })
  linkToken!: string | null;

  @ApiProperty({ nullable: true })
  firstOpenedAt!: Date | null;

  @ApiProperty({ nullable: true })
  lastOpenedAt!: Date | null;

  @ApiProperty()
  openCount!: number;
}

class OpenLinkDto {
  @ApiProperty({ nullable: true })
  linkToken!: string | null;

  @ApiProperty({ type: [String], description: "Functions anyone with the open link sees." })
  seesFunctionIds!: string[];
}

class GroupDto extends LinkStateDto {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ enum: Side })
  side!: Side;

  @ApiProperty({ type: [String] })
  functionIds!: string[];

  @ApiProperty()
  guestCount!: number;

  @ApiProperty({ type: [String], description: "Functions the group link shows." })
  seesFunctionIds!: string[];
}

class GuestDto extends LinkStateDto {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ nullable: true })
  salutation!: string | null;

  @ApiProperty({ nullable: true, example: "+919876543210" })
  phone!: string | null;

  @ApiProperty({ enum: Side })
  side!: Side;

  @ApiProperty()
  maxAdults!: number;

  @ApiProperty()
  maxChildren!: number;

  @ApiProperty({ nullable: true })
  notes!: string | null;

  @ApiProperty({ type: [String] })
  groupIds!: string[];

  @ApiProperty({ type: [OverrideDto] })
  overrides!: OverrideDto[];

  @ApiProperty({ type: [String], description: "Functions this guest's link shows." })
  seesFunctionIds!: string[];

  @ApiProperty({ nullable: true })
  lastSentAt!: Date | null;
}

class FunctionLinkDto {
  @ApiProperty({ enum: ["ALL", "FRIENDS", "MAIN"] })
  kind!: "ALL" | "FRIENDS" | "MAIN";

  @ApiProperty({ type: [String], format: "uuid" })
  functionIds!: string[];

  @ApiProperty()
  linkToken!: string;
}

export class FunctionLinksDto {
  @ApiProperty({ type: [FunctionLinkDto] })
  links!: FunctionLinkDto[];
}

export class GuestListDto {
  @ApiProperty({ type: [FunctionSummaryDto] })
  functions!: FunctionSummaryDto[];

  @ApiProperty({ type: OpenLinkDto })
  openLink!: OpenLinkDto;

  @ApiProperty({ type: [GroupDto] })
  groups!: GroupDto[];

  @ApiProperty({ type: [GuestDto] })
  guests!: GuestDto[];
}
