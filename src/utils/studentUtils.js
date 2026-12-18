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
  'B.Tech (CSE)',
  'B.E. (CSE)',
  'B.Tech (ECE)',
  'B.E. (ECE)',
  'B.Tech (Mechanical)',
  'B.E. (Civil)',
  'MBBS',
  'BDS',
  'B.Pharm',
  'Pharm.D',
  'B.Sc Nursing',
  'BCA',
  'MCA',
  'BBA',
  'MBA',
  'B.Com',
  'B.Sc',
  'BA / LLB',
  'PUC',
  'SSLC / SLC',
];

export const OTHER_OPTION_LABEL = 'Other / Not Listed';
export const OTHER_SHORT_LABEL = 'Other';
export const CUSTOM_LEVEL_LABEL = 'Other / Custom';

export const QUALIFICATION_OPTIONS = [
  {
    id: 'sslc',
    label: 'SSLC / SLC',
    shortLabel: 'SSLC / SLC',
    subtitle: 'Class 10 / High School',
    isStudent: true,
  },
  {
    id: 'puc',
    label: 'PUC',
    shortLabel: 'PUC',
    subtitle: '1st & 2nd Pre-University',
    isStudent: true,
  },
  {
    id: 'diploma',
    label: 'Diploma',
    shortLabel: 'Diploma',
    subtitle: 'Polytechnic & Technical',
    isStudent: true,
  },
  {
    id: 'pharmacy',
    label: 'Pharmacy',
    shortLabel: 'Pharmacy',
    subtitle: 'D.Pharm, B.Pharm, M.Pharm, Pharm.D',
    isStudent: true,
  },
  {
    id: 'engineering',
    label: 'Engineering',
    shortLabel: 'Engineering',
    subtitle: 'B.E., B.Tech, M.E., M.Tech',
    isStudent: true,
  },
  {
    id: 'medical',
    label: 'Medical',
    shortLabel: 'Medical',
    subtitle: 'MBBS, BDS, AYUSH, BPT, Nursing',
    isStudent: true,
  },
  {
    id: 'other',
    label: 'Other',
    shortLabel: 'Other Course',
    subtitle: 'Degree, PG, ITI, Madrasa, or other',
    isStudent: true,
  },
  {
    id: 'non_student',
    label: 'Not a student / Working professional',
    shortLabel: 'Working / Non-Student',
    subtitle: 'Working professional or non-student resident',
    isStudent: false,
  },
];

export const PUC_STREAM_OPTIONS = [
  'Science',
  'Commerce',
  'Arts / Humanities',
  OTHER_SHORT_LABEL,
];

export const PUC_COMBINATIONS_BY_STREAM = {
  Science: ['PCMB', 'PCMC', 'PCME', 'PCM', 'PCB', OTHER_OPTION_LABEL],
  Commerce: ['CEBA', 'SEBA', 'HEBA', 'MEBA', 'CSBA', OTHER_OPTION_LABEL],
  'Arts / Humanities': ['HEPS', 'HEPP', 'HEBA', 'General Arts', OTHER_OPTION_LABEL],
};

export const PUC_LEVEL_OPTIONS = ['1st PUC', '2nd PUC'];

export const DIPLOMA_PROGRAMS = [
  'Diploma in Engineering (Polytechnic)',
  'Diploma in Computer Applications / IT',
  'Diploma in Allied Health / Paramedical',
  'Diploma in Hotel Management / Culinary',
  'Diploma in Business / Management',
  OTHER_OPTION_LABEL,
];

export const DIPLOMA_BRANCHES = [
  'Computer Science & Engineering',
  'Electronics & Communication Engineering',
  'Electrical & Electronics Engineering',
  'Mechanical Engineering',
  'Civil Engineering',
  'Information Science & Technology',
  'Automobile Engineering',
  'Mechatronics Engineering',
  'Architecture Assistantship',
  'Chemical Engineering',
  'Textile Technology',
  'Medical Laboratory Technology (DMLT)',
  'Ophthalmic / Optometry Technology',
  'Radiology & Medical Imaging',
  'Accounting & Taxation',
  'Hospitality & Catering Management',
  OTHER_OPTION_LABEL,
];

export const DIPLOMA_PRIMARY_LEVELS = [
  'Semester 1',
  'Semester 2',
  'Semester 3',
  'Semester 4',
  'Semester 5',
  'Semester 6',
];

export const DIPLOMA_FLEXIBLE_LEVELS = [
  'Semester 7',
  'Semester 8',
  '1st Year',
  '2nd Year',
  '3rd Year',
  CUSTOM_LEVEL_LABEL,
];

export const PHARMACY_PROGRAMS = [
  'D.Pharm',
  'B.Pharm',
  'M.Pharm',
  'Pharm.D',
  OTHER_SHORT_LABEL,
];

