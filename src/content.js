/**
 * Content update for the student community (src/community.js), applied once
 * on start-up after the community exists, recorded in app_seed_versions.
 *
 *  1. Rewrites earlier seeded text that was campus-specific or generic
 *     (bios, posts, listings, chat lines, fictional employers instead of real
 *     company names). Rows are updated in place so votes, requests and
 *     reviews attached to them are kept.
 *  2. Removes the old one-size-fits-all seeded comments and adds comments
 *     that actually respond to each post.
 *  3. Adds new career, study and services content written for students
 *     anywhere: posts with comment threads, gigs, tutors, items, internships,
 *     competitions and startups. Organisations are fictional.
 *
 * Only rows owned by the community accounts (@savant.example) are touched.
 * All of it runs in one transaction. SEED_COMMUNITY=false turns it off.
 */
const VERSION = 'community-content-2';
const DOMAIN = 'savant.example';

/* ------------------------------- Rewrites -------------------------------- */
const BIOS = {
  'ananya.iyer': "Backend dev. I like boring, reliable systems and writing the docs nobody else wants to write. Currently learning Go.",
  'rohan.kulkarni': "Maths student who tutors SAT and school maths on the side. I will make you draw the graph before you touch the formula.",
  'ishita.banerjee': "Physics, mostly optics. Spent last summer in a research lab breaking expensive lenses. Happy to help with cold emails to professors.",
  'arjun.nair': "Communication design. Posters, brand kits, the occasional album cover. Slow to reply on weekends.",
  'meera.pillai': "Commerce student, finance club treasurer, unreasonably fond of pivot tables. Ask me about budgeting templates.",
  'vihaan.malhotra': "Economics with a lot of Stata. Interested in labour markets and why rent keeps going up.",
  'saanvi.reddy': "English lit. I edit essays and statements of purpose and I will cut your first paragraph. Took IELTS twice, so I know the pain.",
  'aditya.chatterjee': "Film student. Mostly documentary, some music videos for friends. I own too many SD cards.",
  'kavya.menon': "Architecture. Thinking about a masters in urban design and changing my mind every week.",
  'siddharth.joshi': "Electronics. I build small things with ESP32s and then forget to put them in cases.",
  'priya.venkatesh': "Frontend developer. CSS is my comfort zone, accessibility is my soapbox.",
  'rahul.deshpande': "Mechanical. CAD by day, fixing friends' cycles by evening.",
  'tanvi.agarwal': "Marketing for small brands. Moving cities for an internship soon, send tips.",
  'nikhil.bhat': "MBA, ex-product intern. I enjoy mock interviews more than I should.",
  'riya.kapoor': "CS student, applying for masters. Into databases and anything with good error messages.",
  'aryan.saxena': "Maths. Number theory nerd. Bad at keeping a study schedule, good at making them.",
  'sneha.patil': "Physics student who teaches school science online. Making explainer videos is my new hobby.",
  'harsh.vardhan': "Designer. Freelancing on logos and small brand projects while studying. Still figuring out invoices.",
  'pooja.hegde': "Commerce, accounting. I track every rupee in a spreadsheet and I'm not sorry.",
  'yash.thakur': "Economics, aiming for data analyst roles. Collecting rejections and SQL tricks at roughly the same rate.",
  'neha.gupta': "English major, writing tutor, chronic group-project organiser.",
  'karthik.subramanian': "Film and editing. DaVinci Resolve person. Will colour grade your short film for chai.",
  'aisha.khan': "Architecture student, translator on the side (English, Hindi, Spanish). Drawn to adaptive reuse projects.",
  'dev.choudhary': "ECE, but writing more Python than circuits these days. Prepping for software interviews.",
  'lakshmi.narayanan': "Frontend and a bit of DevOps. I like tidy repos and fast pages.",
  'manav.shah': "Mechanical engineering, 3D printing, and too many unfinished side projects.",
  'zoya.siddiqui': "Marketing student. Runs a small podcast about first jobs. Always looking for guests.",
  'pranav.rao': "MBA. Case competitions, slide decks, and opinions about fonts in slide decks.",
  'simran.kaur': "CS student. Open source contributor (small PRs, big feelings).",
  'varun.mishra': "Maths and statistics tutor. I write practice questions for fun, which tells you everything.",
  'shreya.das': "Physics. Selling my old textbooks before I graduate, ask me what I've got.",
  'omkar.jadhav': "Product design. Working on my portfolio, happy to swap critiques.",
  'fatima.sheikh': "Commerce student, does bookkeeping for two small businesses. Can explain tax forms without making it scary.",
  'gaurav.pandey': "Economics. Debate team. I will make a spreadsheet for your group project.",
  'nandini.krishnan': "English and creative writing. I help school students with application essays.",
  'kunal.bose': "Film student and freelance editor. Short-form content mostly. Trying to land more steady clients.",
  'divya.rathore': "Architecture graduate, worked 18 months before applying for a masters. Ask me anything about portfolios.",
  'abhinav.tiwari': "ECE. Embedded stuff, a bit of signal processing, a lot of coffee.",
  'mehak.arora': "IT student. Frontend projects, hackathons, and organising people who hate being organised.",
  'tenzin.dorjee': "Mechanical. Maths heavy courses, Anki skeptic, desk setup enthusiast."
};

