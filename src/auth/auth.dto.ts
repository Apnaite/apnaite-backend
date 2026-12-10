/**
 * Request and response shapes of /api/auth, for the Swagger docs. The controller still
 * checks every field itself (see auth.controller.ts), so these classes only describe them.
 */
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";

export class RequestCodeDto {
  @ApiProperty({
    description: "Mobile number. Without a country code, +91 is assumed.",
    example: "98765 43210",
  })
  phone!: string;
}

export class RequestCodeResponseDto {
  @ApiProperty({ description: "The number the code was sent to, in E.164.", example: "+919876543210" })
  phone!: string;

  @ApiProperty({ example: 600 })
  expiresInSeconds!: number;

  @ApiProperty({ description: "When the user may ask for another code.", example: 30 })
  resendAfterSeconds!: number;
}

export class VerifyCodeDto {
  @ApiProperty({ example: "+919876543210" })
  phone!: string;

  @ApiProperty({ description: "The 6-digit code.", example: "123456", pattern: "^\\d{6}$" })
  code!: string;

  @ApiPropertyOptional({
    description: "Saved only when this creates the account (sign up).",
    example: "Ira Sharma",
    maxLength: 60,
  })
  name?: string;
}

export class UpdateMeDto {
  @ApiProperty({ example: "Ira Sharma", minLength: 1, maxLength: 60 })
  name!: string;
}

export class UserDto {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ example: "+919876543210" })
  phone!: string;

  @ApiProperty({ type: String, nullable: true, example: "Ira Sharma" })
  name!: string | null;

  @ApiProperty()
  createdAt!: Date;
}

export class UserResponseDto {
  @ApiProperty({ type: UserDto })
  user!: UserDto;
}

export class VerifyCodeResponseDto extends UserResponseDto {
  @ApiProperty({ description: "True when this call created the account." })
  isNewUser!: boolean;

  @ApiProperty({ description: "True when the app should ask for a name (PATCH /auth/me)." })
  needsName!: boolean;
}

export class ErrorDto {
  @ApiProperty({ example: 400 })
  statusCode!: number;

  @ApiProperty({ example: "Enter a valid mobile number." })
  message!: string;

  @ApiPropertyOptional({ description: "Only on 429: seconds to wait.", example: 30 })
  retryAfterSeconds?: number;
}
