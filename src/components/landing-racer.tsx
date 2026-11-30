"use client";

import { useEffect, useRef } from "react";

// The closing section's car, the one from the "LHR Careers.html" mock. It is parked beside the
// call to action by default (and stays there without script or with reduced motion). As the
// section scrolls into view it drives in from the right edge and drifts into its spot, rear out,
// leaving tyre marks; once it has stopped it does a burnout: smoke from the rear tyres, a shudder
// and two patches of rubber. Scrolling away and back runs the burnout again.

// The SVG is 156 × 56 units drawn at 112 × 40 px; the rear axle sits 45 units behind the centre
// and the rear tyres 18.5 units either side of it.
const UNIT = 112 / 156;
const REAR = -45 * UNIT;
const TRACK = 18.5 * UNIT;
const BURNOUT_MS = 2600;
const MAX_SLIP = 0.95; // radians, about 55°, at the height of the drift

export function LandingRacer() {
  const park = useRef<HTMLSpanElement>(null);
  const car = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const spot = park.current;
    const body = car.current;
    const section = spot?.closest("section");
    if (!spot || !body || !section) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)");

    // Tyre marks are drawn on a canvas that covers the whole closing section, under its text.
    const marks = document.createElement("canvas");
    marks.className = "l-racer-marks";
    marks.setAttribute("aria-hidden", "true");
    section.prepend(marks);
    const pen = marks.getContext("2d");

    let frame = 0;
    let burning = 0;
    let armed = true;

    const burnout = () => {
      spot.classList.add("is-burning");
      burning = window.setTimeout(() => {
        spot.classList.remove("is-burning");
        spot.classList.add("has-rubber");
        burning = 0;
      }, BURNOUT_MS);
    };
    const settle = () => {
      window.clearTimeout(burning);
      burning = 0;
      spot.classList.remove("is-burning", "has-rubber");
    };

    const place = () => {
      frame = 0;
      const page = document.scrollingElement ?? document.documentElement;
      const sectionBox = section.getBoundingClientRect();
      const dpr = Math.min(devicePixelRatio || 1, 2);
      const w = Math.round(sectionBox.width * dpr);
      const h = Math.round(sectionBox.height * dpr);
      if (marks.width !== w || marks.height !== h) {
        marks.width = w;
        marks.height = h;
      }
      pen?.setTransform(1, 0, 0, 1, 0, 0);
      pen?.clearRect(0, 0, w, h);

      if (still.matches) {
        settle();
        body.style.transform = "";
        body.style.opacity = "";
        return;
      }

      const vw = page.clientWidth;
      const vh = page.clientHeight;
      const scroll = page.scrollTop;
      const spotBox = spot.getBoundingClientRect();
      const cx = spotBox.left + spotBox.width / 2;
      const cy = spotBox.top + spotBox.height / 2;
      const sectionTop = sectionBox.top;

      // 0 as the section's top edge is a little way up the screen, 1 once the button sits a little
      // above centre (or the page can't scroll any further).
      const start = scroll + sectionTop - vh * 0.85;
      const end = Math.max(start + 1, Math.min(page.scrollHeight - vh, scroll + cy - vh * 0.62));
      const p = Math.min(1, Math.max(0, (scroll - start) / (end - start)));

      // A quadratic curve from just off the right edge, near the section's top, to the parked spot.
      // Its last control point is level with the spot, so the car arrives travelling left.
      const sx = vw - cx + spotBox.width;
      const sy = sectionTop + spotBox.height * 1.5 - cy;
      const kx = Math.max(spotBox.width * 2, (vw - cx) * 0.55);
      const pose = (q: number) => {
        const t = q * q * (3 - 2 * q);
        const u = 1 - t;
        const x = u * u * sx + 2 * u * t * kx;
        const y = u * u * sy;
        const heading = Math.atan2(-2 * u * sy, 2 * u * (kx - sx) - 2 * t * kx);
        // The drift: through the last part of the run the nose swings into the turn ahead of
        // where the car is going, the rear sliding out, then it catches it and straightens.
        const s = Math.min(1, Math.max(0, (q - 0.4) / 0.6));
        const slip = MAX_SLIP * Math.sin(Math.PI * s) * (1 - 0.35 * s);
        return { x, y, angle: heading + slip };
      };

      const now = pose(p);
      body.style.opacity = p > 0 ? "1" : "0";
      body.style.transform = `translate(${now.x.toFixed(1)}px, ${now.y.toFixed(1)}px) rotate(${now.angle.toFixed(4)}rad)`;

      // Tyre marks behind the rear wheels, from the start of the drift to where the car is now.
      if (pen && p > 0.4) {
        const ox = cx - sectionBox.left;
        const oy = cy - sectionBox.top;
        pen.setTransform(dpr, 0, 0, dpr, 0, 0);
        pen.lineCap = "round";
        pen.lineJoin = "round";
        pen.lineWidth = 4;
        pen.strokeStyle = getComputedStyle(spot).getPropertyValue("--racer-marks").trim() || "rgba(25,28,38,.16)";
        const steps: number[] = [];
        for (let q = 0.4; q < p; q += 0.01) steps.push(q);
        steps.push(p);
        for (const side of [-1, 1]) {
          pen.beginPath();
          steps.forEach((q, i) => {
            const at = pose(q);
            const cos = Math.cos(at.angle);
            const sin = Math.sin(at.angle);
            const wx = ox + at.x + REAR * cos - side * TRACK * sin;
            const wy = oy + at.y + REAR * sin + side * TRACK * cos;
            if (i === 0) pen.moveTo(wx, wy);
            else pen.lineTo(wx, wy);
          });
          pen.stroke();
        }
      }

      // The burnout runs once per arrival.
      if (p >= 1 && armed) {
        armed = false;
        burnout();
      } else if (p < 0.85 && !armed) {
        armed = true;
        settle();
      }
    };
    const queue = () => {
      if (!frame) frame = requestAnimationFrame(place);
    };

    queue();
    addEventListener("scroll", queue, { passive: true });
    addEventListener("resize", queue);
    still.addEventListener("change", queue);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(burning);
      removeEventListener("scroll", queue);
      removeEventListener("resize", queue);
      still.removeEventListener("change", queue);
      marks.remove();
    };
  }, []);

  return (
    <span ref={park} className="l-racer" aria-hidden="true">
      <span className="l-racer-rubber" />
      <span ref={car} className="l-racer-car">
        <RacerArt />
      </span>
      <span className="l-racer-smoke">
        {Array.from({ length: 8 }, (_, i) => (
          <span key={i} style={{ "--i": i } as React.CSSProperties} />
        ))}
      </span>
    </span>
  );
}

