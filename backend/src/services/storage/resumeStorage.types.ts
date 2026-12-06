export type ResumeStorageProviderName = 'disabled' | 'r2' | 'memory-test';

export interface ValidatedPdfUpload {
  buffer: Buffer;
  originalFilename: string;
  mimeType: 'application/pdf';
  sizeBytes: number;
  sha256: string;
}

export interface StoredResumeObject {
  provider: 'r2' | 'memory-test';
  objectKey: string;
  originalFilename: string;
  mimeType: 'application/pdf';
  sizeBytes: number;
  sha256: string;
  uploadedAt: Date;
}

export interface DownloadedResumeObject {
  buffer: Buffer;
  contentType: 'application/pdf';
  sizeBytes: number;
}

export interface ResumeStorageProvider {
  readonly name: ResumeStorageProviderName;
  isAvailable(): boolean;
  putObject(params: {
    careerId: string;
    file: ValidatedPdfUpload;
  }): Promise<StoredResumeObject>;
  getObject(objectKey: string, options?: { signal?: AbortSignal }): Promise<DownloadedResumeObject>;
  deleteObject(objectKey: string): Promise<void>;
}
