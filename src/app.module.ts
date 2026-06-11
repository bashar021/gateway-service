import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ServeStaticModule } from '@nestjs/serve-static';
import { join } from 'node:path';

import appConfig from './config/app.config';
import { HealthModule } from './modules/health/health.module';
import { OcrModule } from './modules/ocr/ocr.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      load: [appConfig],
    }),
    ServeStaticModule.forRoot({
      rootPath: join(process.cwd(), 'sdk', 'dist'),
      serveRoot: '/gateway-service/sdk/dist',
      serveStaticOptions: {
        index: false,
        fallthrough: false,
      },
    }),
    HealthModule,
    OcrModule,
  ],
})
export class AppModule {}