/** Old seeded post title -> new title, community and body. */
const POST_REWRITES = [
  ['Is a non-tech internship worth it for a CS student?', 'Career Launchpad', 'Is a non-tech internship worth it for a CS student?',
    "Got an offer for a two month consulting internship. Market research, a lot of Excel, client calls. No reply from any SDE roles yet. Would it look odd on a CS resume, or is any internship better than none at this point?"],
  ['Best way to revise a whole semester in 10 days?', 'Study Hall', 'Revising a whole semester in 10 days. Notes first or past papers first?',
    "Six subjects, exams start on the 3rd. I went to most lectures but my notes are a mess. Tempted to skip straight to past papers and only read notes for the questions I can't do. Bad idea?"],
  ['Which laptop under ₹60k for coding and light gaming?', 'Tech Talk', 'Laptop under ₹60k for coding, is 16GB RAM non-negotiable now?',
    "Mostly VS Code, Docker and some Python notebooks. Gaming is the occasional Valorant with friends. I care more about battery than the GPU. Every shop guy tells me something different."],
  ['Underrated places to study on campus', 'Student Life', 'Where do you study when home is too noisy?',
    "Small flat, two younger cousins, a TV that's always on. The library near me closes at 8. Where do you go when you need three quiet hours?"],
  ['How much do you spend on food each month?', 'Money Matters', 'How much do you spend on food each month?',
    "I'm at about ₹7,000 between groceries and ordering in twice a week. Feels like a lot but I don't know what normal looks like. What's yours, and roughly which city?"],
  ['Resume review: what do recruiters actually read?', 'Career Launchpad', 'What goes in the top third of a resume with one internship?',
    "Everyone quotes the six second thing. If that's true, what should someone with one internship and two projects put at the very top? Summary line, skills, or straight into experience?"],
  ['Group study or solo?', 'Study Hall', 'Group study or solo?',
    "Group study turns into chatting for me after about 20 minutes. Does it actually work for anyone, and how do you keep it on track?"],
  ['Share your favourite free dev tools', 'Tech Talk', 'Free dev tools more people should know about',
    "I'll start: Excalidraw for quick diagrams and Bruno for testing APIs without an account. What's in your setup that you'd recommend to someone starting out?"]
];

const OLD_COMMENTS = [
  'This is so relevant right now, thanks for asking.', 'Same question here, following.', 'Worked for me last semester, highly recommend.',
  'Try the reading room on the top floor, it is always quiet.', 'Depends on the team, but it is never a waste of time.', 'I made a sheet for this, happy to share.',
  'Honestly just start early and do past papers.', 'Upvoted. More people need to talk about this.'
];

/** Comments for the rewritten posts, keyed by the post's new title. */
const REWRITE_COMMENTS = {
  'Is a non-tech internship worth it for a CS student?': [
    ['nikhil.bhat', "Take it. Talking to clients and structuring messy problems comes up in every interview, and nobody will hold Excel against you."],
    ['ananya.iyer', "Agree, but keep building one project on the side so you have something technical to talk about too."],
    ['dev.choudhary', "I was in the same spot last year. Took the non-tech one, got an SDE offer six months later. Nobody asked about it negatively once."]
  ],
  'Revising a whole semester in 10 days. Notes first or past papers first?': [
    ['tenzin.dorjee', "Past papers first, timed. Then notes only for what you got wrong. That's how I survived thermo."],
    ['shreya.das', "Do one paper per subject on day 1 to see where you stand. Then you know which subject gets the most days."],
    ['aryan.saxena', "and sleep. i pulled two all nighters last time and my scores were worse in the subjects i studied most"]
  ],
  'Laptop under ₹60k for coding, is 16GB RAM non-negotiable now?': [
    ['lakshmi.narayanan', "If you run Docker, yes. 8GB with Docker and a browser open is pain."],
    ['siddharth.joshi', "Check if the RAM is soldered. Some models let you add a stick later, which saves money now."],
    ['simran.kaur', "Battery-wise, anything with a recent efficient chip will do 8+ hours of VS Code. Gaming is where it drops."]
  ],
  'Where do you study when home is too noisy?': [
    ['pooja.hegde', "Cafes with bad wifi. Sounds weird but I get more done when I can't open YouTube."],
    ['gaurav.pandey', "Some coworking spaces have student day passes. Worth it the week before exams."],
    ['neha.gupta', "noise cancelling headphones + brown noise saved me. not cheap but cheaper than a cafe every day"],
    ['vihaan.malhotra', "Public libraries in my city stay open till 9 on weekdays. Check yours, the timings online are often old."]
  ],
  'How much do you spend on food each month?': [
    ['meera.pillai', "Around ₹5,500 in Delhi. Ordering in is the whole difference. I set myself one order a week."],
    ['fatima.sheikh', "₹6k in Hyderabad sharing groceries with a flatmate. Cooking in bulk on Sunday helps a lot."],
    ['yash.thakur', "honestly ₹7k is normal for Bengaluru if you order twice a week. I'm at 8."]
  ],
  'What goes in the top third of a resume with one internship?': [
    ['nikhil.bhat', "Skip the summary line. Put the internship first with one result that has a number in it."],
    ['saanvi.reddy', "and make the project titles say what they do. 'Expense tracker for shared flats' beats 'Project Alpha'"],
    ['kunal.bose', "A recruiter told me she reads the first line of each bullet and nothing else. Front-load every bullet."]
  ],
  'Group study or solo?': [
    ['gaurav.pandey', "Works if someone owns the agenda. We split chapters, each person teaches theirs for 10 minutes, then questions."],
    ['mehak.arora', "solo for learning, group for testing each other the week before. mixing both up is what kills it"],
    ['rohan.kulkarni', "Teaching someone else is the fastest way to find what you don't actually know."]
  ],
  'Free dev tools more people should know about': [
    ['priya.venkatesh', "Lighthouse in Chrome devtools. Most people never open it and it catches half the accessibility mistakes."],
    ['ananya.iyer', "jq for reading JSON in the terminal. Once you learn it you use it every day."],
    ['simran.kaur', "Bruno is great. Also tldr pages for when you forget command flags."],
    ['lakshmi.narayanan', "GitHub Actions free minutes for side projects. Even just running tests on every push makes a difference."]
  ]
};

