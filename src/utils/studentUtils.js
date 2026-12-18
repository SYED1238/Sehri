export const GENDER_OPTIONS = [
  { value: 'male', label: 'Male' },
  { value: 'female', label: 'Female' },
];

export const SEMESTER_OPTIONS = [
  '1st Sem',
  '2nd Sem',
  '3rd Sem',
  '4th Sem',
  '5th Sem',
  '6th Sem',
  '7th Sem',
  '8th Sem',
  '9th Sem',
  '10th Sem',
  '1st Year',
  '2nd Year',
  '3rd Year',
  '4th Year',
  '1st PUC',
  '2nd PUC',
  'PG / Masters',
  'Intern / PhD',
  'Other',
];

export const COMMON_COURSES = [
  'B.Tech / B.E (CSE)',
  'B.Tech / B.E (ECE)',
  'B.Tech / B.E (Mechanical)',
  'B.Tech / B.E (Civil)',
  'MBBS',
  'BDS',
  'B.Pharm / Pharm.D',
  'B.Sc Nursing',
  'BCA',
  'MCA',
  'BBA',
  'MBA',
  'B.Com',
  'B.Sc',
  'BA / LLB',
  'PUC / Class 11-12',
];

/**
 * Format stored gender code into a display label.
 */
export function formatGenderLabel(gender) {
  if (gender === 'male') return 'Male';
  if (gender === 'female') return 'Female';
  return '';
}

/**
 * Build a concise one-line academic summary from a user record.
 */
export function formatStudentAcademicLine(user) {
  if (!user) return '';
  return [user.course, user.semester, user.college].filter(Boolean).join(' • ');
}
