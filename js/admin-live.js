import { addDoc, collection, deleteDoc, doc, getDocs, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db, isConfigured } from './firebase-init.js';

export function setupLiveManager() {
  if (!document.getElementById('liveEventForm')) return;
  if (!isConfigured || !db) {
    document.getElementById('liveAdminStatus').textContent = 'Firebase is not configured.';
    return;
  }
  const status = document.getElementById('liveAdminStatus');
  const setStatus = (message) => { status.textContent = message; };

  async function load() {
    const [events, videos, announcements] = await Promise.all([
      getDocs(collection(db, 'liveEvents')),
      getDocs(collection(db, 'liveVideos')),
      getDocs(collection(db, 'liveAnnouncements')),
    ]);
    document.getElementById('liveEventList').innerHTML = events.docs.map(d => {
      const e = d.data();
      return `<li><strong>${e.title || d.id}</strong> · ${e.status || 'scheduled'} <button type="button" data-delete-event="${d.id}">Delete</button></li>`;
    }).join('') || '<li>No events created.</li>';
    document.getElementById('liveVideoList').innerHTML = videos.docs.map(d => {
      const v = d.data();
      return `<li><strong>${v.title || d.id}</strong> · ${v.type || 'video'} <button type="button" data-delete-video="${d.id}">Delete</button></li>`;
    }).join('') || '<li>No videos created.</li>';
    document.getElementById('liveAnnouncementList').innerHTML = announcements.docs.map(d => {
      const a = d.data();
      return `<li>${a.text || d.id} ${a.pinned ? '· PINNED' : ''} <button type="button" data-delete-announcement="${d.id}">Delete</button></li>`;
    }).join('') || '<li>No announcements published.</li>';
  }

  document.getElementById('liveEventForm').addEventListener('submit', async e => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    try {
      await addDoc(collection(db, 'liveEvents'), {
        title: form.get('title'), slug: form.get('slug'), description: form.get('description'),
        bannerUrl: form.get('bannerUrl'), status: form.get('status'), featured: form.get('featured') === 'on',
        startAt: form.get('startAt') ? new Date(form.get('startAt')) : null,
        updatedAt: serverTimestamp(), createdAt: serverTimestamp(),
      });
      e.currentTarget.reset(); setStatus('Event created.'); await load();
    } catch (error) { console.error(error); setStatus(error.message); }
  });
  document.getElementById('liveVideoForm').addEventListener('submit', async e => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    try {
      await addDoc(collection(db, 'liveVideos'), {
        title: form.get('title'), url: form.get('url'), type: form.get('type'), eventSlug: form.get('eventSlug'),
        premiereAt: form.get('premiereAt') ? new Date(form.get('premiereAt')) : null,
        status: form.get('status'), primary: form.get('primary') === 'on',
        updatedAt: serverTimestamp(), createdAt: serverTimestamp(),
      });
      e.currentTarget.reset(); setStatus('Video saved.'); await load();
    } catch (error) { console.error(error); setStatus(error.message); }
  });
  document.getElementById('liveAnnouncementForm').addEventListener('submit', async e => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    try {
      await addDoc(collection(db, 'liveAnnouncements'), {
        text: form.get('text'), eventSlug: form.get('eventSlug'), linkUrl: form.get('linkUrl'),
        imageUrl: form.get('imageUrl'), pinned: form.get('pinned') === 'on',
        publishedAt: serverTimestamp(),
      });
      e.currentTarget.reset(); setStatus('Announcement published.'); await load();
    } catch (error) { console.error(error); setStatus(error.message); }
  });
  document.getElementById('liveAdminLists').addEventListener('click', async e => {
    const eventButton = e.target.closest('[data-delete-event]');
    const videoButton = e.target.closest('[data-delete-video]');
    const announcementButton = e.target.closest('[data-delete-announcement]');
    try {
      if (eventButton) await deleteDoc(doc(db, 'liveEvents', eventButton.dataset.deleteEvent));
      if (videoButton) await deleteDoc(doc(db, 'liveVideos', videoButton.dataset.deleteVideo));
      if (announcementButton) await deleteDoc(doc(db, 'liveAnnouncements', announcementButton.dataset.deleteAnnouncement));
      if (eventButton || videoButton || announcementButton) { await load(); setStatus('Record deleted.'); }
    } catch (error) { console.error(error); setStatus(error.message); }
  });
  load().catch(error => { console.error(error); setStatus(error.message); });
}
