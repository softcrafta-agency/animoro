import { addDoc, collection, deleteDoc, doc, getDocs, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db, isConfigured } from './firebase-init.js';
import { getCurrentUser } from './auth.js';
import { escapeHtml } from './html-utils.js';
import { publishLiveRecord, requestLivePublication, updateLiveRecord } from './live-publication-client.js';
import { wallTimeToInstant } from './live2/time.js';
import { assertLiveAdminRecord } from './live-admin-validation.js';

export function setupLiveManager() {
  if (!document.getElementById('liveEventForm')) return;
  if (!isConfigured || !db) {
    const status = document.getElementById('liveAdminStatus');
    if (status) status.textContent = 'Firebase is not configured.';
    return;
  }
  const status = document.getElementById('liveAdminStatus');
  const setStatus = (message) => { status.textContent = message; };
  const timestampFields = ['createdAt', 'updatedAt', 'publishedAt'];
  const setList = (id, value) => {
    const element = document.getElementById(id);
    if (element) element.innerHTML = value;
  };

  async function loadCollection(name) {
    const snap = await getDocs(collection(db, name));
    return snap.docs.map(d => ({ id:d.id, ...d.data() }));
  }

  async function loadRecord(name, id) {
    const records = await loadCollection(name);
    return records.find(record => record.id === id) || null;
  }

  const isPublished = record => record?.publicationStatus === 'published';

  async function load() {
    const [events, days, stages, programmes, announcements, streams] = await Promise.all([
      loadCollection('live_events'), loadCollection('live_event_days'), loadCollection('live_event_stages'),
      loadCollection('live_event_programmes'), loadCollection('live_announcements'), loadCollection('live_event_streams'),
    ]);
    setList('liveEventList', events.map(event =>
      `<li><strong>${escapeHtml(event.title || event.id)}</strong> · ${escapeHtml(event.slug || '')}</li>`
    ).join('') || '<li>No events created.</li>');
    setList('liveDayList', days.map(day =>
      `<li>${escapeHtml(day.title || day.id)} · event: ${escapeHtml(day.eventId || day.eventSlug || '')}</li>`
    ).join('') || '<li>No event days created.</li>');
    setList('liveStageList', stages.map(stage =>
      `<li>${escapeHtml(stage.name || stage.id)} · day: ${escapeHtml(stage.dayId || '')}</li>`
    ).join('') || '<li>No stages created.</li>');
    setList('liveProgrammeList', programmes.map(programme =>
      `<li>${escapeHtml(programme.animeTitle || programme.title || programme.id)} · ${escapeHtml(programme.startLocal || '')} <button type="button" data-complete-programme="${escapeHtml(programme.id)}">Mark completed</button></li>`
    ).join('') || '<li>No programmes created.</li>');
    setList('liveAnnouncementList', announcements.map(announcement => {
      const id = escapeHtml(announcement.id);
      return `<li>${escapeHtml(announcement.headline || announcement.text || announcement.id)} · ${escapeHtml(announcement.status || 'draft')} ${announcement.pinned ? '· PINNED' : ''}
      <button type="button" data-publish-announcement="${id}">${isPublished(announcement) ? 'Unpublish' : 'Publish'}</button>
      <button type="button" data-pin-announcement="${id}">${announcement.pinned ? 'Unpin' : 'Pin'}</button>
      <button type="button" data-edit-announcement="${id}">Edit</button>
      <button type="button" data-delete-announcement="${id}">Delete</button></li>`;
    }).join('') || '<li>No announcements created.</li>');
    setList('liveStreamList', streams.map(stream =>
      `<li>${escapeHtml(stream.title || stream.id)} · ${escapeHtml(stream.url || '')}</li>`
    ).join('') || '<li>No streams added.</li>');
  }

  const submit = (formId, collectionName, values, shouldPublish = () => true) => {
    const formElement = document.getElementById(formId);
    if (!formElement) return;
    formElement.addEventListener('submit', async event => {
      event.preventDefault();
      const form = new FormData(formElement);
      try {
        const record = assertLiveAdminRecord(collectionName, values(form));
        const saved = await addDoc(collection(db, collectionName), {
          ...record,
          createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
        });
        if (shouldPublish(form)) {
          await publishLiveRecord({ collectionName, id: saved.id, user: getCurrentUser() });
        }
        formElement.reset();
        setStatus(shouldPublish(form) ? 'Saved and published.' : 'Saved as draft.');
        await load();
      } catch (error) { console.error(error); setStatus(error.message); }
    });
  };

  submit('liveEventForm', 'live_events', form => {
    const timezone = form.get('timezone') || 'Asia/Kolkata';
    const parseEventTime = value => {
      if (!value) return null;
      const date = wallTimeToInstant(String(value), String(timezone));
      if (!date) throw new Error('Enter a valid date and time for the selected timezone.');
      return date;
    };
    return {
      title: form.get('title'), slug: form.get('slug'), description: form.get('description'),
      bannerUrl: form.get('bannerUrl'), location: form.get('location'), timezone,
      category: form.get('category'), officialWebsite: form.get('officialWebsite'),
      startAt: parseEventTime(form.get('startAt')),
      endAt: parseEventTime(form.get('endAt')), status: form.get('status'), featured: form.get('featured') === 'on',
    };
  });
  submit('liveDayForm', 'live_event_days', form => ({
    eventId: form.get('eventId'), eventSlug: form.get('eventSlug'), title: form.get('title'), date: form.get('date'),
    order: Number(form.get('order') || 0),
  }));
  submit('liveStageForm', 'live_event_stages', form => ({
    eventId: form.get('eventId'), eventSlug: form.get('eventSlug'), dayId: form.get('dayId'), name: form.get('name'), order: Number(form.get('order') || 0),
  }));
  submit('liveProgrammeForm', 'live_event_programmes', form => ({
    eventId: form.get('eventId'), dayId: form.get('dayId'), stageId: form.get('stageId'), animeTitle: form.get('animeTitle'),
    title: form.get('title'), description: form.get('description'), posterUrl: form.get('posterUrl'), timezone: form.get('timezone') || 'Asia/Kolkata',
    startLocal: form.get('startLocal'), endLocal: form.get('endLocal'), status: 'upcoming',
  }));
  submit('liveAnnouncementForm', 'live_announcements', form => ({
    eventId: form.get('eventId'), eventSlug: form.get('eventSlug'), headline: form.get('headline'), content: form.get('content'),
    category: form.get('category'), imageUrl: form.get('imageUrl'), youtubeUrl: form.get('youtubeUrl'), sourceUrl: form.get('sourceUrl'),
    authorId: getCurrentUser()?.uid || null, pinned: form.get('pinned') === 'on', status: form.get('publication') || 'draft',
    publishedAt: form.get('publication') === 'published' ? serverTimestamp() : null,
  }), form => form.get('publication') === 'published');
  submit('liveStreamForm', 'live_event_streams', form => ({
    eventId: form.get('eventId'), eventSlug: form.get('eventSlug'), title: form.get('title'), url: form.get('url'), type: form.get('type'), primary: form.get('primary') === 'on',
  }));

  document.getElementById('liveAdminLists')?.addEventListener('click', async e => {
    const deleteAnnouncement = e.target.closest('[data-delete-announcement]');
    const publish = e.target.closest('[data-publish-announcement]');
    const pin = e.target.closest('[data-pin-announcement]');
    const edit = e.target.closest('[data-edit-announcement]');
    const complete = e.target.closest('[data-complete-programme]');
    try {
      if (deleteAnnouncement) {
        const id = deleteAnnouncement.dataset.deleteAnnouncement;
        const record = await loadRecord('live_announcements', id);
        if (isPublished(record)) {
          await requestLivePublication({ collectionName: 'live_announcements', id, operation: 'unpublish', user: getCurrentUser() });
        }
        await deleteDoc(doc(db, 'live_announcements', id));
      }
      if (publish) {
        const id = publish.dataset.publishAnnouncement;
        const record = await loadRecord('live_announcements', id);
        if (isPublished(record)) {
          await requestLivePublication({ collectionName: 'live_announcements', id, operation: 'unpublish', user: getCurrentUser() });
          await updateDoc(doc(db, 'live_announcements', id), { status: 'draft', publishedAt: null, updatedAt: serverTimestamp() });
        } else {
          await publishLiveRecord({ collectionName: 'live_announcements', id, user: getCurrentUser() });
          await updateDoc(doc(db, 'live_announcements', id), { status: 'published', publishedAt: serverTimestamp(), updatedAt: serverTimestamp() });
        }
      }
      if (pin) {
        const id = pin.dataset.pinAnnouncement;
        const record = await loadRecord('live_announcements', id);
        await updateDoc(doc(db, 'live_announcements', id), { pinned: !record?.pinned, updatedAt: serverTimestamp() });
        if (isPublished(record)) {
          await updateLiveRecord({ collectionName: 'live_announcements', id, user: getCurrentUser() });
        }
      }
      if (edit) {
        const id = edit.dataset.editAnnouncement;
        const record = await loadRecord('live_announcements', id);
        const headline = window.prompt('Announcement headline', record?.headline || record?.text || '');
        if (headline !== null) {
          await updateDoc(doc(db, 'live_announcements', id), { headline, updatedAt: serverTimestamp() });
          if (isPublished(record)) {
            await updateLiveRecord({ collectionName: 'live_announcements', id, user: getCurrentUser() });
          }
        }
      }
      if (complete) {
        const id = complete.dataset.completeProgramme;
        const record = await loadRecord('live_event_programmes', id);
        await updateDoc(doc(db, 'live_event_programmes', id), { status: 'completed', updatedAt: serverTimestamp() });
        if (isPublished(record)) {
          await updateLiveRecord({ collectionName: 'live_event_programmes', id, user: getCurrentUser() });
        }
      }
      if (deleteAnnouncement || publish || pin || edit || complete) { await load(); setStatus('Updated.'); }
    } catch (error) { console.error(error); setStatus(error.message); }
  });
  load().catch(error => { console.error(error); setStatus(error.message); });
  setupLiveDiscoveryDiagnostics();
  setupOfficialSources();
  setupLiveReview();
}