const LISTING_REWRITES = {
  gigs: [
    ['Scrape and clean placement data into a sheet', 'Scrape and clean public salary data into a sheet',
      "Collect entry-level salary ranges for five roles from three public job boards and put them in one tidy spreadsheet. I'll share the role list and sources."],
    ['Run Instagram for our fest for 3 weeks', 'Run Instagram for a student podcast for 3 weeks',
      "Daily stories, ten posts and two reels while we launch season two. Brand kit and episode clips are ready."],
    ['Survey 100 students for a market study', 'Collect 100 survey responses from students',
      "Help us get 100 responses to a short survey about how students pay for online courses, then summarise the results on one page."],
    ['Logo for a campus coffee cart', 'Logo for a small coffee cart',
      "Friendly logo plus a menu board design. We like warm colours and hand-drawn type. Two rounds of changes."],
    ['Poster series for a TEDx event', 'Poster series for a TEDx event',
      "Six posters and matching social media banners for a TEDx event in March. Speaker photos and copy will be ready by next week."]
  ],
  products: [
    ['Hostel mattress (single, 4 inch)', 'Single foam mattress (4 inch)', "Clean, one year old, no stains. Pick-up only, it doesn't fold small."],
    ['Mini fridge (45 L)', 'Mini fridge (45 L)', "Works great in a small room and is quiet enough to sleep next to."],
    ['Ergonomic office chair', 'Ergonomic office chair', "Adjustable height and armrests. My back has been much happier since I bought it."],
    ['Lab coat and safety goggles', 'Lab coat and safety goggles', "Size M, washed. Fine for any intro chemistry or biology lab."],
    ['Formal blazer (navy, size 40)', 'Formal blazer (navy, size 40)', "Worn twice for interviews. Dry cleaned."]
  ],
  startups: [
    ['CanteenQ', 'QueueLess', "Order ahead at small food stalls so a lunch break isn't spent standing in a queue.", 'Flutter developer, someone good at talking to shop owners'],
    ['LabMate', 'GearLoop', "Rent cameras, mics and lights from other students instead of buying them for one project.", 'Backend developer'],
    ['GreenRide', 'PoolUp', "Carpooling for people who commute to the same area at the same time every day.", 'Product designer'],
    ['PaisaPal', 'PaisaPal', "Split shared flat bills and track who owes what without the awkward reminders.", 'Co-founder (tech)']
  ],
  opportunities: [
    ['Data Analyst Intern', 'Data Analyst Intern', 'Parcel & Co.', 'Remote', "Analyse delivery times and build two dashboards with the operations team. Two months, SQL required."],
    ['UX Research Intern', 'Product Design Intern', 'Kettle Labs', 'Remote', "Run usability tests, turn findings into wireframes, and present them to the team every two weeks."],
    ['Summer Research Fellowship', 'Summer Research Fellowship', 'Open Science Initiative', 'Remote', "Eight-week project with a mentor in physics, biology or computing. Weekly check-ins, short report at the end."],
    ['Part-time Content Writer', 'Part-time Content Writer', 'Studyline', 'Remote', "Write clear exam-prep explainers, about ten hours a week. Two sample articles with your application."],
    ['Machine Learning Intern', 'Machine Learning Intern', 'Polyglot AI', 'Remote', "Clean and label text data for multilingual models and help with evaluation scripts in Python."],
    ['Policy Research Assistant', 'Policy Research Assistant', 'Civic Data Project', 'Remote', "Summarise new laws and public consultations into two-page briefs. Strong writing matters more than your degree."]
  ],
  competitions: [
    ['Smart India Hackathon (college round)', 'Social Impact Hackathon', 'Civic Tech Network', "Teams of up to five build something for a real problem statement from partner nonprofits. 36 hours, online."],
    ['Design Sprint: Reimagine the hostel', 'Design Sprint: Reimagine Student Housing', 'Studio Commons', "A 24-hour design sprint on shared living spaces. Judged on research, concept and presentation."],
    ['Inter-college Quiz League', 'Open Quiz League', 'Trivia Society', "General quiz over three online rounds. Teams of two from anywhere."],
    ['Code Golf Challenge', 'Code Golf Challenge', 'Byte Club', "Shortest correct solutions win. Five problems, three hours, any language."]
  ]
};

const CHAT_REWRITES = [['Tomorrow evening works, near the main gate?', 'Tomorrow evening works, near the metro station?']];
const DECLINE_REWRITES = [['Went with someone closer to campus, thanks for applying!', 'Went with someone who could start sooner, thanks for applying!']];

/** Listings from the original demo accounts (scripts/seed.js, @demo.savant.app) that were campus-specific or used real organisations. */
const DEMO_REWRITES = {
  gigs: [['Design Instagram posts for a college fest', 'Design Instagram posts for a music festival', "Need 10 Instagram posts and 5 stories for a small music festival. Brand kit provided. Deadline in 2 weeks."]],
  products: [['Study table with drawer', 'Study table with drawer', "Sturdy wooden table with one drawer. Pick-up only."]],
  opportunities: [
    ['Research Assistant, Quantum Optics Lab', 'Research Assistant, Quantum Optics Lab', 'Lumen Optics Lab', 'Remote', "Assist with experiment planning and data analysis in Python. Physics or engineering students preferred."],
    ['Social Media Fellowship', 'Social Media Fellowship', 'Learn Forward', 'Remote', "Run campaigns for a non-profit education initiative. Great for marketing portfolios."],
    ['Frontend Developer Intern', 'Frontend Developer Intern', 'Zinnia Labs', 'Remote', "Work with the product team on React dashboards. Three months, flexible hours."]
  ],
  competitions: [
    ['HackCampus 2026', 'BuildWeek 2026', 'Builders Guild', "36-hour online hackathon on tools that make student life easier. Teams of 2 to 4."],
    ['Brand Strategy Case Challenge', 'Brand Strategy Case Challenge', 'Brandcraft Society', "Pitch a go-to-market plan for a direct-to-consumer snack brand. Finalists present to industry judges over video."]
  ],
  startups: [['ThriftLoop', 'ThriftLoop', "Thrift pop-ups and an app to resell pre-loved fashion.", 'Co-founder (tech), photographer']],
  posts: [['How did you land your first internship?', "Second-year here. Cold emails? LinkedIn? A careers office? Would love to hear what actually worked for you."]]
};

