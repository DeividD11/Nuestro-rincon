import {
  assertLetterPageResponse, assertMediaUploadResponse, assertSessionsResponse, assertSettingsResponse, assertWhatsAppContactResponse
} from '../utils/api-contracts.js';

export class LetterRepository {
  constructor(api) { this.api = api; }
  dashboard() { return this.api.letters('dashboard'); }
  async list(folder = 'inbox', search = '', cursor = null, limit = 40, options = {}) {
    const page = await this.api.letters('list', { folder, search, cursor, limit }, options);
    return assertLetterPageResponse(page);
  }
  get(letterId, threadCursor = null, threadLimit = 40) { return this.api.letters('get', { letterId, threadCursor, threadLimit }); }
  createDraft(data, options = {}) { return this.api.letters('draft:create', data, options); }
  saveDraft(data, options = {}) { return this.api.letters('draft:save', data, options); }
  sendDraft(data) { return this.api.letters('draft:send', data); }
  reply(data) { return this.api.letters('reply', data); }
  editSent(data) { return this.api.letters('letter:edit', data); }
  markRead(threadId) { return this.api.letters('read', { threadId }); }
  setFavorite(letterId, favorite) { return this.api.letters('favorite', { letterId, favorite }); }
  setArchive(letterId, archived) { return this.api.letters('archive', { letterId, archived }); }
  moveToTrash(letterId, options = {}) { return this.api.letters('trash', { letterId }, options); }
  trashDrafts(letterIds, options = {}) { return this.api.letters('draft:trash:bulk', { letterIds }, options); }
  restore(letterId) { return this.api.letters('restore', { letterId }); }
  purge(letterId) { return this.api.letters('purge', { letterId }); }
  purgeMany(letterIds) { return this.api.letters('purge:bulk', { letterIds }); }
  notifications(cursor = null, limit = 30, options = {}) { return this.api.letters('notifications', { cursor, limit }, options); }
  markNotificationRead(notificationId, options = {}) { return this.api.letters('notification:read', { notificationId }, options); }
  async settings(options = {}) { return assertSettingsResponse(await this.api.letters('settings:get', {}, options)); }
  async saveSettings(settings, options = {}) { return assertSettingsResponse(await this.api.letters('settings:update', settings, options)); }
  async sessions(options = {}) { return assertSessionsResponse(await this.api.letters('sessions', {}, options)); }
  revokeSession(sessionId) { return this.api.letters('session:revoke', { sessionId }); }
  revokeOtherSessions() { return this.api.letters('sessions:revoke-others'); }
  async prepareMediaUpload(data, options = {}) {
    const result = await this.api.letters('media:prepare-upload', data, options);
    return assertMediaUploadResponse(result, data?.kind || '');
  }
  signLetterImage(data, options = {}) { return this.api.letters('media:sign-letter-image', data, options); }
  signLetterThumbnail(data, options = {}) { return this.api.letters('media:sign-letter-thumbnail', data, options); }
  signLetterThumbnails(items, options = {}) { return this.api.letters('media:sign-letter-thumbnails', { items }, options); }
  setAvatar(path, options = {}) { return this.api.letters('profile:avatar:set', { path }, options); }
  removeAvatar(options = {}) { return this.api.letters('profile:avatar:remove', {}, options); }
  pushConfig(options = {}) { return this.api.letters('push:config', {}, options); }
  subscribePush(subscription, options = {}) { return this.api.letters('push:subscribe', { subscription, userAgent: navigator.userAgent }, options); }
  unsubscribePush(endpoint, options = {}) { return this.api.letters('push:unsubscribe', { endpoint }, options); }
  renameProfile(displayName) { return this.api.letters('profile:rename', { displayName }); }
  async updateWhatsAppContact(data, options = {}) { return assertWhatsAppContactResponse(await this.api.letters('profile:contact:update', data, options)); }
  updateAccount(data) { return this.api.auth('account:update', data); }
  updatePassword(data) { return this.api.auth('password:update', data); }
}
