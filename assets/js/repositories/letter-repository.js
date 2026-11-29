export class LetterRepository {
  constructor(api) { this.api = api; }
  dashboard() { return this.api.letters('dashboard'); }
  list(folder = 'inbox', search = '', cursor = null, limit = 40) { return this.api.letters('list', { folder, search, cursor, limit }); }
  get(letterId, threadCursor = null, threadLimit = 40) { return this.api.letters('get', { letterId, threadCursor, threadLimit }); }
  createDraft(data, options = {}) { return this.api.letters('draft:create', data, options); }
  saveDraft(data, options = {}) { return this.api.letters('draft:save', data, options); }
  sendDraft(data) { return this.api.letters('draft:send', data); }
  reply(data) { return this.api.letters('reply', data); }
  editSent(data) { return this.api.letters('letter:edit', data); }
  markRead(threadId) { return this.api.letters('read', { threadId }); }
  setFavorite(letterId, favorite) { return this.api.letters('favorite', { letterId, favorite }); }
  setArchive(letterId, archived) { return this.api.letters('archive', { letterId, archived }); }
  moveToTrash(letterId) { return this.api.letters('trash', { letterId }); }
  trashDrafts(letterIds) { return this.api.letters('draft:trash:bulk', { letterIds }); }
  restore(letterId) { return this.api.letters('restore', { letterId }); }
  purge(letterId) { return this.api.letters('purge', { letterId }); }
  purgeMany(letterIds) { return this.api.letters('purge:bulk', { letterIds }); }
  notifications(cursor = null, limit = 30) { return this.api.letters('notifications', { cursor, limit }); }
  notificationRealtime() { return this.api.letters('notifications:realtime'); }
  markNotificationRead(notificationId) { return this.api.letters('notification:read', { notificationId }); }
  settings() { return this.api.letters('settings:get'); }
  saveSettings(settings) { return this.api.letters('settings:update', settings); }
  sessions() { return this.api.letters('sessions'); }
  revokeSession(sessionId) { return this.api.letters('session:revoke', { sessionId }); }
  revokeOtherSessions() { return this.api.letters('sessions:revoke-others'); }
  prepareMediaUpload(data) { return this.api.letters('media:prepare-upload', data); }
  signLetterImage(data) { return this.api.letters('media:sign-letter-image', data); }
  signLetterThumbnail(data) { return this.api.letters('media:sign-letter-thumbnail', data); }
  signLetterThumbnails(items) { return this.api.letters('media:sign-letter-thumbnails', { items }); }
  setAvatar(path) { return this.api.letters('profile:avatar:set', { path }); }
  removeAvatar() { return this.api.letters('profile:avatar:remove'); }
  pushConfig() { return this.api.letters('push:config'); }
  subscribePush(subscription) { return this.api.letters('push:subscribe', { subscription, userAgent: navigator.userAgent }); }
  unsubscribePush(endpoint) { return this.api.letters('push:unsubscribe', { endpoint }); }
  renameProfile(displayName) { return this.api.letters('profile:rename', { displayName }); }
  updateAccount(data) { return this.api.auth('account:update', data); }
  updatePassword(data) { return this.api.auth('password:update', data); }
}