export const PHARMACY_LEVELS_BY_PROGRAM = {
  'D.Pharm': ['1st Year', '2nd Year'],
  'B.Pharm': [
    'Semester 1',
    'Semester 2',
    'Semester 3',
    'Semester 4',
    'Semester 5',
    'Semester 6',
    'Semester 7',
    'Semester 8',
  ],
  'M.Pharm': [
    'Semester 1',
    'Semester 2',
    'Semester 3',
    'Semester 4',
    '1st Year',
    '2nd Year',
  ],
  'Pharm.D': [
    '1st Year',
    '2nd Year',
    '3rd Year',
    '4th Year',
    '5th Year',
    '6th Year (Internship)',
  ],
  [OTHER_SHORT_LABEL]: [
    '1st Year',
    '2nd Year',
    '3rd Year',
    '4th Year',
    'Semester 1',
    'Semester 2',
    'Semester 3',
    'Semester 4',
    'Semester 5',
    'Semester 6',
    'Internship',
    CUSTOM_LEVEL_LABEL,
  ],
};

export const MPHARM_SPECIALIZATIONS = [
  'Pharmaceutics',
  'Pharmacology',
  'Pharmaceutical Chemistry',
  'Pharmacognosy',
  'Pharmaceutical Analysis',
  'Pharmaceutical Quality Assurance',
  'Regulatory Affairs',
  'Industrial Pharmacy',
  'Pharmacy Practice / Clinical Pharmacy',
  'Pharmaceutical Biotechnology',
  OTHER_OPTION_LABEL,
];

export const ENGINEERING_PROGRAMS = ['B.E.', 'B.Tech', 'M.E.', 'M.Tech', OTHER_SHORT_LABEL];

export const ENGINEERING_BRANCHES = [
  'Computer Science & Engineering (CSE)',
  'Information Science & Engineering (ISE)',
  'Information Technology (IT)',
  'Artificial Intelligence & Machine Learning (AI & ML)',
  'Artificial Intelligence & Data Science',
  'Data Science',
  'Cyber Security',
  'Computer Science & Business Systems',
  'Internet of Things (IoT)',
  'VLSI Design',
  'Electronics & Communication Engineering (ECE)',
  'Electronics & Computer Engineering',
  'Electronics & Instrumentation Engineering (EIE)',
  'Electrical & Electronics Engineering (EEE)',
  'Electrical Engineering',
  'Mechanical Engineering',
  'Civil Engineering',
  'Chemical Engineering',
  'Biomedical Engineering',
  'Biotechnology',
  'Aerospace Engineering',
  'Aeronautical Engineering',
  'Automobile Engineering',
  'Mechatronics Engineering',
  'Robotics & Automation',
  'Industrial Engineering',
  'Manufacturing Engineering',
  'Production Engineering',
  'Environmental Engineering',
  'Mining Engineering',
  'Metallurgical Engineering',
  'Materials Science & Engineering',
  'Petroleum Engineering',
  'Marine Engineering',
  'Naval Architecture',
  'Agricultural Engineering',
  'Food Technology',
  'Textile Technology',
  'Instrumentation & Control Engineering',
  OTHER_OPTION_LABEL,
];

export const ENGINEERING_LEVELS_BY_PROGRAM = {
  'B.E.': [
    'Semester 1',
    'Semester 2',
    'Semester 3',
    'Semester 4',
    'Semester 5',
    'Semester 6',
    'Semester 7',
    'Semester 8',
  ],
  'B.Tech': [
    'Semester 1',
    'Semester 2',
    'Semester 3',
    'Semester 4',
    'Semester 5',
    'Semester 6',
    'Semester 7',
    'Semester 8',
  ],
  'M.E.': [
    'Semester 1',
    'Semester 2',
    'Semester 3',
    'Semester 4',
    '1st Year',
    '2nd Year',
    'Thesis / Research',
  ],
  'M.Tech': [
    'Semester 1',
    'Semester 2',
    'Semester 3',
    'Semester 4',
    '1st Year',
    '2nd Year',
    'Thesis / Research',
  ],
  [OTHER_SHORT_LABEL]: [
    'Semester 1',
    'Semester 2',
    'Semester 3',
    'Semester 4',
    'Semester 5',
    'Semester 6',
    'Semester 7',
    'Semester 8',
    'Semester 9',
    'Semester 10',
    '1st Year',
    '2nd Year',
    '3rd Year',
    '4th Year',
    '5th Year',
    CUSTOM_LEVEL_LABEL,
  ],
};

export const MEDICAL_PROGRAMS = [
  'MBBS',
  'BDS',
  'BAMS',
  'BHMS',
  'BUMS',
  'BPT',
  'B.Sc Nursing',
  'GNM',
  'M.Sc Nursing',
  OTHER_SHORT_LABEL,
];

