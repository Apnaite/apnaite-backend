/** Request and response shapes of /api/me/drafts and /api/me/viewed, for the Swagger docs. */
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";

export const draftLimits = {
  title: 120,
  /** Characters of the details as JSON. The largest editor (six functions, all fields) is ~4,000. */
  details: 20_000,
} as const;

export class DraftSummaryDto {
  @ApiProperty({ format: "uuid" })
  templateId!: string;

  @ApiProperty({ example: "lotus-dawn" })
  templateSlug!: string;

  @ApiProperty({ example: "Lotus Dawn" })
  templateTitle!: string;

  @ApiProperty({ example: "Ira & Dhruv", nullable: true })
  title!: string | null;

  @ApiProperty()
  updatedAt!: Date;
}

export class DraftDto extends DraftSummaryDto {
  @ApiProperty({
    description: "The editor's fields as typed. Not checked: may be incomplete.",
    example: { names: ["Ira", ""], weddingDate: "2027-02-21" },
  })
  details!: Record<string, unknown>;
}

export class DraftResponseDto {
  @ApiProperty({ type: DraftDto, nullable: true, description: "Null when there is no draft." })
  draft!: DraftDto | null;
}

export class SaveDraftDto {
  @ApiPropertyOptional({ example: "Ira & Dhruv", maxLength: draftLimits.title, nullable: true })
  title?: string | null;

  @ApiProperty({
    description: `The editor's fields as typed. Up to ${draftLimits.details} characters as JSON.`,
    example: { names: ["Ira", ""], weddingDate: "2027-02-21" },
  })
  details!: Record<string, unknown>;
}

export class ViewedDesignDto {
  @ApiProperty({ format: "uuid" })
  templateId!: string;

  @ApiProperty({ example: "lotus-dawn" })
  templateSlug!: string;

  @ApiProperty({ example: "Lotus Dawn" })
  templateTitle!: string;

  @ApiProperty()
  viewedAt!: Date;
}
