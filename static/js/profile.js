(function () {
  'use strict';

  const FB = window.FoodBridge;
  const state = {
    user: null,
    avatar: null,
    avatarChanged: false,
  };

  function byId(id) {
    return document.getElementById(id);
  }

  const els = {
    form: byId('profile-form'),
    avatar: byId('profile-avatar'),
    avatarInput: byId('avatar-input'),
    avatarRemove: byId('avatar-remove'),
    heading: byId('profile-name-heading'),
    name: byId('profile-name'),
    email: byId('profile-email'),
    bio: byId('profile-bio'),
    locationLabel: byId('profile-location-label'),
    lat: byId('profile-lat'),
    lng: byId('profile-lng'),
    useLocation: byId('profile-use-location'),
    locationNote: byId('profile-location-note'),
    save: byId('profile-save'),
  };

  function renderAvatar() {
    FB.setAvatar(els.avatar, {
      name: els.name.value.trim() || (state.user && state.user.name) || '',
      avatar: state.avatar,
    });
  }

  function fillProfile(user) {
    state.user = user;
    state.avatar = user.avatar || null;
    state.avatarChanged = false;
    els.name.value = user.name || '';
    els.email.value = user.email || '';
    els.bio.value = user.bio || '';
    els.heading.textContent = user.name || 'Your profile';
    renderAvatar();

    if (user.location && Array.isArray(user.location.coordinates)) {
      els.locationLabel.value = user.location.label || '';
      els.lng.value = String(user.location.coordinates[0]);
      els.lat.value = String(user.location.coordinates[1]);
      els.locationNote.textContent = 'These coordinates are used as the default for your listings.';
    } else {
      els.locationLabel.value = '';
      els.lat.value = '';
      els.lng.value = '';
      els.locationNote.textContent = 'Add a pickup area and coordinates so your listings can be found.';
    }
  }

  function resizeAvatar(file) {
    return new Promise(function (resolve, reject) {
      if (!['image/jpeg', 'image/png'].includes(file.type)) {
        reject(new Error('Choose a JPEG or PNG photo.'));
        return;
      }
      if (file.size > 10 * 1024 * 1024) {
        reject(new Error('Choose a photo smaller than 10 MB.'));
        return;
      }

      const image = new Image();
      const objectUrl = URL.createObjectURL(file);
      image.onload = function () {
        URL.revokeObjectURL(objectUrl);
        try {
          const canvas = document.createElement('canvas');
          canvas.width = 256;
          canvas.height = 256;
          const context = canvas.getContext('2d');
          const side = Math.min(image.naturalWidth, image.naturalHeight);
          const sourceX = (image.naturalWidth - side) / 2;
          const sourceY = (image.naturalHeight - side) / 2;
          context.fillStyle = '#f6f1e7';
          context.fillRect(0, 0, 256, 256);
          context.drawImage(image, sourceX, sourceY, side, side, 0, 0, 256, 256);

          const prefix = 'data:image/jpeg;base64,';
          let dataUrl = '';
          for (let quality = 0.86; quality >= 0.5; quality -= 0.08) {
            dataUrl = canvas.toDataURL('image/jpeg', quality);
            const decodedBytes = Math.ceil((dataUrl.length - prefix.length) * 3 / 4);
            if (decodedBytes <= 150 * 1024) {
              resolve(dataUrl);
              return;
            }
          }
          reject(new Error('That photo is still too large after resizing. Try a simpler image.'));
        } catch (error) {
          reject(new Error('The photo could not be prepared. Try another image.'));
        }
      };
      image.onerror = function () {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('The photo could not be read. Try another image.'));
      };
      image.src = objectUrl;
    });
  }

  function routeProfileError(error) {
    const message = error.message || 'The profile could not be saved.';
    const lower = message.toLowerCase();
    if (lower.includes('avatar')) {
      FB.setFieldError('avatar-input', message);
      FB.showToast(message, 'error');
    } else if (lower.includes('bio')) {
      FB.setFieldError('profile-bio', message);
    } else if (lower.includes('name')) {
      FB.setFieldError('profile-name', message);
    } else if (lower.includes('label') || lower.includes('location')) {
      FB.setFieldError('profile-location-label', message);
    } else if (lower.includes('lat') || lower.includes('lng') || lower.includes('coordinate')) {
      FB.setFieldError('profile-lat', message);
    } else {
      FB.setFormError(els.form, message);
    }
  }

  els.avatarInput.addEventListener('change', async function () {
    const file = els.avatarInput.files && els.avatarInput.files[0];
    if (!file) {
      return;
    }
    FB.clearFieldError('avatar-input');
    els.avatarInput.disabled = true;
    FB.showToast('Preparing your photo...', 'success');
    try {
      const dataUrl = await resizeAvatar(file);
      state.avatar = dataUrl;
      state.avatarChanged = true;
      renderAvatar();
      FB.showToast('Photo ready. Save your profile to keep it.', 'success');
    } catch (error) {
      FB.setFieldError('avatar-input', error.message);
      FB.showToast(error.message, 'error');
    } finally {
      els.avatarInput.disabled = false;
      els.avatarInput.value = '';
    }
  });

  els.avatarRemove.addEventListener('click', function () {
    state.avatar = null;
    state.avatarChanged = true;
    renderAvatar();
    FB.clearFieldError('avatar-input');
    FB.showToast('Photo removed. Save your profile to confirm.', 'success');
  });

  els.name.addEventListener('input', function () {
    FB.clearFieldError('profile-name');
    els.heading.textContent = els.name.value.trim() || 'Your profile';
    renderAvatar();
  });
  els.bio.addEventListener('input', function () {
    FB.clearFieldError('profile-bio');
  });
  els.locationLabel.addEventListener('input', function () {
    FB.clearFieldError('profile-location-label');
  });
  [els.lat, els.lng].forEach(function (input) {
    input.addEventListener('input', function () {
      FB.clearFieldError('profile-lat');
    });
  });

  els.useLocation.addEventListener('click', async function () {
    FB.setButtonLoading(els.useLocation, true, 'Finding...');
    try {
      const position = await FB.requestBrowserLocation();
      els.lat.value = String(position.lat);
      els.lng.value = String(position.lng);
      if (!els.locationLabel.value.trim()) {
        els.locationLabel.value = 'Current location';
      }
      els.locationNote.textContent = 'Coordinates updated. Change the pickup area name if needed.';
      FB.clearFieldError('profile-lat');
      FB.showToast('Current coordinates added. Save to keep them.', 'success');
    } catch (error) {
      FB.setFieldError('profile-lat', error.message);
      FB.showToast(error.message, 'error');
    } finally {
      FB.setButtonLoading(els.useLocation, false);
    }
  });

  els.form.addEventListener('submit', async function (event) {
    event.preventDefault();
    FB.clearFormErrors(els.form);

    const name = els.name.value.trim();
    const bio = els.bio.value.trim();
    const label = els.locationLabel.value.trim();
    const rawLat = els.lat.value.trim();
    const rawLng = els.lng.value.trim();
    const lat = Number(rawLat);
    const lng = Number(rawLng);
    const hasCoordinates = rawLat !== '' || rawLng !== '';
    let valid = true;

    if (name.length < 2 || name.length > 60) {
      FB.setFieldError('profile-name', 'Name must be between 2 and 60 characters.');
      valid = false;
    }
    if (bio.length > 200) {
      FB.setFieldError('profile-bio', 'About you must be 200 characters or fewer.');
      valid = false;
    }
    if (hasCoordinates && (rawLat === '' || !Number.isFinite(lat) || lat < -90 || lat > 90)) {
      FB.setFieldError('profile-lat', 'Latitude must be a number between -90 and 90.');
      valid = false;
    }
    if (hasCoordinates && (rawLng === '' || !Number.isFinite(lng) || lng < -180 || lng > 180)) {
      FB.setFieldError('profile-lat', 'Longitude must be a number between -180 and 180.');
      valid = false;
    }
    if (hasCoordinates && !label) {
      FB.setFieldError('profile-location-label', 'Add a short pickup area name, such as Gulberg.');
      valid = false;
    }
    if (label && !hasCoordinates) {
      FB.setFieldError('profile-lat', 'Add latitude and longitude for this pickup area.');
      valid = false;
    }

    if (!valid) {
      return;
    }

    const body = {
      name: name,
      bio: bio,
      location: hasCoordinates ? { label: label, coordinates: [lng, lat] } : null,
    };
    if (state.avatarChanged) {
      body.avatar = state.avatar;
    }

    FB.setButtonLoading(els.save, true, 'Saving...');
    try {
      const payload = await FB.api('/api/auth/me', { method: 'PATCH', body: body });
      fillProfile(payload.user);
      FB.showToast('Profile saved.', 'success');
    } catch (error) {
      if (error.status === 422) {
        routeProfileError(error);
      } else if (error.status === 429) {
        FB.setFormError(els.form, 'Too many profile changes. Please wait a minute and try again.');
      } else {
        FB.setFormError(els.form, error.message);
      }
    } finally {
      FB.setButtonLoading(els.save, false);
    }
  });

  async function init() {
    if (!FB.getToken()) {
      window.location.replace('/login');
      return;
    }
    const user = await FB.requireAuth();
    if (!user) {
      return;
    }
    fillProfile(user);
  }

  init();
})();
