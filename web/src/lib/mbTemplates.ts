/** Ready-made boards to start from. Each is a list of cards (as the board's batch paste takes them): `ref` names a
 *  card so a line can join it (`from_ref`/`to_ref`) or a card can sit in a column (`parent_ref`). */
export interface TCard {
  kind: string; x: number; y: number; w: number; h: number; color?: string | null; text?: string | null; url?: string | null;
  data?: Record<string, unknown>; ref?: string; parent_ref?: string;
}
export interface Template { id: string; title: string; group: 'Research' | 'Teaching' | 'Planning' | 'Ideas'; desc: string; cards: TCard[] }

// Small builders, so each template reads like a sketch of the board.
const note = (x: number, y: number, text: string, color = 'yellow', w = 240, h = 130, ref?: string): TCard => ({ kind: 'note', x, y, w, h, color, text, ref });
const text = (x: number, y: number, t: string, w = 360, h = 80): TCard => ({ kind: 'note', x, y, w, h, color: 'clear', text: t });
const head = (x: number, y: number, t: string, w = 620, color: string | null = null): TCard => ({ kind: 'heading', x, y, w, h: 64, color, text: t });
const todo = (x: number, y: number, title: string, items: string[], color: string | null = 'green', w = 280): TCard =>
  ({ kind: 'todo', x, y, w, h: 90 + items.length * 30, color, text: title, data: { items: items.map((t) => ({ t, done: false })) } });
const table = (x: number, y: number, title: string, rows: string[][], w = 520, colW?: number[]): TCard => {
  const cells: Record<string, string> = {}; rows.forEach((r, i) => r.forEach((v, j) => { if (v) cells[`${i}:${j}`] = v; }));
  const nc = Math.max(...rows.map((r) => r.length));
  return { kind: 'table', x, y, w, h: Math.min(900, 78 + rows.length * 30), text: title, data: { nr: rows.length, nc, cells, head: true, ...(colW ? { cw: Object.fromEntries(colW.map((v, i) => [i, v])) } : null) } };
};
const col = (x: number, y: number, title: string, ref: string, color: string | null = null, w = 280, h = 320): TCard => ({ kind: 'column', x, y, w, h, color, text: title, ref });
const inCol = (parent: string, i: number, t: string, color = 'yellow', h = 90): TCard => ({ kind: 'note', x: 0, y: i * 10, w: 260, h, color, text: t, parent_ref: parent });
const line = (from: string, to: string, color = 'violet', extra: Record<string, unknown> = {}): TCard => ({ kind: 'line', x: 0, y: 0, w: 1, h: 1, color, data: { dx: 1, dy: 1, arrow: true, from_ref: from, to_ref: to, ...extra } });
const shape = (x: number, y: number, t: string, sh = 'round', color = 'violet', w = 200, h = 120, ref?: string): TCard => ({ kind: 'shape', x, y, w, h, color, text: t, data: { shape: sh }, ref });
const frame = (x: number, y: number, w: number, h: number, t: string, color = 'violet'): TCard => ({ kind: 'frame', x, y, w, h, color, text: t });
const date = (x: number, y: number, t: string, color = 'violet'): TCard => ({ kind: 'date', x, y, w: 310, h: 124, color, text: t, data: { date: '' } });
const timeline = (x: number, y: number, t: string, events: string[][], w = 380): TCard => ({ kind: 'timeline', x, y, w, h: 80 + events.length * 32, text: t, data: { events: events.map(([d, e]) => ({ d, t: e })) } });
const matrix = (x: number, y: number, t: string, ql: string[], w = 520, h = 380): TCard => ({ kind: 'matrix', x, y, w, h, text: t, data: { q: ['', '', '', ''], ql } });
const callout = (x: number, y: number, t: string, icon = '💡', color = 'blue', w = 340, h = 100): TCard => ({ kind: 'callout', x, y, w, h, color, text: t, data: { icon } });
const progress = (x: number, y: number, t: string, color = 'green'): TCard => ({ kind: 'progress', x, y, w: 280, h: 100, color, text: t, data: { value: 0 } });
const stat = (x: number, y: number, t: string, v = '—', color = 'violet'): TCard => ({ kind: 'stat', x, y, w: 220, h: 140, color, text: t, data: { value: v } });
const cite = (x: number, y: number): TCard => ({ kind: 'cite', x, y, w: 360, h: 260, data: { style: 'apa' } });
const quote = (x: number, y: number, t = '', by = ''): TCard => ({ kind: 'quote', x, y, w: 340, h: 150, color: 'clear', text: t, data: { by } });
const pros = (x: number, y: number, t: string, l = ['Pros', 'Cons'], w = 440): TCard => ({ kind: 'proscons', x, y, w, h: 220, text: t, data: { pros: [''], cons: [''], l } });
const palette = (x: number, y: number, t: string, colors: string[]): TCard => ({ kind: 'palette', x, y, w: 380, h: 140, text: t, data: { colors } });
const divider = (x: number, y: number, t: string, w = 1100, color = 'violet'): TCard => ({ kind: 'divider', x, y, w, h: 44, color, text: t });
const comment = (x: number, y: number, t: string): TCard => ({ kind: 'comment', x, y, w: 240, h: 110, color: 'yellow', text: t });
const sticker = (x: number, y: number, s: string, size = 90): TCard => ({ kind: 'sticker', x, y, w: size, h: size, text: s });
const rating = (x: number, y: number, t: string): TCard => ({ kind: 'rating', x, y, w: 240, h: 96, text: t, data: { value: 0 } });
const swatch = (x: number, y: number, c: string, t: string): TCard => ({ kind: 'swatch', x, y, w: 140, h: 160, color: c, text: t });

