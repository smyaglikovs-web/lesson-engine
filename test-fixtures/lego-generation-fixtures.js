// Original, synthetic adult-learning materials. No real student, teacher,
// institution, prompt history, licensed textbook or real provider is used.
export const topicA1 = 'Change a meeting';
export const contextA1 = 'Adult learner, age-appropriate workplace role-play; SYNTHETIC_CONTEXT_MEETING';
export const sourceA1 =
  'Eva has a meeting at ten on Friday in Room 2. Tom cannot come at ten. Eleven is free for both. They agree on eleven, Room 2. Tom will bring the papers.';

export function fullA1ProviderFixture() {
  return {
    paragraph_1: 'Eva works in a small office. She has a meeting at ten on Friday. The meeting is in Room 2. She asks Tom to come.',
    paragraph_2: 'Tom is busy at ten. He can come at eleven. He sends Eva a short message. Eva checks her calendar. Eleven is free.',
    paragraph_3: 'Eva says yes. They meet in Room 2 at eleven. Tom brings the papers. They talk for twenty minutes. After the meeting, they go for coffee.',
    warmupQuestions:['Do you have meetings at work?','What time are you free today?','Can you meet on Friday?'],
    targetWords:[
      {front:'have a meeting',back:'проводить встречу',example:'We have a meeting on Friday.'},
      {front:'be busy',back:'быть занятым',example:'I am busy at ten.'},
      {front:'check your calendar',back:'проверить календарь',example:'Please check your calendar.'},
      {front:'be free',back:'быть свободным',example:'Are you free at eleven?'},
      {front:'bring the papers',back:'принести документы',example:'I can bring the papers.'},
      {front:'send a message',back:'отправить сообщение',example:'Tom sends a message.'}
    ],
    comprehensionQuestions:[
      {question:'When is the first meeting plan?',options:['Friday at ten','Friday at eleven','Monday at ten'],correct:0,explanation:'The first paragraph says ten on Friday.'},
      {question:'Why does Tom send a message?',options:['He wants coffee','He is busy at ten','He cannot find Room 2'],correct:1,explanation:'Tom is busy at ten and can come later.'},
      {question:'Where do they meet?',options:['Room 1','A café','Room 2'],correct:2,explanation:'The last paragraph gives Room 2.'}
    ],
    matchingPairs:[
      {left:'meeting',right:'a time to talk with someone'},
      {left:'busy',right:'not free now'},
      {left:'calendar',right:'a place to see days and plans'},
      {left:'papers',right:'documents'},
      {left:'message',right:'a short note to someone'}
    ],
    grammarFocus:{title:'Can and cannot for availability',formula:'Subject + can/cannot + base verb',explanation:'Use can when the time is possible. Use cannot or can’t when the time is not possible. Do not add to after can.',examples:['I can meet at eleven.','Tom cannot come at ten.']},
    inlineSelectLines:[
      '1. I am free. I [can*|am] meet at eleven.',
      '2. Tom is busy. He [cannot*|can to] come at ten.',
      '3. The meeting is [at*|on] eleven.'
    ],
    gapFillLines:[
      '1. I am free. I [can] come at eleven.',
      '2. Tom is busy. He [cannot|can\'t] come at ten.',
      '3. I have a meeting [at] eleven.'
    ],
    speakingWheelQuestions:['When are you free?','Can you come at ten?','Can you meet on Friday?','What can you bring?','Where can we meet?'],
    productionPrompt:'You need to change a meeting. Ask for the day and time. Say when you can come. Agree on a new time and place.',
    // Optional, structured teaching plan suitable for validation/manual review.
    canDo:'Can propose an alternative meeting time and agree where to meet.',
    targetLanguage:['can / cannot + verb','at + time'],
    teacherPlan:[
      {minutes:10,aim:'Find out the learner’s routine; introduce the phrase list and let the learner predict the story.',speech:'Are you free on Friday? Read the story and find the changed time.'},
      {minutes:8,aim:'Check understanding and meaning before the grammar explanation.',speech:'Which time did Eva and Tom choose? Explain with evidence from the text.'},
      {minutes:12,aim:'Model can / cannot and at + time; let the learner complete the practice.',speech:'I am free at eleven. I can meet at eleven. Say your own example.'},
      {minutes:15,aim:'Use a meaningful schedule-change role task; prompt self-correction and repeat with a new time.',speech:'You are busy at ten. Ask me for another time. Agree where to meet. Try it once more with Friday afternoon.'}
    ]
  };
}

