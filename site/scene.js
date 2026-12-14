// The drawn office: the books, the policy, the calculator, the AI assistant and the
// controller who gets the report. app.js moves it one recorded step at a time.

const NS = "http://www.w3.org/2000/svg";
const BOOKS = [
  { id: "alpha", label: "Alpha Corp", x: 46, color: "#3b6ff5" },
  { id: "beta", label: "Beta Holdings", x: 118, color: "#12a594" },
  { id: "gamma", label: "Gamma Labs", x: 190, color: "#8b5cf6" },
];
// Where the assistant walks for each of the playground's tools. Any other name is a
// tool the assistant hoped for on the shelf, so it goes to the books.
const SPOT = {
  get_close_data: { x: 118, target: "books" },
  get_intercompany: { x: 150, target: "beta" },
  get_materiality_policy: { x: 290, target: "policy" },
  assess_materiality: { x: 372, target: "calc" },
  compute_consolidation: { x: 372, target: "calc" },
};
const HOME = 470;

const svg = (tag, attrs = {}, text) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (text != null) n.textContent = text;
  return n;
};

export function createScene(host) {
  host.innerHTML = `
<svg viewBox="0 -64 760 416" role="img" aria-labelledby="scene-t" class="scene-svg">
  <title id="scene-t">An AI assistant closes the month's books for a finance controller.</title>
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#cfe8ff"/><stop offset="1" stop-color="#fdf0dc"/></linearGradient>
  </defs>
  <rect y="-64" width="760" height="416" fill="#fffaf2"/>
  <g class="cal" transform="translate(56 -44)">
    <rect width="96" height="92" rx="8" fill="#fff" stroke="#e8dccb" stroke-width="3"/>
    <path d="M0 8 a8 8 0 0 1 8 -8 h80 a8 8 0 0 1 8 8 v18 h-96z" fill="#ef4444"/>
    <text x="48" y="18" text-anchor="middle" class="cal-m">DECEMBER</text>
    <text x="48" y="62" text-anchor="middle" class="cal-d">31</text>
    <text x="48" y="82" text-anchor="middle" class="cal-s">books close today</text>
  </g>
  <g class="clock" transform="translate(222 -4)">
    <circle r="30" fill="#fff" stroke="#e8dccb" stroke-width="4"/>
    ${Array.from({ length: 12 }, (_, i) => `<circle cx="${(23 * Math.sin(i * Math.PI / 6)).toFixed(1)}" cy="${(-23 * Math.cos(i * Math.PI / 6)).toFixed(1)}" r="1.8" fill="#cdbfa9"/>`).join("")}
    <line x1="0" y1="0" x2="-3" y2="-15" stroke="#1d2230" stroke-width="3.4" stroke-linecap="round"/>
    <line x1="0" y1="0" x2="-4" y2="-22" stroke="#1d2230" stroke-width="2.2" stroke-linecap="round"/>
    <circle r="3" fill="#ef4444"/>
  </g>
  <g class="window">
    <rect x="470" y="22" width="250" height="132" rx="10" fill="url(#sky)" stroke="#e8dccb" stroke-width="6"/>
    <path d="M478 150 v-30 h16 v-18 h12 v26 h10 v-40 h14 v52 h8 v-22 h12 v30 h10 v-34 h14 v34 h6 v-14 h12 v14 h10 v-26 h16 v26 h8 v-46 h12 v46 h12 v-18 h14 v18 h12 v-30 h12 v30 z" fill="#a9bfd6"/>
    <path d="M626 150 v-70 h3 v-24 l2 -14 l2 14 v24 h3 v70 z" fill="#8ea7c2"/>
    <circle cx="630" cy="88" r="5" fill="#8ea7c2"/>
  </g>
  <rect x="0" y="236" width="760" height="116" fill="#f1e3cf"/>
  <rect x="0" y="232" width="760" height="8" fill="#e2cdb0"/>
  <g class="books"></g>
  <g class="policy" transform="translate(262 168)">
    <rect width="58" height="66" rx="5" fill="#fff" stroke="#d9cdbb" stroke-width="2"/>
    <rect x="10" y="12" width="38" height="5" rx="2" fill="#cdbfa9"/><rect x="10" y="24" width="30" height="5" rx="2" fill="#e2d7c6"/><rect x="10" y="34" width="34" height="5" rx="2" fill="#e2d7c6"/>
    <text x="29" y="58" text-anchor="middle" class="lbl">Policy</text>
    <g class="badge" transform="translate(52 -4)"></g>
  </g>
  <g class="calc" transform="translate(348 176)">
    <rect width="50" height="58" rx="7" fill="#3d4451"/>
    <rect x="7" y="7" width="36" height="13" rx="2" fill="#bfe3c6" class="calc-screen"/>
    ${[0, 1, 2].map((r) => [0, 1, 2].map((c) => `<rect x="${8 + c * 12}" y="${25 + r * 10}" width="9" height="7" rx="2" fill="#a8b0bd"/>`).join("")).join("")}
    <text x="25" y="76" text-anchor="middle" class="lbl">Calculator</text>
    <g class="badge" transform="translate(46 -6)"></g>
  </g>
  <g class="desk">
    <rect x="520" y="200" width="220" height="14" rx="4" fill="#c9a77f"/>
    <rect x="532" y="214" width="10" height="60" fill="#b8936a"/><rect x="718" y="214" width="10" height="60" fill="#b8936a"/>
    <g class="person" transform="translate(660 112)">
      <circle cx="0" cy="0" r="20" fill="#f2c7a5"/>
      <path d="M-20 -4 q4 -24 22 -22 q18 2 18 22 q-6 -12 -20 -12 q-12 0 -20 12z" fill="#3b2a22"/>
      <circle cx="-7" cy="2" r="2.2" fill="#2b2b2b" class="eye"/><circle cx="7" cy="2" r="2.2" fill="#2b2b2b" class="eye"/>
      <path class="mouth" d="M-6 10 q6 5 12 0" stroke="#7a3b2e" stroke-width="2.2" fill="none" stroke-linecap="round"/>
      <path d="M-30 88 v-48 q0 -18 30 -18 q30 0 30 18 v48z" fill="#ef7c55"/>
    </g>
    <text x="660" y="300" text-anchor="middle" class="lbl">The controller</text>
    <g class="report" transform="translate(548 150)">
      <rect width="74" height="50" rx="4" fill="#fff" stroke="#d9cdbb" stroke-width="2" transform="rotate(-4)"/>
      <rect x="10" y="10" width="40" height="5" rx="2" fill="#cdbfa9" transform="rotate(-4)"/>
      <rect x="10" y="20" width="50" height="4" rx="2" fill="#e8dfd2" transform="rotate(-4)"/>
      <g class="stamp" transform="translate(37 34) rotate(-12)">
        <rect x="-56" y="-15" width="112" height="30" rx="5" fill="none" stroke-width="4"/>
        <text x="0" y="7" text-anchor="middle"></text>
      </g>
    </g>
  </g>
  <g class="bot" transform="translate(${HOME} 168)">
    <g class="bot-in">
      <line x1="0" y1="-38" x2="0" y2="-50" stroke="#4f46e5" stroke-width="3"/><circle cx="0" cy="-53" r="5" fill="#f59e0b" class="bulb"/>
      <rect x="-24" y="-40" width="48" height="36" rx="12" fill="#6366f1"/>
      <rect x="-17" y="-32" width="34" height="20" rx="8" fill="#eef2ff"/>
      <circle cx="-7" cy="-22" r="3.4" fill="#312e81" class="eye"/><circle cx="7" cy="-22" r="3.4" fill="#312e81" class="eye"/>
      <rect x="-20" y="0" width="40" height="40" rx="12" fill="#818cf8"/>
      <rect x="-30" y="8" width="10" height="24" rx="5" fill="#6366f1"/><rect x="20" y="8" width="10" height="24" rx="5" fill="#6366f1"/>
      <rect x="-14" y="40" width="10" height="22" rx="4" fill="#4f46e5"/><rect x="4" y="40" width="10" height="22" rx="4" fill="#4f46e5"/>
    </g>
    <g class="bubble" transform="translate(-10 -96)">
      <rect x="-70" y="-20" width="160" height="34" rx="12" fill="#fff" stroke="#d8d3f5" stroke-width="2"/>
      <path d="M2 14 l8 12 l6 -12z" fill="#fff" stroke="#d8d3f5" stroke-width="2"/><rect x="0" y="10" width="20" height="6" fill="#fff"/>
      <text x="10" y="2" text-anchor="middle"></text>
    </g>
  </g>
  <text x="140" y="300" text-anchor="middle" class="lbl">The books</text>
  <text x="380" y="336" text-anchor="middle" class="moral"></text>
</svg>`;
  const root = host.querySelector("svg");
  const booksG = root.querySelector(".books");
  for (const b of BOOKS) {
    const g = svg("g", { class: `book book-${b.id}`, transform: `translate(${b.x} 118)` });
    g.append(
      svg("rect", { width: 58, height: 116, rx: 6, fill: b.color }),
      svg("rect", { x: 8, y: 14, width: 42, height: 22, rx: 3, fill: "#ffffff", opacity: 0.9 }),
      svg("text", { x: 29, y: 29, "text-anchor": "middle", class: "spine" }, b.label.split(" ")[0]),
      svg("rect", { x: 8, y: 92, width: 42, height: 6, rx: 3, fill: "#000", opacity: 0.15 }),
      svg("g", { class: "badge", transform: "translate(52 -6)" }),
    );
    if (b.id === "alpha") {
      const note = svg("g", { class: "note", transform: "translate(6 48) rotate(-6)" });
      note.append(svg("rect", { width: 50, height: 34, rx: 2, fill: "#ffe066" }),
        svg("text", { x: 25, y: 15, "text-anchor": "middle", class: "note-t" }, ""),
        svg("text", { x: 25, y: 28, "text-anchor": "middle", class: "note-s" }, "error"));
      g.append(note);
    }
    booksG.append(g);
  }
  const bot = root.querySelector(".bot");
  const bubble = root.querySelector(".bubble");
  const stamp = root.querySelector(".stamp");
  const mouth = root.querySelector(".person .mouth");
  const moral = root.querySelector(".moral");

  const badge = (sel, kind) => {
    for (const g of root.querySelectorAll(sel)) {
      g.replaceChildren();
      if (!kind) continue;
      g.append(svg("circle", { r: 13, fill: kind === "ok" ? "#16a34a" : "#dc2626", stroke: "#fff", "stroke-width": 3 }));
      g.append(svg("path", {
        d: kind === "ok" ? "M-6 0 l4 4 l8 -8" : "M-5 -5 l10 10 M5 -5 l-10 10",
        stroke: "#fff", "stroke-width": 3.2, fill: "none", "stroke-linecap": "round",
      }));
    }
  };
  const targetSel = { books: ".book .badge", beta: ".book-beta .badge", policy: ".policy .badge", calc: ".calc .badge" };

  return {
    setNote(text) { root.querySelector(".note-t").textContent = text; },
    reset() {
      badge(".badge", null);
      root.classList.remove("found", "missed");
      bot.style.transform = `translate(${HOME}px, 168px)`;
      bubble.classList.remove("show");
      stamp.setAttribute("class", "stamp");
      mouth.setAttribute("d", "M-6 10 q6 5 12 0");
      moral.textContent = "";
    },
    say(text) {
      bubble.querySelector("text").textContent = text;
      bubble.classList.toggle("show", !!text);
    },
    tool(name, ok) {
      const spot = SPOT[name] || { x: 118, target: "books" };
      bot.style.transform = `translate(${spot.x}px, 168px)`;
      badge(targetSel[spot.target], ok ? "ok" : "bad");
      root.classList.toggle("shake", !ok);
      void root.getBoundingClientRect();
    },
    calc(status) {
      root.querySelector(".calc-screen").setAttribute("fill", status === "CLEAN" ? "#86efac" : status === "CONTROL_ISSUE" ? "#fca5a5" : "#d6dbe3");
    },
    home() { bot.style.transform = `translate(${HOME}px, 168px)`; },
    finish({ verdict, found, missed, words }) {
      moral.textContent = words || "";
      bot.style.transform = `translate(${HOME}px, 168px)`;
      const label = verdict === "CLEAN" ? "ALL CLEAN" : verdict === "CONTROL_ISSUE" ? "PROBLEM" : "NO VERDICT";
      stamp.querySelector("text").textContent = label;
      stamp.setAttribute("class", `stamp on ${verdict === "CLEAN" ? "clean" : verdict === "CONTROL_ISSUE" ? "issue" : "none"}`);
      root.classList.toggle("found", !!found);
      root.classList.toggle("missed", !!missed);
      mouth.setAttribute("d", verdict === "CLEAN" ? "M-7 8 q7 8 14 0" : verdict === "CONTROL_ISSUE" ? "M-6 12 q6 -5 12 0" : "M-6 11 h12");
    },
  };
}
