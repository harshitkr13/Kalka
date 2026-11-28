import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MediaSelectorField } from '@/components/admin/media/MediaSelectorField';
import * as mediaApi from '@/lib/api/mediaAssets';

vi.mock('@/contexts/AdminAuthContext', () => ({
  useAdminAuth: () => ({
    hasPermission: (perm: string) => perm === 'media:view' || perm === 'media:upload',
  }),
}));

describe('MediaSelectorField', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('preserves existing manual image paths and selects paginated active library assets', async () => {
    const onChange = vi.fn();

    const fetchSpy = vi.spyOn(mediaApi, 'fetchMediaAssets').mockImplementation(async (params) => {
      const page = params?.page || 1;
      return {
        success: true,
        data: [
          {
            _id: `asset-page-${page}`,
            title: page === 1 ? 'First Page Banner' : 'Second Page Press Photo',
            tags: ['media'],
            category: 'media',
            storageProvider: 'cloudinary',
            publicId: `kalka/media/photo-${page}`,
            folder: 'kalka/media',
            originalFilename: `photo-${page}.png`,
            mimeType: 'image/png',
            format: 'png',
            resourceType: 'image',
            bytes: 4096,
            width: 1200,
            height: 630,
            checksumSha256: 'a'.repeat(64),
            lifecycleStatus: 'active',
            secureUrl: `https://res.cloudinary.com/demo/image/upload/v1/kalka/photo-${page}.png`,
            createdAt: '2026-11-28T08:00:00.000Z',
            updatedAt: '2026-11-28T08:00:00.000Z',
          },
        ],
        meta: { total: 30, page, limit: 24, totalPages: 2 },
      };
    });

    render(
      <MediaSelectorField
        label="Cover Image"
        value="/assets/news/existing-cover.png"
        onChange={onChange}
        defaultCategory="media"
      />
    );

    expect(screen.getByDisplayValue('/assets/news/existing-cover.png')).toBeInTheDocument();
    expect(screen.getByAltText('Selected preview')).toHaveAttribute(
      'src',
      '/assets/news/existing-cover.png'
    );

    fireEvent.click(screen.getByRole('button', { name: /Browse Media Library/i }));

    await waitFor(() => {
      expect(screen.getByText('First Page Banner')).toBeInTheDocument();
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.objectContaining({ selectableOnly: true, page: 1, limit: 24 })
    );

    fireEvent.click(screen.getByRole('button', { name: /^Next$/i }));
    await waitFor(() => {
      expect(screen.getByText('Second Page Press Photo')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Second Page Press Photo'));
    expect(onChange).toHaveBeenCalledWith(
      'https://res.cloudinary.com/demo/image/upload/v1/kalka/photo-2.png'
    );
  });
});
