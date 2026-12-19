import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { NodeAdapter } from "@nestjs/platform-node";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { AppModule } from "./app.module.js";
import { sessionCookie } from "./auth/auth.guard.js";
import { anonymousLimitPerHour } from "./auth/auth.service.js";
import { authConfig, docsEnabled, httpConfig } from "./config.js";
import { trustedProxyHops } from "./client-ip.js";
import { createLimitPerHour } from "./events/events.service.js";

// No top-level await: Vercel loads this file with require(), which refuses modules that use it.
async function bootstrap() {
  const { port, origins } = httpConfig();
  authConfig(); // Fails fast on a bad auth setup instead of on the first login.
  trustedProxyHops();
  createLimitPerHour();
  anonymousLimitPerHour();
  const app = await NestFactory.create(AppModule, new NodeAdapter());
  app.setGlobalPrefix("api");
  // credentials: the browser sends the session cookie with fetch(..., { credentials: "include" }).
  app.enableCors({ origin: origins, credentials: true });
  // Cookie sessions need CSRF protection: only the frontend's own origins may POST/PATCH.
  app.enableCsrfProtection({ trustedOrigins: origins });
  app.useSecurityHeaders();
  app.enableShutdownHooks();

  if (docsEnabled()) {
    const config = new DocumentBuilder()
      .setTitle("Apnaite API")
      .setDescription(
        "Log in: POST /auth/otp/request, then POST /auth/otp/verify. In development the code is " +
          "111111. Copy `accessToken` from the response into Authorize → bearer, or rely on the " +
          "cookie this page now has.",
      )
      .setVersion("0.1.0")
      .addBearerAuth({
        type: "http",
        scheme: "bearer",
        description: "accessToken from /auth/otp/verify",
      })
      .addCookieAuth(sessionCookie)
      .build();
    SwaggerModule.setup(
      "api/docs",
      app,
      () => SwaggerModule.createDocument(app, config),
      {
        jsonDocumentUrl: "api/docs/json",
        swaggerOptions: { withCredentials: true, persistAuthorization: true },
      },
    );
  }

  // Locally only this machine may connect. On Vercel the platform routes requests to the port.
  if (process.env.VERCEL) await app.listen(port);
  else await app.listen(port, "127.0.0.1");
}

void bootstrap();
