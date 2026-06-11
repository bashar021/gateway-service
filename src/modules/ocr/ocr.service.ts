import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  RequestTimeoutException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { OcrResult } from '../../common/types/ocr-result.interface';
import { AppConfig } from '../../config/app.config';
import { OCR_ENDPOINTS } from './ocr.constants';

type OcrTarget = 'numberPlate' | 'odometer';

@Injectable()
export class OcrService {
  private readonly appConfig: AppConfig;

  constructor(private readonly configService: ConfigService) {
    this.appConfig = this.configService.getOrThrow<AppConfig>('app');
  }

  detectNumberPlate(image: Express.Multer.File): Promise<OcrResult[]> {
    return this.detectFromUpload('numberPlate', image);
  }

  detectOdometer(image: Express.Multer.File): Promise<OcrResult[]> {
    return this.detectFromUpload('odometer', image);
  }

  detectNumberPlateFromBytes(image: Buffer): Promise<OcrResult[]> {
    return this.detectFromBytes('numberPlate', image);
  }

  detectOdometerFromBytes(image: Buffer): Promise<OcrResult[]> {
    return this.detectFromBytes('odometer', image);
  }

  private detectFromUpload(
    target: OcrTarget,
    image: Express.Multer.File,
  ): Promise<OcrResult[]> {
    if (!image) {
      throw new BadRequestException('Image file is required.');
    }

    return this.detectFromBytes(target, image.buffer, image.originalname);
  }

  private async detectFromBytes(
    target: OcrTarget,
    image: Buffer,
    filename = 'frame.jpg',
  ): Promise<OcrResult[]> {
    this.validateImage(image);

    const formData = new FormData();
    formData.append('image', new Blob([toArrayBuffer(image)]), filename);

    const response = await this.fetchWithTimeout(
      `${this.appConfig.aiServiceBaseUrl}${OCR_ENDPOINTS[target]}`,
      {
        method: 'POST',
        body: formData,
      },
    );

    const payload = await this.readJson(response);
    if (!response.ok) {
      throw new BadGatewayException({
        message: 'AI service OCR request failed.',
        upstreamStatus: response.status,
        upstreamResponse: payload,
      });
    }

    return this.assertOcrResults(payload);
  }

  private validateImage(image: Buffer): void {
    if (!image?.length) {
      throw new BadRequestException('Image payload is empty.');
    }

    if (image.length > this.appConfig.maxImageBytes) {
      throw new BadRequestException(
        `Image payload is larger than ${this.appConfig.maxImageBytes} bytes.`,
      );
    }
  }

  private async fetchWithTimeout(
    url: string,
    init: RequestInit,
  ): Promise<Response> {
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      this.appConfig.aiServiceTimeoutMs,
    );

    try {
      return await fetch(url, {
        ...init,
        signal: controller.signal,
      });
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw new RequestTimeoutException('AI service OCR request timed out.');
      }

      throw new BadGatewayException('AI service is not reachable.');
    } finally {
      clearTimeout(timeout);
    }
  }

  private async readJson(response: Response): Promise<unknown> {
    const text = await response.text();
    if (!text) {
      return null;
    }

    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }

  private assertOcrResults(payload: unknown): OcrResult[] {
    if (!Array.isArray(payload)) {
      throw new BadGatewayException('AI service returned an invalid OCR payload.');
    }

    return payload.map((item) => this.assertOcrResult(item));
  }

  private assertOcrResult(item: unknown): OcrResult {
    if (!item || typeof item !== 'object') {
      throw new BadGatewayException('AI service returned an invalid OCR result.');
    }

    const candidate = item as Partial<OcrResult>;
    const bbox = candidate.bbox;
    if (!Array.isArray(bbox) || bbox.length !== 4) {
      throw new BadGatewayException('AI service returned an invalid bbox.');
    }

    if (
      typeof candidate.value !== 'string' ||
      typeof candidate.confidence !== 'number'
    ) {
      throw new BadGatewayException('AI service returned invalid OCR fields.');
    }

    return {
      bbox: bbox as OcrResult['bbox'],
      value: candidate.value,
      confidence: candidate.confidence,
    };
  }
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}
