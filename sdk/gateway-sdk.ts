/*!
 * PlateDetectorSDK - single-file TypeScript browser SDK.
 * Includes camera capture, realtime OCR socket, canvas rendering, and HTTP helpers.
 */

export type OcrTarget = 'numberPlate' | 'odometer';
export type ImageInput = Blob | ArrayBuffer | Uint8Array;

export interface OcrResult {
  bbox: [number, number, number, number];
  value: string;
  confidence: number;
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
    code: string | number;
    message: string;
  };
}

export type OcrSocketMessage = OcrSocketResultMessage | OcrSocketErrorMessage;

export interface GatewaySdkOptions {
  baseUrl: string;
  aiServiceUrl?: string;
  aiWebsocketUrl?: string;
  fetch?: typeof fetch;
  WebSocket?: typeof WebSocket;
}

export interface RealtimeOcrCallbacks {
  onOpen?: () => void;
  onResult?: (message: OcrSocketResultMessage) => void;
  onError?: (message: OcrSocketErrorMessage | Error) => void;
  onClose?: (event: CloseEvent) => void;
}

export interface PlateDetectorSDKOptions {
  container: HTMLElement;
  gatewayUrl?: string;
  aiServiceUrl?: string;
  wsUrl?: string;
  target?: OcrTarget;
  frameIntervalMs?: number;
  jpegQuality?: number;
  facingMode?: VideoFacingModeEnum;
  onDone?: (result: OcrResult | null) => void;
  onDetections?: (detections: OcrResult[]) => void;
  onError?: (error: Error) => void;
  WebSocket?: typeof WebSocket;
}

const DEFAULT_AI_SERVICE_URL =
  getEnvValue('AI_SERVICE_BASE_URL') ??
  getEnvValue('VITE_AI_SERVICE_BASE_URL') ??
  getEnvValue('NEXT_PUBLIC_AI_SERVICE_BASE_URL') ??
  'http://localhost:4000';
const DEFAULT_FRAME_INTERVAL_MS = 1_200;
const DEFAULT_JPEG_QUALITY = 0.6;

const HTTP_ENDPOINTS: Record<OcrTarget, string> = {
  numberPlate: '/api/v1/ocr/number-plate',
  odometer: '/api/v1/ocr/odometer',
};

const AI_SOCKET_PATHS: Record<OcrTarget, string> = {
  numberPlate: '/api/v1/ocr/ws/detect-number-plate-value',
  odometer: '/api/v1/ocr/ws/detect-odometer-odometer-value',
};

const CSS = `
.pds-video, .pds-canvas {
  position: fixed; inset: 0;
  width: 100vw; height: 100vh;
  object-fit: cover;
}
.pds-video { z-index: 1; }
.pds-canvas { z-index: 2; pointer-events: auto; }

.pds-btn-capture {
  position: fixed;
  bottom: 30px; left: 50%;
  transform: translateX(-50%);
  width: 70px; height: 70px;
  border-radius: 50%;
  border: 4px solid #fff;
  background: rgba(255,255,255,.2);
  backdrop-filter: blur(5px);
  cursor: pointer;
  z-index: 1000;
  transition: transform .1s;
}
.pds-btn-capture::after {
  content: "";
  position: absolute; inset: 0;
  margin: auto;
  width: 40px; height: 40px;
  border-radius: 50%;
  background: #fff;
}
.pds-btn-capture:active { transform: translateX(-50%) scale(.9); }

.pds-plate-label {
  position: fixed; top: 20px; left: 50%;
  transform: translateX(-50%);
  color: #fff; font-size: 24px;
  font-family: Arial, sans-serif;
  text-shadow: 0 0 6px #000;
  z-index: 1000;
}

.pds-btn-action {
  position: fixed; bottom: 30px;
  padding: 10px 20px;
  font-size: 16px; cursor: pointer;
  border-radius: 8px; border: none;
  background: rgba(255,255,255,.85);
  z-index: 1000;
}
.pds-btn-retake { left: 30%; }
.pds-btn-done { right: 30%; }

.pds-error {
  position: fixed; top: 50%; left: 50%;
  transform: translate(-50%,-50%);
  background: #e53e3e; color: #fff;
  padding: 20px 28px; border-radius: 8px;
  font-family: Arial, sans-serif;
  z-index: 9999;
}
`;

