export const OCR_ENDPOINTS = {
  numberPlate: '/api/v1/ocr/detect-number-plate-value',
  odometer: '/api/v1/ocr/detect-odometer-odometer-value',
} as const;

export const OCR_SOCKET_EVENTS = {
  numberPlateDetect: 'number-plate.detect',
  odometerDetect: 'odometer.detect',
  result: 'ocr.result',
  error: 'ocr.error',
} as const;
