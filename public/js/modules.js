/**
 * Display configuration for each listing module: route, copy, icon, which
 * field powers the filter chips, how cards and table rows are laid out, and
 * the wording of the request form. Field rules come from shared validation.
 */
const R = window.Validation.resources;

export const modules = {
  gigs: {
    route: 'gigs', title: 'Gig Exchange', icon: 'briefcase', addLabel: 'Post a project',
    description: 'Post freelance projects or pitch for paid work from other students.',
    filterField: 'category', chips: R.gigs.fields.find(f => f.name === 'category').options,
    statusFilter: ['Open', 'Completed', 'Archived'],
    price: { field: 'budget', suffix: '' }, tag: x => x.category,
    meta: x => [['mapPin', x.location], ['user', x.owner_name]],
    columns: [['title', 'Project'], ['category', 'Category'], ['budget', 'Budget', 'money'], ['location', 'Location'], ['status', 'Status', 'status'], ['owner_name', 'Posted by']],
    request: { label: 'Send proposal', title: 'Send a proposal', message: 'Why are you a good fit?', messagePlaceholder: 'Relevant experience, how you would approach it, timeline…', detail: 'Your quote (₹)', detailType: 'number' }
  },
  products: {
    route: 'bazaar', title: 'Campus Bazaar', icon: 'bag', addLabel: 'List an item',
    description: 'Buy and sell books, electronics and essentials within your campus community.',
    filterField: 'category', chips: R.products.fields.find(f => f.name === 'category').options,
    statusFilter: ['Available', 'Sold', 'Archived'],
    price: { field: 'price', suffix: '' }, tag: x => x.category,
    meta: x => [['star', x.condition], ['mapPin', x.city], ['user', x.owner_name]],
    columns: [['title', 'Item'], ['category', 'Category'], ['price', 'Price', 'money'], ['condition', 'Condition'], ['city', 'City'], ['status', 'Status', 'status']],
    request: { label: 'Contact seller', title: 'Message the seller', message: 'Your message', messagePlaceholder: 'Is it still available? When can I pick it up?', detail: 'Your offer (₹)', detailType: 'number' }
  },
  tutors: {
    route: 'tutors', title: 'Tutor Exchange', icon: 'graduation', addLabel: 'Offer tutoring',
    description: 'Find a tutor, or earn by teaching what you are good at.',
    filterField: 'level', chips: R.tutors.fields.find(f => f.name === 'level').options,
    price: { field: 'rate', suffix: '/hr' }, tag: x => x.subject, titleField: 'name',
    meta: x => [['layers', x.level], ['device', x.mode], ['clock', x.availability]],
    columns: [['name', 'Tutor'], ['subject', 'Subject'], ['level', 'Level'], ['rate', 'Rate / hr', 'money'], ['mode', 'Mode'], ['availability', 'Availability']],
    request: { label: 'Book a session', title: 'Request a tutoring session', message: 'What would you like to learn?', messagePlaceholder: 'Topics, your current level, goals…', detail: 'Preferred date & time', detailType: 'text' }
  },
  opportunities: {
    route: 'opportunities', title: 'Opportunity Radar', icon: 'radar', addLabel: 'Submit opportunity',
    description: 'Internships, fellowships and research roles, reviewed by admins before they go live.',
    filterField: 'type', chips: R.opportunities.fields.find(f => f.name === 'type').options,
    price: { field: 'stipend', suffix: '/mo' }, tag: x => x.type, deadline: true,
    meta: x => [['briefcase', x.organization], ['mapPin', x.location]],
    columns: [['title', 'Role'], ['organization', 'Organisation'], ['type', 'Type'], ['stipend', 'Stipend', 'money'], ['deadline', 'Deadline', 'date'], ['status', 'Status', 'status']],
    request: { label: 'Apply', title: 'Apply for this role', message: 'Cover note', messagePlaceholder: 'A short note on why you are applying…', detail: 'Portfolio / resume link', detailType: 'text' }
  },
  competitions: {
    route: 'competitions', title: 'Competition Arena', icon: 'trophy', addLabel: 'Submit competition',
    description: 'Hackathons, case studies and challenges with prizes and recognition.',
    filterField: 'category', chips: R.competitions.fields.find(f => f.name === 'category').options,
    price: { field: 'prize', suffix: '' }, tag: x => x.category, deadline: true,
    meta: x => [['flag', x.organizer], ['device', x.mode]],
    columns: [['title', 'Competition'], ['organizer', 'Organiser'], ['category', 'Category'], ['prize', 'Prize', 'money'], ['deadline', 'Deadline', 'date'], ['status', 'Status', 'status']],
    request: { label: 'Register interest', title: 'Register your interest', message: 'Tell the organiser about you', messagePlaceholder: 'Your team, skills and why you want to compete…', detail: 'Team name', detailType: 'text' }
  },
  startups: {
    route: 'startups', title: 'Startup Central', icon: 'rocket', addLabel: 'Add your startup',
    description: 'Meet student founders, join early teams and find collaborators.',
    filterField: 'stage', chips: R.startups.fields.find(f => f.name === 'stage').options,
    price: null, tag: x => x.category, titleField: 'name',
    meta: x => [['layers', x.stage], ['user', x.founder], ['users', `Looking for: ${x.lookingFor}`]],
    columns: [['name', 'Startup'], ['category', 'Category'], ['stage', 'Stage'], ['founder', 'Founder'], ['lookingFor', 'Looking for']],
    request: { label: 'Join the team', title: 'Ask to join', message: 'What would you bring?', messagePlaceholder: 'Your skills, availability and interest in the idea…', detail: 'Role you want', detailType: 'text' }
  }
};

export const routeToKind = Object.fromEntries(Object.entries(modules).map(([kind, m]) => [m.route, kind]));
export const kindLabel = {
  gigs: 'Gig', products: 'Bazaar item', tutors: 'Tutor', opportunities: 'Opportunity',
  competitions: 'Competition', startups: 'Startup', posts: 'Post', transactions: 'Transaction'
};
export const kindIcon = { gigs: 'briefcase', products: 'bag', tutors: 'graduation', opportunities: 'radar', competitions: 'trophy', startups: 'rocket', posts: 'message', transactions: 'wallet' };
export const kindRoute = { gigs: 'gigs', products: 'bazaar', tutors: 'tutors', opportunities: 'opportunities', competitions: 'competitions', startups: 'startups', posts: 'commons', transactions: 'money' };