let cssInjected = false;

export class GatewaySdk {
  private readonly baseUrl: string;
  private readonly aiWebsocketUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly WebSocketImpl: typeof WebSocket;

  constructor(options: GatewaySdkOptions) {
    this.baseUrl = trimTrailingSlash(options.baseUrl);
    this.aiWebsocketUrl = trimTrailingSlash(
      options.aiWebsocketUrl ??
        toWebSocketUrl(options.aiServiceUrl ?? DEFAULT_AI_SERVICE_URL),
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
    const socket = new this.WebSocketImpl(`${this.aiWebsocketUrl}${AI_SOCKET_PATHS[target]}`);
    return new RealtimeOcrSession(socket, callbacks);
  }
}

export class RealtimeOcrSession {
  constructor(
    private readonly socket: WebSocket,
    callbacks: RealtimeOcrCallbacks,
  ) {
    this.socket.onopen = () => callbacks.onOpen?.();
    this.socket.onclose = (event) => callbacks.onClose?.(event);
    this.socket.onerror = () => callbacks.onError?.(new Error('OCR socket failed.'));
    this.socket.onmessage = (event) => {
      try {
        const message = parseSocketMessage(event.data);
        if (message.success) {
          callbacks.onResult?.(message);
          return;
        }

        callbacks.onError?.(message);
      } catch (error) {
        callbacks.onError?.(toError(error));
      }
    };
  }

  async send(image: ImageInput | string, requestId?: string): Promise<void> {
    const imageBase64 = typeof image === 'string' ? image : await toBase64(image);
    this.sendBase64(imageBase64, requestId);
  }

  sendBase64(image: string, requestId?: string): void {
    if (this.socket.readyState !== WebSocket.OPEN) {
      throw new Error('OCR socket is not open.');
    }

    this.socket.send(
      JSON.stringify({
        request_id: requestId,
        image,
      }),
    );
  }

  close(code?: number, reason?: string): void {
    this.socket.close(code, reason);
  }
}

class Camera {
  constructor(private readonly video: HTMLVideoElement) {}

  async start(facingMode: VideoFacingModeEnum = 'environment'): Promise<void> {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode },
      audio: false,
    });
    this.video.srcObject = stream;
    await this.video.play();
  }

  getFrame(jpegQuality = DEFAULT_JPEG_QUALITY): string | null {
    const { videoWidth: width, videoHeight: height } = this.video;
    if (!width || !height) {
      return null;
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    const context = canvas.getContext('2d');
    if (!context) {
      return null;
    }

    context.drawImage(this.video, 0, 0, width, height);
    return canvas.toDataURL('image/jpeg', jpegQuality);
  }

  stop(): void {
    const stream = this.video.srcObject;
    if (stream instanceof MediaStream) {
      stream.getTracks().forEach((track) => track.stop());
    }

    this.video.srcObject = null;
  }
}

interface SocketClientCallbacks {
  onMessage: (message: OcrSocketMessage) => void;
  onError?: (error: Error) => void;
  onOpen?: () => void;
  onClose?: () => void;
}

class SocketClient {
  private socket: WebSocket | null = null;
  private reconnectAttempts = 0;
  private closedByClient = false;

  constructor(
    private readonly url: string,
    private readonly WebSocketImpl: typeof WebSocket,
    private readonly maxReconnectAttempts = 5,
  ) {}

  connect(callbacks: SocketClientCallbacks): void {
    this.closedByClient = false;
    this.open(callbacks, 1_000);
  }

