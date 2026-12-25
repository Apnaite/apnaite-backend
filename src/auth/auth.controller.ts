import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { HttpAdapterHost } from "@nestjs/core";
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
  ApiAcceptedResponse,
} from "@nestjs/swagger";
import { authConfig } from "../config.js";
import {
  AnonymousResponseDto,
  ErrorDto,
  GoogleSignInDto,
  RequestCodeDto,
  RequestCodeResponseDto,
  SignInResponseDto,
  UpdateMeDto,
  UserResponseDto,
  VerifyCodeDto,
} from "./auth.dto.js";
import {
  AuthGuard,
  type AuthContext,
  CurrentAuth,
  sessionCookie,
  sessionToken,
} from "./auth.guard.js";
import {
  anonymousSessionTtlSeconds,
  AuthService,
  otpLength,
  sessionTtlSeconds,
} from "./auth.service.js";
import { clientIp } from "../client-ip.js";
import { normalizePhone } from "./phone.js";

type Fields = Record<string, unknown>;
type ClientRequest = { ip?: string; headers: Record<string, string | string[] | undefined> };

function fields(body: unknown): Fields {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new BadRequestException("Send a JSON object.");
  }
  return body as Fields;
}

function phoneField(body: Fields) {
  const phone = normalizePhone(body.phone);
  if (!phone) throw new BadRequestException("Enter a valid mobile number.");
  return phone;
}

/** Returns a trimmed name, null when absent, or throws when it's not a usable name. */
function nameField(body: Fields, required: boolean) {
  if (body.name === undefined || body.name === null) {
    if (required) throw new BadRequestException("Enter your name.");
    return null;
  }
  const name = typeof body.name === "string" ? body.name.trim().replace(/\s+/g, " ") : "";
  if (!name || name.length > 60) throw new BadRequestException("Enter a name up to 60 characters.");
  return name;
}

function header(request: ClientRequest, name: string) {
  const value = request.headers[name];
  return (Array.isArray(value) ? value[0] : value) ?? null;
}

@ApiTags("auth")
@ApiForbiddenResponse({ description: "Sent from a site not in FRONTEND_ORIGINS (CSRF).", type: ErrorDto })
@Controller("auth")
export class AuthController {
  private readonly cookieOptions;

  constructor(
    private readonly auth: AuthService,
    private readonly adapterHost: HttpAdapterHost,
  ) {
    this.cookieOptions = {
      httpOnly: true,
      secure: authConfig().cookieSecure,
      sameSite: "lax",
      path: "/",
    } as const;
  }

  /** Step 1 of sign up / log in: text a code to the phone. */
  @Post("otp/request")
  @HttpCode(202)
  @ApiOperation({ summary: "Send a login code (sign up and log in)" })
  @ApiBody({ type: RequestCodeDto })
  @ApiAcceptedResponse({ type: RequestCodeResponseDto })
  @ApiBadRequestResponse({ description: "Invalid phone number.", type: ErrorDto })
  @ApiTooManyRequestsResponse({ description: "Asked again too soon or too often.", type: ErrorDto })
  requestCode(@Body() body: unknown, @Req() request: ClientRequest) {
    const phone = phoneField(fields(body));
    return this.auth.requestCode(phone, clientIp(request)).then((result) => ({ phone, ...result }));
  }

  /**
   * Step 2: check the code. Creates the account when the phone is new, then sets the session
   * cookie. `name` is optional and used only when the account is created.
   */
  @Post("otp/verify")
  @HttpCode(200)
  @ApiOperation({
    summary: "Check the code, create the account if new, and log in",
    description:
      "Returns `accessToken` and also sets it as the `apnaite_session` cookie (HttpOnly, 30 days). " +
      "Browsers can rely on the cookie; Postman, Swagger and mobile apps send " +
      "`Authorization: Bearer <accessToken>`. Sent with an anonymous session, that account " +
      "becomes this one, or its drafts and invitations move into it when the phone already " +
      "has an account.",
  })
  @ApiBody({ type: VerifyCodeDto })
  @ApiOkResponse({ type: SignInResponseDto })
  @ApiBadRequestResponse({ description: "Wrong, expired or used code.", type: ErrorDto })
  async verifyCode(
    @Body() body: unknown,
    @Req() request: ClientRequest,
    @Res({ passthrough: true }) response: unknown,
  ) {
    const input = fields(body);
    const phone = phoneField(input);
    const code = typeof input.code === "string" ? input.code.trim() : "";
    if (!new RegExp(`^\\d{${otpLength}}$`).test(code)) {
      throw new BadRequestException(`Enter the ${otpLength}-digit code.`);
    }
    const name = nameField(input, false);

    // An anonymous visitor signing in keeps what they made: see AuthService.verifyCode.
    const visitor = await this.currentSession(request);
    const result = await this.auth.verifyCode(
      phone,
      code,
      name,
      { ip: clientIp(request), userAgent: header(request, "user-agent") },
      visitor?.user.id ?? null,
    );
    return this.signedIn(response, result);
  }

