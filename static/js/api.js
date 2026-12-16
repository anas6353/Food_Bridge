(function () {
  'use strict';

  const TOKEN_KEY = 'foodbridge_token';

  class ApiError extends Error {
    constructor(code, message, status) {
      super(message);
      this.name = 'ApiError';
      this.code = code;
      this.status = status;
    }
  }

  function getToken() {
    return localStorage.getItem(TOKEN_KEY);
  }

  function setToken(token) {
    localStorage.setItem(TOKEN_KEY, token);
  }

  function clearToken() {
    localStorage.removeItem(TOKEN_KEY);
  }

  async function api(url, options) {
    const config = Object.assign({}, options || {});
    const redirectOn401 = config.redirectOn401 !== false;
    delete config.redirectOn401;

    const headers = new Headers(config.headers || {});
    const token = getToken();
    if (token) {
      headers.set('Authorization', 'Bearer ' + token);
    }

    if (
      config.body &&
      typeof config.body === 'object' &&
      !(config.body instanceof FormData)
    ) {
      headers.set('Content-Type', 'application/json');
      config.body = JSON.stringify(config.body);
    }
    config.headers = headers;

    let response;
    try {
      response = await fetch(url, config);
    } catch (error) {
      throw new ApiError('NETWORK_ERROR', 'Could not reach FoodBridge. Check your connection and try again.', 0);
    }

    let payload = null;
    if (response.status !== 204) {
      try {
        payload = await response.json();
      } catch (error) {
        payload = null;
      }
    }

    if (response.status === 401 && redirectOn401) {
      clearToken();
      if (window.location.pathname !== '/login') {
        window.location.assign('/login');
      }
    }

    if (!response.ok) {
      const body = payload && payload.error ? payload.error : {};
      const message = body.message || 'The request could not be completed. Please try again.';
      const code = body.code || 'REQUEST_FAILED';
      throw new ApiError(code, message, response.status);
    }

    return payload;
  }

  function toastRegion() {
    let region = document.getElementById('toast-region');
    if (!region) {
      region = document.createElement('div');
      region.id = 'toast-region';
      region.className = 'toast-region';
      region.setAttribute('aria-live', 'polite');
      document.body.appendChild(region);
    }
    return region;
  }

  function showToast(message, kind) {
    const region = toastRegion();
    const item = document.createElement('div');
    item.className = 'toast ' + (kind === 'success' ? 'success' : 'error');
    item.setAttribute('role', 'status');
    item.textContent = message;
    region.appendChild(item);
    window.setTimeout(function () {
      item.remove();
    }, kind === 'error' ? 6500 : 4200);
  }

  function setFieldError(inputId, message) {
    const input = document.getElementById(inputId);
    const error = document.getElementById(inputId + '-error');
    if (input) {
      input.setAttribute('aria-invalid', 'true');
      if (error) {
        input.setAttribute('aria-describedby', error.id);
      }
    }
    if (error) {
      error.textContent = message;
    }
  }

  function clearFieldError(inputId) {
    const input = document.getElementById(inputId);
    const error = document.getElementById(inputId + '-error');
    if (input) {
      input.removeAttribute('aria-invalid');
    }
    if (error) {
      error.textContent = '';
    }
  }

  function clearFormErrors(form) {
    if (!form) {
      return;
    }
    form.querySelectorAll('[data-error-for]').forEach(function (element) {
      element.textContent = '';
    });
    form.querySelectorAll('[aria-invalid="true"]').forEach(function (element) {
      element.removeAttribute('aria-invalid');
    });
    const formError = form.querySelector('.form-error');
    if (formError) {
      formError.hidden = true;
      formError.textContent = '';
    }
  }

  function setFormError(form, message) {
    if (!form) {
      return;
    }
    const formError = form.querySelector('.form-error');
    if (formError) {
      formError.textContent = message;
      formError.hidden = false;
    } else {
      showToast(message, 'error');
    }
  }

  function setButtonLoading(button, loading, loadingText) {
    if (!button) {
      return;
    }
    if (loading) {
      if (!button.dataset.label) {
        button.dataset.label = button.textContent;
      }
      button.disabled = true;
      button.textContent = loadingText || 'Working...';
    } else {
      button.disabled = false;
      if (button.dataset.label) {
        button.textContent = button.dataset.label;
        delete button.dataset.label;
      }
    }
  }

  function initials(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) {
      return 'FB';
    }
    const first = Array.from(parts[0])[0] || '';
    const last = parts.length > 1 ? Array.from(parts[parts.length - 1])[0] || '' : '';
    return (first + last).toUpperCase();
  }

  function setAvatar(element, user) {
    if (!element) {
      return;
    }
    element.replaceChildren();
    if (user && user.avatar) {
      const image = document.createElement('img');
      image.src = user.avatar;
      image.alt = '';
      element.appendChild(image);
    } else {
      element.textContent = initials(user && user.name);
    }
  }

  function timeLeft(expiresAt) {
    const end = new Date(expiresAt).getTime();
    if (!Number.isFinite(end)) {
      return 'time unknown';
    }
    const minutes = Math.floor((end - Date.now()) / 60000);
    if (minutes <= 0) {
      return 'expired';
    }
    if (minutes < 60) {
      return minutes + 'm left';
    }
    const hours = Math.floor(minutes / 60);
    if (hours < 24) {
      return hours + 'h left';
    }
    return Math.floor(hours / 24) + 'd left';
  }

  function formatDistance(meters) {
    const value = Number(meters);
    if (!Number.isFinite(value)) {
      return '';
    }
    if (value < 1000) {
      return Math.max(1, Math.round(value)) + ' m';
    }
    return (value / 1000).toFixed(value < 10000 ? 1 : 0) + ' km';
  }

  function formatPrice(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) {
      return 'Rs 0';
    }
    return 'Rs ' + new Intl.NumberFormat('en-PK', { maximumFractionDigits: 0 }).format(number);
  }

  function formatDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      return 'Date unavailable';
    }
    return new Intl.DateTimeFormat('en-PK', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(date);
  }
