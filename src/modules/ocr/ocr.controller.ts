import {
  BadRequestException,
  Controller,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';

import { OcrResult } from '../../common/types/ocr-result.interface';
import { OcrService } from './ocr.service';

@Controller('ocr')
export class OcrController {
  constructor(private readonly ocrService: OcrService) {}

  @Post('number-plate')
  @UseInterceptors(FileInterceptor('image'))
  detectNumberPlate(
    @UploadedFile() image: Express.Multer.File,
  ): Promise<OcrResult[]> {
    this.assertImageUpload(image);
    return this.ocrService.detectNumberPlate(image);
  }

  @Post('odometer')
  @UseInterceptors(FileInterceptor('image'))
  detectOdometer(
    @UploadedFile() image: Express.Multer.File,
  ): Promise<OcrResult[]> {
    this.assertImageUpload(image);
    return this.ocrService.detectOdometer(image);
  }

  private assertImageUpload(image: Express.Multer.File | undefined): void {
    if (!image) {
      throw new BadRequestException('Upload an image using the image form field.');
    }

    if (!image.mimetype?.startsWith('image/')) {
      throw new BadRequestException('Uploaded file must be an image.');
    }
  }
}
