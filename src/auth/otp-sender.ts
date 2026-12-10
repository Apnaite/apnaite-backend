import { Injectable, Logger } from "@nestjs/common";
import { maskPhone } from "./phone.js";

/**
 * Delivers a login code to a phone. Swap the provider in AuthModule when an SMS or
 * WhatsApp service (MSG91, Twilio, Gupshup ...) is set up.
 */
export abstract class OtpSender {
  abstract send(phone: string, code: string): Promise<void>;
}

/** Development only: prints the code in the server log instead of sending it. */
@Injectable()
export class ConsoleOtpSender extends OtpSender {
  private readonly logger = new Logger("OTP");

  async send(phone: string, code: string) {
    this.logger.warn(`Login code for ${maskPhone(phone)}: ${code} (not sent: OTP_DELIVERY=console)`);
  }
}
