import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { NodeAdapter } from "@nestjs/platform-node";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { AppModule } from "./app.module.js";
import { sessionCookie } from "./auth/auth.guard.js";
import { authConfig, docsEnabled, httpConfig } from "./config.js";

const { port, origins } = httpConfig();
authConfig(); // Fails fast on a bad auth setup instead of on the first login.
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
      "Log in with POST /auth/otp/request, then /auth/otp/verify (the code is printed in the API log). " +
        "The browser then sends the session cookie with every request, including from this page.",
    )
    .setVersion("0.1.0")
    .addCookieAuth(sessionCookie)
    .build();
  SwaggerModule.setup("api/docs", app, () => SwaggerModule.createDocument(app, config), {
    jsonDocumentUrl: "api/docs/json",
    swaggerOptions: { withCredentials: true, persistAuthorization: true },
  });
}

await app.listen(port, "127.0.0.1");