// The LHR Electric car, number 97, from above, nose to the right, exactly as the mock draws it.
function RacerArt() {
  return (
    <svg viewBox="0 0 156 56" width="112" height="40" focusable="false">
      {[31, 108].map((x) => (
        <g key={x} className={x === 31 ? "r-rear" : undefined}>
          <path className="r-axle" d={`M${x} 8 h4 v39 h-4 Z`} />
          <rect className="r-tyre" x={x - 7} y={2} width={20} height={15} rx={4} />
          <rect className="r-tyre" x={x - 7} y={39} width={20} height={15} rx={4} />
        </g>
      ))}
      <path className="r-carbon r-edge" d="M8 3 L23 3 L24 53 L8 53 Z" />
      <path className="r-orange" d="M8 4 L13 4 L18 15 L8 12 Z" />
      <path className="r-orange" d="M8 52 L13 52 L18 41 L8 44 Z" />
      <path className="r-carbon r-edge" d="M20 28 L37 18 L53 12 L81 12 L91 18 L119 22 L138 26 L138 30 L119 34 L91 38 L81 44 L53 44 L37 38 Z" />
      <path className="r-violet" d="M39 18 L63 13 L80 13 L63 18 L54 22 Z" />
      <path className="r-violet" d="M39 38 L63 43 L80 43 L63 38 L54 34 Z" />
      <path className="r-orange" d="M74 13 L85 15 L104 22 L131 25 L115 26 L92 23 Z" />
      <path className="r-orange" d="M74 43 L85 41 L104 34 L131 31 L115 30 L92 33 Z" />
      <ellipse className="r-tyre" cx={68} cy={28} rx={14} ry={8} />
      <circle className="r-orange" cx={69} cy={28} r={5.2} />
      <path className="r-glass" d="M69 24 Q75 26 73 32 L71 32 L71 25 Z" />
      <path className="r-carbon r-edge" d="M128 9 L139 7 L145 16 L141 28 L145 40 L139 49 L128 47 L132 36 L132 20 Z" />
      <ellipse className="r-roundel" cx={101} cy={28} rx={9} ry={7.92} />
      <text className="r-number" x={101} y={28.5} textAnchor="middle" dominantBaseline="middle">
        97
      </text>
    </svg>
  );
}
