/*
  SITE DATA
  ---------
  The "Projects" section is built from this file, and so are the résumé and
  Devpost links. Edit the text here, save and refresh the page. You never need
  to touch index.html to add or change a project.

  HOW TO ADD A PROJECT
  1. Copy one whole { ... } block from `featured` below, including the comma
     after the closing brace. Paste it where you want it to appear (the order
     in this file is the order on the page) and change the text.
  2. Give it a new `id`: lowercase letters, numbers and hyphens only.
     The id becomes the direct link to the case study: yoursite/#your-id
  3. Save and refresh. If the page shows an error box instead of projects, a
     comma or a quote is missing near the line you just edited.

  FIELDS
    id          Unique, lowercase-with-hyphens. Do not reuse a section name
                (projects, research, experience, hackathons, about, contact).
    title       Project name.
    status      "shipped", "award" or "progress". Sets the badge style.
    statusLabel Optional badge text. Leave "" for Shipped / Award / In progress.
    context     Small line under the title: where, when, solo or team.
    hook        One sentence. This is what a skimming reader sees.
    role        What YOU did. Always fill this in, especially for team projects.
    tags        Tech tags. Four or five is plenty.
    links       Links on the card. A link with url: "" stays hidden until you
                paste the address in.
    image       Card picture. With src: "" nothing shows on the live site, and
                an empty labelled slot shows when you preview on your computer.
                Recommended: 1600 x 1000 px (16:10), JPG or WebP, under 300 KB.
    gallery     Pictures for the case study, same size as above. A demo GIF
                works (keep it under 3 MB), and so does an .mp4 or .webm clip.
                Up to three looks best.
    note        Optional highlighted box, shown on the card and in the case study.
    caseStudy   Four parts, each a list of paragraphs. A paragraph that starts
                with "- " becomes a bullet point.
    teaser      Optional. The one sentence shown on the project's glass card in
                the zoom. Without it, the first sentence of `hook` is used.
    facts       Optional. Short labelled lines at the top of the case study:
                [{ label: "Paper", value: "..." }, ...]
    results     Optional. Adds a "First results" part to the case study:
                { image: { src, alt, caption }, link: { label, url } }.
                Leave src and url "" and it says there are no results yet.
    level       Optional. Puts the project on a glass card in the zoom at the
                top of the page: "hand" (the whole hand), "signals" (muscle
                and nerve), "neuron" (one nerve cell) or "dna" (the helix
                inside the nucleus). Leave it out and the project only
                appears in the Projects list. It always appears in the
                Projects list too.

  PICTURES THAT ARE NOT THERE YET
    A path can be written before the file exists. Until the file is added,
    the picture simply does not show.

  UNFINISHED NOTES
    A note in square brackets and capitals, such as [PAPER TITLE], gets a
    yellow highlight and is counted in the bar you see while previewing.

  QUOTES
    To put a double quote inside text, write \" (backslash, then the quote).
*/