export const MEDICAL_LEVELS_BY_PROGRAM = {
  MBBS: [
    '1st Professional Year',
    '2nd Professional Year',
    '3rd Professional Year (Part I)',
    '3rd Professional Year (Part II)',
    'Compulsory Rotating Internship (CRMI)',
  ],
  BDS: ['1st Year', '2nd Year', '3rd Year', '4th Year (Final)', 'Compulsory Internship'],
  BAMS: [
    '1st Professional Year',
    '2nd Professional Year',
    '3rd Professional Year',
    'Final Professional Year',
    'Internship',
  ],
  BHMS: [
    '1st Professional Year',
    '2nd Professional Year',
    '3rd Professional Year',
    'Final Professional Year',
    'Internship',
  ],
  BUMS: [
    '1st Professional Year',
    '2nd Professional Year',
    '3rd Professional Year',
    'Final Professional Year',
    'Internship',
  ],
  BPT: ['1st Year', '2nd Year', '3rd Year', '4th Year', 'Clinical Internship'],
  'B.Sc Nursing': [
    '1st Year',
    '2nd Year',
    '3rd Year',
    '4th Year',
    'Semester 1',
    'Semester 2',
    'Semester 3',
    'Semester 4',
    'Semester 5',
    'Semester 6',
    'Semester 7',
    'Semester 8',
  ],
  GNM: ['1st Year', '2nd Year', '3rd Year', 'Internship'],
  'M.Sc Nursing': ['1st Year', '2nd Year'],
  [OTHER_SHORT_LABEL]: [
    '1st Year',
    '2nd Year',
    '3rd Year',
    '4th Year',
    '5th Year',
    'Semester 1',
    'Semester 2',
    'Semester 3',
    'Semester 4',
    'Semester 5',
    'Semester 6',
    'Semester 7',
    'Semester 8',
    'Internship / Residency',
    CUSTOM_LEVEL_LABEL,
  ],
};

export const MSC_NURSING_SPECIALIZATIONS = [
  'Medical-Surgical Nursing',
  'Obstetrics & Gynaecological Nursing',
  'Child Health (Paediatric) Nursing',
  'Mental Health (Psychiatric) Nursing',
  'Community Health Nursing',
  OTHER_OPTION_LABEL,
];

export const OTHER_STUDENT_QUICK_LEVELS = [
  '1st Year',
  '2nd Year',
  '3rd Year',
  '4th Year',
  'Semester 1',
  'Semester 2',
  'Semester 3',
  'Semester 4',
  'Semester 5',
  'Semester 6',
  'Postgraduate',
  'Not Applicable',
];

export const PROFESSION_OPTIONS = [
  'Software / IT Professional',
  'Healthcare / Medical Staff',
  'Teacher / Faculty',
  'Business / Self-Employed',
  'Office / Corporate Employee',
  'Trades / Technician / Driver',
  'Hostel Staff / Warden',
  'Researcher / Fellow',
  'Job Seeker / Exam Prep',
  OTHER_SHORT_LABEL,
];

export function getQualificationOption(qualificationIdOrLabel) {
  const target = String(qualificationIdOrLabel || '').trim();
  if (!target) return null;
  const lower = target.toLowerCase();
  return (
    QUALIFICATION_OPTIONS.find(
      (opt) => opt.id === lower || opt.label.toLowerCase() === lower || opt.shortLabel.toLowerCase() === lower
    ) || null
  );
}

export function isStudentQualification(qualificationIdOrLabel) {
  const opt = getQualificationOption(qualificationIdOrLabel);
  if (!opt) return true;
  return opt.isStudent;
}

export function isValidPhoneNumber(phone) {
  const raw = String(phone || '').trim();
  if (!raw) return false;
  if (!/^[+\d\s()-]+$/.test(raw)) return false;
  const digits = raw.replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 15;
}

export function getPhoneValidationError(phone) {
  const raw = String(phone || '').trim();
  if (!raw) return 'Mobile or WhatsApp number is required.';
  if (!/^[+\d\s()-]+$/.test(raw)) {
    return 'Use only digits, spaces, +, -, or parentheses.';
  }
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 10) {
    return 'Enter at least 10 digits for a valid mobile / WhatsApp number.';
  }
  if (digits.length > 15) {
    return 'Phone number cannot exceed 15 digits.';
  }
  return '';
}

export function getFullNameValidationError(fullName) {
  const raw = String(fullName || '').trim();
  if (!raw) return 'Full name is required.';
  if (raw.length < 2) return 'Enter at least 2 characters for your full name.';
  return '';
}

