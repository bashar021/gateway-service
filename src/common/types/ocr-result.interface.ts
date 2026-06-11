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
    code: string;
    message: string;
  };
}

export type OcrSocketMessage = OcrSocketResultMessage | OcrSocketErrorMessage;
