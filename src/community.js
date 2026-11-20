/**
 * The Savant student community: 40 students from colleges across India, each
 * with realistic activity (listings, applications in every state, chats,
 * completed jobs with two-way reviews, forum posts, votes, comments and
 * friendships).
 *
 * They are ordinary accounts. ensureCommunity() adds them once, when the
 * server starts, and never again: if they already exist nothing happens, and
 * nothing is ever deleted. Set SEED_COMMUNITY=false to turn this off.
 *
 * Their email addresses use the reserved, undeliverable domain savant.example
 * (RFC 2606), so Savant can never send mail to a real stranger. Other students
 * never see these addresses. Every account's password is Savant@2026.
 */

/* Small seeded random number generator, so the demo is the same on every run. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PEOPLE = [
  ['Ananya', 'Iyer'], ['Rohan', 'Kulkarni'], ['Ishita', 'Banerjee'], ['Arjun', 'Nair'], ['Meera', 'Pillai'],
  ['Vihaan', 'Malhotra'], ['Saanvi', 'Reddy'], ['Aditya', 'Chatterjee'], ['Kavya', 'Menon'], ['Siddharth', 'Joshi'],
  ['Priya', 'Venkatesh'], ['Rahul', 'Deshpande'], ['Tanvi', 'Agarwal'], ['Nikhil', 'Bhat'], ['Riya', 'Kapoor'],
  ['Aryan', 'Saxena'], ['Sneha', 'Patil'], ['Harsh', 'Vardhan'], ['Pooja', 'Hegde'], ['Yash', 'Thakur'],
  ['Neha', 'Gupta'], ['Karthik', 'Subramanian'], ['Aisha', 'Khan'], ['Dev', 'Choudhary'], ['Lakshmi', 'Narayanan'],
  ['Manav', 'Shah'], ['Zoya', 'Siddiqui'], ['Pranav', 'Rao'], ['Simran', 'Kaur'], ['Varun', 'Mishra'],
  ['Shreya', 'Das'], ['Omkar', 'Jadhav'], ['Fatima', 'Sheikh'], ['Gaurav', 'Pandey'], ['Nandini', 'Krishnan'],
  ['Kunal', 'Bose'], ['Divya', 'Rathore'], ['Abhinav', 'Tiwari'], ['Mehak', 'Arora'], ['Tenzin', 'Dorjee']
];

const CAMPUSES = [
  ['IIT Delhi', 'Delhi'], ['IIT Madras', 'Chennai'], ['NIT Trichy', 'Tiruchirappalli'], ['BITS Pilani, Hyderabad', 'Hyderabad'],
  ['Delhi University', 'Delhi'], ['Jadavpur University', 'Kolkata'], ['VIT Vellore', 'Vellore'], ['Christ University', 'Bengaluru'],
  ['Manipal Institute of Technology', 'Manipal'], ['St. Xavier\'s College', 'Mumbai'], ['COEP Technological University', 'Pune'],
  ['Anna University', 'Chennai'], ['IIIT Hyderabad', 'Hyderabad'], ['Ashoka University', 'Sonipat'], ['Symbiosis', 'Pune'],
  ['Presidency University', 'Kolkata'], ['NIFT', 'Delhi'], ['IIM Ahmedabad', 'Ahmedabad'], ['Jamia Millia Islamia', 'Delhi'], ['IISc', 'Bengaluru']
];

/** [course, headline, skills, what they post] */
const PROFILES = [
  ['B.Tech CSE', 'Backend developer and hackathon regular', 'Node.js, PostgreSQL, Docker', 'coding'],
  ['B.Des Communication Design', 'Brand and poster designer', 'Figma, Illustrator, Typography', 'design'],
  ['BA English', 'Writer, editor and content strategist', 'Copywriting, Editing, SEO', 'writing'],
  ['B.Tech ECE', 'Embedded systems and robotics', 'Arduino, C, PCB design', 'coding'],
  ['BMS', 'Marketing and growth for student brands', 'Instagram, Canva, Analytics', 'marketing'],
  ['B.Sc Mathematics', 'Maths tutor for JEE and boards', 'Calculus, Algebra, Teaching', 'tutor'],
  ['B.Com', 'Finance club lead, Excel wizard', 'Excel, Accounting, Tally', 'tutor'],
  ['BFA Film', 'Video editor and motion designer', 'Premiere Pro, After Effects, DaVinci', 'video'],
  ['B.Tech IT', 'Frontend developer who cares about UX', 'React, CSS, Accessibility', 'coding'],
  ['MBA', 'Product and strategy, ex-startup intern', 'Product, Strategy, SQL', 'marketing'],
  ['B.Sc Physics', 'Physics tutor and science communicator', 'Physics, LaTeX, Teaching', 'tutor'],
  ['BA Economics', 'Data and policy nerd', 'Python, Stata, Research', 'writing'],
  ['B.Arch', 'Architecture student, 3D renders on the side', 'SketchUp, Blender, Rhino', 'design'],
  ['B.Tech Mechanical', 'CAD and prototyping', 'SolidWorks, 3D printing, CAD', 'coding']
];