export function createEmptyOnboardingForm(initialUser = null, googleSession = null) {
  const base = {
    fullName: initialUser?.full_name || googleSession?.name || '',
    phone: initialUser?.phone || '',
    gender: initialUser?.gender || '',
    qualification: '',
    puc: {
      stream: '',
      customStream: '',
      combination: '',
      customCombination: '',
      level: '',
    },
    diploma: {
      program: '',
      customProgram: '',
      branch: '',
      customBranch: '',
      level: '',
      customLevel: '',
    },
    pharmacy: {
      program: '',
      customProgram: '',
      specialization: '',
      customSpecialization: '',
      level: '',
      customLevel: '',
    },
    engineering: {
      program: '',
      customProgram: '',
      branch: '',
      customBranch: '',
      level: '',
      customLevel: '',
    },
    medical: {
      program: '',
      customProgram: '',
      specialization: '',
      customSpecialization: '',
      level: '',
      customLevel: '',
    },
    other: {
      qualificationName: '',
      course: '',
      level: '',
    },
    nonStudent: {
      profession: '',
      customProfession: '',
    },
    institutionName: initialUser?.college || '',
    studentId: initialUser?.student_id || '',
    roomNumber: initialUser?.room_number || '',
  };

  if (!initialUser) return base;

  const qualOpt = getQualificationOption(initialUser.qualification);

  if (qualOpt) {
    base.qualification = qualOpt.id;
    const storedProgram = String(initialUser.program || '').trim();
    const storedBranch = String(initialUser.branch || '').trim();
    const storedStream = String(initialUser.stream || '').trim();
    const storedLevel = String(initialUser.academic_level || initialUser.semester || '').trim();
    const storedProfession = String(initialUser.profession || '').trim();

    if (qualOpt.id === 'puc') {
      if (storedStream) {
        if (PUC_STREAM_OPTIONS.includes(storedStream) && storedStream !== OTHER_SHORT_LABEL) {
          base.puc.stream = storedStream;
        } else {
          base.puc.stream = OTHER_SHORT_LABEL;
          base.puc.customStream = storedStream;
        }
      }
      if (storedBranch) {
        const combos = PUC_COMBINATIONS_BY_STREAM[base.puc.stream] || [];
        if (combos.includes(storedBranch) && storedBranch !== OTHER_OPTION_LABEL) {
          base.puc.combination = storedBranch;
        } else if (combos.length > 0) {
          base.puc.combination = OTHER_OPTION_LABEL;
          base.puc.customCombination = storedBranch;
        } else {
          base.puc.customCombination = storedBranch;
        }
      }
      if (PUC_LEVEL_OPTIONS.includes(storedLevel)) {
        base.puc.level = storedLevel;
      }
    } else if (qualOpt.id === 'diploma') {
      if (storedProgram) {
        if (DIPLOMA_PROGRAMS.includes(storedProgram) && storedProgram !== OTHER_OPTION_LABEL) {
          base.diploma.program = storedProgram;
        } else {
          base.diploma.program = OTHER_OPTION_LABEL;
          base.diploma.customProgram = storedProgram;
        }
      }
      if (storedBranch) {
        if (DIPLOMA_BRANCHES.includes(storedBranch) && storedBranch !== OTHER_OPTION_LABEL) {
          base.diploma.branch = storedBranch;
        } else {
          base.diploma.branch = OTHER_OPTION_LABEL;
          base.diploma.customBranch = storedBranch;
        }
      }
      const allDiplomaLevels = [...DIPLOMA_PRIMARY_LEVELS, ...DIPLOMA_FLEXIBLE_LEVELS];
      if (storedLevel) {
        if (allDiplomaLevels.includes(storedLevel) && storedLevel !== CUSTOM_LEVEL_LABEL) {
          base.diploma.level = storedLevel;
        } else {
          base.diploma.level = CUSTOM_LEVEL_LABEL;
          base.diploma.customLevel = storedLevel;
        }
      }
    } else if (qualOpt.id === 'pharmacy') {
      if (storedProgram) {
        if (PHARMACY_PROGRAMS.includes(storedProgram) && storedProgram !== OTHER_SHORT_LABEL) {
          base.pharmacy.program = storedProgram;
        } else {
          base.pharmacy.program = OTHER_SHORT_LABEL;
          base.pharmacy.customProgram = storedProgram;
        }
      }
      if (storedBranch) {
        if (base.pharmacy.program === 'M.Pharm') {
          if (MPHARM_SPECIALIZATIONS.includes(storedBranch) && storedBranch !== OTHER_OPTION_LABEL) {
            base.pharmacy.specialization = storedBranch;
          } else {
            base.pharmacy.specialization = OTHER_OPTION_LABEL;
            base.pharmacy.customSpecialization = storedBranch;
          }
        } else {
          base.pharmacy.customSpecialization = storedBranch;
        }
      }
      if (storedLevel) {
        const levels = PHARMACY_LEVELS_BY_PROGRAM[base.pharmacy.program] || [];
        if (levels.includes(storedLevel) && storedLevel !== CUSTOM_LEVEL_LABEL) {
          base.pharmacy.level = storedLevel;
        } else if (levels.includes(CUSTOM_LEVEL_LABEL)) {
          base.pharmacy.level = CUSTOM_LEVEL_LABEL;
          base.pharmacy.customLevel = storedLevel;
        } else {
          base.pharmacy.level = storedLevel;
        }
      }
    } else if (qualOpt.id === 'engineering') {
      if (storedProgram) {
        if (ENGINEERING_PROGRAMS.includes(storedProgram) && storedProgram !== OTHER_SHORT_LABEL) {
          base.engineering.program = storedProgram;
        } else {
          base.engineering.program = OTHER_SHORT_LABEL;
          base.engineering.customProgram = storedProgram;
        }
      }
      if (storedBranch) {
        if (ENGINEERING_BRANCHES.includes(storedBranch) && storedBranch !== OTHER_OPTION_LABEL) {
          base.engineering.branch = storedBranch;
        } else {
          base.engineering.branch = OTHER_OPTION_LABEL;
          base.engineering.customBranch = storedBranch;
        }
      }
      if (storedLevel) {
        const levels = ENGINEERING_LEVELS_BY_PROGRAM[base.engineering.program] || [];
        if (levels.includes(storedLevel) && storedLevel !== CUSTOM_LEVEL_LABEL) {
          base.engineering.level = storedLevel;
        } else if (levels.includes(CUSTOM_LEVEL_LABEL)) {
          base.engineering.level = CUSTOM_LEVEL_LABEL;
          base.engineering.customLevel = storedLevel;
        } else {
          base.engineering.level = storedLevel;
        }
      }
    } else if (qualOpt.id === 'medical') {
      if (storedProgram) {
        if (MEDICAL_PROGRAMS.includes(storedProgram) && storedProgram !== OTHER_SHORT_LABEL) {
          base.medical.program = storedProgram;
        } else {
          base.medical.program = OTHER_SHORT_LABEL;
          base.medical.customProgram = storedProgram;
        }
      }
      if (storedBranch) {
        if (base.medical.program === 'M.Sc Nursing') {
          if (MSC_NURSING_SPECIALIZATIONS.includes(storedBranch) && storedBranch !== OTHER_OPTION_LABEL) {
            base.medical.specialization = storedBranch;
          } else {
            base.medical.specialization = OTHER_OPTION_LABEL;
            base.medical.customSpecialization = storedBranch;
          }
        } else {
          base.medical.customSpecialization = storedBranch;
        }
      }
      if (storedLevel) {
        const levels = MEDICAL_LEVELS_BY_PROGRAM[base.medical.program] || [];
        if (levels.includes(storedLevel) && storedLevel !== CUSTOM_LEVEL_LABEL) {
          base.medical.level = storedLevel;
        } else if (levels.includes(CUSTOM_LEVEL_LABEL)) {
          base.medical.level = CUSTOM_LEVEL_LABEL;
          base.medical.customLevel = storedLevel;
        } else {
          base.medical.level = storedLevel;
        }
      }
    } else if (qualOpt.id === 'other') {
      base.other.qualificationName = storedProgram || initialUser.course || '';
      base.other.course = storedBranch;
      base.other.level = storedLevel;
    } else if (qualOpt.id === 'non_student') {
      if (storedProfession) {
        if (PROFESSION_OPTIONS.includes(storedProfession) && storedProfession !== OTHER_SHORT_LABEL) {
          base.nonStudent.profession = storedProfession;
        } else {
          base.nonStudent.profession = OTHER_SHORT_LABEL;
          base.nonStudent.customProfession = storedProfession;
        }
      }
      base.institutionName = '';
    }
    return base;
  }

  // Legacy user fallback (created before structured columns existed)
  const legacyCourse = String(initialUser.course || '').trim();
  const legacySem = String(initialUser.semester || '').trim();
  if (legacyCourse || legacySem) {
    base.qualification = 'other';
    base.other.qualificationName = legacyCourse;
    base.other.level = legacySem;
  }

  return base;
}

