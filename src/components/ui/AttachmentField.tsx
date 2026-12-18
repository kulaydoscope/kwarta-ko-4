import React, { useEffect, useRef, useState } from 'react';
import { Download, Eye, FileText, Image as ImageIcon, Loader2, Paperclip, Trash2, Upload } from 'lucide-react';
import { fetchAttachmentObjectUrl, triggerBlobDownload, uploadAttachmentFile } from '../../lib/api.ts';
import { formatFileSize } from '../../shared/finance.ts';
import { ALLOWED_ATTACHMENT_MIMES, MAX_ATTACHMENT_BYTES, type AttachmentMeta } from '../../shared/types.ts';
import { Button, Modal } from './Primitives.tsx';

interface AttachmentFieldProps {
  label?: string;
  value: AttachmentMeta | null;
  onChange: (next: AttachmentMeta | null) => void;
  onPreview: (meta: AttachmentMeta) => void;
  disabled?: boolean;
}

export function AttachmentField({
  label = 'Receipt or document (optional)',
  value,
  onChange,
  onPreview,
  disabled = false,
}: AttachmentFieldProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setError(null);

    if (file.size > MAX_ATTACHMENT_BYTES) {
      setError('File exceeds the 5 MB maximum upload size.');
      return;
    }
    if (file.type && !(ALLOWED_ATTACHMENT_MIMES as readonly string[]).includes(file.type)) {
      setError('Upload a PNG, JPEG, WebP image or a PDF document.');
      return;
    }

    setUploading(true);
    try {
      const res = await uploadAttachmentFile(file);
      onChange(res.attachment);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed. Please retry.');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-1.5">
      <span className="block text-[13px] font-medium text-kk-ink-2">{label}</span>
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,application/pdf"
        aria-label={label}
        disabled={disabled || uploading}
        className="sr-only"
        onChange={(e) => void handleFileSelected(e.target.files?.[0])}
      />

      {value ? (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-kk-border bg-kk-bg px-3.5 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            {value.mimeType.startsWith('image/') ? (
              <ImageIcon className="h-4.5 w-4.5 shrink-0 text-kk-positive" aria-hidden="true" />
            ) : (
              <FileText className="h-4.5 w-4.5 shrink-0 text-kk-positive" aria-hidden="true" />
            )}
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-kk-ink">{value.fileName}</p>
              <p className="text-xs text-kk-muted tabular-nums">
                {value.mimeType === 'application/pdf' ? 'PDF document' : 'Image'} · {formatFileSize(value.sizeBytes)}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <Button variant="ghost" size="sm" onClick={() => onPreview(value)} aria-label="View attachment">
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              View
            </Button>
            <Button
              variant="ghost"
              size="sm"
              loading={uploading}
              disabled={disabled}
              onClick={() => inputRef.current?.click()}
              aria-label="Replace attachment"
            >
              Replace
            </Button>
            <button
              type="button"
              disabled={disabled || uploading}
              onClick={() => onChange(null)}
              aria-label="Remove attachment"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-kk-muted hover:bg-kk-danger-soft hover:text-kk-danger "
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          disabled={disabled || uploading}
          onClick={() => inputRef.current?.click()}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-kk-border bg-kk-bg px-4 py-3.5 text-sm text-kk-ink-2 transition-colors hover:border-kk-accent hover:text-kk-ink disabled:opacity-50"
        >
          {uploading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin text-kk-positive" aria-hidden="true" />
              Uploading securely…
            </>
          ) : (
            <>
              <Upload className="h-4 w-4 text-kk-positive" aria-hidden="true" />
              Attach PNG, JPEG, WebP, or PDF (max 5 MB)
            </>
          )}
        </button>
      )}
      {error && (
        <p role="alert" className="text-xs text-kk-danger">
          {error}
        </p>
      )}
      <p className="text-[11px] text-kk-muted">
        Optional receipt upload (requires configured object storage such as Firebase Storage or Cloudflare R2 when sign-in is disabled).
      </p>
    </div>
  );
}

export function AttachmentTriggerButton({
  attachment,
  onClick,
}: {
  attachment: AttachmentMeta | null;
  onClick: (meta: AttachmentMeta) => void;
}) {
  if (!attachment) return null;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick(attachment);
      }}
      aria-label={`View attachment ${attachment.fileName}`}
      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-kk-positive hover:bg-kk-accent-soft "
    >
      <Paperclip className="h-3 w-3" aria-hidden="true" />
      Receipt
    </button>
  );
}

export function AttachmentViewerModal({
  attachment,
  onClose,
}: {
  attachment: AttachmentMeta | null;
  onClose: () => void;
}) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    if (!attachment) {
      setObjectUrl(null);
      setBlob(null);
      setError(null);
      return;
    }

    let cancelled = false;
    let activeUrl: string | null = null;
    setLoading(true);
    setError(null);
    setObjectUrl(null);
    setBlob(null);

    void fetchAttachmentObjectUrl(attachment.id)
      .then((res) => {
        if (cancelled) {
          URL.revokeObjectURL(res.url);
          return;
        }
        activeUrl = res.url;
        setObjectUrl(res.url);
        setBlob(res.blob);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load attachment.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      if (activeUrl) URL.revokeObjectURL(activeUrl);
    };
  }, [attachment, reloadTick]);

  const isImage = attachment?.mimeType.startsWith('image/');
  const isPdf = attachment?.mimeType === 'application/pdf';

  return (
    <Modal
      open={Boolean(attachment)}
      onClose={onClose}
      title={attachment?.fileName ?? 'Attachment'}
      description={
        attachment
          ? `${isImage ? 'Image' : isPdf ? 'PDF document' : 'File'} · ${formatFileSize(attachment.sizeBytes)}`
          : undefined
      }
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          {attachment && blob && (
            <Button onClick={() => triggerBlobDownload(blob, attachment.fileName)}>
              <Download className="h-4 w-4" aria-hidden="true" />
              Download
            </Button>
          )}
        </>
      }
    >
      <div className="flex min-h-[280px] items-center justify-center rounded-xl bg-kk-bg p-4 ">
        {loading && (
          <div className="flex flex-col items-center gap-2 text-sm text-kk-muted">
            <Loader2 className="h-6 w-6 animate-spin text-kk-positive" aria-hidden="true" />
            Loading private file…
          </div>
        )}
        {!loading && error && (
          <div className="text-center">
            <p className="text-sm text-kk-danger">{error}</p>
            <Button
              variant="secondary"
              size="sm"
              className="mt-3"
              onClick={() => setReloadTick((n) => n + 1)}
            >
              Retry
            </Button>
          </div>
        )}
        {!loading && !error && objectUrl && isImage && attachment && (
          <img
            src={objectUrl}
            alt={`Receipt attachment: ${attachment.fileName}`}
            referrerPolicy="no-referrer"
            className="max-h-[65vh] w-auto rounded-lg object-contain"
          />
        )}
        {!loading && !error && objectUrl && isPdf && attachment && (
          <div className="flex w-full flex-col items-center gap-4">
            <iframe
              src={objectUrl}
              title={attachment.fileName}
              className="h-[58vh] w-full rounded-lg border border-kk-border bg-white"
            />
            <p className="text-xs text-kk-muted">
              If your mobile browser does not render embedded PDFs, use Download above.
            </p>
          </div>
        )}
      </div>
    </Modal>
  );
}
