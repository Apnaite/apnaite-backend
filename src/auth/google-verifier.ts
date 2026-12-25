import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";
import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from "jose";
import { authConfig } from "../config.js";

export interface GoogleAccount {
  /** Google's permanent id for the account. */
  subject: string;
  /** Only when Google says it is verified. */
  email: string | null;
  name: string | null;
}

/** Failures that mean the token is bad. Anything else means Google's keys could not be read. */
const badToken = [
  errors.JWTInvalid,
  errors.JWTExpired,
  errors.JWTClaimValidationFailed,
  errors.JWSInvalid,
  errors.JWSSignatureVerificationFailed,
  errors.JWKSNoMatchingKey,
  errors.JOSEAlgNotAllowed,
  errors.JOSENotSupported,
];

/** Checks the ID token that Google's sign-in button gives the browser. */
@Injectable()
export class GoogleVerifier {
  private readonly logger = new Logger(GoogleVerifier.name);
  private readonly clientId = authConfig().googleClientId;
  /** Google's public keys: fetched when first needed, then cached. */
  protected readonly keys: JWTVerifyGetKey = createRemoteJWKSet(
    new URL("https://www.googleapis.com/oauth2/v3/certs"),
  );

  async verify(credential: string): Promise<GoogleAccount> {
    if (!this.clientId) {
      throw new ServiceUnavailableException("Google sign-in isn't available yet.");
    }
    try {
      const { payload } = await jwtVerify(credential, this.keys, {
        algorithms: ["RS256"],
        issuer: ["https://accounts.google.com", "accounts.google.com"],
        audience: this.clientId,
        requiredClaims: ["sub", "exp"],
        clockTolerance: 30,
      });
      const { email, email_verified: verified, name } = payload;
      return {
        subject: payload.sub!,
        email: verified === true && typeof email === "string" ? email : null,
        name: typeof name === "string" ? name.trim().replace(/\s+/g, " ").slice(0, 60) || null : null,
      };
    } catch (error) {
      if (badToken.some((type) => error instanceof type)) {
        throw new BadRequestException("Google sign-in didn't work. Please try again.");
      }
      this.logger.error("Could not check a Google sign-in", error);
      throw new ServiceUnavailableException("Google sign-in is temporarily unavailable.");
    }
  }
}