window.PORTFOLIO = {
  /*
    SITE-WIDE LINKS
    Leave a value as "" and its links stay hidden on the page.
  */
  site: {
    // Put your résumé PDF in the assets folder, then write its path here,
    // for example "assets/Taha-El-Ghadi-Resume.pdf".
    resume: "assets/Taha_El_Ghadi_Resume_Web.pdf",
    // The address of your Devpost profile, for example "https://devpost.com/yourname".
    devpost: "https://devpost.com/2talltooha",
    // Optional photo for the About section. Save a portrait as
    // assets/img/about/taha.jpg (800 x 1000 px, under 200 KB) and write that path in src.
    photo: {
      src: "",
      alt: "Taha El Ghadi",
    },
  },

  featured: [
    /* ------------------------------------------------------------------ */
    {
      id: "stillwave",
      title: "Stillwave",
      level: "signals",
      status: "shipped",
      statusLabel: "",
      context: "Hack Western 13 · Nov 2026 · Solo",
      teaser: "A bedside radar orb that tracks breathing during sleep and flags possible pauses, with nothing to wear and no camera.",
      hook: "The radar's built-in apnea counter stayed at 0 during deliberate breath holds, so I investigated what the sensor actually measured and built my own breathing-dip detector. It caught 8 of 8 breath holds with 1 false alert in a 15-minute test on myself. Stillwave is the bedside orb it runs in: 60 GHz radar, nothing to wear and no camera.",
      role: "Built solo: the wiring, ESP32 firmware, FastAPI server, detection logic, web dashboard and 3D-printed orb. It advanced through all three judging rounds at Hack Western 13.",
      tags: ["ESP32", "60 GHz mmWave radar", "C++ (Arduino)", "Python", "FastAPI"],
      links: [
        { label: "GitHub", url: "https://github.com/2talltooha/stillwave" },
        { label: "Devpost", url: "https://devpost.com/software/stillwave-z1tdqo" },
      ],
      // Both pictures stay hidden until their files are added.
      image: {
        src: "assets/img/projects/stillwave-orb.jpg",
        alt: "The Stillwave orb.",
      },
      gallery: [
        {
          src: "assets/img/projects/stillwave-report.png",
          alt: "Screenshot of the morning report Stillwave sends after a night.",
          caption: "The morning report: a short plain-language summary of the night.",
        },
      ],
      caseStudy: {
        problem: [
          "Checking someone's breathing overnight usually means wearing something, such as a chest belt, a nasal sensor or a watch, or pointing a camera at the bed. I wanted to see how much a small radar module on a nightstand could pick up with neither.",
        ],
        built: [
          "Stillwave is a bedside unit: an ESP32 reading a DFRobot C1001 60 GHz mmWave radar, inside an orb I designed and 3D-printed. A FastAPI server saves every session to CSV and streams breathing rate and sleep state to a live web dashboard over WebSockets.",
          "Ten minutes after I get up, it sends a short plain-language summary of the night to my phone. Gemini writes the summary under guardrails, so it describes the night and never diagnoses.",
          "I built it solo at Hack Western 13 in November 2026.",
        ],
        how: [
          "The radar sits about a metre from the bed. From its readings the server labels each moment as nobody, moving, breathing or paused.",
          "My first plan was to rely on the radar's built-in sleep features, and testing ruled that out. Its breathing rate is a slow average, about one reading every 6 seconds, and it never dropped to zero during a breath hold. Its breathing-waveform output stayed flat and its apnea counter stayed at 0.",
          "What the data did show was a sharp drop in the rate around each hold. So Stillwave flags a \"breathing dip\" when the rate falls by 6 or more breaths per minute within 30 seconds while the person is lying still.",
        ],
        learned: [
          "These numbers are from a one-night self-test, not a validated accuracy study. In a 15-minute session on myself, the dip detector caught 8 of 8 deliberate breath holds, most of them 25 to 40 seconds long, with 1 false alarm. It also recorded 6.5 hours of my own sleep.",
          "The limits matter more than the hit rate. All of the testing was on one person, on one night. A normal slow-down in breathing looks the same as a hold, and the detector flags more when I'm awake and fidgeting, so a dip count is not an apnea count. Stillwave has not been compared against a reference sensor, and it is not a medical device.",
          "What I took from it: test what a sensor really outputs before designing around its listed features. The features I planned to rely on never fired, and the usable signal was somewhere else.",
        ],
      },
    },

    /* ------------------------------------------------------------------ */
    {
      id: "aegis",
      title: "Aegis",
      level: "neuron",
      status: "award",
      statusLabel: "Market Master Award",
      context: "OpenClaw Hack Toronto · May 2026",
      teaser: "A WhatsApp medication agent: a patient sends a photo or a text, and a caregiver sees the structured record.",
      hook: "A medication support agent that lives in WhatsApp: a patient sends a photo of a medication or a text, and a caregiver sees the structured record on a dashboard.",
      role: "Team member on a 6-person team. First hackathon. Contributed to the idea, parts of the backend and frontend, and the pitch and demo.",
      tags: ["FastAPI", "Twilio (WhatsApp)", "Claude vision", "SQLite", "React"],
      links: [
        { label: "GitHub", url: "https://github.com/muhammadbinuc-cpu/OpenClaw-Hack--Elder-Agent" },
      ],
      image: {
        src: "",
        alt: "A WhatsApp conversation with Aegis next to the caregiver dashboard.",
      },
      gallery: [
        { src: "", alt: "", caption: "" },
      ],
      caseStudy: {
        problem: [
          "Aegis is a medication support agent in WhatsApp. A patient sends a photo of a medication or a text, and a caregiver sees the structured record on a dashboard.",
        ],
        built: [
          "Built by a team of six at OpenClaw Hack Toronto in May 2026. It won the Market Master Award at Toronto Tech Week.",
        ],
        how: [],
        learned: [],
      },
    },

    /* ------------------------------------------------------------------ */
    {
      id: "tremor-stabilizer",
      title: "Tremor-Cancelling Stabilizer",
      level: "hand",
      status: "progress",
      statusLabel: "",
      context: "In progress · Solo",
      teaser: "In progress: ESP32 firmware that filters 4-8 Hz hand tremor out of IMU readings before they drive a servo.",
      hook: "In progress. ESP32 firmware that fuses IMU accelerometer and gyro data and applies a 4th-order Butterworth low-pass filter to remove 4-8 Hz hand tremor before driving a servo. Proof of concept for a bench-mounted assistive soldering arm for people with tremor.",
      role: "Solo. In progress.",
      tags: ["ESP32", "C++", "MPU-6500 IMU", "OLED", "Python", "NumPy", "Matplotlib"],
      links: [
        { label: "GitHub", url: "https://github.com/2talltooha/tremor-stabilizer" },
      ],
      image: {
        src: "assets/img/projects/tremor-stabilizer.png",
        alt: "Python simulation of a 4th-order Butterworth low-pass filter cutting a 5 Hz tremor.",
      },
      gallery: [
        {
          src: "assets/img/projects/tremor-stabilizer.png",
          alt: "Python simulation of a 4th-order Butterworth low-pass filter cutting a 5 Hz tremor.",
          caption: "Python simulation. 32 dB reduction of a 5 Hz tremor, about 200 ms lag. Not a hardware result.",
        },
      ],
      caseStudy: {
        problem: [
          "In progress. A proof of concept for a bench-mounted assistive soldering arm for people with tremor.",
        ],
        built: [
          "ESP32 firmware that fuses MPU-6500 accelerometer and gyro data, then applies a 4th-order Butterworth low-pass filter to remove 4-8 Hz hand tremor before driving a servo.",
        ],
        how: [
          "The filter is validated in a Python simulation: 32 dB reduction of a 5 Hz tremor, with about 200 ms of lag. I also built serial data logging and spectral analysis (Welch PSD) tools for hardware testing.",
        ],
        learned: [
          "Those numbers are from the simulation, not from the servo on the bench. The hardware test tools are built. The arm is not finished.",
        ],
      },
    },

        /* ------------------------------------------------------------------ */
    {
      id: "rnaseq-reanalysis",
      title: "RNA-seq reanalysis",
      level: "dna",
      status: "progress",
      statusLabel: "",
      context: "",
      teaser: "In progress: reanalysing a public RNA-seq dataset with DESeq2 and comparing against the original paper.",
      hook: "In progress: reanalysing a public RNA-seq dataset with DESeq2 and comparing against the original paper.",
      role: "",
      tags: ["R", "DESeq2"],
      links: [],
      image: {
        src: "",
        alt: "",
      },
      gallery: [
        { src: "", alt: "", caption: "" },
      ],
      // Fill in the bracketed notes. They show highlighted while you preview.
      facts: [
        { label: "Paper", value: "[PAPER TITLE]" },
        { label: "Dataset", value: "[ACCESSION]" },
        { label: "Comparison I'm reproducing", value: "[COMPARISON]" },
        { label: "Method", value: "DESeq2 in R" },
        { label: "Status", value: "In progress" },
      ],
      // A plot or a notebook link, once there is one.
      results: {
        image: { src: "", alt: "", caption: "" },
        link: { label: "Notebook", url: "" },
      },
      caseStudy: {
        problem: [],
        built: [],
        how: [],
        learned: [],
      },
    },

    /* ------------------------------------------------------------------ */
    {
      id: "localjobscout",
      title: "LocalJobScout CLI",
      level: "dna",
      status: "shipped",
      statusLabel: "",
      context: "Personal tool · 2026 · Solo",
      teaser: "A command-line tool that ranks job postings against my résumé and checks drafted cover letters for claims it doesn't support.",
      hook: "A Python command-line tool that scrapes job boards, scores each posting against my résumé and drafts cover letters that are checked for claims my résumé doesn't support.",
      role: "Solo: the scrapers, the scoring, the cover-letter validator and a 577-test suite.",
      tags: ["Python", "TF-IDF", "SQLite", "Playwright", "pytest"],
      links: [
        { label: "GitHub", url: "https://github.com/2talltooha/localjobscout-cli" },
      ],
      image: {
        src: "",
        alt: "LocalJobScout in a terminal, showing a ranked list of job postings.",
      },
      gallery: [
        { src: "", alt: "", caption: "" },
      ],
      caseStudy: {
        problem: [
          "Entry-level research, lab and clinical postings around Waterloo are spread over national job boards, university career pages and hospital sites. I wanted one ranked list instead of a dozen tabs.",
          "I also wanted help drafting cover letters without the draft claiming experience I don't have.",
        ],
        built: [
          "A command-line tool with scrapers for 13 job boards. It runs on a schedule, removes duplicates, filters out postings I can't apply for and scores the rest against my résumé. Strong matches trigger a desktop notification. It drafts a tailored cover letter for any posting and tracks what I've applied to, all in a SQLite database on my own machine.",
          "Scoring and cover-letter rules are configurable per job category. The public version ships with four: general development, lab and research, retail and service, and admin.",
        ],
        how: [
          "Each source has its own scraper, and every scraper checks robots.txt and waits between requests. New postings pass through filters for province, seniority and required years of experience.",
          "Each remaining posting is scored against my résumé with TF-IDF cosine similarity, plus a boost for focus keywords. With an API key, a Claude model adds a suitability score from 0 to 1 and a one-sentence reason.",
          "Cover letters come from a template or from Claude. Either way, a validator checks the letter against a list of claims my résumé doesn't support, such as a certification or lab experience I don't have, and flags them before I read the draft.",
        ],
        learned: [
          "The test suite has 577 tests. The scraper tests run against saved HTML fixtures instead of live sites.",
          "Limits: a scraper breaks whenever its site changes its HTML. LinkedIn and Indeed often block automated requests, and then the tool returns nothing for them. TF-IDF matches words, not meaning, so a posting that describes my skills in different words scores low. And the validator only catches the kinds of claims on its list. It reduces invented qualifications. It can't rule them out.",
          "The idea I'd reuse elsewhere: check generated text against a source of truth before a person reads it.",
        ],
      },
    },
  ],

  /*
    SMALLER TOOLS
    The compact grid under the featured projects. These have no case study.
    Fields: title, text, tags, link (url: "" hides the link).
  */
  smallTools: [
    {
      title: "StudyLock",
      text: "Started as a Windows app that closes distracting programs until I finish a study task. StudyLock adds my phone: opening a distracting app there pings the PC, which escalates from a warning to an alarm to a timed lock.",
      tags: ["Python", "Windows", "iOS Shortcuts"],
      link: { label: "GitHub", url: "" },
    },
    {
      title: "CourseLink tracker",
      text: "A Chrome extension that pulls my assignments, quizzes and calendar events from CourseLink, Guelph's D2L site, into one dashboard. It reminds me 24 hours and 3 hours before each deadline and exports to my calendar. No backend: the data stays in my browser.",
      tags: ["JavaScript", "Chrome extension", "Brightspace API"],
      link: { label: "GitHub", url: "" },
    },
    {
      title: "StickyNotesApp",
      text: "A frameless checklist widget for Windows that shows only when the desktop is in view and hides when I switch to another app. Standard-library Python, so there are no packages to install.",
      tags: ["Python", "tkinter"],
      link: { label: "GitHub", url: "https://github.com/2talltooha/stickynoteapp" },
    },
  ],
};
