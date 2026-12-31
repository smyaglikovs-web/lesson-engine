import React from 'react';
import './reaction-sticker.css';

// The visual layer is independent of the existing reaction IDs exchanged in a live classroom.
export const PAPER_REACTION_LABELS = {
  '👍': 'Отправить похвалу',
  '❤️': 'Отправить сердечко',
  '❤': 'Отправить сердечко',
  '❓': 'Отправить вопрос',
  '❌': 'Отправить замечание',
  '👎': 'Отправить замечание',
};

const kinds = {
  '👍':'praise', '❤️':'heart', '❤':'heart', '❓':'question', '❌':'review', '👎':'down',
};
const palette = {
  praise:'#9BE26A', heart:'#FF654F', question:'#A684FF', review:'#FFE147', down:'#80DCE8', other:'#FFF9E8',
};

// Small original die-cut paper shapes; no emoji rendering or remote image resources.
const dieCut = 'M8 5 17 4 23 2 31 5 40 4 46 8 47 15 51 24 48 32 49 40 42 46 33 47 26 51 18 48 10 49 5 42 5 33 2 26 5 18 4 11Z';
const coloredPaper = 'M12 9 23 7 28 9 40 8 43 15 46 25 43 32 45 39 38 43 29 44 24 47 14 44 9 45 7 37 8 29 5 24 9 16Z';

function Thumb({ down = false }) {
  // Friendly hand-drawn thumb, with a folded sleeve cut from cobalt paper.
  return <g transform={down ? 'translate(54 54) rotate(180)' : undefined}>
    <path d="M17 25h5l5-8 1-4c.8-2.7 4.4-3 5.3-.1.8 2.7.5 5.8-.4 9l8 .3c2.4.1 3.9 1.8 3.3 4.2l-3.1 9.8c-.5 2-1.6 3.1-3.8 3.1H22l-5-3.5Z" fill="#FFF9E8" stroke="#171B30" strokeWidth="1.7" strokeLinejoin="round"/>
    <path d="m11 24 10-1v15l-10 1z" fill="#2338DB" stroke="#171B30" strokeWidth="1.7" strokeLinejoin="round"/>
    <circle cx="16" cy="33" r="1.25" fill="#FFE147"/>
    <path d="M32.5 28h7m-8 4h6" stroke="#171B30" strokeWidth="1.25" strokeLinecap="round" opacity=".8"/>
  </g>;
}

export function ReactionSticker({ reaction, className = '' }) {
  const kind = kinds[reaction] || 'other';
  return <svg viewBox="0 0 56 56" className={`reaction-sticker reaction-sticker--${kind} ${className}`.trim()}
    aria-hidden="true" focusable="false" fill="none" xmlns="http://www.w3.org/2000/svg">
    <g transform="translate(2.5 1.8)">
      <path d={dieCut} transform="translate(1 2.5)" fill="#171B30"/>
      <path d={dieCut} fill="#FFF9E8" stroke="#171B30" strokeWidth="1.45" strokeLinejoin="round"/>
      <path d={coloredPaper} fill={palette[kind]} stroke="#171B30" strokeWidth=".95" strokeLinejoin="round"/>
      <path d="M12 11 19 10m-9 5 5-1m27 23-5 1" stroke="#171B30" strokeWidth=".8" opacity=".42" strokeLinecap="round"/>
      {kind === 'praise' || kind === 'down' ? <Thumb down={kind === 'down'}/> :
       kind === 'heart' ? <>
         <path d="M26.5 18C21 9 10 15 12 23c1.9 8.6 14.5 17.2 14.5 17.2S42.6 30 41.5 22C40.4 14 31 11.6 26.5 18Z" fill="#FFF9E8" stroke="#171B30" strokeWidth="1.85" strokeLinejoin="round" transform="rotate(-7 27 27)"/>
         <path d="M16.5 22c-.4-2.6.7-4.1 2.8-4.6" stroke="#FF543F" strokeWidth="2.1" strokeLinecap="round"/>
         <path d="m40 11 1.5 3.7 3.7 1.3-3.7 1.3-1.5 3.7-1.3-3.7-3.7-1.3 3.7-1.3Z" fill="#FFE147" stroke="#171B30" strokeWidth=".8"/>
       </> : kind === 'question' ? <>
         <path d="M15 12 37 11q6 0 6 6v14q0 6-7 6H24l-11 7 3-8q-5-1-5-6V18q0-5 4-6Z" fill="#FFF9E8" stroke="#171B30" strokeWidth="1.85" strokeLinejoin="round"/>
         <path d="M21 21c0-6 10-6 10-.4 0 4-5.3 4.3-5.3 8" stroke="#2338DB" strokeWidth="3" strokeLinecap="round"/>
         <circle cx="25.7" cy="32" r="1.7" fill="#2338DB"/>
       </> : kind === 'review' ? <>
         <path d="M15 13 39 12 41 39 14 41 11 29Z" fill="#FF654F" stroke="#171B30" strokeWidth="1.6" strokeLinejoin="round" transform="rotate(5 26 26)"/>
         <path d="m20 19 14 15m-14 0 14-15" stroke="#FFF9E8" strokeWidth="5.6" strokeLinecap="round"/>
         <path d="M13 44 21 43" stroke="#171B30" strokeWidth="1" strokeLinecap="round"/>
       </> : <>
         <path d="M12 16q0-4 5-4h21q5 0 5 5v16q0 5-6 5H25l-12 6 3-7q-4-1-4-5Z" fill="#A684FF" stroke="#171B30" strokeWidth="1.7"/>
         <circle cx="20" cy="25" r="2" fill="#171B30"/><circle cx="27" cy="25" r="2" fill="#171B30"/><circle cx="34" cy="25" r="2" fill="#171B30"/>
       </>}
    </g>
  </svg>;
}
