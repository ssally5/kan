
export function optionalRecoveryEmail() {
  return `
    <label for="recovery-email">Recovery email (optional)</label>
    <input id="recovery-email" name="recoveryEmail" class="full"
           type="email" autocomplete="email"
           placeholder="you@example.com">
    <p class="muted">
      Not required to create an account.
      Email-based password recovery will be available
      after we add verification.
    </p>
  `;
}

export function accountForm(type) {
  const signup = type === 'signup';
  const title = signup ? 'Create account' : 'Sign in';

  return `
    <h2>${title}</h2>
    <form id="auth-form">
      <label for="account-username">Username</label>
      <input id="account-username" class="full"
             required minlength="3" maxlength="30"
             pattern="[A-Za-z0-9_]{3,30}"
             autocomplete="username"
             placeholder="3–30 letters, numbers, or underscores">

      <label for="account-password">Password</label>
      <input id="account-password" class="full"
             type="password" required
             minlength="8" maxlength="128"
             autocomplete="${signup ? 'new-password' : 'current-password'}"
             placeholder="${signup ? 'At least 8 characters' : 'Enter your password'}">

      ${signup ? optionalRecoveryEmail() : ''}

      <p id="auth-error" class="muted" role="alert" hidden></p>

      <button class="primary full space" type="submit">
        ${signup ? 'Create account' : 'Sign in'}
      </button>
    </form>
  `;
}
