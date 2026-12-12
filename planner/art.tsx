import { DAYS, parts, weekday } from "./dates";

export function GoogleIcon({ size = 24 }: { size?: number }) {
  return (
    <svg aria-hidden viewBox="0 0 40 40" width={size} height={size} fill="none">
      <rect x="6" y="6" width="28" height="28" fill="white" />
      <path d="M3 10V6q0-3 3-3h24v7z" fill="#4285f4" />
      <path d="M3 10h7v20H3z" fill="#1967d2" />
      <path d="M3 30h7v7H6q-3 0-3-3z" fill="#188038" />
      <path d="M10 30h20v7H10z" fill="#34a853" />
      <path d="M30 3h4q3 0 3 3v4h-7z" fill="#1967d2" />
      <path d="M30 10h7v20h-7z" fill="#fbbc04" />
      <path d="M30 30h7l-7 7z" fill="#ea4335" />
      <path
        d="M14 16q.8-1.5 2.6-1.5c3.7 0 3.5 5-.1 5 4.3 0 4.3 6.1 0 6.1q-2.2 0-3.1-2m8.6-7 3-2.1v11.2"
        stroke="#1967d2"
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
    </svg>
  );
}
export function Scenery({ date, isToday }: { date: string; isToday: boolean }) {
  const [, m, d] = parts(date);
  const pal =
    m <= 2 || m === 12
      ? ["#e3edff", "#f8f7ff", "#aac7ee", "#7d9fda", "#557dc4", "#395fa5", "#254779"]
      : m < 6
        ? ["#f4e7f6", "#fff5ee", "#e4c6de", "#b5a4c8", "#9f90ba", "#787da7", "#4b537f"]
        : m < 9
          ? ["#d4f1fc", "#f7ffe8", "#a6d8db", "#73b3bd", "#459ba5", "#227581", "#155066"]
          : ["#ffe6d7", "#fff9e4", "#edc5ad", "#d7957f", "#b57464", "#935765", "#614758"];
  const [sky, paper, mist, blue, shadow, trees, front] = pal;
  const tops = (n: number, x: number, y: number, w: number, seed: number, depth: number) =>
    Array.from({ length: n + 1 }, (_, i) => {
      const base = x + (i * w) / n,
        h = y - Math.sin(i * 0.21 + seed) * 3 - Math.sin(i * 0.07) * 4 - Math.cos(i * 0.351) * 1.5;
      return base.toFixed(1) + "," + (h + depth * Math.sin(1.59 * i + seed)).toFixed(1);
    }).join(" ");
  return (
    <div className="scene">
      <svg viewBox="0 0 380 166" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="sky" x2="0.18" y2="1">
            <stop stopColor={sky} />
            <stop offset=".76" stopColor={paper} />
          </linearGradient>
          <linearGradient id="fuji" x2="0" y2="1">
            <stop stopColor={blue} />
            <stop offset="1" stopColor={mist} />
          </linearGradient>
          <linearGradient id="wood" x2="0" y2="1">
            <stop stopColor={shadow} />
            <stop offset="1" stopColor={trees} />
          </linearGradient>
          <path
            id="fir"
            d="M0 0l-2.7 12 1.3-.6-3.5 9.5 2.4-1.4-4.2 9.8 2.9-1.3-4.8 10 7.3-2v6h2.6v-6l7.4 2-4.8-10 3.1 1.3-4.3-9.8 2.4 1.4-3.5-9.5 1.3.6Z"
          />
        </defs>
        <path d="M0 0H380V166H0Z" fill="url(#sky)" />
        <circle cx="300" cy="56" r="24" fill="#ffb286" />
        <g fill="white" opacity=".81">
          <path d="M307 54q9-10 20-6 9-17 27-9 9 6 12 5t20-2V55Z" />
          <path d="M319 61h70v2h-70zM145 79q5-4 10-3c9-10 14-10 21-8q11 6 20 8h19l6 3Z" />
        </g>
        <path
          d="M0 121 105 103 155 115 298 99 322 89 337 88 355 78 380 75V166H0Z"
          fill={mist}
          opacity=".66"
        />
        <path
          d="M93 137Q191 110 239 59L245 58 250 59 259 56 265 58 274 58Q303 96 380 117V166H93Z"
          fill="url(#fuji)"
        />
        <path
          fill={shadow}
          opacity=".57"
          d="M134 141q90-38 125-85l-9 24 7-4-27 27 24-15-11 17 27-14-1 8 18-1-7 12 21 18Z"
        />
        <path
          fill="#fff"
          d="M206 88q19-15 33-29l6-1 5 1 9-3 6 2h9q16 21 42 33l-20-6 7 7-19-13 2 8-14-14-1 9-6-13-6 14-2-15-10 14 1-9-19 17 7-13-16 10 3-5Z"
        />
        <path d="m247 82-26 20 27-15-10 3zm20-5 11 20-6-4zm-4 10-3 13 5-7z" fill="#fff" opacity=".75" />
        <path d={"M" + tops(99, 0, 118, 380, 7, 1.4) + "V166H0Z"} fill={blue} opacity=".8" />
        <path d="M0 126Q29 113 75 124T175 132Q252 120 302 129T380 123V166H0Z" fill={paper} opacity=".88" />
        <path d="M0 100Q57 106 90 128T237 166H0Z" fill={shadow} />
        <path d="M0 107Q37 105 91 132L67 128 76 135 40 124 45 129 0 124Z" fill="#fff" opacity=".75" />
        <path d="M0 142Q60 134 140 151 256 161 331 115L380 104V166H0Z" fill="url(#wood)" />
        <path d="M0 155 54 148Q145 136 172 144T314 124L380 124V166H0Z" fill={mist} />
        <path d="M0 150q83-5 163 6T380 133v33H0Z" fill="#fff" opacity=".54" />
        {[...Array(47)].map((_, i) => {
          const x = 240 + i * 3.2,
            y = 171 - (x - 240) * 0.38,
            k = (0.21 + i * 0.01) * (0.7 + 0.6 * Math.sin(i * 5.2) ** 2);
          return (
            <use
              key={i}
              href="#fir"
              fill={trees}
              transform={"translate(" + x + " " + (y - 37 * k).toFixed(2) + ") scale(" + k.toFixed(4) + ")"}
            />
          );
        })}
        <path d="M182 167Q244 151 280 151T380 117V166Z" fill={trees} />
        <path d="M0 157Q31 137 69 152T168 166H0Z" fill={trees} />
        {[...Array(26)].map((_, i) => {
          const x = i < 9 ? i * 7 : 380 - (i - 9) * 6.4,
            y = 163 - Math.max(0, 32 - Math.min(x, 380 - x) * 0.38),
            k = (1.45 - Math.min(x, 380 - x) * 0.012) * (0.45 + 0.55 * Math.sin(i * 4.33 + 1) ** 2);
          return (
            <use
              key={i}
              href="#fir"
              fill={front}
              transform={"translate(" + x + " " + (y - 30 * k).toFixed(2) + ") scale(" + k.toFixed(4) + ")"}
            />
          );
        })}
        <path d="M0 132Q44 151 87 166H0ZM257 166Q330 152 380 126V166Z" fill={front} />
        <g fill="none" stroke={front} opacity=".8" strokeWidth="1.25" strokeLinecap="round">
          <path d="M200 36q5 0 7 4 2-5 7-6M218 26q3 0 5 3 2-4 5-4M225 44q3-1 5 2 1-3 5-4" />
        </g>
        {(m === 12 || m <= 2) &&
          [...Array(45)].map((_, i) => (
            <circle
              key={i}
              cx={(i * 97.7) % 380}
              cy={(i * 43.33) % 166}
              r={i % 3 === 0 ? 1.5 : 0.9}
              fill="#fff"
              opacity=".72"
            />
          ))}
      </svg>
      <div className="dateStamp">
        <strong>
          {m}月{d}日
        </strong>
        <div>
          {DAYS[weekday(date)]}曜日 {isToday && <span>今日</span>}
        </div>
      </div>
    </div>
  );
}
