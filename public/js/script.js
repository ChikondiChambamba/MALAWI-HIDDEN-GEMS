document.addEventListener('DOMContentLoaded', () => {
  const BRAND = {
    green: '#1f6b3f',
    greenSoft: '#4f9a6c',
    red: '#c8102e',
    sun: '#f2b632',
  };

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function hideMapShell(element) {
    const shell = element.closest('[data-map-shell]');

    if (shell) {
      shell.hidden = true;
    }
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) {
      return;
    }

    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/service-worker.js').catch(() => {});
    });
  }

  // Listens on the document so stories loaded later get the same check.
  function wireDeleteConfirmation() {
    document.addEventListener('submit', (event) => {
      const form = event.target.closest('.delete-form');

      if (form && !window.confirm(form.dataset.confirm || 'Are you sure you want to delete this story? This cannot be undone.')) {
        event.preventDefault();
      }
    });
  }

  // Loads the next page of stories as the reader nears the end of the list, so
  // nobody has to click "Next". The links stay in the HTML for search engines
  // and for browsers without JavaScript.
  function wireEndlessStories() {
    const grid = document.querySelector('.story-grid');
    const pagination = grid?.parentElement.querySelector('.pagination');

    // Pages opened part-way through (?page=3) keep their normal links.
    if (!grid || !pagination || pagination.querySelector('a[rel="prev"]') || !('IntersectionObserver' in window)) {
      return;
    }

    let nextUrl = pagination.querySelector('a[rel="next"]')?.href;
    let loading = false;
    const footer = document.createElement('div');
    const status = document.createElement('p');
    const retry = document.createElement('button');

    footer.className = 'endless';
    status.className = 'endless__status';
    status.setAttribute('aria-live', 'polite');
    retry.type = 'button';
    retry.className = 'btn btn--ghost';
    retry.textContent = 'Try again';
    retry.hidden = true;
    footer.append(status, retry);
    pagination.replaceWith(footer);

    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        loadMore();
      }
    }, { rootMargin: '800px 0px' });

    function finish() {
      observer.disconnect();
      status.textContent = grid.children.length > 1 ? "You've reached the end. That's every story so far." : '';
    }

    async function loadMore() {
      if (loading || !nextUrl) {
        return;
      }

      loading = true;
      retry.hidden = true;
      status.textContent = 'Loading more stories...';

      try {
        const response = await fetch(nextUrl, { headers: { Accept: 'text/html' } });

        if (!response.ok) {
          throw new Error(`Stories request failed with ${response.status}`);
        }

        const page = new DOMParser().parseFromString(await response.text(), 'text/html');
        const shown = new Set([...grid.querySelectorAll('.story-card__title a')].map((link) => link.getAttribute('href')));
        // Skip any story already on screen, e.g. if new ones were published meanwhile.
        const items = [...page.querySelectorAll('.story-grid > li')]
          .filter((item) => !shown.has(item.querySelector('.story-card__title a')?.getAttribute('href')));

        grid.append(...items);
        nextUrl = page.querySelector('.pagination a[rel="next"]')?.href;
        status.textContent = '';

        if (!nextUrl) {
          finish();
        }
      } catch (error) {
        status.textContent = 'More stories could not be loaded.';
        retry.hidden = false;
      } finally {
        loading = false;
      }
    }

    retry.addEventListener('click', loadMore);

    if (nextUrl) {
      observer.observe(footer);
    } else {
      finish();
    }
  }

  function wireTextareas() {
    document.querySelectorAll('textarea').forEach((textarea) => {
      const resize = () => {
        textarea.style.height = 'auto';
        textarea.style.height = `${textarea.scrollHeight}px`;
      };

      textarea.addEventListener('input', resize);
      resize();
    });
  }

  const MAX_PHOTO_SIDE = 1600;

  // Re-encodes a photo as a smaller JPEG so phone photos fit the upload limit and
  // send quickly on slow connections. Falls back to the original file if the
  // browser cannot decode it; the server still validates and optimises everything.
  async function shrinkPhoto(file) {
    let bitmap = null;

    try {
      bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const scale = Math.min(1, MAX_PHOTO_SIDE / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));

      const context = canvas.getContext('2d');
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.imageSmoothingQuality = 'high';
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

      const blob = await new Promise((resolve) => {
        canvas.toBlob(resolve, 'image/jpeg', 0.85);
      });

      if (!blob || blob.type !== 'image/jpeg' || blob.size >= file.size) {
        return file;
      }

      return new File([blob], `${file.name.replace(/\.[^.]+$/, '')}.jpg`, {
        type: 'image/jpeg',
        lastModified: file.lastModified,
      });
    } catch (error) {
      return file;
    } finally {
      bitmap?.close();
    }
  }

  function setInputFiles(input, files) {
    const transfer = new DataTransfer();
    files.forEach((file) => transfer.items.add(file));
    input.files = transfer.files;
  }

  const formatMegabytes = (bytes) => `${Math.round(bytes / (1024 * 1024))} MB`;
  const PREPARING_MESSAGE = 'Your photos are still being prepared. Please try again in a moment.';

  function wireImagePreview() {
    const imageInput = document.getElementById('image');
    const imagePreview = document.getElementById('imagePreview');
    const imagePreviewTag = document.getElementById('imagePreviewTag');
    const status = document.querySelector('[data-cover-status]');
    let currentObjectUrl = null;
    let latestSelection = 0;

    if (!imageInput || !imagePreview || !imagePreviewTag || !status) {
      return;
    }

    const maxBytes = Number(imageInput.dataset.maxBytes);

    function showPreview(file) {
      if (currentObjectUrl) {
        URL.revokeObjectURL(currentObjectUrl);
        currentObjectUrl = null;
      }

      imagePreview.hidden = !file;

      if (!file) {
        imagePreviewTag.removeAttribute('src');
        return;
      }

      currentObjectUrl = URL.createObjectURL(file);
      imagePreviewTag.src = currentObjectUrl;
    }

    imageInput.addEventListener('change', async () => {
      const [original] = imageInput.files;
      latestSelection += 1;
      const selection = latestSelection;

      status.textContent = '';
      imageInput.setCustomValidity('');
      showPreview(null);

      if (!original) {
        return;
      }

      status.textContent = 'Preparing photo...';
      imageInput.setCustomValidity(PREPARING_MESSAGE);
      const file = await shrinkPhoto(original);

      // A newer choice was made while this one was being prepared.
      if (selection !== latestSelection) {
        return;
      }

      imageInput.setCustomValidity('');

      if (file.size > maxBytes) {
        setInputFiles(imageInput, []);
        status.textContent = `That photo is over ${formatMegabytes(maxBytes)} and could not be shrunk. Please choose another.`;
        return;
      }

      setInputFiles(imageInput, [file]);
      status.textContent = '';
      showPreview(file);
    });
  }

  function loadLeaflet() {
    if (window.L) {
      return Promise.resolve(window.L);
    }

    return Promise.reject(new Error('Leaflet is not available on the page.'));
  }

  function buildTileLayer(L) {
    return L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18,
    });
  }

  // All values are escaped: titles, places and tags are user-submitted.
  function buildPopup(destination) {
    const tagMarkup = (destination.tags || [])
      .slice(0, 3)
      .map((tag) => `<span class="gem-popup__tag">${escapeHtml(tag.name)}</span>`)
      .join('');

    return `
      <div class="gem-popup">
        <img class="gem-popup__img" src="${escapeHtml(destination.imageUrl)}" alt="" loading="lazy">
        <p class="gem-popup__title">${escapeHtml(destination.title)}</p>
        <p class="gem-popup__place">${escapeHtml(destination.location || 'Malawi')}</p>
        ${tagMarkup ? `<div class="gem-popup__tags">${tagMarkup}</div>` : ''}
        <a class="gem-popup__link" href="${escapeHtml(destination.url)}">Read the story &rarr;</a>
      </div>
    `;
  }

  function createMap(L, element) {
    const map = L.map(element, {
      zoomControl: true,
      scrollWheelZoom: window.innerWidth > 768,
      tap: window.innerWidth <= 768,
    });

    buildTileLayer(L).addTo(map);
    return map;
  }

  async function renderCollectionMap(element) {
    const response = await fetch(element.dataset.source, {
      headers: {
        Accept: 'application/json',
      },
    });

    if (!response.ok) {
      throw new Error(`Destination request failed with ${response.status}`);
    }

    const data = await response.json();
    const destinations = (data.destinations || []).filter((destination) => (
      typeof destination.latitude === 'number' && typeof destination.longitude === 'number'
    ));

    if (!destinations.length) {
      hideMapShell(element);
      return;
    }

    const L = await loadLeaflet();
    const map = createMap(L, element);
    const bounds = [];

    destinations.forEach((destination) => {
      const marker = L.circleMarker([destination.latitude, destination.longitude], {
        radius: destination.featured ? 9 : 7,
        weight: 2,
        color: destination.featured ? BRAND.red : BRAND.green,
        fillColor: destination.featured ? BRAND.sun : BRAND.greenSoft,
        fillOpacity: 0.95,
      }).addTo(map);

      marker.bindPopup(buildPopup(destination), {
        closeButton: false,
        className: 'gem-popup-shell',
      });

      bounds.push([destination.latitude, destination.longitude]);
    });

    map.fitBounds(bounds, {
      padding: [30, 30],
      maxZoom: 8,
    });
  }

  async function renderSingleDestinationMap(element) {
    const latitude = Number.parseFloat(element.dataset.latitude || '');
    const longitude = Number.parseFloat(element.dataset.longitude || '');

    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      hideMapShell(element);
      return;
    }

    const L = await loadLeaflet();
    const map = createMap(L, element);
    const title = element.dataset.title || 'Destination';
    const location = element.dataset.location || 'Malawi';

    L.circleMarker([latitude, longitude], {
      radius: 9,
      weight: 2,
      color: BRAND.red,
      fillColor: BRAND.sun,
      fillOpacity: 0.95,
    }).addTo(map).bindPopup(`
      <div class="gem-popup gem-popup--compact">
        <p class="gem-popup__title">${escapeHtml(title)}</p>
        <p class="gem-popup__place">${escapeHtml(location)}</p>
      </div>
    `, { closeButton: false, className: 'gem-popup-shell' }).openPopup();

    map.setView([latitude, longitude], 10);
  }

  // Keeps the map pin and the latitude/longitude inputs in sync. The inputs are
  // what gets submitted, so the form still works if the map cannot load.
  function wireLocationPicker() {
    const picker = document.querySelector('[data-location-picker]');

    if (!picker) {
      return;
    }

    const mapElement = picker.querySelector('[data-picker-map]');
    const status = picker.querySelector('[data-picker-status]');
    const locateButton = picker.querySelector('[data-picker-locate]');
    const latitudeInput = picker.querySelector('[name="latitude"]');
    const longitudeInput = picker.querySelector('[name="longitude"]');
    const malawi = { south: -17.2, north: -9.3, west: 32.6, east: 36 };
    let map = null;
    let marker = null;
    const nameInput = document.getElementById('location');
    const findButton = picker.querySelector('[data-picker-find]');
    const dialog = picker.querySelector('[data-picker-dialog]');
    const matches = picker.querySelector('[data-picker-matches]');
    const matchList = picker.querySelector('[data-picker-match-list]');
    let lastOfferedName = nameInput.value.trim().toLowerCase();
    let latestSearch = 0;

    // Any manual choice wins over a lookup that is still running.
    function cancelSearch() {
      latestSearch += 1;
      findButton.disabled = false;
      matches.hidden = true;
    }

    function describe(latitude, longitude) {
      const insideMalawi = latitude >= malawi.south && latitude <= malawi.north
        && longitude >= malawi.west && longitude <= malawi.east;

      status.textContent = insideMalawi
        ? 'Location pinned. Drag the pin if it needs adjusting.'
        : 'This pin looks like it is outside Malawi. Please check it.';
    }

    function drawMarker(latitude, longitude) {
      if (!map) {
        return;
      }

      if (marker) {
        marker.setLatLng([latitude, longitude]);
        return;
      }

      marker = window.L.marker([latitude, longitude], {
        draggable: true,
        autoPan: true,
        title: 'Story location',
        icon: window.L.divIcon({ className: 'gem-pin', iconSize: [30, 30], iconAnchor: [15, 34] }),
      }).addTo(map);

      marker.on('dragend', () => {
        const point = marker.getLatLng().wrap();
        cancelSearch();
        setLocation(point.lat, point.lng);
      });
    }

    function setLocation(latitude, longitude) {
      latitudeInput.value = latitude.toFixed(6);
      longitudeInput.value = longitude.toFixed(6);
      drawMarker(latitude, longitude);
      describe(latitude, longitude);
    }

    function removeMarker() {
      if (marker) {
        marker.remove();
        marker = null;
      }
    }

    function syncFromInputs() {
      const latitude = Number.parseFloat(latitudeInput.value);
      const longitude = Number.parseFloat(longitudeInput.value);

      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)
        || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
        removeMarker();
        status.textContent = '';
        return;
      }

      drawMarker(latitude, longitude);
      describe(latitude, longitude);
      map?.setView([latitude, longitude], Math.max(map.getZoom(), 12));
    }

    loadLeaflet().then((L) => {
      map = createMap(L, mapElement);
      map.setView([-13.25, 34.3], 6);
      map.on('click', (event) => {
        const point = event.latlng.wrap();
        cancelSearch();
        setLocation(point.lat, point.lng);
      });
      syncFromInputs();
    }).catch(() => {
      mapElement.hidden = true;
      status.textContent = 'The map could not load. You can still use your location or type the coordinates.';
    });

    [latitudeInput, longitudeInput].forEach((input) => {
      input.addEventListener('change', () => {
        cancelSearch();
        syncFromInputs();
      });
    });

    function showPlace(place) {
      setLocation(place.latitude, place.longitude);
      map?.setView([place.latitude, place.longitude], 13);
      status.textContent = `Pinned: ${place.name}. Please check it and drag the pin if it needs adjusting.`;
    }

    function showMatches(places) {
      matches.hidden = places.length < 2;
      matchList.replaceChildren(...places.map((place) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn btn--ghost btn--sm';
        button.textContent = place.name;
        button.addEventListener('click', () => showPlace(place));
        return button;
      }));
    }

    async function findPlace(name) {
      cancelSearch();
      const search = latestSearch;
      findButton.disabled = true;
      status.textContent = `Looking for ${name}...`;

      try {
        const response = await fetch(`/api/geocode?${new URLSearchParams({ q: name })}`, {
          headers: { Accept: 'application/json' },
        });

        if (!response.ok) {
          throw new Error(`Place search failed with ${response.status}`);
        }

        const { places } = await response.json();

        if (search !== latestSearch) {
          return;
        }

        if (!places.length) {
          status.textContent = `We could not find ${name} in Malawi. Try a nearby town or lake, or tap the map.${marker ? ' Your existing pin has not moved.' : ''}`;
          return;
        }

        showPlace(places[0]);
        showMatches(places);
      } catch (error) {
        if (search === latestSearch) {
          status.textContent = 'Place search is not available right now. Please tap the map instead.';
        }
      } finally {
        if (search === latestSearch) {
          findButton.disabled = false;
        }
      }
    }

    // Explains the lookup first; nothing is sent unless the writer agrees.
    function offerSearch() {
      const name = nameInput.value.trim();
      lastOfferedName = name.toLowerCase();

      if (dialog.open || typeof dialog.showModal !== 'function') {
        return;
      }

      dialog.querySelector('[data-picker-dialog-name]').textContent = name;
      dialog.querySelector('[data-picker-dialog-replace]').hidden = !(latitudeInput.value && longitudeInput.value);
      dialog.showModal();
    }

    function offerIfNameChanged() {
      const name = nameInput.value.trim();

      if (name.length >= 2 && name.toLowerCase() !== lastOfferedName) {
        offerSearch();
      }
    }

    nameInput.addEventListener('change', offerIfNameChanged);
    nameInput.addEventListener('keydown', (event) => {
      // Enter should look the place up, not publish a half-finished story.
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        offerIfNameChanged();
      }
    });

    findButton.addEventListener('click', () => {
      if (nameInput.value.trim().length < 2) {
        status.textContent = 'Enter the location name above first.';
        nameInput.focus();
        return;
      }

      offerSearch();
    });

    dialog.querySelector('[data-picker-dialog-confirm]').addEventListener('click', () => {
      dialog.close();
      findPlace(nameInput.value.trim());
    });
    dialog.querySelector('[data-picker-dialog-cancel]').addEventListener('click', () => dialog.close());

    picker.querySelector('[data-picker-clear]').addEventListener('click', () => {
      cancelSearch();
      latitudeInput.value = '';
      longitudeInput.value = '';
      removeMarker();
      status.textContent = 'No location will be shared.';
    });

    locateButton.addEventListener('click', () => {
      if (!('geolocation' in navigator)) {
        status.textContent = 'Your browser cannot read your current location.';
        return;
      }

      cancelSearch();
      locateButton.disabled = true;
      status.textContent = 'Getting your location...';

      navigator.geolocation.getCurrentPosition((position) => {
        const { latitude, longitude } = position.coords;
        locateButton.disabled = false;
        setLocation(latitude, longitude);
        map?.setView([latitude, longitude], 15);
      }, () => {
        locateButton.disabled = false;
        status.textContent = 'We could not get your location. Tap the map instead.';
      }, {
        enableHighAccuracy: true,
        timeout: 10000,
      });
    });
  }

  // Lets people add photos in several goes and remove one before publishing.
  function wirePhotoPicker() {
    const picker = document.querySelector('[data-photo-picker]');

    if (!picker) {
      return;
    }

    const input = picker.querySelector('input[type="file"]');
    const previews = picker.querySelector('[data-photo-previews]');
    const status = picker.querySelector('[data-photo-status]');
    const removals = [...picker.querySelectorAll('[name="removePhotoIds"]')];
    const maxPhotos = Number(picker.dataset.maxPhotos);
    const maxBytes = Number(picker.dataset.maxBytes);
    let files = [];
    let objectUrls = [];
    let pendingBatches = 0;
    let queue = Promise.resolve();
    let batchMessages = [];
    // Remembers which original each prepared photo came from, to spot repeats.
    const sourceKeys = new WeakMap();

    const keyFor = (file) => `${file.name}|${file.size}|${file.lastModified}`;
    const slotsForNewPhotos = () => maxPhotos - removals.filter((box) => !box.checked).length;

    function updateValidity() {
      if (pendingBatches) {
        input.setCustomValidity(PREPARING_MESSAGE);
        return;
      }

      input.setCustomValidity(files.length > slotsForNewPhotos()
        ? `A story can have up to ${maxPhotos} extra photos.`
        : '');
    }

    function render() {
      setInputFiles(input, files);

      objectUrls.forEach((url) => URL.revokeObjectURL(url));
      objectUrls = files.map((file) => URL.createObjectURL(file));
      previews.hidden = !files.length;
      previews.replaceChildren(...files.map((file, index) => {
        const item = document.createElement('li');
        const image = document.createElement('img');
        const button = document.createElement('button');

        item.className = 'photo-thumb';
        image.src = objectUrls[index];
        image.alt = file.name;
        button.type = 'button';
        button.className = 'photo-thumb__remove';
        button.textContent = 'Remove';
        button.setAttribute('aria-label', `Remove ${file.name}`);
        button.addEventListener('click', () => {
          files = files.filter((entry) => entry !== file);
          status.textContent = '';
          render();
        });
        item.append(image, button);
        return item;
      }));

      updateValidity();
    }

    async function addPhotos(chosen) {
      const messages = [];

      // One at a time: decoding several large photos at once can exhaust a phone.
      for (const original of chosen) {
        const key = keyFor(original);

        if (files.some((file) => sourceKeys.get(file) === key)) {
          continue;
        }

        if (files.length >= slotsForNewPhotos()) {
          messages.push(`Only ${maxPhotos} extra photos are allowed, so some were left out.`);
          break;
        }

        const file = await shrinkPhoto(original);

        if (file.size > maxBytes) {
          messages.push(`${original.name} is over ${formatMegabytes(maxBytes)} and could not be shrunk, so it was skipped.`);
          continue;
        }

        sourceKeys.set(file, key);
        files = [...files, file];
      }

      return messages.join(' ');
    }

    input.addEventListener('change', () => {
      const chosen = [...input.files];

      pendingBatches += 1;
      updateValidity();
      status.textContent = 'Preparing photos...';

      queue = queue.then(() => addPhotos(chosen)).then((message) => {
        pendingBatches -= 1;
        batchMessages.push(message);

        if (!pendingBatches) {
          status.textContent = [...new Set(batchMessages.filter(Boolean))].join(' ');
          batchMessages = [];
        }

        render();
      });
    });

    removals.forEach((box) => box.addEventListener('change', render));
  }

  function buildOpenStreetMapDirectionsUrl(origin, destination) {
    const params = new URLSearchParams({
      engine: 'fossgis_osrm_car',
      route: `${origin.latitude},${origin.longitude};${destination.latitude},${destination.longitude}`,
    });

    return `https://www.openstreetmap.org/directions?${params.toString()}#map=11/${destination.latitude}/${destination.longitude}`;
  }

  function wireDirections() {
    document.querySelectorAll('[data-directions]').forEach((directions) => {
      const button = directions.querySelector('[data-directions-button]');
      const status = directions.querySelector('[data-directions-status]');
      const latitude = Number.parseFloat(directions.dataset.latitude || '');
      const longitude = Number.parseFloat(directions.dataset.longitude || '');

      if (!button || !status || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        return;
      }

      button.addEventListener('click', () => {
        if (!('geolocation' in navigator)) {
          status.textContent = 'Your browser cannot read your current location.';
          return;
        }

        button.disabled = true;
        status.textContent = 'Getting your location...';

        navigator.geolocation.getCurrentPosition((position) => {
          const directionsUrl = buildOpenStreetMapDirectionsUrl({
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
          }, {
            latitude,
            longitude,
          });

          status.textContent = 'Opening OpenStreetMap directions.';
          button.disabled = false;
          window.open(directionsUrl, '_blank', 'noopener,noreferrer');
        }, () => {
          status.textContent = 'Location access was not allowed. You can still open the place in OpenStreetMap.';
          button.disabled = false;
        }, {
          enableHighAccuracy: true,
          timeout: 10000,
          maximumAge: 300000,
        });
      });
    });
  }

  function wireMaps() {
    const mapElements = document.querySelectorAll('[data-map-mode]');

    if (!mapElements.length) {
      return;
    }

    const render = async (element) => {
      try {
        if (element.dataset.mapMode === 'collection') {
          await renderCollectionMap(element);
          return;
        }

        await renderSingleDestinationMap(element);
      } catch (error) {
        hideMapShell(element);
      }
    };

    if (!('IntersectionObserver' in window)) {
      mapElements.forEach(render);
      return;
    }

    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) {
          return;
        }

        observer.unobserve(entry.target);
        render(entry.target);
      });
    }, {
      rootMargin: '160px 0px',
    });

    mapElements.forEach((element) => observer.observe(element));
  }

  registerServiceWorker();
  wireDeleteConfirmation();
  wireEndlessStories();
  wireTextareas();
  wireImagePreview();
  wireLocationPicker();
  wirePhotoPicker();
  wireMaps();
  wireDirections();
});