/**
 * Resolve validated, cleanly isolated structured fields + legacy compatibility
 * columns (`college`, `course`, `semester`) from the multi-step onboarding state.
 */
export function buildAcademicStorageFields(form) {
  const qualOpt = getQualificationOption(form.qualification);
  const qualificationLabel = qualOpt ? qualOpt.label : '';

  const empty = {
    qualification: qualificationLabel,
    program: '',
    branch: '',
    stream: '',
    academic_level: '',
    profession: '',
    college: '',
    course: '',
    semester: '',
    student_id: '',
    room_number: String(form.roomNumber || '').trim(),
  };

  if (!qualOpt) return empty;

  const cleanInstitution = String(form.institutionName || '').trim();
  const cleanStudentId = String(form.studentId || '').trim();

  if (qualOpt.id === 'non_student') {
    const prof =
      form.nonStudent.profession === OTHER_SHORT_LABEL
        ? String(form.nonStudent.customProfession || '').trim()
        : String(form.nonStudent.profession || '').trim();
    return {
      ...empty,
      qualification: qualOpt.label,
      profession: prof,
      college: '',
      course: '',
      semester: '',
      student_id: '',
    };
  }

  if (qualOpt.id === 'sslc') {
    const level = 'Class 10 / SSLC';
    return {
      ...empty,
      qualification: qualOpt.label,
      program: 'SSLC / SLC',
      academic_level: level,
      college: cleanInstitution,
      course: 'SSLC / SLC',
      semester: level,
      student_id: cleanStudentId,
    };
  }

  if (qualOpt.id === 'puc') {
    const stream =
      form.puc.stream === OTHER_SHORT_LABEL
        ? String(form.puc.customStream || '').trim()
        : String(form.puc.stream || '').trim();
    const combo =
      form.puc.stream === OTHER_SHORT_LABEL
        ? String(form.puc.customCombination || '').trim()
        : form.puc.combination === OTHER_OPTION_LABEL
          ? String(form.puc.customCombination || '').trim()
          : String(form.puc.combination || '').trim();
    const level = String(form.puc.level || '').trim();
    const streamSummary = [stream, combo].filter(Boolean).join(' • ');
    return {
      ...empty,
      qualification: qualOpt.label,
      program: 'PUC',
      stream,
      branch: combo,
      academic_level: level,
      college: cleanInstitution,
      course: streamSummary ? `PUC (${streamSummary})` : 'PUC',
      semester: level,
      student_id: cleanStudentId,
    };
  }

  if (qualOpt.id === 'diploma') {
    const program =
      form.diploma.program === OTHER_OPTION_LABEL
        ? String(form.diploma.customProgram || '').trim()
        : String(form.diploma.program || '').trim();
    const branch =
      form.diploma.branch === OTHER_OPTION_LABEL
        ? String(form.diploma.customBranch || '').trim()
        : String(form.diploma.branch || '').trim();
    const level =
      form.diploma.level === CUSTOM_LEVEL_LABEL
        ? String(form.diploma.customLevel || '').trim()
        : String(form.diploma.level || '').trim();
    const courseParts = [program, branch].filter(Boolean).join(' — ');
    return {
      ...empty,
      qualification: qualOpt.label,
      program,
      branch,
      academic_level: level,
      college: cleanInstitution,
      course: courseParts || 'Diploma',
      semester: level,
      student_id: cleanStudentId,
    };
  }

  if (qualOpt.id === 'pharmacy') {
    const program =
      form.pharmacy.program === OTHER_SHORT_LABEL
        ? String(form.pharmacy.customProgram || '').trim()
        : String(form.pharmacy.program || '').trim();
    const specialization =
      form.pharmacy.program === 'M.Pharm'
        ? form.pharmacy.specialization === OTHER_OPTION_LABEL
          ? String(form.pharmacy.customSpecialization || '').trim()
          : String(form.pharmacy.specialization || '').trim()
        : form.pharmacy.program === OTHER_SHORT_LABEL
          ? String(form.pharmacy.customSpecialization || '').trim()
          : '';
    const level =
      form.pharmacy.level === CUSTOM_LEVEL_LABEL
        ? String(form.pharmacy.customLevel || '').trim()
        : String(form.pharmacy.level || '').trim();
    const courseParts = [program, specialization].filter(Boolean).join(' — ');
    return {
      ...empty,
      qualification: qualOpt.label,
      program,
      branch: specialization,
      academic_level: level,
      college: cleanInstitution,
      course: courseParts || 'Pharmacy',
      semester: level,
      student_id: cleanStudentId,
    };
  }

  if (qualOpt.id === 'engineering') {
    // Preserve exact B.E. vs B.Tech selection — never combine them.
    const program =
      form.engineering.program === OTHER_SHORT_LABEL
        ? String(form.engineering.customProgram || '').trim()
        : String(form.engineering.program || '').trim();
    const branch =
      form.engineering.branch === OTHER_OPTION_LABEL
        ? String(form.engineering.customBranch || '').trim()
        : String(form.engineering.branch || '').trim();
    const level =
      form.engineering.level === CUSTOM_LEVEL_LABEL
        ? String(form.engineering.customLevel || '').trim()
        : String(form.engineering.level || '').trim();
    const courseParts = [program, branch].filter(Boolean).join(' — ');
    return {
      ...empty,
      qualification: qualOpt.label,
      program,
      branch,
      academic_level: level,
      college: cleanInstitution,
      course: courseParts || 'Engineering',
      semester: level,
      student_id: cleanStudentId,
    };
  }

  if (qualOpt.id === 'medical') {
    const program =
      form.medical.program === OTHER_SHORT_LABEL
        ? String(form.medical.customProgram || '').trim()
        : String(form.medical.program || '').trim();
    const specialization =
      form.medical.program === 'M.Sc Nursing'
        ? form.medical.specialization === OTHER_OPTION_LABEL
          ? String(form.medical.customSpecialization || '').trim()
          : String(form.medical.specialization || '').trim()
        : form.medical.program === OTHER_SHORT_LABEL
          ? String(form.medical.customSpecialization || '').trim()
          : '';
    const level =
      form.medical.level === CUSTOM_LEVEL_LABEL
        ? String(form.medical.customLevel || '').trim()
        : String(form.medical.level || '').trim();
    const courseParts = [program, specialization].filter(Boolean).join(' — ');
    return {
      ...empty,
      qualification: qualOpt.label,
      program,
      branch: specialization,
      academic_level: level,
      college: cleanInstitution,
      course: courseParts || 'Medical',
      semester: level,
      student_id: cleanStudentId,
    };
  }

  // Other student qualification
  const qualName = String(form.other.qualificationName || '').trim();
  const branchOrCourse = String(form.other.course || '').trim();
  const level = String(form.other.level || '').trim();
  return {
    ...empty,
    qualification: qualOpt.label,
    program: qualName,
    branch: branchOrCourse,
    academic_level: level,
    college: cleanInstitution,
    course: [qualName, branchOrCourse].filter(Boolean).join(' — ') || 'Other',
    semester: level,
    student_id: cleanStudentId,
  };
}

