import { Module } from '@nestjs/common';

import { OcrController } from './ocr.controller';
import { OcrGateway } from './ocr.gateway';
import { OcrService } from './ocr.service';

@Module({
  controllers: [OcrController],
  providers: [OcrGateway, OcrService],
  exports: [OcrService],
})
export class OcrModule {}
