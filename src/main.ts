import 'reflect-metadata';

import compression = require('compression');
import helmet from 'helmet';
import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { WsAdapter } from '@nestjs/platform-ws';

import { AppModule } from './app.module';
import { AppConfig } from './config/app.config';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, {
    bufferLogs: true,
  });
  const config = app.get(ConfigService);
  const appConfig = config.getOrThrow<AppConfig>('app');
  const logger = new Logger('GatewayBootstrap');

  app.use(helmet());
  app.use(compression());
  app.enableCors({
    origin: appConfig.corsOrigins,
    credentials: true,
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );
  app.setGlobalPrefix(appConfig.globalPrefix);
  app.useWebSocketAdapter(new WsAdapter(app));

  await app.listen(appConfig.port);
  logger.log(`Gateway service running on port ${appConfig.port}`);
}

void bootstrap();