  sendImage(image: string, requestId?: string): boolean {
    if (this.socket?.readyState !== WebSocket.OPEN) {
      return false;
    }

    this.socket.send(
      JSON.stringify({
        request_id: requestId,
        image,
      }),
    );
    return true;
  }

  close(): void {
    this.closedByClient = true;
    this.socket?.close();
    this.socket = null;
  }

  private open(callbacks: SocketClientCallbacks, delayMs: number): void {
    this.socket = new this.WebSocketImpl(this.url);

    this.socket.onopen = () => {
      this.reconnectAttempts = 0;
      callbacks.onOpen?.();
    };

    this.socket.onmessage = ({ data }) => {
      try {
        callbacks.onMessage(parseSocketMessage(data));
      } catch (error) {
        callbacks.onError?.(toError(error));
      }
    };

    this.socket.onerror = () => {
      callbacks.onError?.(new Error('WebSocket error.'));
    };

    this.socket.onclose = () => {
      callbacks.onClose?.();
      if (this.closedByClient || this.reconnectAttempts >= this.maxReconnectAttempts) {
        return;
      }

      const nextDelay = delayMs * 2 ** this.reconnectAttempts;
      this.reconnectAttempts += 1;
      window.setTimeout(() => this.open(callbacks, nextDelay), nextDelay);
    };
  }
}

class Renderer {
  private readonly context: CanvasRenderingContext2D;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('PlateDetectorSDK: canvas 2D context is not available.');
    }

    this.context = context;
    this.canvas.addEventListener('click', this.handleClick);
  }

  draw(source: CanvasImageSource, detections: OcrResult[] = []): void {
    const { width, height } = getSourceSize(source);
    if (!width || !height) {
      return;
    }

    this.canvas.width = width;
    this.canvas.height = height;
    this.context.clearRect(0, 0, width, height);
    this.context.drawImage(source, 0, 0, width, height);
    this.drawDetections(detections);
  }

  destroy(): void {
    this.canvas.removeEventListener('click', this.handleClick);
  }

  private readonly handleClick = (event: MouseEvent): void => {
    const { left, top, width, height } = this.canvas.getBoundingClientRect();
    const scaleX = this.canvas.width / width;
    const scaleY = this.canvas.height / height;
    const x = (event.clientX - left) * scaleX;
    const y = (event.clientY - top) * scaleY;

    console.debug('PlateDetectorSDK canvas clicked at', Math.round(x), Math.round(y));
  };

  private drawDetections(detections: OcrResult[]): void {
    this.context.font = '18px Arial';
    this.context.lineWidth = 3;

    for (const detection of detections) {
      const [x1, y1, x2, y2] = detection.bbox;
      const label = `${detection.value} (${(detection.confidence * 100).toFixed(1)}%)`;

      this.context.strokeStyle = 'lime';
      this.context.strokeRect(x1, y1, x2 - x1, y2 - y1);
      this.context.strokeStyle = 'black';
      this.context.strokeText(label, x1 + 5, Math.max(18, y1 - 5));
      this.context.fillStyle = 'lime';
      this.context.fillText(label, x1 + 5, Math.max(18, y1 - 5));
    }
  }
}

export class PlateDetectorSDK {
  private readonly target: OcrTarget;
  private readonly frameIntervalMs: number;
  private readonly jpegQuality: number;
  private readonly facingMode: VideoFacingModeEnum;
  private readonly aiWebsocketUrl: string;
  private readonly WebSocketImpl: typeof WebSocket;

  private camera?: Camera;
  private socket?: SocketClient;
  private renderer?: Renderer;
  private detections: OcrResult[] = [];
  private processing = false;
  private intervalId: number | null = null;
  private animationFrameId: number | null = null;

