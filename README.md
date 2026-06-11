# Gateway Service

Production-ready NestJS gateway for the AI OCR service.

## Setup

```bash
npm install
cp .env.example .env
npm run start:dev
```

The gateway expects the AI service to be running at `AI_SERVICE_BASE_URL`.

## REST Routes

- `GET /api/v1/health`
- `POST /api/v1/ocr/number-plate`
- `POST /api/v1/ocr/odometer`

Both OCR routes accept multipart form-data with the image in the `image` field.

## Realtime OCR

The SDK is served from `gateway-service`, but realtime OCR connects directly to
the AI service WebSocket routes:

```text
ws://localhost:4000/api/v1/ocr/ws/detect-number-plate-value
ws://localhost:4000/api/v1/ocr/ws/detect-odometer-odometer-value
```

Send messages in the AI service format:

```json
{
  "request_id": "optional-id",
  "image": "base64-image"
}
```

## SDK

Use `sdk/gateway-sdk.ts` from a frontend or Node 18+ client.

Browser camera overlay:

```ts
import { PlateDetectorSDK } from './sdk/gateway-sdk';

const sdk = new PlateDetectorSDK({
  container: document.getElementById('scanner')!,
  aiServiceUrl: 'http://localhost:4000',
  target: 'numberPlate',
  onDone: (result) => {
    console.log(result);
  },
});

await sdk.start();
```

Set `target: 'odometer'` to run odometer OCR with the same camera UI.
