(function () {
  'use strict';

  const FB = window.FoodBridge;
  const form = document.getElementById('signup-form');
  const nameInput = document.getElementById('signup-name');
  const emailInput = document.getElementById('signup-email');
  const passwordInput = document.getElementById('signup-password');
  const submitButton = document.getElementById('signup-submit');
  const passwordToggle = document.getElementById('signup-password-toggle');

  FB.redirectIfAuthenticated();

  if (passwordToggle) {
    passwordToggle.addEventListener('click', function () {
      const showing = passwordInput.type === 'text';
      passwordInput.type = showing ? 'password' : 'text';
      passwordToggle.textContent = showing ? 'Show' : 'Hide';
      passwordToggle.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
    });
  }

  [['signup-name', nameInput], ['signup-email', emailInput], ['signup-password', passwordInput]].forEach(function (pair) {
    pair[1].addEventListener('input', function () {
      FB.clearFieldError(pair[0]);
    });
  });

  function routeValidationError(message) {
    const lower = String(message || '').toLowerCase();
    if (lower.includes('email')) {
      FB.setFieldError('signup-email', 'Enter a complete email address, like name@example.com.');
    } else if (lower.includes('password')) {
      FB.setFieldError('signup-password', 'Use a password of at least 8 characters.');
    } else if (lower.includes('name')) {
      FB.setFieldError('signup-name', 'Enter your name using at least 2 characters.');
    } else {
      FB.setFormError(form, message);
    }
  }

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    FB.clearFormErrors(form);

    const name = nameInput.value.trim();
    const email = emailInput.value.trim();
    const password = passwordInput.value;
    let valid = true;

    if (name.length < 2) {
      FB.setFieldError('signup-name', 'Enter your name using at least 2 characters.');
      valid = false;
    }
    if (!email) {
      FB.setFieldError('signup-email', 'Enter your email address.');
      valid = false;
    } else if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      FB.setFieldError('signup-email', 'Enter a complete email address, like name@example.com.');
      valid = false;
    }
    if (password.length < 8) {
      FB.setFieldError('signup-password', 'Use a password of at least 8 characters.');
      valid = false;
    } else if (new TextEncoder().encode(password).length > 72) {
      FB.setFieldError('signup-password', 'Use a shorter password of 72 bytes or less.');
      valid = false;
    }

    if (!valid) {
      return;
    }

    FB.setButtonLoading(submitButton, true, 'Creating account...');
    try {
      await FB.api('/api/auth/register', {
        method: 'POST',
        body: { name: name, email: email, password: password },
        redirectOn401: false,
      });
    } catch (error) {
      if (error.status === 409) {
        FB.setFieldError('signup-email', 'That email is already registered. Try logging in instead.');
      } else if (error.status === 429) {
        FB.setFormError(form, 'Too many account attempts. Please wait a minute before trying again.');
      } else if (error.status === 422) {
        routeValidationError(error.message);
      } else {
        FB.setFormError(form, error.message);
      }
      FB.setButtonLoading(submitButton, false);
      return;
    }

    try {
      const payload = await FB.api('/api/auth/login', {
        method: 'POST',
        body: { email: email, password: password },
        redirectOn401: false,
      });
      FB.setToken(payload.token);
      window.location.assign('/');
    } catch (error) {
      FB.setFormError(form, 'Your account is ready. Please sign in from the login page.');
      window.setTimeout(function () {
        window.location.assign('/login');
      }, 1200);
    }
  });
})();
