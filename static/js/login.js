(function () {
  'use strict';

  const FB = window.FoodBridge;
  const form = document.getElementById('login-form');
  const emailInput = document.getElementById('login-email');
  const passwordInput = document.getElementById('login-password');
  const submitButton = document.getElementById('login-submit');
  const passwordToggle = document.getElementById('login-password-toggle');

  FB.redirectIfAuthenticated();

  if (passwordToggle) {
    passwordToggle.addEventListener('click', function () {
      const showing = passwordInput.type === 'text';
      passwordInput.type = showing ? 'password' : 'text';
      passwordToggle.textContent = showing ? 'Show' : 'Hide';
      passwordToggle.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
    });
  }

  emailInput.addEventListener('input', function () {
    FB.clearFieldError('login-email');
  });
  passwordInput.addEventListener('input', function () {
    FB.clearFieldError('login-password');
  });

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    FB.clearFormErrors(form);

    const email = emailInput.value.trim();
    const password = passwordInput.value;
    let valid = true;

    if (!email) {
      FB.setFieldError('login-email', 'Enter your email address.');
      valid = false;
    } else if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      FB.setFieldError('login-email', 'Enter a complete email address, like name@example.com.');
      valid = false;
    }

    if (!password) {
      FB.setFieldError('login-password', 'Enter your password.');
      valid = false;
    }

    if (!valid) {
      return;
    }

    FB.setButtonLoading(submitButton, true, 'Signing in...');
    try {
      const payload = await FB.api('/api/auth/login', {
        method: 'POST',
        body: { email: email, password: password },
        redirectOn401: false,
      });
      FB.setToken(payload.token);
      window.location.assign('/');
    } catch (error) {
      if (error.status === 401) {
        FB.setFormError(form, 'Email or password is incorrect. Please check both and try again.');
      } else if (error.status === 429) {
        FB.setFormError(form, 'Too many sign-in attempts. Please wait a minute before trying again.');
      } else {
        FB.setFormError(form, error.message);
      }
      FB.setButtonLoading(submitButton, false);
    }
  });
})();