const GIGS = {
  coding: [['Fix bugs in our club website', 'Coding', 3000, 'The events page breaks on mobile and the contact form stopped sending. Small React site, repo access provided.'],
    ['Build a simple attendance app for our NGO', 'Coding', 9000, 'Volunteers should be able to mark attendance on their phones. Any stack is fine, needs a basic admin view.'],
    ['Scrape and clean placement data into a sheet', 'Coding', 2500, 'Collect last three years of public placement stats from five college sites into one tidy spreadsheet.']],
  design: [['Logo for a campus coffee cart', 'Design', 3500, 'Friendly logo plus a menu board design. We like warm colours and hand-drawn type.'],
    ['Poster series for a TEDx event', 'Design', 5000, 'Six posters and matching social media banners for our TEDx college event in March.']],
  writing: [['Proofread a 40-page research report', 'Writing', 2000, 'Economics term paper, needs grammar fixes and consistent citations (APA). Deadline in five days.'],
    ['Write blog posts for a study-abroad startup', 'Writing', 4500, 'Four 800-word posts on applying for master\'s programmes in Germany. Research links provided.']],
  marketing: [['Run Instagram for our fest for 3 weeks', 'Marketing', 6000, 'Daily stories, 10 posts and two reels before the fest. Brand kit ready.'],
    ['Survey 100 students for a market study', 'Marketing', 3000, 'Help us run a short survey across your campus and summarise the results.']],
  video: [['Edit our hackathon aftermovie', 'Video', 4000, 'About 2 hours of footage into a 2-minute aftermovie with music and captions.'],
    ['Subtitles for 10 lecture videos', 'Video', 2500, 'Add English subtitles to recorded lectures, each about 20 minutes long.']]
};

const PRODUCTS = [
  ['Casio fx-991EX scientific calculator', 'Electronics', 900, 'Like new', 'Used for one semester, works perfectly. Cover included.'],
  ['Engineering Drawing kit with drafter', 'Stationery', 600, 'Good', 'Full kit including mini drafter, set squares and compass.'],
  ['Cycle (Hero Sprint, 21 gears)', 'Other', 4500, 'Good', 'Serviced last month, new brake pads. Lock included.'],
  ['RD Sharma Class 12 (both volumes)', 'Books', 500, 'Good', 'Some highlighting in the calculus chapters, otherwise clean.'],
  ['Study lamp with USB charging', 'Electronics', 450, 'Like new', 'Three brightness levels, warm and cool light.'],
  ['Hostel mattress (single, 4 inch)', 'Furniture', 1200, 'Fair', 'Clean, one year old. Pick-up only.'],
  ['Lab coat and safety goggles', 'Clothing', 300, 'Good', 'Size M, washed. Perfect for first-year chemistry labs.'],
  ['Mini fridge (45 L)', 'Electronics', 5500, 'Good', 'Works great for hostel rooms, very quiet.'],
  ['GRE prep books (Manhattan set)', 'Books', 1800, 'Like new', 'Complete set of strategy guides, no writing inside.'],
  ['Formal blazer (navy, size 40)', 'Clothing', 1500, 'Like new', 'Worn twice for placement interviews.'],
  ['Ergonomic office chair', 'Furniture', 3200, 'Good', 'Adjustable height and armrests, a big upgrade from hostel chairs.'],
  ['Graphics tablet (Wacom One)', 'Electronics', 3500, 'Good', 'Pen included, ideal for digital art and annotating notes.']
];

