import { getFirebaseIdToken } from './firebase.ts';
import type { AttachmentMeta } from '../shared/types.ts';

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;
  isNetworkError: boolean;

  constructor(
    status: number,
    message: string,
    code = 'ERROR',
    details?: unknown,
    isNetworkError = false,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
    this.isNetworkError = isNetworkError;
  }
}

const STATIC_HOST_UPLOAD_MSG =
  'Receipt uploads are unavailable on this static host. Images and PDFs are not stored inside Firestore documents — enable Firebase Storage or Cloudflare R2, or upload from the hosted server.';
const STATIC_HOST_VIEW_MSG =
  'Private receipt viewing requires the hosted file server or object storage (Firebase Storage or Cloudflare R2).';

// In-memory cache mapping freshly uploaded attachment IDs to their metadata for Firestore records.
const attachmentMetaCache = new Map<string, AttachmentMeta>();

export function cacheAttachmentMeta(meta: AttachmentMeta): void {
  attachmentMetaCache.set(meta.id, meta);
}

export function getCachedAttachmentMeta(id: string): AttachmentMeta | null {
  return attachmentMetaCache.get(id) ?? null;
}

export function clearAttachmentMetaCache(): void {
  attachmentMetaCache.clear();
}

function isJsonResponse(res: Response): boolean {
  return (res.headers.get('content-type') ?? '').toLowerCase().includes('application/json');
}

function isHtmlResponse(res: Response): boolean {
  return (res.headers.get('content-type') ?? '').toLowerCase().includes('text/html');
}