/* ------------------------------- New content ------------------------------ */
/** [author, community, title, body, [ [commenter, text], ... ], daysAgo] */
const NEW_POSTS = [
  ['yash.thakur', 'Career Launchpad', 'Rejected after the final round three times. What am I missing?',
    "Data analyst roles. I clear the SQL test and the case round every time, then get the 'we went with someone with more experience' email after the hiring manager chat. Is that just code for something else? I'm 22, I can't make experience appear.",
    [['nikhil.bhat', "Hiring manager rounds are mostly about whether they can picture you on the team. Near the end, ask: 'Is there anything about my background that makes you hesitant?' Awkward, but you get real feedback in the room and a chance to answer it."],
     ['dev.choudhary', "Three final rounds is a good sign honestly. You're close. I hit five before an offer."],
     ['saanvi.reddy', "also check if you say 'we' a lot in project stories. an interviewer once told me she couldn't tell what I did personally"],
     ['yash.thakur', "the 'we' thing is 100% me. rewriting my stories tonight"]], 2],
  ['ishita.banerjee', 'Career Launchpad', 'Cold emailing professors for research internships: my numbers',
    "Sent 84 emails over two months for a summer research position. 31 replies, 9 calls, 2 offers (one unpaid, I took the paid one). What seemed to matter: naming one specific paper of theirs and what I'd try next on it, keeping it under 150 words, and sending on Tuesday or Wednesday morning their time. Attaching a CV made no difference that I could see. Happy to read anyone's draft.",
    [['aditya.chatterjee', "84 is a lot of discipline. Did you track it in a sheet?"],
     ['ishita.banerjee', "Yes. Columns for paper, date sent, follow-up date. I followed up once after 10 days and about a third of my replies came from the follow-up."],
     ['lakshmi.narayanan', "The one-paper thing makes sense. A generic 'your work is fascinating' email is so easy to ignore."],
     ['kavya.menon', "Did the unpaid one at least offer a letter? I'm weighing one right now."],
     ['ishita.banerjee', "They offered co-authorship if it went somewhere. I'd only take unpaid if it's short and you can name exactly what you'll walk away with."]], 4],
  ['tenzin.dorjee', 'Study Hall', 'Anki for subjects that are mostly proofs?',
    "Everyone swears by Anki for medicine and languages. I'm doing linear algebra and real analysis, and flashcards feel useless when the hard part is the proof itself. Has anyone made spaced repetition work for maths?",
    [['rohan.kulkarni', "I put the first line of a proof on the front and the key idea on the back, not the whole thing. If I can't rebuild the rest on paper, the card fails. Slow, but it works for analysis."],
     ['shreya.das', "for proofs i just redo old problem sets every few weeks. manual spaced repetition, no app"],
     ['varun.mishra', "Definitions and theorem statements on cards, proofs on paper. Carding whole proofs burned me out in a month."]], 6],
  ['dev.choudhary', 'Tech Talk', 'Still worth grinding DSA problems in 2026?',
    "Half the people I ask say companies moved to take-home projects, the other half are doing 300 LeetCode problems. I have about four months before applications. How would you split the time?",
    [['ananya.iyer', "Depends where you apply. Bigger companies still do two or three DSA rounds. The startups I applied to were mostly take-homes or pair programming on a small codebase. I did about 150 problems grouped by pattern and spent the rest on one project I could talk about for 30 minutes."],
     ['simran.kaur', "pattern over count. 150 you understand beats 400 you copied"],
     ['riya.kapoor', "Practise talking while you code too. I failed a round where I had the right answer because I went silent for ten minutes."],
     ['dev.choudhary', "going silent is exactly my problem lol. booking mock rounds"]], 1],
  ['harsh.vardhan', 'Money Matters', 'First freelance income. How much should I set aside for tax?',
    "Got paid for my first two logo projects, around ₹38,000 total. No idea what to do about tax. Do I file even if it's small? A couple of my clients are abroad, which apparently matters?",
    [['meera.pillai', "Not a tax advisor, but filing a return even when you're under the limit is worth it. It helps later with visa applications and loans. For foreign payments, keep the bank advice for every one."],
     ['pooja.hegde', "Number every invoice and save it as a PDF. Future you will be very grateful."],
     ['fatima.sheikh', "Check whether the platform deducted anything already. Some do, and you can claim it back when you file."],
     ['harsh.vardhan', "Okay, keeping 10% aside until I sort this out properly. Thanks all."]], 3],
  ['neha.gupta', 'Student Life', 'Group members who vanish until the night before',
    "Group project worth 30% of the grade. Two of four people have read every message and replied to none for nine days. I don't want to end up doing all of it again.",
    [['gaurav.pandey', "Split the work into named pieces with dates, then make a doc where each section has a name on it. It becomes obvious to everyone, including the instructor if it comes to that, who did what."],
     ['mehak.arora', "message them directly, not in the group. people ignore groups"],
     ['abhinav.tiwari', "Sometimes they're dealing with something. Ask once privately before escalating."],
     ['neha.gupta', "Fair. Messaged both. One replied in five minutes saying they thought someone else had their part."]], 5],
  ['saanvi.reddy', 'Study Hall', 'IELTS writing 6.5 to 7.5 in six weeks: what changed',
    "Writing was stuck at 6.5 across two attempts. What fixed it: I stopped trying to sound fancy. Feedback on my practice essays kept saying 'inaccurate use of less common vocabulary'. I wrote one Task 2 essay a day in 40 minutes and then rewrote only the weakest paragraph. I also started answering the exact question asked instead of writing about the topic in general. Got 7.5 in writing, 8 overall.",
    [['zoya.siddiqui', "The 'answer the exact question' part is so underrated. Any book you'd recommend?"],
     ['saanvi.reddy', "Official past papers and the public band descriptors. Honestly that's it."],
     ['arjun.nair', "How did you get feedback on the practice essays?"],
     ['saanvi.reddy', "Six paid sessions with a tutor. Worth it for writing. Reading and listening you can check yourself."]], 8],
  ['priya.venkatesh', 'Tech Talk', 'Free hosting for student projects, and the demo-day trap',
    "Get the GitHub Student Developer Pack first, it covers more than people realise. Most hosting providers have a free tier that's fine for a portfolio. The catch: free servers often go to sleep when idle, so the first request after a while takes 30 seconds or more. I found this out live in front of a panel.",
    [['mehak.arora', "the sleeping server during a demo is a rite of passage"],
     ['lakshmi.narayanan', "Open the site yourself five minutes before you present so it's awake. Simple and it works."],
     ['ananya.iyer', "Also have a screen recording of the demo as a backup. Wifi in presentation rooms is never good."]], 9],
  ['omkar.jadhav', 'Career Launchpad', 'Portfolio swap for junior design roles?',
    "Applying for junior product design roles. One-page resume, four case studies. Every rejection is a form email, so I can't tell which part is failing. Anyone up for a 20 minute portfolio swap and honest critique?",
    [['harsh.vardhan', "Down. Mine needs it too. Messaging you."],
     ['arjun.nair', "Four might be one too many. Lead with the one where you changed a decision because of research or data."],
     ['divya.rathore', "Make the first two lines of each case study say what the problem was and what changed. Recruiters skim."]], 10],
  ['pooja.hegde', 'Money Matters', 'Spending tracker apps vs a spreadsheet',
    "Tried three apps this year and quit each within a month. Back to a sheet with six categories. Is anyone actually sticking with an app long term?",
    [['fatima.sheikh', "I log in Money Matters here once a day before bed. Takes a minute. I think I stick with it because it's boring, no streaks or badges."],
     ['vihaan.malhotra', "sheet. the moment an app categorises something wrong I stop trusting it"],
     ['yash.thakur', "Six categories is the trick. I had nineteen and gave up in a week."]], 11],
  ['aryan.saxena', 'Study Hall', 'How many hours do you actually study on a normal day?',
    "Not exam week, a normal week. I feel guilty at three hours, but I keep seeing people online claim ten.",
    [['sneha.patil', "About four focused hours. Anyone claiming ten every day is counting time sitting near a book."],
     ['karthik.subramanian', "I count pomodoros. A good day is seven or eight of them, which is under four hours."],
     ['varun.mishra', "Depends what you count. Lectures plus labs plus self study, maybe 7 or 8. Pure self study, 2 or 3 on weekdays."]], 12],
  ['riya.kapoor', 'Tech Talk', 'What project actually got you an interview?',
    "Not a todo app. Curious which projects made a recruiter reply.",
    [['ananya.iyer', "A tool that turned my bank statement exports into a monthly report. Small, but I could talk about edge cases for ages and that's what the interviewer kept asking about."],
     ['siddharth.joshi', "a plant watering thing on an esp32 that sends me a message when the soil is dry. anything that physically works gets attention"],
     ['simran.kaur', "Three small pull requests to an open source library I used. The maintainer's review comments taught me more than a course."]], 13],
  ['kavya.menon', 'Career Launchpad', 'Masters right after undergrad, or work first?',
    "Getting mixed advice. Family wants me to go now. People a few years ahead say two years of work makes the degree worth more and the application stronger. Field is architecture, if that matters.",
    [['divya.rathore', "In architecture especially, working first changes what you even want to specialise in. I worked 18 months and my statement of purpose became much more specific."],
     ['nikhil.bhat', "Run the numbers too. Interest on a loan for a two year programme versus saving for two years first is a real difference."],
     ['aisha.khan', "Some programmes care about work experience, some don't. Their class profile pages usually list the average years of experience."]], 14],
  ['tanvi.agarwal', 'Student Life', 'Moving to a new city for an internship. What do you wish you had known?',
    "Starting a six month internship in January in a city where I know nobody. First time living alone.",
    [['zoya.siddiqui', "Don't sign for a flat before you land. Stay somewhere short term for two weeks and try the commute first."],
     ['pranav.rao', "Budget 1.5x what you planned for the first month. Deposit, buckets, curtains, a pressure cooker. It adds up."],
     ['mehak.arora', "Make one friend outside work in the first month. It gets lonely around week three."]], 15],
  ['shreya.das', 'Money Matters', 'Pricing old textbooks: what is fair?',
    "Got a stack of first and second year books to sell before I graduate. Listing them here, but I have no idea how to price them. 40% of the printed price?",
    [['tenzin.dorjee', "30 to 50% depending on condition. Older editions drop fast once a new one is out."],
     ['rahul.deshpande', "Bundle the ones people need together. Sold mine much faster that way."]], 16],
  ['nikhil.bhat', 'Career Launchpad', 'I run mock interviews. The three mistakes I see most',
    "I've done around 40 mock product and analyst interviews with people on here. The same three things come up. One: answering a different, easier question than the one asked. Two: no number anywhere in a project story. Three: no questions at the end, or only 'what's the culture like'. Ask about what a good first three months looks like instead.",
    [['omkar.jadhav', "The first one hurts. I do this every time I'm nervous."],
     ['yash.thakur', "'What does a good first three months look like' is a great question to steal."],
     ['gaurav.pandey', "Can you post the case prompts you use? Even three would help."],
     ['nikhil.bhat', "Will put a few in a post next week."]], 7],
  ['zoya.siddiqui', 'Career Launchpad', 'Recording a podcast episode about first jobs. Looking for guests',
    "30 minutes, online, about your first job or internship: how you found it, what surprised you, what you'd tell someone starting. Any field, any country. Not looking for success stories only, the messy ones are better.",
    [['tanvi.agarwal', "I'll do it once I'm a month into my internship. Will have plenty of mess by then."],
     ['kunal.bose', "Happy to edit the audio if you need someone."]], 17],
  ['gaurav.pandey', 'Study Hall', 'A study group that actually lasted a whole term',
    "Five of us, one rule: every session starts with each person saying what they finished since last time, two minutes max. Nobody wants to say 'nothing' three weeks in a row. That's all it took.",
    [['neha.gupta', "Public accountability, simple and slightly terrifying. Love it."],
     ['aryan.saxena', "trying this with my maths group, we keep dying after week two"]], 18],
  ['fatima.sheikh', 'Money Matters', 'Bookkeeping for small businesses as a side job: how I started',
    "Started with my uncle's shop: recording sales and expenses every week and sending a one-page summary each month. He referred a friend, and now I have two clients paying ₹3,000 each a month. You don't need a degree for basic bookkeeping, you need to be reliable and tidy.",
    [['meera.pillai', "This is such a good student side job and nobody talks about it."],
     ['pooja.hegde', "Which software do your clients use? Or is it all sheets?"],
     ['fatima.sheikh', "One uses sheets, the other uses accounting software their CA set up. Learned it on the job."]], 19],
  ['simran.kaur', 'Tech Talk', 'Your first open source pull request is smaller than you think',
    "Mine fixed a typo in an error message. Second one added a missing test. Third was an actual bug fix. Look for issues labelled 'good first issue' and read the contributing guide before you touch anything. Maintainers are nicer than Twitter makes them look.",
    [['dev.choudhary', "The contributing guide part is real. My first PR got closed because I didn't run the linter."],
     ['priya.venkatesh', "Documentation fixes count. Half the projects I use have docs that are a version behind."]], 20],
  ['divya.rathore', 'Career Launchpad', 'Architecture portfolio tips from someone who just got in',
    "Admitted to two urban design masters this year. What I'd tell my past self: 25 pages beats 60, lead with your strongest project not your oldest, show process sketches not just final renders, and write one line under each image saying what decision it shows.",
    [['kavya.menon', "Saving this. I'm at 48 pages and was proud of it."],
     ['aisha.khan', "Process sketches are such a good point. Final renders all look the same after a while."]], 21],
  ['varun.mishra', 'Study Hall', 'Stop highlighting, start closing the book',
    "Every student I tutor highlights, rereads, and feels productive. Rereading feels like learning because it's familiar. Close the book and write down everything you remember about the section, then check. It's uncomfortable and it works much better.",
    [['sneha.patil', "Recall practice. It's in every study skills paper and still nobody does it."],
     ['rohan.kulkarni', "I make students explain it out loud to me without notes. The gaps show up immediately."]], 22]
];

