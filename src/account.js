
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

export function passwordInput(id,autocomplete,options='') {
  return `<div class="password-field"><input id="${id}" class="full" type="password" autocomplete="${autocomplete}" ${options}>
    <button type="button" class="password-toggle ghost" data-password-toggle="${id}" aria-label="Show password" aria-pressed="false">
      <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>
    </button></div>`;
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
      ${passwordInput('account-password',signup ? 'new-password' : 'current-password',
        `required ${signup ? 'minlength="8"' : ''} maxlength="128" placeholder="${signup ? 'At least 8 characters' : 'Enter your password'}"`)}

      ${signup ? `<label for="confirm-password">Confirm password</label>
        ${passwordInput('confirm-password','new-password','required maxlength="128" aria-describedby="confirm-password-error"')}
        <p id="confirm-password-error" class="danger" role="alert" hidden>Passwords do not match.</p>
        ${optionalRecoveryEmail()}` : ''}

      <p id="auth-error" class="muted" role="alert" hidden></p>

      <button class="primary full space" type="submit">
        ${signup ? 'Create account' : 'Sign in'}
      </button>
    </form>
  `;
}
