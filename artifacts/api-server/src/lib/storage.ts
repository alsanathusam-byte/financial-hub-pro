import { randomUUID } from "crypto";
import { Storage, type File } from "@google-cloud/storage";

const REPLIT_SIDECAR_ENDPOINT = "http://127.0.0.1:1106";

export const objectStorageClient = new Storage({
  credentials: {
    audience: "replit",
    subject_token_type: "access_token",
    token_url: `${REPLIT_SIDECAR_ENDPOINT}/token`,
    type: "external_account",
    credential_source: {
      url: `${REPLIT_SIDECAR_ENDPOINT}/credential`,
      format: {
        type: "json",
        subject_token_field_name: "access_token",
      },
    },
    universe_domain: "googleapis.com",
  },
  projectId: "",
});

function getPrivateObjectDir(): string {
  const dir = process.env["PRIVATE_OBJECT_DIR"];
  if (!dir) throw new Error("PRIVATE_OBJECT_DIR not set");
  return dir.endsWith("/") ? dir.slice(0, -1) : dir;
}

function parseObjectPath(fullPath: string): { bucketName: string; objectName: string } {
  const clean = fullPath.startsWith("/") ? fullPath.slice(1) : fullPath;
  const [bucketName, ...rest] = clean.split("/");
  return { bucketName: bucketName ?? "", objectName: rest.join("/") };
}

/** Save a buffer under the private dir; returns the object key (e.g. "invoices/<uuid>.jpg"). */
export async function saveObject(
  prefix: string,
  buffer: Buffer,
  contentType: string,
  extension: string,
  options?: { metadata?: Record<string, string> },
): Promise<string> {
  const key = `${prefix}/${randomUUID()}${extension}`;
  const fullPath = `${getPrivateObjectDir()}/${key}`;
  const { bucketName, objectName } = parseObjectPath(fullPath);
  const file = objectStorageClient.bucket(bucketName).file(objectName);
  await file.save(buffer, {
    contentType,
    resumable: false,
    metadata: options?.metadata ? { metadata: options.metadata } : undefined,
  });
  return key;
}

/** Get a GCS File handle for a stored object key. */
export function getObjectFile(key: string): File {
  const fullPath = `${getPrivateObjectDir()}/${key}`;
  const { bucketName, objectName } = parseObjectPath(fullPath);
  return objectStorageClient.bucket(bucketName).file(objectName);
}

export async function deleteObject(key: string): Promise<void> {
  await getObjectFile(key).delete({ ignoreNotFound: true });
}

export async function downloadObject(key: string): Promise<Buffer> {
  const [buffer] = await getObjectFile(key).download();
  return buffer;
}

/** Normalize invoice evidence to the same readable JPEG format used by the migration. */
export async function compressInvoiceImage(buffer: Buffer): Promise<Buffer> {
  const sharp = (await import("sharp")).default;
  return sharp(buffer, { failOn: "error" })
    .rotate()
    .jpeg({ quality: 72, mozjpeg: true })
    .toBuffer();
}

export function getStoredObjectKey(value: string): string | null {
  const marker = "/api/objects/";
  const markerIndex = value.indexOf(marker);
  if (markerIndex < 0) return null;
  const rawName = value.slice(markerIndex + marker.length).split("?")[0];
  try {
    const key = decodeURIComponent(rawName);
    if (!key.startsWith("invoices/") || key.includes("..") || key.includes("//")) return null;
    return key;
  } catch {
    return null;
  }
}

export async function listObjects(prefix: string): Promise<Array<{ key: string; file: File }>> {
  const fullPath = `${getPrivateObjectDir()}/${prefix}`;
  const { bucketName, objectName } = parseObjectPath(fullPath);
  const objectPrefix = objectName.endsWith("/") ? objectName : `${objectName}/`;
  const [files] = await objectStorageClient.bucket(bucketName).getFiles({ prefix: objectPrefix });
  return files.map((file) => ({
    key: `${prefix}/${file.name.slice(objectPrefix.length)}`,
    file,
  }));
}
