import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PublishControls } from '@/components/admin/cms/PublishControls';

const mockHasPermission = vi.fn();

vi.mock('@/contexts/AdminAuthContext', () => ({
  useAdminAuth: () => ({
    hasPermission: mockHasPermission,
  }),
}));

describe('PublishControls', () => {
  it('disables publishing for EDITOR without content:publish while keeping draft save active', () => {
    const onSaveDraft = vi.fn();
    const onPublish = vi.fn();
    mockHasPermission.mockReturnValue(false);

    render(
      <PublishControls
        currentStatus="draft"
        backHref="/admin/news"
        onSaveDraft={onSaveDraft}
        onPublish={onPublish}
      />
    );

    const publishBtn = screen.getByRole('button', { name: /Publish to Website/i });
    expect(publishBtn).toBeDisabled();
    expect(publishBtn).toHaveAttribute('title', expect.stringMatching(/CONTENT_MANAGER/i));

    const draftBtn = screen.getByRole('button', { name: /Save as Draft/i });
    fireEvent.click(draftBtn);
    expect(onSaveDraft).toHaveBeenCalledTimes(1);
    expect(onPublish).not.toHaveBeenCalled();
  });

  it('enables publishing for users authorized with content:publish', () => {
    const onPublish = vi.fn();
    mockHasPermission.mockReturnValue(true);

    render(
      <PublishControls
        currentStatus="published"
        backHref="/admin/news"
        onSaveDraft={vi.fn()}
        onPublish={onPublish}
      />
    );

    const updateBtn = screen.getByRole('button', { name: /Update Published/i });
    expect(updateBtn).toBeEnabled();
    fireEvent.click(updateBtn);
    expect(onPublish).toHaveBeenCalledTimes(1);
  });
});
