import { useId } from 'react';

const finishes = [
  ['#fff0a2', '#f9c73d', '#cd8b16', '#725019'],
  ['#ffc0b0', '#ed625e', '#b7313f', '#632638'],
  ['#c5e3ff', '#6ca9fb', '#3c6ac1', '#293f76'],
  ['#e5d2ff', '#a985e8', '#7852b5', '#4b386f'],
  ['#c7f7d8', '#71cc9e', '#428e70', '#315b4a'],
  ['#ffe2ac', '#f6ac51', '#bf692e', '#75462a'],
] as const;

export function Crate({ index = 0 }: { index?: number }) {
  const id = useId();
  const [light, main, shade, edge] = finishes[Math.abs(Math.trunc(index) % finishes.length)] ?? finishes[0];
  const paint = (surface: string) => `url(#${id}-${surface})`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="7 12 146 112"
      width="100%"
      height="100%"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={`${id}-lid`} x1="0" y1="1" x2="0.92" y2="0">
          <stop stopColor={light} />
          <stop offset="1" stopColor={main} />
        </linearGradient>
        <linearGradient id={`${id}-front`} x1="0" y1="0" x2="0.2" y2="1">
          <stop stopColor={main} />
          <stop offset="1" stopColor={shade} />
        </linearGradient>
        <linearGradient id={`${id}-side`} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor={shade} />
          <stop offset="1" stopColor={edge} />
        </linearGradient>
        <linearGradient id={`${id}-hardware`} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#55596a" />
          <stop offset=".46" stopColor="#303344" />
          <stop offset="1" stopColor="#1d202d" />
        </linearGradient>
      </defs>

      <path d="M16 98 105 109 145 88 149 92 111 115 24 106Z" fill="#292538" opacity=".1" />
      <path d="M20 97 108 108 143 89 109 112 31 104Z" fill="#292538" opacity=".12" />

      <g transform="matrix(.95 -.57 0 1 109 55.4)" strokeLinejoin="round">
        <path d="M0 0H35L38 4V48L34 54H0Z" fill={paint('side')} stroke={edge} strokeWidth="1.7" />
        <path d="M2 3H35V13H2Z" fill={main} opacity=".62" />
        <path d="M1 14H36M1 50H34" stroke={edge} strokeWidth="2.3" />
        <path d="M1 16.3H36M2 48H34" stroke={main} opacity=".6" />
        <path d="M9 19H31V43H9Z" fill={edge} opacity=".3" />
        {[12, 19, 26].map((x) => (
          <path key={x} d={`M${x} 20h4v23h-4z`} fill={shade} stroke={edge} strokeWidth=".8" />
        ))}
        <path d="M30 15h6v36l-4 3h-2Z" fill={edge} opacity=".44" />
        <path d="M3 16v31M31 17v29" stroke={main} opacity=".65" />
      </g>

      <g transform="matrix(1 .12 .95 -.57 13 44)" strokeLinejoin="round">
        <path d="M0 4 4 0H96V35L92 38H5L0 33Z" fill={paint('lid')} stroke={edge} strokeWidth="1.65" />
        <path d="M5 4H92V32L89 34H7L5 31Z" fill="none" stroke={shade} strokeWidth="1.25" />
        <path d="M8 5H91M7 6V31L9 33H88" fill="none" stroke={light} strokeWidth="1.4" />
        <path d="M14 9H83L88 14V27L83 30H14L10 25V14Z" fill={shade} opacity=".2" />
        <path d="M14 11H83L86 15V26L82 29H15L12 25V15Z" fill={main} stroke={shade} strokeWidth="1.1" />
        {[18, 24, 72, 78].map((x) => (
          <path key={x} d={`M${x} 14v12m2-12v12`} stroke={x < 40 ? light : shade} opacity=".7" />
        ))}
        <path d="M32 13h33l3 3v8l-3 3H32l-3-3v-8Z" fill={shade} stroke={light} strokeWidth=".65" />
        <path
          d="M39 19h19m-15 3h11"
          stroke={light}
          strokeOpacity=".7"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </g>

      <g transform="matrix(1 .12 0 1 13 44)" strokeLinejoin="round">
        <path d="M0 4 4 0H96V54H6l-6-5Z" fill={paint('front')} stroke={edge} strokeWidth="1.7" />
        <path d="M4 3h91v11H3V5Z" fill={main} />
        <path d="M4 3h90M3 16h92" stroke={light} strokeOpacity=".8" strokeWidth="1.4" />
        <path d="M2 13h93M4 49h91" stroke={edge} strokeWidth="2" />
        <path d="M5 51h90" stroke={main} strokeOpacity=".8" />
        <path d="M11 20h75v23H11Z" fill={edge} opacity=".29" />
        <path d="M16 21h64v20H16Z" fill={shade} opacity=".7" />
        {[9, 15, 81, 87].map((x) => (
          <path key={x} d={`M${x} 17h4v29h-4z`} fill={main} stroke={shade} strokeWidth=".85" />
        ))}
        <path d="M1 15h5v34H3l-2-2Zm91 0h4v38h-4Z" fill={shade} stroke={edge} strokeWidth=".7" />

        <path
          d="M37 18h23l2 2v12l-2 2H37l-2-2V20Z"
          fill={paint('hardware')}
          stroke="#272735"
          strokeWidth="1.3"
        />
        <path d="M41 23h15m-12 3.5h9" stroke={light} opacity=".75" strokeWidth="1.15" strokeLinecap="round" />
        <circle cx="38.5" cy="30" r=".8" fill="#a4a4b1" />
        <circle cx="58.5" cy="30" r=".8" fill="#a4a4b1" />

        <path
          d="M32 36h5v5h23v-5h5v8l-3 3H35l-3-3Z"
          fill={paint('hardware')}
          stroke="#272735"
          strokeWidth="1.2"
        />
        <path d="M38 43h21" stroke="#858595" strokeWidth="1" strokeLinecap="round" opacity=".75" />

        {[18, 72].map((x) => (
          <g key={x} transform={`translate(${x} 0)`}>
            <path
              d="M0 7h9l2 2v14l-2 2H0l-2-2V9Z"
              fill={paint('hardware')}
              stroke="#262535"
              strokeWidth="1.25"
            />
            <path d="M.5 9.5h8v4h-8Z" fill="#6e7080" />
            <path d="M1 21h7" stroke="#898696" strokeWidth="1.15" strokeLinecap="round" />
          </g>
        ))}
      </g>
    </svg>
  );
}
