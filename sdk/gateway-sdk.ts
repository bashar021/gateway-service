export type OcrTarget = 'numberPlate' | 'odometer';

export interface OcrResult {
  bbox: [number, number, number, number];
  value: string;
  confidence: number;
}

export interface GatewaySdkOptions {
  baseUrl: string;
  websocketUrl?: string;
  fetch?: typeof fetch;
  WebSocket?: typeof WebSocket;
}

export interface RealtimeOcrCallbacks {
  onOpen?: () => void;
  onResult?: (message: OcrSocketResultMessage) => void;
  onError?: (message: OcrSocketErrorMessage | Error) => void;
  onClose?: (event: CloseEvent) => void;
}

export interface OcrSocketResultMessage {
  success: true;
  type: 'ocr.result';
  requestId: string | null;
  data: OcrResult[];
}

export interface OcrSocketErrorMessage {
  success: false;
  type: 'ocr.error';
  requestId: string | null;
  error: {
    code: string;
    message: string;
  };
}

export type ImageInput = Blob | ArrayBuffer | Uint8Array;
export type OcrSocketMessage = OcrSocketResultMessage | OcrSocketErrorMessage;

const HTTP_ENDPOINTS: Record<OcrTarget, string> = {
  numberPlate: '/api/v1/ocr/number-plate',
  odometer: '/api/v1/ocr/odometer',
};

const SOCKET_EVENTS: Record<OcrTarget, string> = {
  numberPlate: 'number-plate.detect',
  odometer: 'odometer.detect',
};

export class GatewaySdk {
  private readonly baseUrl: string;
  private readonly websocketUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly WebSocketImpl: typeof WebSocket;

  constructor(options: GatewaySdkOptions) {
    this.baseUrl = trimTrailingSlash(options.baseUrl);
    this.websocketUrl = trimTrailingSlash(
      options.websocketUrl ?? toWebSocketUrl(options.baseUrl),
    );
    this.fetchImpl = options.fetch ?? fetch;
    this.WebSocketImpl = options.WebSocket ?? WebSocket;
  }

  detectNumberPlate(image: ImageInput): Promise<OcrResult[]> {
    return this.detect('numberPlate', image);
  }

  detectOdometer(image: ImageInput): Promise<OcrResult[]> {
    return this.detect('odometer', image);
  }

  connectNumberPlateSocket(callbacks: RealtimeOcrCallbacks): RealtimeOcrSession {
    return this.connectRealtime('numberPlate', callbacks);
  }

  connectOdometerSocket(callbacks: RealtimeOcrCallbacks): RealtimeOcrSession {
    return this.connectRealtime('odometer', callbacks);
  }

  private async detect(target: OcrTarget, image: ImageInput): Promise<OcrResult[]> {
    const formData = new FormData();
    formData.append('image', toBlob(image), 'image.jpg');

    const response = await this.fetchImpl(`${this.baseUrl}${HTTP_ENDPOINTS[target]}`, {
      method: 'POST',
      body: formData,
    });

    const payload = await response.json();
    if (!response.ok) {
      throw new Error(extractErrorMessage(payload, 'Gateway OCR request failed.'));
    }

    return payload as OcrResult[];
  }

  private connectRealtime(
    target: OcrTarget,
    callbacks: RealtimeOcrCallbacks,
  ): RealtimeOcrSession {
    const socket = new this.WebSocketImpl(`${this.websocketUrl}/api/v1/ocr/realtime`);
    return new RealtimeOcrSession(socket, SOCKET_EVENTS[target], callbacks);
  }
}

export class RealtimeOcrSession {
  constructor(
    private readonly socket: WebSocket,
    private readonly eventName: string,
    callbacks: RealtimeOcrCallbacks,
  ) {
    this.socket.onopen = () => callbacks.onOpen?.();
    this.socket.onclose = (event) => callbacks.onClose?.(event);
    this.socket.onerror = () => callbacks.onError?.(new Error('OCR socket failed.'));
    this.socket.onmessage = (event) => {
      const message = parseSocketMessage(event.data);
      if (message.success) {
        callbacks.onResult?.(message);
        return;
      }

      callbacks.onError?.(message);
    };
  }

  async send(image: ImageInput, requestId?: string): Promise<void> {
    const imageBase64 = await toBase64(image);
    this.socket.send(
      JSON.stringify({
        event: this.eventName,
        data: {
          requestId,
          image: imageBase64,
        },
      }),
    );
  }

  close(code?: number, reason?: string): void {
    this.socket.close(code, reason);
  }
}

function toBlob(image: ImageInput): Blob {
  if (image instanceof Blob) {
    return image;
  }

  if (image instanceof Uint8Array) {
    return new Blob([toArrayBuffer(image)]);
  }

  return new Blob([image]);
}

async function toBase64(image: ImageInput): Promise<string> {
  const buffer = image instanceof Blob ? await image.arrayBuffer() : image;
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = '';

  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary);
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function parseSocketMessage(value: unknown): OcrSocketMessage {
  if (typeof value !== 'string') {
    throw new Error('OCR socket returned a non-text message.');
  }

  return JSON.parse(value) as OcrSocketMessage;
}

function extractErrorMessage(payload: unknown, fallback: string): string {
  if (payload && typeof payload === 'object' && 'message' in payload) {
    const message = (payload as { message?: unknown }).message;
    return typeof message === 'string' ? message : fallback;
  }

  return fallback;
}

function toWebSocketUrl(url: string): string {
  return url.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:');
}

function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/, '');
}
