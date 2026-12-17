// Which file types can be uploaded, which extensions they download with, and how their
// content is recognized. The client's claimed MIME type is checked against the first bytes of
// the stored object, so a renamed executable cannot pass as a PDF.

type UploadType = {
  extensions: readonly string[];
  matches: (head: Uint8Array) => boolean;
};

// Bytes read from the start of an upload to recognize its type.
export const SIGNATURE_BYTES = 4096;

const UPLOAD_TYPES: Readonly<Record<string, UploadType>> = {
  'application/pdf': {
    extensions: ['.pdf'],
    // The PDF spec allows the header anywhere in the first 1024 bytes.
    matches: (head) => indexOfAscii(head.subarray(0, 1024), '%PDF-') !== -1,
  },
  'image/jpeg': {
    extensions: ['.jpg', '.jpeg'],
    matches: (head) => startsWith(head, [0xff, 0xd8, 0xff]),
  },
  'image/png': {
    extensions: ['.png'],
    matches: (head) => startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  },
  'image/gif': {
    extensions: ['.gif'],
    matches: (head) => startsWithAscii(head, 'GIF87a') || startsWithAscii(head, 'GIF89a'),
  },
  'image/webp': {
    extensions: ['.webp'],
    matches: (head) => startsWithAscii(head, 'RIFF') && startsWithAscii(head.subarray(8), 'WEBP'),
  },
  'text/plain': {
    extensions: ['.txt'],
    matches: isUtf8Text,
  },
  // A .docx is a ZIP archive. Macro-enabled documents use .docm, which is not accepted, and
  // Word does not run macros from a file with the .docx extension.
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': {
    extensions: ['.docx'],
    matches: (head) => startsWith(head, [0x50, 0x4b, 0x03, 0x04]),
  },
};

// Types that may exist from before an upload rule changed. They can still be downloaded with
// the right extension, but new uploads are refused (.doc can carry macros).
const LEGACY_EXTENSIONS: Readonly<Record<string, readonly string[]>> = {
  'application/msword': ['.doc'],
};

export const ALLOWED_MIME_TYPES: ReadonlySet<string> = new Set(Object.keys(UPLOAD_TYPES));

export function matchesFileSignature(mimeType: string, head: Uint8Array): boolean {
  return UPLOAD_TYPES[mimeType]?.matches(head) ?? false;
}

// Bidi overrides (e.g. U+202E) can make "invoice_fdp.exe" display as "invoice_exe.pdf".
const UNSAFE_NAME_CHARACTERS =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

export function stripUnsafeNameCharacters(value: string): string {
  return value.replace(UNSAFE_NAME_CHARACTERS, '');
}

// The name a file is saved as. It always ends in an extension of its verified type, so
// "report.exe" stored as application/pdf downloads as "report.exe.pdf".
export function downloadNameFor(originalName: string, mimeType: string): string {
  const name = stripUnsafeNameCharacters(originalName).trim() || 'file';
  const extensions = UPLOAD_TYPES[mimeType]?.extensions ?? LEGACY_EXTENSIONS[mimeType];

  if (!extensions || extensions.some((ext) => name.toLowerCase().endsWith(ext))) {
    return name;
  }

  return `${name}${extensions[0]}`;
}

function startsWith(head: Uint8Array, bytes: readonly number[]): boolean {
  return head.length >= bytes.length && bytes.every((byte, i) => head[i] === byte);
}

function startsWithAscii(head: Uint8Array, text: string): boolean {
  return startsWith(
    head,
    [...text].map((char) => char.charCodeAt(0))
  );
}

function indexOfAscii(head: Uint8Array, text: string): number {
  const needle = [...text].map((char) => char.charCodeAt(0));

  for (let i = 0; i + needle.length <= head.length; i++) {
    if (needle.every((byte, j) => head[i + j] === byte)) {
      return i;
    }
  }

  return -1;
}

// UTF-8 with no NUL bytes. `stream: true` lets the sample end in the middle of a character.
function isUtf8Text(head: Uint8Array): boolean {
  if (head.includes(0)) {
    return false;
  }

  try {
    new TextDecoder('utf-8', { fatal: true }).decode(head, { stream: true });
    return true;
  } catch {
    return false;
  }
}