function setupLiveReview() {
  const list = document.getElementById('liveReviewList');
  const status = document.getElementById('liveReviewStatus');
  if (!list || !status) return;

  async function request(operation, id) {
    const user = getCurrentUser();
    if (!user) throw new Error('Sign in again to review discoveries.');
    const token = await user.getIdToken();
    const response = await fetch('/api/analytics?operation=live-review', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ operation, id }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Discovery review operation failed.');
    return result;
  }

  async function refresh() {
    status.textContent = 'Loading pending discoveries…';
    const result = await request('list');
    list.replaceChildren();
    for (const record of (result.records || []).filter(item => item.reviewStatus === 'pending_review')) {
      const item = document.createElement('article');
      item.className = 'editor-card';
      item.style.margin = '12px 0';
      item.innerHTML = `<h4>${escapeHtml(record.title || record.headline || record.id)}</h4>
        <p>Source: ${escapeHtml(record.sourceName || record.sourceId || '')}</p>
        <p><a href="${escapeHtml(record.sourceUrl || '#')}" target="_blank" rel="noopener noreferrer">Open source</a></p>`;
      for (const [label, operation] of [['Approve', 'approve'], ['Publish', 'publish'], ['Reject', 'reject']]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'action-btn-sm';
        button.textContent = label;
        button.addEventListener('click', async () => {
          if (operation === 'reject' && !window.confirm('Reject this discovered record?')) return;
          try {
            await request(operation, record.id);
            status.textContent = `${label} completed.`;
            await refresh();
          } catch (error) {
            status.textContent = error.message || 'Discovery review operation failed.';
          }
        });
        item.append(button);
      }
      list.append(item);
    }
    status.textContent = list.childElementCount ? 'Pending discoveries loaded.' : 'No pending discoveries.';
  }
  void refresh();
}

