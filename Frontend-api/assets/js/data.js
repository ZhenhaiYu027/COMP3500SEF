/* Demo data for the multi-page frontend.
 * Mirrors the v2 single-file prototype (legacy/v2_standalone) so the visual
 * demo is unchanged after splitting it into pages. All names are fictional.
 */
(function () {
  "use strict";

  var now = new Date();
  var YEAR = now.getFullYear();

  function at(dayOffset, hour, minute) {
    var d = new Date(now);
    d.setDate(d.getDate() + dayOffset);
    d.setHours(hour, minute || 0, 0, 0);
    return d.toISOString();
  }

  function atTime(hour, minute) {
    return at(0, hour, minute);
  }

  var chairCandidates = [
    {
      id: "cand-chen", number: 1, name: "Emily Chen",
      college: "School of Computer Science", year: "Year 3",
      slogan: "Make every campus service responsive",
      manifesto: "Monthly student forums, a 7-day response target for campus issues, and open budgets for every student project.",
      accent: "#2f6f62"
    },
    {
      id: "cand-lin", number: 2, name: "Jason Lin",
      college: "Business School", year: "Year 2",
      slogan: "Give students their time back",
      manifesto: "Better shuttle schedules, a faster course-selection system, and more flexible dining hours for evening classes.",
      accent: "#a8742b"
    },
    {
      id: "cand-huang", number: 3, name: "Sophia Huang",
      college: "School of Social Sciences", year: "Year 4",
      slogan: "A more open, warmer campus",
      manifesto: "Expanded mental-health support, a peer mentoring network, and a yearly inclusion report for every school.",
      accent: "#a94b3f"
    },
    {
      id: "cand-zhou", number: 4, name: "Ethan Zhou",
      college: "School of Engineering", year: "Year 3",
      slogan: "Take ideas out of the lab",
      manifesto: "A student innovation fund, more cross-school projects, and an annual showcase for undergraduate research.",
      accent: "#4d5d8a"
    }
  ];

  var councilContests = [
    {
      id: "contest-chair",
      title: "Student Council President",
      kind: "single",
      instruction: "Choose one candidate. The candidate with the most votes wins.",
      options: chairCandidates.map(function (candidate) {
        return {
          id: "option-" + candidate.id,
          label: candidate.name,
          description: candidate.slogan,
          meta: "No. " + candidate.number + " · " + candidate.college + " · " + candidate.year,
          candidateId: candidate.id,
          accent: candidate.accent
        };
      })
    },
    {
      id: "contest-library",
      title: "Library Hours Referendum",
      kind: "yesno",
      instruction: "Choose one option. The result will be reviewed by the Campus Committee.",
      options: [
        {
          id: "option-yes", label: "Extend library hours",
          description: "Open the main library until midnight and add study space during exams.",
          meta: "For", candidateId: null, accent: "#2f6f62"
        },
        {
          id: "option-no", label: "Keep current hours",
          description: "Keep 07:00–23:00, prioritizing maintenance and night safety.",
          meta: "Against", candidateId: null, accent: "#8a5a44"
        }
      ]
    }
  ];

  var councilResults = {
    publishedAt: null,
    integrityCode: "SHA-256 · 9F2C 71A4 D08B 3E66",
    stats: { eligibleVoters: 8420, ballotsCast: 3026, turnout: 35.9, validVotes: 2930, blankVotes: 82, invalidVotes: 14 },
    contests: [
      {
        contestId: "contest-chair",
        title: "Student Council President",
        totalVotes: 2930,
        blankVotes: 96,
        options: [
          { id: "cand-chen", label: "Emily Chen", votes: 1120, percentage: 38.2, winner: true },
          { id: "cand-lin", label: "Jason Lin", votes: 890, percentage: 30.4, winner: false },
          { id: "cand-huang", label: "Sophia Huang", votes: 610, percentage: 20.8, winner: false },
          { id: "cand-zhou", label: "Ethan Zhou", votes: 310, percentage: 10.6, winner: false }
        ]
      },
      {
        contestId: "contest-library",
        title: "Library Hours Referendum",
        totalVotes: 2861,
        blankVotes: 165,
        options: [
          { id: "option-yes", label: "Extend library hours", votes: 2148, percentage: 75.1, winner: true },
          { id: "option-no", label: "Keep current hours", votes: 713, percentage: 24.9, winner: false }
        ]
      }
    ],
    byConstituency: []
  };

  var servicesResults = {
    publishedAt: null,
    integrityCode: "SHA-256 · 7B3D 0E92 A14F 6C58",
    stats: { eligibleVoters: 8420, ballotsCast: 4102, turnout: 48.7, validVotes: 3995, blankVotes: 107, invalidVotes: 0 },
    contests: [
      {
        contestId: "services-night-study",
        title: "Extend nightly study spaces?",
        totalVotes: 3995,
        blankVotes: 107,
        options: [
          { id: "services-yes", label: "Yes, extend study spaces", votes: 2980, percentage: 74.6, winner: true },
          { id: "services-no", label: "No, keep current hours", votes: 1015, percentage: 25.4, winner: false }
        ]
      }
    ],
    byConstituency: []
  };

  var previousCandidates = [
    { id: "prev-leung", number: 1, name: "Leung On-ki", college: "School of Computer Science", year: "Year 4", slogan: "Keep the campus moving", manifesto: "Campus shuttle reform and later library hours.", accent: "#2f6f62" },
    { id: "prev-hui", number: 2, name: "Hui Pak-man", college: "Business School", year: "Year 3", slogan: "A fairer budget for every society", manifesto: "Open budgets and a simpler funding application.", accent: "#a8742b" },
    { id: "prev-chan", number: 3, name: "Chan Ho-yan", college: "School of Social Sciences", year: "Year 3", slogan: "Support for every student", manifesto: "A peer support network and quiet study rooms.", accent: "#a94b3f" }
  ];

  var previousContests = [
    {
      id: "prev-chair",
      title: "Student Council President",
      kind: "single",
      instruction: "Choose one candidate. The candidate with the most votes wins.",
      options: previousCandidates.map(function (candidate) {
        return {
          id: candidate.id,
          label: candidate.name,
          description: candidate.slogan,
          meta: "No. " + candidate.number + " · " + candidate.college + " · " + candidate.year,
          candidateId: candidate.id,
          accent: candidate.accent
        };
      })
    },
    {
      id: "prev-study",
      title: "Night Study Spaces Referendum",
      kind: "yesno",
      instruction: "Choose one option. The result has been verified and published.",
      options: [
        { id: "prev-yes", label: "Extend night study spaces", description: "Keep two study rooms open until 02:00 during examinations.", meta: "For", candidateId: null, accent: "#2f6f62" },
        { id: "prev-no", label: "Keep current hours", description: "Keep 07:00–23:00, prioritizing maintenance and night safety.", meta: "Against", candidateId: null, accent: "#8a5a44" }
      ]
    }
  ];

  var previousResults = {
    publishedAt: at(-385, 18, 30),
    integrityCode: "SHA-256 · 4A18 B7E0 52CD 9D31",
    stats: { eligibleVoters: 8120, ballotsCast: 3642, turnout: 44.9, validVotes: 3518, blankVotes: 96, invalidVotes: 28 },
    contests: [
      {
        contestId: "prev-chair",
        title: "Student Council President",
        totalVotes: 3518,
        blankVotes: 124,
        options: [
          { id: "prev-leung", label: "Leung On-ki", votes: 1482, percentage: 42.1, winner: true },
          { id: "prev-hui", label: "Hui Pak-man", votes: 1130, percentage: 32.1, winner: false },
          { id: "prev-chan", label: "Chan Ho-yan", votes: 906, percentage: 25.8, winner: false }
        ]
      },
      {
        contestId: "prev-study",
        title: "Night Study Spaces Referendum",
        totalVotes: 3521,
        blankVotes: 121,
        options: [
          { id: "prev-yes", label: "Extend night study spaces", votes: 2764, percentage: 78.5, winner: true },
          { id: "prev-no", label: "Keep current hours", votes: 757, percentage: 21.5, winner: false }
        ]
      }
    ],
    byConstituency: []
  };

  var elections = [
    {
      id: "council-2026",
      title: YEAR + " Student Council Election",
      shortTitle: "Student Council Election",
      type: "Student Council",
      status: "active",
      startsAt: at(-2, 8),
      endsAt: at(4, 20),
      constituency: "All students",
      eligibility: "All undergraduate and postgraduate students",
      summary: "Choose the next student council president and vote on library hours.",
      eligibleVoters: 8420,
      ballotsCast: 3026,
      turnout: 35.9,
      resultsPublished: false,
      candidateCount: 4,
      contestCount: 2,
      contests: councilContests,
      candidates: chairCandidates,
      results: councilResults,
      integrity: { verified: true, label: "Ballot configuration locked", code: "CFG-" + YEAR + "-10-20 · v3" }
    },
    {
      id: "services-2026",
      title: YEAR + " Student Services Referendum",
      shortTitle: "Student Services Referendum",
      type: "Referendum",
      status: "closed",
      startsAt: at(-12, 8),
      endsAt: at(-5, 20),
      constituency: "All students",
      eligibility: "All undergraduate and postgraduate students",
      summary: "A vote on extended study spaces and campus services. Results await release.",
      eligibleVoters: 8420,
      ballotsCast: 4102,
      turnout: 48.7,
      resultsPublished: false,
      candidateCount: 0,
      contestCount: 1,
      contests: [
        {
          id: "services-night-study",
          title: "Extend nightly study spaces?",
          kind: "yesno",
          instruction: "Choose one option. The result will be reviewed by the Campus Committee.",
          options: [
            { id: "services-yes", label: "Yes, extend study spaces", description: "Keep two study rooms open until 02:00 during the examination period.", meta: "For", candidateId: null, accent: "#2f6f62" },
            { id: "services-no", label: "No, keep current hours", description: "Keep 07:00–23:00, prioritizing maintenance and night safety.", meta: "Against", candidateId: null, accent: "#8a5a44" }
          ]
        }
      ],
      candidates: [],
      results: servicesResults,
      integrity: { verified: true, label: "Counting complete, awaiting release", code: "SHA-256 · 7B3D 0E92 A14F 6C58" }
    },
    {
      id: "faculty-rep-2026",
      title: YEAR + " Faculty Representative By-Election",
      shortTitle: "Faculty Representative By-Election",
      type: "By-election",
      status: "upcoming",
      startsAt: at(8, 8),
      endsAt: at(10, 20),
      constituency: "Computer Science and Engineering",
      eligibility: "Students in Computer Science and Engineering",
      summary: "Elect two student representatives for the Campus Committee.",
      eligibleVoters: 3800,
      ballotsCast: 0,
      turnout: 0,
      resultsPublished: false,
      candidateCount: 0,
      contestCount: 0,
      contests: [],
      candidates: [],
      results: null,
      integrity: { verified: true, label: "Candidate list under review", code: "CFG-" + YEAR + "-11-01 · v1" }
    },
    {
      id: "council-2025",
      title: (YEAR - 1) + " Student Council Election",
      shortTitle: "Previous Student Council Election",
      type: "Student Council",
      status: "closed",
      startsAt: at(-393, 8),
      endsAt: at(-386, 20),
      constituency: "All students",
      eligibility: "All undergraduate and postgraduate students",
      summary: "Last year's council election and night-study referendum. Results are published.",
      eligibleVoters: 8120,
      ballotsCast: 3642,
      turnout: 44.9,
      resultsPublished: true,
      candidateCount: 3,
      contestCount: 2,
      contests: previousContests,
      candidates: previousCandidates,
      results: previousResults,
      integrity: { verified: true, label: "Results verified and published", code: "SHA-256 · 4A18 B7E0 52CD 9D31" }
    }
  ];

  var auditLogs = [
    { id: "log-001", time: atTime(9, 42), actor: "Daniel Zhou", actorRole: "Election Officer", category: "Configuration", action: "Lock ballot configuration", target: YEAR + " Student Council Election", result: "Success", ip: "10.12.4.18" },
    { id: "log-002", time: atTime(9, 37), actor: "Daniel Zhou", actorRole: "Election Officer", category: "Configuration", action: "Update candidate profiles", target: "4 candidates", result: "Success", ip: "10.12.4.18" },
    { id: "log-003", time: atTime(9, 15), actor: "System", actorRole: "Integrity Service", category: "Security", action: "Automatic integrity check", target: "Ballot hash chain", result: "Passed", ip: "127.0.0.1" },
    { id: "log-004", time: atTime(8, 58), actor: "Polling terminal A-03", actorRole: "Anonymous terminal", category: "Voting", action: "Ballot submitted", target: YEAR + " Student Council Election", result: "Success", ip: "10.20.3.13" },
    { id: "log-005", time: atTime(8, 55), actor: "Polling terminal A-03", actorRole: "Anonymous terminal", category: "Voting", action: "Voter eligibility check", target: "Anonymous session", result: "Passed", ip: "10.20.3.13" },
    { id: "log-006", time: atTime(8, 31), actor: "Mia Li", actorRole: "Election Clerk", category: "Data", action: "Export voter roll", target: "School of Computer Science · 2,180 records", result: "Success", ip: "10.12.4.26" },
    { id: "log-007", time: atTime(8, 10), actor: "System", actorRole: "Backup Service", category: "System", action: "Incremental database backup", target: "SQLite · emvs.db", result: "Success", ip: "127.0.0.1" },
    { id: "log-008", time: atTime(7, 50), actor: "Daniel Zhou", actorRole: "Election Officer", category: "Configuration", action: "Open voting", target: YEAR + " Student Council Election", result: "Success", ip: "10.12.4.18" },
    { id: "log-009", time: atTime(7, 45), actor: "System", actorRole: "Integrity Service", category: "Security", action: "Key and time source check", target: "Signing service", result: "Passed", ip: "127.0.0.1" },
    { id: "log-010", time: atTime(7, 30), actor: "Unknown account", actorRole: "—", category: "Security", action: "3 failed sign-ins", target: "Admin portal", result: "Blocked", ip: "203.0.113.42" },
    { id: "log-011", time: atTime(7, 12), actor: "System", actorRole: "Monitoring Service", category: "System", action: "Service health check", target: "Web / API / database", result: "Healthy", ip: "127.0.0.1" }
  ];

  var turnoutSeries = [
    { time: "08:00", value: 4.2 },
    { time: "09:00", value: 8.1 },
    { time: "10:00", value: 13.4 },
    { time: "11:00", value: 18.2 },
    { time: "12:00", value: 22.6 },
    { time: "13:00", value: 27.1 },
    { time: "14:00", value: 31.8 },
    { time: "15:00", value: 34.4 },
    { time: "16:00", value: 35.0 },
    { time: "17:00", value: 35.6 },
    { time: "18:00", value: 35.9 }
  ];

  window.EMVS_DATA = {
    elections: elections,
    auditLogs: auditLogs,
    turnoutSeries: turnoutSeries,
    voterProfile: {
      id: "voter-001", name: "Alex Wang", role: "voter",
      studentId: "2023110456", constituency: "School of Computer Science",
      year: "Year 3", email: "alex.wang@example.edu", verified: true
    },
    adminProfile: {
      id: "admin-001", name: "Daniel Zhou", role: "admin",
      title: "Election Officer", department: "Campus Election Committee",
      email: "daniel.zhou@example.edu", mfaEnabled: true
    },
    demoCredentials: {
      voter: { identifier: "2023110456", password: "Vote@2026" },
      admin: { identifier: "admin", password: "Admin@2026" }
    }
  };
})();
