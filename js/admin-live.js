import { addDoc, collection, deleteDoc, doc, getDocs, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db, isConfigured } from './firebase-init.js';
import { getCurrentUser } from './auth.js';
import { escapeHtml } from './html-utils.js';
import { publishLiveRecord, requestLivePublication, updateLiveRecord } from './live-publication-client.js';

export function setupLiveManager() {
  if (!document.getElementById('liveEventForm')) return;
  if (!isConfigured || !db) {
    document.getElementById('liveAdminStatus').textContent = 'Firebase is not configured.';
    return;
  }
  const status = document.getElementById('liveAdminStatus');
  const setStatus = (message) => { status.textContent = message; };
  const timestampFields = ['createdAt', 'updatedAt', 'publishedAt'];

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
    document.getElementById('liveEventList').innerHTML = events.map(event =>
      `<li><strong>${escapeHtml(event.title || event.id)}</strong> · ${escapeHtml(event.slug || '')}</li>`
    ).join('') || '<li>No events created.</li>';
    document.getElementById('liveDayList').innerHTML = days.map(day =>
      `<li>${escapeHtml(day.title || day.id)} · event: ${escapeHtml(day.eventId || day.eventSlug || '')}</li>`
    ).join('') || '<li>No event days created.</li>';
    document.getElementById('liveStageList').innerHTML = stages.map(stage =>
      `<li>${escapeHtml(stage.name || stage.id)} · day: ${escapeHtml(stage.dayId || '')}</li>`
    ).join('') || '<li>No stages created.</li>';
    document.getElementById('liveProgrammeList').innerHTML = programmes.map(programme =>
      `<li>${escapeHtml(programme.animeTitle || programme.title || programme.id)} · ${escapeHtml(programme.startLocal || '')} <button type="button" data-complete-programme="${escapeHtml(programme.id)}">Mark completed</button></li>`
    ).join('') || '<li>No programmes created.</li>';
    document.getElementById('liveAnnouncementList').innerHTML = announcements.map(announcement => {
      const id = escapeHtml(announcement.id);
      return `<li>${escapeHtml(announcement.headline || announcement.text || announcement.id)} · ${escapeHtml(announcement.status || 'draft')} ${announcement.pinned ? '· PINNED' : ''}
      <button type="button" data-publish-announcement="${id}">${isPublished(announcement) ? 'Unpublish' : 'Publish'}</button>
      <button type="button" data-pin-announcement="${id}">${announcement.pinned ? 'Unpin' : 'Pin'}</button>
      <button type="button" data-edit-announcement="${id}">Edit</button>
      <button type="button" data-delete-announcement="${id}">Delete</button></li>`;
    }).join('') || '<li>No announcements created.</li>';
    document.getElementById('liveStreamList').innerHTML = streams.map(stream =>
      `<li>${escapeHtml(stream.title || stream.id)} · ${escapeHtml(stream.url || '')}</li>`
    ).join('') || '<li>No streams added.</li>';
  }

  const submit = (formId, collectionName, values, shouldPublish = () => true) => {
    document.getElementById(formId).addEventListener('submit', async event => {
      event.preventDefault();
      const formElement = event.currentTarget;
      const form = new FormData(formElement);
      try {
        const saved = await addDoc(collection(db, collectionName), {
          ...values(form),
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

  submit('liveEventForm', 'live_events', form => ({
    title: form.get('title'), slug: form.get('slug'), description: form.get('description'),
    bannerUrl: form.get('bannerUrl'), location: form.get('location'), timezone: form.get('timezone') || 'Asia/Kolkata',
    officialWebsite: form.get('officialWebsite'), startAt: form.get('startAt') ? new Date(form.get('startAt')) : null,
    endAt: form.get('endAt') ? new Date(form.get('endAt')) : null, status: form.get('status'), featured: form.get('featured') === 'on',
  }));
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

  document.getElementById('liveAdminLists').addEventListener('click', async e => {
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
}