export function getEducationValidationErrors(form) {
  const qualOpt = getQualificationOption(form.qualification);
  const errors = {};
  if (!qualOpt) {
    errors.qualification = 'Please select a qualification or status.';
    return errors;
  }

  if (qualOpt.id === 'sslc') {
    return errors;
  }

  if (qualOpt.id === 'puc') {
    if (!form.puc.stream) {
      errors.stream = 'Please select your PUC stream.';
    } else if (form.puc.stream === OTHER_SHORT_LABEL && !String(form.puc.customStream || '').trim()) {
      errors.customStream = 'Please enter your stream name.';
    }
    const combos = PUC_COMBINATIONS_BY_STREAM[form.puc.stream] || [];
    if (form.puc.stream === 'Science' || form.puc.stream === 'Commerce') {
      if (!form.puc.combination) {
        errors.combination = 'Please select your subject combination.';
      } else if (
        form.puc.combination === OTHER_OPTION_LABEL &&
        !String(form.puc.customCombination || '').trim()
      ) {
        errors.customCombination = 'Please enter your subject combination.';
      }
    } else if (
      combos.length > 0 &&
      form.puc.combination === OTHER_OPTION_LABEL &&
      !String(form.puc.customCombination || '').trim()
    ) {
      errors.customCombination = 'Please enter your subject combination.';
    }
    if (!form.puc.level) {
      errors.level = 'Please select 1st PUC or 2nd PUC.';
    }
    return errors;
  }

  if (qualOpt.id === 'diploma') {
    if (!form.diploma.program) {
      errors.program = 'Please select your diploma program.';
    } else if (
      form.diploma.program === OTHER_OPTION_LABEL &&
      !String(form.diploma.customProgram || '').trim()
    ) {
      errors.customProgram = 'Please enter your diploma program name.';
    }
    if (!form.diploma.branch) {
      errors.branch = 'Please select your branch or specialization.';
    } else if (
      form.diploma.branch === OTHER_OPTION_LABEL &&
      !String(form.diploma.customBranch || '').trim()
    ) {
      errors.customBranch = 'Please enter your branch or specialization.';
    }
    if (!form.diploma.level) {
      errors.level = 'Please select your current semester or year.';
    } else if (
      form.diploma.level === CUSTOM_LEVEL_LABEL &&
      !String(form.diploma.customLevel || '').trim()
    ) {
      errors.customLevel = 'Please enter your current semester or year.';
    }
    return errors;
  }

  if (qualOpt.id === 'pharmacy') {
    if (!form.pharmacy.program) {
      errors.program = 'Please select your pharmacy program.';
    } else if (
      form.pharmacy.program === OTHER_SHORT_LABEL &&
      !String(form.pharmacy.customProgram || '').trim()
    ) {
      errors.customProgram = 'Please enter your pharmacy program name.';
    }
    if (form.pharmacy.program === 'M.Pharm') {
      if (!form.pharmacy.specialization) {
        errors.specialization = 'Please select your M.Pharm specialization.';
      } else if (
        form.pharmacy.specialization === OTHER_OPTION_LABEL &&
        !String(form.pharmacy.customSpecialization || '').trim()
      ) {
        errors.customSpecialization = 'Please enter your M.Pharm specialization.';
      }
    }
    if (!form.pharmacy.level) {
      errors.level = 'Please select your current year or semester.';
    } else if (
      form.pharmacy.level === CUSTOM_LEVEL_LABEL &&
      !String(form.pharmacy.customLevel || '').trim()
    ) {
      errors.customLevel = 'Please enter your current year or semester.';
    }
    return errors;
  }

  if (qualOpt.id === 'engineering') {
    if (!form.engineering.program) {
      errors.program = 'Please select your engineering program (e.g. B.E. or B.Tech).';
    } else if (
      form.engineering.program === OTHER_SHORT_LABEL &&
      !String(form.engineering.customProgram || '').trim()
    ) {
      errors.customProgram = 'Please enter your engineering program name.';
    }
    if (!form.engineering.branch) {
      errors.branch = 'Please select your engineering branch.';
    } else if (
      form.engineering.branch === OTHER_OPTION_LABEL &&
      !String(form.engineering.customBranch || '').trim()
    ) {
      errors.customBranch = 'Please enter your engineering branch.';
    }
    if (!form.engineering.level) {
      errors.level = 'Please select your current semester or level.';
    } else if (
      form.engineering.level === CUSTOM_LEVEL_LABEL &&
      !String(form.engineering.customLevel || '').trim()
    ) {
      errors.customLevel = 'Please enter your current semester or level.';
    }
    return errors;
  }

  if (qualOpt.id === 'medical') {
    if (!form.medical.program) {
      errors.program = 'Please select your medical program.';
    } else if (
      form.medical.program === OTHER_SHORT_LABEL &&
      !String(form.medical.customProgram || '').trim()
    ) {
      errors.customProgram = 'Please enter your medical program name.';
    }
    if (form.medical.program === 'M.Sc Nursing') {
      if (!form.medical.specialization) {
        errors.specialization = 'Please select your M.Sc Nursing specialization.';
      } else if (
        form.medical.specialization === OTHER_OPTION_LABEL &&
        !String(form.medical.customSpecialization || '').trim()
      ) {
        errors.customSpecialization = 'Please enter your specialization.';
      }
    }
    if (!form.medical.level) {
      errors.level = 'Please select your current professional year, semester, or stage.';
    } else if (
      form.medical.level === CUSTOM_LEVEL_LABEL &&
      !String(form.medical.customLevel || '').trim()
    ) {
      errors.customLevel = 'Please enter your current year or stage.';
    }
    return errors;
  }

  if (qualOpt.id === 'other') {
    if (!String(form.other.qualificationName || '').trim()) {
      errors.qualificationName = 'Please enter your qualification or course name.';
    }
    return errors;
  }

  if (qualOpt.id === 'non_student') {
    if (!form.nonStudent.profession) {
      errors.profession = 'Please select your profession or occupation.';
    } else if (
      form.nonStudent.profession === OTHER_SHORT_LABEL &&
      !String(form.nonStudent.customProfession || '').trim()
    ) {
      errors.customProfession = 'Please enter your profession or occupation details.';
    }
    return errors;
  }

  return errors;
}