const WEEKS = (n: number, from = 1) => Array.from({ length: n }, (_, i) => [`Week ${i + from}`, '', '', '']);

const RAW: Template[] = [
  // ── Research
  { id: 'thesis-chapter', title: 'Thesis chapter plan', group: 'Research', desc: 'Sections of a chapter, key sources, questions for the adviser and a to-do list.', cards: [
    head(0, 0, 'Chapter · Title', 700, 'violet'),
    col(0, 90, 'Sections', 's', 'violet'), inCol('s', 0, 'Introduction to the chapter'), inCol('s', 1, 'Section 1'), inCol('s', 2, 'Section 2'), inCol('s', 3, 'Synthesis'),
    table(320, 90, 'Key sources', [['Author (year)', 'Main point', 'Used in'], ['', '', ''], ['', '', ''], ['', '', '']], 520),
    callout(320, 330, 'What this chapter must show the reader:', '🎯', 'blue', 520),
    comment(320, 450, 'Questions for the adviser'),
    todo(600, 450, 'Before the next meeting', ['Finish the section drafts', 'Check every citation', 'Send to the adviser']),
  ] },
  { id: 'lit-map', title: 'Literature review map', group: 'Research', desc: 'Themes in the literature, the studies under each, and the gap your study fills.', cards: [
    shape(440, 0, 'Your research topic', 'ellipse', 'violet', 280, 130, 'c'),
    note(0, 220, 'Theme 1', 'blue', 240, 110, 't1'), note(330, 260, 'Theme 2', 'green', 240, 110, 't2'), note(660, 260, 'Theme 3', 'pink', 240, 110, 't3'), note(940, 220, 'Theme 4', 'orange', 240, 110, 't4'),
    line('c', 't1'), line('c', 't2'), line('c', 't3'), line('c', 't4'),
    cite(0, 420), cite(400, 420), cite(800, 420),
    shape(440, 720, 'The research gap', 'diamond', 'red', 280, 150),
  ] },
  { id: 'proposal', title: 'Research proposal outline', group: 'Research', desc: 'The parts of a proposal, from the problem to the expected results, in columns.', cards: [
    head(0, 0, 'Research proposal', 700, 'violet'),
    col(0, 90, 'The problem', 'a', 'violet'), inCol('a', 0, 'Background of the study'), inCol('a', 1, 'Statement of the problem'), inCol('a', 2, 'Objectives'),
    col(300, 90, 'Framework', 'b', 'blue'), inCol('b', 0, 'Theoretical framework', 'blue'), inCol('b', 1, 'Conceptual framework', 'blue'), inCol('b', 2, 'Hypotheses', 'blue'),
    col(600, 90, 'Method', 'c', 'green'), inCol('c', 0, 'Research design', 'green'), inCol('c', 1, 'Respondents and sampling', 'green'), inCol('c', 2, 'Instruments', 'green'), inCol('c', 3, 'Data analysis', 'green'),
    col(900, 90, 'Significance', 'd', 'orange'), inCol('d', 0, 'Who benefits', 'orange'), inCol('d', 1, 'Scope and limitations', 'orange'), inCol('d', 2, 'Definition of terms', 'orange'),
  ] },
  { id: 'ipo', title: 'Conceptual framework (IPO)', group: 'Research', desc: 'Input, process and output boxes joined by arrows, with a feedback loop.', cards: [
    head(0, 0, 'Conceptual framework', 700, 'violet'),
    shape(0, 110, 'INPUT\n\nProfile of the respondents\nVariables studied', 'rect', 'blue', 300, 260, 'i'),
    shape(400, 110, 'PROCESS\n\nSurvey\nInterviews\nStatistical treatment', 'rect', 'violet', 300, 260, 'p'),
    shape(800, 110, 'OUTPUT\n\nProposed programme or model', 'rect', 'green', 300, 260, 'o'),
    line('i', 'p', 'violet', { width: 4 }), line('p', 'o', 'violet', { width: 4 }), line('o', 'i', 'grey', { dash: 'dash', bend: -120 }),
    text(0, 470, 'Figure 1. The research paradigm of the study', 700, 60),
  ] },
  { id: 'research-timeline', title: 'Research timeline', group: 'Research', desc: 'The study month by month, with deadlines and progress.', cards: [
    head(0, 0, 'Research timeline', 700, 'violet'),
    table(0, 90, 'Gantt chart', [['Activity', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'], ['Proposal writing', '■', '■', '', '', '', ''], ['Proposal defence', '', '', '■', '', '', ''], ['Data gathering', '', '', '■', '■', '', ''], ['Analysis', '', '', '', '■', '■', ''], ['Final defence', '', '', '', '', '', '■']], 760, [220, 90, 90, 90, 90, 90, 90]),
    date(800, 90, 'Proposal defence'), date(800, 230, 'Final defence', 'pink'),
    progress(0, 370, 'Proposal'), progress(300, 370, 'Data gathering'), progress(600, 370, 'Manuscript'),
  ] },
  { id: 'survey', title: 'Survey design', group: 'Research', desc: 'Objectives, parts of the questionnaire, scales and the validation steps.', cards: [
    head(0, 0, 'Questionnaire design', 700, 'violet'),
    note(0, 90, 'What must the survey find out?', 'violet', 300, 140),
    table(330, 90, 'Parts of the questionnaire', [['Part', 'Measures', 'Items', 'Scale'], ['I. Profile', '', '', ''], ['II.', '', '', '4-point Likert'], ['III.', '', '', '']], 560),
    table(0, 260, 'Likert scale', [['Point', 'Range', 'Description'], ['4', '3.25 – 4.00', 'Strongly agree'], ['3', '2.50 – 3.24', 'Agree'], ['2', '1.75 – 2.49', 'Disagree'], ['1', '1.00 – 1.74', 'Strongly disagree']], 380),
    todo(420, 300, 'Validation', ['Expert validation (3 experts)', 'Pilot test', "Reliability (Cronbach's alpha)", 'Revise the items']),
  ] },
  { id: 'analysis-plan', title: 'Data analysis plan', group: 'Research', desc: 'Each research question with its data, statistical test and how it is read.', cards: [
    head(0, 0, 'Data analysis plan', 700, 'violet'),
    table(0, 90, 'Questions and tests', [['Research question', 'Data', 'Statistical tool', 'Interpretation'], ['SOP 1', '', 'Frequency, percentage', ''], ['SOP 2', '', 'Weighted mean', ''], ['SOP 3', '', 'Pearson r / t-test', '']], 900),
    callout(0, 260, 'Level of significance: α = 0.05', '📊', 'teal', 340),
    note(360, 260, 'Software: ', 'blue', 240, 100), note(620, 260, 'Assumptions to check: normality, equal variances', 'yellow', 280, 100),
  ] },
  { id: 'defence', title: 'Defence preparation', group: 'Research', desc: 'Slides, likely panel questions, a rehearsal checklist and the day itself.', cards: [
    head(0, 0, 'Defence day', 600, 'violet'), date(640, 0, 'Defence', 'pink'),
    col(0, 90, 'Slides', 's', 'violet'), inCol('s', 0, 'Title and problem'), inCol('s', 1, 'Method'), inCol('s', 2, 'Results'), inCol('s', 3, 'Conclusions and recommendations'),
    col(300, 90, 'Likely questions', 'q', 'orange'), inCol('q', 0, 'Why this sample size?', 'orange'), inCol('q', 1, 'Why this statistical tool?', 'orange'), inCol('q', 2, 'What is new in your study?', 'orange'),
    todo(600, 150, 'Rehearsal', ['Time the talk (20 minutes)', 'Practise with a friend', 'Print copies for the panel', 'Test the projector']),
    comment(600, 420, 'Panel suggestions to act on'),
  ] },
  { id: 'journal', title: 'Journal submission tracker', group: 'Research', desc: 'Target journals, the submission checklist and each paper’s status.', cards: [
    head(0, 0, 'Publications', 700, 'violet'),
    table(0, 90, 'Papers', [['Paper', 'Journal', 'Submitted', 'Status'], ['', '', '', 'Drafting'], ['', '', '', 'Under review'], ['', '', '', '']], 760),
    todo(800, 90, 'Before submitting', ['Follow the author guidelines', 'Check the similarity report', 'Cover letter', 'Suggested reviewers']),
    rating(0, 260, 'Journal fit'), stat(260, 260, 'Papers published this year', '0'),
  ] },
  { id: 'grant', title: 'Grant proposal', group: 'Research', desc: 'The aims, budget, timeline and requirements of a funding proposal.', cards: [
    head(0, 0, 'Grant proposal', 700, 'violet'), date(740, 0, 'Deadline', 'red'),
    note(0, 90, 'Aims', 'violet', 300, 160), note(320, 90, 'Expected outputs (papers, patents, people trained)', 'green', 300, 160),
    table(0, 280, 'Budget', [['Item', 'Unit cost', 'Qty', 'Total'], ['Personnel', '', '', ''], ['Supplies', '', '', ''], ['Travel', '', '', ''], ['Total', '', '', '']], 620),
    todo(660, 150, 'Requirements', ['Endorsement letter', 'CVs of the team', 'Work plan', 'Line-item budget']),
  ] },
  // ── Teaching
  { id: 'lesson', title: 'OBE lesson plan', group: 'Teaching', desc: 'Intended learning outcomes, teaching and learning activities, and assessment.', cards: [
    head(0, 0, 'Lesson · Topic', 700, 'violet'),
    note(0, 90, 'Intended learning outcomes\nAt the end of the lesson, the students can:', 'violet', 320, 170),
    col(350, 90, 'Teaching and learning activities', 't', 'blue'), inCol('t', 0, 'Motivation (5 min)', 'blue'), inCol('t', 1, 'Discussion (20 min)', 'blue'), inCol('t', 2, 'Group activity (15 min)', 'blue'), inCol('t', 3, 'Wrap-up (5 min)', 'blue'),
    note(660, 90, 'Assessment', 'green', 260, 140), note(660, 250, 'Materials and references', 'yellow', 260, 120),
    callout(0, 290, 'Values integration: ', '🌱', 'teal', 320),
  ] },
  { id: 'course-map', title: 'Course map', group: 'Teaching', desc: 'The semester week by week: topics, outcomes and assessments.', cards: [
    head(0, 0, 'Course · Code and title', 700, 'violet'),
    table(0, 90, 'Weekly plan', [['Week', 'Topic', 'Outcome', 'Assessment'], ...WEEKS(18)], 900, [90, 300, 260, 220]),
    note(940, 90, 'Course description', 'violet', 280, 160), date(940, 270, 'Midterm examination'), date(940, 410, 'Final examination', 'pink'),
  ] },
  { id: 'obe-matrix', title: 'Outcomes alignment matrix', group: 'Teaching', desc: 'Course outcomes against programme outcomes and assessment tasks.', cards: [
    head(0, 0, 'Alignment of outcomes', 700, 'violet'),
    table(0, 90, 'Course outcomes × programme outcomes', [['Course outcome', 'PO a', 'PO b', 'PO c', 'PO d', 'PO e'], ['CO 1', 'I', '', 'P', '', ''], ['CO 2', '', 'P', '', 'D', ''], ['CO 3', '', '', '', '', 'D']], 760),
    text(0, 250, 'I = introduced · P = practised · D = demonstrated', 700, 50),
    table(0, 320, 'Assessment tasks', [['Course outcome', 'Task', 'Weight'], ['CO 1', 'Quiz', '20%'], ['CO 2', 'Project', '40%'], ['CO 3', 'Examination', '40%']], 520),
  ] },
  { id: 'rubric', title: 'Rubric', group: 'Teaching', desc: 'Criteria and levels of performance, ready to copy into a syllabus.', cards: [
    head(0, 0, 'Rubric · Task', 700, 'violet'),
    table(0, 90, 'Scoring rubric', [['Criteria', 'Excellent (4)', 'Good (3)', 'Fair (2)', 'Needs work (1)', 'Weight'], ['Content', '', '', '', '', '40%'], ['Organisation', '', '', '', '', '20%'], ['Use of sources', '', '', '', '', '20%'], ['Mechanics', '', '', '', '', '20%']], 1000, [160, 180, 180, 180, 180, 90]),
    callout(0, 300, 'Share the rubric with the class before the task is given.', 'ℹ️', 'blue', 460),
  ] },
  { id: 'activities', title: 'Class activity ideas', group: 'Teaching', desc: 'A brainstorm of activities sorted by how much time and effort they take.', cards: [
    head(0, 0, 'Activity ideas', 600, 'violet'),
    matrix(0, 90, 'Effort and impact', ['Quick wins: little effort, high impact', 'Big projects: much effort, high impact', 'Fill-ins: little effort, low impact', 'Skip: much effort, low impact'], 620, 420),
    note(660, 90, 'Think–pair–share', 'yellow', 220, 100), note(660, 210, 'Gallery walk', 'pink', 220, 100), note(900, 90, 'Case study', 'green', 220, 100), note(900, 210, 'Debate', 'blue', 220, 100),
    sticker(780, 340, '💡', 100),
  ] },
  { id: 'semester', title: 'Semester planner', group: 'Teaching', desc: 'Classes, deadlines and duties for the whole term on one board.', cards: [
    head(0, 0, 'Semester planner', 700, 'violet'),
    table(0, 90, 'Teaching load', [['Course', 'Section', 'Schedule', 'Room', 'Students'], ['', '', '', '', ''], ['', '', '', '', ''], ['', '', '', '', '']], 760),
    timeline(800, 90, 'Key dates', [['', 'Start of classes'], ['', 'Midterm grades due'], ['', 'Final grades due']]),
    todo(0, 280, 'Duties', ['Submit syllabi', 'Prepare examinations', 'Advising hours']),
    stat(320, 280, 'Teaching units', '0'), stat(560, 280, 'Students', '0', 'teal'),
  ] },
  { id: 'consult', title: 'Student consultation log', group: 'Teaching', desc: 'Who came, why, and what was agreed, with follow-ups.', cards: [
    head(0, 0, 'Consultations', 700, 'violet'),
    table(0, 90, 'Log', [['Date', 'Student', 'Concern', 'Advice given', 'Follow-up'], ['', '', '', '', ''], ['', '', '', '', '']], 1000),
    todo(0, 240, 'Follow-ups', ['']),
    callout(320, 240, 'Keep personal details private; record only what is needed.', '⚠️', 'orange', 420),
  ] },
  // ── Planning
  { id: 'week', title: 'Weekly planner', group: 'Planning', desc: 'Seven days as columns, with priorities and notes for the week.', cards: [
    head(0, 0, 'This week', 600, 'violet'),
    ...['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].flatMap((d, i) => [col(i * 250, 90, d, `d${i}`, i > 4 ? 'grey' : 'violet', 235, 360), inCol(`d${i}`, 0, '', i > 4 ? 'grey' : 'yellow', 80)].map((c) => (c.kind === 'note' ? { ...c, w: 215 } : c))),
    todo(0, 490, 'Top three priorities', ['', '', '']),
  ] },
  { id: 'kanban', title: 'Task board (kanban)', group: 'Planning', desc: 'To do, doing and done columns; drag cards across as work moves.', cards: [
    head(0, 0, 'Tasks', 600, 'violet'),
    col(0, 90, 'To do', 'a', 'grey', 300, 400), inCol('a', 0, 'A task', 'yellow'), inCol('a', 1, 'Another task', 'yellow'),
    col(330, 90, 'Doing', 'b', 'blue', 300, 400), inCol('b', 0, 'In progress', 'blue'),
    col(660, 90, 'Done', 'c', 'green', 300, 400), inCol('c', 0, 'Finished', 'green'),
    callout(990, 90, 'Keep at most three cards in Doing.', '📌', 'violet', 280),
  ] },
  { id: 'eisenhower', title: 'Urgent and important', group: 'Planning', desc: 'Sort tasks into do now, schedule, delegate and drop.', cards: [
    matrix(0, 0, 'Urgent / important', ['Do now (urgent, important)', 'Schedule (important, not urgent)', 'Delegate (urgent, not important)', 'Drop (neither)'], 760, 520),
  ] },
  { id: 'swot', title: 'SWOT analysis', group: 'Planning', desc: 'Strengths, weaknesses, opportunities and threats, with actions.', cards: [
    head(0, 0, 'SWOT · Subject', 600, 'violet'),
    matrix(0, 90, 'SWOT', ['Strengths', 'Weaknesses', 'Opportunities', 'Threats'], 760, 520),
    todo(800, 90, 'Actions', ['Use a strength to seize an opportunity', 'Fix a weakness', 'Prepare for a threat']),
  ] },
  { id: 'goals', title: 'Goals and key results', group: 'Planning', desc: 'Goals for the year with measurable results and progress bars.', cards: [
    head(0, 0, 'Goals for the year', 700, 'violet'),
    ...[0, 1, 2].flatMap((i) => [note(0, 90 + i * 180, `Goal ${i + 1}`, ['violet', 'blue', 'green'][i], 300, 150), progress(320, 90 + i * 180, 'Key result', ['violet', 'blue', 'green'][i]), progress(620, 90 + i * 180, 'Key result', ['violet', 'blue', 'green'][i])]),
    quote(920, 90, 'A goal without a plan is just a wish.', 'Antoine de Saint-Exupéry'),
  ] },
  { id: 'meeting', title: 'Meeting notes', group: 'Planning', desc: 'Agenda, notes, decisions and action items with owners.', cards: [
    head(0, 0, 'Meeting · Date', 600, 'violet'), date(640, 0, 'Meeting'),
    todo(0, 90, 'Agenda', ['', '', ''], 'violet', 300),
    note(320, 90, 'Notes', 'clear', 400, 260),
    note(0, 330, 'Decisions', 'green', 300, 140),
    table(320, 370, 'Action items', [['What', 'Who', 'By when'], ['', '', ''], ['', '', '']], 520),
  ] },
  { id: 'decision', title: 'Decision helper', group: 'Planning', desc: 'Options, pros and cons, and a scored comparison.', cards: [
    head(0, 0, 'Decision · Question', 700, 'violet'),
    pros(0, 90, 'Option A'), pros(460, 90, 'Option B'),
    table(0, 340, 'Scores (1–5)', [['Criterion', 'Weight', 'Option A', 'Option B'], ['Cost', '', '', ''], ['Time', '', '', ''], ['Quality', '', '', ''], ['Total', '', '', '']], 600),
    callout(640, 340, 'Decide by:', '⏰', 'orange', 260),
  ] },
  { id: 'project-brief', title: 'Project brief', group: 'Planning', desc: 'Why, what, who and when of a project on one page.', cards: [
    head(0, 0, 'Project · Name', 700, 'violet'),
    note(0, 90, 'Why: the problem', 'violet', 280, 150), note(300, 90, 'What: the result', 'blue', 280, 150), note(600, 90, 'Who: the team', 'green', 280, 150),
    timeline(0, 270, 'When: milestones', [['', 'Start'], ['', 'Midpoint review'], ['', 'Finish']]),
    note(400, 270, 'Risks', 'red', 240, 140), stat(660, 270, 'Budget', '₱0'),
  ] },
  { id: 'retro', title: 'Retrospective', group: 'Planning', desc: 'What went well, what to change and what to try next time.', cards: [
    head(0, 0, 'Looking back', 600, 'violet'),
    col(0, 90, 'Keep', 'k', 'green', 300, 360), inCol('k', 0, '', 'green'),
    col(330, 90, 'Change', 'c', 'orange', 300, 360), inCol('c', 0, '', 'orange'),
    col(660, 90, 'Try', 't', 'blue', 300, 360), inCol('t', 0, '', 'blue'),
    rating(990, 90, 'How it went overall'),
  ] },
  // ── Ideas
  { id: 'brand', title: 'Visual moodboard', group: 'Ideas', desc: 'Colours, words, stickers and space for pictures to set a look and feel.', cards: [
    head(0, 0, 'Look and feel', 600, 'violet'),
    palette(0, 90, 'Main colours', ['#2b1a4a', '#8a3ffc', '#e0559b', '#f3c623', '#f2f2f5']),
    swatch(400, 90, '#8a3ffc', 'Primary'), swatch(560, 90, '#f3c623', 'Accent'),
    frame(0, 280, 700, 360, 'Pictures', 'grey'), text(20, 300, 'Drop pictures here (or paste them)', 400, 60),
    note(740, 90, 'Three words that describe it', 'pink', 260, 130), sticker(760, 250, '✨', 100), sticker(880, 250, '🎨', 100),
    quote(740, 380, ''),
  ] },
  { id: 'storyboard', title: 'Presentation storyboard', group: 'Ideas', desc: 'Slides as boxes in order, with what each one says and shows.', cards: [
    head(0, 0, 'Presentation · Title', 700, 'violet'),
    ...[0, 1, 2, 3, 4, 5].map((i) => shape((i % 3) * 330, 90 + Math.floor(i / 3) * 240, `Slide ${i + 1}\n`, 'rect', ['violet', 'blue', 'blue', 'green', 'green', 'orange'][i], 300, 200, `s${i}`)),
    ...[0, 1, 2, 3, 4].map((i) => line(`s${i}`, `s${i + 1}`, 'grey', { width: 1.5 })),
    note(1000, 90, 'Main message in one sentence', 'violet', 280, 140), stat(1000, 250, 'Minutes', '15'),
  ] },
  { id: 'mindmap', title: 'Mind map', group: 'Ideas', desc: 'A central idea with branches; add notes and join them with lines.', cards: [
    shape(420, 230, 'Central idea', 'ellipse', 'violet', 260, 140, 'c'),
    note(40, 40, 'Branch', 'blue', 200, 90, 'a'), note(860, 40, 'Branch', 'green', 200, 90, 'b'), note(40, 460, 'Branch', 'orange', 200, 90, 'd'), note(860, 460, 'Branch', 'pink', 200, 90, 'e'),
    note(460, 0, 'Branch', 'teal', 180, 80, 'f'), note(460, 520, 'Branch', 'yellow', 180, 80, 'g'),
    line('c', 'a', 'blue', { arrow: false, bend: 30 }), line('c', 'b', 'green', { arrow: false, bend: -30 }), line('c', 'd', 'orange', { arrow: false, bend: -30 }), line('c', 'e', 'pink', { arrow: false, bend: 30 }),
    line('c', 'f', 'teal', { arrow: false }), line('c', 'g', 'yellow', { arrow: false }),
  ] },
  { id: 'event', title: 'Seminar or event plan', group: 'Ideas', desc: 'Programme, speakers, budget, logistics and the countdown.', cards: [
    head(0, 0, 'Event · Name', 600, 'violet'), date(640, 0, 'Event day', 'pink'),
    table(0, 90, 'Programme', [['Time', 'Part', 'In charge'], ['8:00', 'Registration', ''], ['8:30', 'Opening programme', ''], ['9:00', 'Talk 1', ''], ['12:00', 'Lunch', ''], ['4:30', 'Closing', '']], 560),
    todo(600, 150, 'Logistics', ['Venue booked', 'Invitations sent', 'Certificates printed', 'Food ordered', 'Sound system tested']),
    table(0, 330, 'Budget', [['Item', 'Amount'], ['Venue', ''], ['Food', ''], ['Certificates', ''], ['Total', '']], 380),
    stat(420, 340, 'Participants', '0', 'teal'),
  ] },
  { id: 'pd-plan', title: 'Professional growth plan', group: 'Ideas', desc: 'Skills to build, trainings to attend and evidence for the portfolio.', cards: [
    head(0, 0, 'Growth plan · Year', 700, 'violet'),
    table(0, 90, 'Skills to build', [['Skill', 'Why', 'How', 'By when'], ['', '', '', ''], ['', '', '', '']], 760),
    todo(0, 230, 'Trainings to attend', ['', '']), todo(320, 230, 'Evidence for the portfolio', ['Certificates', 'Outputs', 'Feedback']),
    divider(0, 420, 'Reflection', 760), note(0, 480, 'What I learned this year', 'violet', 360, 150), quote(400, 480, ''),
  ] },
];

/** Cards drawn in a sketch can end up covering each other once their real size is known (a table grows with its
 *  rows). Push any top-level card that covers one above it down below that card, keeping a small gap. Lines,
 *  stickers, cards inside a column, and anything inside a frame are left where they are. */
export function tidy(cards: TCard[]): TCard[] {
  const out = cards.map((c) => ({ ...c }));
  const frames = out.filter((c) => c.kind === 'frame');
  const inFrame = (c: TCard) => frames.some((f) => c.x >= f.x && c.y >= f.y && c.x + c.w <= f.x + f.w && c.y + c.h <= f.y + f.h);
  const free = out.filter((c) => !c.parent_ref && !['line', 'sticker', 'frame'].includes(c.kind) && !inFrame(c)).sort((a, b) => a.y - b.y || a.x - b.x);
  const GAP = 24;
  for (let i = 0; i < free.length; i += 1) {
    let moved = true;
    while (moved) {
      moved = false;
      for (let j = 0; j < i; j += 1) {
        const a = free[j], b = free[i];
        const ix = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), iy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        if (ix > 0 && iy > 0) { b.y = a.y + a.h + GAP; moved = true; }
      }
    }
  }
  return out;
}

export const TEMPLATES: Template[] = RAW.map((t) => ({ ...t, cards: tidy(t.cards) }));

/** A small drawing of a template's layout: its cards as boxes, in their colours. */
export function previewBoxes(t: Template, W = 220, H = 120) {
  const cs = t.cards.filter((c) => c.kind !== 'line' && !c.parent_ref);
  const minX = Math.min(...cs.map((c) => c.x)); const minY = Math.min(...cs.map((c) => c.y));
  const maxX = Math.max(...cs.map((c) => c.x + c.w)); const maxY = Math.max(...cs.map((c) => c.y + (c.kind === 'column' ? Math.max(c.h, 320) : c.h)));
  const k = Math.min((W - 8) / (maxX - minX || 1), (H - 8) / (maxY - minY || 1));
  return cs.map((c) => ({ kind: c.kind, color: c.color || null, x: 4 + (c.x - minX) * k, y: 4 + (c.y - minY) * k, w: Math.max(2, c.w * k), h: Math.max(2, (c.kind === 'column' ? Math.max(c.h, 320) : c.h) * k) }));
}