function setupOfficialSources() {
  const form = document.getElementById('liveOfficialSourceForm');
  const list = document.getElementById('liveOfficialSourcesList');
  const status = document.getElementById('liveOfficialSourcesStatus');
  if (!form || !list || !status) return;

  async function request(operation, body = {}) {
    const user = getCurrentUser();
    if (!user) throw new Error('Sign in again to manage official sources.');
    const token = await user.getIdToken();
    const response = await fetch('/api/analytics?operation=live-source-management', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ operation, ...body }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Official-source operation failed.');
    return result;
  }

  async function refresh() {
    status.textContent = 'Loading official sources…';
    const result = await request('list');
    list.replaceChildren();
    for (const source of result.sources || []) {
      const item = document.createElement('article');
      item.className = 'editor-card';
      item.style.margin = '12px 0';
      const lifecycle = source.lifecycle || 'pending';
      item.innerHTML = `<h4>${escapeHtml(source.name || source.id)}</h4>
        <p>${escapeHtml(source.url || '')}</p>
        <p><strong>Lifecycle:</strong> ${escapeHtml(lifecycle)} · <strong>Enabled:</strong> ${source.enabled ? 'Yes' : 'No'}</p>`;
      const actions = [
        ['Verify', 'verify'],
        ['Enable', 'enable'],
        ['Disable', 'disable'],
        ['Reject', 'reject'],
      ];
      for (const [label, operation] of actions) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'action-btn-sm';
        button.textContent = label;
        button.addEventListener('click', async () => {
          if ((operation === 'reject' || operation === 'disable') &&
              !window.confirm(`${label} official source ${source.name || source.id}?`)) return;
          try {
            await request(operation, { id: source.id });
            status.textContent = `${label} completed.`;
            await refresh();
          } catch (error) {
            status.textContent = error.message || 'Official-source operation failed.';
          }
        });
        item.append(button);
      }
      list.append(item);
    }
    status.textContent = result.sources?.length ? 'Official sources loaded.' : 'No official sources have been added.';
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const data = new FormData(form);
    try {
      await request('create', {
        id: data.get('id'),
        name: data.get('name'),
        url: data.get('url'),
        officialWebsite: data.get('officialWebsite'),
        allowedHosts: String(data.get('allowedHosts') || '').split(',').map(value => value.trim()).filter(Boolean),
        kind: data.get('kind') || 'other',
        method: data.get('method') || 'website',
        timezone: data.get('timezone') || '',
      });
      form.reset();
      status.textContent = 'Official source created in pending state.';
      await refresh();
    } catch (error) {
      status.textContent = error.message || 'Could not create official source.';
    }
  });
  void refresh();
}