//Validation
  function formatDateTime(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      return 'Date unavailable';
    }
    return new Intl.DateTimeFormat('en-PK', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(date);
  }

  function validateFoodTitle(value) {
    const title = String(value || '').trim();
    if (title.length < 3 || title.length > 80) {
      return 'Food name must be between 3 and 80 characters.';
    }
    const letterCount = Array.from(title).filter(function (character) {
      return /\p{L}/u.test(character);
    }).length;
    if (letterCount < 2) {
      return 'Food name must contain letters. You can add a code like #003';
    }
    if (!/^[\p{L}\p{N} .,\-#'&()/]+$/u.test(title)) {
      return "Food name can only use letters, numbers, spaces and . , - # ' & ( ) /";
    }
    return '';
  }

  function validateLocationName(value) {
    const label = String(value || '').trim();
    if (label.length < 3 || label.length > 80) {
      return 'Location name must be between 3 and 80 characters.';
    }
    const letterCount = Array.from(label).filter(function (character) {
      return /\p{L}/u.test(character);
    }).length;
    if (letterCount < 2) {
      return 'Location name must contain at least 2 letters, for example Gulberg.';
    }
    if (!/^[\p{L}\p{N} .,\-#'&()/]+$/u.test(label)) {
      return "Location name can only use letters, numbers, spaces and . , - # ' & ( ) /";
    }
    return '';
  }

  function requestBrowserLocation() {
    return new Promise(function (resolve, reject) {
      if (!navigator.geolocation) {
        reject(new Error('Location is not supported by this browser. Enter coordinates instead.'));
        return;
      }
      navigator.geolocation.getCurrentPosition(
        function (position) {
          resolve({
            lat: position.coords.latitude,
            lng: position.coords.longitude,
          });
        },
        function (error) {
          const message = error && error.code === 1
            ? 'Location permission was denied. Enter your coordinates instead.'
            : 'We could not get your location. Enter coordinates instead.';
          reject(new Error(message));
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 300000 }
      );
    });
  }

  async function requireAuth() {
    if (!getToken()) {
      window.location.replace('/login');
      return null;
    }
    try {
      const payload = await api('/api/auth/me');
      return payload.user;
    } catch (error) {
      if (error.status === 401) {
        clearToken();
        window.location.replace('/login');
      }
      return null;
    }
  }

  async function redirectIfAuthenticated() {
    if (!getToken()) {
      return false;
    }
    try {
      await api('/api/auth/me', { redirectOn401: false });
      window.location.replace('/');
      return true;
    } catch (error) {
      clearToken();
      return false;
    }
  }

  window.FoodBridge = {
    ApiError: ApiError,
    api: api,
    getToken: getToken,
    setToken: setToken,
    clearToken: clearToken,
    showToast: showToast,
    setFieldError: setFieldError,
    clearFieldError: clearFieldError,
    clearFormErrors: clearFormErrors,
    setFormError: setFormError,
    setButtonLoading: setButtonLoading,
    initials: initials,
    setAvatar: setAvatar,
    timeLeft: timeLeft,
    formatDistance: formatDistance,
    formatPrice: formatPrice,
    formatDate: formatDate,
    formatDateTime: formatDateTime,
    validateFoodTitle: validateFoodTitle,
    validateLocationName: validateLocationName,
    requestBrowserLocation: requestBrowserLocation,
    requireAuth: requireAuth,
    redirectIfAuthenticated: redirectIfAuthenticated,
  };
})();