  /** Sign up or log in with the ID token from Google's button. Same answer as `verifyCode`. */
  @Post("google")
  @HttpCode(200)
  @ApiOperation({ summary: "Sign up or log in with Google" })
  @ApiBody({ type: GoogleSignInDto })
  @ApiOkResponse({ type: SignInResponseDto })
  @ApiBadRequestResponse({ description: "Missing, expired or invalid token.", type: ErrorDto })
  @ApiServiceUnavailableResponse({ description: "GOOGLE_CLIENT_ID is not set.", type: ErrorDto })
  async google(
    @Body() body: unknown,
    @Req() request: ClientRequest,
    @Res({ passthrough: true }) response: unknown,
  ) {
    const { credential } = fields(body);
    if (typeof credential !== "string" || !credential || credential.length > 4096) {
      throw new BadRequestException("Send the credential from Google.");
    }
    const visitor = await this.currentSession(request);
    const result = await this.auth.signInWithGoogle(
      credential,
      { ip: clientIp(request), userAgent: header(request, "user-agent") },
      visitor?.user.id ?? null,
    );
    return this.signedIn(response, result);
  }

  /**
   * For visitors who have not signed in: an account made the first time they
   * save something. It uses the same cookie and bearer token as a login.
   */
  @Post("anonymous")
  @HttpCode(200)
  @ApiOperation({
    summary: "Start an anonymous account, or return the one already signed in",
    description:
      "Called by the web app on a visitor's first save. With a valid session it changes " +
      "nothing and returns that user. Otherwise it creates a user of type ANONYMOUS and sets " +
      "the `apnaite_session` cookie for a year.",
  })
  @ApiOkResponse({ type: AnonymousResponseDto })
  @ApiTooManyRequestsResponse({ description: "Too many new accounts from one network.", type: ErrorDto })
  async anonymous(@Req() request: ClientRequest, @Res({ passthrough: true }) response: unknown) {
    const current = await this.currentSession(request);
    if (current) return { user: current.user, created: false };

    const { token, user } = await this.auth.startAnonymous({
      ip: clientIp(request),
      userAgent: header(request, "user-agent"),
    });
    this.adapterHost.httpAdapter.setCookie(response, sessionCookie, token, {
      ...this.cookieOptions,
      maxAge: anonymousSessionTtlSeconds,
    });
    return {
      user,
      created: true,
      accessToken: token,
      tokenType: "Bearer",
      expiresInSeconds: anonymousSessionTtlSeconds,
    };
  }

  /** Sets the session cookie and builds the answer to a successful sign-in. */
  private signedIn(
    response: unknown,
    { token, user, isNewUser }: Awaited<ReturnType<AuthService["verifyCode"]>>,
  ) {
    this.adapterHost.httpAdapter.setCookie(response, sessionCookie, token, {
      ...this.cookieOptions,
      maxAge: sessionTtlSeconds,
    });
    return {
      accessToken: token,
      tokenType: "Bearer",
      expiresInSeconds: sessionTtlSeconds,
      user,
      isNewUser,
      needsName: !user.name,
    };
  }

  private async currentSession(request: ClientRequest) {
    const token = sessionToken(request.headers);
    return token ? this.auth.authenticate(token) : null;
  }

  @Get("me")
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiCookieAuth()
  @ApiOperation({ summary: "The logged-in user" })
  @ApiOkResponse({ type: UserResponseDto })
  @ApiUnauthorizedResponse({ description: "Not logged in.", type: ErrorDto })
  me(@CurrentAuth() auth: AuthContext) {
    return { user: auth.user };
  }

  @Patch("me")
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiCookieAuth()
  @ApiOperation({ summary: "Set the user's name" })
  @ApiBody({ type: UpdateMeDto })
  @ApiOkResponse({ type: UserResponseDto })
  @ApiBadRequestResponse({ type: ErrorDto })
  @ApiUnauthorizedResponse({ type: ErrorDto })
  async updateMe(@CurrentAuth() auth: AuthContext, @Body() body: unknown) {
    const name = nameField(fields(body), true)!;
    return { user: await this.auth.updateProfile(auth.user.id, name) };
  }

  @Post("logout")
  @HttpCode(204)
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiCookieAuth()
  @ApiOperation({ summary: "Log out this device" })
  @ApiNoContentResponse()
  @ApiUnauthorizedResponse({ type: ErrorDto })
  async logout(@CurrentAuth() auth: AuthContext, @Res({ passthrough: true }) response: unknown) {
    await this.auth.logout(auth.sessionId);
    this.adapterHost.httpAdapter.clearCookie(response, sessionCookie, this.cookieOptions);
  }

  /** Ends every session of this account, on all devices. */
  @Post("logout-all")
  @HttpCode(204)
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiCookieAuth()
  @ApiOperation({ summary: "Log out every device" })
  @ApiNoContentResponse()
  @ApiUnauthorizedResponse({ type: ErrorDto })
  async logoutEverywhere(
    @CurrentAuth() auth: AuthContext,
    @Res({ passthrough: true }) response: unknown,
  ) {
    await this.auth.logoutEverywhere(auth.user.id);
    this.adapterHost.httpAdapter.clearCookie(response, sessionCookie, this.cookieOptions);
  }
}