/* New listings: [owner, ...fields] */
const NEW_GIGS = [
  ['yash.thakur', 'Review my resume for data analyst roles', 'Writing', 800, 'Remote', "Looking for someone who's been through data analyst hiring recently. Mark up my resume with comments, then a 20 minute call to go through it. One internship and one capstone project so far."],
  ['dev.choudhary', 'Mock technical interview, backend (45 minutes)', 'Coding', 1200, 'Remote', "One mock round over video: a medium-level problem in Python or Java and a few system design questions. Written feedback afterwards. My interviews start in three weeks."],
  ['riya.kapoor', 'Proofread my statement of purpose (MS Computer Science)', 'Writing', 1500, 'Remote', "About 1,000 words, applying in the US and Germany. Tighten it and flag anything vague. I don't want a rewrite, it should still sound like me."],
  ['aisha.khan', 'Translate a 6-page research summary into Spanish', 'Writing', 3500, 'Remote', "Plain academic English with some environmental science terms. Glossary provided. Needed within 10 days."],
  ['harsh.vardhan', 'Turn my Figma portfolio into a simple website', 'Coding', 4000, 'Remote', "Four pages, mostly images and text, needs to look right on phones. Plain HTML and CSS is perfect. I'll handle the domain."],
  ['pranav.rao', 'Clean up a 12-slide case competition deck', 'Design', 2500, 'Remote', "Content and a rough deck are ready. Make it clean and consistent in three days. Fonts and colours are up to you."],
  ['sneha.patil', 'Edit a 4-minute explainer on photosynthesis', 'Video', 3000, 'Remote', "For students around 14 years old. Raw footage and a script are ready. Simple captions and a few labelled diagrams."],
  ['varun.mishra', 'Write 20 intro statistics practice questions with solutions', 'Writing', 2000, 'Remote', "Mix of multiple choice and short answer, with worked solutions. Probability, distributions, hypothesis testing. First-year university level."],
  ['rohan.kulkarni', 'Set up a Notion study planner for my students', 'Other', 1500, 'Remote', "Weekly planner, a homework tracker and a page per student. I'll share examples of what I like."],
  ['kunal.bose', 'Rewrite my LinkedIn headline and About section', 'Writing', 900, 'Remote', "Freelance video editor trying to land steadier clients. Current version is a list of software. Want it to say who I help and how."]
];
const NEW_TUTORS = [
  ['rohan.kulkarni', 'SAT Math', 'Competitive exams', 600, 'Online', 'Weekday evenings and weekends'],
  ['saanvi.reddy', 'IELTS Writing (Task 1 and 2)', 'Competitive exams', 700, 'Online', 'Mornings and weekends'],
  ['ananya.iyer', 'Python and data structures from scratch', 'College', 500, 'Online', 'Weekends'],
  ['ishita.banerjee', 'AP and IB Physics', 'School', 650, 'Online', 'Weekday evenings'],
  ['meera.pillai', 'Excel for finance and accounting', 'College', 400, 'Online', 'Flexible'],
  ['vihaan.malhotra', 'Econometrics and Stata', 'College', 550, 'Online', 'Tuesday and Thursday evenings'],
  ['karthik.subramanian', 'Video editing in DaVinci Resolve', 'College', 450, 'Online', 'Weekends'],
  ['zoya.siddiqui', 'Spoken English and interview practice', 'College', 400, 'Online', 'Evenings'],
  ['lakshmi.narayanan', 'React and modern JavaScript', 'College', 600, 'Online', 'Weekends'],
  ['nandini.krishnan', 'Application essays for undergraduate admissions', 'School', 700, 'Online', 'Flexible, two weeks notice before deadlines']
];
const NEW_PRODUCTS = [
  ['rohan.kulkarni', 'TI-84 Plus graphing calculator', 'Electronics', 4500, 'Good', "Works perfectly, fresh batteries. Allowed in most exams that permit graphing calculators. Cover included."],
  ['saanvi.reddy', 'Kindle Paperwhite (11th gen)', 'Electronics', 6500, 'Like new', "Bought last year, used for maybe 20 books. Comes with a case and the cable."],
  ['sneha.patil', 'Campbell Biology, 12th edition', 'Books', 1800, 'Good', "Some highlighting in the first 10 chapters, otherwise clean. Heavy, so pick-up preferred."],
  ['aditya.chatterjee', 'Noise-cancelling headphones', 'Electronics', 5000, 'Good', "About a year old. Battery still lasts most of a week. Selling because I switched to earbuds."],
  ['riya.kapoor', 'GRE official guide + quant practice book', 'Books', 1200, 'Like new', "Took the test, done with them. Barely written in."],
  ['siddharth.joshi', 'Arduino starter kit (mostly unused)', 'Electronics', 1500, 'Like new', "Uno board, breadboard, sensors and jumper wires. Bought for a course and used two parts."],
  ['simran.kaur', 'Introduction to Algorithms (CLRS), 3rd edition', 'Books', 1400, 'Good', "Spine is a bit worn, pages are fine. The one textbook I actually opened every week."],
  ['lakshmi.narayanan', '24-inch monitor', 'Electronics', 6000, 'Good', "1080p, HDMI cable included. Small scratch on the stand, screen is perfect."]
];
const NEW_OPPORTUNITIES = [
  ['nikhil.bhat', 'Remote Data Analyst Intern', 'Northwind Analytics', 'Internship', 'Remote', 20000, 12, "Three months, about 20 hours a week. Clean survey data and build dashboards for nonprofit clients. SQL plus Python or R."],
  ['simran.kaur', 'Open Source Mentorship Cohort', 'Lightwork Collective', 'Fellowship', 'Remote', 15000, 20, "Twelve weeks pairing students with maintainers of open source projects. Monthly stipend. You should have made at least one pull request before."],
  ['vihaan.malhotra', 'Research Assistant, Climate Policy', 'Meridian Policy Lab', 'Research', 'Remote', 18000, 16, "Help compile datasets on city-level climate policies and write short summaries. Comfortable with spreadsheets and reading reports."],
  ['rohan.kulkarni', 'Online Maths Tutor (ages 11 to 16)', 'BrightPath Learning', 'Part-time', 'Remote', 12000, 9, "Six to eight hours a week, evenings in your time zone. Small groups of three to five students."],
  ['omkar.jadhav', 'UX Research Intern', 'Fieldnote Studio', 'Internship', 'Remote', 22000, 25, "Plan and run user interviews for a learning app, then synthesise findings with the design team. Portfolio or a research sample required."],
  ['nandini.krishnan', 'Writer, Study Abroad Guides', 'Waypoint Admissions', 'Part-time', 'Remote', 10000, 14, "Write practical guides on applications, visas and costs for different countries. Ten hours a week, edited by a senior writer."]
];
const NEW_COMPETITIONS = [
  ['pranav.rao', 'Global Case Challenge: Sustainable Supply Chains', 'Harbor Business Society', 'Case study', 50000, 18, 'Online', "Teams of three or four. Round one is a written proposal, finalists present to a panel over video."],
  ['mehak.arora', '48-Hour EdTech Hackathon', 'OpenClass Foundation', 'Hackathon', 75000, 11, 'Online', "Build something that helps people learn. Solo or teams of up to four, any stack, judged on a working demo."],
  ['neha.gupta', 'Student Short Story Prize (under 3,000 words)', 'Inkwell Review', 'Other', 20000, 30, 'Online', "Open theme. One entry per person. Winning stories are published online with a short interview."],
  ['ananya.iyer', 'Air Quality Data Visualisation Challenge', 'Clearsky Data', 'Coding', 30000, 22, 'Online', "Use the open dataset provided to tell one clear story about air quality. Judged on accuracy and clarity, not flashiness."]
];
const NEW_STARTUPS = [
  ['nikhil.bhat', 'MockMate', 'EdTech', 'Prototype', "Peer mock interviews matched by role and time zone, with a feedback form that takes two minutes, not twenty.", 'Backend developer, someone who has hired before'],
  ['sneha.patil', 'Fairshare Tutors', 'Social impact', 'Early revenue', "Pay-what-you-can tutoring for school students, funded by tutors' full-price sessions.", 'Tutors for maths and science, a part-time ops person'],
  ['kunal.bose', 'Cutroom', 'SaaS', 'Idea', "A simple review tool for video editors and clients: timestamped comments, version history, approvals.", 'Frontend developer']
];