const TUTOR_SUBJECTS = {
  tutor: [['Mathematics (JEE Main)', 'Competitive exams', 500], ['Class 12 Physics', 'School', 400], ['Accountancy and Excel', 'College', 350], ['Statistics for beginners', 'College', 450]],
  coding: [['Python for absolute beginners', 'College', 400], ['Web development (HTML, CSS, JS)', 'College', 500]],
  design: [['Figma and UI basics', 'College', 450]],
  writing: [['IELTS writing and speaking', 'Competitive exams', 600]]
};

const STARTUPS = [
  ['CanteenQ', 'Consumer', 'Prototype', 'Pre-order canteen food so you skip the lunch rush.', 'Flutter developer, campus ambassadors'],
  ['LabMate', 'EdTech', 'Idea', 'Shared booking for lab equipment across departments.', 'Backend developer'],
  ['RentRack', 'Consumer', 'Early revenue', 'Rent textbooks and calculators for a semester instead of buying.', 'Operations lead, marketing intern'],
  ['GreenRide', 'Social impact', 'Prototype', 'Carpooling for students commuting to the same campus.', 'Product designer'],
  ['PaisaPal', 'FinTech', 'Idea', 'Split hostel bills and track shared expenses automatically.', 'Co-founder (tech)']
];

const OPPORTUNITIES = [
  ['Data Analyst Intern', 'Swiggy', 'Internship', 'Bengaluru', 25000, 'Analyse delivery data and build dashboards with the analytics team. 2 months.'],
  ['UX Research Intern', 'Zomato', 'Internship', 'Gurugram', 20000, 'Run user interviews and usability tests for new features.'],
  ['Summer Research Fellowship', 'IISc Bengaluru', 'Fellowship', 'Bengaluru', 12000, 'Eight-week research project with a faculty mentor in science or engineering.'],
  ['Part-time Content Writer', 'Unacademy', 'Part-time', 'Remote', 10000, 'Write explainer articles for exam prep, about 10 hours a week.'],
  ['Machine Learning Intern', 'Sarvam AI', 'Internship', 'Bengaluru', 40000, 'Work on data pipelines for Indian language models.'],
  ['Policy Research Assistant', 'PRS Legislative Research', 'Research', 'Delhi', 15000, 'Summarise bills and track parliamentary debates.']
];

const COMPETITIONS = [
  ['Smart India Hackathon (college round)', 'Innovation Cell', 'Hackathon', 50000, 'Hybrid', 'Solve real problem statements from ministries in teams of six.'],
  ['Design Sprint: Reimagine the hostel', 'Design Club', 'Design', 15000, 'In-person', 'A 24-hour design sprint on making hostel life better.'],
  ['Inter-college Quiz League', 'Quiz Society', 'Quiz', 10000, 'Online', 'General quiz over three rounds, teams of two.'],
  ['Code Golf Challenge', 'ACM Student Chapter', 'Coding', 20000, 'Online', 'Shortest correct solutions win. Five problems, three hours.']
];

const POSTS = [
  ['Career Launchpad', 'Is a non-tech internship worth it for a CS student?', 'Got an offer for a consulting internship. Would it hurt my chances for SDE roles later?'],
  ['Study Hall', 'Best way to revise a whole semester in 10 days?', 'End-sems are close and I have barely started. How do you plan revision when time is short?'],
  ['Tech Talk', 'Which laptop under ₹60k for coding and light gaming?', 'Looking at a few options, battery life matters more than graphics for me.'],
  ['Student Life', 'Where do you study when home is too noisy?', 'Small flat, two younger cousins, a TV that is always on. Where do you go when you need three quiet hours?'],
  ['Money Matters', 'How much do you spend on food each month?', 'Trying to set a realistic budget. Mess plus outside food is adding up fast.'],
  ['Career Launchpad', 'Resume review: what do recruiters actually read?', 'I keep hearing they spend 6 seconds on a resume. What should go at the top?'],
  ['Study Hall', 'Group study or solo?', 'Group study turns into chatting for me. Does it work for anyone?'],
  ['Tech Talk', 'Share your favourite free dev tools', 'I will start: Excalidraw for diagrams and Bruno for testing APIs.']
];

