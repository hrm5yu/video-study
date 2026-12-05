import { defineEnv, string } from 'void/env';

export default defineEnv({
  APP_USERNAME: string().optional(),
  APP_PASSWORD: string().optional(),
});
