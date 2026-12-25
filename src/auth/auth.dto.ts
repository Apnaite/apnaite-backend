/**
 * Request and response shapes of /api/auth, for the Swagger docs. The controller still
 * checks every field itself (see auth.controller.ts), so these classes only describe them.
 */
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { UserType } from "../generated/prisma/enums.js";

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

  @ApiProperty({
    description: "The 6-digit code. In development it is always 111111 (DEV_OTP_CODE).",
    example: "111111",
    pattern: "^\\d{6}$",
  })
  code!: string;

  @ApiPropertyOptional({
    description: "Saved only when this creates the account (sign up).",
    example: "Ira Sharma",
    maxLength: 60,
  })
  name?: string;
}

export class GoogleSignInDto {
  @ApiProperty({ description: "The ID token (`credential`) from Google's sign-in button." })
  credential!: string;
}

export class UpdateMeDto {
  @ApiProperty({ example: "Ira Sharma", minLength: 1, maxLength: 60 })
  name!: string;
}

export class UserDto {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({
    enum: UserType,
    description: "ANONYMOUS: made on a visitor's first save, not signed in yet.",
  })
  type!: UserType;

  @ApiProperty({ type: String, example: "+919876543210", nullable: true, description: "Null when ANONYMOUS or signed up with Google." })
  phone!: string | null;

  @ApiProperty({ type: String, nullable: true, example: "Ira Sharma" })
  name!: string | null;

  @ApiProperty()
  createdAt!: Date;
}

export class UserResponseDto {
  @ApiProperty({ type: UserDto })
  user!: UserDto;
}

export class SignInResponseDto extends UserResponseDto {
  @ApiProperty({
    description: "Session token. Send it as `Authorization: Bearer <accessToken>`; browsers also get it as a cookie.",
    example: "rOQAAmrWpxLNvjVQCzom9Y5wI7zy9eiym80rqGYvBa8",
  })
  accessToken!: string;

  @ApiProperty({ example: "Bearer" })
  tokenType!: "Bearer";

  @ApiProperty({ description: "Seconds until the token expires (30 days).", example: 2592000 })
  expiresInSeconds!: number;

  @ApiProperty({ description: "True when this call created the account." })
  isNewUser!: boolean;

  @ApiProperty({ description: "True when the app should ask for a name (PATCH /auth/me)." })
  needsName!: boolean;
}

export class AnonymousResponseDto extends UserResponseDto {
  @ApiProperty({ description: "False when the request already had a session: nothing was created." })
  created!: boolean;

  @ApiPropertyOptional({ description: "Only when created. Same use as after /auth/otp/verify." })
  accessToken?: string;

  @ApiPropertyOptional({ example: "Bearer" })
  tokenType?: "Bearer";

  @ApiPropertyOptional({ description: "Seconds until the token expires (one year).", example: 31536000 })
  expiresInSeconds?: number;
}

export class ErrorDto {
  @ApiProperty({ example: 400 })
  statusCode!: number;

  @ApiProperty({ example: "Enter a valid mobile number." })
  message!: string;

  @ApiPropertyOptional({ description: "Only on 429: seconds to wait.", example: 30 })
  retryAfterSeconds?: number;
}
