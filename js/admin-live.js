import { addDoc, collection, deleteDoc, doc, getDocs, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db, isConfigured } from './firebase-init.js';
import { getCurrentUser } from './auth.js';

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

  async function load() {
    const [events, days, stages, programmes, announcements, streams] = await Promise.all([
      loadCollection('live_events'), loadCollection('live_event_days'), loadCollection('live_event_stages'),
      loadCollection('live_event_programmes'), loadCollection('live_announcements'), loadCollection('live_event_streams'),
    ]);
    document.getElementById('liveEventList').innerHTML = events.map(e => `<li><strong>${e.title || e.id}</strong> · ${e.slug || ''}</li>`).join('') || '<li>No events created.</li>';
    document.getElementById('liveDayList').innerHTML = days.map(d => `<li>${d.title || d.id} · event: ${d.eventId || d.eventSlug || ''}</li>`).join('') || '<li>No event days created.</li>';
    document.getElementById('liveStageList').innerHTML = stages.map(s => `<li>${s.name || s.id} · day: ${s.dayId || ''}</li>`).join('') || '<li>No stages created.</li>';
    document.getElementById('liveProgrammeList').innerHTML = programmes.map(p => `<li>${p.animeTitle || p.title || p.id} · ${p.startLocal || ''} <button type="button" data-complete-programme="${p.id}">Mark completed</button></li>`).join('') || '<li>No programmes created.</li>';
    document.getElementById('liveAnnouncementList').innerHTML = announcements.map(a => `<li>${a.headline || a.text || a.id} · ${a.status || 'draft'} ${a.pinned ? '· PINNED' : ''}
      <button type="button" data-publish-announcement="${a.id}">${a.status === 'published' ? 'Unpublish' : 'Publish'}</button>
      <button type="button" data-pin-announcement="${a.id}">${a.pinned ? 'Unpin' : 'Pin'}</button>
      <button type="button" data-edit-announcement="${a.id}">Edit</button>
      <button type="button" data-delete-announcement="${a.id}">Delete</button></li>`).join('') || '<li>No announcements created.</li>';
    document.getElementById('liveStreamList').innerHTML = streams.map(v => `<li>${v.title || v.id} · ${v.url || ''}</li>`).join('') || '<li>No streams added.</li>';
  }

  const submit = (formId, collectionName, values) => {
    document.getElementById(formId).addEventListener('submit', async e => {
      e.preventDefault();
      const form = new FormData(e.currentTarget);
      try {
        await addDoc(collection(db, collectionName), {
          ...values(form),
          createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
        });
        e.currentTarget.reset(); setStatus('Saved.'); await load();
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
  }));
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
      if (deleteAnnouncement) await deleteDoc(doc(db, 'live_announcements', deleteAnnouncement.dataset.deleteAnnouncement));
      if (publish) {
        const id = publish.dataset.publishAnnouncement;
        const snap = await getDocs(collection(db, 'live_announcements'));
        const record = snap.docs.find(d => d.id === id);
        const isPublished = record?.data().status === 'published';
        await updateDoc(doc(db, 'live_announcements', id), { status:isPublished ? 'draft' : 'published', publishedAt:isPublished ? null : serverTimestamp(), updatedAt:serverTimestamp() });
      }
      if (pin) {
        const id = pin.dataset.pinAnnouncement;
        const snap = await getDocs(collection(db, 'live_announcements'));
        const record = snap.docs.find(d => d.id === id);
        await updateDoc(doc(db, 'live_announcements', id), { pinned:!record?.data().pinned, updatedAt:serverTimestamp() });
      }
      if (edit) {
        const id = edit.dataset.editAnnouncement;
        const snap = await getDocs(collection(db, 'live_announcements'));
        const record = snap.docs.find(d => d.id === id);
        const headline = window.prompt('Announcement headline', record?.data().headline || record?.data().text || '');
        if (headline !== null) await updateDoc(doc(db, 'live_announcements', id), { headline, updatedAt:serverTimestamp() });
      }
      if (complete) await updateDoc(doc(db, 'live_event_programmes', complete.dataset.completeProgramme), { status:'completed', updatedAt:serverTimestamp() });
      if (deleteAnnouncement || publish || pin || edit || complete) { await load(); setStatus('Updated.'); }
    } catch (error) { console.error(error); setStatus(error.message); }
  });
  load().catch(error => { console.error(error); setStatus(error.message); });
}