/* -------------------------------- Apply ---------------------------------- */
async function applyContent(c) {
  const { rows: users } = await c.query("select id, split_part(email, '@', 1) as handle, name from public.users where email like $1", [`%@${DOMAIN}`]);
  const id = Object.fromEntries(users.map(u => [u.handle, u.id]));
  const nameOf = Object.fromEntries(users.map(u => [u.handle, u.name]));
  const ids = users.map(u => u.id);
  const who = h => { if (!id[h]) throw new Error(`community member missing: ${h}`); return id[h]; };
  const ago = (days, hours = 0) => new Date(Date.now() - days * 86400000 - hours * 3600000);
  const ahead = days => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
  const stats = { rewritten: 0, removedComments: 0, posts: 0, comments: 0, listings: 0 };

  // 1. Bios
  for (const [h, bio] of Object.entries(BIOS)) {
    if (!id[h]) continue;
    stats.rewritten += (await c.query('update public.users set bio=$2 where id=$1', [id[h], bio])).rowCount;
  }
  // 2. Posts written by the community: new wording, generic comments replaced by real ones
  stats.removedComments = (await c.query('delete from public.post_comments where user_id=any($1) and body=any($2)', [ids, OLD_COMMENTS])).rowCount;
  for (const [oldTitle, community, title, body] of POST_REWRITES) {
    const { rows } = await c.query('update public.posts set title=$3, community=$4, body=$5 where owner_id=any($1) and title=$2 returning id, created_at', [ids, oldTitle, title, community, body]);
    stats.rewritten += rows.length;
    for (const post of rows) {
      for (const [i, [h, text]] of (REWRITE_COMMENTS[title] || []).entries()) {
        if (!id[h]) continue;
        await c.query('insert into public.post_comments(post_id,user_id,body,created_at) values($1,$2,$3,$4)', [post.id, id[h], text, new Date(new Date(post.created_at).getTime() + (i + 1) * 3 * 3600000)]);
        stats.comments += 1;
      }
    }
  }
  // 3. Listings: campus-specific or real-company wording replaced
  for (const [oldT, newT, desc] of LISTING_REWRITES.gigs) stats.rewritten += (await c.query('update public.gigs set title=$3, description=$4 where owner_id=any($1) and title=$2', [ids, oldT, newT, desc])).rowCount;
  for (const [oldT, newT, desc] of LISTING_REWRITES.products) stats.rewritten += (await c.query('update public.products set title=$3, description=$4 where owner_id=any($1) and title=$2', [ids, oldT, newT, desc])).rowCount;
  for (const [oldN, newN, desc, looking] of LISTING_REWRITES.startups) stats.rewritten += (await c.query('update public.startups set name=$3, description=$4, looking_for=$5 where owner_id=any($1) and name=$2', [ids, oldN, newN, desc, looking])).rowCount;
  for (const [oldT, newT, org, loc, desc] of LISTING_REWRITES.opportunities) stats.rewritten += (await c.query('update public.opportunities set title=$3, organization=$4, location=$5, description=$6 where owner_id=any($1) and title=$2', [ids, oldT, newT, org, loc, desc])).rowCount;
  for (const [oldT, newT, org, desc] of LISTING_REWRITES.competitions) stats.rewritten += (await c.query('update public.competitions set title=$3, organizer=$4, description=$5 where owner_id=any($1) and title=$2', [ids, oldT, newT, org, desc])).rowCount;
  for (const [oldB, newB] of CHAT_REWRITES) stats.rewritten += (await c.query('update public.messages set body=$3 where sender_id=any($1) and body=$2', [ids, oldB, newB])).rowCount;
  for (const table of ['proposals', 'enquiries', 'tutoring_requests']) {
    for (const [oldR, newR] of DECLINE_REWRITES) stats.rewritten += (await c.query(`update public.${table} set decline_reason=$2 where decline_reason=$1`, [oldR, newR])).rowCount;
  }
  // The "Campus Life" discussion category is now "Student Life" (applies to every post in it).
  stats.rewritten += (await c.query("update public.posts set community='Student Life' where community='Campus Life'")).rowCount;
  // The original demo accounts, if they exist on this database.
  const { rows: demo } = await c.query("select id from public.users where email like '%@demo.savant.app'");
  const demoIds = demo.map(r => r.id);
  if (demoIds.length) {
    const d = DEMO_REWRITES;
    for (const [oldT, newT, desc] of d.gigs) stats.rewritten += (await c.query('update public.gigs set title=$3, description=$4 where owner_id=any($1) and title=$2', [demoIds, oldT, newT, desc])).rowCount;
    for (const [oldT, newT, desc] of d.products) stats.rewritten += (await c.query("update public.products set title=$3, description=$4 where owner_id=any($1) and title=$2", [demoIds, oldT, newT, desc])).rowCount;
    for (const [oldT, newT, org, loc, desc] of d.opportunities) stats.rewritten += (await c.query('update public.opportunities set title=$3, organization=$4, location=$5, description=$6 where owner_id=any($1) and title=$2', [demoIds, oldT, newT, org, loc, desc])).rowCount;
    for (const [oldT, newT, org, desc] of d.competitions) stats.rewritten += (await c.query('update public.competitions set title=$3, organizer=$4, description=$5 where owner_id=any($1) and title=$2', [demoIds, oldT, newT, org, desc])).rowCount;
    for (const [oldN, newN, desc, looking] of d.startups) stats.rewritten += (await c.query('update public.startups set name=$3, description=$4, looking_for=$5 where owner_id=any($1) and name=$2', [demoIds, oldN, newN, desc, looking])).rowCount;
    for (const [title, body] of d.posts) stats.rewritten += (await c.query('update public.posts set body=$3 where owner_id=any($1) and title=$2', [demoIds, title, body])).rowCount;
  }

  // 4. New posts with comment threads and votes
  for (const [i, [h, community, title, body, comments, days]] of NEW_POSTS.entries()) {
    const created = ago(days, (i * 7) % 20);
    const { rows } = await c.query('insert into public.posts(owner_id,title,community,body,created_at) values($1,$2,$3,$4,$5) returning id', [who(h), title, community, body, created]);
    stats.posts += 1;
    for (const [j, [ch, text]] of comments.entries()) {
      await c.query('insert into public.post_comments(post_id,user_id,body,created_at) values($1,$2,$3,$4)', [rows[0].id, who(ch), text, new Date(created.getTime() + (j + 1) * (2 + (i % 3)) * 3600000)]);
      stats.comments += 1;
    }
    // Votes: a fixed, varied number of community members (never the author).
    const votes = 3 + ((i * 7) % 14);
    for (const voter of ids.filter(v => v !== id[h]).slice(i % 5, i % 5 + votes)) {
      await c.query('insert into public.post_votes(post_id,user_id) values($1,$2) on conflict do nothing', [rows[0].id, voter]);
    }
  }
  // 5. New listings
  for (const [i, [h, title, category, budget, location, description]] of NEW_GIGS.entries()) {
    await c.query('insert into public.gigs(owner_id,title,category,budget,location,description,created_at) values($1,$2,$3,$4,$5,$6,$7)', [who(h), title, category, budget, location, description, ago(1 + i * 2)]);
    stats.listings += 1;
  }
  for (const [i, [h, subject, level, rate, mode, availability]] of NEW_TUTORS.entries()) {
    await c.query('insert into public.tutors(owner_id,name,subject,level,rate,mode,availability,created_at) values($1,$2,$3,$4,$5,$6,$7,$8)', [who(h), nameOf[h], subject, level, rate, mode, availability, ago(2 + i * 3)]);
    stats.listings += 1;
  }
  for (const [i, [h, title, category, price, condition, description]] of NEW_PRODUCTS.entries()) {
    await c.query('insert into public.products(owner_id,title,category,price,city,condition,description,created_at) select $1,$2,$3,$4,coalesce(nullif(u.city,\'\'),\'Online\'),$5,$6,$7 from public.users u where u.id=$1',
      [who(h), title, category, price, condition, description, ago(1 + i * 2)]);
    stats.listings += 1;
  }
  for (const [h, title, org, type, location, stipend, days, description] of NEW_OPPORTUNITIES) {
    await c.query("insert into public.opportunities(owner_id,title,organization,type,location,stipend,deadline,description,status) values($1,$2,$3,$4,$5,$6,$7,$8,'Approved')", [who(h), title, org, type, location, stipend, ahead(days), description]);
    stats.listings += 1;
  }
  for (const [h, title, org, category, prize, days, mode, description] of NEW_COMPETITIONS) {
    await c.query("insert into public.competitions(owner_id,title,organizer,category,prize,deadline,mode,description,status) values($1,$2,$3,$4,$5,$6,$7,$8,'Approved')", [who(h), title, org, category, prize, ahead(days), mode, description]);
    stats.listings += 1;
  }
  for (const [i, [h, name, category, stage, description, looking]] of NEW_STARTUPS.entries()) {
    await c.query('insert into public.startups(owner_id,name,founder,category,stage,description,looking_for,members,created_at) values($1,$2,$3,$4,$5,$6,$7,$8,$9)', [who(h), name, nameOf[h], category, stage, description, looking, 2 + i, ago(5 + i * 4)]);
    stats.listings += 1;
  }
  return stats;
}

/** Apply the content update once. Safe to call on every start-up. */
async function ensureContent() {
  if (process.env.SEED_COMMUNITY === 'false') return null;
  const { pool, withTransaction } = require('./db');
  const { rows: done } = await pool.query('select 1 from public.app_seed_versions where name=$1', [VERSION]);
  if (done.length) return null;
  const { rows: n } = await pool.query('select count(*)::int as n from public.users where email like $1', [`%@${DOMAIN}`]);
  if (n[0].n < 40) return null; // the community has not been added (or was removed)
  return withTransaction(async c => {
    const stats = await applyContent(c);
    await c.query('insert into public.app_seed_versions(name) values($1)', [VERSION]);
    return stats;
  });
}

module.exports = { ensureContent, CONTENT_VERSION: VERSION };