  constructor(private readonly options: PlateDetectorSDKOptions) {
    if (!options.container) {
      throw new Error('PlateDetectorSDK: container is required.');
    }

    const aiServiceUrl = options.aiServiceUrl ?? DEFAULT_AI_SERVICE_URL;
    this.target = options.target ?? 'numberPlate';
    this.frameIntervalMs = options.frameIntervalMs ?? DEFAULT_FRAME_INTERVAL_MS;
    this.jpegQuality = options.jpegQuality ?? DEFAULT_JPEG_QUALITY;
    this.facingMode = options.facingMode ?? 'environment';
    this.aiWebsocketUrl = trimTrailingSlash(
      options.wsUrl ?? toWebSocketUrl(aiServiceUrl),
    );
    this.WebSocketImpl = options.WebSocket ?? WebSocket;
  }

  async start(): Promise<void> {
    injectStyles();
    this.buildUI();

    this.camera = new Camera(this.video);
    this.renderer = new Renderer(this.canvas);
    this.socket = new SocketClient(
      `${this.aiWebsocketUrl}${AI_SOCKET_PATHS[this.target]}`,
      this.WebSocketImpl,
    );

    try {
      await this.camera.start(this.facingMode);
    } catch (error) {
      this.showError('Camera permission denied.');
      this.options.onError?.(toError(error));
      return;
    }

    this.socket.connect({
      onMessage: (message) => this.handleSocketMessage(message),
      onError: (error) => {
        this.processing = false;
        this.showError(error.message);
        this.options.onError?.(error);
      },
    });

    this.intervalId = window.setInterval(() => this.sendFrame(), this.frameIntervalMs);
    this.startRenderLoop();
    this.captureButton.onclick = () => this.capture();
  }

  destroy(): void {
    this.stopStream();
    this.renderer?.destroy();
    this.options.container.innerHTML = '';
  }

  private sendFrame(): void {
    if (this.processing || !this.camera || !this.socket) {
      return;
    }

    this.processing = true;
    const frame = this.camera.getFrame(this.jpegQuality);
    if (!frame || !this.socket.sendImage(frame, crypto.randomUUID())) {
      this.processing = false;
    }
  }

  private handleSocketMessage(message: OcrSocketMessage): void {
    this.processing = false;

    if (!message.success) {
      const error = new Error(message.error.message);
      this.showError(error.message);
      this.options.onError?.(error);
      return;
    }

    this.detections = message.data;
    this.options.onDetections?.(this.detections);
  }

  private startRenderLoop(): void {
    const loop = (): void => {
      if (this.video?.videoWidth && this.renderer) {
        this.renderer.draw(this.video, this.detections);
      }

      this.animationFrameId = window.requestAnimationFrame(loop);
    };

    loop();
  }

  private capture(): void {
    if (!this.video || !this.canvas || !this.renderer) {
      return;
    }

    const { videoWidth: width, videoHeight: height } = this.video;
    if (!width || !height) {
      return;
    }

    this.canvas.width = width;
    this.canvas.height = height;
    this.canvas.getContext('2d')?.drawImage(this.video, 0, 0, width, height);
    this.renderer.draw(this.canvas, this.detections);

    this.stopStream();
    this.showResultUI();
  }

  private stopStream(): void {
    if (this.intervalId !== null) {
      window.clearInterval(this.intervalId);
    }

    if (this.animationFrameId !== null) {
      window.cancelAnimationFrame(this.animationFrameId);
    }

    this.camera?.stop();
    this.socket?.close();
    this.intervalId = null;
    this.animationFrameId = null;
    this.processing = false;
  }

  private buildUI(): void {
    this.options.container.innerHTML = '';

    this.video = Object.assign(document.createElement('video'), {
      autoplay: true,
      playsInline: true,
      className: 'pds-video',
    });
    this.canvas = Object.assign(document.createElement('canvas'), {
      className: 'pds-canvas',
    });
    this.captureButton = Object.assign(document.createElement('button'), {
      className: 'pds-btn-capture',
      ariaLabel: 'Capture',
    });

    this.options.container.append(this.video, this.canvas, this.captureButton);
  }

