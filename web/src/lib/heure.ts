// Heure et jour à Madagascar, quel que soit le fuseau de l'appareil.
// On lit les parties de la date (formatToParts) : le format français donne « 07 h », que Number() ne sait pas lire.
import { TZ } from '../api';

function partie(maintenant: Date, options: Intl.DateTimeFormatOptions, type: Intl.DateTimeFormatPartTypes): string {
  return new Intl.DateTimeFormat('en-US', { timeZone: TZ, ...options }).formatToParts(maintenant).find((p) => p.type === type)?.value ?? '';
}

/** Heure de 0 à 23 à Madagascar. */
export function heureMadagascar(maintenant = new Date()): number {
  const h = Number(partie(maintenant, { hour: '2-digit', hourCycle: 'h23' }, 'hour'));
  return Number.isFinite(h) ? h % 24 : 0;
}

const JOURS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Jour de la semaine à Madagascar : 0 = dimanche, 1 = lundi… 6 = samedi. */
export function jourSemaineMadagascar(maintenant = new Date()): number {
  const j = JOURS.indexOf(partie(maintenant, { weekday: 'short' }, 'weekday'));
  return j === -1 ? maintenant.getDay() : j;
}
