import { Injectable, NotFoundException } from "@nestjs/common";
import { sessionToken } from "../auth/auth.guard.js";
import { AuthService } from "../auth/auth.service.js";
import { EventStatus, MemberRole } from "../generated/prisma/enums.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { uuidPattern } from "./event-input.js";
import { tokenMatches } from "./tokens.js";

export type ClientRequest = { ip?: string; headers: Record<string, string | string[] | undefined> };

export interface Credentials {
  manageToken: string | null;
  userId: string | null;
}

const editorRoles: MemberRole[] = [MemberRole.OWNER, MemberRole.EDITOR];

export function invitationNotFound(): never {
  throw new NotFoundException("This invitation doesn't exist or this link can't open it.");
}

/** Who may change an event: whoever holds its manage token, or a logged-in owner or editor. */
@Injectable()
export class EventAccess {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
  ) {}

  /** The X-Manage-Token header and the logged-in user, if any. */
  async credentials(request: ClientRequest): Promise<Credentials> {
    const header = request.headers["x-manage-token"];
    const manageToken = (Array.isArray(header) ? header[0] : header) ?? null;
    const session = sessionToken(request.headers);
    const userId = session ? ((await this.auth.authenticate(session))?.user.id ?? null) : null;
    return { manageToken, userId };
  }

  /** Whether these credentials open the event, given its token hash and the user's role. */
  static allows(
    credentials: Credentials,
    event: { manageTokenHash: Uint8Array; members?: { role: MemberRole }[] },
  ) {
    // An old edit link must not appear usable (and get saved again) in an owner's browser.
    // Dashboard requests omit the key and continue to use the session.
    if (credentials.manageToken !== null) return tokenMatches(credentials.manageToken, event.manageTokenHash);
    return event.members?.some(({ role }) => editorRoles.includes(role)) ?? false;
  }

  /**
   * Returns the event id when the request may change it. Unknown events and wrong tokens get
   * the same 404, so links can't be probed.
   */
  async requireEditable(eventId: string, request: ClientRequest) {
    if (!uuidPattern.test(eventId)) invitationNotFound();
    const credentials = await this.credentials(request);
    // Deleted events stay in the database but can't be opened or changed.
    const event = await this.prisma.event.findFirst({
      where: { id: eventId, status: { not: EventStatus.DELETED } },
      select: {
        id: true,
        manageTokenHash: true,
        members: credentials.userId ? { where: { userId: credentials.userId } } : false,
      },
    });
    if (!event || !EventAccess.allows(credentials, event)) invitationNotFound();
    return event.id;
  }
}