  private showResultUI(): void {
    const label = Object.assign(document.createElement('div'), {
      className: 'pds-plate-label',
      textContent: this.detections[0]?.value ?? 'No value detected',
    });
    const retakeButton = Object.assign(document.createElement('button'), {
      className: 'pds-btn-action pds-btn-retake',
      textContent: 'Recapture',
    });
    const doneButton = Object.assign(document.createElement('button'), {
      className: 'pds-btn-action pds-btn-done',
      textContent: 'Done',
    });

    this.options.container.append(label, retakeButton, doneButton);
    retakeButton.onclick = () => {
      void this.start();
    };
    doneButton.onclick = () => {
      this.options.onDone?.(this.detections[0] ?? null);
      this.destroy();
    };
  }

  private showError(message: string): void {
    const element = Object.assign(document.createElement('div'), {
      className: 'pds-error',
      textContent: message,
    });

    document.body.appendChild(element);
    window.setTimeout(() => element.remove(), 4_000);
  }

  private get video(): HTMLVideoElement {
    if (!this.videoElement) {
      throw new Error('PlateDetectorSDK: video element is not initialized.');
    }

    return this.videoElement;
  }

  private set video(value: HTMLVideoElement | undefined) {
    this.videoElement = value;
  }

  private get canvas(): HTMLCanvasElement {
    if (!this.canvasElement) {
      throw new Error('PlateDetectorSDK: canvas element is not initialized.');
    }

    return this.canvasElement;
  }

  private set canvas(value: HTMLCanvasElement | undefined) {
    this.canvasElement = value;
  }

  private get captureButton(): HTMLButtonElement {
    if (!this.captureButtonElement) {
      throw new Error('PlateDetectorSDK: capture button is not initialized.');
    }

    return this.captureButtonElement;
  }

  private set captureButton(value: HTMLButtonElement | undefined) {
    this.captureButtonElement = value;
  }

  private videoElement?: HTMLVideoElement;
  private canvasElement?: HTMLCanvasElement;
  private captureButtonElement?: HTMLButtonElement;
}

function injectStyles(): void {
  if (cssInjected) {
    return;
  }

  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  cssInjected = true;
}

function getSourceSize(source: CanvasImageSource): { width: number; height: number } {
  if (source instanceof HTMLVideoElement) {
    return {
      width: source.videoWidth,
      height: source.videoHeight,
    };
  }

  if (source instanceof SVGImageElement) {
    return {
      width: source.width.baseVal.value,
      height: source.height.baseVal.value,
    };
  }

  const sizedSource = source as {
    width?: number;
    height?: number;
    displayWidth?: number;
    displayHeight?: number;
  };

  return {
    width: Number(sizedSource.width ?? sizedSource.displayWidth ?? 0),
    height: Number(sizedSource.height ?? sizedSource.displayHeight ?? 0),
  };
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

  const raw = JSON.parse(value) as {
    success?: boolean;
    type?: string;
    request_id?: string | null;
    requestId?: string | null;
    data?: OcrResult[];
    error?: {
      code?: string | number;
      message?: string;
    };
  };

  if (raw.success === true) {
    return {
      success: true,
      type: 'ocr.result',
      requestId: raw.requestId ?? raw.request_id ?? null,
      data: raw.data ?? [],
    };
  }

  return {
    success: false,
    type: 'ocr.error',
    requestId: raw.requestId ?? raw.request_id ?? null,
    error: {
      code: raw.error?.code ?? 'OCR_ERROR',
      message: raw.error?.message ?? 'OCR socket request failed.',
    },
  };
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

function getEnvValue(name: string): string | undefined {
  const processEnv = globalThis.process?.env as Record<string, string | undefined> | undefined;
  const value = processEnv?.[name];
  return value && value.trim() ? value : undefined;
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}