function setupLiveDiscoveryDiagnostics() {
  const refreshButton = document.getElementById('liveDiscoveryRefresh');
  const statusElement = document.getElementById('liveDiscoveryStatus');
  if (!refreshButton || !statusElement) return;

  const formatIst = value => {
    const date = value ? new Date(value) : null;
    if (!date || Number.isNaN(date.getTime())) return 'Not recorded';
    return `${new Intl.DateTimeFormat('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Kolkata',
    }).format(date)} IST`;
  };
  const setText = (id, value) => {
    const element = document.getElementById(id);
    if (element) element.textContent = value;
  };
  const appendText = (parent, tag, value) => {
    const element = document.createElement(tag);
    element.textContent = value;
    parent.append(element);
    return element;
  };

  function renderStatus(data) {
    setText('liveDiscoveryLastAttempt', formatIst(data.lastAttemptAt));
    setText('liveDiscoveryLastSuccess', formatIst(data.lastSuccessfulAt));
    setText('liveDiscoverySourcesChecked', String(data.sourcesChecked || 0));
    setText('liveDiscoverySourcesPending', String(data.sourcesPending || 0));
    setText('liveDiscoverySourcesFailed', String(data.sourcesFailed || 0));
    setText('liveDiscoveryEventsDiscovered', String(data.eventsDiscovered || 0));
    setText('liveDiscoveryEventsRejected', String(data.eventsRejected || 0));
    setText('liveDiscoveryEventsSaved', String(data.eventsSaved || 0));
    setText('liveDiscoveryEventsPublished', String(data.eventsPublished || 0));
    setText('liveDiscoveryAnnouncementsDiscovered', String(data.announcementsDiscovered || 0));
    setText('liveDiscoveryAnnouncementsRejected', String(data.announcementsRejected || 0));
    setText('liveDiscoveryAnnouncementsSaved', String(data.announcementsSaved || 0));
    setText('liveDiscoveryAnnouncementsPublished', String(data.announcementsPublished || 0));
    const sourceList = document.getElementById('liveDiscoverySources');
    if (!sourceList) return;
    sourceList.replaceChildren();
    for (const source of data.sources || []) {
      const item = document.createElement('li');
      appendText(item, 'strong', `${source.name}: ${source.status}`);
      appendText(item, 'p', `Checked: ${formatIst(source.checkedAt)} · Discovered: ${source.discovered || 0} · Rejected: ${source.rejected || 0}`);
      appendText(item, 'p', `Events: ${source.eventsDiscovered || 0} discovered, ${source.eventsRejected || 0} rejected · Announcements: ${source.announcementsDiscovered || 0} discovered, ${source.announcementsRejected || 0} rejected`);
      if (source.error) appendText(item, 'p', `Failure: ${source.error}`);
      for (const rejection of source.rejectionReasons || []) {
        appendText(item, 'p', `${rejection.recordType} rejected: ${(rejection.reasons || []).join(' ')}`);
      }
      sourceList.append(item);
    }
    statusElement.textContent = data.lastAttemptAt
      ? `Latest discovery status: ${data.status}.${data.error ? ` ${data.error}` : ''}`
      : 'No discovery run has been recorded yet.';
  }

  async function refresh() {
    refreshButton.disabled = true;
    statusElement.textContent = 'Loading discovery status…';
    try {
      const user = getCurrentUser();
      if (!user) throw new Error('Sign in again to view discovery status.');
      const token = await user.getIdToken();
      const response = await fetch('/api/analytics?operation=live-discovery-status', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not load discovery status.');
      renderStatus(result);
    } catch (error) {
      statusElement.textContent = error.message || 'Could not load discovery status.';
    } finally {
      refreshButton.disabled = false;
    }
  }

  refreshButton.addEventListener('click', refresh);
  void refresh();
}
