import { ApiProperty } from "@nestjs/swagger";
import { LinkKind } from "../generated/prisma/enums.js";
import { guestLimits } from "./guest-input.js";
import { FunctionSummaryDto } from "./guests.dto.js";

class RsvpAnswerDto {
  @ApiProperty({ format: "uuid" })
  functionId!: string;

  @ApiProperty({ type: "integer", minimum: 0, maximum: guestLimits.people })
  adults!: number;

  @ApiProperty({ type: "integer", minimum: 0, maximum: guestLimits.people })
  children!: number;
}

export class RsvpInputDto {
  @ApiProperty({ example: "Verma family", maxLength: guestLimits.guestName })
  name!: string;

  @ApiProperty({ example: "See you soon!", maxLength: guestLimits.notes })
  wish!: string;

  @ApiProperty({ type: [RsvpAnswerDto], description: "One per visible function. Zero adults and children means declined." })
  answers!: RsvpAnswerDto[];
}

export class RsvpReplyDto extends RsvpInputDto {
  @ApiProperty({ format: "date-time" })
  updatedAt!: string;
}

export class RsvpHouseholdDto {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ enum: LinkKind })
  kind!: LinkKind;

  @ApiProperty()
  name!: string;

  @ApiProperty({ type: String, nullable: true })
  phone!: string | null;

  @ApiProperty({ type: String, nullable: true })
  linkToken!: string | null;

  @ApiProperty({ type: [String], format: "uuid" })
  seesFunctionIds!: string[];

  @ApiProperty({ type: RsvpReplyDto, nullable: true })
  reply!: RsvpReplyDto | null;
}

export class RsvpDashboardDto {
  @ApiProperty({ type: [FunctionSummaryDto] })
  functions!: FunctionSummaryDto[];

  @ApiProperty({ type: [RsvpHouseholdDto] })
  households!: RsvpHouseholdDto[];
}