export function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `kk-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientStatus(status: number): boolean {
  return status === 502 || status === 503 || status === 504 || status === 408;
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  idempotencyKey?: string;
  signal?: AbortSignal;
  skipAuthHeader?: boolean;
  retries?: number;
}

async function buildHeaders(options: ApiRequestOptions, isJson: boolean, forceRefreshToken = false): Promise<Headers> {
  const headers = new Headers();
  headers.set('X-Requested-With', 'XMLHttpRequest');
  headers.set('Accept', 'application/json');
  if (isJson) {
    headers.set('Content-Type', 'application/json');
  }
  if (options.idempotencyKey) {
    headers.set('X-Idempotency-Key', options.idempotencyKey);
  }
  if (!options.skipAuthHeader) {
    const token = await getFirebaseIdToken(forceRefreshToken);
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }
  return headers;
}

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const hasBody = options.body !== undefined;
  const canRetry =
    method === 'GET' ||
    ((method === 'POST' || method === 'PUT') && Boolean(options.idempotencyKey));
  const maxAttempts = options.retries !== undefined ? Math.max(1, options.retries) : canRetry ? 3 : 1;

  let lastError: unknown;
  let refreshedOnce = false;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const headers = await buildHeaders(options, hasBody, false);
      const res = await fetch(path, {
        method,
        headers,
        body: hasBody ? JSON.stringify(options.body) : undefined,
        credentials: 'same-origin',
        signal: options.signal,
      });

      // Retry once with refreshed Firebase ID token if a Bearer token just expired.
      if (res.status === 401 && !refreshedOnce && !options.skipAuthHeader && headers.has('Authorization')) {
        refreshedOnce = true;
        const freshHeaders = await buildHeaders(options, hasBody, true);
        if (freshHeaders.has('Authorization')) {
          const retryRes = await fetch(path, {
            method,
            headers: freshHeaders,
            body: hasBody ? JSON.stringify(options.body) : undefined,
            credentials: 'same-origin',
            signal: options.signal,
          });
          if (retryRes.ok) {
            if (retryRes.status === 204) return undefined as T;
            if (!isJsonResponse(retryRes)) {
              throw new ApiError(502, 'Backend API is unavailable on this static host.', 'NON_JSON_RESPONSE');
            }
            return (await retryRes.json()) as T;
          }
          const payload = isJsonResponse(retryRes) ? await retryRes.json().catch(() => ({})) : {};
          throw new ApiError(
            retryRes.status,
            typeof payload.error === 'string' ? payload.error : 'Authentication required.',
            typeof payload.code === 'string' ? payload.code : 'UNAUTHORIZED',
            payload.details,
          );
        }
      }

      if (res.ok) {
        if (res.status === 204) return undefined as T;
        if (!isJsonResponse(res)) {
          throw new ApiError(502, 'Backend API is unavailable on this static host.', 'NON_JSON_RESPONSE');
        }
        return (await res.json()) as T;
      }

      if (!isJsonResponse(res) && (res.status === 404 || res.status === 405 || isHtmlResponse(res))) {
        throw new ApiError(res.status, 'Backend API is unavailable on this static host.', 'NON_JSON_RESPONSE');
      }

      const payload = isJsonResponse(res) ? await res.json().catch(() => ({})) : {};
      const message =
        typeof payload.error === 'string'
          ? payload.error
          : res.status >= 500
            ? 'The server could not complete your request. Please retry.'
            : 'Request could not be completed.';
      const err = new ApiError(
        res.status,
        message,
        typeof payload.code === 'string' ? payload.code : 'ERROR',
        payload.details,
      );

      if (canRetry && isTransientStatus(res.status) && attempt < maxAttempts) {
        lastError = err;
        const backoff = 500 * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 250);
        await sleep(backoff);
        continue;
      }

      throw err;
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.isNetworkError && canRetry && attempt < maxAttempts) {
          lastError = err;
        } else {
          throw err;
        }
      } else if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      } else {
        const netErr = new ApiError(
          0,
          navigator.onLine
            ? 'Could not reach KwartaKo right now. Check your connection and retry.'
            : 'You appear to be offline. Your input is preserved — retry once connected.',
          'NETWORK_ERROR',
          undefined,
          true,
        );
        if (!canRetry || attempt >= maxAttempts) {
          throw netErr;
        }
        lastError = netErr;
      }

      const backoff = 500 * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 250);
      await sleep(backoff);
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new ApiError(0, 'Network request failed.', 'NETWORK_ERROR', undefined, true);
}

export async function uploadAttachmentFile(file: File): Promise<{
  attachment: AttachmentMeta;
  syncVersion: number;
}> {
  const headers = new Headers();
  headers.set('X-Requested-With', 'XMLHttpRequest');
  headers.set('Content-Type', file.type || 'application/octet-stream');
  headers.set('X-File-Name', encodeURIComponent(file.name));
  const token = await getFirebaseIdToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  let res: Response;
  try {
    res = await fetch('/api/attachments', {
      method: 'POST',
      headers,
      body: file,
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError(0, 'Upload failed due to a network error. Please retry.', 'NETWORK_ERROR', undefined, true);
  }

  if (!res.ok) {
    if (res.status === 404 || res.status === 405 || !isJsonResponse(res)) {
      throw new ApiError(501, STATIC_HOST_UPLOAD_MSG, 'STATIC_HOST_NO_STORAGE');
    }
    const payload = await res.json().catch(() => ({}));
    throw new ApiError(
      res.status,
      typeof payload.error === 'string' ? payload.error : 'Could not upload file.',
      typeof payload.code === 'string' ? payload.code : 'UPLOAD_FAILED',
    );
  }

  if (!isJsonResponse(res)) {
    throw new ApiError(501, STATIC_HOST_UPLOAD_MSG, 'STATIC_HOST_NO_STORAGE');
  }

  const data = (await res.json()) as { attachment: AttachmentMeta; syncVersion: number };
  if (data?.attachment?.id) {
    cacheAttachmentMeta(data.attachment);
  }
  return data;
}

export async function fetchAttachmentObjectUrl(attachmentId: string): Promise<{ url: string; blob: Blob }> {
  const headers = new Headers();
  headers.set('X-Requested-With', 'XMLHttpRequest');
  const token = await getFirebaseIdToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const res = await fetch(`/api/attachments/${encodeURIComponent(attachmentId)}/content`, {
    method: 'GET',
    headers,
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (!res.ok) {
    if (res.status === 404 || res.status === 405 || !isJsonResponse(res)) {
      throw new ApiError(501, STATIC_HOST_VIEW_MSG, 'STATIC_HOST_NO_STORAGE');
    }
    const payload = await res.json().catch(() => ({}));
    throw new ApiError(
      res.status,
      typeof payload.error === 'string' ? payload.error : 'Unable to load attachment.',
    );
  }
  if (isHtmlResponse(res)) {
    throw new ApiError(501, STATIC_HOST_VIEW_MSG, 'STATIC_HOST_NO_STORAGE');
  }
  const blob = await res.blob();
  return { url: URL.createObjectURL(blob), blob };
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    a.remove();
  }, 1500);
}
