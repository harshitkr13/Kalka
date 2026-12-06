import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: rootDir,
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    exclude: ['tests/integration/**/*.test.ts'],
    testTimeout: 10000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
      reportsDirectory: './coverage',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.d.ts', 'src/server.ts', 'src/utils/seeder.ts'],
      thresholds: {
        statements: 55,
        branches: 45,
        functions: 55,
        lines: 55,
      },
    },
    env: {
      NODE_ENV: 'test',
      MONGODB_URI: 'mongodb://127.0.0.1:27017/kalka_unit_mock_isolated',
      GOOGLE_CLIENT_ID: 'mock-google-client-id.apps.googleusercontent.com',
      GOOGLE_CLIENT_SECRET: 'mock-google-client-secret-value',
      GOOGLE_CALLBACK_URL: 'http://localhost:5000/api/auth/google/callback',
      FRONTEND_URL: 'http://localhost:3000',
      CORS_ORIGIN: 'http://localhost:3000,https://kalka-ten.vercel.app',
      CORS_PREVIEW_ORIGINS: '',
      SESSION_SECRET: 'test_session_secret_min_32_characters_long_for_vitest_mocking',
      ADMIN_ALLOWED_EMAILS:
        'admin@kalka.co,super_admin@kalka.co,content_manager@kalka.co,editor@kalka.co,lead_manager@kalka.co,hr_manager@kalka.co,demoted@kalka.co',
      EMAIL_ENABLED: 'false',
      EMAIL_API_KEY: '',
      EMAIL_FROM: '',
      NOTIFICATION_RECEIVER_EMAIL: 'kalkacomediaconsultancy@gmail.com',
      EMAIL_REPLY_TO: 'kalkacomediaconsultancy@gmail.com',
      HR_NOTIFICATION_EMAIL: 'kalkacomediaconsultancy@gmail.com',
      RESUME_STORAGE_PROVIDER: 'disabled',
      R2_ACCOUNT_ID: '',
      R2_ACCESS_KEY_ID: '',
      R2_SECRET_ACCESS_KEY: '',
      R2_BUCKET_NAME: '',
      MEDIA_STORAGE_PROVIDER: 'disabled',
      MEDIA_PERMANENT_DELETE_ENABLED: 'false',
      CLOUDINARY_CLOUD_NAME: '',
      CLOUDINARY_API_KEY: '',
      CLOUDINARY_API_SECRET: '',
    },
  },
});
