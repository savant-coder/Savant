/**
 * Shared validation rules for Savant.
 *
 * This single file is loaded by BOTH the browser (as a classic <script>) and the
 * Node server (via require). The browser uses it to give instant feedback while
 * the user types; the server runs the exact same rules again before touching the
 * database, so a user who disables JavaScript or calls the API directly still
 * cannot store invalid data.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Validation = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const NAME_RE = /^[\p{L}][\p{L} .'-]*$/u;

  /* ------------------------------------------------------------------ *
   * Resource definitions: one entry per database-backed module.
   * Each field describes how it is rendered (label, type, options) and
   * how it is validated (required, min/max, length, date rules).
   * ------------------------------------------------------------------ */
  const resources = {
    gigs: {
      table: 'gigs', singular: 'project', ownerField: 'owner_id', priceField: 'budget', titleField: 'title',
      requestTable: 'proposals',
      fields: [
        { name: 'title', label: 'Project title', type: 'text', required: true, minLength: 4, maxLength: 120, placeholder: 'e.g. Build a portfolio website' },
        { name: 'category', label: 'Category', type: 'select', required: true, options: ['Coding', 'Design', 'Writing', 'Video', 'Marketing', 'Other'] },
        { name: 'budget', label: 'Budget (₹)', type: 'number', required: true, min: 100, max: 1000000 },
        { name: 'location', label: 'Location', type: 'text', required: true, minLength: 2, maxLength: 80, default: 'Remote' },
        { name: 'description', label: 'Description', type: 'textarea', required: true, minLength: 20, maxLength: 2000, placeholder: 'What needs to be done, by when, and what skills are needed?' },
        { name: 'status', label: 'Status', type: 'select', options: ['Open', 'In progress', 'Completed', 'Archived'], editOnly: true, default: 'Open' },
        { name: 'requiredSkills', column: 'required_skills', label: 'Skills you are looking for', type: 'text', maxLength: 200, placeholder: 'e.g. Figma, React, Copywriting (comma separated)' },
        { name: 'requiresResume', column: 'requires_resume', label: 'Applicants must attach a CV', type: 'checkbox' }
      ]
    },
    products: {
      table: 'products', singular: 'product', ownerField: 'owner_id', priceField: 'price', titleField: 'title',
      requestTable: 'enquiries',
      fields: [
        { name: 'title', label: 'Product title', type: 'text', required: true, minLength: 3, maxLength: 120, placeholder: 'e.g. Engineering Mathematics textbook' },
        { name: 'category', label: 'Category', type: 'select', required: true, options: ['Books', 'Electronics', 'Furniture', 'Clothing', 'Stationery', 'Other'] },
        { name: 'price', label: 'Price (₹)', type: 'number', required: true, min: 1, max: 500000 },
        { name: 'city', label: 'City', type: 'text', required: true, minLength: 2, maxLength: 60 },
        { name: 'condition', label: 'Condition', type: 'select', required: true, options: ['New', 'Like new', 'Good', 'Fair'] },
        { name: 'description', label: 'Description', type: 'textarea', required: true, minLength: 10, maxLength: 2000 },
        { name: 'status', label: 'Status', type: 'select', options: ['Available', 'Sold', 'Archived'], editOnly: true, default: 'Available' }
      ]
    },
    tutors: {
      table: 'tutors', singular: 'tutor profile', ownerField: 'owner_id', priceField: 'rate', titleField: 'name',
      requestTable: 'tutoring_requests',
      fields: [
        { name: 'name', label: 'Tutor name', type: 'text', required: true, minLength: 2, maxLength: 80, pattern: 'name' },
        { name: 'subject', label: 'Subject', type: 'text', required: true, minLength: 2, maxLength: 80, placeholder: 'e.g. Data Structures' },
        { name: 'level', label: 'Level', type: 'select', required: true, options: ['School', 'College', 'Competitive exams'] },
        { name: 'rate', label: 'Hourly rate (₹)', type: 'number', required: true, min: 50, max: 20000 },
        { name: 'mode', label: 'Mode', type: 'select', required: true, options: ['Online', 'In-person', 'Hybrid'] },
        { name: 'availability', label: 'Availability', type: 'text', required: true, minLength: 3, maxLength: 120, placeholder: 'e.g. Weekday evenings, 6–9 pm' }
      ]
    },
    opportunities: {
      table: 'opportunities', singular: 'opportunity', ownerField: 'owner_id', priceField: 'stipend', titleField: 'title',
      requestTable: 'proposals', moderated: true,
      fields: [
        { name: 'title', label: 'Role title', type: 'text', required: true, minLength: 3, maxLength: 120 },
        { name: 'organization', label: 'Organisation', type: 'text', required: true, minLength: 2, maxLength: 120 },
        { name: 'type', label: 'Type', type: 'select', required: true, options: ['Internship', 'Part-time', 'Research', 'Fellowship'] },
        { name: 'location', label: 'Location', type: 'text', required: true, minLength: 2, maxLength: 80 },
        { name: 'stipend', label: 'Monthly stipend (₹)', type: 'number', required: true, min: 1, max: 1000000 },
        { name: 'deadline', label: 'Application deadline', type: 'date', required: true, notPast: true },
        { name: 'description', label: 'Description', type: 'textarea', required: true, minLength: 20, maxLength: 2000 },
        { name: 'requiredSkills', column: 'required_skills', label: 'Skills you are looking for', type: 'text', maxLength: 200, placeholder: 'e.g. Figma, React, Copywriting (comma separated)' },
        { name: 'requiresResume', column: 'requires_resume', label: 'Applicants must attach a CV', type: 'checkbox' }
      ]
    },
    competitions: {
      table: 'competitions', singular: 'competition', ownerField: 'owner_id', priceField: 'prize', titleField: 'title',
      requestTable: 'tutoring_requests', moderated: true,
      fields: [
        { name: 'title', label: 'Competition title', type: 'text', required: true, minLength: 3, maxLength: 120 },
        { name: 'organizer', label: 'Organiser', type: 'text', required: true, minLength: 2, maxLength: 120 },
        { name: 'category', label: 'Category', type: 'select', required: true, options: ['Hackathon', 'Case study', 'Design', 'Coding', 'Quiz', 'Other'] },
        { name: 'prize', label: 'Prize pool (₹)', type: 'number', required: true, min: 1, max: 100000000 },
        { name: 'deadline', label: 'Registration deadline', type: 'date', required: true, notPast: true },
        { name: 'mode', label: 'Mode', type: 'select', required: true, options: ['Online', 'Hybrid', 'In-person'] },
        { name: 'description', label: 'Description', type: 'textarea', required: true, minLength: 20, maxLength: 2000 }
      ]
    },
    startups: {
      table: 'startups', singular: 'startup', ownerField: 'owner_id', priceField: 'members', titleField: 'name',
      requestTable: 'enquiries',
      fields: [
        { name: 'name', label: 'Startup name', type: 'text', required: true, minLength: 2, maxLength: 80 },
        { name: 'founder', label: 'Founder', type: 'text', required: true, minLength: 2, maxLength: 80, pattern: 'name' },
        { name: 'category', label: 'Category', type: 'select', required: true, options: ['EdTech', 'FinTech', 'HealthTech', 'Social impact', 'Consumer', 'SaaS', 'Other'] },
        { name: 'stage', label: 'Stage', type: 'select', required: true, options: ['Idea', 'Prototype', 'Early revenue', 'Scaling'] },
        { name: 'description', label: 'Description', type: 'textarea', required: true, minLength: 20, maxLength: 2000 },
        { name: 'lookingFor', column: 'looking_for', label: 'Looking for', type: 'text', required: true, minLength: 3, maxLength: 160, placeholder: 'e.g. Designer, mentor, co-founder' },
        { name: 'requiredSkills', column: 'required_skills', label: 'Skills you are looking for', type: 'text', maxLength: 200, placeholder: 'e.g. Figma, React, Copywriting (comma separated)' },
        { name: 'requiresResume', column: 'requires_resume', label: 'Applicants must attach a CV', type: 'checkbox' }
      ]
    },
    posts: {
      table: 'posts', singular: 'post', ownerField: 'owner_id', priceField: null, titleField: 'title',
      fields: [
        { name: 'title', label: 'Post title', type: 'text', required: true, minLength: 5, maxLength: 160 },
        { name: 'community', label: 'Community', type: 'select', required: true, options: ['Career Launchpad', 'Study Hall', 'Tech Talk', 'Student Life', 'Money Matters'] },
        { name: 'body', label: 'What would you like to discuss?', type: 'textarea', required: true, minLength: 10, maxLength: 4000 }
      ]
    },
    transactions: {
      table: 'transactions', singular: 'transaction', ownerField: 'owner_id', priceField: 'amount', titleField: 'category', private: true,
      fields: [
        { name: 'type', label: 'Type', type: 'select', required: true, options: ['income', 'expense'], optionLabels: { income: 'Income', expense: 'Expense' } },
        { name: 'category', label: 'Category', type: 'text', required: true, minLength: 2, maxLength: 40, list: ['Freelancing', 'Tutoring', 'Stipend', 'Pocket money', 'Sales', 'Food', 'Transport', 'Rent', 'Books', 'Entertainment', 'Subscriptions', 'Other'] },
        { name: 'amount', label: 'Amount (₹)', type: 'number', required: true, min: 1, max: 10000000 },
        { name: 'date', label: 'Date', type: 'date', required: true, notFuture: true },
        { name: 'note', label: 'Note', type: 'text', maxLength: 200, placeholder: 'Optional' }
      ]
    }
  };

  /* ------------------------------------------------------------------ *
   * Account forms (register, login, profile, password).
   * ------------------------------------------------------------------ */
  const forms = {
    register: [
      { name: 'name', label: 'Full name', type: 'text', required: true, minLength: 2, maxLength: 60, pattern: 'name', autocomplete: 'name' },
      { name: 'email', label: 'Email', type: 'email', required: true, maxLength: 120, autocomplete: 'email' },
      { name: 'college', label: 'College', type: 'text', required: true, minLength: 2, maxLength: 120 },
      { name: 'city', label: 'City', type: 'text', maxLength: 60 },
      { name: 'course', label: 'Course', type: 'text', required: true, minLength: 2, maxLength: 80, placeholder: 'B.Tech, BBA, BA…' },
      { name: 'password', label: 'Password', type: 'password', required: true, strong: true, autocomplete: 'new-password' },
      { name: 'confirmPassword', label: 'Confirm password', type: 'password', required: true, matches: 'password', autocomplete: 'new-password' }
    ],
    login: [
      { name: 'email', label: 'Email', type: 'email', required: true, maxLength: 120, autocomplete: 'email' },
      { name: 'password', label: 'Password', type: 'password', required: true, maxLength: 128, autocomplete: 'current-password' }
    ],
    profile: [
      { name: 'name', label: 'Full name', type: 'text', required: true, minLength: 2, maxLength: 60, pattern: 'name' },
      { name: 'college', label: 'College', type: 'text', required: true, minLength: 2, maxLength: 120 },
      { name: 'course', label: 'Course / degree', type: 'text', required: true, minLength: 2, maxLength: 80 },
      { name: 'city', label: 'City', type: 'text', maxLength: 60 },
      { name: 'headline', label: 'Headline', type: 'text', maxLength: 120, placeholder: 'e.g. Second-year CSE · frontend and UI design' },
      { name: 'skills', label: 'Skills (comma separated)', type: 'text', maxLength: 300, placeholder: 'SQL, Figma, Python' },
      { name: 'links', label: 'Links (portfolio, GitHub, LinkedIn)', type: 'text', maxLength: 400, placeholder: 'One or more URLs separated by spaces' },
      { name: 'bio', label: 'Bio', type: 'textarea', maxLength: 600, placeholder: 'Two or three lines about what you do and what you are looking for.' }
    ],
    resetPassword: [
      { name: 'password', label: 'New password', type: 'password', required: true, strong: true, autocomplete: 'new-password' },
      { name: 'confirmPassword', label: 'Confirm new password', type: 'password', required: true, matches: 'password', autocomplete: 'new-password' }
    ],
    changePassword: [
      { name: 'currentPassword', label: 'Current password', type: 'password', required: true, autocomplete: 'current-password' },
      { name: 'password', label: 'New password', type: 'password', required: true, strong: true, autocomplete: 'new-password' },
      { name: 'confirmPassword', label: 'Confirm new password', type: 'password', required: true, matches: 'password', autocomplete: 'new-password' }
    ],
    request: [
      { name: 'message', label: 'Message', type: 'textarea', required: true, minLength: 10, maxLength: 1000 },
      { name: 'detail', label: 'Detail', type: 'text', required: true, minLength: 1, maxLength: 120 }
    ],
    comment: [
      { name: 'body', label: 'Comment', type: 'textarea', required: true, minLength: 2, maxLength: 1000 }
    ],
    entry: [
      { name: 'title', label: 'Title', type: 'text', required: true, minLength: 2, maxLength: 120 },
      { name: 'org', label: 'Organisation', type: 'text', maxLength: 120 },
      { name: 'field', label: 'Field', type: 'text', maxLength: 120 },
      { name: 'startDate', label: 'Start', type: 'text', maxLength: 7, placeholder: 'YYYY-MM', monthDate: true },
      { name: 'endDate', label: 'End', type: 'text', maxLength: 7, placeholder: 'YYYY-MM or blank', monthDate: true },
      { name: 'grade', label: 'Grade / score', type: 'text', maxLength: 40 },
      { name: 'url', label: 'Link', type: 'text', maxLength: 300, placeholder: 'https://', url: true },
      { name: 'description', label: 'Description', type: 'textarea', maxLength: 600 }
    ],
    review: [
      { name: 'rating', label: 'Rating', type: 'number', required: true, min: 1, max: 5 },
      { name: 'comment', label: 'Feedback', type: 'textarea', maxLength: 600, placeholder: 'What went well? Anything they could do better?' }
    ],
    message: [
      { name: 'body', label: 'Message', type: 'textarea', required: true, minLength: 1, maxLength: 2000 }
    ]
  };

  /** Password rules, also used by the strength meter in the browser. */
  const passwordChecks = [
    { id: 'length', label: 'At least 8 characters', test: v => v.length >= 8 },
    { id: 'upper', label: 'An uppercase letter', test: v => /[A-Z]/.test(v) },
    { id: 'lower', label: 'A lowercase letter', test: v => /[a-z]/.test(v) },
    { id: 'number', label: 'A number', test: v => /\d/.test(v) },
    { id: 'symbol', label: 'A symbol (!@#…)', test: v => /[^A-Za-z0-9]/.test(v) }
  ];

  function passwordStrength(value) {
    const v = String(value || '');
    const passed = passwordChecks.filter(c => c.test(v)).length + (v.length >= 12 ? 1 : 0);
    const score = Math.min(4, Math.floor(passed * 4 / 6));
    return { score, label: ['Very weak', 'Weak', 'Fair', 'Good', 'Strong'][score], checks: passwordChecks.map(c => ({ id: c.id, label: c.label, ok: c.test(v) })) };
  }

  const todayISO = () => {
    const d = new Date();
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  };

  /**
   * Validate one field value. Returns an error message, or '' when valid.
   * `all` holds the whole form so rules such as "matches" can compare fields.
   */
  /** Return true only when an ISO date is a real calendar date (not just parseable). */
  function isValidISODate(value) {
    if (typeof value !== 'string' || !/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) return false;
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  }

  function validateField(field, raw, all = {}, mode = 'create') {
    const value = typeof raw === 'string' ? raw.trim() : raw;
    const empty = value === undefined || value === null || value === '';
    if (field.editOnly && mode === 'create') return '';
    if (field.type === 'checkbox') return '';
    if (empty) return field.required ? `${field.label} is required.` : '';

    switch (field.type) {
      case 'email':
        if (!EMAIL_RE.test(value)) return 'Enter a valid email address.';
        break;
      case 'number': {
        const n = Number(value);
        if (!Number.isFinite(n)) return `${field.label} must be a number.`;
        if (field.min !== undefined && n < field.min) return `${field.label} must be at least ${field.min.toLocaleString('en-IN')}.`;
        if (field.max !== undefined && n > field.max) return `${field.label} must be at most ${field.max.toLocaleString('en-IN')}.`;
        break;
      }
      case 'date': {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) return 'Choose a valid date.';
        if (field.notPast && mode === 'create' && value < todayISO()) return `${field.label} cannot be in the past.`;
        if (field.notFuture && value > todayISO()) return `${field.label} cannot be in the future.`;
        break;
      }
      case 'select':
        if (field.options && !field.options.includes(value) && !(mode === 'edit' && all.__original && all.__original[field.name] === value)) {
          return `Choose a valid ${field.label.toLowerCase()}.`;
        }
        break;
      default:
        break;
    }
    if (typeof value === 'string') {
      if (field.minLength && value.length < field.minLength) return `${field.label} must be at least ${field.minLength} characters.`;
      if (field.maxLength && value.length > field.maxLength) return `${field.label} must be at most ${field.maxLength} characters.`;
      if (field.pattern === 'name' && !NAME_RE.test(value)) return `${field.label} can only contain letters, spaces, dots, apostrophes and hyphens.`;
      if (field.monthDate && !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return `${field.label} must look like 2024-07.`;
      if (field.url && !/^https?:\/\/[^\s]+\.[^\s]+$/i.test(value)) return `${field.label} must be a full link starting with https://`;
    }
    if (field.strong) {
      const failed = passwordChecks.find(c => !c.test(String(raw)));
      if (failed) return `Password needs ${failed.label.toLowerCase()}.`;
      if (String(raw).length > 128) return 'Password must be at most 128 characters.';
    }
    if (field.matches && raw !== all[field.matches]) return 'Passwords do not match.';
    return '';
  }

  /**
   * Validate a whole form. Returns { ok, errors, values } where `values`
   * contains trimmed strings and real numbers, ready to be stored.
   */
  function validateForm(fields, data = {}, mode = 'create') {
    const errors = {};
    const values = {};
    for (const field of fields) {
      if (field.editOnly && mode === 'create') continue;
      const error = validateField(field, data[field.name], data, mode);
      if (error) errors[field.name] = error;
      let v = data[field.name];
      if (field.type === 'checkbox') { values[field.name] = v === true || v === 'true' || v === 'on'; continue; }
      if (typeof v === 'string' && field.type !== 'password') v = v.trim();
      if (field.type === 'number' && v !== '' && v !== undefined) v = Number(v);
      if ((v === undefined || v === '') && !field.required) v = field.default !== undefined ? field.default : '';
      values[field.name] = v;
    }
    return { ok: Object.keys(errors).length === 0, errors, values };
  }

  return { resources, forms, validateField, validateForm, passwordStrength, passwordChecks, EMAIL_RE, todayISO, isValidISODate };
});
