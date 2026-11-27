import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    testTimeout: 10000,
    env: {
      NODE_ENV: 'test',
      MONGODB_URI: process.env.MONGODB_URI || 'mongodb+srv://mock-test:mock-pass@cluster0.test.mongodb.net/test',
      GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID || 'mock-google-client-id.apps.googleusercontent.com',
      GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET || 'mock-google-client-secret-value',
      GOOGLE_CALLBACK_URL: 'http://localhost:5000/api/auth/google/callback',
      FRONTEND_URL: 'http://localhost:3000',
      CORS_ORIGIN: 'http://localhost:3000,https://kalka-ten.vercel.app',
      CORS_PREVIEW_ORIGINS: '',
      SESSION_SECRET: process.env.SESSION_SECRET || 'test_session_secret_min_32_characters_long_for_vitest_mocking',
      ADMIN_ALLOWED_EMAILS: 'admin@kalka.co,editor@kalka.co',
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
    },
  },
});
