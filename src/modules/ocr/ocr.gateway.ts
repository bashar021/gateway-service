import { BadRequestException, HttpException, Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
} from '@nestjs/websockets';
import { WebSocket } from 'ws';

import {
  OcrSocketErrorMessage,
  OcrSocketResultMessage,
} from '../../common/types/ocr-result.interface';
import { OCR_SOCKET_EVENTS } from './ocr.constants';
import { OcrService } from './ocr.service';

interface OcrSocketPayload {
  requestId?: string;
  image?: string;
}

@WebSocketGateway({
  path: '/api/v1/ocr/realtime',
})
export class OcrGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(OcrGateway.name);

  constructor(private readonly ocrService: OcrService) {}

  handleConnection(client: WebSocket): void {
    this.logger.debug(`OCR socket connected: ${this.clientId(client)}`);
  }

  handleDisconnect(client: WebSocket): void {
    this.logger.debug(`OCR socket disconnected: ${this.clientId(client)}`);
  }

  @SubscribeMessage(OCR_SOCKET_EVENTS.numberPlateDetect)
  async handleNumberPlate(
    @MessageBody() payload: OcrSocketPayload,
    @ConnectedSocket() client: WebSocket,
  ): Promise<void> {
    await this.processFrame(client, payload, (image) =>
      this.ocrService.detectNumberPlateFromBytes(image),
    );
  }

  @SubscribeMessage(OCR_SOCKET_EVENTS.odometerDetect)
  async handleOdometer(
    @MessageBody() payload: OcrSocketPayload,
    @ConnectedSocket() client: WebSocket,
  ): Promise<void> {
    await this.processFrame(client, payload, (image) =>
      this.ocrService.detectOdometerFromBytes(image),
    );
  }

  private async processFrame(
    client: WebSocket,
    payload: OcrSocketPayload,
    detect: (image: Buffer) => Promise<OcrSocketResultMessage['data']>,
  ): Promise<void> {
    const requestId = payload?.requestId ?? null;

    try {
      const image = this.decodeImagePayload(payload);
      const data = await detect(image);
      this.send(client, {
        success: true,
        type: OCR_SOCKET_EVENTS.result,
        requestId,
        data,
      });
    } catch (error) {
      this.send(client, this.toErrorMessage(error, requestId));
    }
  }

  private decodeImagePayload(payload: OcrSocketPayload): Buffer {
    if (!payload?.image) {
      throw new BadRequestException('Socket payload must include an image field.');
    }

    const encoded = payload.image.startsWith('data:')
      ? payload.image.split(',', 2)[1]
      : payload.image;

    if (!encoded) {
      throw new BadRequestException('Image payload is empty.');
    }

    return Buffer.from(encoded, 'base64');
  }

  private toErrorMessage(
    error: unknown,
    requestId: string | null,
  ): OcrSocketErrorMessage {
    if (error instanceof BadRequestException) {
      return {
        success: false,
        type: OCR_SOCKET_EVENTS.error,
        requestId,
        error: {
          code: 'BAD_REQUEST',
          message: this.getErrorMessage(error),
        },
      };
    }

    this.logger.error(error);
    return {
      success: false,
      type: OCR_SOCKET_EVENTS.error,
      requestId,
      error: {
        code: 'OCR_FAILED',
        message: this.getErrorMessage(error),
      },
    };
  }

  private getErrorMessage(error: unknown): string {
    if (error instanceof HttpException) {
      const response = error.getResponse();
      if (typeof response === 'string') {
        return response;
      }

      if (typeof response === 'object' && response && 'message' in response) {
        const message = response.message;
        return Array.isArray(message) ? message.join(', ') : String(message);
      }
    }

    if (error instanceof Error) {
      return error.message;
    }

    return 'OCR request failed.';
  }

  private send(client: WebSocket, message: unknown): void {
    if (client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify(message));
    }
  }

  private clientId(client: WebSocket): string {
    return `${client.url ?? 'client'}:${client.readyState}`;
  }
}
