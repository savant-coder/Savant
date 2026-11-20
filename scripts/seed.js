/**
 * Fill the database with realistic demo content for presentations.
 * Safe to run more than once: demo users (…@demo.savant.app) are
 * removed and recreated, and nobody else's data is touched.
 *
 *   npm run seed
 *
 * Every demo account uses the password  Demo@1234
 */
const bcrypt = require('bcryptjs');
const { pool, migrate } = require('../src/db');
const { seedCommunity } = require('./seed-community');

const DOMAIN = 'demo.savant.app';
const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

async function main() {
  await migrate();
  await pool.query('delete from public.users where email like $1', [`%@${DOMAIN}`]);
  const hash = await bcrypt.hash('Demo@1234', 12);
  const people = [
    ['Aarav Mehta', 'aarav', 'IIT Bombay', 'B.Tech CSE', 'Mumbai', 'Full-stack developer who loves building tools for students.', 'React, Node.js, SQL', 'admin'],
    ['Diya Sharma', 'diya', 'Christ University', 'BBA', 'Bengaluru', 'Marketing nerd and part-time content creator.', 'Canva, Copywriting, Instagram', 'student'],
    ['Kabir Rao', 'kabir', 'BITS Pilani', 'M.Sc Physics', 'Pilani', 'Physics tutor with 3 years of teaching experience.', 'Physics, Maths, LaTeX', 'student']
  ];
  const ids = {};
  for (const [name, handle, college, course, city, bio, skills, role] of people) {
    const { rows } = await pool.query(
      `insert into public.users(name,email,password_hash,college,course,city,bio,skills,role,email_verified_at,monthly_budget)
       values($1,$2,$3,$4,$5,$6,$7,$8,$9,now(),8000) returning id`,
      [name, `${handle}@${DOMAIN}`, hash, college, course, city, bio, skills, role]
    );
    ids[handle] = rows[0].id;
  }
  const q = (sql, params) => pool.query(sql, params).then(r => r.rows[0]);

  const gig = await q(`insert into public.gigs(owner_id,title,category,budget,location,description) values($1,$2,$3,$4,$5,$6) returning id`,
    [ids.diya, 'Design Instagram posts for a college fest', 'Design', 4000, 'Remote', 'Need 10 Instagram posts and 5 stories for our annual cultural fest. Brand kit provided. Deadline in 2 weeks.']);
  await q(`insert into public.gigs(owner_id,title,category,budget,location,description) values($1,$2,$3,$4,$5,$6)`,
    [ids.aarav, 'Build a landing page for a student startup', 'Coding', 8000, 'Remote', 'Responsive landing page with a signup form and analytics. Figma design is ready; looking for clean HTML/CSS/JS.']);
  await q(`insert into public.gigs(owner_id,title,category,budget,location,description) values($1,$2,$3,$4,$5,$6)`,
    [ids.kabir, 'Edit a 5-minute YouTube explainer', 'Video', 2500, 'Pilani', 'Cut, add captions and simple motion graphics to a physics explainer video. Raw footage is ready.']);

  await q(`insert into public.products(owner_id,title,category,price,city,condition,description) values($1,$2,$3,$4,$5,$6,$7)`,
    [ids.kabir, 'H.C. Verma Concepts of Physics (Vol 1 & 2)', 'Books', 450, 'Pilani', 'Good', 'Both volumes, some pencil notes. Perfect for JEE prep.']);
  await q(`insert into public.products(owner_id,title,category,price,city,condition,description) values($1,$2,$3,$4,$5,$6,$7)`,
    [ids.aarav, 'Mechanical keyboard (Keychron K2)', 'Electronics', 3800, 'Mumbai', 'Like new', 'Brown switches, RGB, barely used. Comes with original box.']);
  await q(`insert into public.products(owner_id,title,category,price,city,condition,description) values($1,$2,$3,$4,$5,$6,$7)`,
    [ids.diya, 'Study table with drawer', 'Furniture', 1500, 'Bengaluru', 'Fair', 'Sturdy wooden table, pick-up only near Koramangala.']);

  const tutor = await q(`insert into public.tutors(owner_id,name,subject,level,rate,mode,availability,rating) values($1,$2,$3,$4,$5,$6,$7,4.8) returning id`,
    [ids.kabir, 'Kabir Rao', 'Physics (JEE / NEET)', 'Competitive exams', 600, 'Online', 'Weekday evenings, 6 to 9 pm']);
  await q(`insert into public.tutors(owner_id,name,subject,level,rate,mode,availability) values($1,$2,$3,$4,$5,$6,$7)`,
    [ids.aarav, 'Aarav Mehta', 'Data Structures & Algorithms', 'College', 500, 'Hybrid', 'Weekends']);

  await q(`insert into public.opportunities(owner_id,title,organization,type,location,stipend,deadline,description,status) values($1,$2,$3,$4,$5,$6,$7,$8,'Approved')`,
    [ids.aarav, 'Frontend Developer Intern', 'Zeta Labs', 'Internship', 'Remote', 15000, day(6), 'Work with the product team on React dashboards. 3 months, flexible hours.']);
  await q(`insert into public.opportunities(owner_id,title,organization,type,location,stipend,deadline,description,status) values($1,$2,$3,$4,$5,$6,$7,$8,'Approved')`,
    [ids.diya, 'Social Media Fellowship', 'Teach For Change', 'Fellowship', 'Bengaluru', 8000, day(18), 'Run campaigns for a non-profit education initiative. Great for marketing portfolios.']);
  await q(`insert into public.opportunities(owner_id,title,organization,type,location,stipend,deadline,description,status) values($1,$2,$3,$4,$5,$6,$7,$8,'Pending')`,
    [ids.kabir, 'Research Assistant, Quantum Optics Lab', 'BITS Pilani', 'Research', 'Pilani', 10000, day(25), 'Assist with experiments and data analysis in Python. Physics or engineering students preferred.']);

  await q(`insert into public.competitions(owner_id,title,organizer,category,prize,deadline,mode,description,status) values($1,$2,$3,$4,$5,$6,$7,$8,'Approved')`,
    [ids.aarav, 'HackCampus 2026', 'Google Developer Student Club', 'Hackathon', 100000, day(3), 'Hybrid', '36-hour hackathon on tools for student life. Teams of 2 to 4.']);
  await q(`insert into public.competitions(owner_id,title,organizer,category,prize,deadline,mode,description,status) values($1,$2,$3,$4,$5,$6,$7,$8,'Approved')`,
    [ids.diya, 'Brand Strategy Case Challenge', 'Marketing Club, Christ University', 'Case study', 25000, day(12), 'Online', 'Pitch a go-to-market plan for a D2C snack brand. Finalists present to industry judges.']);

  await q(`insert into public.startups(owner_id,name,founder,category,stage,description,looking_for,members) values($1,$2,$3,$4,$5,$6,$7,3)`,
    [ids.aarav, 'NoteSwap', 'Aarav Mehta', 'EdTech', 'Prototype', 'A marketplace where students trade lecture notes and earn credits.', 'UI designer, campus ambassadors']);
  await q(`insert into public.startups(owner_id,name,founder,category,stage,description,looking_for) values($1,$2,$3,$4,$5,$6,$7)`,
    [ids.diya, 'ThriftLoop', 'Diya Sharma', 'Consumer', 'Idea', 'Campus thrift pop-ups and an app to resell pre-loved fashion.', 'Co-founder (tech), photographer']);

  const p1 = await q(`insert into public.posts(owner_id,title,community,body) values($1,$2,$3,$4) returning id`,
    [ids.diya, 'How did you land your first internship?', 'Career Launchpad', 'Second-year here. Cold emails? LinkedIn? College placement cell? Would love to hear what actually worked for you.']);
  const p2 = await q(`insert into public.posts(owner_id,title,community,body) values($1,$2,$3,$4) returning id`,
    [ids.kabir, 'Budgeting tip: the 50/30/20 rule for students', 'Money Matters', 'Split income into needs (50%), wants (30%) and savings (20%). I track mine in Money Matters and it changed how I spend.']);
  for (const [post, user] of [[p1.id, ids.aarav], [p1.id, ids.kabir], [p2.id, ids.diya]]) {
    await pool.query('insert into public.post_votes(post_id,user_id) values($1,$2)', [post, user]);
  }
  await pool.query('insert into public.post_comments(post_id,user_id,body) values($1,$2,$3),($1,$4,$5)',
    [p1.id, ids.aarav, 'Cold emails to startups with a small project attached worked best for me.', ids.kabir, 'Hackathons! Recruiters were literally at the venue.']);

  await pool.query(`insert into public.proposals(user_id,target_id,target_kind,message,detail) values($1,$2,'gigs',$3,$4)`,
    [ids.aarav, gig.id, 'I have designed social posts for two college fests. Happy to share my portfolio!', '3500']);
  await pool.query(`insert into public.tutoring_requests(user_id,target_id,target_kind,message,detail) values($1,$2,'tutors',$3,$4)`,
    [ids.diya, tutor.id, 'I need help with rotational mechanics before my exam.', 'Saturday 5 pm']);

  const tx = [
    ['income', 'Freelancing', 6000, -2, 'Logo project'], ['income', 'Tutoring', 2400, -9, '4 sessions'], ['expense', 'Food', 1800, -1, 'Mess + snacks'],
    ['expense', 'Transport', 650, -3, 'Metro card'], ['expense', 'Books', 900, -6, 'Reference books'], ['expense', 'Subscriptions', 499, -10, 'Spotify + cloud'],
    ['income', 'Stipend', 10000, -35, 'Summer internship'], ['expense', 'Food', 2600, -38, ''], ['expense', 'Rent', 4500, -40, 'Hostel share'],
    ['income', 'Freelancing', 4500, -65, 'Website fix'], ['expense', 'Entertainment', 1200, -70, 'Concert'], ['expense', 'Food', 2100, -72, ''],
    ['income', 'Sales', 1500, -100, 'Sold old phone'], ['expense', 'Transport', 800, -105, ''], ['income', 'Tutoring', 3000, -130, ''], ['expense', 'Food', 1900, -133, '']
  ];
  for (const [type, category, amount, offset, note] of tx) {
    await pool.query('insert into public.transactions(owner_id,type,category,amount,date,note) values($1,$2,$3,$4,$5,$6)', [ids.aarav, type, category, amount, day(offset), note]);
  }
  // The wider community: ~40 more students with listings, requests, reviews, posts and friendships.
  const community = await seedCommunity({ pool, hash, domain: DOMAIN, core: ids, day });
  console.log(`Community: ${community.people} students, ${community.gigs} gigs, ${community.products} items, ${community.tutors} tutors, ${community.requests} requests (${community.completed} completed, ${community.reviews} reviews).`);
  console.log(`Seeded demo data. Log in as aarav@${DOMAIN} (admin), diya@${DOMAIN} or kabir@${DOMAIN} with password Demo@1234`);
  console.log(`Every community account also works, e.g. ananya.iyer@${DOMAIN} / Demo@1234`);
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => pool.end());
