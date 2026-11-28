import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MediaUploadModal } from '@/components/admin/media/MediaUploadModal';
import * as mediaApi from '@/lib/api/mediaAssets';

describe('MediaUploadModal', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    URL.createObjectURL = vi.fn(() => 'blob:http://localhost/mock-preview');
    URL.revokeObjectURL = vi.fn();
  });

  it('rejects unsupported SVG format and oversized (>5MB) files before upload', () => {
    const uploadSpy = vi.spyOn(mediaApi, 'uploadMediaAssetFile');
    const { container } = render(
      <MediaUploadModal isOpen onClose={vi.fn()} onUploaded={vi.fn()} />
    );

    const fileInput = container.querySelector('#media-asset-file-input') as HTMLInputElement;
    expect(fileInput).toBeTruthy();

    const svgFile = new File(['<svg></svg>'], 'evil.svg', { type: 'image/svg+xml' });
    fireEvent.change(fileInput, { target: { files: [svgFile] } });
    expect(screen.getByText(/Unsupported format/i)).toBeInTheDocument();

    const oversizedPng = new File([new Uint8Array(5 * 1024 * 1024 + 512)], 'huge.png', {
      type: 'image/png',
    });
    fireEvent.change(fileInput, { target: { files: [oversizedPng] } });
    expect(screen.getByText(/exceeds the maximum 5 MB limit/i)).toBeInTheDocument();
    expect(uploadSpy).not.toHaveBeenCalled();
  });

  it('blocks uploads when MEDIA_STORAGE_PROVIDER is disabled in storageStatus', () => {
    render(
      <MediaUploadModal
        isOpen
        onClose={vi.fn()}
        onUploaded={vi.fn()}
        storageStatus={{
          provider: 'disabled',
          configured: false,
          permanentDeleteEnabled: false,
          reason: 'Zero-cost budget mode: Cloudinary upload disabled.',
        }}
      />
    );

    expect(screen.getByText(/Cloudinary Storage Disabled/i)).toBeInTheDocument();
    expect(screen.getByText(/Zero-cost budget mode/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Upload Asset/i })).toBeDisabled();
  });

  it('creates preview URL, revokes object URL on cleanup, and prevents duplicate submit during upload', async () => {
    const onUploaded = vi.fn();
    let resolveUpload!: (val: { success: boolean; data: mediaApi.MediaAssetItem }) => void;

    vi.spyOn(mediaApi, 'uploadMediaAssetFile').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveUpload = resolve;
        })
    );

    const { container, unmount } = render(
      <MediaUploadModal
        isOpen
        onClose={vi.fn()}
        onUploaded={onUploaded}
        storageStatus={{ provider: 'cloudinary', configured: true, permanentDeleteEnabled: false }}
      />
    );

    const fileInput = container.querySelector('#media-asset-file-input') as HTMLInputElement;
    const pngFile = new File(['png-bytes'], 'press-cover.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [pngFile] } });

    expect(URL.createObjectURL).toHaveBeenCalledWith(pngFile);
    expect(screen.getByAltText('Selected asset preview')).toHaveAttribute(
      'src',
      'blob:http://localhost/mock-preview'
    );

    const submitBtn = screen.getByRole('button', { name: /Upload Asset/i });
    fireEvent.click(submitBtn);

    expect(screen.getByRole('button', { name: /Uploading/i })).toBeDisabled();

    resolveUpload({
      success: true,
      data: {
        _id: 'media-1',
        title: 'press cover',
        tags: ['general'],
        category: 'general',
        storageProvider: 'cloudinary',
        publicId: 'kalka/general/press-cover',
        folder: 'kalka/general',
        originalFilename: 'press-cover.png',
        mimeType: 'image/png',
        format: 'png',
        resourceType: 'image',
        bytes: 1200,
        width: 800,
        height: 450,
        checksumSha256: 'b'.repeat(64),
        lifecycleStatus: 'active',
        secureUrl: 'https://res.cloudinary.com/demo/image/upload/v1/kalka/press-cover.png',
        createdAt: '2026-11-28T08:00:00.000Z',
        updatedAt: '2026-11-28T08:00:00.000Z',
      },
    });

    await waitFor(() => {
      expect(onUploaded).toHaveBeenCalledTimes(1);
    });

    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:http://localhost/mock-preview');
  });
});
