(function () {
  'use strict';

  const FB = window.FoodBridge;
  const state = {
    user: null,
    coords: null,
    nearbyFilter: '',
    nearbyPage: 1,
    activeListing: null,
    ordersLoaded: false,
    ordersPage: 1,
    adminUsersPage: 1,
    adminUsersPages: 1,
  };

  function byId(id) {
    return document.getElementById(id);
  }

  const els = {
    tabNearby: byId('tab-nearby'),
    tabAdd: byId('tab-add'),
    tabOrders: byId('tab-orders'),
    tabAdmin: byId('tab-admin'),
    nearbyPanel: byId('nearby-panel'),
    addPanel: byId('add-panel'),
    ordersPanel: byId('orders-panel'),
    adminPanel: byId('admin-panel'),
    userMenuButton: byId('user-menu-button'),
    userMenu: byId('user-menu'),
    userAvatar: byId('user-avatar'),
    userName: byId('user-name'),
    logoutButton: byId('logout-button'),
    nearbyLocationLabel: byId('nearby-location-label'),
    nearbyUseLocation: byId('nearby-use-location'),
    nearbyLat: byId('nearby-lat'),
    nearbyLng: byId('nearby-lng'),
    nearbyLocationUpdate: byId('nearby-location-update'),
    nearbyLocationNote: byId('nearby-location-note'),
    filterAll: byId('filter-all'),
    filterFree: byId('filter-free'),
    filterSale: byId('filter-sale'),
    nearbyList: byId('nearby-list'),
    nearbyMore: byId('nearby-more'),
    listingForm: byId('listing-form'),
    listingTitle: byId('listing-title'),
    listingDescription: byId('listing-description'),
    listingTypeFree: byId('listing-type-free'),
    listingTypeSell: byId('listing-type-sell'),
    priceField: byId('price-field'),
    listingPrice: byId('listing-price'),
    listingQty: byId('listing-qty'),
    listingHours: byId('listing-hours'),
    aiDescribeButton: byId('ai-describe-button'),
    aiPriceButton: byId('ai-price-button'),
    listingUseLocation: byId('listing-use-location'),
    listingLocationStatus: byId('listing-location-status'),
    listingLocationLabel: byId('listing-location-label'),
    listingDetectArea: byId('listing-detect-area'),
    listingLat: byId('listing-lat'),
    listingLng: byId('listing-lng'),
    listingSubmit: byId('listing-submit'),
    ordersList: byId('orders-list'),
    ordersMore: byId('orders-more'),
    adminStatsCards: byId('admin-stats-cards'),
    adminChart: byId('admin-chart'),
    adminDonors: byId('admin-donors'),
    adminUsersBody: byId('admin-users-body'),
    adminUsersPrev: byId('admin-users-prev'),
    adminUsersNext: byId('admin-users-next'),
    adminUsersPage: byId('admin-users-page'),
    orderDialog: byId('order-dialog'),
    orderForm: byId('order-form'),
    orderDialogTitle: byId('order-dialog-title'),
    orderDialogCopy: byId('order-dialog-copy'),
    orderQty: byId('order-qty'),
    orderSubmit: byId('order-submit'),
    orderCancel: byId('order-cancel'),
  };

  function bindGlobalControls() {
    els.userMenuButton.addEventListener('click', function (event) {
      event.stopPropagation();
      const open = els.userMenu.hidden;
      els.userMenu.hidden = !open;
      els.userMenuButton.setAttribute('aria-expanded', String(open));
    });

    document.addEventListener('click', function (event) {
      if (els.userMenu.hidden) {
        return;
      }
      if (!els.userMenu.contains(event.target) && !els.userMenuButton.contains(event.target)) {
        closeUserMenu();
      }
    });

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && !els.userMenu.hidden) {
        closeUserMenu();
        els.userMenuButton.focus();
      }
    });

    els.logoutButton.addEventListener('click', function () {
      FB.clearToken();
      window.location.assign('/login');
    });

    [els.tabNearby, els.tabAdd, els.tabOrders, els.tabAdmin].forEach(function (button) {
      button.addEventListener('click', function () {
        activateTab(button.dataset.tab);
      });
    });

    [els.filterAll, els.filterFree, els.filterSale].forEach(function (button) {
      button.addEventListener('click', function () {
        state.nearbyFilter = button.dataset.type || '';
        [els.filterAll, els.filterFree, els.filterSale].forEach(function (item) {
          item.setAttribute('aria-pressed', String(item === button));
        });
        loadNearby(true);
      });
    });

    els.nearbyMore.addEventListener('click', function () {
      loadNearby(false);
    });
    els.ordersMore.addEventListener('click', function () {
      loadOrders(false);
    });
    els.adminUsersPrev.addEventListener('click', function () {
      if (state.adminUsersPage > 1) {
        state.adminUsersPage -= 1;
        loadAdminUsers();
      }
    });
    els.adminUsersNext.addEventListener('click', function () {
      if (state.adminUsersPage < state.adminUsersPages) {
        state.adminUsersPage += 1;
        loadAdminUsers();
      }
    });

    els.nearbyUseLocation.addEventListener('click', function () {
      requestLocationForNearby(true);
    });
    els.nearbyLocationUpdate.addEventListener('click', applyManualNearbyLocation);
    els.orderCancel.addEventListener('click', function () {
      els.orderDialog.close();
    });
    els.orderDialog.addEventListener('click', function (event) {
      if (event.target === els.orderDialog) {
        els.orderDialog.close();
      }
    });
    els.orderDialog.addEventListener('close', function () {
      state.activeListing = null;
    });
    els.orderForm.addEventListener('submit', submitOrder);
  }

  function closeUserMenu() {
    els.userMenu.hidden = true;
    els.userMenuButton.setAttribute('aria-expanded', 'false');
  }

  function activateTab(name) {
    const allowed = ['nearby', 'add', 'orders', 'admin'];
    const selected = allowed.includes(name) ? name : 'nearby';
    const panels = {
      nearby: els.nearbyPanel,
      add: els.addPanel,
      orders: els.ordersPanel,
      admin: els.adminPanel,
    };
    const tabs = {
      nearby: els.tabNearby,
      add: els.tabAdd,
      orders: els.tabOrders,
      admin: els.tabAdmin,
    };

    if (selected === 'admin' && (!state.user || state.user.role !== 'admin')) {
      activateTab('nearby');
      return;
    }

    Object.keys(panels).forEach(function (key) {
      panels[key].hidden = key !== selected;
      if (key === selected) {
        tabs[key].setAttribute('aria-current', 'page');
      } else {
        tabs[key].removeAttribute('aria-current');
      }
    });

    if (selected === 'orders' && !state.ordersLoaded) {
      loadOrders(true);
    }
    if (selected === 'admin') {
      loadAdminStats();
      loadAdminUsers();
    }
  }

  function setCoords(lat, lng, label) {
    state.coords = { lat: Number(lat), lng: Number(lng) };
    els.nearbyLat.value = String(state.coords.lat);
    els.nearbyLng.value = String(state.coords.lng);
    els.nearbyLocationLabel.textContent = label || 'Searching around the selected point';
  }

  function savedProfileLocation() {
    const location = state.user && state.user.location;
    if (!location || !Array.isArray(location.coordinates) || location.coordinates.length !== 2) {
      return null;
    }
    const lng = Number(location.coordinates[0]);
    const lat = Number(location.coordinates[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return null;
    }
    return { lat: lat, lng: lng, label: location.label || '' };
  }

  async function requestLocationForNearby(showErrors) {
    els.nearbyUseLocation.disabled = true;
    els.nearbyUseLocation.textContent = 'Finding...';
    try {
      const position = await FB.requestBrowserLocation();
      setCoords(position.lat, position.lng, 'Using your current location');
      els.nearbyLocationNote.textContent = 'Using your current location for this search.';
      loadNearby(true);
      syncListingLocation(position.lat, position.lng, 'Using your current location.');
    } catch (error) {
      els.nearbyLocationNote.textContent = error.message;
      const details = els.nearbyLocationNote.closest('details');
      if (details) {
        details.open = true;
      }
      if (showErrors) {
        FB.showToast(error.message, 'error');
      }
    } finally {
      els.nearbyUseLocation.disabled = false;
      els.nearbyUseLocation.textContent = 'Use my location';
    }
  }

  function applyManualNearbyLocation() {
    const lat = Number(els.nearbyLat.value);
    const lng = Number(els.nearbyLng.value);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      els.nearbyLocationNote.textContent = 'Latitude must be a number between -90 and 90.';
      return;
    }
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
      els.nearbyLocationNote.textContent = 'Longitude must be a number between -180 and 180.';
      return;
    }
    setCoords(lat, lng, 'Searching around your chosen coordinates');
    els.nearbyLocationNote.textContent = 'Using the coordinates entered above.';
    loadNearby(true);
  }

  function skeletonRow() {
    const row = document.createElement('div');
    row.className = 'skeleton-row';
    const left = document.createElement('div');
    const title = document.createElement('div');
    title.className = 'skeleton-line title';
    const shortLine = document.createElement('div');
    shortLine.className = 'skeleton-line short';
    left.append(title, shortLine);
    const right = document.createElement('div');
    right.className = 'skeleton-button';
    row.append(left, right);
    return row;
  }

  function nearbyEmptyState(title, copy, retry) {
    const wrap = document.createElement('div');
    wrap.className = 'empty-state';
    const heading = document.createElement('h3');
    heading.textContent = title;
    const text = document.createElement('p');
    text.textContent = copy;
    wrap.append(heading, text);
    if (retry) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn btn-secondary btn-small';
      button.textContent = 'Try again';
      button.addEventListener('click', function () {
        loadNearby(true);
      });
      wrap.appendChild(button);
    }
    return wrap;
  }

  async function loadNearby(reset) {
    if (!state.coords) {
      els.nearbyList.replaceChildren(nearbyEmptyState(
        'Set your location first',
        'Allow location access or enter latitude and longitude above to see food within 10 km.'
      ));
      els.nearbyMore.hidden = true;
      return;
    }

    const page = reset ? 1 : state.nearbyPage;
    if (reset) {
      els.nearbyList.replaceChildren(skeletonRow(), skeletonRow(), skeletonRow(), skeletonRow());
    }
    els.nearbyList.setAttribute('aria-busy', 'true');
    els.nearbyMore.disabled = true;

    const params = new URLSearchParams({
      lat: String(state.coords.lat),
      lng: String(state.coords.lng),
      page: String(page),
      limit: '20',
    });
    if (state.nearbyFilter) {
      params.set('type', state.nearbyFilter);
    }

    try {
      const payload = await FB.api('/api/listings/nearby?' + params.toString());
      if (reset) {
        els.nearbyList.replaceChildren();
      }
      if (payload.items.length === 0 && reset) {
        els.nearbyList.appendChild(nearbyEmptyState(
          'Nothing within 10 km yet.',
          'Be the first to post.'
        ));
      } else {
        payload.items.forEach(function (listing) {
          els.nearbyList.appendChild(buildListingRow(listing));
        });
      }
      state.nearbyPage = page + 1;
      els.nearbyMore.hidden = payload.items.length < 20;
    } catch (error) {
      if (reset) {
        els.nearbyList.replaceChildren(nearbyEmptyState(
          'Nearby food could not load',
          error.message,
          true
        ));
      }
      els.nearbyMore.hidden = true;
      FB.showToast(error.message, 'error');
    } finally {
      els.nearbyList.setAttribute('aria-busy', 'false');
      els.nearbyMore.disabled = false;
    }
  }

  function buildListingRow(listing) {
    const row = document.createElement('article');
    row.className = 'listing-row';

    const main = document.createElement('div');
    const heading = document.createElement('h2');
    heading.className = 'listing-title';
    heading.textContent = listing.title;
    const place = document.createElement('div');
    place.className = 'listing-place';
    const location = listing.location || {};
    place.textContent = location.label || 'Location not set';
    const meta = document.createElement('div');
    meta.className = 'listing-meta';

    const tag = document.createElement('span');
    tag.className = 'type-tag ' + (listing.type === 'donate' ? 'free' : 'sale');
    tag.textContent = listing.type === 'donate' ? 'Free' : FB.formatPrice(listing.price);
    const distance = document.createElement('span');
    distance.className = 'listing-distance';
    distance.textContent = FB.formatDistance(listing.distanceMeters) + ' away';
    const time = document.createElement('span');
    time.className = 'listing-time';
    const hoursLeft = (new Date(listing.expires_at).getTime() - Date.now()) / 3600000;
    if (hoursLeft <= 3) {
      time.classList.add('urgent');
    }
    time.textContent = FB.timeLeft(listing.expires_at);
    meta.append(tag, distance, time);
    main.append(heading, place, meta);

    const side = document.createElement('div');
    side.className = 'listing-side';
    const stock = document.createElement('span');
    stock.className = 'listing-stock';
    stock.textContent = listing.qty_left + ' left';
    const action = document.createElement('button');
    action.type = 'button';
    action.className = 'btn btn-secondary btn-small listing-action';
    action.textContent = listing.type === 'donate' ? 'Get' : 'Buy';
    action.disabled = listing.qty_left < 1;
    action.addEventListener('click', function () {
      openOrderDialog(listing);
    });
    side.append(stock, action);
    row.append(main, side);
    return row;
  }

  function openOrderDialog(listing) {
    state.activeListing = listing;
    FB.setButtonLoading(els.orderSubmit, false);
    els.orderDialogTitle.textContent = (listing.type === 'donate' ? 'Get ' : 'Buy ') + listing.title;
    const priceNote = listing.type === 'sell' ? ' at ' + FB.formatPrice(listing.price) + ' each' : '';
    const place = (listing.location && listing.location.label) || 'the pickup location';
    els.orderDialogCopy.textContent = listing.qty_left + ' portions left at ' + place + priceNote + '. Choose how many you need.';
    els.orderQty.value = '1';
    els.orderQty.max = String(listing.qty_left);
    FB.clearFieldError('order-qty');
    els.orderSubmit.textContent = listing.type === 'donate' ? 'Confirm pickup' : 'Confirm order';
    els.orderDialog.showModal();
    els.orderQty.focus();
  }

  async function submitOrder(event) {
    event.preventDefault();
    const listing = state.activeListing;
    if (!listing) {
      return;
    }
    const rawQty = els.orderQty.value;
    const qty = Number(rawQty);
    FB.clearFieldError('order-qty');
    if (!Number.isInteger(qty) || qty < 1) {
      FB.setFieldError('order-qty', 'Enter a whole number of portions.');
      return;
    }
    if (qty > listing.qty_left) {
      FB.setFieldError('order-qty', 'Only ' + listing.qty_left + ' portions are left.');
      return;
    }

    FB.setButtonLoading(els.orderSubmit, true, 'Confirming...');
    try {
      const payload = await FB.api('/api/orders', {
        method: 'POST',
        body: { listing_id: listing._id, qty: qty },
      });
      FB.setButtonLoading(els.orderSubmit, false);
      els.orderDialog.close();
      const result = payload.order || {};
      const place = (result.location && result.location.label)
        || (listing.location && listing.location.label)
        || 'the pickup location';
      FB.showToast('Ordered ' + qty + ' × ' + (result.listing_title || listing.title) + '. Pickup: ' + place + '.', 'success');
      loadNearby(true);
    } catch (error) {
      if (error.status === 409) {
        els.orderDialog.close();
        FB.showToast('Those portions were just taken. The list has been refreshed.', 'error');
        loadNearby(true);
      } else if (error.status === 422) {
        FB.setFieldError('order-qty', error.message);
      } else {
        FB.showToast(error.message, 'error');
      }
      FB.setButtonLoading(els.orderSubmit, false);
    }
  }

  function listingTypeIsFree() {
    return els.listingTypeFree.checked;
  }

  function syncListingType() {
    const free = listingTypeIsFree();
    els.priceField.hidden = free;
    els.listingPrice.required = !free;
    if (free) {
      els.listingPrice.value = '';
      FB.clearFieldError('listing-price');
    }
    FB.clearFieldError('listing-type-sell');
  }

  function checkFoodTitle() {
    const message = FB.validateFoodTitle(els.listingTitle.value);
    if (message) {
      FB.setFieldError('listing-title', message);
      return false;
    }
    FB.clearFieldError('listing-title');
    return true;
  }

  function syncListingLocation(lat, lng, status, label) {
    els.listingLat.value = String(lat);
    els.listingLng.value = String(lng);
    els.listingLocationStatus.textContent = status;
    if (label && !els.listingLocationLabel.value.trim()) {
      els.listingLocationLabel.value = label;
    }
    FB.clearFieldError('listing-lat');
  }

  function readableAreaName(payload) {
    const address = (payload && payload.address) || {};
    const primary = address.suburb || address.neighbourhood || address.quarter
      || address.village || address.hamlet || address.town || address.city_district
      || address.road;
    const city = address.city || address.town || address.county || address.state_district;
    const parts = [];
    [primary, city].forEach(function (part) {
      const clean = String(part || '').trim();
      if (clean && !parts.includes(clean)) {
        parts.push(clean);
      }
    });
    if (parts.length) {
      return parts.join(', ').slice(0, 80);
    }
    const fallback = (payload && (payload.name || payload.display_name)) || '';
    return String(fallback).split(',').slice(0, 2).join(',').trim().slice(0, 80);
  }

  async function detectListingArea() {
    const lat = Number(els.listingLat.value);
    const lng = Number(els.listingLng.value);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      FB.setFieldError('listing-lat', 'Add valid coordinates before detecting the area name.');
      return;
    }

    FB.setButtonLoading(els.listingDetectArea, true, 'Detecting...');
    const controller = new AbortController();
    const timer = window.setTimeout(function () {
      controller.abort();
    }, 10000);
    try {
      const url = 'https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat='
        + encodeURIComponent(lat) + '&lon=' + encodeURIComponent(lng)
        + '&zoom=16&addressdetails=1';
      const response = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error('Area lookup failed');
      }
      const payload = await response.json();
      const name = readableAreaName(payload);
      if (!name) {
        throw new Error('No area name returned');
      }
      els.listingLocationLabel.value = name;
      FB.clearFieldError('listing-location-label');
      FB.showToast('Area name detected. You can edit it before publishing.', 'success');
    } catch (error) {
      FB.showToast('Area name could not be detected. Please type it in.', 'error');
    } finally {
      window.clearTimeout(timer);
      FB.setButtonLoading(els.listingDetectArea, false);
    }
  }

  function aiUnavailableMessage(error) {
    if (error.status === 429) {
      return 'Too many AI requests. ' + (error.message || 'Please wait a minute and try again.');
    }
    return error.message || 'AI service error. Please try again shortly.';
  }

  async function generateDescription() {
    if (!checkFoodTitle()) {
      els.listingTitle.focus();
      return;
    }
    FB.setButtonLoading(els.aiDescribeButton, true, 'Writing...');
    try {
      const payload = await FB.api('/api/ai/describe', {
        method: 'POST',
        body: { title: els.listingTitle.value.trim() },
      });
      const tip = payload.tip ? '\n\nStorage tip: ' + payload.tip : '';
      els.listingDescription.value = (payload.description + tip).slice(0, 500);
      FB.clearFieldError('listing-description');
      FB.showToast('A description draft is ready. Edit it to match your food.', 'success');
    } catch (error) {
      FB.showToast(aiUnavailableMessage(error), 'error');
    } finally {
      FB.setButtonLoading(els.aiDescribeButton, false);
    }
  }

  async function generatePrice() {
    if (!checkFoodTitle()) {
      els.listingTitle.focus();
      return;
    }
    const qty = Number(els.listingQty.value);
    if (!Number.isInteger(qty) || qty < 1) {
      FB.setFieldError('listing-qty', 'Enter a whole number of portions.');
      els.listingQty.focus();
      return;
    }
    FB.setButtonLoading(els.aiPriceButton, true, 'Thinking...');
    try {
      const payload = await FB.api('/api/ai/price', {
        method: 'POST',
        body: { title: els.listingTitle.value.trim(), qty: qty },
      });
      if (payload.price === null) {
        FB.showToast('AI could not suggest a price. Enter a fair price yourself.', 'error');
      } else {
        els.listingPrice.value = String(payload.price);
        FB.clearFieldError('listing-price');
        FB.showToast('Price suggestion added. Change it if it does not feel right.', 'success');
      }
    } catch (error) {
      FB.showToast(aiUnavailableMessage(error), 'error');
    } finally {
      FB.setButtonLoading(els.aiPriceButton, false);
    }
  }

  function routeListingError(error) {
    const message = error.message || 'The listing could not be published.';
    const lower = message.toLowerCase();
    if (lower.includes('title') || lower.includes('food name')) {
      FB.setFieldError('listing-title', message);
    } else if (lower.includes('price')) {
      FB.setFieldError('listing-price', message);
    } else if (lower.includes('qty') || lower.includes('quantity')) {
      FB.setFieldError('listing-qty', message);
    } else if (lower.includes('hours') || lower.includes('expires')) {
      FB.setFieldError('listing-hours', message);
    } else if (lower.includes('location name') || lower.includes('location_label')) {
      FB.setFieldError('listing-location-label', message);
    } else if (lower.includes('description')) {
      FB.setFieldError('listing-description', message);
    } else if (lower.includes('lat') || lower.includes('lng') || lower.includes('location')) {
      FB.setFieldError('listing-lat', message);
    } else {
      FB.setFormError(els.listingForm, message);
    }
  }

  async function submitListing(event) {
    event.preventDefault();
    FB.clearFormErrors(els.listingForm);

    const title = els.listingTitle.value.trim();
    const free = listingTypeIsFree();
    const type = free ? 'donate' : 'sell';
    const description = els.listingDescription.value.trim();
    const locationLabel = els.listingLocationLabel.value.trim();
    const qty = Number(els.listingQty.value);
    const hours = Number(els.listingHours.value);
    const rawLat = els.listingLat.value;
    const rawLng = els.listingLng.value;
    const lat = Number(rawLat);
    const lng = Number(rawLng);
    let valid = true;

    const titleError = FB.validateFoodTitle(title);
    if (titleError) {
      FB.setFieldError('listing-title', titleError);
      valid = false;
    }
    if (description.length > 500) {
      FB.setFieldError('listing-description', 'Description must be 500 characters or fewer.');
      valid = false;
    }
    const locationLabelError = FB.validateLocationName(locationLabel);
    if (locationLabelError) {
      FB.setFieldError('listing-location-label', locationLabelError);
      valid = false;
    }
    if (!Number.isInteger(qty) || qty < 1) {
      FB.setFieldError('listing-qty', 'Enter a whole number of portions, at least 1.');
      valid = false;
    }
    if (!Number.isInteger(hours) || hours < 1 || hours > 72) {
      FB.setFieldError('listing-hours', 'Choose an availability window between 1 and 72 hours.');
      valid = false;
    }
    if (rawLat.trim() === '' || !Number.isFinite(lat) || lat < -90 || lat > 90) {
      FB.setFieldError('listing-lat', 'Latitude must be a number between -90 and 90.');
      valid = false;
    }
    if (rawLng.trim() === '' || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      FB.setFieldError('listing-lat', 'Longitude must be a number between -180 and 180.');
      valid = false;
    }

    let price = null;
    if (!free) {
      price = Number(els.listingPrice.value);
      if (els.listingPrice.value.trim() === '' || !Number.isFinite(price) || price <= 0) {
        FB.setFieldError('listing-price', 'Enter a price greater than 0 for a sale listing.');
        valid = false;
      }
    }

    if (!valid) {
      return;
    }

    const body = {
      title: title,
      description: description,
      location_label: locationLabel,
      type: type,
      qty: qty,
      lat: lat,
      lng: lng,
      hours: hours,
    };
    if (!free) {
      body.price = price;
    }

    FB.setButtonLoading(els.listingSubmit, true, 'Publishing...');
    try {
      await FB.api('/api/listings', { method: 'POST', body: body });
      const lastLocation = { lat: rawLat, lng: rawLng, label: locationLabel };
      els.listingForm.reset();
      els.listingTypeFree.checked = true;
      syncListingType();
      els.listingLat.value = lastLocation.lat;
      els.listingLng.value = lastLocation.lng;
      els.listingLocationLabel.value = lastLocation.label;
      FB.showToast('Listing published. People nearby can see it now.', 'success');
      activateTab('nearby');
      loadNearby(true);
    } catch (error) {
      if (error.status === 422) {
        routeListingError(error);
      } else if (error.status === 429) {
        FB.setFormError(els.listingForm, 'Too many requests. Wait a moment and try again.');
      } else {
        FB.setFormError(els.listingForm, error.message);
      }
    } finally {
      FB.setButtonLoading(els.listingSubmit, false);
    }
  }

  function bindListingControls() {
    [els.listingTypeFree, els.listingTypeSell].forEach(function (radio) {
      radio.addEventListener('change', syncListingType);
    });
    els.listingTitle.addEventListener('blur', checkFoodTitle);
    els.listingTitle.addEventListener('input', function () {
      if (els.listingTitle.getAttribute('aria-invalid') === 'true') {
        checkFoodTitle();
      }
    });
    els.listingDescription.addEventListener('input', function () {
      FB.clearFieldError('listing-description');
    });
    els.listingLocationLabel.addEventListener('input', function () {
      FB.clearFieldError('listing-location-label');
    });
    els.listingQty.addEventListener('input', function () {
      FB.clearFieldError('listing-qty');
    });
    els.listingPrice.addEventListener('input', function () {
      FB.clearFieldError('listing-price');
    });
    els.listingLat.addEventListener('input', function () {
      FB.clearFieldError('listing-lat');
    });
    els.listingLng.addEventListener('input', function () {
      FB.clearFieldError('listing-lat');
    });
    els.listingUseLocation.addEventListener('click', async function () {
      FB.setButtonLoading(els.listingUseLocation, true, 'Finding...');
      try {
        const position = await FB.requestBrowserLocation();
        syncListingLocation(position.lat, position.lng, 'Using your current location.');
        FB.showToast('Current location added to the listing.', 'success');
      } catch (error) {
        FB.setFieldError('listing-lat', error.message);
      } finally {
        FB.setButtonLoading(els.listingUseLocation, false);
      }
    });
    els.aiDescribeButton.addEventListener('click', generateDescription);
    els.aiPriceButton.addEventListener('click', generatePrice);
    els.listingDetectArea.addEventListener('click', detectListingArea);
    els.listingForm.addEventListener('submit', submitListing);
  }

  function orderSkeleton() {
    const row = document.createElement('div');
    row.className = 'skeleton-row';
    const left = document.createElement('div');
    const title = document.createElement('div');
    title.className = 'skeleton-line title';
    const line = document.createElement('div');
    line.className = 'skeleton-line short';
    left.append(title, line);
    const amount = document.createElement('div');
    amount.className = 'skeleton-line short';
    row.append(left, amount);
    return row;
  }

  async function loadOrders(reset) {
    const page = reset ? 1 : state.ordersPage;
    if (reset) {
      els.ordersList.replaceChildren(orderSkeleton(), orderSkeleton(), orderSkeleton());
    }
    els.ordersMore.disabled = true;
    const params = new URLSearchParams({ page: String(page), limit: '20' });
    try {
      const payload = await FB.api('/api/orders/mine?' + params.toString());
      if (reset) {
        els.ordersList.replaceChildren();
      }
      if (payload.items.length === 0 && reset) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        const heading = document.createElement('h3');
        heading.textContent = 'No orders yet';
        const copy = document.createElement('p');
        copy.textContent = 'When you get or buy food, it will appear here. Browse nearby listings to find something.';
        const browse = document.createElement('button');
        browse.type = 'button';
        browse.className = 'btn btn-secondary btn-small';
        browse.textContent = 'Browse nearby';
        browse.addEventListener('click', function () {
          activateTab('nearby');
        });
        empty.append(heading, copy, browse);
        els.ordersList.appendChild(empty);
      } else {
        payload.items.forEach(function (order) {
          els.ordersList.appendChild(buildOrderRow(order));
        });
      }
      state.ordersPage = page + 1;
      state.ordersLoaded = true;
      els.ordersMore.hidden = page >= payload.pages || payload.items.length === 0;
    } catch (error) {
      if (reset) {
        els.ordersList.replaceChildren(nearbyEmptyState('Orders could not load', error.message, false));
      }
      els.ordersMore.hidden = true;
      FB.showToast(error.message, 'error');
    } finally {
      els.ordersMore.disabled = false;
    }
  }

  function buildOrderRow(order) {
    const row = document.createElement('article');
    row.className = 'order-row';

    const main = document.createElement('div');
    main.className = 'order-main';
    const title = document.createElement('h3');
    title.className = 'order-title';
    title.textContent = order.listing_title || 'Unknown item';

    const reference = document.createElement('div');
    reference.className = 'order-ref';
    const orderNo = String(order.order_no || String(order.id || '').slice(-6)).replace(/^#/, '').toUpperCase();
    reference.textContent = '#' + orderNo;

    const meta = document.createElement('div');
    meta.className = 'order-meta';
    meta.textContent = FB.formatDateTime(order.created_at);

    const pickup = document.createElement('div');
    pickup.className = 'order-pickup';
    const location = order.location || {};
    const place = document.createElement('span');
    place.className = 'order-location';
    place.textContent = location.label || 'Location not recorded';
    pickup.appendChild(place);

    const coordinates = location.coordinates;
    if (Array.isArray(coordinates) && coordinates.length === 2) {
      const lng = Number(coordinates[0]);
      const lat = Number(coordinates[1]);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        const coordText = document.createElement('span');
        coordText.className = 'order-coords';
        coordText.textContent = lat.toFixed(4) + ', ' + lng.toFixed(4);
        const mapLink = document.createElement('a');
        mapLink.className = 'maps-link';
        mapLink.href = 'https://www.google.com/maps?q=' + lat + ',' + lng;
        mapLink.target = '_blank';
        mapLink.rel = 'noopener';
        mapLink.textContent = 'Open in Maps';
        pickup.append(coordText, mapLink);
      }
    }

    const seller = document.createElement('div');
    seller.className = 'order-seller';
    seller.textContent = 'Seller: ' + (order.seller_name || 'Unknown seller');
    main.append(title, reference, meta, pickup, seller);

    const facts = document.createElement('div');
    facts.className = 'order-facts';
    const quantity = document.createElement('span');
    quantity.textContent = 'Qty ' + order.qty;
    facts.appendChild(quantity);

    const summary = document.createElement('div');
    summary.className = 'order-summary';
    const total = document.createElement('div');
    total.className = 'order-total';
    total.textContent = Number(order.total_price) > 0 ? FB.formatPrice(order.total_price) : 'Free';
    const status = document.createElement('span');
    status.className = 'status-tag';
    status.textContent = order.status;
    summary.append(total, status);
    row.append(main, facts, summary);
    return row;
  }

  function statCard(label, value) {
    const cell = document.createElement('div');
    cell.className = 'stat-cell';
    const labelNode = document.createElement('span');
    labelNode.className = 'stat-label';
    labelNode.textContent = label;
    const valueNode = document.createElement('span');
    valueNode.className = 'stat-value';
    valueNode.textContent = value;
    cell.append(labelNode, valueNode);
    return cell;
  }

  async function loadAdminStats() {
    if (!state.user || state.user.role !== 'admin') {
      return;
    }
    try {
      const payload = await FB.api('/api/admin/stats');
      els.adminStatsCards.replaceChildren(
        statCard('Active listings', String(payload.listings.by_status.active || 0)),
        statCard('Free listings', String(payload.listings.by_type.donate || 0)),
        statCard('Orders', String(payload.orders.total || 0)),
        statCard('Revenue', FB.formatPrice(payload.orders.revenue || 0))
      );
      renderChart(payload.listings_per_day || []);
      renderDonors(payload.top_donors || []);
    } catch (error) {
      els.adminStatsCards.replaceChildren(nearbyEmptyState('Stats could not load', error.message, false));
      FB.showToast(error.message, 'error');
    }
  }

  function renderChart(days) {
    els.adminChart.replaceChildren();
    const max = Math.max.apply(null, days.map(function (day) { return Number(day.count) || 0; }).concat(1));
    days.forEach(function (day) {
      const column = document.createElement('div');
      column.className = 'chart-column-wrap';
      const value = document.createElement('span');
      value.className = 'chart-value';
      value.textContent = String(day.count);
      const bar = document.createElement('div');
      bar.className = 'chart-bar';
      bar.style.height = Math.max(3, Math.round(((Number(day.count) || 0) / max) * 122)) + 'px';
      const label = document.createElement('span');
      label.className = 'chart-label';
      const date = new Date(day.date + 'T00:00:00Z');
      label.textContent = new Intl.DateTimeFormat('en-PK', { weekday: 'short', timeZone: 'UTC' }).format(date);
      column.append(value, bar, label);
      els.adminChart.appendChild(column);
    });
  }

  function renderDonors(donors) {
    els.adminDonors.replaceChildren();
    if (!donors.length) {
      const empty = document.createElement('p');
      empty.className = 'muted';
      empty.textContent = 'No donations posted yet.';
      els.adminDonors.appendChild(empty);
      return;
    }
    donors.forEach(function (donor, index) {
      const line = document.createElement('div');
      line.className = 'donor-line';
      const name = document.createElement('span');
      name.textContent = (index + 1) + '. ' + donor.name;
      const role = document.createElement('span');
      role.textContent = 'Donor';
      line.append(name, role);
      els.adminDonors.appendChild(line);
    });
  }

  async function loadAdminUsers() {
    if (!state.user || state.user.role !== 'admin') {
      return;
    }
    els.adminUsersPrev.disabled = true;
    els.adminUsersNext.disabled = true;
    const params = new URLSearchParams({
      page: String(state.adminUsersPage),
      limit: '20',
    });
    try {
      const payload = await FB.api('/api/admin/users?' + params.toString());
      state.adminUsersPages = Math.max(1, payload.pages || 1);
      state.adminUsersPage = payload.page || 1;
      els.adminUsersPage.textContent = 'Page ' + state.adminUsersPage + ' of ' + state.adminUsersPages;
      els.adminUsersBody.replaceChildren();
      payload.items.forEach(function (user) {
        els.adminUsersBody.appendChild(buildUserRow(user));
      });
      if (payload.items.length === 0) {
        const row = document.createElement('tr');
        const cell = document.createElement('td');
        cell.colSpan = 5;
        cell.textContent = 'No people found.';
        row.appendChild(cell);
        els.adminUsersBody.appendChild(row);
      }
    } catch (error) {
      els.adminUsersBody.replaceChildren();
      const row = document.createElement('tr');
      const cell = document.createElement('td');
      cell.colSpan = 5;
      cell.textContent = error.message;
      row.appendChild(cell);
      els.adminUsersBody.appendChild(row);
      FB.showToast(error.message, 'error');
    } finally {
      els.adminUsersPrev.disabled = state.adminUsersPage <= 1;
      els.adminUsersNext.disabled = state.adminUsersPage >= state.adminUsersPages;
    }
  }

  function buildUserRow(user) {
    const row = document.createElement('tr');
    const person = document.createElement('td');
    const name = document.createElement('span');
    name.className = 'user-cell-name';
    name.textContent = user.name;
    const email = document.createElement('span');
    email.className = 'user-cell-email';
    email.textContent = user.email;
    person.append(name, email);

    const role = document.createElement('td');
    role.textContent = user.role;
    const status = document.createElement('td');
    const statusTag = document.createElement('span');
    statusTag.className = 'status-tag';
    statusTag.textContent = user.is_active ? 'active' : 'inactive';
    status.appendChild(statusTag);
    const joined = document.createElement('td');
    joined.textContent = FB.formatDate(user.created_at);
    const actions = document.createElement('td');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn-secondary btn-small';
    button.textContent = user.is_active ? 'Deactivate' : 'Activate';
    const isSelf = user._id === state.user.id;
    if (isSelf && user.is_active) {
      button.disabled = true;
      button.title = 'You cannot deactivate your own account.';
    }
    button.addEventListener('click', function () {
      toggleUserActive(user, button);
    });
    actions.appendChild(button);
    row.append(person, role, status, joined, actions);
    return row;
  }

  async function toggleUserActive(user, button) {
    const nextActive = !user.is_active;
    const verb = nextActive ? 'Activate' : 'Deactivate';
    if (!window.confirm(verb + ' ' + user.name + '?')) {
      return;
    }
    FB.setButtonLoading(button, true, 'Saving...');
    try {
      await FB.api('/api/admin/users/' + user._id + '/active', {
        method: 'PATCH',
        body: { is_active: nextActive },
      });
      FB.showToast(user.name + ' is now ' + (nextActive ? 'active' : 'inactive') + '.', 'success');
      loadAdminUsers();
    } catch (error) {
      FB.showToast(error.message, 'error');
      FB.setButtonLoading(button, false);
    }
  }

  async function init() {
    if (!FB.getToken()) {
      window.location.replace('/login');
      return;
    }

    bindGlobalControls();
    bindListingControls();
    syncListingType();

    const user = await FB.requireAuth();
    if (!user) {
      return;
    }

    state.user = user;
    FB.setAvatar(els.userAvatar, user);
    els.userName.textContent = user.name;
    els.tabAdmin.hidden = user.role !== 'admin';

    const saved = savedProfileLocation();
    if (saved) {
      setCoords(saved.lat, saved.lng, saved.label ? 'Near ' + saved.label : 'Near your saved area');
      els.nearbyLocationNote.textContent = 'Using the pickup area saved in your profile.';
      syncListingLocation(saved.lat, saved.lng, 'Using the pickup area saved in your profile.', saved.label);
      loadNearby(true);
    } else {
      els.nearbyLocationLabel.textContent = 'Location needed';
      els.nearbyLocationNote.textContent = 'Allow location access or enter coordinates to start.';
      loadNearby(true);
      requestLocationForNearby(false);
    }

    activateTab('nearby');
  }

  init();
})();
