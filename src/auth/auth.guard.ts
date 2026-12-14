import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { AuthService, type User } from "./auth.service.js";

export const sessionCookie = "apnaite_session";

export interface AuthContext {
  user: User;
  sessionId: string;
}

type AuthedRequest = { headers: Record<string, string | string[] | undefined>; auth?: AuthContext };

export function readCookie(header: string | string[] | undefined, name: string) {
  const value = Array.isArray(header) ? header.join("; ") : header;
  for (const part of value?.split(";") ?? []) {
    const index = part.indexOf("=");
    if (index > 0 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return null;
}

/** `Authorization: Bearer <token>` → the token, or null. */
function bearerToken(header: string | string[] | undefined) {
  const value = Array.isArray(header) ? header[0] : header;
  const match = value?.match(/^Bearer\s+(\S+)$/i);
  return match ? match[1] : null;
}

/** The session token a request carries, from `Authorization: Bearer` or else the cookie. */
export function sessionToken(headers: AuthedRequest["headers"]) {
  return bearerToken(headers.authorization) ?? readCookie(headers.cookie, sessionCookie);
}

/**
 * Lets a request through only with a valid session token, from the `Authorization: Bearer`
 * header or else the session cookie; puts the user on `req.auth`.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<AuthedRequest>();
    const token = sessionToken(request.headers);
    const result = token ? await this.auth.authenticate(token) : null;
    if (!result) throw new UnauthorizedException("Log in to continue.");
    request.auth = result;
    return true;
  }
}

/** The signed-in user's session, in a handler behind `AuthGuard`. */
export const CurrentAuth = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthContext =>
    context.switchToHttp().getRequest<AuthedRequest>().auth!,
);
