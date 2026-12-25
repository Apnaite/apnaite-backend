import { Module } from "@nestjs/common";
import { AuthController } from "./auth.controller.js";
import { AuthGuard } from "./auth.guard.js";
import { AuthService } from "./auth.service.js";
import { GoogleVerifier } from "./google-verifier.js";
import { ConsoleOtpSender, OtpSender } from "./otp-sender.js";

@Module({
  controllers: [AuthController],
  // Replace ConsoleOtpSender with a real SMS/WhatsApp sender before going live.
  providers: [
    AuthService,
    AuthGuard,
    GoogleVerifier,
    { provide: OtpSender, useClass: ConsoleOtpSender },
  ],
  // Other modules (invitations, RSVPs) use AuthGuard to protect host-only routes.
  exports: [AuthService, AuthGuard],
})
export class AuthModule {}
