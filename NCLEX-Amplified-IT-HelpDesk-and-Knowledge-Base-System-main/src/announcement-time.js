const ANNOUNCEMENT_TIME_ZONE = 'Asia/Manila';

export const announcementDateTimeInput = (value = new Date()) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: ANNOUNCEMENT_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(date);
  const fields = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
  return `${fields.year}-${fields.month}-${fields.day}T${fields.hour}:${fields.minute}`;
};

export const announcementDateTimeToIso = (value) => {
  if (!value) return null;
  return new Date(`${value}:00+08:00`).toISOString();
};

export const formatAnnouncementDateTime = (value) => {
  if (!value) return 'N/A';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Invalid Date';
  return new Intl.DateTimeFormat('en-US', {
    timeZone: ANNOUNCEMENT_TIME_ZONE,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  }).format(date);
};

export const announcementDateTimeMillis = (value) => {
  if (!value) return NaN;
  return new Date(value).getTime();
};

export const isAnnouncementExpired = (item, now = Date.now()) => {
  const expiration = item.expirationDate || item.expiresAt;
  if (!expiration) return false;
  const expirationMillis = announcementDateTimeMillis(expiration);
  return Number.isFinite(expirationMillis) && expirationMillis <= now;
};

export const isAnnouncementScheduled = (item, now = Date.now()) => {
  if (item.published === false || item.archived === true) return false;
  const publishMillis = announcementDateTimeMillis(item.publishedAt || item.date);
  return Number.isFinite(publishMillis) && publishMillis > now;
};

export const validateAnnouncementDates = (publishedAt, expirationDate, now = Date.now(), allowPastPublishedAt = false) => {
  const publishMillis = announcementDateTimeMillis(publishedAt);
  if (!Number.isFinite(publishMillis)) return 'Enter a valid publish date and time.';
  if (publishMillis < now && !allowPastPublishedAt) {
    return 'Publish date and time cannot be earlier than the current time.';
  }

  if (expirationDate) {
    const expirationMillis = announcementDateTimeMillis(expirationDate);
    if (!Number.isFinite(expirationMillis)) return 'Enter a valid expiration date and time.';
    if (expirationMillis <= now) return 'Expiration date and time must be later than the current time.';
    if (expirationMillis <= publishMillis) return 'Expiration date and time must be later than the publish date and time.';
  }

  return null;
};