const COMMENTS = [
  'This is so relevant right now, thanks for asking.', 'Same question here, following.', 'Worked for me last semester, highly recommend.',
  'Try the reading room on the top floor, it is always quiet.', 'Depends on the team, but it is never a waste of time.', 'I made a sheet for this, happy to share.',
  'Honestly just start early and do past papers.', 'Upvoted. More people need to talk about this.'
];
const REVIEWS = [
  'Delivered before the deadline and the quality was great.', 'Very clear communication, would work with them again.', 'Explained everything patiently, really helpful.',
  'Paid on time and gave clear feedback.', 'Good work overall, a couple of small revisions needed.', 'Super professional for a student project.'
];
const CHAT = [
  ['Hey! Saw your listing, is it still available?', 'Yes it is! When would you like to pick it up?', 'Tomorrow evening works, near the main gate?', 'Perfect, see you then.'],
  ['Hi, thanks for accepting my proposal!', 'Glad to have you. Can you share a rough timeline?', 'First draft by Friday, final by Monday.', 'Sounds good, go ahead.'],
  ['Are you going to the hackathon this weekend?', 'Yes! Looking for one more teammate actually.', 'I can do frontend if you need.', 'Great, let us talk tonight.']
];

async function seedCommunity({ pool, hash, domain, core = {}, hasPayments = true }) {
  const { ensureThread } = require('./routes/social');
  const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  const random = rng(20261120);
  const pick = list => list[Math.floor(random() * list.length)];
  const chance = p => random() < p;
  const daysAgo = n => new Date(Date.now() - n * 86400000);
  const one = async (sql, params) => (await pool.query(sql, params)).rows[0];

  /* People */
  const people = [];
  for (let i = 0; i < PEOPLE.length; i += 1) {
    const [first, last] = PEOPLE[i];
    const [college, city] = CAMPUSES[i % CAMPUSES.length];
    const [course, headline, skills, kind] = PROFILES[(i * 5) % PROFILES.length];
    const joined = daysAgo(3 + Math.floor(random() * 150));
    const verified = i % 3 === 0; // about a third have the blue tick (blue tick on their profile)
    // Usernames are unique: if a real student already has this one, add a short number.
    const base = `${first}_${last}`.toLowerCase().replace(/[^a-z_]/g, '').slice(0, 20);
    let username = base;
    for (let n = 0; (await pool.query('select 1 from public.users where lower(username)=$1', [username])).rowCount; n += 1) username = `${base}${10 + Math.floor(random() * 89) + n}`;
    const user = await one(
      `insert into public.users(name,email,password_hash,college,course,city,bio,skills,headline,role,email_verified_at,verified_at,monthly_budget,created_at,last_login_at,username)
       values($1,$2,$3,$4,$5,$6,$7,$8,$9,'student',$10,$11,$12,$10,$13,$14) returning id`,
      [`${first} ${last}`, `${first}.${last}@${domain}`.toLowerCase(), hash, college, course, city,
        `${headline}. ${course} at ${college}. Open to projects, study groups and good conversations.`, skills, headline,
        joined, verified ? daysAgo(Math.floor(random() * 30)) : null, 4000 + Math.floor(random() * 8) * 1000, daysAgo(Math.floor(random() * 5)),
        username]
    );
    people.push({ id: user.id, name: `${first} ${last}`, first, city, kind, verified, joined });
  }
  const everyone = [...people, ...Object.entries(core).map(([handle, id]) => ({ id, name: handle, kind: 'coding', core: true }))];
  const others = id => everyone.filter(p => p.id !== id);

  /* Listings */
  const gigs = [], products = [], tutors = [];
  for (const p of people) {
    if (GIGS[p.kind] && chance(0.55)) {
      const [title, category, budget, description] = pick(GIGS[p.kind]);
      gigs.push({ ...(await one(`insert into public.gigs(owner_id,title,category,budget,location,description,created_at) values($1,$2,$3,$4,$5,$6,$7) returning id,budget`,
        [p.id, title, category, budget, chance(0.5) ? 'Remote' : p.city, description, daysAgo(Math.floor(random() * 40))])), owner: p });
    }
    if (chance(0.45)) {
      const [title, category, price, condition, description] = pick(PRODUCTS);
      products.push({ ...(await one(`insert into public.products(owner_id,title,category,price,city,condition,description,created_at) values($1,$2,$3,$4,$5,$6,$7,$8) returning id,price`,
        [p.id, title, category, price, p.city, condition, description, daysAgo(Math.floor(random() * 30))])), owner: p });
    }
    if (TUTOR_SUBJECTS[p.kind] && chance(0.5)) {
      const [subject, level, rate] = pick(TUTOR_SUBJECTS[p.kind]);
      tutors.push({ ...(await one(`insert into public.tutors(owner_id,name,subject,level,rate,mode,availability,created_at) values($1,$2,$3,$4,$5,$6,$7,$8) returning id,rate`,
        [p.id, p.name, subject, level, rate, pick(['Online', 'In-person', 'Hybrid']), pick(['Weekday evenings', 'Weekends', 'Mornings before class', 'Flexible']), daysAgo(Math.floor(random() * 60))])), owner: p });
    }
  }
  for (const [i, s] of STARTUPS.entries()) {
    const p = people[(i * 7 + 2) % people.length];
    await pool.query(`insert into public.startups(owner_id,name,founder,category,stage,description,looking_for,members,created_at) values($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [p.id, s[0], p.name, s[1], s[2], s[3], s[4], 1 + Math.floor(random() * 4), daysAgo(Math.floor(random() * 50))]);
  }
  for (const [i, o] of OPPORTUNITIES.entries()) {
    await pool.query(`insert into public.opportunities(owner_id,title,organization,type,location,stipend,deadline,description,status) values($1,$2,$3,$4,$5,$6,$7,$8,'Approved')`,
      [people[(i * 3) % people.length].id, o[0], o[1], o[2], o[3], o[4], day(4 + i * 5), o[5]]);
  }
  for (const [i, c] of COMPETITIONS.entries()) {
    await pool.query(`insert into public.competitions(owner_id,title,organizer,category,prize,deadline,mode,description,status) values($1,$2,$3,$4,$5,$6,$7,$8,'Approved')`,
      [people[(i * 5 + 1) % people.length].id, c[0], c[1], c[2], c[3], day(6 + i * 6), c[4], c[5]]);
  }

  /* Requests across all three markets, in every state, with chats, payments and reviews */
  const stats = { requests: 0, completed: 0, reviews: 0 };
  const request = async (source, kind, listing, applicant, message, detail) => {
    const roll = random();
    const status = roll < 0.35 ? 'Pending' : roll < 0.8 ? 'Accepted' : roll < 0.92 ? 'Declined' : 'Withdrawn';
    const when = daysAgo(1 + Math.floor(random() * 20));
    const responded = status === 'Pending' ? null : new Date(when.getTime() + 86400000);
    const completed = status === 'Accepted' && chance(0.6) ? new Date(when.getTime() + 4 * 86400000) : null;
    const r = await one(`insert into public.${source}(user_id,target_id,target_kind,message,detail,status,created_at,responded_at,completed_at,decline_reason)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`,
      [applicant.id, listing.id, kind, message, detail, status, when, responded, completed, status === 'Declined' ? 'Went with someone who could start sooner, thanks for applying!' : '']);
    stats.requests += 1;
    if (status !== 'Accepted') return;
    const owner = listing.owner;
    const thread = await ensureThread(owner.id, applicant.id, { kind, listingId: listing.id, requestId: r.id }, pool);
    const lines = pick(CHAT);
    for (const [i, body] of lines.entries()) {
      await pool.query('insert into public.messages(thread_id,sender_id,body,created_at,read_at) values($1,$2,$3,$4,$5)',
        [thread, i % 2 === 0 ? applicant.id : owner.id, body, new Date(when.getTime() + (i + 1) * 3600000), new Date()]);
    }
    await pool.query('update public.threads set last_message_at=$2 where id=$1', [thread, new Date(when.getTime() + lines.length * 3600000)]);
    // Payment arrangement, as the app creates on acceptance (gigs: poster pays; otherwise requester pays).
    const [payer, payee] = kind === 'gigs' ? [owner.id, applicant.id] : [applicant.id, owner.id];
    if (hasPayments) await pool.query(`insert into public.payment_arrangements(request_source,request_id,kind,payer_id,payee_id,status) values($1,$2,$3,$4,$5,$6) on conflict do nothing`,
      [source, r.id, kind, payer, payee, completed ? 'Payment Received' : 'Awaiting Payment']);
    if (kind === 'gigs') await pool.query(`update public.gigs set status=$2 where id=$1`, [listing.id, completed ? 'Completed' : 'In progress']);
    if (kind === 'products' && completed) await pool.query(`update public.products set status='Sold' where id=$1`, [listing.id]);
    if (!completed) return;
    stats.completed += 1;
    for (const [reviewer, reviewee, role] of [[owner, applicant, 'as_poster'], [applicant, owner, 'as_applicant']]) {
      if (reviewer.core && reviewee.core) continue;
      await pool.query(`insert into public.reviews(request_id,request_source,listing_kind,reviewer_id,reviewee_id,role,rating,comment,created_at) values($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict do nothing`,
        [r.id, source, kind, reviewer.id, reviewee.id, role, chance(0.75) ? 5 : 4, pick(REVIEWS), new Date(completed.getTime() + 3600000)]);
      stats.reviews += 1;
    }
  };
  for (const g of gigs) {
    const applicants = others(g.owner.id).sort(() => random() - 0.5).slice(0, 1 + Math.floor(random() * 3));
    for (const a of applicants) await request('proposals', 'gigs', g, a, `I would love to take this on. I have done similar work for my college and can start this week.`, String(Math.round(Number(g.budget) * (0.8 + random() * 0.2) / 100) * 100));
  }
  for (const pr of products.filter(() => chance(0.7))) {
    const buyer = pick(others(pr.owner.id));
    await request('enquiries', 'products', pr, buyer, 'Hi! Is this still available? I can pick it up this week.', String(Math.round(Number(pr.price) * 0.9 / 10) * 10));
  }
  for (const t of tutors) {
    const learners = others(t.owner.id).sort(() => random() - 0.5).slice(0, 1 + Math.floor(random() * 2));
    for (const l of learners) await request('tutoring_requests', 'tutors', t, l, 'I need help preparing for my exams, mostly problem practice.', pick(['Saturday 11 am', 'Weekday evenings', 'Sunday afternoon']));
  }

  /* The Commons: posts, votes, comments */
  for (const [i, [community, title, body]] of POSTS.entries()) {
    const author = people[(i * 4 + 3) % people.length];
    const post = await one(`insert into public.posts(owner_id,title,community,body,created_at) values($1,$2,$3,$4,$5) returning id`, [author.id, title, community, body, daysAgo(1 + i * 2)]);
    for (const voter of others(author.id).filter(() => chance(0.3))) await pool.query('insert into public.post_votes(post_id,user_id) values($1,$2) on conflict do nothing', [post.id, voter.id]);
    for (const commenter of others(author.id).filter(() => chance(0.08))) {
      await pool.query('insert into public.post_comments(post_id,user_id,body) values($1,$2,$3)', [post.id, commenter.id, pick(COMMENTS)]);
    }
  }

  /* Friendships (accepted and pending) */
  for (const p of people) {
    for (const f of others(p.id).filter(() => chance(0.06))) {
      const status = chance(0.75) ? 'accepted' : 'pending';
      await pool.query(`insert into public.friendships(requester_id,addressee_id,status,responded_at) values($1,$2,$3,$4) on conflict do nothing`,
        [p.id, f.id, status, status === 'accepted' ? daysAgo(Math.floor(random() * 10)) : null]);
    }
  }
  // A few pending friend requests for the main demo account, when it exists.
  for (const p of core.aarav ? people.slice(0, 3) : []) {
    await pool.query(`insert into public.friendships(requester_id,addressee_id,status) values($1,$2,'pending') on conflict do nothing`, [p.id, core.aarav]);
  }
  return { people: people.length, gigs: gigs.length, products: products.length, tutors: tutors.length, ...stats };
}

const DOMAIN = 'savant.example';
const PASSWORD = 'Savant@2026';

/** Add the community once. Safe to call on every start-up. */
async function ensureCommunity() {
  if (process.env.SEED_COMMUNITY === 'false') return null;
  const { pool, withTransaction } = require('./db');
  const { rows } = await pool.query('select 1 from public.users where email like $1 limit 1', [`%@${DOMAIN}`]);
  if (rows.length) return null; // already added
  const bcrypt = require('bcryptjs');
  const hash = await bcrypt.hash(PASSWORD, 12);
  const { rows: t } = await pool.query("select to_regclass('public.payment_arrangements') is not null as ok");
  const { rows: core } = await pool.query("select id, split_part(email, '@', 1) as handle from public.users where email in ('aarav@demo.savant.app')");
  const coreIds = Object.fromEntries(core.map(r => [r.handle, r.id]));
  // All or nothing: a failure leaves the database exactly as it was.
  return withTransaction(client => seedCommunity({ pool: client, hash, domain: DOMAIN, core: coreIds, hasPayments: t[0].ok }));
}

module.exports = { seedCommunity, ensureCommunity, COMMUNITY_DOMAIN: DOMAIN, COMMUNITY_PASSWORD: PASSWORD };
