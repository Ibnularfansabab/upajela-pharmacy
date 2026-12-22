export const normalizeDate = (value) => {
  if (!value) return '';
  const str = String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const m = str.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return str;
};

export const formatDateOnly = (date = new Date()) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
};

export const addDaysToDateOnly = (dateOnly, days) => {
  const baseDate = new Date(`${dateOnly}T00:00:00`);
  baseDate.setDate(baseDate.getDate() + days);

  return formatDateOnly(baseDate);
};

/**
 * Parses a date or YYYY-MM-DD string in local time so date-only values never shift across timezones.
 */
export const parseDateSafe = (value) => {
  if (!value) return new Date(NaN);
  if (value instanceof Date) return new Date(value.getTime());
  const str = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return new Date(`${str}T00:00:00`);
  }
  return new Date(str);
};