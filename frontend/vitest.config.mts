import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: rootDir,
  plugins: [react()],
  resolve: {
    alias: {
      '@': rootDir,
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    testTimeout: 10000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
      reportsDirectory: './coverage',
      include: [
        'lib/apiBase.ts',
        'lib/availability/backendAvailability.ts',
        'contexts/BackendAvailabilityContext.tsx',
        'components/ui/BackendConnectionBanner.tsx',
        'components/ui/CmsUnavailableState.tsx',
        'components/admin/media/MediaUploadModal.tsx',
        'components/admin/media/MediaSelectorField.tsx',
        'components/admin/cms/PublishControls.tsx',
        'components/layout/Footer.tsx',
        'app/contact/ContactFormSection.tsx',
        'app/admin/page.tsx',
        'app/admin/settings/page.tsx',
        'app/admin/users/page.tsx',
        'app/admin/leads/[id]/page.tsx',
      ],
    },
  },
});