/**
 * Format stored gender code into a display label.
 */
export function formatGenderLabel(gender) {
  if (gender === 'male') return 'Male';
  if (gender === 'female') return 'Female';
  return '';
}

/**
 * Format stored room/block input into a readable label (e.g. "22" -> "Room 22").
 */
export function formatRoomLabel(roomNumber) {
  const clean = String(roomNumber || '').trim();
  if (!clean) return '';
  return /\b(room|rm|block|blk|floor|flr|flat|bed|wing)\b/i.test(clean)
    ? clean
    : `Room ${clean}`;
}

/**
 * Check whether a user record represents a non-student / working professional.
 */
export function isNonStudentRecord(user) {
  if (!user) return false;
  return getQualificationOption(user.qualification)?.id === 'non_student';
}

/**
 * Build a concise one-line academic or profession summary from a user record.
 * Works cleanly for both new structured records and legacy records.
 */
export function formatStudentAcademicLine(user) {
  if (!user) return '';
  if (isNonStudentRecord(user)) {
    return ['Working Professional', user.profession].filter(Boolean).join(' • ');
  }
  const hasStructured = Boolean(
    user.qualification || user.program || user.branch || user.stream || user.academic_level
  );
  if (hasStructured) {
    const coursePart =
      user.course ||
      [user.program || user.qualification, [user.stream, user.branch].filter(Boolean).join(' — ')]
        .filter(Boolean)
        .join(' — ');
    const levelPart = user.academic_level || user.semester;
    return [coursePart, levelPart, user.college].filter(Boolean).join(' • ');
  }
  return [user.course, user.semester, user.college].filter(Boolean).join(' • ');
}
