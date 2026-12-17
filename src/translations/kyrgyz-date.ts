// Gregorian date labels for browsers whose Intl data omits Kyrgyz.
const months = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
const shortMonths = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const weekdays = ['жекшемби', 'дүйшөмбү', 'шейшемби', 'шаршемби', 'бейшемби', 'жума', 'ишемби'];
const shortWeekdays = ['жек.', 'дүй.', 'шейш.', 'шарш.', 'бейш.', 'жума', 'ишм.'];

export function formatKyrgyzDate(date: Date, options: Intl.DateTimeFormatOptions) {
  if (Number.isNaN(date.getTime())) throw new RangeError('Invalid time value');

  const day = options.day ? String(date.getUTCDate()) : '';
  const index = date.getUTCMonth();
  const abbreviated = options.month === 'short';
  let month = options.month ? (abbreviated ? shortMonths : months)[index] : '';
  if (abbreviated && day && index !== 4) month += '.';
  if (month && !day && !options.year) month = month[0].toUpperCase() + month.slice(1);
  const dayAndMonth = [day, month].filter(Boolean).join('-');

  const year = options.year ? `${date.getUTCFullYear()}-ж.` : '';
  const weekday = options.weekday ? (options.weekday === 'short' ? shortWeekdays : weekdays)[date.getUTCDay()] : '';
  const dateLabel = [year, dayAndMonth].filter(Boolean).join(abbreviated ? ' ' : ', ');
  return [dateLabel, weekday].filter(Boolean).join(', ');
}
