import { useEffect, useState } from 'react';
import { announcementDateTimeMillis } from './announcement-time';

export const useAnnouncementClock = (announcements) => {
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const upcomingTimes = announcements.flatMap((item) => [
      item.publishedAt || item.date,
      item.expirationDate || item.expiresAt
    ]).map(announcementDateTimeMillis).filter((time) => Number.isFinite(time) && time > now);
    if (!upcomingTimes.length) return undefined;

    const nextChange = Math.min(...upcomingTimes);
    const timer = window.setTimeout(
      () => setNow(Date.now()),
      Math.min(nextChange - now, 2147483647)
    );
    return () => window.clearTimeout(timer);
  }, [announcements, now]);

  return now;
};