export function fullB2ProviderFixture() {
  const d=fullA1ProviderFixture();
  return {...d,
    paragraph_1:'A small design team had scheduled a Friday review to settle the details of an online exhibition, but two colleagues had to visit a client that morning. Rather than cancel the review, Eva suggested asking everyone which deadlines were genuinely fixed and which could be rearranged. The team agreed that protecting the client visit mattered, provided they could still deliver the final design brief on Monday. She circulated a short message instead of relying on an informal corridor discussion.',
    paragraph_2:'Tom initially proposed moving the review to the following week, whereas Eva argued that delaying it would leave very little time for revisions. A short consultation revealed that everyone could attend at eleven on Friday. The meeting would still take place in Room 2, and Tom agreed to bring the papers that summarised the remaining decisions. By separating fixed deadlines from flexible commitments, the team reached a compromise that did not require anyone to work late or cancel their appointment.',
    paragraph_3:'The change worked because the colleagues made their constraints explicit and asked clarifying questions rather than assuming that others shared their priorities. In hindsight, they could have communicated the client visit sooner. The meeting took twenty minutes, and the participants left with a shared understanding of the next steps. Similar compromises can be reached in meetings, family arrangements, or travel planning. The crucial point is to demonstrate that a proposed adjustment addresses the other person’s needs.',
    targetWords:[
      {front:'settle the details',back:'согласовать детали',example:'We need to settle the details before Monday.'},
      {front:'fixed deadline',back:'неизменяемый срок',example:'The client presentation has a fixed deadline.'},
      {front:'flexible commitment',back:'обязательство, которое можно перенести',example:'The consultation is a flexible commitment.'},
      {front:'reach a compromise',back:'достичь компромисса',example:'Both parties reached a compromise.'},
      {front:'make constraints explicit',back:'явно обозначить ограничения',example:'Make your constraints explicit before proposing a time.'},
      {front:'in hindsight',back:'оглядываясь назад',example:'In hindsight, we should have checked the calendar first.'}
    ],
    comprehensionQuestions:[
      {question:'What is the reason for rescheduling the review?',options:['The exhibition is cancelled','Two colleagues must visit a client','Room 2 is unavailable'],correct:1,explanation:'The first paragraph explains the conflicting client visit.'},
      {question:'What final arrangement is reached?',options:['Friday at eleven in Room 2','Monday at ten at the client office','Friday at ten online'],correct:0,explanation:'The second paragraph gives the compromise.'},
      {question:'What communication principle helped the team?',options:['Do not explain your preferences','Insist on your first proposal','State constraints and ask clarifying questions'],correct:2,explanation:'The final paragraph identifies these actions.'}
    ],
    matchingPairs:[{left:'settle',right:'resolve or finalise'},{left:'fixed',right:'not changeable'},{left:'constraint',right:'a limiting condition'},{left:'compromise',right:'a mutually acceptable adjustment'},{left:'in hindsight',right:'looking back with later knowledge'}],
    grammarFocus:{title:'Past modals for reflection',formula:'Subject + could/should/might + have + past participle',explanation:'Use could have for a missed possibility. Use should have to evaluate a past action. Use might have for an uncertain past possibility.',examples:['They could have informed the team earlier.','We should have confirmed the appointment.']},
    inlineSelectLines:['1. A better past option: They [could have informed*|could informed] everyone earlier.','2. A missed duty: He [should have checked*|should have check] the calendar.','3. A possible explanation: Eva [might have forgotten*|might have forgot] the message.'],
    gapFillLines:['1. They [could have informed] the team earlier. (past possibility of informing)','2. We [should have checked] the calendar. (past advice about checking)','3. Eva [might have forgotten] the message. (uncertain past possibility)'],
    speakingWheelQuestions:['Which constraints should a team clarify first?','How could Tom have prevented the conflict?','How would you negotiate an alternative without losing the client?','Which trade-offs were most important?','Describe a comparable situation from your work or studies.'],
    productionPrompt:'Negotiate a changed meeting when one party has a fixed deadline and the other has a client appointment. Agree on a time and explain a compromise. Reflect with two past modals and repeat the negotiation with changed constraints.',
    canDo:'Can negotiate a practical compromise and reflect on a past communication choice.',
    targetLanguage:['past modals','deadline and negotiation collocations'],
    teacherPlan:[
      {minutes:10,aim:'Elicit real negotiation constraints, introduce topic collocations and predict the outcome.',speech:'Which meeting constraints are non-negotiable? Read and identify the compromise.'},
      {minutes:8,aim:'Discuss evidence for the compromise; practise collocations in context.',speech:'What does the team prioritise and why? Explain using the reading.'},
      {minutes:12,aim:'Model past modals and distinguish missed opportunity, advice and uncertain past possibility.',speech:'How could the conflict have been avoided? Compare two examples, then try the short exercises.'},
      {minutes:15,aim:'Negotiate an outcome, prompt self-correction, then repeat with changed priorities.',speech:'Agree a new time with me. Explain one trade-off and reflect on a past communication choice.'}
    ]
  };
}

