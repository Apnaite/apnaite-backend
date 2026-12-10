import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { NodeAdapter } from "@nestjs/platform-node";
import { AppModule } from "./app.module.js";
import { httpConfig } from "./config.js";

const { port, origins } = httpConfig();
const app = await NestFactory.create(AppModule, new NodeAdapter());
app.setGlobalPrefix("api");
app.enableCors({ origin: origins });
app.enableShutdownHooks();
await app.listen(port, "127.0.0.1");
