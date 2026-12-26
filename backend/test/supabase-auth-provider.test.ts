import { AuthApiError } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';

import { mapAuthError } from '../src/modules/auth/supabase-auth-provider.js';

function apiError(code: string, status = 400) {
  return new AuthApiError('mensagem do supabase', status, code);
}

describe('mapAuthError', () => {
  it.each([
    ['invalid_credentials', 401, 'UNAUTHORIZED'],
    ['email_not_confirmed', 403, 'EMAIL_NOT_CONFIRMED'],
    ['email_exists', 409, 'CONFLICT'],
    ['user_already_exists', 409, 'CONFLICT'],
    ['weak_password', 400, 'VALIDATION_ERROR'],
    ['refresh_token_not_found', 401, 'UNAUTHORIZED'],
    ['session_expired', 401, 'UNAUTHORIZED'],
    ['otp_expired', 400, 'INVALID_RESET_LINK'],
    ['over_request_rate_limit', 429, 'TOO_MANY_REQUESTS'],
    ['signup_disabled', 403, 'SIGNUP_DISABLED'],
  ])('%s vira HTTP %i (%s)', (code, statusCode, appCode) => {
    const error = mapAuthError(apiError(code));

    expect(error.statusCode).toBe(statusCode);
    expect(error.code).toBe(appCode);
  });

  it('não repassa a mensagem interna do Supabase em falhas desconhecidas', () => {
    const error = mapAuthError(apiError('unexpected_failure', 500));

    expect(error.statusCode).toBe(503);
    expect(error.message).not.toContain('supabase');
  });

  it('trata erros de rede como serviço indisponível', () => {
    const error = mapAuthError(new Error('fetch failed'));

    expect(error.statusCode).toBe(503);
    expect(error.code).toBe('AUTH_UNAVAILABLE');
  });
});