export const invalidFullProvider = () => ({
  paragraph_1:'Eva is a person. She needs a meeting. The meeting is at a time which is not yet fixed.',
  paragraph_2:'A short reply arrives.',paragraph_3:'A meeting will happen.',
  comprehensionQuestions:[{question:'Is this a meeting?',options:['Yes','No'],correct:0}],
  grammarFocus:{title:'Grammar'},speakingWheelQuestions:['What do you think?']
});
export const validRevision = {blocks:[{type:'text',text:'Eva can meet Tom at eleven on Friday in Room 2. Tom will bring the papers.'}]};
// Unlike a general rewrite, expansion/shortening must really change length in
// the requested direction without changing meeting facts.
export const validExpansion = {blocks:[{type:'text',text:'Eva has a meeting at ten on Friday in Room 2. Tom cannot come at ten, but he is free at eleven. Eva is also free at eleven, so they agree to move the meeting by one hour. The new time is eleven on Friday. The place does not change: they will meet in Room 2. Tom will bring the papers.'}]};
export const validShortening = {blocks:[{type:'text',text:'Eva’s Friday meeting in Room 2 moves from ten to eleven: Tom cannot come at ten. Tom will bring the papers.'}]};
export const validRevisionStrict = {blocks:[{type:'text',text:'Eva and Tom change their Friday meeting from ten to eleven. Tom cannot come at ten. Eleven is free for both. They will meet in Room 2. Tom will bring the papers.'}]};

export const invalidChoice = {blocks:[{type:'multiple_choice',question:'When is the meeting?',options:['Friday at eleven','Friday at eleven'],correct:0}]};
export const invalidInline = {blocks:[{type:'inline_select',text:'Eva [can|cannot] meet at eleven.'}]};
export const validInline = {blocks:[{type:'inline_select',text:'Eva is free at eleven. She [can*|cannot] meet Tom.'}]};
export const validChoice = {blocks:[{type:'multiple_choice',question:'When is the revised meeting?',options:['Friday at eleven','Monday at ten','Friday at ten'],correct:0,explanation:'They agree on Friday at eleven.'}]};
export const validOpen = {blocks:[{type:'open_input',prompt:'Write a message suggesting a new time for a work meeting.'}]};
